import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildExecArgs, parseCodexOutput, runCodexExec } from './lib/codex-cli.js'
import { registerCodexTools } from './lib/tools.js'

test('buildExecArgs: new thread with remote and model', () => {
  assert.deepEqual(
    buildExecArgs({ appServerUrl: 'ws://127.0.0.1:21015', model: 'deepseek-v4.1-flash' }),
    ['-a', 'never', 'exec', '--remote', 'ws://127.0.0.1:21015', '--json', '--skip-git-repo-check', '--model', 'deepseek-v4.1-flash'],
  )
})

test('buildExecArgs: resume thread keeps session id after options, prompt never in argv', () => {
  const args = buildExecArgs({ appServerUrl: 'ws://127.0.0.1:21015', sessionId: '0193b7ff-0000-7000-8000-000000000000' })
  assert.deepEqual(args, ['-a', 'never', 'exec', 'resume', '--remote', 'ws://127.0.0.1:21015', '--json', '--skip-git-repo-check', '0193b7ff-0000-7000-8000-000000000000'])
})

test('buildExecArgs: no appServerUrl works locally', () => {
  assert.deepEqual(buildExecArgs({}), ['-a', 'never', 'exec', '--json', '--skip-git-repo-check'])
})

test('parseCodexOutput: extracts thread id, last agent message and usage', () => {
  const stdout = [
    JSON.stringify({ type: 'thread.started', thread_id: 't-1' }),
    JSON.stringify({ type: 'turn.started' }),
    'not json at all',
    JSON.stringify({ type: 'item.completed', item: { id: 'i1', type: 'agent_message', text: 'first' } }),
    JSON.stringify({ type: 'item.completed', item: { id: 'i2', type: 'command_execution', command: 'echo hi' } }),
    JSON.stringify({ type: 'item.completed', item: { id: 'i3', type: 'agent_message', text: 'final' } }),
    JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 10, output_tokens: 2 } }),
  ].join('\n')
  const parsed = parseCodexOutput(stdout)
  assert.equal(parsed.threadId, 't-1')
  assert.deepEqual(parsed.messages, ['first', 'final'])
  assert.equal(parsed.finalMessage, 'final')
  assert.deepEqual(parsed.usage, { input_tokens: 10, output_tokens: 2 })
  assert.equal(parsed.turnsCompleted, 1)
  assert.equal(parsed.rawNonJsonLines.length, 1)
  assert.deepEqual(parsed.errors, [])
})

test('parseCodexOutput: collects turn.failed and error events', () => {
  const stdout = [
    JSON.stringify({ type: 'thread.started', thread_id: 't-2' }),
    JSON.stringify({ type: 'error', message: 'network wobble' }),
    JSON.stringify({ type: 'turn.failed', error: { message: 'exit 1' } }),
  ].join('\n')
  const parsed = parseCodexOutput(stdout)
  assert.deepEqual(parsed.errors, ['network wobble', 'exit 1'])
  assert.equal(parsed.finalMessage, '')
})

test('runCodexExec: spawns a js entry, writes prompt to stdin and parses events', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-codex-cli-'))
  try {
    const fake = join(dir, 'fake-codex.mjs')
    writeFileSync(fake, [
      "let input = ''",
      "process.stdin.setEncoding('utf8')",
      "process.stdin.on('data', (chunk) => { input += chunk })",
      "process.stdin.on('end', () => {",
      "  if (input.includes('FAIL')) { console.error('boom'); console.log(JSON.stringify({ type: 'error', message: 'bad prompt' })); process.exit(3) }",
      "  console.log(JSON.stringify({ type: 'thread.started', thread_id: 'fake-thread' }))",
      "  console.log(JSON.stringify({ type: 'item.completed', item: { id: 'i1', type: 'agent_message', text: 'ECHO:' + input.trim() } }))",
      "  console.log(JSON.stringify({ type: 'turn.completed', usage: { output_tokens: 1 } }))",
      "})",
      '',
    ].join('\n'))
    const ok = await runCodexExec({ codexBin: fake, prompt: 'hello stdin', cwd: dir, timeoutMs: 15000 })
    assert.equal(ok.ok, true)
    assert.equal(ok.threadId, 'fake-thread')
    assert.equal(ok.message, 'ECHO:hello stdin')
    assert.equal(ok.exitCode, 0)

    const failed = await runCodexExec({ codexBin: fake, prompt: 'FAIL', cwd: dir, timeoutMs: 15000 })
    assert.equal(failed.ok, false)
    assert.equal(failed.exitCode, 3)
    assert.match(failed.error, /bad prompt/)
    assert.match(failed.stderr, /boom/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('registerCodexTools: registers codex_exec and codex_threads and list/read summarize results', async () => {
  const registered = []
  const fakeAgent = {
    session: { header: { cwd: process.cwd() } },
    ctx: { tools: { register(tool) { registered.push(tool); return () => {} } } },
  }
  const calls = []
  const fakeBridge = {
    request: async (method, params) => {
      calls.push({ method, params })
      if (method === 'thread/list') return { data: [{ id: 't1', name: 'Hi', preview: 'preview', cwd: '/x', model: 'm', modelProvider: 'p', updatedAt: 123, status: { type: 'idle' } }], nextCursor: null }
      if (method === 'thread/read') return { thread: { id: 't1', name: 'Hi', turns: [{ id: 'turn1', status: 'completed', items: [{ type: 'userMessage', id: 'u', content: [{ type: 'text', text: 'hello' }] }, { type: 'commandExecution', id: 'c', command: 'echo ok', status: 'completed', exitCode: 0, aggregatedOutput: 'ok' }] }] } }
      throw new Error('unexpected ' + method)
    },
  }
  const dispose = registerCodexTools(fakeAgent, {
    getCodexBin: () => 'codex',
    getAppServerUrl: () => '',
    getDefaultCwd: () => process.cwd(),
    bridge: () => fakeBridge,
  })
  assert.deepEqual(registered.map((t) => t.name), ['codex_exec', 'codex_threads'])
  const threadsTool = registered[1]
  const list = await threadsTool.execute({ action: 'list', limit: 5 }, { signal: new AbortController().signal })
  assert.equal(list.ok, true)
  assert.equal(list.threads[0].id, 't1')
  assert.equal(list.threads[0].status, 'idle')
  const read = await threadsTool.execute({ action: 'read', threadId: 't1' }, { signal: new AbortController().signal })
  assert.equal(read.ok, true)
  assert.equal(read.turns[0].items[0].text, 'hello')
  assert.equal(read.turns[0].items[1].command, 'echo ok')
  const missing = await threadsTool.execute({ action: 'read' }, { signal: new AbortController().signal })
  assert.equal(missing.ok, false)
  dispose()
})

// Client bundle forbids import/export, so test the developer-instruction injection helper and rpc wiring from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('const THREAD_DEVELOPER_INSTRUCTIONS =')
const end = source.indexOf('async function postRespond(', start)
assert.ok(start >= 0 && end > start, 'developer instructions block and rpc must exist before postRespond')
const snippet = source.slice(start, end) + `\nglobalThis.__instructionsApi = { THREAD_DEVELOPER_INSTRUCTIONS, withThreadDeveloperInstructions, rpc }\n`
const context = { API: '/api/plugin-codex' }
const fetchCalls = []
context.fetch = async (url, options) => {
  fetchCalls.push({ url, options, body: JSON.parse(options.body) })
  return { ok: true, status: 200, json: async () => ({ ok: true, result: { saved: true } }) }
}
vm.runInNewContext(snippet, context, { filename: 'client-developer-instructions.js' })
const api = context.__instructionsApi

test('thread developer instructions: injected into start/resume/fork without mutating input or overriding existing strings', async () => {
  assert.equal(typeof api.THREAD_DEVELOPER_INSTRUCTIONS, 'string')
  assert.ok(api.THREAD_DEVELOPER_INSTRUCTIONS.includes('Local files and images in this UI'))
  assert.ok(api.THREAD_DEVELOPER_INSTRUCTIONS.includes('assistant replies, reasoning summaries, and plan items'))
  assert.ok(api.THREAD_DEVELOPER_INSTRUCTIONS.includes('Markdown link with an absolute host path'))
  assert.ok(api.THREAD_DEVELOPER_INSTRUCTIONS.includes('Do not use a `file://` URL or a hand-built `/api/file` URL'))
  assert.ok(api.THREAD_DEVELOPER_INSTRUCTIONS.includes('path relative to the conversation working directory'))
  assert.ok(api.THREAD_DEVELOPER_INSTRUCTIONS.includes('Steering while a turn runs'))

  for (const method of ['thread/start', 'thread/resume', 'thread/fork']) {
    const input = { threadId: 'thread-1' }
    const output = api.withThreadDeveloperInstructions(method, input)
    assert.notEqual(output, input)
    assert.equal(output.threadId, 'thread-1')
    assert.equal(output.developerInstructions, api.THREAD_DEVELOPER_INSTRUCTIONS)
    assert.equal('developerInstructions' in input, false)
    assert.deepEqual(Object.keys(output), ['threadId', 'developerInstructions'])
  }

  const existing = { threadId: 'thread-2', developerInstructions: '  Keep replies concise.  ', model: 'model-a' }
  const appended = api.withThreadDeveloperInstructions('thread/resume', existing)
  assert.deepEqual(Object.keys(appended), ['threadId', 'developerInstructions', 'model'])
  assert.equal(appended.developerInstructions, 'Keep replies concise.\n\n' + api.THREAD_DEVELOPER_INSTRUCTIONS)
  assert.equal(existing.developerInstructions, '  Keep replies concise.  ')
  assert.equal(appended.model, 'model-a')

  const blankExisting = api.withThreadDeveloperInstructions('thread/fork', { developerInstructions: '   ', limit: 1 })
  assert.equal(blankExisting.developerInstructions, api.THREAD_DEVELOPER_INSTRUCTIONS)
  assert.equal(blankExisting.limit, 1)

  const nonString = { threadId: 'thread-3', developerInstructions: { text: 'x' } }
  assert.equal(api.withThreadDeveloperInstructions('thread/start', nonString), nonString)
  const numeric = { developerInstructions: 42 }
  assert.equal(api.withThreadDeveloperInstructions('thread/fork', numeric), numeric)
  const nullExisting = api.withThreadDeveloperInstructions('thread/start', { developerInstructions: null, cwd: '/work' })
  assert.equal(nullExisting.developerInstructions, api.THREAD_DEVELOPER_INSTRUCTIONS)

  for (const method of ['turn/start', 'thread/list', 'thread/settings/update', 'account/rateLimits/read']) {
    const params = { threadId: 'thread-1' }
    assert.equal(api.withThreadDeveloperInstructions(method, params), params)
    assert.equal('developerInstructions' in params, false)
  }
  for (const value of [null, undefined, 'thread/start', [], 42]) {
    assert.equal(api.withThreadDeveloperInstructions('thread/start', value), value)
  }

  const resumeResult = await api.rpc('thread/resume', { threadId: 'thread-rpc-1' }, { source: 'test' })
  assert.deepEqual(resumeResult, { saved: true })
  assert.equal(fetchCalls.length, 1)
  assert.equal(fetchCalls[0].url, '/api/plugin-codex/rpc')
  assert.equal(fetchCalls[0].options.method, 'POST')
  assert.equal(fetchCalls[0].options.headers['content-type'], 'application/json')
  assert.deepEqual(fetchCalls[0].body, {
    method: 'thread/resume',
    params: { threadId: 'thread-rpc-1', developerInstructions: api.THREAD_DEVELOPER_INSTRUCTIONS },
    audit: { source: 'test' },
  })

  await api.rpc('thread/fork', { threadId: 'thread-rpc-2', developerInstructions: '  已有说明  ' })
  assert.deepEqual(fetchCalls[1].body.params, {
    threadId: 'thread-rpc-2',
    developerInstructions: '已有说明\n\n' + api.THREAD_DEVELOPER_INSTRUCTIONS,
  })
  assert.equal('audit' in fetchCalls[1].body, false)

  await api.rpc('turn/start', { threadId: 'thread-rpc-3', input: [] })
  assert.deepEqual(fetchCalls[2].body, { method: 'turn/start', params: { threadId: 'thread-rpc-3', input: [] } })
  assert.equal('developerInstructions' in fetchCalls[2].body.params, false)
  assert.equal(api.THREAD_DEVELOPER_INSTRUCTIONS.length, 871)
})

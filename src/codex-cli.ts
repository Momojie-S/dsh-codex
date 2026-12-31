/**
 * codex CLI 的 exec 封装：把 "codex exec / exec resume" 当作子进程调用，解析 --json 事件流。
 * 工具路径默认带 --remote 指向独立 Codex app-server，因此和网页共用同一套服务端、历史与代理出口。
 */

import { spawn, type ChildProcess } from 'node:child_process'

export const DEFAULT_CLI_TIMEOUT_MS = 15 * 60 * 1000
const MAX_STDOUT_BYTES = 8 * 1024 * 1024
const MAX_STDERR_CHARS = 16000

export interface ExecArgsOptions {
  /** 已有线程/会话 id；给出时走 `exec resume`。 */
  sessionId?: string
  /** 覆盖模型。 */
  model?: string
  /** 独立 app-server 的 WebSocket 地址；空则本地模式（CLI 自己管状态与网络）。 */
  appServerUrl?: string
}

/** 构造 codex 命令行参数（不含可执行文件本身）。prompt 一律走 stdin，不进参数表。 */
export function buildExecArgs(options: ExecArgsOptions): string[] {
  const args: string[] = ['-a', 'never', 'exec']
  if (options.sessionId !== undefined && options.sessionId !== '') {
    args.push('resume')
  }
  if (options.appServerUrl !== undefined && options.appServerUrl !== '') {
    args.push('--remote', options.appServerUrl)
  }
  args.push('--json', '--skip-git-repo-check')
  if (options.model !== undefined && options.model !== '') {
    args.push('--model', options.model)
  }
  if (options.sessionId !== undefined && options.sessionId !== '') {
    args.push(options.sessionId)
  }
  return args
}

export interface ParsedCodexOutput {
  threadId: string | null
  messages: string[]
  finalMessage: string
  usage: Record<string, unknown> | null
  errors: string[]
  turnsCompleted: number
  eventCount: number
  rawNonJsonLines: string[]
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function messageFromError(value: unknown): string {
  if (typeof value === 'string') return value
  const record = asRecord(value)
  if (record === null) return JSON.stringify(value)
  if (typeof record.message === 'string' && record.message !== '') return record.message
  if (typeof record.error === 'string') return record.error
  return JSON.stringify(value)
}

/** 解析 codex exec --json 的 JSONL 输出。非 JSON 行保留前若干条用于诊断。 */
export function parseCodexOutput(stdout: string): ParsedCodexOutput {
  const result: ParsedCodexOutput = {
    threadId: null,
    messages: [],
    finalMessage: '',
    usage: null,
    errors: [],
    turnsCompleted: 0,
    eventCount: 0,
    rawNonJsonLines: [],
  }
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (line === '') continue
    let event: Record<string, unknown> | null
    try {
      event = asRecord(JSON.parse(line))
    } catch {
      if (result.rawNonJsonLines.length < 5) result.rawNonJsonLines.push(line.slice(0, 500))
      continue
    }
    if (event === null) continue
    result.eventCount++
    const type = typeof event.type === 'string' ? event.type : ''
    if (type === 'thread.started' && typeof event.thread_id === 'string') {
      result.threadId = event.thread_id
      continue
    }
    if (type === 'turn.completed') {
      result.turnsCompleted++
      const usage = asRecord(event.usage)
      if (usage !== null) result.usage = usage
      continue
    }
    if (type === 'turn.failed') {
      const error = asRecord(event.error)
      result.errors.push(error !== null ? messageFromError(error) : messageFromError(event))
      continue
    }
    if (type === 'error') {
      result.errors.push(typeof event.message === 'string' ? event.message : messageFromError(event))
      continue
    }
    if (type === 'item.completed' || type === 'item.updated') {
      const item = asRecord(event.item)
      if (item === null) continue
      if (item.type === 'agent_message' && typeof item.text === 'string') {
        if (type === 'item.completed') result.messages.push(item.text)
      }
      continue
    }
  }
  result.finalMessage = result.messages.length > 0 ? result.messages[result.messages.length - 1] ?? '' : ''
  return result
}

export interface RunCodexOptions extends ExecArgsOptions {
  prompt: string
  cwd: string
  codexBin: string
  signal?: AbortSignal
  timeoutMs?: number
}

export interface RunCodexResult {
  ok: boolean
  threadId: string | null
  message: string
  messages: string[]
  usage: Record<string, unknown> | null
  exitCode: number | null
  error?: string
  stderr?: string
  timedOut?: boolean
  aborted?: boolean
}

function killTree(child: ChildProcess): void {
  if (child.pid === undefined) return
  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
      killer.on('error', () => { try { child.kill() } catch { /* 忽略 */ } })
    } catch {
      try { child.kill() } catch { /* 忽略 */ }
    }
  } else {
    try { child.kill('SIGTERM') } catch { /* 忽略 */ }
  }
}

/**
 * 启动一次 codex exec（或 exec resume），把 prompt 写入 stdin，等待结束并汇总结果。
 * 超时、调用方取消（AbortSignal）都会结束整棵子进程树。
 */
export function runCodexExec(options: RunCodexOptions): Promise<RunCodexResult> {
  return new Promise((resolve) => {
    const args = buildExecArgs(options)
    const bin = options.codexBin.trim() === '' ? 'codex' : options.codexBin.trim()
    const isJsEntry = /\.(?:mjs|cjs|js)$/i.test(bin)
    let command: string
    let spawnArgs: string[]
    let verbatim = false
    if (isJsEntry) {
      command = process.execPath
      spawnArgs = [bin, ...args]
    } else if (process.platform === 'win32' && !/\.exe$/i.test(bin)) {
      // `codex` 通常是 npm 的 .cmd 垫片：显式经 cmd.exe 执行，参数逐个加引号，避免 shell:true 的拼接告警。
      const quote = (value: string): string => (/^[A-Za-z0-9_@%+=:,./\\-]+$/.test(value) ? value : `"${value.replace(/"/g, '""')}"`)
      command = process.env.ComSpec || 'cmd.exe'
      spawnArgs = ['/d', '/s', '/c', `"${[bin, ...args].map(quote).join(' ')}"`]
      verbatim = true
    } else {
      command = bin
      spawnArgs = args
    }
    let child: ChildProcess
    try {
      child = spawn(command, spawnArgs, {
        cwd: options.cwd,
        windowsHide: true,
        windowsVerbatimArguments: verbatim,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, NODE_NO_WARNINGS: '1' },
      })
    } catch (error) {
      resolve({
        ok: false,
        threadId: null,
        message: '',
        messages: [],
        usage: null,
        exitCode: null,
        error: `无法启动 codex CLI：${error instanceof Error ? error.message : String(error)}`,
      })
      return
    }

    let stdout = ''
    let stdoutBytes = 0
    let stderr = ''
    let settled = false
    let timedOut = false
    let aborted = false
    let overflow = false

    const timeoutMs = options.timeoutMs ?? DEFAULT_CLI_TIMEOUT_MS
    const timer = setTimeout(() => {
      if (settled) return
      timedOut = true
      killTree(child)
    }, timeoutMs)

    const onAbort = (): void => {
      if (settled) return
      aborted = true
      killTree(child)
    }
    if (options.signal !== undefined) {
      if (options.signal.aborted) onAbort()
      else options.signal.addEventListener('abort', onAbort, { once: true })
    }

    child.stdout?.on('data', (chunk: Buffer | string) => {
      const text = chunk.toString()
      stdoutBytes += text.length
      if (stdoutBytes <= MAX_STDOUT_BYTES) stdout += text
      else if (!overflow) {
        overflow = true
        // 保留已有内容，但不再追加；解析结果会标记不完整。
      }
    })
    child.stderr?.on('data', (chunk: Buffer | string) => {
      if (stderr.length < MAX_STDERR_CHARS) stderr += chunk.toString()
    })
    child.stdin?.on('error', () => { /* 子进程提前退出时的 EPIPE 忽略 */ })
    child.on('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
      resolve({
        ok: false,
        threadId: null,
        message: '',
        messages: [],
        usage: null,
        exitCode: null,
        error: `无法启动 codex CLI：${error.message}`,
      })
    })
    child.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
      const parsed = parseCodexOutput(stdout)
      const stderrText = stderr.trim().slice(0, 4000)
      const problems = [...parsed.errors]
      if (overflow) problems.push('codex CLI 输出超过 8 MiB 上限，结果已截断。')
      if (timedOut) problems.push(`codex exec 超时（${Math.round(timeoutMs / 1000)} 秒），已终止。`)
      if (aborted) problems.push('codex exec 已被调用方取消。')
      if (problems.length === 0 && code !== 0) problems.push(`codex CLI 退出码 ${String(code)}`)
      if (problems.length === 0 && parsed.threadId === null) problems.push('codex CLI 没有报告线程 id。')
      const ok = problems.length === 0 && code === 0
      const result: RunCodexResult = {
        ok,
        threadId: parsed.threadId,
        message: parsed.finalMessage,
        messages: parsed.messages,
        usage: parsed.usage,
        exitCode: code,
      }
      if (ok) {
        if (stderrText !== '') result.stderr = stderrText.slice(0, 1000)
      } else {
        result.error = problems.join('；') || 'codex exec 失败'
        if (stderrText !== '') result.stderr = stderrText
        if (parsed.rawNonJsonLines.length > 0) result.error += `（非 JSON 输出：${parsed.rawNonJsonLines[0].slice(0, 200)}）`
      }
      if (timedOut) result.timedOut = true
      if (aborted) result.aborted = true
      resolve(result)
    })

    try {
      child.stdin?.end(options.prompt)
    } catch { /* 忽略写入异常，由 close/error 收尾 */ }
  })
}

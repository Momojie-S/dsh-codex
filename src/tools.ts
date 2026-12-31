/**
 * 面向 Agent 的 Codex 工具：codex_exec（封装官方 codex CLI 的非交互 exec / exec resume）
 * 与 codex_threads（经独立 Codex 服务端查看会话列表与历史，便于发现可续接的 threadId）。
 */

import { existsSync, statSync } from 'node:fs'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { runCodexExec } from './codex-cli.js'
import type { CodexBridge } from './bridge.js'

export interface CodexToolOptions {
  /** 每次调用时读取当前配置（volatile 字段可在设置页热改）。 */
  getCodexBin(): string
  getAppServerUrl(): string
  getDefaultCwd(): string
  bridge: () => CodexBridge
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}…(已截断)`
}

function renderJson(_args: unknown, value: unknown): Array<{ type: 'text'; text: string }> {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

function contentText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const part of content) {
    const record = asRecord(part)
    if (record === null) continue
    if (record.type === 'text' && typeof record.text === 'string') parts.push(record.text)
    else if (record.type === 'image') parts.push('[图片]')
    else if (record.type === 'localImage') parts.push('[本地图片]')
  }
  return parts.join('\n')
}

function summarizeItem(raw: unknown): Record<string, unknown> {
  const item = asRecord(raw)
  if (item === null) return { type: 'unknown' }
  const type = asText(item.type) || 'unknown'
  const base: Record<string, unknown> = { type }
  if (typeof item.id === 'string') base.id = item.id
  switch (type) {
    case 'userMessage':
      base.text = truncate(contentText(item.content), 2000)
      break
    case 'agentMessage':
      base.text = truncate(asText(item.text), 4000)
      break
    case 'reasoning': {
      const summary = Array.isArray(item.summary)
        ? item.summary.map((entry) => asText(asRecord(entry)?.text)).filter((text) => text !== '').join('\n')
        : ''
      const content = Array.isArray(item.content)
        ? item.content.map((entry) => asText(asRecord(entry)?.text)).filter((text) => text !== '').join('\n')
        : ''
      if (summary !== '') base.summary = truncate(summary, 2000)
      if (content !== '') base.text = truncate(content, 2000)
      break
    }
    case 'commandExecution':
      base.command = truncate(asText(item.command), 2000)
      base.status = item.status
      if (item.exitCode !== undefined) base.exitCode = item.exitCode
      if (typeof item.aggregatedOutput === 'string' && item.aggregatedOutput !== '') {
        base.output = truncate(item.aggregatedOutput, 3000)
      }
      break
    case 'fileChange':
      base.status = item.status
      base.files = Array.isArray(item.changes)
        ? item.changes.map((entry) => asRecord(entry)?.path).filter((path): path is string => typeof path === 'string')
        : []
      break
    case 'mcpToolCall':
      base.server = item.server
      base.tool = item.tool
      base.status = item.status
      if (item.error !== undefined) base.error = truncate(JSON.stringify(item.error), 1500)
      break
    case 'webSearch':
      base.query = asText(item.query)
      break
    case 'plan':
      base.text = truncate(asText(item.text), 3000)
      break
    default:
      base.summary = truncate(JSON.stringify(item), 1000)
  }
  return base
}

function summarizeThread(raw: unknown): Record<string, unknown> {
  const thread = asRecord(raw)
  if (thread === null) return {}
  const status = asRecord(thread.status)
  return {
    id: thread.id,
    name: thread.name ?? null,
    preview: typeof thread.preview === 'string' ? truncate(thread.preview, 200) : '',
    cwd: thread.cwd ?? null,
    model: thread.model ?? null,
    modelProvider: thread.modelProvider ?? null,
    updatedAt: thread.updatedAt ?? null,
    status: status !== null ? status.type ?? null : null,
  }
}

/** 在一个 agent 作用域里注册 Codex 工具。返回一次性释放函数。 */
export function registerCodexTools(agent: Agent, options: CodexToolOptions): () => void {
  const execTool = defineTool({
    name: 'codex_exec',
    description:
      '通过官方 codex CLI 的 exec 发起或续接一个 Codex 对话（默认连接到独立 Codex 服务端，与 Codex 网页共用历史）。'
      + '适合把一整块独立任务交给 Codex 执行并把它的最终答复拿回来；prompt 要写清目标与全部必要上下文。'
      + '返回 threadId 与最终答复；要继续同一对话时把该 threadId 作为 sessionId 再调用。'
      + 'Codex 非交互运行，需要人工审批的命令会被拒绝；它也会出现在 Codex 网页的会话列表里。',
    parameters: {
      prompt: { type: 'string', required: true, description: '发给 Codex 的完整任务指令' },
      sessionId: { type: 'string', description: '已有 Codex 线程 id（上一次返回的 threadId）；省略则开新对话' },
      cwd: { type: 'string', description: '工作目录；省略时用当前 DSH 会话的工作目录' },
      model: { type: 'string', description: '可选模型 id；省略时用 Codex 当前配置的模型' },
    },
    output: { schema: { type: 'object', additionalProperties: true }, render: renderJson },
    isConcurrencySafe: () => false,
    async execute(rawArgs, exec): Promise<Record<string, JsonValue>> {
      const args = asRecord(rawArgs) ?? {}
      const prompt = asText(args.prompt)
      if (prompt.trim() === '') {
        return { ok: false, error: 'prompt 必填' }
      }
      const sessionId = asText(args.sessionId).trim()
      const model = asText(args.model).trim()
      let cwd = asText(args.cwd).trim()
      if (cwd === '') {
        try {
          cwd = asText((agent.session as unknown as { header?: { cwd?: unknown } }).header?.cwd).trim()
        } catch { /* 会话信息不可读时退回配置/进程目录 */ }
      }
      if (cwd === '') cwd = options.getDefaultCwd()
      if (!existsSync(cwd) || !statSync(cwd).isDirectory()) {
        return { ok: false, error: `工作目录不存在或不是目录：${cwd}` }
      }
      const result = await runCodexExec({
        prompt,
        cwd,
        codexBin: options.getCodexBin(),
        appServerUrl: options.getAppServerUrl(),
        ...(sessionId !== '' ? { sessionId } : {}),
        ...(model !== '' ? { model } : {}),
        signal: exec.signal,
      })
      return result as unknown as Record<string, JsonValue>
    },
  })

  const threadsTool = defineTool({
    name: 'codex_threads',
    description:
      '查看独立 Codex 服务端的会话：action=list 列出最近的 Codex 线程（可按标题搜索），action=read 读取某个线程的对话与工具执行摘要。'
      + '用于找到可交给 codex_exec 续接的 sessionId，或了解 Codex 网页/CLI 上的对话进展。',
    parameters: {
      action: { type: 'string', required: true, enum: ['list', 'read'], description: 'list=会话列表；read=读取指定会话摘要' },
      threadId: { type: 'string', description: '要读取的线程 id（read 必填）' },
      limit: { type: 'integer', description: 'list 返回条数，默认 15，范围 1-100' },
      search: { type: 'string', description: 'list 时按标题搜索的关键词（可选）' },
    },
    output: { schema: { type: 'object', additionalProperties: true }, render: renderJson },
    isConcurrencySafe: () => true,
    async execute(rawArgs): Promise<Record<string, JsonValue>> {
      const args = asRecord(rawArgs) ?? {}
      const action = asText(args.action)
      const bridge = options.bridge()
      try {
        if (action === 'list') {
          const rawLimit = typeof args.limit === 'number' ? Math.floor(args.limit) : 15
          const limit = Math.min(100, Math.max(1, rawLimit))
          const search = asText(args.search).trim()
          const response = asRecord(await bridge.request('thread/list', {
            limit,
            ...(search !== '' ? { searchTerm: search } : {}),
          })) ?? {}
          const data = Array.isArray(response.data) ? response.data : []
          return {
            ok: true,
            threads: data.map(summarizeThread),
            nextCursor: response.nextCursor ?? null,
          } as unknown as Record<string, JsonValue>
        }
        if (action === 'read') {
          const threadId = asText(args.threadId).trim()
          if (threadId === '') return { ok: false, error: 'action=read 时 threadId 必填' }
          const response = asRecord(await bridge.request('thread/read', { threadId, includeTurns: true })) ?? {}
          const thread = asRecord(response.thread) ?? {}
          const turns = Array.isArray(thread.turns) ? thread.turns.slice(-12) : []
          return {
            ok: true,
            thread: summarizeThread(thread),
            turns: turns.map((rawTurn) => {
              const turn = asRecord(rawTurn) ?? {}
              const items = Array.isArray(turn.items) ? turn.items.slice(-40) : []
              const errorRecord = asRecord(turn.error)
              return {
                id: turn.id,
                status: turn.status,
                ...(errorRecord !== null ? { error: errorRecord.message ?? JSON.stringify(errorRecord) } : {}),
                items: items.map(summarizeItem),
              }
            }),
          } as unknown as Record<string, JsonValue>
        }
        return { ok: false, error: 'action 必须是 list 或 read' }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    },
  })

  const disposers = [
    agent.ctx.tools.register(execTool),
    agent.ctx.tools.register(threadsTool),
  ]
  return () => { for (const dispose of disposers) { try { dispose() } catch { /* 忽略 */ } } }
}

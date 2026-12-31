/**
 * 中断回合（turn/interrupt）的结构化审计日志。
 *
 * 只在 host 侧记录经过筛选的字段：不记录提示词、回复正文、后端错误消息或浏览器附带的其它元数据。
 * 参考 codex-web 的 interruption audit log：一次停止请求记录 received 与 completed 两条事件，
 * 终态事件带耗时；浏览器连接断开时落为 connection_closed。
 */

import { randomUUID } from 'node:crypto'

export const INTERRUPT_METHOD = 'turn/interrupt'
export const INTERRUPT_AUDIT_SOURCE = 'composer_stop_button'
export const INTERRUPT_AUDIT_UNATTRIBUTED = 'unattributed_client'
export const MAX_AUDIT_IDENTIFIER_CHARS = 256

export type InterruptAuditSource = typeof INTERRUPT_AUDIT_SOURCE | typeof INTERRUPT_AUDIT_UNATTRIBUTED
export type InterruptAuditOutcome = 'succeeded' | 'backend_error' | 'connection_closed'

export interface InterruptAuditRecord {
  auditId: string
  requestId: number | null
  threadId: string | null
  turnId: string | null
  source: InterruptAuditSource
  connectionId: string
}

export interface InterruptAuditEvent {
  timestamp: string
  event: 'turn_interrupt'
  phase: 'received' | 'completed'
  outcome: 'received' | InterruptAuditOutcome
  auditId: string
  requestId: number | null
  threadId: string | null
  turnId: string | null
  source: InterruptAuditSource
  connectionId: string
  durationMs?: number
}

export function newAuditId(): string {
  return randomUUID().replace(/-/g, '')
}

/** 审计标识只接受非空且不超过 256 字符的字符串；其它值记为缺失。 */
export function sanitizeAuditIdentifier(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_AUDIT_IDENTIFIER_CHARS) return null
  return value
}

/** 只识别已知来源；缺失或未知元数据一律视为 unattributed_client。 */
export function createInterruptAuditRecord(
  method: string,
  params: unknown,
  meta: unknown,
  options: { auditId: string; fallbackConnectionId: string },
): InterruptAuditRecord | null {
  if (method !== INTERRUPT_METHOD) return null
  const safeParams = params !== null && typeof params === 'object' && !Array.isArray(params) ? params as Record<string, unknown> : {}
  const metadata = meta !== null && typeof meta === 'object' && !Array.isArray(meta) ? meta as Record<string, unknown> : null
  const source: InterruptAuditSource = metadata && metadata.source === INTERRUPT_AUDIT_SOURCE
    ? INTERRUPT_AUDIT_SOURCE
    : INTERRUPT_AUDIT_UNATTRIBUTED
  const connectionId = sanitizeAuditIdentifier(metadata && metadata.connectionId) || options.fallbackConnectionId
  return {
    auditId: options.auditId,
    requestId: null,
    threadId: sanitizeAuditIdentifier(safeParams.threadId),
    turnId: sanitizeAuditIdentifier(safeParams.turnId),
    source,
    connectionId,
  }
}

export function interruptAuditEvent(
  record: InterruptAuditRecord,
  outcome: 'received' | InterruptAuditOutcome,
  durationMs?: number,
): InterruptAuditEvent {
  const event: InterruptAuditEvent = {
    timestamp: new Date().toISOString(),
    event: 'turn_interrupt',
    phase: outcome === 'received' ? 'received' : 'completed',
    outcome,
    auditId: record.auditId,
    requestId: record.requestId,
    threadId: record.threadId,
    turnId: record.turnId,
    source: record.source,
    connectionId: record.connectionId,
  }
  if (outcome !== 'received' && typeof durationMs === 'number' && Number.isFinite(durationMs)) {
    event.durationMs = Math.max(0, Math.round(durationMs))
  }
  return event
}

/** 日志行固定为 audit_event=<紧凑 JSON>；键按字典序输出，便于日志检索。 */
export function formatInterruptAuditLine(event: InterruptAuditEvent): string {
  const sorted: Record<string, unknown> = {}
  for (const key of Object.keys(event).sort()) sorted[key] = (event as unknown as Record<string, unknown>)[key]
  return `audit_event=${JSON.stringify(sorted)}`
}

/**
 * 归类 host 到 Codex 桥接失败：
 * - 服务未配置/未连接/连接断开或超时 -> connection_closed；
 * - app-server 返回的 JSON-RPC 错误（带 code）及其它失败 -> backend_error。
 * 不把错误消息本身写进审计事件。
 */
export function classifyInterruptFailure(error: unknown): InterruptAuditOutcome {
  if (error !== null && typeof error === 'object' && 'code' in error) return 'backend_error'
  const message = error instanceof Error ? error.message : (typeof error === 'string' ? error : '')
  if (
    message === 'Codex 服务端未连接'
    || message.startsWith('未配置 Codex 服务地址')
    || message.startsWith('正在连接 Codex 服务端')
    || message.startsWith('Codex 服务端未连接（')
    || message.startsWith('Codex 服务端连接已断开')
    || message.startsWith('连接 Codex 服务端超时')
    || message.startsWith('插件已卸载')
    || message.startsWith('服务地址已变更')
  ) return 'connection_closed'
  return 'backend_error'
}

/** 一次中断请求的 received/completed 成对事件；重复终态只记录第一次。 */
export class InterruptAuditSession {
  private readonly startedAt: number
  private receivedLogged = false
  private terminalOutcome: InterruptAuditOutcome | null = null

  constructor(
    readonly record: InterruptAuditRecord,
    private readonly emit: (line: string) => void,
    private readonly now: () => number = Date.now,
  ) {
    this.startedAt = this.now()
  }

  get finished(): boolean {
    return this.terminalOutcome !== null
  }

  /** 记录收到请求，并补上 bridge 分配的 JSON-RPC 请求 id（若已产生）。 */
  received(requestId?: number | null): void {
    if (this.receivedLogged) return
    if (typeof requestId === 'number' && Number.isFinite(requestId)) this.record.requestId = requestId
    this.receivedLogged = true
    this.emit(formatInterruptAuditLine(interruptAuditEvent(this.record, 'received')))
  }

  /** 写入唯一终态事件；未记录 received 时先补 received，保证日志成对。 */
  finish(outcome: InterruptAuditOutcome): void {
    if (this.terminalOutcome !== null) return
    this.received()
    this.terminalOutcome = outcome
    const durationMs = Math.max(0, Math.round(this.now() - this.startedAt))
    this.emit(formatInterruptAuditLine(interruptAuditEvent(this.record, outcome, durationMs)))
  }

  /** 浏览器侧 HTTP 连接在响应前关闭：记为 connection_closed，后续后端结果不再追加终态。 */
  clientClosed(): void {
    this.finish('connection_closed')
  }
}

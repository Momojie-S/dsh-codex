/**
 * Host half of @momojie-s/dsh-codex.
 *
 * - Connects to the independently managed Codex app-server (default ws://127.0.0.1:21015) and exposes
 *   browser routes under /api/plugin-codex: status, SSE events, JSON-RPC forwarding, approval responses.
 * - Registers the codex_exec / codex_threads agent tools for every created agent.
 * - Never stores Codex conversations or history; never enforces proxy settings itself — the Codex server
 *   and CLI reach the network through the workbench egress gateway via ~/.codex/.env.
 */

import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context, Volatile } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import z from '@deepseek-ai/schemastery'
import { CodexBridge, type BridgeEvent } from './bridge.js'
import {
  classifyInterruptFailure,
  createInterruptAuditRecord,
  INTERRUPT_METHOD,
  InterruptAuditSession,
  newAuditId,
} from './interrupt-audit.js'
import { registerCodexTools } from './tools.js'
import { MAX_UPLOAD_BYTES, saveUpload } from './uploads.js'

export const name = 'dsh-codex'
export const inject = ['webServer']

export interface Config {
  /** 独立 Codex app-server 的 WebSocket 地址；空字符串表示不连接（页面显示未配置，CLI 工具走本地模式）。 */
  appServerUrl: Volatile<string | undefined>
  /** codex CLI 可执行文件名或绝对路径。 */
  codexBin: Volatile<string | undefined>
  /** 页面新建对话的默认工作目录；空 = 当前用户主目录。 */
  defaultCwd: Volatile<string | undefined>
  /** 图片附件保存目录；空 = DSH 数据目录（DSH_HOME 或 ~/.dsh）下的 codex-uploads。 */
  uploadDir: Volatile<string | undefined>
}

export const Config = z.object({
  appServerUrl: z.string().default('ws://127.0.0.1:21015').description('独立 Codex app-server 的 WebSocket 地址').volatile(),
  codexBin: z.string().default('codex').description('codex CLI 可执行文件名或绝对路径').volatile(),
  defaultCwd: z.string().default('').description('新建 Codex 对话的默认工作目录；空=用户主目录').volatile(),
  uploadDir: z.string().default('').description('图片附件保存目录；空=DSH 数据目录下的 codex-uploads').volatile(),
})

const BASE = '/api/plugin-codex'
const DEFAULT_APP_SERVER_URL = 'ws://127.0.0.1:21015'
const MAX_BODY_BYTES = 8 * 1024 * 1024
const PLUGIN_VERSION = '0.2.0'

function logOf(ctx: Context): (level: 'info' | 'warn' | 'error', message: string) => void {
  return (level, message) => {
    try {
      const logger = (ctx as unknown as { logger?: Record<string, (text: string) => void> }).logger
      const fn = logger?.[level]
      if (typeof fn === 'function') fn.call(logger, `dsh-codex: ${message}`)
    } catch { /* 日志失败不影响主流程 */ }
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  if (res.writableEnded) return
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(body))
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let failed = false
    req.on('data', (chunk: Buffer | string) => {
      if (failed) return
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      size += buffer.length
      if (size > MAX_BODY_BYTES) {
        failed = true
        reject(new Error('请求体过大'))
        req.resume()
        return
      }
      chunks.push(buffer)
    })
    req.on('end', () => {
      if (failed) return
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (text === '') { resolve({}); return }
      try { resolve(JSON.parse(text)) } catch { reject(new Error('请求体不是合法 JSON')) }
    })
    req.on('error', (error) => { if (!failed) reject(error) })
  })
}

function readBinaryBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolveBody, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let failed = false
    req.on('data', (chunk: Buffer | string) => {
      if (failed) return
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      size += buffer.length
      if (size > limit) {
        failed = true
        const error = new Error('上传内容过大') as Error & { code?: string }
        error.code = 'UPLOAD_TOO_LARGE'
        reject(error)
        req.resume()
        return
      }
      chunks.push(buffer)
    })
    req.on('end', () => { if (!failed) resolveBody(Buffer.concat(chunks)) })
    req.on('error', (error) => { if (!failed) reject(error) })
  })
}

function volValue(ref: unknown): unknown {
  if (ref !== null && typeof ref === 'object' && typeof (ref as { get?: unknown }).get === 'function') {
    try { return (ref as { get(): unknown }).get() } catch { return undefined }
  }
  return ref
}

export function apply(ctx: Context, config: Config): void {
  const log = logOf(ctx)

  /** 每次读取当前 volatile 配置，设置页热改即可生效。 */
  const appServerUrl = (): string => {
    const value = volValue(config.appServerUrl)
    return typeof value === 'string' ? value.trim() : DEFAULT_APP_SERVER_URL
  }
  const codexBin = (): string => {
    const value = volValue(config.codexBin)
    const text = typeof value === 'string' ? value.trim() : ''
    return text === '' ? 'codex' : text
  }
  const defaultCwd = (): string => {
    const value = volValue(config.defaultCwd)
    const text = typeof value === 'string' ? value.trim() : ''
    return text === '' ? homedir() : text
  }
  const uploadDir = (): string => {
    const value = volValue(config.uploadDir)
    const text = typeof value === 'string' ? value.trim() : ''
    if (text !== '') return resolve(text)
    const envHome = (process.env.DSH_HOME || '').trim()
    const home = envHome === '' ? join(homedir(), '.dsh') : resolve(envHome)
    return join(home, 'codex-uploads')
  }

  const bridge = new CodexBridge(appServerUrl, log)
  const sseClients = new Set<ServerResponse>()
  const routeDisposers: Array<() => void> = []

  const broadcast = (event: BridgeEvent): void => {
    const frame = `data: ${JSON.stringify(event)}\n\n`
    for (const client of [...sseClients]) {
      try { client.write(frame) } catch { sseClients.delete(client) }
    }
  }
  const unsubscribeBridge = bridge.subscribe((event) => broadcast(event))

  // ---- HTTP routes -------------------------------------------------------

  const statusHandler = (_req: IncomingMessage, res: ServerResponse): void => {
    sendJson(res, 200, {
      ok: true,
      ...bridge.snapshot(),
      config: {
        appServerUrl: appServerUrl(),
        codexBin: codexBin(),
        defaultCwd: defaultCwd(),
      },
      plugin: { name: '@momojie-s/dsh-codex', version: PLUGIN_VERSION },
    })
  }

  const eventsHandler = (req: IncomingMessage, res: ServerResponse): void => {
    if (req.method !== 'GET') {
      res.setHeader('allow', 'GET')
      sendJson(res, 405, { ok: false, error: '只支持 GET' })
      return
    }
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-transform',
      'connection': 'keep-alive',
      'x-accel-buffering': 'no',
    })
    res.write('retry: 2000\n\n')
    const send = (event: unknown): void => {
      try { res.write(`data: ${JSON.stringify(event)}\n\n`) } catch { /* 已断开 */ }
    }
    sseClients.add(res)
    send({ type: 'status', status: bridge.snapshot() })
    send({ type: 'server-requests', requests: bridge.pendingRequests() })
    const ping = setInterval(() => { try { res.write(': ping\n\n') } catch { /* 忽略 */ } }, 15000)
    const cleanup = (): void => { clearInterval(ping); sseClients.delete(res) }
    req.on('close', cleanup)
    res.on('error', cleanup)
  }

  const rpcHandler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.method !== 'POST') {
      res.setHeader('allow', 'POST')
      sendJson(res, 405, { ok: false, error: '只支持 POST' })
      return
    }
    let body: unknown
    try { body = await readJsonBody(req) } catch (error) {
      sendJson(res, 400, { ok: false, error: errorText(error) })
      return
    }
    const record = body !== null && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {}
    const method = typeof record.method === 'string' ? record.method.trim() : ''
    if (method === '') {
      sendJson(res, 400, { ok: false, error: 'method 必填' })
      return
    }
    // 不维护 RPC 方法白名单：该路由与 DSH Web 其他接口共享同一套登录/鉴权，
    // Codex 的新旧方法全部透传，功能面随 Codex 版本自动放开，不在插件侧阉割。
    const rawParams = record.params
    const params = rawParams !== null && typeof rawParams === 'object' && !Array.isArray(rawParams) ? rawParams : {}
    let audit: InterruptAuditSession | null = null
    if (method === INTERRUPT_METHOD) {
      const auditRecord = createInterruptAuditRecord(method, params, record.audit, {
        auditId: newAuditId(),
        fallbackConnectionId: newAuditId(),
      })
      if (auditRecord) {
        audit = new InterruptAuditSession(auditRecord, (line) => {
          // DSH Web 默认没有注册控制台日志导出器，ctx.logger.info 只进内存缓冲、不会出现在应用日志；
          // 直接写 host 进程 stderr，让审计行进入 dsh web 的 server-err.log（与运维输出同一去向）。
          try { process.stderr.write(`dsh-codex: ${line}\n`) } catch { /* 日志输出失败不影响请求 */ }
        })
      }
    }
    const onAuditClientClose = (): void => { audit?.clientClosed() }
    if (audit) res.once('close', onAuditClientClose)
    try {
      const result = await bridge.request(method, params, undefined, (requestId) => { audit?.received(requestId) })
      audit?.received()
      audit?.finish('succeeded')
      sendJson(res, 200, { ok: true, result: result ?? null })
    } catch (error) {
      audit?.received()
      audit?.finish(classifyInterruptFailure(error))
      const typed = error as Error & { code?: unknown; data?: unknown; codexErrorInfo?: unknown }
      sendJson(res, 200, {
        ok: false,
        error: {
          message: errorText(error),
          ...(typed.code !== undefined ? { code: typed.code } : {}),
          ...(typed.data !== undefined ? { data: typed.data } : {}),
          ...(typed.codexErrorInfo !== undefined ? { codexErrorInfo: typed.codexErrorInfo } : {}),
        },
      })
    } finally {
      if (audit) res.off('close', onAuditClientClose)
    }
  }

  const respondHandler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.method !== 'POST') {
      res.setHeader('allow', 'POST')
      sendJson(res, 405, { ok: false, error: '只支持 POST' })
      return
    }
    let body: unknown
    try { body = await readJsonBody(req) } catch (error) {
      sendJson(res, 400, { ok: false, error: errorText(error) })
      return
    }
    const record = body !== null && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {}
    const requestId = typeof record.requestId === 'string' ? record.requestId : ''
    if (requestId === '') {
      sendJson(res, 400, { ok: false, error: 'requestId 必填' })
      return
    }
    let handled: boolean
    if (record.error !== undefined && record.error !== null) {
      const err = record.error as { code?: unknown; message?: unknown }
      const code = typeof err.code === 'number' ? err.code : -32603
      const message = typeof err.message === 'string' ? err.message : '用户拒绝'
      handled = bridge.respondError(requestId, code, message)
    } else {
      handled = bridge.respond(requestId, record.result === undefined ? null : record.result)
    }
    if (!handled) {
      sendJson(res, 404, { ok: false, error: '该请求已失效或不存在' })
      return
    }
    sendJson(res, 200, { ok: true })
  }

  const uploadsHandler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.method !== 'POST') {
      res.setHeader('allow', 'POST')
      sendJson(res, 405, { ok: false, error: '只支持 POST' })
      return
    }
    const url = new URL(req.url || '/', 'http://localhost')
    const name = url.searchParams.get('name') || ''
    if (name.trim() === '') {
      sendJson(res, 400, { ok: false, error: '缺少文件名' })
      return
    }
    const contentType = typeof req.headers['content-type'] === 'string' ? req.headers['content-type'] : ''
    let data: Buffer
    try {
      data = await readBinaryBody(req, MAX_UPLOAD_BYTES)
    } catch (error) {
      const code = (error as { code?: unknown }).code
      if (code === 'UPLOAD_TOO_LARGE') sendJson(res, 413, { ok: false, error: '图片附件不能超过 10 MiB' })
      else sendJson(res, 400, { ok: false, error: errorText(error) })
      return
    }
    if (data.length === 0) {
      sendJson(res, 400, { ok: false, error: '文件内容为空' })
      return
    }
    try {
      const file = await saveUpload(uploadDir(), name, data, contentType)
      sendJson(res, 200, { ok: true, file })
    } catch (error) {
      log('error', `保存附件失败：${errorText(error)}`)
      sendJson(res, 500, { ok: false, error: '保存附件失败' })
    }
  }

  const wrap = (handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>) => {
    return (req: IncomingMessage, res: ServerResponse): void => {
      Promise.resolve(handler(req, res)).catch((error: unknown) => {
        log('error', `路由处理失败：${errorText(error)}`)
        if (!res.headersSent) sendJson(res, 500, { ok: false, error: errorText(error) })
        else if (!res.writableEnded) res.end()
      })
    }
  }

  routeDisposers.push(ctx.webServer.register({ kind: 'exact', path: `${BASE}/status`, handler: wrap(statusHandler) }))
  routeDisposers.push(ctx.webServer.register({ kind: 'exact', path: `${BASE}/events`, handler: wrap(eventsHandler) }))
  routeDisposers.push(ctx.webServer.register({ kind: 'exact', path: `${BASE}/rpc`, handler: wrap(rpcHandler) }))
  routeDisposers.push(ctx.webServer.register({ kind: 'exact', path: `${BASE}/respond`, handler: wrap(respondHandler) }))
  routeDisposers.push(ctx.webServer.register({ kind: 'exact', path: `${BASE}/uploads`, handler: wrap(uploadsHandler) }))

  // ---- Agent tools -------------------------------------------------------

  const agentCleanups = new Map<unknown, () => void>()
  let stopping = false
  const stopCreated = ctx.on('agent/created', (payload: { agent: unknown }): undefined => {
    if (stopping) return undefined
    const agent = payload.agent as Parameters<typeof registerCodexTools>[0]
    if (agentCleanups.has(agent)) return undefined
    try {
      const cleanup = agent.ctx.effect(() => {
        const disposeTools = registerCodexTools(agent, {
          getCodexBin: codexBin,
          getAppServerUrl: appServerUrl,
          getDefaultCwd: defaultCwd,
          bridge: () => bridge,
        })
        return () => {
          disposeTools()
          agentCleanups.delete(agent)
        }
      }, 'dsh-codex.tools')
      agentCleanups.set(agent, cleanup)
    } catch (error) {
      log('warn', `为会话注册 Codex 工具失败：${errorText(error)}`)
    }
    return undefined
  })

  // ---- Lifecycle ---------------------------------------------------------

  let lastUrl = appServerUrl()
  ctx.effect(() => {
    bridge.start()
    const urlWatcher = setInterval(() => {
      if (stopping) return
      const next = appServerUrl()
      if (next !== lastUrl) {
        lastUrl = next
        log('info', `Codex 服务地址变更：${next || '(空)'}`)
        bridge.syncUrl()
      }
    }, 1500)
    return () => {
      stopping = true
      clearInterval(urlWatcher)
      try { stopCreated() } catch { /* 忽略 */ }
      for (const cleanup of [...agentCleanups.values()]) { try { cleanup() } catch { /* 忽略 */ } }
      agentCleanups.clear()
      unsubscribeBridge()
      for (const client of [...sseClients]) { try { client.end() } catch { /* 忽略 */ } }
      sseClients.clear()
      for (const dispose of routeDisposers.reverse()) { try { dispose() } catch { /* 忽略 */ } }
      bridge.stop()
    }
  }, 'dsh-codex.lifecycle')
}

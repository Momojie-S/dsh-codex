/**
 * Codex app-server WebSocket 客户端：维护到独立服务（默认 ws://127.0.0.1:21015）的 JSON-RPC 连接，
 * 转发浏览器发起的请求与 Codex 推送的通知，并把服务端反向请求（审批、提问）挂起等待浏览器应答。
 * 所有对话状态与历史都在 Codex 服务端；这里只做连接与转发，不落盘、不碰 DSH 会话。
 */

export type BridgeState = 'disconnected' | 'connecting' | 'ready'

export interface CodexServerRequest {
  requestId: string
  method: string
  params: unknown
  receivedAt: number
}

export interface BridgeStatus {
  url: string
  state: BridgeState
  connected: boolean
  serverInfo: unknown
  codexHome: string | null
  lastError: string | null
  lastConnectedAt: number | null
  reconnectAttempt: number
  pendingServerRequests: number
}

export type BridgeEvent =
  | { type: 'status'; status: BridgeStatus }
  | { type: 'notification'; method: string; params: unknown }
  | { type: 'server-request'; request: CodexServerRequest }
  | { type: 'server-request-resolved'; requestId: string }
  | { type: 'server-requests'; requests: CodexServerRequest[] }

export type BridgeLog = (level: 'info' | 'warn' | 'error', message: string) => void

interface PendingCall {
  method: string
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

interface PendingServer {
  requestId: string
  rpcId: number | string
  method: string
  params: unknown
  receivedAt: number
}

const CONNECT_TIMEOUT_MS = 8000
const HANDSHAKE_TIMEOUT_MS = 15000
const DEFAULT_REQUEST_TIMEOUT_MS = 120000

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

/** 判断一个值是否为 WebSocket 的 OPEN 状态。 */
function isOpen(socket: WebSocket | null): socket is WebSocket {
  return socket !== null && socket.readyState === 1
}

export class CodexBridge {
  private socket: WebSocket | null = null
  private state: BridgeState = 'disconnected'
  private stopped = true
  private url: string
  private serverInfo: unknown = null
  private codexHome: string | null = null
  private lastError: string | null = null
  private lastConnectedAt: number | null = null
  private reconnectAttempt = 0
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private connectTimer: ReturnType<typeof setTimeout> | null = null
  private generation = 0
  private nextId = 1
  private serverSequence = 0
  private readonly pending = new Map<number, PendingCall>()
  private readonly serverPending = new Map<string, PendingServer>()
  private readonly subscribers = new Set<(event: BridgeEvent) => void>()

  constructor(
    private readonly getUrl: () => string,
    private readonly log: BridgeLog = () => {},
  ) {
    this.url = getUrl()
  }

  /** 当前状态快照，供状态接口与 SSE 首帧使用。 */
  snapshot(): BridgeStatus {
    return {
      url: this.getUrl(),
      state: this.state,
      connected: this.state === 'ready' && isOpen(this.socket),
      serverInfo: this.serverInfo,
      codexHome: this.codexHome,
      lastError: this.lastError,
      lastConnectedAt: this.lastConnectedAt,
      reconnectAttempt: this.reconnectAttempt,
      pendingServerRequests: this.serverPending.size,
    }
  }

  /** 当前挂起的服务端请求（丢弃内部 rpcId）。 */
  pendingRequests(): CodexServerRequest[] {
    return [...this.serverPending.values()].map((entry) => ({
      requestId: entry.requestId,
      method: entry.method,
      params: entry.params,
      receivedAt: entry.receivedAt,
    }))
  }

  subscribe(listener: (event: BridgeEvent) => void): () => void {
    this.subscribers.add(listener)
    return () => { this.subscribers.delete(listener) }
  }

  private emit(event: BridgeEvent): void {
    for (const listener of [...this.subscribers]) {
      try { listener(event) } catch { /* 单个订阅者异常不影响其他订阅者 */ }
    }
  }

  private emitStatus(): void {
    this.emit({ type: 'status', status: this.snapshot() })
  }

  /** 插件加载时启动连接循环。 */
  start(): void {
    if (!this.stopped) return
    this.stopped = false
    this.url = this.getUrl()
    if (this.url === '') {
      this.state = 'disconnected'
      this.lastError = null
      this.emitStatus()
      return
    }
    this.reconnectAttempt = 0
    this.open()
  }

  /** 插件卸载时断开并拒绝所有挂起请求。 */
  stop(): void {
    this.stopped = true
    this.clearTimers()
    this.teardownSocket('插件已卸载')
    this.state = 'disconnected'
    this.lastConnectedAt = null
    this.emitStatus()
  }

  /** 配置的地址变化后（或未配置 → 有配置）重连。 */
  syncUrl(): void {
    const next = this.getUrl()
    if (this.stopped) { this.url = next; return }
    if (next === this.url && (this.state === 'ready' || this.state === 'connecting')) return
    this.url = next
    this.clearTimers()
    this.teardownSocket('服务地址已变更')
    this.reconnectAttempt = 0
    this.lastError = null
    this.lastConnectedAt = null
    if (next === '') {
      this.state = 'disconnected'
      this.emitStatus()
      return
    }
    this.open()
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null }
    if (this.connectTimer !== null) { clearTimeout(this.connectTimer); this.connectTimer = null }
  }

  private rejectPending(reason: string): void {
    for (const [id, entry] of [...this.pending]) {
      this.pending.delete(id)
      clearTimeout(entry.timer)
      const error = new Error(reason)
      entry.reject(error)
    }
  }

  private teardownSocket(reason: string): void {
    this.generation++
    const socket = this.socket
    this.socket = null
    this.rejectPending(reason)
    const hadServerPending = this.serverPending.size > 0
    this.serverPending.clear()
    if (hadServerPending) this.emit({ type: 'server-requests', requests: [] })
    if (socket !== null) {
      try { socket.close() } catch { /* 已经关闭 */ }
    }
  }

  private failAndReconnect(reason: string): void {
    if (this.stopped) return
    this.lastError = reason
    this.state = 'disconnected'
    this.emitStatus()
    this.scheduleReconnect()
  }

  private scheduleReconnect(): void {
    if (this.stopped) return
    if (this.reconnectTimer !== null) return
    const delay = Math.min(10000, 1000 * 2 ** Math.min(this.reconnectAttempt, 3))
    this.reconnectAttempt++
    this.log('warn', `连接断开（${this.lastError ?? '未知原因'}），${delay}ms 后第 ${this.reconnectAttempt} 次重连`)
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (this.stopped) return
      this.open()
    }, delay)
  }

  private open(): void {
    if (this.stopped) return
    this.clearTimers()
    const url = this.url || this.getUrl()
    this.url = url
    if (url === '') {
      this.state = 'disconnected'
      this.emitStatus()
      return
    }
    const generation = ++this.generation
    this.state = 'connecting'
    this.emitStatus()

    let socket: WebSocket
    try {
      socket = new WebSocket(url)
    } catch (error) {
      this.failAndReconnect(`无法创建 WebSocket 连接：${errorText(error)}`)
      return
    }
    this.socket = socket
    this.connectTimer = setTimeout(() => {
      if (generation !== this.generation) return
      this.connectTimer = null
      try { socket.close() } catch { /* 忽略 */ }
      this.teardownSocket('连接 Codex 服务端超时')
      this.failAndReconnect(`连接超时：${url}`)
    }, CONNECT_TIMEOUT_MS)

    socket.addEventListener('open', () => {
      if (generation !== this.generation) { try { socket.close() } catch { /* 忽略 */ } ; return }
      void this.handshake(generation, socket)
    })
    socket.addEventListener('message', (event: MessageEvent) => {
      if (generation !== this.generation) return
      this.handleMessage(event.data)
    })
    socket.addEventListener('error', () => {
      if (generation !== this.generation) return
      this.lastError = 'WebSocket 连接错误'
    })
    socket.addEventListener('close', () => {
      if (generation !== this.generation) return
      const reason = this.lastError ?? 'Codex 服务端连接已关闭'
      this.socket = null
      if (this.connectTimer !== null) { clearTimeout(this.connectTimer); this.connectTimer = null }
      this.rejectPending(`Codex 服务端连接已断开：${reason}`)
      const hadServerPending = this.serverPending.size > 0
      this.serverPending.clear()
      if (hadServerPending) this.emit({ type: 'server-requests', requests: [] })
      this.state = 'disconnected'
      this.emitStatus()
      this.scheduleReconnect()
    })
  }

  private async handshake(generation: number, socket: WebSocket): Promise<void> {
    try {
      const result = await this.sendRequest(
        'initialize',
        {
          clientInfo: { name: 'dsh_codex', title: 'DSH Codex', version: '0.2.0' },
          capabilities: { experimentalApi: true },
        },
        HANDSHAKE_TIMEOUT_MS,
      )
      if (generation !== this.generation) return
      if (this.connectTimer !== null) { clearTimeout(this.connectTimer); this.connectTimer = null }
      const info = (result ?? {}) as Record<string, unknown>
      this.serverInfo = result ?? null
      this.codexHome = typeof info.codexHome === 'string' ? info.codexHome : null
      socket.send(JSON.stringify({ method: 'initialized' }))
      this.state = 'ready'
      this.lastError = null
      this.lastConnectedAt = Date.now()
      this.reconnectAttempt = 0
      this.log('info', `已连接 Codex 服务端 ${this.url}`)
      this.emitStatus()
    } catch (error) {
      if (generation !== this.generation) return
      this.lastError = `初始化握手失败：${errorText(error)}`
      try { socket.close() } catch { /* 忽略 */ }
    }
  }

  private sendRequest(
    method: string,
    params: unknown,
    timeoutMs: number,
    onRequestId?: (id: number) => void,
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const socket = this.socket
      if (!isOpen(socket)) {
        reject(new Error('Codex 服务端未连接'))
        return
      }
      const id = this.nextId++
      if (onRequestId) {
        try { onRequestId(id) } catch { /* 审计回调失败不影响请求发送 */ }
      }
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(`Codex 服务端响应超时：${method}`))
      }, timeoutMs)
      this.pending.set(id, { method, resolve, reject, timer })
      try {
        socket.send(JSON.stringify({ id, method, params: params ?? {} }))
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  /** 向 Codex 服务端发 JSON-RPC 请求（仅在握手完成且连接存活时允许）；onRequestId 在发出前收到本次请求 id。 */
  request(
    method: string,
    params?: unknown,
    timeoutMs: number = DEFAULT_REQUEST_TIMEOUT_MS,
    onRequestId?: (id: number) => void,
  ): Promise<unknown> {
    if (this.state !== 'ready' || !isOpen(this.socket)) {
      return Promise.reject(new Error(this.describeUnavailable()))
    }
    return this.sendRequest(method, params ?? {}, timeoutMs, onRequestId)
  }

  /** 给浏览器看的未连接原因。 */
  describeUnavailable(): string {
    const url = this.getUrl()
    if (url === '') return '未配置 Codex 服务地址（appServerUrl）'
    if (this.state === 'connecting') return `正在连接 Codex 服务端（${url}）…`
    return `Codex 服务端未连接（${url}）${this.lastError ? `：${this.lastError}` : ''}`
  }

  private handleMessage(data: unknown): void {
    let message: unknown
    try {
      message = JSON.parse(typeof data === 'string' ? data : String(data))
    } catch {
      return
    }
    if (message === null || typeof message !== 'object') return
    const record = message as { id?: string | number; method?: string; params?: unknown; result?: unknown; error?: unknown }

    // 服务端发来的反向请求（带 id 且有 method）。
    if (record.id !== undefined && typeof record.method === 'string') {
      const requestId = `s${++this.serverSequence}`
      const pending: PendingServer = {
        requestId,
        rpcId: record.id,
        method: record.method,
        params: record.params,
        receivedAt: Date.now(),
      }
      this.serverPending.set(requestId, pending)
      this.emit({
        type: 'server-request',
        request: { requestId, method: pending.method, params: pending.params, receivedAt: pending.receivedAt },
      })
      return
    }

    // 客户端请求的响应。
    if (record.id !== undefined) {
      const id = typeof record.id === 'number' ? record.id : Number(record.id)
      const entry = this.pending.get(id)
      if (entry === undefined) return
      this.pending.delete(id)
      clearTimeout(entry.timer)
      if (record.error !== undefined && record.error !== null) {
        const rpcError = record.error as { code?: unknown; message?: unknown; data?: unknown; codexErrorInfo?: unknown }
        const error = new Error(typeof rpcError.message === 'string' ? rpcError.message : `Codex 请求失败：${entry.method}`)
        const typedError = error as Error & { code?: unknown; data?: unknown; codexErrorInfo?: unknown }
        typedError.code = rpcError.code
        typedError.data = rpcError.data
        typedError.codexErrorInfo = rpcError.codexErrorInfo
        entry.reject(error)
      } else {
        entry.resolve(record.result)
      }
      return
    }

    // 通知。
    if (typeof record.method === 'string') {
      if (record.method === 'serverRequest/resolved') {
        const params = (record.params ?? {}) as Record<string, unknown>
        if (params.requestId !== undefined) this.resolveServerRequestByRpcId(String(params.requestId))
      }
      this.emit({ type: 'notification', method: record.method, params: record.params })
    }
  }

  private resolveServerRequestByRpcId(rpcId: string): void {
    for (const [requestId, entry] of [...this.serverPending]) {
      if (String(entry.rpcId) === rpcId) {
        this.serverPending.delete(requestId)
        this.emit({ type: 'server-request-resolved', requestId })
      }
    }
  }

  /** 应答服务端反向请求；requestId 不存在（已应答、连接已断）时返回 false。 */
  respond(requestId: string, result: unknown): boolean {
    const entry = this.serverPending.get(requestId)
    if (entry === undefined || !isOpen(this.socket)) return false
    this.serverPending.delete(requestId)
    try {
      this.socket.send(JSON.stringify({ id: entry.rpcId, result: result ?? null }))
    } catch (error) {
      this.log('warn', `应答 Codex 服务端请求失败：${errorText(error)}`)
      return false
    }
    this.emit({ type: 'server-request-resolved', requestId })
    return true
  }

  /** 以 JSON-RPC error 拒绝服务端反向请求（用于不支持的请求类型）。 */
  respondError(requestId: string, code: number, message: string): boolean {
    const entry = this.serverPending.get(requestId)
    if (entry === undefined || !isOpen(this.socket)) return false
    this.serverPending.delete(requestId)
    try {
      this.socket.send(JSON.stringify({ id: entry.rpcId, error: { code, message } }))
    } catch (error) {
      this.log('warn', `拒绝 Codex 服务端请求失败：${errorText(error)}`)
      return false
    }
    this.emit({ type: 'server-request-resolved', requestId })
    return true
  }
}

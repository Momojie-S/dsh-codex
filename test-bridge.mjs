import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CodexBridge } from './lib/bridge.js'

class FakeWebSocket {
  static sockets = []
  static mode = 'auto'
  constructor(url) {
    this.url = url
    this.readyState = 0
    this.listeners = new Map()
    this.sent = []
    FakeWebSocket.sockets.push(this)
  }
  addEventListener(type, fn) {
    const list = this.listeners.get(type) ?? []
    list.push(fn)
    this.listeners.set(type, list)
  }
  emit(type, event = {}) {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn(event)
  }
  send(data) {
    const message = JSON.parse(data)
    this.sent.push(message)
    if (FakeWebSocket.mode === 'auto' && message.method === 'initialize') {
      this.deliver({ id: message.id, result: { codexHome: 'C:\\fake-codex', userAgent: 'fake' } })
    }
  }
  deliver(message) {
    this.emit('message', { data: JSON.stringify(message) })
  }
  close() {
    if (this.readyState === 3) return
    this.readyState = 3
    this.emit('close')
  }
  serverClose() { this.close() }
}

function wait(ms = 0) { return new Promise((resolve) => setTimeout(resolve, ms)) }

test('CodexBridge: handshake, request/response, notifications, server requests and answers', async () => {
  const original = globalThis.WebSocket
  globalThis.WebSocket = FakeWebSocket
  FakeWebSocket.sockets = []
  FakeWebSocket.mode = 'auto'
  const events = []
  const bridge = new CodexBridge(() => 'ws://127.0.0.1:65534')
  const unsubscribe = bridge.subscribe((event) => events.push(event))
  try {
    bridge.start()
    const socket = FakeWebSocket.sockets[0]
    assert.equal(socket.url, 'ws://127.0.0.1:65534')
    socket.readyState = 1
    socket.emit('open')
    await wait(5)
    assert.equal(bridge.snapshot().state, 'ready')
    assert.equal(bridge.snapshot().codexHome, 'C:\\fake-codex')
    assert.equal(socket.sent[0].method, 'initialize')
    assert.deepEqual(socket.sent[0].params.capabilities, { experimentalApi: true })
    assert.equal(socket.sent[1].method, 'initialized')

    const pending = bridge.request('thread/list', { limit: 2 })
    const request = socket.sent[socket.sent.length - 1]
    assert.equal(request.method, 'thread/list')
    assert.deepEqual(request.params, { limit: 2 })
    socket.deliver({ id: request.id, result: { data: [{ id: 't1' }] } })
    assert.deepEqual(await pending, { data: [{ id: 't1' }] })

    const errorPending = bridge.request('thread/read', { threadId: 'missing' })
    const errorRequest = socket.sent[socket.sent.length - 1]
    socket.deliver({
      id: errorRequest.id,
      error: {
        code: -32000,
        message: 'not found',
        data: { codexErrorInfo: 'usageLimitExceeded' },
        codexErrorInfo: 'rateLimitExceeded',
      },
    })
    await assert.rejects(errorPending, (error) => {
      assert.match(error.message, /not found/)
      assert.equal(error.code, -32000)
      assert.deepEqual({ ...error.data }, { codexErrorInfo: 'usageLimitExceeded' })
      assert.equal(error.codexErrorInfo, 'rateLimitExceeded')
      return true
    })

    socket.deliver({ method: 'turn/started', params: { threadId: 't1', turn: { id: 'turn1' } } })
    const notification = events.find((event) => event.type === 'notification' && event.method === 'turn/started')
    assert.ok(notification)
    assert.equal(notification.params.turn.id, 'turn1')

    socket.deliver({ id: 77, method: 'item/commandExecution/requestApproval', params: { command: 'echo hi', threadId: 't1', turnId: 'turn1', itemId: 'i1' } })
    assert.equal(bridge.pendingRequests().length, 1)
    const serverRequest = events.find((event) => event.type === 'server-request')
    assert.ok(serverRequest)
    assert.equal(serverRequest.request.method, 'item/commandExecution/requestApproval')
    const answered = bridge.respond(serverRequest.request.requestId, { decision: 'accept' })
    assert.equal(answered, true)
    const answer = socket.sent.find((message) => message.id === 77)
    assert.deepEqual(answer, { id: 77, result: { decision: 'accept' } })
    assert.equal(bridge.pendingRequests().length, 0)
    assert.equal(bridge.respond(serverRequest.request.requestId, {}), false)

    socket.deliver({ id: 80, method: 'item/permissions/requestApproval', params: { threadId: 't1', permissions: { network: { enabled: true } } } })
    const permissionRequest = bridge.pendingRequests()[0]
    assert.equal(permissionRequest.method, 'item/permissions/requestApproval')
    assert.equal(bridge.respond(permissionRequest.requestId, { permissions: { network: { enabled: true } }, scope: 'turn' }), true)
    assert.deepEqual(socket.sent.find((message) => message.id === 80), { id: 80, result: { permissions: { network: { enabled: true } }, scope: 'turn' } })

    socket.deliver({ id: 78, method: 'item/fileChange/requestApproval', params: { threadId: 't1' } })
    const pendingRequest = bridge.pendingRequests()[0]
    assert.equal(bridge.respondError(pendingRequest.requestId, -32601, 'unsupported'), true)
    const errorAnswer = socket.sent.find((message) => message.id === 78)
    assert.equal(errorAnswer.error.code, -32601)

    socket.deliver({ id: 79, method: 'item/fileChange/requestApproval', params: { threadId: 't1' } })
    const resolvedByNotification = bridge.pendingRequests()[0]
    socket.deliver({ method: 'serverRequest/resolved', params: { requestId: 79, threadId: 't1' } })
    assert.equal(bridge.pendingRequests().length, 0)
    assert.ok(events.some((event) => event.type === 'server-request-resolved' && event.requestId === resolvedByNotification.requestId))

    const inFlight = bridge.request('thread/read', { threadId: 't1' })
    socket.serverClose()
    await assert.rejects(inFlight, /连接已断开/)
    assert.equal(bridge.snapshot().state, 'disconnected')
    await assert.rejects(bridge.request('thread/list', {}), /未连接|正在连接/)
  } finally {
    unsubscribe()
    bridge.stop()
    await wait(10)
    globalThis.WebSocket = original
  }
})

test('CodexBridge: request reports outgoing JSON-RPC id before sending and isolates callback errors', async () => {
  const original = globalThis.WebSocket
  globalThis.WebSocket = FakeWebSocket
  FakeWebSocket.sockets = []
  FakeWebSocket.mode = 'auto'
  const bridge = new CodexBridge(() => 'ws://127.0.0.1:65534')
  try {
    bridge.start()
    const socket = FakeWebSocket.sockets[0]
    socket.readyState = 1
    socket.emit('open')
    await wait(5)

    const observed = []
    const pending = bridge.request('turn/interrupt', { threadId: 't1', turnId: 'u1' }, undefined, (id) => {
      observed.push({ id, sentIdsBeforeCallback: socket.sent.map((message) => message.id) })
    })
    const sent = socket.sent[socket.sent.length - 1]
    assert.equal(sent.method, 'turn/interrupt')
    assert.deepEqual(observed, [{ id: sent.id, sentIdsBeforeCallback: socket.sent.slice(0, -1).map((message) => message.id) }])
    socket.deliver({ id: sent.id, result: {} })
    assert.deepEqual(await pending, {})

    const afterThrow = bridge.request('thread/list', { limit: 1 }, undefined, () => { throw new Error('audit callback failed') })
    const next = socket.sent[socket.sent.length - 1]
    assert.equal(next.method, 'thread/list')
    socket.deliver({ id: next.id, result: { data: [] } })
    assert.deepEqual(await afterThrow, { data: [] })
  } finally {
    bridge.stop()
    await wait(10)
    globalThis.WebSocket = original
  }
})

test('CodexBridge: empty url stays disconnected without creating a socket', () => {
  const original = globalThis.WebSocket
  globalThis.WebSocket = FakeWebSocket
  FakeWebSocket.sockets = []
  const bridge = new CodexBridge(() => '')
  try {
    bridge.start()
    assert.equal(FakeWebSocket.sockets.length, 0)
    assert.equal(bridge.snapshot().state, 'disconnected')
    assert.match(bridge.describeUnavailable(), /未配置/)
  } finally {
    bridge.stop()
    globalThis.WebSocket = original
  }
})

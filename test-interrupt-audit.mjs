import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyInterruptFailure,
  createInterruptAuditRecord,
  formatInterruptAuditLine,
  interruptAuditEvent,
  INTERRUPT_METHOD,
  InterruptAuditSession,
  MAX_AUDIT_IDENTIFIER_CHARS,
  newAuditId,
  sanitizeAuditIdentifier,
} from './lib/interrupt-audit.js'

function parseLine(line) {
  assert.ok(line.startsWith('audit_event='))
  return JSON.parse(line.slice('audit_event='.length))
}

test('interrupt audit identifiers: non-empty string up to 256 characters only', () => {
  assert.equal(sanitizeAuditIdentifier('thread-1'), 'thread-1')
  assert.equal(sanitizeAuditIdentifier('x'.repeat(MAX_AUDIT_IDENTIFIER_CHARS)), 'x'.repeat(MAX_AUDIT_IDENTIFIER_CHARS))
  assert.equal(sanitizeAuditIdentifier('x'.repeat(MAX_AUDIT_IDENTIFIER_CHARS + 1)), null)
  assert.equal(sanitizeAuditIdentifier(''), null)
  assert.equal(sanitizeAuditIdentifier('   '), '   ')
  assert.equal(sanitizeAuditIdentifier(null), null)
  assert.equal(sanitizeAuditIdentifier(42), null)
  assert.equal(sanitizeAuditIdentifier({}), null)
  const first = newAuditId()
  const second = newAuditId()
  assert.match(first, /^[0-9a-f]{32}$/)
  assert.notEqual(first, second)
})

test('createInterruptAuditRecord: only turn/interrupt, recognized source, no private metadata retained', () => {
  assert.equal(createInterruptAuditRecord('thread/read', { threadId: 't1' }, { source: 'composer_stop_button' }, { auditId: 'a', fallbackConnectionId: 'f' }), null)
  const record = createInterruptAuditRecord(
    INTERRUPT_METHOD,
    { threadId: 'thread-1', turnId: 'turn-1', prompt: 'do not log this prompt' },
    { source: 'composer_stop_button', connectionId: 'conn-1', private: 'do not log this metadata' },
    { auditId: 'audit-1', fallbackConnectionId: 'fallback-1' },
  )
  assert.deepEqual(record, {
    auditId: 'audit-1',
    requestId: null,
    threadId: 'thread-1',
    turnId: 'turn-1',
    source: 'composer_stop_button',
    connectionId: 'conn-1',
  })
  assert.ok(!JSON.stringify(record).includes('do not log'))

  const unattributed = createInterruptAuditRecord(
    INTERRUPT_METHOD,
    { threadId: '', turnId: 12 },
    { source: ['unrecognized'], connectionId: 'x'.repeat(257), extra: 'secret' },
    { auditId: 'audit-2', fallbackConnectionId: 'fallback-2' },
  )
  assert.deepEqual(unattributed, {
    auditId: 'audit-2',
    requestId: null,
    threadId: null,
    turnId: null,
    source: 'unattributed_client',
    connectionId: 'fallback-2',
  })
  assert.equal(createInterruptAuditRecord(INTERRUPT_METHOD, {}, null, { auditId: 'a3', fallbackConnectionId: 'fb3' }).source, 'unattributed_client')
  assert.equal(createInterruptAuditRecord(INTERRUPT_METHOD, {}, { source: 'composer_stop_button', connectionId: '  ' }, { auditId: 'a4', fallbackConnectionId: 'fb4' }).connectionId, '  ')
  assert.equal(createInterruptAuditRecord(INTERRUPT_METHOD, {}, { source: 'composer_stop_button' }, { auditId: 'a5', fallbackConnectionId: 'fb5' }).connectionId, 'fb5')
})

test('interruptAuditEvent and formatInterruptAuditLine: timestamp, phase/outcome, duration and sorted JSON', () => {
  const record = { auditId: 'audit-1', requestId: 7, threadId: 'thread-1', turnId: 'turn-1', source: 'composer_stop_button', connectionId: 'conn-1' }
  const received = interruptAuditEvent(record, 'received', 999)
  assert.match(received.timestamp, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  assert.equal(received.event, 'turn_interrupt')
  assert.equal(received.phase, 'received')
  assert.equal(received.outcome, 'received')
  assert.equal(received.auditId, 'audit-1')
  assert.equal(received.requestId, 7)
  assert.equal('durationMs' in received, false)

  const completed = interruptAuditEvent(record, 'succeeded', 123.6)
  assert.match(completed.timestamp, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  assert.equal(completed.phase, 'completed')
  assert.equal(completed.outcome, 'succeeded')
  assert.equal(completed.durationMs, 124)
  assert.equal(interruptAuditEvent(record, 'backend_error', -5).durationMs, 0)

  const line = formatInterruptAuditLine(completed)
  const parsed = parseLine(line)
  assert.deepEqual(parsed, completed)
  const keys = Object.keys(parsed)
  assert.deepEqual(keys, [...keys].sort())
  assert.ok(!line.includes('http://') && !line.includes('private'))
})

test('classifyInterruptFailure: connection failures vs backend errors without carrying messages', () => {
  const connectionMessages = [
    'Codex 服务端未连接',
    '未配置 Codex 服务地址（appServerUrl）',
    '正在连接 Codex 服务端（ws://127.0.0.1:21015）…',
    'Codex 服务端未连接（ws://127.0.0.1:21015）连接错误',
    'Codex 服务端连接已断开：socket closed',
    '连接 Codex 服务端超时',
    '插件已卸载',
    '服务地址已变更',
  ]
  for (const message of connectionMessages) assert.equal(classifyInterruptFailure(new Error(message)), 'connection_closed', message)
  assert.equal(classifyInterruptFailure('Codex 服务端连接已断开'), 'connection_closed')
  const rpcError = Object.assign(new Error('private backend error detail'), { code: -32603 })
  assert.equal(classifyInterruptFailure(rpcError), 'backend_error')
  assert.equal(classifyInterruptFailure(new Error('Codex 服务端响应超时：turn/interrupt')), 'backend_error')
  assert.equal(classifyInterruptFailure(new Error('private backend error detail')), 'backend_error')
  assert.equal(classifyInterruptFailure(null), 'backend_error')
})

test('InterruptAuditSession: logs received/completed pair once with request id and duration', () => {
  const lines = []
  let now = 1000
  const record = { auditId: 'audit-1', requestId: null, threadId: 'thread-1', turnId: 'turn-1', source: 'composer_stop_button', connectionId: 'conn-1' }
  const session = new InterruptAuditSession(record, (line) => lines.push(line), () => now)
  session.received(Number.NaN)
  assert.equal(lines.length, 1)
  const received = parseLine(lines[0])
  assert.equal(received.phase, 'received')
  assert.equal(received.outcome, 'received')
  assert.equal(received.requestId, null)
  assert.equal('durationMs' in received, false)
  now = 1125
  session.finish('succeeded')
  assert.equal(lines.length, 2)
  const completed = parseLine(lines[1])
  assert.equal(completed.phase, 'completed')
  assert.equal(completed.outcome, 'succeeded')
  assert.equal(completed.durationMs, 125)
  assert.equal(completed.auditId, received.auditId)
  assert.equal(completed.requestId, null)
  assert.equal(session.finished, true)
  session.received(99)
  session.finish('backend_error')
  session.clientClosed()
  assert.equal(lines.length, 2)
  assert.equal(record.requestId, null)
})

test('InterruptAuditSession: client close before response logs received then connection_closed and ignores late outcome', () => {
  const lines = []
  let now = 2000
  const record = { auditId: 'audit-2', requestId: 41, threadId: 'thread-2', turnId: 'turn-2', source: 'unattributed_client', connectionId: 'conn-2' }
  const session = new InterruptAuditSession(record, (line) => {
    lines.push(line)
  }, () => now)
  session.received()
  now = 2050
  session.finish('connection_closed')
  session.finish('succeeded')
  assert.equal(lines.length, 2)
  const received = parseLine(lines[0])
  const completed = parseLine(lines[1])
  assert.equal(received.phase, 'received')
  assert.equal(received.requestId, 41)
  assert.equal(completed.phase, 'completed')
  assert.equal(completed.outcome, 'connection_closed')
  assert.equal(completed.durationMs, 50)
  assert.equal(completed.auditId, 'audit-2')
  assert.equal(completed.threadId, 'thread-2')
  assert.equal(completed.turnId, 'turn-2')
  assert.equal(completed.source, 'unattributed_client')
  assert.equal(completed.connectionId, 'conn-2')
})

test('InterruptAuditSession: late received after finished is ignored', () => {
  const lines = []
  const record = { auditId: 'audit-3', requestId: null, threadId: null, turnId: null, source: 'composer_stop_button', connectionId: 'conn-3' }
  const session = new InterruptAuditSession(record, (line) => lines.push(line), () => 10)
  session.finish('backend_error')
  session.received(77)
  assert.equal(lines.length, 2)
  assert.equal(parseLine(lines[0]).requestId, null)
  assert.equal(parseLine(lines[1]).requestId, null)
  assert.equal(parseLine(lines[1]).outcome, 'backend_error')
})

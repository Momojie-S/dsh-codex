// Client bundle forbids import/export, so test its top-level thinking-indicator helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('function pendingRequestThreadId(')
const end = source.indexOf('function normalizeThread(', start)
assert.ok(start >= 0 && end > start, 'thinking-indicator helper block must exist in client source')
const snippet = source.slice(start, end) + `
globalThis.__thinkingApi = {
  pendingRequestThreadId,
  pendingRequestKind,
  waitingRequestKind,
  thinkingIndicatorText,
  threadBusyState,
}
`
const context = {}
vm.runInNewContext(snippet, context, { filename: 'client-thinking-indicator-helpers.js' })
const api = context.__thinkingApi

test('pendingRequestThreadId: reads threadId, falls back to conversationId and rejects bad params', () => {
  assert.equal(api.pendingRequestThreadId({ params: { threadId: 't1' } }), 't1')
  assert.equal(api.pendingRequestThreadId({ params: { threadId: 't1', conversationId: 'c1' } }), 't1')
  assert.equal(api.pendingRequestThreadId({ params: { conversationId: 'c1' } }), 'c1')
  assert.equal(api.pendingRequestThreadId({ params: { threadId: '', conversationId: 'c1' } }), 'c1')
  assert.equal(api.pendingRequestThreadId({ params: { threadId: 42, conversationId: 'c1' } }), 'c1')
  assert.equal(api.pendingRequestThreadId({ params: { threadId: '', conversationId: '' } }), '')
  assert.equal(api.pendingRequestThreadId({ params: { threadId: '   ' } }), '   ')
  for (const value of [null, undefined, 'x', [], {}, { params: null }, { params: [] }, { params: { threadId: null, conversationId: 7 } }]) {
    assert.equal(api.pendingRequestThreadId(value), '')
  }
})

test('pendingRequestKind: classifies input, approval and generic requests', () => {
  assert.equal(api.pendingRequestKind({ method: 'item/tool/requestUserInput' }), 'input')
  assert.equal(api.pendingRequestKind({ method: 'item/commandExecution/requestApproval' }), 'approval')
  assert.equal(api.pendingRequestKind({ method: 'item/fileChange/requestApproval' }), 'approval')
  assert.equal(api.pendingRequestKind({ method: 'item/permissions/requestApproval' }), 'approval')
  assert.equal(api.pendingRequestKind({ method: 'mcpServer/elicitation/request' }), 'request')
  assert.equal(api.pendingRequestKind({ method: 'unknown/method' }), 'request')
  assert.equal(api.pendingRequestKind({ method: '' }), 'request')
  assert.equal(api.pendingRequestKind({}), 'request')
  assert.equal(api.pendingRequestKind(null), '')
  assert.equal(api.pendingRequestKind('item/tool/requestUserInput'), '')
})

test('waitingRequestKind: filters to the requested thread and prefers input over approval over generic', () => {
  const input = { method: 'item/tool/requestUserInput', params: { threadId: 'run' } }
  const approval = { method: 'item/commandExecution/requestApproval', params: { threadId: 'run' } }
  const generic = { method: 'mcpServer/elicitation/request', params: { threadId: 'run' } }
  const otherInput = { method: 'item/tool/requestUserInput', params: { threadId: 'other' } }
  const otherApproval = { method: 'item/permissions/requestApproval', params: { conversationId: 'other' } }
  const legacyConversation = { method: 'item/fileChange/requestApproval', params: { conversationId: 'run' } }

  assert.equal(api.waitingRequestKind([], 'run'), '')
  assert.equal(api.waitingRequestKind(null, 'run'), '')
  assert.equal(api.waitingRequestKind([input], ''), '')
  assert.equal(api.waitingRequestKind([input], null), '')
  assert.equal(api.waitingRequestKind([otherInput, otherApproval], 'run'), '')
  assert.equal(api.waitingRequestKind([otherInput, otherApproval], 'other'), 'input')
  assert.equal(api.waitingRequestKind([approval], 'run'), 'approval')
  assert.equal(api.waitingRequestKind([legacyConversation], 'run'), 'approval')
  assert.equal(api.waitingRequestKind([generic], 'run'), 'request')
  assert.equal(api.waitingRequestKind([{ params: { threadId: 'run' } }], 'run'), 'request')
  assert.equal(api.waitingRequestKind([input, approval, generic], 'run'), 'input')
  assert.equal(api.waitingRequestKind([generic, approval, input], 'run'), 'input')
  assert.equal(api.waitingRequestKind([generic, approval], 'run'), 'approval')
  assert.equal(api.waitingRequestKind([generic, otherApproval, approval], 'run'), 'approval')
  assert.equal(api.waitingRequestKind([null, undefined, {}, generic], 'run'), 'request')
  assert.equal(api.waitingRequestKind('pending', 'run'), '')
  assert.equal(api.waitingRequestKind({ 0: input }, 'run'), '')
  assert.equal(api.waitingRequestKind(undefined, 'run'), '')
})

test('thinkingIndicatorText: maps waiting kinds and defaults to thinking', () => {
  assert.equal(api.thinkingIndicatorText('input'), '等待你的回答')
  assert.equal(api.thinkingIndicatorText('approval'), '等待你的审批')
  assert.equal(api.thinkingIndicatorText('request'), '等待你处理请求')
  assert.equal(api.thinkingIndicatorText(''), 'Codex 正在思考…')
  assert.equal(api.thinkingIndicatorText(null), 'Codex 正在思考…')
  assert.equal(api.thinkingIndicatorText('unknown'), 'Codex 正在思考…')
  assert.equal(api.thinkingIndicatorText('', 'Model A · 推理强度：中'), 'Codex 正在思考… · Model A · 推理强度：中')
  assert.equal(api.thinkingIndicatorText(null, '正在读取模型…'), 'Codex 正在思考… · 正在读取模型…')
  assert.equal(api.thinkingIndicatorText('', '模型不可用'), 'Codex 正在思考… · 模型不可用')
  assert.equal(api.thinkingIndicatorText('approval', 'Model A · 推理强度：中'), '等待你的审批')
  assert.equal(api.thinkingIndicatorText('input', 'Model A'), '等待你的回答')
  assert.equal(api.thinkingIndicatorText('request', '模型不可用'), '等待你处理请求')
  assert.equal(api.thinkingIndicatorText('', '   '), 'Codex 正在思考…')
  assert.equal(api.thinkingIndicatorText('', '无活动回合'), 'Codex 正在思考…')
  assert.equal(api.thinkingIndicatorText('', '未连接'), 'Codex 正在思考…')
  assert.equal(api.thinkingIndicatorText('', 42), 'Codex 正在思考…')
})

test('threadBusyState: truthy for submitting, tracked turn or an in-progress final turn', () => {
  const completed = { turns: [{ id: 'a', status: 'completed' }] }
  const running = { turns: [{ id: 'a', status: 'completed' }, { id: 'b', status: 'inProgress' }] }
  const earlierRunning = { turns: [{ id: 'a', status: 'inProgress' }, { id: 'b', status: 'completed' }] }
  assert.equal(api.threadBusyState(null, 't1', true), false)
  assert.equal(api.threadBusyState('thread', 't1', true), false)
  assert.equal(api.threadBusyState({}, '', true), true)
  assert.equal(api.threadBusyState(completed, '', true), true)
  assert.equal(api.threadBusyState(completed, 't1', false), true)
  assert.equal(api.threadBusyState(completed, '', false), false)
  assert.equal(api.threadBusyState(completed, 123, false), false)
  assert.equal(api.threadBusyState({}, '', false), false)
  assert.equal(api.threadBusyState({ turns: null }, '', false), false)
  assert.equal(api.threadBusyState({ turns: 'x' }, '', false), false)
  assert.equal(api.threadBusyState({ turns: [] }, '', false), false)
  assert.equal(api.threadBusyState({ turns: [null] }, '', false), false)
  assert.equal(api.threadBusyState(completed, '', false), false)
  assert.equal(api.threadBusyState(running, '', false), true)
  assert.equal(api.threadBusyState(earlierRunning, '', false), false)
  assert.equal(api.threadBusyState({ turns: [{ status: 'active' }] }, '', false), false)
  assert.equal(api.threadBusyState(undefined, '', true), false)
  assert.equal(api.threadBusyState([], '', true), true)
  assert.equal(api.threadBusyState(completed, '', 1), false)
  assert.equal(api.threadBusyState(completed, '', 'yes'), false)
  const snapshot = JSON.stringify(running)
  assert.equal(api.threadBusyState(running, '', false), true)
  assert.equal(JSON.stringify(running), snapshot)
})

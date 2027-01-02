// Client bundle forbids import/export, so test its top-level sidebar activity helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('function threadStatusType(')
const end = source.indexOf('function normalizeThread(', start)
assert.ok(start >= 0 && end > start, 'sidebar activity helper block must exist in client source')
const snippet = source.slice(start, end) + `
globalThis.__activityApi = {
  threadStatusType, threadStatusIsRunning, resolveThreadRunning, applyThreadLiveStatus,
  normalizeThreadStatus, threadStatusActiveFlags, threadStatusWithType, waitingKindForStatus, waitingThreadKind,
}
`
const context = {}
vm.runInNewContext(snippet, context, { filename: 'client-sidebar-activity-helpers.js' })
const api = context.__activityApi
const plain = (value) => JSON.parse(JSON.stringify(value))

test('threadStatusType / threadStatusIsRunning: accepts string and object statuses', () => {
  assert.equal(api.threadStatusType('active'), 'active')
  assert.equal(api.threadStatusType({ type: 'idle', activeFlags: [] }), 'idle')
  assert.equal(api.threadStatusType({ type: '' }), '')
  assert.equal(api.threadStatusType({}), null)
  assert.equal(api.threadStatusType(null), null)
  assert.equal(api.threadStatusType(''), '')
  assert.equal(api.threadStatusIsRunning('active'), true)
  assert.equal(api.threadStatusIsRunning('running'), true)
  assert.equal(api.threadStatusIsRunning({ type: 'active' }), true)
  assert.equal(api.threadStatusIsRunning('idle'), false)
  assert.equal(api.threadStatusIsRunning({ type: 'idle' }), false)
  assert.equal(api.threadStatusIsRunning('notLoaded'), false)
  assert.equal(api.threadStatusIsRunning(null), false)
})

test('resolveThreadRunning: submitting wins, live status overrides server summary', () => {
  const idle = { id: 'a', status: 'idle' }
  const active = { id: 'b', status: 'active' }
  assert.equal(api.resolveThreadRunning(idle, undefined, false), false)
  assert.equal(api.resolveThreadRunning(active, undefined, false), true)
  assert.equal(api.resolveThreadRunning(idle, 'active', false), true)
  assert.equal(api.resolveThreadRunning(active, 'idle', false), false)
  assert.equal(api.resolveThreadRunning(active, undefined, true), true)
  assert.equal(api.resolveThreadRunning(idle, 'idle', true), true)
  assert.equal(api.resolveThreadRunning(null, 'active', false), false)
  assert.equal(api.resolveThreadRunning(null, undefined, true), true)
  assert.equal(api.resolveThreadRunning({ status: { type: 'active' } }, undefined, false), true)
  assert.equal(api.resolveThreadRunning({ status: 'running' }, 'idle', false), false)
})

test('applyThreadLiveStatus: keeps the original object without an override and copies with override', () => {
  const summary = { id: 'a', name: 'A', status: 'idle', model: 'm' }
  assert.equal(api.applyThreadLiveStatus(summary, undefined), summary)
  const active = api.applyThreadLiveStatus(summary, 'active')
  assert.notEqual(active, summary)
  assert.equal(summary.status, 'idle')
  assert.equal(active.status, 'active')
  assert.equal(active.name, 'A')
  assert.equal(active.id, 'a')
  assert.equal(active.model, 'm')
  assert.equal(api.applyThreadLiveStatus(null, 'active'), null)
  assert.equal(api.applyThreadLiveStatus('text', 'active'), 'text')
})

test('waiting status: normalizes active flags and combines them with live pending requests', () => {
  assert.equal(api.normalizeThreadStatus('active'), 'active')
  assert.equal(api.normalizeThreadStatus(null), null)
  assert.equal(api.normalizeThreadStatus({}), null)
  assert.equal(api.normalizeThreadStatus([]), null)
  assert.equal(api.normalizeThreadStatus({ type: '', activeFlags: [] }), null)
  assert.deepEqual(plain(api.normalizeThreadStatus({ type: '', activeFlags: ['waitingOnApproval'] })), { type: null, activeFlags: ['waitingOnApproval'] })
  assert.deepEqual(
    plain(api.normalizeThreadStatus({ type: 'active', activeFlags: ['waitingOnUserInput', '', 42, 'waitingOnApproval'] })),
    { type: 'active', activeFlags: ['waitingOnUserInput', 'waitingOnApproval'] },
  )
  assert.deepEqual(plain(api.normalizeThreadStatus({ activeFlags: ['waitingOnApproval'] })), { type: null, activeFlags: ['waitingOnApproval'] })
  assert.deepEqual(plain(api.threadStatusActiveFlags('active')), [])
  assert.deepEqual(plain(api.threadStatusActiveFlags({ activeFlags: ['waitingOnApproval', ''] })), ['waitingOnApproval'])
  assert.equal(api.waitingKindForStatus({ type: 'active', activeFlags: ['waitingOnUserInput'] }), 'input')
  assert.equal(api.waitingKindForStatus({ type: 'active', activeFlags: ['waitingOnUserInput', 'waitingOnApproval'] }), 'input')
  assert.equal(api.waitingKindForStatus({ type: 'active', activeFlags: ['waitingOnApproval'] }), 'approval')
  assert.equal(api.waitingKindForStatus({ type: 'idle', activeFlags: ['waitingOnUserInput'] }), '')
  assert.equal(api.waitingKindForStatus({ type: 'running', activeFlags: ['waitingOnApproval'] }), 'approval')
  assert.equal(api.waitingKindForStatus('active'), '')
  assert.equal(api.waitingKindForStatus(null), '')
  assert.deepEqual(plain(api.threadStatusWithType({ type: 'active', activeFlags: ['waitingOnUserInput'] }, 'active')), { type: 'active', activeFlags: ['waitingOnUserInput'] })
  assert.equal(api.threadStatusWithType({ type: 'idle' }, 'active'), 'active')
  assert.equal(api.threadStatusWithType('active', 'active'), 'active')
  assert.equal(api.threadStatusWithType(null, 'idle'), 'idle')
  const approvalReq = { method: 'item/commandExecution/requestApproval', params: { threadId: 't1' } }
  const inputReq = { method: 'item/tool/requestUserInput', params: { threadId: 't1' } }
  assert.equal(api.waitingThreadKind([], 't1', { type: 'active', activeFlags: ['waitingOnUserInput'] }), 'input')
  assert.equal(api.waitingThreadKind([], 't1', { type: 'active', activeFlags: ['waitingOnApproval'] }), 'approval')
  assert.equal(api.waitingThreadKind([approvalReq], 't1', { type: 'active', activeFlags: ['waitingOnUserInput'] }), 'input')
  assert.equal(api.waitingThreadKind([inputReq], 't1', { type: 'active', activeFlags: [] }), 'input')
  assert.equal(api.waitingThreadKind([{ method: 'other/request', params: { threadId: 't1' } }], 't1', { type: 'active', activeFlags: [] }), 'request')
  assert.equal(api.waitingThreadKind([approvalReq], 't2', { type: 'idle' }), '')
})

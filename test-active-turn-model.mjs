// Client bundle forbids import/export, so test its top-level active-turn model status helper from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const effortStart = source.indexOf('const EFFORT_LABELS =')
const effortEnd = source.indexOf('function approvalPolicyForMode(', effortStart)
const helperStart = source.indexOf('function validTurnModel(')
const helperEnd = source.indexOf('function activeTurnIdOfThread(', helperStart)
assert.ok(effortStart >= 0 && effortEnd > effortStart, 'effort label helper block must exist in client source')
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'active turn model helper block must exist in client source')
const snippet = `${source.slice(effortStart, effortEnd)}\n${source.slice(helperStart, helperEnd)}\n` + `
globalThis.__activeTurnApi = {
  activeTurnModelStatus,
  effortLabel,
  validTurnModel,
  modelDisplayNameFor,
}
`
const context = {
  TURN_MODELS_STORAGE_KEY: 'dsh-codex-turn-models-v1',
  TURN_MODELS_LIMIT: 2000,
  localStorage: undefined,
}
vm.runInNewContext(snippet, context, { filename: 'client-active-turn-model-helpers.js' })
const api = context.__activeTurnApi
const plain = (value) => JSON.parse(JSON.stringify(value))
const MODELS = [
  { id: 'model-a', displayName: 'Model A' },
  { id: 'alias-b', model: 'model-b', displayName: 'Model B' },
]

test('activeTurnModelStatus: connection, starting and idle states', () => {
  assert.deepEqual(plain(api.activeTurnModelStatus()), { modelText: '无活动回合', effortText: '', text: '无活动回合' })
  assert.deepEqual(plain(api.activeTurnModelStatus({ connected: false, threadId: 'thread-1' })), { modelText: '未连接', effortText: '', text: '未连接' })
  assert.deepEqual(plain(api.activeTurnModelStatus({ connected: false, threadId: 'thread-1', activeTurnId: 'turn-1', submitting: true, record: { turnId: 'turn-1', pending: false, model: 'model-a', effort: 'high' } })), { modelText: '未连接', effortText: '', text: '未连接' })
  assert.deepEqual(plain(api.activeTurnModelStatus({ connected: true, threadId: 'thread-1' })), { modelText: '无活动回合', effortText: '', text: '无活动回合' })
  assert.deepEqual(plain(api.activeTurnModelStatus({ connected: true, threadId: 'thread-1', submitting: true })), { modelText: '正在启动…', effortText: '', text: '正在启动…' })
  assert.deepEqual(plain(api.activeTurnModelStatus({ connected: true, threadId: '', submitting: true })), { modelText: '正在启动…', effortText: '', text: '正在启动…' })
  assert.deepEqual(plain(api.activeTurnModelStatus({ connected: true, threadId: 'thread-1', activeTurnId: '', submitting: false, record: { turnId: 'old', pending: false, model: 'model-a', effort: 'high' } })), { modelText: '无活动回合', effortText: '', text: '无活动回合' })
})

test('activeTurnModelStatus: pending, stale and unavailable metadata', () => {
  const loading = { modelText: '正在读取模型…', effortText: '', text: '正在读取模型…' }
  assert.deepEqual(plain(api.activeTurnModelStatus({ connected: true, threadId: 'thread-1', activeTurnId: 'turn-1' })), loading)
  assert.deepEqual(plain(api.activeTurnModelStatus({ connected: true, threadId: 'thread-1', activeTurnId: 'turn-1', submitting: true, record: null })), loading)
  assert.deepEqual(plain(api.activeTurnModelStatus({ connected: true, threadId: 'thread-1', activeTurnId: 'turn-1', record: { turnId: 'turn-2', pending: false, model: 'model-a', effort: 'high' } })), loading)
  assert.deepEqual(plain(api.activeTurnModelStatus({ connected: true, threadId: 'thread-1', activeTurnId: 'turn-1', record: { turnId: 'turn-1', pending: true, model: 'model-a', effort: 'high' } })), loading)
  assert.deepEqual(plain(api.activeTurnModelStatus({ connected: true, threadId: 'thread-1', activeTurnId: 'turn-1', record: 'invalid' })), loading)
  const unavailable = { modelText: '模型不可用', effortText: '', text: '模型不可用' }
  assert.deepEqual(plain(api.activeTurnModelStatus({ connected: true, threadId: 'thread-1', activeTurnId: 'turn-1', record: { turnId: 'turn-1', pending: false, model: '', effort: 'high' } })), unavailable)
  assert.deepEqual(plain(api.activeTurnModelStatus({ connected: true, threadId: 'thread-1', activeTurnId: 'turn-1', record: { turnId: 'turn-1', pending: false, model: '   ', effort: '' } })), unavailable)
  assert.deepEqual(plain(api.activeTurnModelStatus({ connected: true, threadId: 'thread-1', activeTurnId: 'turn-1', record: { turnId: 'turn-1', pending: false, model: null, effort: 'low' } })), unavailable)
})

test('activeTurnModelStatus: confirmed model labels and reasoning effort, without inferring missing values', () => {
  const status = (record) => plain(api.activeTurnModelStatus({ connected: true, threadId: 'thread-1', activeTurnId: 'turn-1', record, models: MODELS }))
  assert.deepEqual(status({ turnId: 'turn-1', pending: false, model: 'model-a', effort: 'high' }), {
    modelText: 'Model A', effortText: '高', text: 'Model A · 推理强度：高',
  })
  assert.deepEqual(status({ turnId: 'turn-1', pending: false, model: 'model-a', effort: '  medium  ' }), {
    modelText: 'Model A', effortText: '中', text: 'Model A · 推理强度：中',
  })
  assert.deepEqual(status({ turnId: 'turn-1', pending: false, model: 'model-b', effort: 'xhigh' }), {
    modelText: 'Model B', effortText: '极高', text: 'Model B · 推理强度：极高',
  })
  assert.deepEqual(status({ turnId: 'turn-1', pending: false, model: 'model-a', effort: '' }), {
    modelText: 'Model A', effortText: '未知', text: 'Model A · 推理强度：未知',
  })
  assert.deepEqual(status({ turnId: 'turn-1', pending: false, model: 'model-a' }), {
    modelText: 'Model A', effortText: '未知', text: 'Model A · 推理强度：未知',
  })
  assert.deepEqual(status({ turnId: 'turn-1', pending: false, model: 'model-a', effort: '  custom-tier  ' }), {
    modelText: 'Model A', effortText: 'custom-tier', text: 'Model A · 推理强度：custom-tier',
  })
  assert.deepEqual(status({ turnId: 'turn-1', pending: false, model: 'model-unknown', effort: 'low' }), {
    modelText: 'model-unknown', effortText: '低', text: 'model-unknown · 推理强度：低',
  })
  assert.deepEqual(status({ turnId: 'turn-1', pending: false, model: 'alias-b', effort: 'max' }), {
    modelText: 'Model B', effortText: '最高', text: 'Model B · 推理强度：最高',
  })
})

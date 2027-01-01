// Client bundle forbids import/export, so test its top-level reasoning-summary helpers and chat-prefs field from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('function validServiceTier(')
const end = source.indexOf('function isToolActivityItem(', start)
assert.ok(start >= 0 && end > start, 'reasoning summary helper block must exist in client source')
const snippet = source.slice(start, end) + `
globalThis.__summaryApi = {
  REASONING_SUMMARY_CHOICES,
  validReasoningSummary,
  reasoningSummaryOptions,
  reasoningSummaryLabel,
  loadChatPrefs,
  saveChatPrefs,
}
`
const plain = (value) => JSON.parse(JSON.stringify(value))

function memoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial))
  return {
    getItem(key) { return store.has(key) ? store.get(key) : null },
    setItem(key, value) { store.set(key, String(value)) },
    _store: store,
  }
}

function loadApi(storage = memoryStorage()) {
  const context = {
    CHAT_PREFS_STORAGE_KEY: 'dsh-codex-chat-prefs-v1',
    localStorage: storage,
  }
  vm.runInNewContext(snippet, context, { filename: 'client-reasoning-summary-helpers.js' })
  return { api: context.__summaryApi, storage }
}

const { api } = loadApi()

test('validReasoningSummary: accepts the four app-server values after trimming and rejects everything else', () => {
  for (const value of ['auto', 'concise', 'detailed', 'none']) {
    assert.equal(api.validReasoningSummary(value), value)
    assert.equal(api.validReasoningSummary(`  ${value}  `), value)
  }
  for (const value of [null, undefined, '', '   ', 'AUTO', 'auto detail', 'default', 42, {}, ['auto']]) {
    assert.equal(api.validReasoningSummary(value), '')
  }
})

test('reasoningSummaryOptions/label: stable five-choice menu with Chinese labels and guidance descriptions', () => {
  const options = plain(api.reasoningSummaryOptions())
  assert.deepEqual(options.map((option) => option.id), ['', 'auto', 'concise', 'detailed', 'none'])
  assert.deepEqual(options.map((option) => option.text), ['默认', '自动', '简洁', '详细', '关闭'])
  assert.deepEqual(options.map((option) => option.label), ['默认', '自动', '简洁', '详细', '关闭'])
  assert.deepEqual(options.map((option) => option.description), [
    '沿用服务端当前的推理摘要设置。',
    '由服务端自动决定推理摘要。',
    '生成较短的推理摘要。',
    '生成较详细的推理摘要。',
    '不生成推理摘要。',
  ])
  assert.notEqual(api.reasoningSummaryOptions(), api.reasoningSummaryOptions())
  assert.equal(api.reasoningSummaryLabel(''), '默认')
  assert.equal(api.reasoningSummaryLabel(null), '默认')
  assert.equal(api.reasoningSummaryLabel('unknown'), '默认')
  assert.equal(api.reasoningSummaryLabel('auto'), '自动')
  assert.equal(api.reasoningSummaryLabel(' concise '), '简洁')
  assert.equal(api.reasoningSummaryLabel('detailed'), '详细')
  assert.equal(api.reasoningSummaryLabel('none'), '关闭')
})

test('chat prefs: summary is trimmed, validated, included in saves and backward compatible when missing', () => {
  const { api: localApi, storage } = loadApi()
  assert.equal(localApi.loadChatPrefs().summary, '')
  localApi.saveChatPrefs({ model: 'model-a', effort: 'high', serviceTier: 'priority', mode: ':workspace', summary: ' concise ' })
  assert.equal(JSON.parse(storage._store.get('dsh-codex-chat-prefs-v1')).summary, 'concise')
  assert.equal(localApi.loadChatPrefs().summary, 'concise')
  localApi.saveChatPrefs({ model: 'model-a', effort: 'high', serviceTier: 'priority', mode: ':workspace', summary: 'unknown' })
  assert.equal(JSON.parse(storage._store.get('dsh-codex-chat-prefs-v1')).summary, '')
  const legacy = memoryStorage({ 'dsh-codex-chat-prefs-v1': JSON.stringify({ model: 'old-model', effort: 'low', mode: ':read-only' }) })
  assert.equal(loadApi(legacy).api.loadChatPrefs().summary, '')
  const invalid = memoryStorage({ 'dsh-codex-chat-prefs-v1': JSON.stringify({ summary: 'DETAILED' }) })
  assert.equal(loadApi(invalid).api.loadChatPrefs().summary, '')
})

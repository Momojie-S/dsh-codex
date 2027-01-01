// Client bundle forbids import/export, so test its top-level service-tier and chat-prefs helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('function validServiceTier(')
const end = source.indexOf('function isToolActivityItem(', start)
assert.ok(start >= 0 && end > start, 'service-tier helper block must exist in client source')
const snippet = source.slice(start, end) + `
globalThis.__tierApi = {
  validServiceTier, serviceTierChoices, effectiveServiceTier, serviceTierFromThreadResult,
  loadChatPrefs, saveChatPrefs,
}
`
const plain = (value) => JSON.parse(JSON.stringify(value))

function memoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial))
  return {
    getItem(key) { return store.has(key) ? store.get(key) : null },
    setItem(key, value) { store.set(key, String(value)) },
    removeItem(key) { store.delete(key) },
    _store: store,
  }
}

function loadApi(storage = memoryStorage()) {
  const context = {
    CHAT_PREFS_STORAGE_KEY: 'dsh-codex-chat-prefs-v1',
    localStorage: storage,
  }
  vm.runInNewContext(snippet, context, { filename: 'client-service-tier-helpers.js' })
  return { api: context.__tierApi, storage }
}

const { api } = loadApi()

test('serviceTierChoices: always offers explicit Standard and normalizes advertised tiers', () => {
  assert.deepEqual(plain(api.serviceTierChoices(null)), [
    { id: 'default', name: '标准', description: '标准速度与用量。' },
  ])
  assert.deepEqual(plain(api.serviceTierChoices({})), [
    { id: 'default', name: '标准', description: '标准速度与用量。' },
  ])
  assert.deepEqual(plain(api.serviceTierChoices({ serviceTiers: 'not-an-array' })), [
    { id: 'default', name: '标准', description: '标准速度与用量。' },
  ])
  const choices = api.serviceTierChoices({
    serviceTiers: [
      { id: 'default', name: '重复标准', description: 'ignored' },
      { id: ' priority ', name: ' Fast ', description: ' 更快的响应，按更高用量计费 ' },
      null,
      'bad',
      [],
      { id: '', name: '空 id' },
      { id: 'priority', name: '重复 Fast', description: 'ignored' },
      { id: 'ultrafast', description: '最高速度' },
      { id: 'custom', name: '', description: 7 },
    ],
  })
  assert.deepEqual(plain(choices), [
    { id: 'default', name: '标准', description: '标准速度与用量。' },
    { id: 'priority', name: 'Fast', description: '更快的响应，按更高用量计费' },
    { id: 'ultrafast', name: 'ultrafast', description: '最高速度' },
    { id: 'custom', name: 'custom', description: '' },
  ])
})

test('effectiveServiceTier: preserves empty and valid choices, falls back to explicit Standard when a known model lacks the tier', () => {
  const withTiers = { serviceTiers: [{ id: 'priority', name: 'Fast' }, { id: 'ultrafast', name: 'Ultrafast' }] }
  const standardOnly = { serviceTiers: [] }
  assert.equal(api.effectiveServiceTier('', withTiers), '')
  assert.equal(api.effectiveServiceTier('   ', withTiers), '')
  assert.equal(api.effectiveServiceTier(null, withTiers), '')
  assert.equal(api.effectiveServiceTier(' priority ', withTiers), 'priority')
  assert.equal(api.effectiveServiceTier('ultrafast', withTiers), 'ultrafast')
  assert.equal(api.effectiveServiceTier('default', withTiers), 'default')
  assert.equal(api.effectiveServiceTier('priority', standardOnly), 'default')
  assert.equal(api.effectiveServiceTier('priority', null), 'priority')
  assert.equal(api.effectiveServiceTier('priority', undefined), 'priority')
  assert.equal(api.effectiveServiceTier('unadvertised', withTiers), 'default')
})

test('serviceTierFromThreadResult: distinguishes an absent field from an explicit empty/null tier', () => {
  assert.equal(api.serviceTierFromThreadResult(null), null)
  assert.equal(api.serviceTierFromThreadResult('text'), null)
  assert.equal(api.serviceTierFromThreadResult([]), null)
  assert.equal(api.serviceTierFromThreadResult({ model: 'm' }), null)
  assert.equal(api.serviceTierFromThreadResult({ serviceTier: ' priority ' }), 'priority')
  assert.equal(api.serviceTierFromThreadResult({ serviceTier: 'default' }), 'default')
  assert.equal(api.serviceTierFromThreadResult({ serviceTier: '' }), '')
  assert.equal(api.serviceTierFromThreadResult({ serviceTier: null }), '')
  assert.equal(api.serviceTierFromThreadResult({ serviceTier: 42 }), '')
})

test('validServiceTier: trims strings and treats other values as empty', () => {
  assert.equal(api.validServiceTier(' priority '), 'priority')
  assert.equal(api.validServiceTier('  '), '')
  assert.equal(api.validServiceTier(null), '')
  assert.equal(api.validServiceTier(undefined), '')
  assert.equal(api.validServiceTier(42), '')
  assert.equal(api.validServiceTier({ id: 'priority' }), '')
})

test('chat prefs: backward-compatible load, trimmed save and tolerant storage failures', () => {
  const { api: localApi, storage } = loadApi()
  const empty = { model: '', effort: '', serviceTier: '', mode: '', summary: '', personality: '' }
  assert.deepEqual(plain(localApi.loadChatPrefs()), empty)
  localApi.saveChatPrefs({ model: ' model-a ', effort: ' high ', serviceTier: ' priority ', mode: ' :workspace ', summary: ' detailed ' })
  assert.deepEqual(JSON.parse(storage._store.get('dsh-codex-chat-prefs-v1')), {
    model: 'model-a',
    effort: 'high',
    serviceTier: 'priority',
    mode: ':workspace',
    summary: 'detailed',
    personality: '',
  })
  assert.deepEqual(plain(localApi.loadChatPrefs()), {
    model: 'model-a', effort: 'high', serviceTier: 'priority', mode: ':workspace', summary: 'detailed', personality: '',
  })

  const legacy = memoryStorage({ 'dsh-codex-chat-prefs-v1': JSON.stringify({ model: 'old-model', effort: 'low', mode: ':read-only' }) })
  assert.deepEqual(plain(loadApi(legacy).api.loadChatPrefs()), {
    model: 'old-model', effort: 'low', serviceTier: '', mode: ':read-only', summary: '', personality: '',
  })
  const broken = memoryStorage({ 'dsh-codex-chat-prefs-v1': '{broken' })
  assert.deepEqual(plain(loadApi(broken).api.loadChatPrefs()), empty)
  const arrayValue = memoryStorage({ 'dsh-codex-chat-prefs-v1': '[]' })
  assert.deepEqual(plain(loadApi(arrayValue).api.loadChatPrefs()), empty)

  const blocked = {
    getItem() { throw new Error('blocked') },
    setItem() { throw new Error('blocked') },
  }
  const blockedApi = loadApi(blocked).api
  assert.deepEqual(plain(blockedApi.loadChatPrefs()), empty)
  assert.doesNotThrow(() => blockedApi.saveChatPrefs({ model: 'm', effort: 'low', serviceTier: 'priority', mode: ':workspace' }))
})

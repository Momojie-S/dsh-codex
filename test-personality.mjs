// Client bundle forbids import/export, so test its top-level personality helpers and chat-prefs field from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('function validServiceTier(')
const end = source.indexOf('function isToolActivityItem(', start)
assert.ok(start >= 0 && end > start, 'personality helper block must exist in client source')
const snippet = source.slice(start, end) + `
globalThis.__personalityApi = {
  PERSONALITY_CHOICES,
  validPersonality,
  personalityOptions,
  personalityLabel,
  personalitySupported,
  effectivePersonality,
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
  vm.runInNewContext(snippet, context, { filename: 'client-personality-helpers.js' })
  return { api: context.__personalityApi, storage }
}

const { api } = loadApi()

test('validPersonality: accepts the three wire values after trimming and rejects everything else', () => {
  for (const value of ['none', 'friendly', 'pragmatic']) {
    assert.equal(api.validPersonality(value), value)
    assert.equal(api.validPersonality(`  ${value}  `), value)
  }
  for (const value of [null, undefined, '', '   ', 'NONE', 'friendly style', 'default', 'auto', 42, {}, ['friendly']]) {
    assert.equal(api.validPersonality(value), '')
  }
})

test('personalityOptions/label: stable four-choice menu with Chinese labels and guidance descriptions', () => {
  const rawOptions = api.personalityOptions()
  const options = plain(rawOptions)
  assert.deepEqual(options.map((option) => option.id), ['', 'none', 'friendly', 'pragmatic'])
  assert.deepEqual(options.map((option) => option.text), ['默认', '无', '友好', '务实'])
  assert.deepEqual(options.map((option) => option.label), ['默认', '无', '友好', '务实'])
  assert.deepEqual(options.map((option) => option.description), [
    '沿用服务端当前的人格设置。',
    '不添加人格设定。',
    '使用更友好、亲切的回复风格。',
    '使用更直接、务实的回复风格。',
  ])
  const secondOptions = api.personalityOptions()
  const thirdOptions = api.personalityOptions()
  assert.notEqual(rawOptions, secondOptions)
  assert.notEqual(secondOptions, thirdOptions)
  assert.notEqual(secondOptions[0], thirdOptions[0])
  assert.notEqual(secondOptions[3], thirdOptions[3])
  assert.deepEqual(plain(secondOptions), options)
  assert.deepEqual(plain(thirdOptions), options)
  assert.equal(api.personalityLabel(''), '默认')
  assert.equal(api.personalityLabel(null), '默认')
  assert.equal(api.personalityLabel('unknown'), '默认')
  assert.equal(api.personalityLabel('none'), '无')
  assert.equal(api.personalityLabel(' friendly '), '友好')
  assert.equal(api.personalityLabel('pragmatic'), '务实')
})

test('personality support: only an explicit supportsPersonality === false clears a selected value', () => {
  const supported = { id: 'model-a', supportsPersonality: true }
  const unsupported = { id: 'model-b', supportsPersonality: false }
  const missing = { id: 'model-c' }
  for (const model of [null, undefined, {}, 'text', 42, [], true, false, supported, missing]) {
    assert.equal(api.personalitySupported(model), true)
  }
  assert.equal(api.personalitySupported(unsupported), false)
  assert.equal(api.effectivePersonality('friendly', supported), 'friendly')
  assert.equal(api.effectivePersonality(' friendly ', missing), 'friendly')
  assert.equal(api.effectivePersonality('pragmatic', null), 'pragmatic')
  assert.equal(api.effectivePersonality('none', undefined), 'none')
  assert.equal(api.effectivePersonality('friendly', unsupported), '')
  assert.equal(api.effectivePersonality('none', unsupported), '')
  assert.equal(api.effectivePersonality('', unsupported), '')
  assert.equal(api.effectivePersonality('unknown', supported), '')
  assert.equal(api.effectivePersonality(42, supported), '')
})

test('chat prefs: personality is trimmed, validated, persisted and backward compatible', () => {
  const { api: localApi, storage } = loadApi()
  assert.equal(localApi.loadChatPrefs().personality, '')
  localApi.saveChatPrefs({ model: 'model-a', effort: 'high', serviceTier: 'priority', mode: ':workspace', summary: 'concise', personality: ' friendly ' })
  assert.equal(JSON.parse(storage._store.get('dsh-codex-chat-prefs-v1')).personality, 'friendly')
  assert.equal(localApi.loadChatPrefs().personality, 'friendly')
  localApi.saveChatPrefs({ model: 'model-a', effort: 'high', serviceTier: 'priority', mode: ':workspace', summary: 'concise', personality: 'unknown' })
  assert.equal(JSON.parse(storage._store.get('dsh-codex-chat-prefs-v1')).personality, '')
  assert.equal(localApi.loadChatPrefs().personality, '')
  const legacy = memoryStorage({ 'dsh-codex-chat-prefs-v1': JSON.stringify({ model: 'old-model', effort: 'low', mode: ':read-only' }) })
  assert.equal(loadApi(legacy).api.loadChatPrefs().personality, '')
  const invalid = memoryStorage({ 'dsh-codex-chat-prefs-v1': JSON.stringify({ personality: 'FRIENDLY' }) })
  assert.equal(loadApi(invalid).api.loadChatPrefs().personality, '')
  const blocked = {
    getItem() { throw new Error('blocked') },
    setItem() { throw new Error('blocked') },
  }
  const blockedApi = loadApi(blocked).api
  assert.equal(blockedApi.loadChatPrefs().personality, '')
  assert.doesNotThrow(() => blockedApi.saveChatPrefs({ model: 'm', effort: 'low', serviceTier: 'priority', mode: ':workspace', personality: 'friendly' }))
})

// Client bundle forbids import/export, so test its top-level model-label helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('function validTurnModel(')
const end = source.indexOf('function normalizeLocalMarkdownPath(')
assert.ok(start >= 0 && end > start, 'model-label helper block must exist in client source')
const snippet = source.slice(start, end) + `
globalThis.__modelApi = {
  validTurnModel, turnModelKey, loadStoredTurnModels, saveStoredTurnModels, rememberTurnModel,
  turnModelFor, recordThreadTurnModels, modelDisplayNameFor, activeTurnIdOfThread,
  threadActiveTurnMatches, bumpTrackedActiveTurnRevision, setTrackedActiveTurn, TurnModelLabel,
}`

const keyOf = (threadId, turnId) => JSON.stringify([threadId, turnId])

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
    TURN_MODELS_STORAGE_KEY: 'dsh-codex-turn-models-v1',
    TURN_MODELS_LIMIT: 2000,
    TURN_MODEL_UNAVAILABLE_LABEL: '模型未记录',
    TURN_MODEL_UNAVAILABLE_TITLE: '该回合使用的模型未记录，无法从当前设置推断',
    localStorage: storage,
    asRecord(value) {
      return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null
    },
    h(type, props, ...children) { return { type, props: props || {}, children } },
    console,
  }
  vm.runInNewContext(snippet, context, { filename: 'client-model-helpers.js' })
  return { api: context.__modelApi, storage, context }
}

test('validTurnModel: trims for emptiness but bounds the raw length', () => {
  const { api } = loadApi()
  assert.equal(api.validTurnModel('model-a'), true)
  assert.equal(api.validTurnModel('a'.repeat(256)), true)
  assert.equal(api.validTurnModel('a'.repeat(257)), false)
  assert.equal(api.validTurnModel('  model-a  '), true)
  assert.equal(api.validTurnModel(''), false)
  assert.equal(api.validTurnModel('   '), false)
  assert.equal(api.validTurnModel(null), false)
  assert.equal(api.validTurnModel(undefined), false)
  assert.equal(api.validTurnModel(42), false)
  assert.equal(api.validTurnModel(['model-a']), false)
})

test('turnModelKey: JSON pair of thread and turn ids', () => {
  const { api } = loadApi()
  assert.equal(api.turnModelKey('t-1', 'turn-1'), '["t-1","turn-1"]')
})

test('loadStoredTurnModels: slices raw records, tolerates damage and validates keys/models', () => {
  const records = [[keyOf('old', 'turn'), 'model-old']]
  for (let i = 0; i < 1999; i += 1) records.push(null)
  records.push([keyOf('new', 'turn'), 'model-new'])
  const raw = [
    ...records,
    [keyOf('dup', 'turn'), 'model-a'],
    [keyOf('dup', 'turn'), 'model-b'],
    ['', 'model-a'],
    ['   ', 'model-a'],
    ['x'.repeat(1025), 'model-a'],
    [42, 'model-a'],
    [keyOf('blank-model', 'turn'), '   '],
    [keyOf('long-model', 'turn'), 'x'.repeat(257)],
    'not-an-array',
  ]
  const storage = memoryStorage({ 'dsh-codex-turn-models-v1': JSON.stringify(raw) })
  const { api } = loadApi(storage)
  const map = api.loadStoredTurnModels()
  assert.equal(map.has(keyOf('old', 'turn')), false)
  assert.equal(map.get(keyOf('new', 'turn')), 'model-new')
  assert.equal(map.get(keyOf('dup', 'turn')), 'model-b')
  assert.equal(map.has(''), false)
  assert.equal(map.has('   '), false)
  assert.equal(map.has('x'.repeat(1025)), false)
  assert.equal(map.has('42'), false)
  assert.equal(map.has(keyOf('blank-model', 'turn')), false)
  assert.equal(map.has(keyOf('long-model', 'turn')), false)
  assert.equal(map.size, 2)

  const corrupt = memoryStorage({ 'dsh-codex-turn-models-v1': '{not json' })
  assert.equal(loadApi(corrupt).api.loadStoredTurnModels().size, 0)
  const nonArray = memoryStorage({ 'dsh-codex-turn-models-v1': '{"a":1}' })
  assert.equal(loadApi(nonArray).api.loadStoredTurnModels().size, 0)
  const throwing = { getItem() { throw new Error('denied') }, setItem() { throw new Error('quota') } }
  assert.equal(loadApi(throwing).api.loadStoredTurnModels().size, 0)
})

test('rememberTurnModel: dedupes same value, updates in place, evicts oldest insertion, rejects invalid ids', () => {
  const { api } = loadApi()
  const map = new Map()
  assert.equal(api.rememberTurnModel(map, 't', 'turn-1', 'model-a'), true)
  assert.equal(api.rememberTurnModel(map, 't', 'turn-1', 'model-a'), false)
  assert.equal(api.rememberTurnModel(map, 't', 'turn-1', 'model-c'), true)
  assert.deepEqual([...map.entries()], [[keyOf('t', 'turn-1'), 'model-c']])
  assert.equal(api.rememberTurnModel(map, ' ', 'turn-1', 'model-a'), false)
  assert.equal(api.rememberTurnModel(map, 't', '   ', 'model-a'), false)
  assert.equal(api.rememberTurnModel(map, '', 'turn-1', 'model-a'), false)
  assert.equal(api.rememberTurnModel(map, 't', 'turn-1', '   '), false)
  assert.equal(api.rememberTurnModel(map, 't', 'turn-1', 'x'.repeat(257)), false)
  assert.equal(api.rememberTurnModel(map, 't', 'a'.repeat(600) + 'b'.repeat(600), 'model-a'), false)

  const full = new Map()
  for (let i = 0; i < 2000; i += 1) full.set(keyOf('filler', String(i)), 'model-a')
  assert.equal(api.rememberTurnModel(full, 'filler', '0', 'model-b'), true)
  assert.equal(full.size, 2000)
  assert.equal(full.get(keyOf('filler', '0')), 'model-b')
  assert.equal(api.rememberTurnModel(full, 'filler', '2000', 'model-b'), true)
  assert.equal(full.size, 2000)
  assert.equal(full.has(keyOf('filler', '0')), false)
  assert.equal(full.has(keyOf('filler', '2000')), true)
  assert.equal(full.has(keyOf('filler', '1')), true)
})

test('turnModelFor / recordThreadTurnModels: explicit valid turn.model wins, invalid falls back to storage', () => {
  const { api } = loadApi()
  const map = new Map([[keyOf('t', 'turn-1'), 'model-stored']])
  assert.equal(api.turnModelFor('t', { id: 'turn-1', model: 'model-direct' }, map), 'model-direct')
  assert.equal(api.turnModelFor('t', { id: 'turn-1', model: '   ' }, map), 'model-stored')
  assert.equal(api.turnModelFor('t', { id: 'turn-1' }, map), 'model-stored')
  assert.equal(api.turnModelFor('t', { id: 'turn-2' }, map), '')
  assert.equal(api.turnModelFor('', { id: 'turn-1' }, map), '')
  assert.equal(api.turnModelFor('t', { id: 'turn-1', model: 'x'.repeat(257) }, map), 'model-stored')

  const changed = api.recordThreadTurnModels({
    id: 't',
    turns: [
      { id: 'turn-1', model: 'model-x' },
      { id: 'turn-2', model: '   ' },
      { id: 'turn-3' },
      { id: 'turn-4', model: 'x'.repeat(257) },
      null,
    ],
  }, map)
  assert.equal(changed, true)
  assert.equal(map.get(keyOf('t', 'turn-1')), 'model-x')
  assert.equal(map.has(keyOf('t', 'turn-2')), false)
  assert.equal(map.has(keyOf('t', 'turn-3')), false)
  assert.equal(map.has(keyOf('t', 'turn-4')), false)
  assert.equal(api.recordThreadTurnModels({ id: 't', turns: [{ id: 'turn-1', model: 'model-x' }] }, map), false)
  assert.equal(api.recordThreadTurnModels({ id: '', turns: [{ id: 'turn-1', model: 'model-x' }] }, map), false)
})

test('modelDisplayNameFor: catalog id or model field, blank displayName falls back, unknown stays raw', () => {
  const { api } = loadApi()
  const models = [
    { id: 'model-a', model: 'provider-a', displayName: 'Model A' },
    { id: 'model-b', displayName: '  Model B  ' },
    { id: 'model-c', displayName: '   ' },
  ]
  assert.equal(api.modelDisplayNameFor('model-a', models), 'Model A')
  assert.equal(api.modelDisplayNameFor('provider-a', models), 'Model A')
  assert.equal(api.modelDisplayNameFor('model-b', models), '  Model B  ')
  assert.equal(api.modelDisplayNameFor('model-c', models), 'model-c')
  assert.equal(api.modelDisplayNameFor('raw-custom', models), 'raw-custom')
  assert.equal(api.modelDisplayNameFor('   ', models), '')
})

test('tracked active turn helpers and snapshot turn checks', () => {
  const { api } = loadApi()
  const ids = new Map()
  const revisions = new Map()
  assert.equal(api.activeTurnIdOfThread({ turns: [{ id: 't1', status: 'completed' }, { id: 't2', status: 'inProgress' }, { id: 't3', status: 'completed' }] }), 't2')
  assert.equal(api.activeTurnIdOfThread({ turns: [] }), '')
  assert.equal(api.threadActiveTurnMatches({ turns: [{ id: 't1', status: 'completed' }, { id: 't2', status: 'inProgress' }] }, 't2'), true)
  assert.equal(api.threadActiveTurnMatches({ turns: [{ id: 't1', status: 'inProgress' }, { id: 't2', status: 'completed' }] }, 't1'), false)
  assert.equal(api.threadActiveTurnMatches({ turns: [{ id: 't1', status: 'inProgress' }] }, 'other'), false)
  assert.equal(api.threadActiveTurnMatches({ turns: [] }, 't1'), false)

  const r1 = api.setTrackedActiveTurn(ids, revisions, 't', 't1')
  assert.equal(r1, 1)
  assert.equal(ids.get('t'), 't1')
  const r2 = api.bumpTrackedActiveTurnRevision(revisions, 't')
  assert.equal(r2, 2)
  assert.equal(ids.get('t'), 't1')
  const r3 = api.setTrackedActiveTurn(ids, revisions, 't', '')
  assert.equal(r3, 3)
  assert.equal(ids.has('t'), false)
  assert.equal(api.setTrackedActiveTurn(ids, revisions, '', 't1'), 0)
})

test('TurnModelLabel: visible label plus title and aria-label', () => {
  const { api } = loadApi()
  const models = [{ id: 'model-a', displayName: 'Model A' }]
  const known = api.TurnModelLabel({ model: 'model-a', models })
  assert.equal(known.type, 'span')
  assert.equal(known.props.className, 'cdx-turn-model')
  assert.equal(known.props.title, '该回合使用的模型：model-a')
  assert.equal(known.props['aria-label'], '该回合使用的模型：model-a')
  assert.equal(known.children[0], 'Model A')

  const unknown = api.TurnModelLabel({ model: '', models })
  assert.equal(unknown.children[0], '模型未记录')
  assert.equal(unknown.props.title, '该回合使用的模型未记录，无法从当前设置推断')
  assert.equal(unknown.props['aria-label'], unknown.props.title)

  const raw = api.TurnModelLabel({ model: 'raw-custom', models })
  assert.equal(raw.children[0], 'raw-custom')
  assert.equal(raw.props.title, '该回合使用的模型：raw-custom')
})

test('saveStoredTurnModels: write failure is swallowed and leaves memory map intact', () => {
  const storage = { getItem() { return null }, setItem() { throw new Error('quota') } }
  const { api } = loadApi(storage)
  const map = new Map([[keyOf('t', 'turn-1'), 'model-a']])
  assert.doesNotThrow(() => api.saveStoredTurnModels(map))
  assert.equal(map.get(keyOf('t', 'turn-1')), 'model-a')
})

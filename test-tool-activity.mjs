// Client bundle forbids import/export, so test its top-level stored-id toggle helper from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
// Keep the stored-id helper block (load/save/toggle) between these two functions when moving code.
const start = source.indexOf('function loadStoredIdList(')
const end = source.indexOf('function pinnedThreadLookupBatches(', start)
assert.ok(start >= 0 && end > start, 'stored id list helper block must exist in client source')
const snippet = source.slice(start, end) + `
globalThis.__storedIdApi = { loadStoredIdList, saveStoredIdList, toggleStoredId, loadStoredFlag, saveStoredFlag, hiddenToolActivityAfterThreadStart }
`
const context = {}
vm.runInNewContext(snippet, context, { filename: 'client-stored-id-helpers.js' })
const api = context.__storedIdApi
const runWithStoredIds = (storage) => {
  const isolated = {}
  if (storage !== undefined) isolated.localStorage = storage
  vm.runInNewContext(snippet, isolated, { filename: 'client-stored-id-helpers.js' })
  return isolated.__storedIdApi
}

test('toggleStoredId: toggles valid ids without mutating input, drops invalid values and enforces the cap', () => {
  const original = ['a', 'b', 'a', '', null, 42, 'c']
  assert.deepEqual(Array.from(api.toggleStoredId(original, 'b')), ['a', 'c'])
  assert.deepEqual(original, ['a', 'b', 'a', '', null, 42, 'c'])
  const forAppend = ['a', 'c']
  assert.deepEqual(Array.from(api.toggleStoredId(forAppend, 'd')), ['a', 'c', 'd'])
  assert.deepEqual(forAppend, ['a', 'c'])
  assert.deepEqual(Array.from(api.toggleStoredId(['a', 'b', 'c'], 'd', 3)), ['b', 'c', 'd'])
  assert.deepEqual(Array.from(api.toggleStoredId(['a', 'b', 'c'], 'b', 3)), ['a', 'c'])
  assert.deepEqual(Array.from(api.toggleStoredId(['a', 'b', 'c'], 'd', 1)), ['d'])
  assert.deepEqual(Array.from(api.toggleStoredId(['a', 'b', 'c'], 'd', 1.9)), ['d'])
  assert.deepEqual(Array.from(api.toggleStoredId(['a', 'b'], 'c', -1)), ['a', 'b', 'c'])
  assert.deepEqual(Array.from(api.toggleStoredId(['a', 'b'], 'c', Number.POSITIVE_INFINITY)), ['a', 'b', 'c'])
  assert.deepEqual(Array.from(api.toggleStoredId(['a', 'a', '', 7, 'b'], '')), ['a', 'b'])
  assert.deepEqual(Array.from(api.toggleStoredId(['a', 'b'], null)), ['a', 'b'])
  assert.deepEqual(Array.from(api.toggleStoredId(null, 'x')), ['x'])
  assert.deepEqual(Array.from(api.toggleStoredId(undefined, 'x', 0)), ['x'])
  assert.deepEqual(Array.from(api.toggleStoredId(['a', 'b'], 'c', Number.NaN)), ['a', 'b', 'c'])
  assert.deepEqual(Array.from(api.toggleStoredId(forAppend, 'a', 1)), ['c'])
})

test('loadStoredIdList: validates JSON arrays, filters invalid ids, dedupes and keeps the latest 200', () => {
  const values = new Map()
  const storage = {
    getItem(key) { return values.has(key) ? values.get(key) : null },
    setItem(key, value) { values.set(key, String(value)) },
  }
  const storeApi = runWithStoredIds(storage)
  assert.deepEqual(Array.from(storeApi.loadStoredIdList('ids')), [])
  for (const raw of ['{broken', '{"a":1}', '"text"', '42', 'null', 'true', '']) {
    values.set('ids', raw)
    assert.deepEqual(Array.from(storeApi.loadStoredIdList('ids')), [])
  }
  values.set('ids', JSON.stringify(['a', 'a', '', 42, null, 'b', {}, 'c']))
  assert.deepEqual(Array.from(storeApi.loadStoredIdList('ids')), ['a', 'b', 'c'])
  values.set('ids', JSON.stringify(Array.from({ length: 205 }, (_, index) => `id-${index}`)))
  const loaded = Array.from(storeApi.loadStoredIdList('ids'))
  assert.equal(loaded.length, 200)
  assert.equal(loaded[0], 'id-5')
  assert.equal(loaded[199], 'id-204')
})

test('saveStoredIdList: serializes ids and both list helpers swallow missing or throwing storage', () => {
  const values = new Map()
  const storage = {
    getItem(key) { return values.has(key) ? values.get(key) : null },
    setItem(key, value) { values.set(key, String(value)) },
  }
  const storeApi = runWithStoredIds(storage)
  storeApi.saveStoredIdList('ids', ['a', 'b'])
  assert.equal(values.get('ids'), '["a","b"]')
  assert.deepEqual(Array.from(storeApi.loadStoredIdList('ids')), ['a', 'b'])
  storeApi.saveStoredIdList('ids', [])
  assert.equal(values.get('ids'), '[]')
  const unavailable = runWithStoredIds(undefined)
  assert.deepEqual(Array.from(unavailable.loadStoredIdList('ids')), [])
  assert.doesNotThrow(() => unavailable.saveStoredIdList('ids', ['a']))
  const throwing = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
  const throwingApi = runWithStoredIds(throwing)
  assert.deepEqual(Array.from(throwingApi.loadStoredIdList('ids')), [])
  assert.doesNotThrow(() => throwingApi.saveStoredIdList('ids', ['a']))
})

test('loadStoredFlag and saveStoredFlag: read only true, write boolean strings and swallow storage failures', () => {
  const values = new Map()
  const storage = {
    getItem(key) { return values.has(key) ? values.get(key) : null },
    setItem(key, value) { values.set(key, String(value)) },
  }
  assert.equal(api.loadStoredFlag(storage, 'flag'), false)
  for (const [raw, expected] of [['true', true], ['false', false], ['1', false], [' true ', false], ['TRUE', false]]) {
    values.set('flag', raw)
    assert.equal(api.loadStoredFlag(storage, 'flag'), expected)
  }
  api.saveStoredFlag(storage, 'flag', true)
  assert.equal(values.get('flag'), 'true')
  api.saveStoredFlag(storage, 'flag', false)
  assert.equal(values.get('flag'), 'false')
  api.saveStoredFlag(storage, 'flag', 1)
  assert.equal(values.get('flag'), 'false')
  assert.equal(api.loadStoredFlag(null, 'flag'), false)
  assert.equal(api.loadStoredFlag({}, 'flag'), false)
  const throwing = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
  assert.equal(api.loadStoredFlag(throwing, 'flag'), false)
  assert.doesNotThrow(() => api.saveStoredFlag(throwing, 'flag', true))
  assert.doesNotThrow(() => api.saveStoredFlag(null, 'flag', true))
})

test('hiddenToolActivityAfterThreadStart: inherits only hide preference, dedupes, ignores invalid ids and caps', () => {
  assert.deepEqual(Array.from(api.hiddenToolActivityAfterThreadStart(['a', 'b'], 'c', true)), ['a', 'b', 'c'])
  assert.deepEqual(Array.from(api.hiddenToolActivityAfterThreadStart(['a', 'b'], 'b', true)), ['a', 'b'])
  assert.deepEqual(Array.from(api.hiddenToolActivityAfterThreadStart(['a', 'b'], 'c', false)), ['a', 'b'])
  assert.deepEqual(Array.from(api.hiddenToolActivityAfterThreadStart(['a', '', 'a', 7, null], 'c', true)), ['a', 'c'])
  assert.deepEqual(Array.from(api.hiddenToolActivityAfterThreadStart(null, 'c', true)), ['c'])
  assert.deepEqual(Array.from(api.hiddenToolActivityAfterThreadStart(['a'], 'c', 1)), ['a'])
  assert.deepEqual(Array.from(api.hiddenToolActivityAfterThreadStart(['a'], '', true)), ['a'])
  assert.deepEqual(Array.from(api.hiddenToolActivityAfterThreadStart(['a'], null, true)), ['a'])
  const full = Array.from({ length: 200 }, (_, index) => `t${index}`)
  const next = api.hiddenToolActivityAfterThreadStart(full, 'fresh', true)
  assert.equal(next.length, 200)
  assert.equal(next[0], 't1')
  assert.equal(next[199], 'fresh')
  const overlong = Array.from({ length: 201 }, (_, index) => `t${index}`)
  const normalizedOnly = api.hiddenToolActivityAfterThreadStart(overlong, 't200', false)
  assert.equal(normalizedOnly.length, 200)
  assert.equal(normalizedOnly[0], 't1')
  assert.equal(normalizedOnly[199], 't200')
  const normalizedExisting = api.hiddenToolActivityAfterThreadStart(overlong, 't200', true)
  assert.equal(normalizedExisting.length, 200)
  assert.equal(normalizedExisting[0], 't1')
  const input = ['a', 'b']
  const output = api.hiddenToolActivityAfterThreadStart(input, 'c', true)
  assert.notEqual(output, input)
  assert.deepEqual(input, ['a', 'b'])
})

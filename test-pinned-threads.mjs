// Client bundle forbids import/export, so test its top-level pinned lookup helper from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('function pinnedThreadLookupBatches(')
const end = source.indexOf('function validServiceTier(', start)
assert.ok(start >= 0 && end > start, 'pinned thread lookup helper block must exist in client source')
const snippet = source.slice(start, end) + `
globalThis.__pinnedLookupApi = { pinnedThreadLookupBatches }
`
const context = {}
vm.runInNewContext(snippet, context, { filename: 'client-pinned-thread-lookup-helpers.js' })
const api = context.__pinnedLookupApi

test('pinnedThreadLookupBatches: keeps pinned order, skips loaded/attempted/duplicates and invalid IDs', () => {
  const pinned = ['old-2', 'loaded-1', 'old-1', 'old-2', '', null, 42, 'attempted-1', 'old-3']
  const loaded = ['loaded-1', '', null, 7]
  const attempted = ['attempted-1', 'old-3', 'missing-from-pinned']
  const pinnedSnapshot = JSON.stringify(pinned)
  const loadedSnapshot = JSON.stringify(loaded)
  const attemptedSnapshot = JSON.stringify(attempted)
  assert.deepEqual(Array.from(api.pinnedThreadLookupBatches(pinned, loaded, attempted), (batch) => Array.from(batch)), [['old-2', 'old-1']])
  assert.equal(JSON.stringify(pinned), pinnedSnapshot)
  assert.equal(JSON.stringify(loaded), loadedSnapshot)
  assert.equal(JSON.stringify(attempted), attemptedSnapshot)
})

test('pinnedThreadLookupBatches: splits at 100 by default and clamps custom sizes to the protocol limit', () => {
  const ids = Array.from({ length: 205 }, (_, index) => `thread-${index}`)
  const defaultBatches = Array.from(api.pinnedThreadLookupBatches(ids, [], []), (batch) => Array.from(batch))
  assert.deepEqual(defaultBatches.map((batch) => batch.length), [100, 100, 5])
  assert.deepEqual(defaultBatches.flat(), ids)
  assert.deepEqual(Array.from(api.pinnedThreadLookupBatches(ids, [], [], 60), (batch) => batch.length), [60, 60, 60, 25])
  assert.deepEqual(Array.from(api.pinnedThreadLookupBatches(ids, [], [], 250), (batch) => batch.length), [100, 100, 5])
  assert.deepEqual(Array.from(api.pinnedThreadLookupBatches(ids, [], [], 1), (batch) => batch.length).length, 205)
})

test('pinnedThreadLookupBatches: handles missing inputs, exact boundaries and invalid batch sizes', () => {
  const hundred = Array.from({ length: 100 }, (_, index) => `id-${index}`)
  const hundredOne = [...hundred, 'id-100']
  assert.deepEqual(Array.from(api.pinnedThreadLookupBatches([], [], [])), [])
  assert.deepEqual(Array.from(api.pinnedThreadLookupBatches(null, undefined, null)), [])
  assert.deepEqual(Array.from(api.pinnedThreadLookupBatches(['a', 'b'], ['a', 'b'], [])), [])
  const batchesFor = (ids, size) => Array.from(api.pinnedThreadLookupBatches(ids, [], [], size), (batch) => Array.from(batch))
  assert.deepEqual(batchesFor(hundred, 100).map((batch) => batch.length), [100])
  assert.deepEqual(batchesFor(hundredOne, 100).map((batch) => batch.length), [100, 1])
  for (const size of [0, -5, 2.5, '50', null, Number.NaN]) {
    assert.deepEqual(batchesFor(hundredOne, size).map((batch) => batch.length), [100, 1])
  }
  const duplicates = [...Array.from({ length: 100 }, (_, index) => `dup-${index}`), ...Array.from({ length: 100 }, (_, index) => `dup-${index}`), 'tail']
  assert.deepEqual(Array.from(api.pinnedThreadLookupBatches(duplicates, [], []), (batch) => batch.length), [100, 1])
})

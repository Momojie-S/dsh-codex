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
globalThis.__storedIdApi = { toggleStoredId }
`
const context = {}
vm.runInNewContext(snippet, context, { filename: 'client-stored-id-helpers.js' })
const api = context.__storedIdApi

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

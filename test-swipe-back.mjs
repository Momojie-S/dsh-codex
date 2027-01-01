// Client bundle forbids import/export, so test its top-level swipe-back helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('const SWIPE_BACK_OPEN_DISTANCE =')
const end = source.indexOf('function sidebarStorageObject(', start)
assert.ok(start >= 0 && end > start, 'swipe-back helper block must exist before sidebarStorageObject')
const snippet = source.slice(start, end) + `
globalThis.__swipeApi = {
  SWIPE_BACK_OPEN_DISTANCE,
  SWIPE_BACK_START_DISTANCE,
  SWIPE_BACK_DIRECTION_RATIO,
  swipeBackDeltas,
  swipeBackDragStarted,
  swipeBackShouldOpen,
}
`
const context = {}
vm.runInNewContext(snippet, context, { filename: 'client-swipe-back-helpers.js' })
const api = context.__swipeApi
const plain = (value) => JSON.parse(JSON.stringify(value))

test('swipe-back constants: 56px open distance, 6px drag start and 1.25 horizontal ratio', () => {
  assert.equal(api.SWIPE_BACK_OPEN_DISTANCE, 56)
  assert.equal(api.SWIPE_BACK_START_DISTANCE, 6)
  assert.equal(api.SWIPE_BACK_DIRECTION_RATIO, 1.25)
})

test('swipeBackDeltas: signed horizontal distance, absolute vertical distance and invalid inputs', () => {
  assert.deepEqual(plain(api.swipeBackDeltas(10, 50, 90, 30)), { horizontal: 80, vertical: 20 })
  assert.deepEqual(plain(api.swipeBackDeltas(100, 10, 40, 50)), { horizontal: -60, vertical: 40 })
  assert.deepEqual(plain(api.swipeBackDeltas(10, 10, 10, 10)), { horizontal: 0, vertical: 0 })
  assert.deepEqual(plain(api.swipeBackDeltas('10', '20', '30', '15')), { horizontal: 20, vertical: 5 })
  for (const values of [[NaN, 0, 10, 0], [0, 0, undefined, 0], [0, 0, Infinity, 0], ['x', 0, 10, 0], [0, 0, 10, 'x']]) {
    assert.equal(api.swipeBackDeltas(...values), null)
  }
})

test('swipeBackDragStarted: requires rightward movement past 6px and at least 1.25x vertical movement', () => {
  assert.equal(api.swipeBackDragStarted(4, 200, 10, 200), true)
  assert.equal(api.swipeBackDragStarted(4, 200, 9.9, 200), false)
  assert.equal(api.swipeBackDragStarted(4, 200, 3, 200), false)
  assert.equal(api.swipeBackDragStarted(4, 200, 40, 228), true)
  assert.equal(api.swipeBackDragStarted(4, 200, 40, 229), false)
  assert.equal(api.swipeBackDragStarted(4, 200, 10, 150), false)
  assert.equal(api.swipeBackDragStarted(4, 200, 80, 260), true)
  assert.equal(api.swipeBackDragStarted(NaN, 200, 40, 200), false)
})

test('swipeBackShouldOpen: requires at least 56px rightward, dominant horizontal direction and no cancel', () => {
  assert.equal(api.swipeBackShouldOpen(4, 200, 60, 200), true)
  assert.equal(api.swipeBackShouldOpen(4, 200, 59.9, 200), false)
  assert.equal(api.swipeBackShouldOpen(4, 200, 64, 248), true)
  assert.equal(api.swipeBackShouldOpen(4, 200, 64, 249), false)
  assert.equal(api.swipeBackShouldOpen(100, 200, 20, 200), false)
  assert.equal(api.swipeBackShouldOpen(4, 200, 104, 120), true)
  assert.equal(api.swipeBackShouldOpen(4, 200, 104, 119), false)
  assert.equal(api.swipeBackShouldOpen(4, 200, 104, 200, true), false)
  assert.equal(api.swipeBackShouldOpen(4, 200, NaN, 200), false)
})

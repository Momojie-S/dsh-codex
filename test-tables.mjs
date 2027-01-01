// Client bundle forbids import/export, so test its top-level table-layout helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('const TABLE_TOOLBAR_HEIGHT = 44')
const end = source.indexOf('function MarkdownContent(', start)
assert.ok(start >= 0 && end > start, 'table-layout helper block must exist in client source')
const snippet = source.slice(start, end) + `
globalThis.__tableApi = { TABLE_TOOLBAR_HEIGHT, tableColumnCount, tableOverflowState, sameTableInfos }
`
const context = {}
vm.runInNewContext(snippet, context, { filename: 'client-table-helpers.js' })
const api = context.__tableApi
const overflow = (...args) => ({ ...api.tableOverflowState(...args) })

test('tableColumnCount: reads the first row cell count and tolerates missing rows', () => {
  assert.equal(api.tableColumnCount({ rows: [{ cells: [{}, {}, {}] }, { cells: [{}] }] }), 3)
  assert.equal(api.tableColumnCount({ rows: [] }), 0)
  assert.equal(api.tableColumnCount({}), 0)
  assert.equal(api.tableColumnCount(null), 0)
  assert.equal(api.tableColumnCount(undefined), 0)
})

test('tableOverflowState: edge flags follow horizontal scroll position with one-pixel tolerance', () => {
  assert.deepEqual(overflow(400, 400, 0), { scrollable: false, hasStart: false, hasEnd: false })
  assert.deepEqual(overflow(401, 400, 0), { scrollable: false, hasStart: false, hasEnd: false })
  assert.deepEqual(overflow(600, 400, 0), { scrollable: true, hasStart: false, hasEnd: true })
  assert.deepEqual(overflow(600, 400, 100), { scrollable: true, hasStart: true, hasEnd: true })
  assert.deepEqual(overflow(600, 400, 200), { scrollable: true, hasStart: true, hasEnd: false })
  assert.deepEqual(overflow(600, 400, 199), { scrollable: true, hasStart: true, hasEnd: false })
  assert.deepEqual(overflow(600, 400, -50), { scrollable: true, hasStart: true, hasEnd: true })
})

test('sameTableInfos: compares every rendered table field and array length', () => {
  const first = [{ index: 0, columns: 3, top: 10, left: 0, width: 300, height: 120, scrollable: true, hasStart: false, hasEnd: true }]
  assert.equal(api.sameTableInfos(first, first), true)
  assert.equal(api.sameTableInfos(first, first.map((item) => ({ ...item }))), true)
  assert.equal(api.sameTableInfos(first, []), false)
  assert.equal(api.sameTableInfos(first, [{ ...first[0], hasEnd: false }]), false)
  assert.equal(api.sameTableInfos(first, [{ ...first[0], top: 11 }]), false)
  assert.equal(api.sameTableInfos(first, [{ ...first[0], columns: 4 }]), false)
  assert.equal(api.sameTableInfos(null, first), false)
})

test('TABLE_TOOLBAR_HEIGHT matches the reserved table toolbar padding in CSS', () => {
  assert.equal(api.TABLE_TOOLBAR_HEIGHT, 44)
  assert.match(source, /\.cdx-markdown div\[data-cdx-table-index\] \{[^}]*padding:44px 0 0;/)
  assert.match(source, /\.cdx-table-toolbar \{[^}]*height:44px;/)
})

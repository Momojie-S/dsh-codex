// Client bundle forbids import/export, so test its top-level model menu summary helper from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('function catalogMenuSummaryText(')
const end = source.indexOf('function normalizeLocalMarkdownPath(', start)
assert.ok(start >= 0 && end > start, 'catalog menu summary helper must exist in client source')
const snippet = source.slice(start, end) + `
globalThis.__catalogMenuApi = { catalogMenuSummaryText, catalogRefreshButtonState }
`
const context = {}
vm.runInNewContext(snippet, context, { filename: 'client-catalog-menu-helpers.js' })
const api = context.__catalogMenuApi
const plain = (value) => JSON.parse(JSON.stringify(value))

test('catalogMenuSummaryText: reports visible catalog count for idle and unknown states', () => {
  for (const status of [null, undefined, {}, { phase: 'idle' }, { phase: 'success' }, { phase: 'other' }]) {
    assert.equal(api.catalogMenuSummaryText(status, 0), '模型目录为空')
    assert.equal(api.catalogMenuSummaryText(status, 1), '共 1 个模型')
    assert.equal(api.catalogMenuSummaryText(status, 3), '共 3 个模型')
  }
  assert.equal(api.catalogMenuSummaryText({ phase: 'success' }, '4'), '共 4 个模型')
  assert.equal(api.catalogMenuSummaryText({ phase: 'idle' }, 2.9), '共 2 个模型')
  for (const count of [-1, NaN, Infinity, 'abc', null, undefined, {}]) {
    assert.equal(api.catalogMenuSummaryText({ phase: 'idle' }, count), '模型目录为空')
  }
})

test('catalogMenuSummaryText: reports loading and failure states, including retained catalog count', () => {
  assert.equal(api.catalogMenuSummaryText({ phase: 'loading' }, 0), '正在刷新模型目录…')
  assert.equal(api.catalogMenuSummaryText({ phase: 'loading' }, 5), '正在刷新模型目录…')
  assert.equal(api.catalogMenuSummaryText({ phase: 'loading', message: 'x' }, -1), '正在刷新模型目录…')
  assert.equal(api.catalogMenuSummaryText({ phase: 'error' }, 2), '模型目录刷新失败，保留上次 2 个模型')
  assert.equal(api.catalogMenuSummaryText({ phase: 'error', message: '失败' }, 1), '模型目录刷新失败，保留上次 1 个模型')
  assert.equal(api.catalogMenuSummaryText({ phase: 'error' }, 0), '模型目录刷新失败，暂无可用模型')
  for (const count of [-2, NaN, Infinity, 'abc', null, undefined]) {
    assert.equal(api.catalogMenuSummaryText({ phase: 'error' }, count), '模型目录刷新失败，暂无可用模型')
  }
})

test('catalogRefreshButtonState: only the loading phase disables and relabels the settings refresh button', () => {
  assert.deepEqual(plain(api.catalogRefreshButtonState({ phase: 'loading', message: '' })), {
    loading: true, disabled: true, busy: true, text: '刷新中…',
  })
  for (const status of [null, undefined, {}, 'loading', 42, { phase: 'idle' }, { phase: 'success' }, { phase: 'error', message: '失败' }, { phase: 'other' }]) {
    assert.deepEqual(plain(api.catalogRefreshButtonState(status)), {
      loading: false, disabled: false, busy: false, text: '刷新模型目录',
    })
  }
})

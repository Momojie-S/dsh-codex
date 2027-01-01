// Client bundle forbids import/export, so test its top-level catalog status helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('const MODEL_CATALOG_ERROR_MAX_LENGTH =')
const end = source.indexOf('function normalizeLocalMarkdownPath(', start)
assert.ok(start >= 0 && end > start, 'catalog status helper block must exist in client source')
const snippet = source.slice(start, end) + `
globalThis.__catalogStatusApi = { MODEL_CATALOG_ERROR_MAX_LENGTH, catalogErrorSummary, catalogRefreshNotice }
`
const context = {}
vm.runInNewContext(snippet, context, { filename: 'client-catalog-status-helpers.js' })
const api = context.__catalogStatusApi
const plain = (value) => JSON.parse(JSON.stringify(value))

test('catalogRefreshNotice: reports loading and error states only, with retry on errors', () => {
  for (const value of [null, undefined, {}, { phase: 'idle' }, { phase: 'success' }, { phase: 'other' }]) {
    assert.equal(api.catalogRefreshNotice(value), null)
  }
  assert.deepEqual(plain(api.catalogRefreshNotice({ phase: 'loading', message: 'ignored' })), {
    tone: 'loading',
    role: 'status',
    text: '正在刷新模型目录…',
    retryable: false,
  })
  assert.deepEqual(plain(api.catalogRefreshNotice({ phase: 'error', message: ' 网络断开 ' })), {
    tone: 'error',
    role: 'alert',
    text: '模型目录刷新失败：网络断开',
    retryable: true,
  })
  assert.deepEqual(plain(api.catalogRefreshNotice({ phase: 'error', message: new Error('响应无效') })), {
    tone: 'error',
    role: 'alert',
    text: '模型目录刷新失败：响应无效',
    retryable: true,
  })
  assert.deepEqual(plain(api.catalogRefreshNotice({ phase: 'error' })), {
    tone: 'error',
    role: 'alert',
    text: '模型目录刷新失败：未知错误',
    retryable: true,
  })
})

test('catalogErrorSummary: normalizes string or object messages and caps long reasons', () => {
  assert.equal(api.MODEL_CATALOG_ERROR_MAX_LENGTH, 300)
  assert.equal(api.catalogErrorSummary('  网络断开  '), '网络断开')
  assert.equal(api.catalogErrorSummary(new Error('模型目录分页游标无效')), '模型目录分页游标无效')
  assert.equal(api.catalogErrorSummary({ message: ' 请求失败 ' }), '请求失败')
  for (const value of [null, undefined, 42, {}, { message: 42 }, { message: '   ' }, '', '   ']) {
    assert.equal(api.catalogErrorSummary(value), '未知错误')
  }
  assert.equal(api.catalogErrorSummary('x'.repeat(300)), 'x'.repeat(300))
  assert.equal(api.catalogErrorSummary('y'.repeat(301)), `${'y'.repeat(300)}…`)
})

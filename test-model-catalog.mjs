// Client bundle forbids import/export, so test its top-level model-catalog pagination helper from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('const MODEL_CATALOG_PAGE_LIMIT =')
const end = source.indexOf('function normalizeLocalMarkdownPath(', start)
assert.ok(start >= 0 && end > start, 'model-catalog helper block must exist in client source')
const snippet = source.slice(start, end) + `
globalThis.__catalogApi = { MODEL_CATALOG_PAGE_LIMIT, MODEL_CATALOG_MAX_CURSORS, fetchModelCatalog }
`
const context = {}
vm.runInNewContext(snippet, context, { filename: 'client-model-catalog-helpers.js' })
const api = context.__catalogApi
const plain = (value) => JSON.parse(JSON.stringify(value))

test('fetchModelCatalog: loads every page with bounded requests, filters hidden models and dedupes by id', async () => {
  const calls = []
  const pages = [
    {
      data: [
        { id: 'model-a', displayName: 'Model A', isDefault: true },
        { id: 'hidden-one', displayName: 'Hidden', hidden: true },
        { id: 'model-b', displayName: 'Model B' },
      ],
      nextCursor: 'page-2',
    },
    {
      data: [
        { id: 'model-a', displayName: 'Model A updated' },
        { id: 'model-b', displayName: 'Model B hidden later', hidden: true },
        { id: 'model-c', displayName: 'Model C', hidden: false },
      ],
      nextCursor: 'page-3',
    },
    {
      data: [{ id: 'model-d', displayName: 'Model D' }],
      nextCursor: null,
    },
  ]
  const result = await api.fetchModelCatalog(async (params) => {
    calls.push(plain(params))
    return pages[calls.length - 1]
  })
  assert.equal(api.MODEL_CATALOG_PAGE_LIMIT, 100)
  assert.equal(api.MODEL_CATALOG_MAX_CURSORS, 100)
  assert.deepEqual(plain(calls), [
    { limit: 100, includeHidden: false },
    { limit: 100, includeHidden: false, cursor: 'page-2' },
    { limit: 100, includeHidden: false, cursor: 'page-3' },
  ])
  const models = plain(result)
  assert.deepEqual(models.map((model) => model.id), ['model-a', 'model-b', 'model-c', 'model-d'])
  assert.equal(models[0].displayName, 'Model A updated')
  assert.equal(models[1].displayName, 'Model B')
  assert.equal(models.some((model) => model.id === 'hidden-one'), false)
})

test('fetchModelCatalog: rejects malformed pages, entries, cursors and propagates page failures', async () => {
  await assert.rejects(() => api.fetchModelCatalog(null), /模型目录加载器不可用/)
  await assert.rejects(() => api.fetchModelCatalog(async () => null), /模型目录响应无效/)
  await assert.rejects(() => api.fetchModelCatalog(async () => ({ data: {} })), /模型目录响应无效/)
  await assert.rejects(() => api.fetchModelCatalog(async () => ({ data: [null] })), /模型目录条目无效/)
  await assert.rejects(() => api.fetchModelCatalog(async () => ({ data: [['bad']] })), /模型目录条目无效/)
  await assert.rejects(() => api.fetchModelCatalog(async () => ({ data: [{}] })), /模型目录条目无效/)
  await assert.rejects(
    () => api.fetchModelCatalog(async () => ({ data: [{ id: 'ok' }, { id: '' }] })),
    /模型目录条目无效/,
  )
  const singlePage = await api.fetchModelCatalog(async () => ({ data: [{ id: 'ok' }] }))
  assert.deepEqual(plain(singlePage).map((model) => model.id), ['ok'])
  for (const nextCursor of [null, undefined, '', 0, false]) {
    let callsForCursor = 0
    const result = await api.fetchModelCatalog(async () => {
      callsForCursor += 1
      return { data: [{ id: `ok-${callsForCursor}` }], nextCursor }
    })
    assert.equal(callsForCursor, 1)
    assert.deepEqual(plain(result).map((model) => model.id), ['ok-1'])
  }
  const hiddenThenVisible = await api.fetchModelCatalog(async () => ({
    data: [{ id: 'later-visible', hidden: true }, { id: 'later-visible', hidden: false, displayName: 'Later visible' }],
  }))
  assert.deepEqual(plain(hiddenThenVisible), [{ id: 'later-visible', hidden: false, displayName: 'Later visible' }])
  await assert.rejects(() => api.fetchModelCatalog(async () => ({ data: [{ id: 123 }] })), /模型目录条目无效/)
  await assert.rejects(
    () => api.fetchModelCatalog(async () => ({ data: [], nextCursor: 123 })),
    /模型目录分页游标无效/,
  )
  let duplicateCalls = 0
  await assert.rejects(
    () => api.fetchModelCatalog(async () => {
      duplicateCalls += 1
      return { data: [{ id: `page-${duplicateCalls}` }], nextCursor: 'same-cursor' }
    }),
    /模型目录分页游标无效/,
  )
  assert.equal(duplicateCalls, 2)

  let failingCalls = 0
  await assert.rejects(
    () => api.fetchModelCatalog(async () => {
      failingCalls += 1
      if (failingCalls === 1) return { data: [{ id: 'first-page' }], nextCursor: 'next' }
      throw new Error('network down')
    }),
    /network down/,
  )
  assert.equal(failingCalls, 2)
})

test('fetchModelCatalog: stops with an error after the maximum number of distinct cursors', async () => {
  let calls = 0
  await assert.rejects(
    () => api.fetchModelCatalog(async () => {
      calls += 1
      return { data: [{ id: `model-${calls}` }], nextCursor: `cursor-${calls}` }
    }),
    /模型目录分页游标无效/,
  )
  assert.equal(calls, 101)

  let boundedCalls = 0
  const bounded = await api.fetchModelCatalog(async () => {
    boundedCalls += 1
    return {
      data: [{ id: `bounded-${boundedCalls}` }],
      nextCursor: boundedCalls <= 100 ? `cursor-${boundedCalls}` : null,
    }
  })
  assert.equal(boundedCalls, 101)
  assert.equal(bounded.length, 101)
})

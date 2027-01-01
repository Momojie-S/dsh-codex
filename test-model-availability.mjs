// Client bundle forbids import/export, so test its top-level model availability helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('const UNAVAILABLE_MODEL_SUFFIX =')
const end = source.indexOf('function normalizeLocalMarkdownPath(', start)
assert.ok(start >= 0 && end > start, 'model availability helper block must exist in client source')
const snippet = source.slice(start, end) + `
globalThis.__modelAvailabilityApi = {
  UNAVAILABLE_MODEL_SUFFIX,
  MODEL_UNAVAILABLE_ALERT_PREFIX,
  isSelectedModelUnavailable,
  unavailableModelAlertText,
}
`
const context = {}
vm.runInNewContext(snippet, context, { filename: 'client-model-availability-helpers.js' })
const api = context.__modelAvailabilityApi

test('isSelectedModelUnavailable: only reports missing non-empty models after a successful catalog load', () => {
  const models = [{ id: 'model-a' }, null, { id: '' }, { id: 'model-b' }]
  assert.equal(api.isSelectedModelUnavailable(false, models, 'missing'), false)
  assert.equal(api.isSelectedModelUnavailable(undefined, [], 'missing'), false)
  for (const notLoaded of [false, undefined, 'true', 1]) {
    assert.equal(api.isSelectedModelUnavailable(notLoaded, models, 'missing'), false)
  }
  assert.equal(api.isSelectedModelUnavailable(true, models, ''), false)
  assert.equal(api.isSelectedModelUnavailable(true, models, null), false)
  assert.equal(api.isSelectedModelUnavailable(true, models, undefined), false)
  assert.equal(api.isSelectedModelUnavailable(true, models, 42), false)
  assert.equal(api.isSelectedModelUnavailable(true, models, 'model-a'), false)
  assert.equal(api.isSelectedModelUnavailable(true, models, 'model-b'), false)
  assert.equal(api.isSelectedModelUnavailable(true, models, 'missing'), true)
  assert.equal(api.isSelectedModelUnavailable(true, [], 'model-a'), true)
  assert.equal(api.isSelectedModelUnavailable(true, null, 'model-a'), true)
  assert.equal(api.isSelectedModelUnavailable(true, { 0: { id: 'model-a' }, length: 1 }, 'model-a'), true)
})

test('unavailable model wording: stable suffix, alert prefix and guidance text', () => {
  assert.equal(api.UNAVAILABLE_MODEL_SUFFIX, '（不可用）')
  assert.equal(api.MODEL_UNAVAILABLE_ALERT_PREFIX, '当前模型不可用')
  assert.equal(
    api.unavailableModelAlertText('model-x'),
    '当前模型不可用：model-x。请刷新模型目录或选择其他模型。',
  )
  assert.equal(
    api.unavailableModelAlertText('not-in-catalog'),
    '当前模型不可用：not-in-catalog。请刷新模型目录或选择其他模型。',
  )
})

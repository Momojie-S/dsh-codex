// Client bundle forbids import/export, so test its top-level sidebar width helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('const SIDEBAR_WIDTH_STORAGE_KEY =')
const end = source.indexOf('function localFileMediaUrl(', start)
assert.ok(start >= 0 && end > start, 'sidebar width helper block must exist in client source')
const snippet = source.slice(start, end) + `
globalThis.__sidebarApi = {
  SIDEBAR_WIDTH_STORAGE_KEY,
  DEFAULT_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_CHAT_WIDTH,
  SIDEBAR_KEYBOARD_STEP,
  SIDEBAR_MOBILE_MAX_WIDTH,
  sidebarMaxWidth,
  normalizeSidebarPreferredWidth,
  clampSidebarWidth,
  sidebarStorageObject,
  loadSidebarPreferredWidth,
  saveSidebarPreferredWidth,
}
`
const context = {}
vm.runInNewContext(snippet, context, { filename: 'client-sidebar-width-helpers.js' })
const api = context.__sidebarApi

test('sidebar width bounds: preserves desktop default, clamps to available chat width and keyboard step', () => {
  assert.equal(api.SIDEBAR_WIDTH_STORAGE_KEY, 'dsh-codex-sidebar-width-v1')
  assert.equal(api.DEFAULT_SIDEBAR_WIDTH, 264)
  assert.equal(api.MIN_SIDEBAR_WIDTH, 220)
  assert.equal(api.MAX_SIDEBAR_WIDTH, 520)
  assert.equal(api.MIN_CHAT_WIDTH, 440)
  assert.equal(api.SIDEBAR_KEYBOARD_STEP, 16)
  assert.equal(api.SIDEBAR_MOBILE_MAX_WIDTH, 760)

  assert.equal(api.sidebarMaxWidth(1280), 520)
  assert.equal(api.sidebarMaxWidth(900), 460)
  assert.equal(api.sidebarMaxWidth(800), 360)
  assert.equal(api.sidebarMaxWidth(700), 260)
  assert.equal(api.sidebarMaxWidth(600), 220)
  assert.equal(api.sidebarMaxWidth(undefined), 220)

  assert.equal(api.normalizeSidebarPreferredWidth(300), 300)
  assert.equal(api.normalizeSidebarPreferredWidth('360'), 360)
  assert.equal(api.normalizeSidebarPreferredWidth(100), 220)
  assert.equal(api.normalizeSidebarPreferredWidth(999), 520)
  assert.equal(api.normalizeSidebarPreferredWidth(300.6), 301)
  for (const invalid of [NaN, Infinity, 'abc', undefined]) {
    assert.equal(api.normalizeSidebarPreferredWidth(invalid), 264)
  }

  assert.equal(api.clampSidebarWidth(300, 1280), 300)
  assert.equal(api.clampSidebarWidth(100, 1280), 220)
  assert.equal(api.clampSidebarWidth(999, 1280), 520)
  assert.equal(api.clampSidebarWidth(500, 900), 460)
  assert.equal(api.clampSidebarWidth(300, 800), 300)
  assert.equal(api.clampSidebarWidth(400, 700), 260)
  assert.equal(api.clampSidebarWidth(NaN, 1280), 264)
})

test('loadSidebarPreferredWidth: normalizes stored widths and tolerates missing, malformed or blocked storage', () => {
  assert.equal(api.sidebarStorageObject(), null)
  const storageOf = (raw, blocked = false) => ({
    getItem(key) {
      assert.equal(key, 'dsh-codex-sidebar-width-v1')
      if (blocked) throw new Error('blocked')
      return raw
    },
  })
  assert.equal(api.loadSidebarPreferredWidth(null), 264)
  assert.equal(api.loadSidebarPreferredWidth({}), 264)
  for (const raw of [null, undefined, '', '   ', 'abc', 'NaN']) {
    assert.equal(api.loadSidebarPreferredWidth(storageOf(raw)), 264)
  }
  assert.equal(api.loadSidebarPreferredWidth(storageOf('360')), 360)
  assert.equal(api.loadSidebarPreferredWidth(storageOf(' 300.6 ')), 301)
  assert.equal(api.loadSidebarPreferredWidth(storageOf('100')), 220)
  assert.equal(api.loadSidebarPreferredWidth(storageOf('9999')), 520)
  assert.equal(api.loadSidebarPreferredWidth(storageOf(null, true)), 264)
})

test('saveSidebarPreferredWidth: writes normalized widths under the sidebar key and ignores unavailable storage', () => {
  const writes = []
  const storage = {
    setItem(key, value) {
      writes.push([key, value])
    },
  }
  api.saveSidebarPreferredWidth(storage, 300)
  api.saveSidebarPreferredWidth(storage, 9999)
  api.saveSidebarPreferredWidth(storage, 100)
  api.saveSidebarPreferredWidth(storage, NaN)
  api.saveSidebarPreferredWidth(storage, '360.5')
  assert.deepEqual(writes, [
    ['dsh-codex-sidebar-width-v1', '300'],
    ['dsh-codex-sidebar-width-v1', '520'],
    ['dsh-codex-sidebar-width-v1', '220'],
    ['dsh-codex-sidebar-width-v1', '264'],
    ['dsh-codex-sidebar-width-v1', '361'],
  ])
  assert.doesNotThrow(() => api.saveSidebarPreferredWidth(null, 300))
  assert.doesNotThrow(() => api.saveSidebarPreferredWidth({}, 300))
  assert.doesNotThrow(() => api.saveSidebarPreferredWidth({ setItem() { throw new Error('blocked') } }, 300))
})

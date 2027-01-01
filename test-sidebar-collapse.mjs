// Client bundle forbids import/export, so test its top-level sidebar collapse storage helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('const SIDEBAR_COLLAPSED_STORAGE_KEY =')
const end = source.indexOf('function localFileMediaUrl(', start)
assert.ok(start >= 0 && end > start, 'sidebar collapse helper block must exist in client source')
const snippet = source.slice(start, end) + `\nglobalThis.__sidebarCollapseApi = {
  SIDEBAR_COLLAPSED_STORAGE_KEY,
  loadSidebarCollapsed,
  saveSidebarCollapsed,
}\n`
const context = {}
vm.runInNewContext(snippet, context, { filename: 'client-sidebar-collapse-helpers.js' })
const api = context.__sidebarCollapseApi

test('loadSidebarCollapsed: only trims to the exact "true" string', () => {
  assert.equal(api.SIDEBAR_COLLAPSED_STORAGE_KEY, 'dsh-codex-sidebar-collapsed-v1')
  const storageWith = (value) => ({ getItem: (key) => (key === api.SIDEBAR_COLLAPSED_STORAGE_KEY ? value : null) })
  for (const raw of ['true', ' true ', '\ttrue\n']) {
    assert.equal(api.loadSidebarCollapsed(storageWith(raw)), true)
  }
  for (const raw of [null, undefined, '', '   ', 'false', 'TRUE', 'True', '1', 'yes', 'true false']) {
    assert.equal(api.loadSidebarCollapsed(storageWith(raw)), false)
  }
  const wrongKey = { getItem: () => null }
  assert.equal(api.loadSidebarCollapsed(wrongKey), false)
})

test('loadSidebarCollapsed: unavailable or throwing storage stays expanded', () => {
  for (const storage of [null, undefined, {}, { getItem: 42 }, { getItem() { throw new Error('get denied') } }]) {
    assert.equal(api.loadSidebarCollapsed(storage), false)
  }
})

test('saveSidebarCollapsed: stores true/false strings and ignores unavailable or throwing storage', () => {
  const values = new Map()
  const storage = {
    setItem(key, value) { values.set(key, value) },
  }
  api.saveSidebarCollapsed(storage, true)
  assert.equal(values.get(api.SIDEBAR_COLLAPSED_STORAGE_KEY), 'true')
  api.saveSidebarCollapsed(storage, false)
  assert.equal(values.get(api.SIDEBAR_COLLAPSED_STORAGE_KEY), 'false')
  api.saveSidebarCollapsed(storage, 'true')
  assert.equal(values.get(api.SIDEBAR_COLLAPSED_STORAGE_KEY), 'false')
  for (const broken of [null, undefined, {}, { setItem: 42 }, { setItem() { throw new Error('write denied') } }]) {
    assert.doesNotThrow(() => api.saveSidebarCollapsed(broken, true))
  }
})

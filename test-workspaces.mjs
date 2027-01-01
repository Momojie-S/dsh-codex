// Client bundle forbids import/export, so test its top-level workspace helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('function isAbsoluteCwd(')
const end = source.indexOf('function makeClientMessageId(', start)
assert.ok(start >= 0 && end > start, 'workspace helper block must exist in client source')
const snippet = source.slice(start, end) + `\nglobalThis.__workspaceApi = {
  WORKSPACE_STORAGE_KEY,
  WORKSPACE_ALL_OPTION_ID,
  workspacePathKey,
  workspaceLabel,
  isUsableWorkspaceCwd,
  workspaceSuffix,
  buildWorkspaceOptions,
  workspaceMatchesThread,
  workspaceMenuValue,
  loadStoredWorkspaceCwd,
  saveStoredWorkspaceCwd,
}\n`
const context = {}
vm.runInNewContext(snippet, context, { filename: 'client-workspace-helpers.js' })
const api = context.__workspaceApi
const plain = (value) => JSON.parse(JSON.stringify(value))

test('workspacePathKey: normalizes Windows separators and trailing slashes while preserving POSIX paths', () => {
  assert.equal(api.workspacePathKey(''), '')
  assert.equal(api.workspacePathKey(null), '')
  assert.equal(api.workspacePathKey('   '), '')
  assert.equal(api.workspacePathKey(' D:\\workspace\\app\\ '), 'D:/workspace/app')
  assert.equal(api.workspacePathKey('D:/workspace/app/'), 'D:/workspace/app')
  assert.equal(api.workspacePathKey('d:\\workspace\\app'), 'd:/workspace/app')
  assert.equal(api.workspacePathKey('D:\\'), 'D:/')
  assert.equal(api.workspacePathKey('D:/'), 'D:/')
  assert.equal(api.workspacePathKey('\\\\server\\share\\'), '//server/share')
  assert.equal(api.workspacePathKey('/home/user/project/'), '/home/user/project')
  assert.equal(api.workspacePathKey('/'), '/')
  assert.equal(api.workspacePathKey('/home/user\\literal'), '/home/user\\literal')
})

test('workspaceLabel: returns basename with both separators and keeps root spellings', () => {
  assert.equal(api.workspaceLabel(''), '')
  assert.equal(api.workspaceLabel('D:\\workspace\\project-a\\'), 'project-a')
  assert.equal(api.workspaceLabel('D:/workspace/project-a'), 'project-a')
  assert.equal(api.workspaceLabel('/home/user/project/'), 'project')
  assert.equal(api.workspaceLabel('/'), '/')
  assert.equal(api.workspaceLabel('D:\\'), 'D:\\')
  assert.equal(api.workspaceLabel('\\\\server\\share'), 'share')
})

test('buildWorkspaceOptions: orders default, recent threads and extra cwds; dedupes separator/case-exact keys', () => {
  const options = plain(api.buildWorkspaceOptions({
    defaultCwd: 'D:/workspace/default',
    threads: [
      { id: 't1', cwd: 'D:\\workspace\\project-a' },
      { id: 't2', cwd: 'D:/workspace/default' },
      { id: 't3', cwd: 'D:/workspace/project-b' },
      { id: 't4', cwd: '' },
      { id: 't5' },
      null,
    ],
    extraCwds: ['D:\\workspace\\project-a', 'D:/workspace/old-project', null, '  '],
  }))
  assert.deepEqual(options.map((option) => option.id), [
    'D:/workspace/default',
    'D:/workspace/project-a',
    'D:/workspace/project-b',
    'D:/workspace/old-project',
  ])
  assert.deepEqual(options.map((option) => option.cwd), [
    'D:/workspace/default',
    'D:\\workspace\\project-a',
    'D:/workspace/project-b',
    'D:/workspace/old-project',
  ])
  assert.deepEqual(options.map((option) => option.text), ['default', 'project-a', 'project-b', 'old-project'])
  assert.equal(options[0].description, 'D:/workspace/default')
})

test('buildWorkspaceOptions: same-name workspaces get distinguishing trailing path suffixes', () => {
  const options = plain(api.buildWorkspaceOptions({
    threads: [
      { cwd: 'D:\\work\\client\\app' },
      { cwd: 'D:\\work\\server\\app' },
      { cwd: 'D:/work/other/app' },
    ],
  }))
  assert.deepEqual(options.map((option) => option.text), [
    'app (client\\app)',
    'app (server\\app)',
    'app (other/app)',
  ])
  const deeper = plain(api.buildWorkspaceOptions({
    threads: [
      { cwd: 'D:\\x\\client\\app' },
      { cwd: 'D:\\y\\client\\app' },
    ],
  }))
  assert.deepEqual(deeper.map((option) => option.text), [
    'app (x\\client\\app)',
    'app (y\\client\\app)',
  ])
})

test('buildWorkspaceOptions: duplicate basenames ignore trailing separators in their suffixes', () => {
  const options = plain(api.buildWorkspaceOptions({
    threads: [
      { cwd: 'D:\\work\\client\\app\\' },
      { cwd: 'D:\\work\\server\\app' },
    ],
  }))
  assert.deepEqual(options.map((option) => option.text), [
    'app (client\\app)',
    'app (server\\app)',
  ])
  const bothTrailing = plain(api.buildWorkspaceOptions({
    threads: [
      { cwd: 'D:\\work\\client\\app\\' },
      { cwd: 'D:\\work\\server\\app/' },
    ],
  }))
  assert.deepEqual(bothTrailing.map((option) => option.text), [
    'app (client\\app)',
    'app (server\\app)',
  ])
})

test('buildWorkspaceOptions: no options without usable cwd and no suffix for unique basename', () => {
  assert.deepEqual(plain(api.buildWorkspaceOptions()), [])
  assert.deepEqual(plain(api.buildWorkspaceOptions({ defaultCwd: '', threads: [{ cwd: '' }, {}], extraCwds: [null] })), [])
  const single = plain(api.buildWorkspaceOptions({ threads: [{ cwd: '/home/user/solo' }] }))
  assert.deepEqual(single.map((option) => option.text), ['solo'])
  assert.equal(single[0].id, '/home/user/solo')
  // Relative, drive-relative and bare-UNC-prefix cwds are not usable workspaces.
  assert.deepEqual(plain(api.buildWorkspaceOptions({
    defaultCwd: 'D:relative',
    threads: [{ cwd: 'relative/path' }, { cwd: '\\\\' }, { cwd: 42 }],
    extraCwds: ['D:relative', 'C:'],
  })), [])
  for (const value of ['D:\\work\\app', 'D:/work/app/', '/home/user/app', '\\\\server\\share']) {
    assert.equal(api.isUsableWorkspaceCwd(value), true, value)
  }
  for (const value of ['', '  ', 'relative/path', 'D:relative', '\\\\', 'C:', null, undefined, 42]) {
    assert.equal(api.isUsableWorkspaceCwd(value), false, String(value))
  }
})

test('workspaceMatchesThread: All matches everything, concrete keys require normalized cwd match', () => {
  assert.equal(api.workspaceMatchesThread({ cwd: 'D:\\workspace\\a' }, ''), true)
  assert.equal(api.workspaceMatchesThread({ cwd: '' }, ''), true)
  assert.equal(api.workspaceMatchesThread(null, ''), true)
  assert.equal(api.workspaceMatchesThread({ cwd: 'D:/workspace/a' }, 'D:/workspace/a'), true)
  assert.equal(api.workspaceMatchesThread({ cwd: 'D:\\workspace\\a\\' }, 'D:/workspace/a'), true)
  assert.equal(api.workspaceMatchesThread({ cwd: 'D:/workspace/b' }, 'D:/workspace/a'), false)
  assert.equal(api.workspaceMatchesThread({ cwd: '' }, 'D:/workspace/a'), false)
  assert.equal(api.workspaceMatchesThread({}, 'D:/workspace/a'), false)
  assert.equal(api.workspaceMatchesThread(null, 'D:/workspace/a'), false)
})

test('workspaceMenuValue: maps All sentinel and leaves concrete keys unchanged', () => {
  assert.equal(api.WORKSPACE_ALL_OPTION_ID, '__all__')
  assert.equal(api.workspaceMenuValue(''), '__all__')
  assert.equal(api.workspaceMenuValue('/home/user'), '/home/user')
  assert.equal(api.workspaceMenuValue('D:/workspace/a'), 'D:/workspace/a')
})

test('loadStoredWorkspaceCwd: accepts only absolute stored paths, trims and tolerates broken storage', () => {
  assert.equal(api.WORKSPACE_STORAGE_KEY, 'dsh-codex-workspace-v1')
  const storageWith = (value) => ({ getItem: (key) => (key === api.WORKSPACE_STORAGE_KEY ? value : null) })
  assert.equal(api.loadStoredWorkspaceCwd(storageWith(' D:\\workspace\\a ')), 'D:\\workspace\\a')
  assert.equal(api.loadStoredWorkspaceCwd(storageWith('/home/user/a')), '/home/user/a')
  assert.equal(api.loadStoredWorkspaceCwd(storageWith('\\\\server\\share')), '\\\\server\\share')
  for (const raw of ['', '   ', 'relative/path', 'D:relative', '\\\\', 'C:', null, undefined, 42]) {
    assert.equal(api.loadStoredWorkspaceCwd(storageWith(raw)), '')
  }
  for (const storage of [null, undefined, {}, { getItem: 42 }, { getItem() { throw new Error('get denied') } }]) {
    assert.equal(api.loadStoredWorkspaceCwd(storage), '')
  }
})

test('saveStoredWorkspaceCwd: trims and stores only usable absolute paths; ignores broken storage', () => {
  const values = new Map()
  const storage = { setItem(key, value) { values.set(key, value) } }
  api.saveStoredWorkspaceCwd(storage, '  D:\\workspace\\a  ')
  assert.equal(values.get(api.WORKSPACE_STORAGE_KEY), 'D:\\workspace\\a')
  api.saveStoredWorkspaceCwd(storage, '')
  assert.equal(values.get(api.WORKSPACE_STORAGE_KEY), '')
  api.saveStoredWorkspaceCwd(storage, null)
  assert.equal(values.get(api.WORKSPACE_STORAGE_KEY), '')
  for (const raw of ['relative/path', 'D:relative', '\\\\', 'C:', 42]) {
    values.set(api.WORKSPACE_STORAGE_KEY, 'stale')
    api.saveStoredWorkspaceCwd(storage, raw)
    assert.equal(values.get(api.WORKSPACE_STORAGE_KEY), '', String(raw))
  }
  for (const broken of [null, undefined, {}, { setItem: 42 }, { setItem() { throw new Error('write denied') } }]) {
    assert.doesNotThrow(() => api.saveStoredWorkspaceCwd(broken, 'D:\\workspace\\a'))
  }
})

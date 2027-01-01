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
  WORKSPACE_REGISTRY_STORAGE_KEY,
  WORKSPACE_ALL_OPTION_ID,
  WORKSPACE_MANAGE_OPTION_ID,
  WORKSPACE_NAME_MAX_LENGTH,
  workspacePathKey,
  workspaceLabel,
  isUsableWorkspaceCwd,
  workspaceSuffix,
  emptyWorkspaceRegistry,
  normalizeWorkspaceRegistry,
  loadWorkspaceRegistry,
  saveWorkspaceRegistry,
  workspaceRegistryAdd,
  workspaceRegistryRename,
  workspaceRegistryRemove,
  workspaceRegistryReorder,
  workspaceMoveKey,
  workspaceRegistryResetOrder,
  workspaceRegistryRestore,
  workspaceRegistryRestoreAll,
  workspaceRegistrySetDefault,
  workspaceDefaultNewCwd,
  workspaceRegistryHides,
  buildWorkspaceOptions,
  workspaceMatchesFilter,
  filterWorkspaceOptions,
  directoryPickerErrorMessage,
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

test('loadWorkspaceRegistry/saveWorkspaceRegistry: validates shape/version, sanitizes fields and tolerates broken storage', () => {
  assert.equal(api.WORKSPACE_REGISTRY_STORAGE_KEY, 'dsh-codex-workspaces-v1')
  assert.equal(api.WORKSPACE_MANAGE_OPTION_ID, '__manage_workspaces__')
  assert.equal(api.WORKSPACE_NAME_MAX_LENGTH, 80)
  const storageWith = (value) => ({ getItem: (key) => (key === api.WORKSPACE_REGISTRY_STORAGE_KEY ? value : null) })
  const empty = { custom: [], names: [], hidden: [], order: [], defaultCwd: '' }
  for (const raw of [null, undefined, '', '   ', 'not json', '[]', '{}', JSON.stringify({ version: 2, custom: ['D:\\work\\a'] }), JSON.stringify({ version: 1, custom: 'bad' })]) {
    assert.deepEqual(plain(api.loadWorkspaceRegistry(storageWith(raw))), empty, String(raw))
  }
  assert.deepEqual(plain(api.loadWorkspaceRegistry(storageWith(JSON.stringify({ version: 1, custom: ['D:\\work\\a'] })))), {
    custom: ['D:\\work\\a'],
    names: [],
    hidden: [],
    order: [],
    defaultCwd: '',
  })
  const loaded = plain(api.loadWorkspaceRegistry(storageWith(JSON.stringify({
    version: 1,
    custom: [' D:\\work\\a ', 'D:/work/a/', 'relative', 'D:relative', 42, ' ', '/home/me/b', 'C:\\'],
    names: [
      { id: 'D:\\work\\a\\', name: '  我的项目  ' },
      { id: 'D:/work/a', name: 'second' },
      { id: '', name: 'x' },
      { id: '/home/me/b', name: '   ' },
      { id: '/home/me/b', name: 'b'.repeat(100) },
      null,
      'bad',
    ],
    hidden: ['D:\\work\\a\\', 'D:/work/a', '', 42, '/home/me/b'],
    order: ['D:\\work\\a\\', 'D:/work/a', '/home/me/b', '/p/new', '', 42, 'relative', '/p/new'],
    defaultCwd: ' /p/new ',
  }))))
  assert.deepEqual(loaded, {
    custom: ['D:\\work\\a', '/home/me/b', 'C:\\'],
    names: [
      { id: 'D:/work/a', name: '我的项目' },
      { id: '/home/me/b', name: 'b'.repeat(80) },
    ],
    hidden: ['D:/work/a', '/home/me/b'],
    order: ['D:/work/a', '/home/me/b', '/p/new'],
    defaultCwd: '/p/new',
  })
  const values = new Map()
  const storage = { setItem(key, value) { values.set(key, value) } }
  api.saveWorkspaceRegistry(storage, loaded)
  const saved = JSON.parse(values.get(api.WORKSPACE_REGISTRY_STORAGE_KEY))
  assert.equal(saved.version, 1)
  assert.deepEqual(plain(api.loadWorkspaceRegistry({ getItem: (key) => values.get(key) ?? null })), loaded)
  for (const broken of [null, undefined, {}, { getItem: 42 }, { getItem() { throw new Error('read denied') } }]) {
    assert.deepEqual(plain(api.loadWorkspaceRegistry(broken)), empty)
  }
  for (const broken of [null, undefined, {}, { setItem: 42 }, { setItem() { throw new Error('write denied') } }]) {
    assert.doesNotThrow(() => api.saveWorkspaceRegistry(broken, loaded))
  }
})

test('workspace registry operations: add unhides and dedupes, rename caps/clears, remove hides', () => {
  let registry = plain(api.emptyWorkspaceRegistry())
  assert.deepEqual(plain(api.workspaceRegistryAdd(registry, 'relative/path')), plain(api.emptyWorkspaceRegistry()))
  assert.deepEqual(plain(api.workspaceRegistryAdd(registry, 'D:relative')), plain(api.emptyWorkspaceRegistry()))
  registry = api.workspaceRegistryAdd(registry, ' D:\\work\\custom ')
  assert.deepEqual(plain(registry), { custom: ['D:\\work\\custom'], names: [], hidden: [], order: [], defaultCwd: '' })
  registry = api.workspaceRegistryAdd(registry, 'D:/work/custom/')
  assert.deepEqual(plain(registry.custom), ['D:\\work\\custom'])
  registry = api.workspaceRegistryRename(registry, 'D:\\work\\custom', '  自定义  ')
  assert.deepEqual(plain(registry.names), [{ id: 'D:/work/custom', name: '自定义' }])
  registry = api.workspaceRegistryRename(registry, 'D:/work/custom', '  ' + 'x'.repeat(100))
  assert.equal(registry.names.length, 1)
  assert.equal(registry.names[0].name.length, 80)
  registry = api.workspaceRegistryRemove(registry, 'D:\\work\\custom')
  assert.deepEqual(plain(registry), { custom: [], names: [], hidden: ['D:/work/custom'], order: [], defaultCwd: '' })
  assert.equal(api.workspaceRegistryHides(registry, 'D:\\work\\custom\\'), true)
  assert.equal(api.workspaceRegistryHides(registry, 'D:/work/other'), false)
  assert.equal(api.workspaceRegistryHides(registry, ''), false)
  assert.deepEqual(plain(api.workspaceRegistryRemove(registry, '')), plain(registry))
  registry = api.workspaceRegistryAdd(registry, 'D:/work/custom')
  assert.deepEqual(plain(registry), { custom: ['D:/work/custom'], names: [], hidden: [], order: [], defaultCwd: '' })
  assert.equal(api.workspaceRegistryHides(registry, 'D:/work/custom'), false)
  registry = api.workspaceRegistryRename(registry, 'D:/work/custom', '')
  assert.deepEqual(plain(registry.names), [])
  registry = api.workspaceRegistryRename(registry, 'D:/work/custom', 'Grace')
  registry = api.workspaceRegistryRename(registry, 'D:/work/custom', '   ')
  assert.deepEqual(plain(registry.names), [])
})

test('buildWorkspaceOptions: registry custom entries come first, names override labels, hidden removes derived and custom entries', () => {
  const options = plain(api.buildWorkspaceOptions({
    defaultCwd: 'D:/work/default',
    threads: [
      { cwd: 'D:/work/default' },
      { cwd: 'D:/work/t2' },
      { cwd: 'D:/work/hidden' },
      { cwd: 'D:/work/app' },
      { cwd: 'D:/work/extra' },
    ],
    extraCwds: ['D:/work/hidden', 'D:/work/extra'],
    registry: {
      version: 1,
      custom: ['D:\\work\\custom', 'D:\\work\\empty'],
      names: [
        { id: 'D:/work/t2', name: '重命名项目' },
        { id: 'D:/work/custom', name: '自定义' },
      ],
      hidden: ['D:/work/hidden'],
    },
  }))
  assert.deepEqual(options.map((option) => option.id), [
    'D:/work/custom',
    'D:/work/empty',
    'D:/work/default',
    'D:/work/t2',
    'D:/work/app',
    'D:/work/extra',
  ])
  assert.deepEqual(options.map((option) => option.text), ['自定义', 'empty', 'default', '重命名项目', 'app', 'extra'])
  assert.equal(options[0].cwd, 'D:\\work\\custom')
  assert.equal(options[0].customName, '自定义')
  assert.equal(options[0].autoLabel, 'custom')
  assert.equal(options[1].customName, '')
  assert.equal(options[1].autoLabel, 'empty')
  assert.equal(options[3].customName, '重命名项目')
  assert.equal(options[3].autoLabel, 't2')
  assert.equal(options.some((option) => option.id === 'D:/work/hidden'), false)
  const hiddenAll = plain(api.buildWorkspaceOptions({
    defaultCwd: 'D:/work/default',
    threads: [{ cwd: 'D:/work/default' }],
    extraCwds: ['D:/work/hidden'],
    registry: { custom: ['D:/work/default'], hidden: ['D:/work/default', 'D:/work/hidden'] },
  }))
  assert.deepEqual(hiddenAll, [])
})

test('workspace names: truncation is trimmed/idempotent, operations preserve other fields, duplicate display names still get suffixes', () => {
  const normalized = plain(api.normalizeWorkspaceRegistry({
    custom: [],
    names: [
      { id: '/p', name: 'a'.repeat(79) + ' b' },
      { id: '/q', name: '😀'.repeat(81) },
      { id: '/r', name: '   ' },
    ],
    hidden: ['/p', '/p'],
  }))
  assert.deepEqual(normalized.names, [
    { id: '/p', name: 'a'.repeat(79) },
    { id: '/q', name: '😀'.repeat(80) },
  ])
  assert.equal(Array.from(normalized.names[1].name).length, 80)
  assert.equal(normalized.hidden.length, 1)
  const values = new Map()
  const storage = { setItem(key, value) { values.set(key, value) } }
  api.saveWorkspaceRegistry(storage, normalized)
  const first = values.get(api.WORKSPACE_REGISTRY_STORAGE_KEY)
  const loaded = api.loadWorkspaceRegistry({ getItem: (key) => values.get(key) ?? null })
  api.saveWorkspaceRegistry(storage, loaded)
  assert.equal(values.get(api.WORKSPACE_REGISTRY_STORAGE_KEY), first)

  const withNameAndHidden = { custom: [], names: [{ id: '/p', name: 'P' }], hidden: ['/p'], order: ['/p', '/other'] }
  assert.deepEqual(plain(api.workspaceRegistryAdd(withNameAndHidden, '/p')), {
    custom: ['/p'],
    names: [{ id: '/p', name: 'P' }],
    hidden: [],
    order: ['/other'],
    defaultCwd: '',
  })
  assert.deepEqual(plain(api.workspaceRegistryRename({ custom: ['/a'], names: [], hidden: ['/b'], order: ['/b', '/c'] }, '/b', 'B')), {
    custom: ['/a'],
    names: [{ id: '/b', name: 'B' }],
    hidden: ['/b'],
    order: ['/b', '/c'],
    defaultCwd: '',
  })
  assert.deepEqual(plain(api.workspaceRegistryRename({ custom: ['/a'], names: [{ id: '/b', name: 'B' }], hidden: ['/b'] }, '/b', ' ')), {
    custom: ['/a'],
    names: [],
    hidden: ['/b'],
    order: [],
    defaultCwd: '',
  })

  const options = plain(api.buildWorkspaceOptions({
    threads: [{ cwd: 'D:/work/a/app' }, { cwd: 'D:/work/b/app' }],
    registry: {
      custom: [],
      names: [{ id: 'D:/work/a/app', name: '同名' }, { id: 'D:/work/b/app', name: '同名' }],
      hidden: [],
    },
  }))
  assert.deepEqual(options.map((option) => option.text), ['同名 (a/app)', '同名 (b/app)'])
  assert.deepEqual(options.map((option) => option.customName), ['同名', '同名'])
})

test('workspace reorder: normalizes/dedupes keys, keeps unseen old keys and applies persisted order in buildWorkspaceOptions', () => {
  assert.deepEqual(plain(api.emptyWorkspaceRegistry()), { custom: [], names: [], hidden: [], order: [], defaultCwd: '' })
  const base = {
    version: 1,
    custom: ['D:\\work\\custom'],
    names: [{ id: 'D:/work/custom', name: '自定义' }],
    hidden: ['D:/work/hidden'],
    order: ['D:/work/a', 'D:/work/b', 'D:/work/extra'],
  }
  const moved = plain(api.workspaceRegistryReorder(base, ['D:\\work\\extra', 'D:/work/a', 'D:/work/a', 'D:/work/hidden', '', 'relative', 42]))
  assert.deepEqual(moved.order, ['D:/work/extra', 'D:/work/a', 'D:/work/b'])
  assert.deepEqual(moved.custom, base.custom)
  assert.deepEqual(moved.names, base.names)
  assert.deepEqual(moved.hidden, base.hidden)
  const removed = plain(api.workspaceRegistryRemove(moved, 'D:/work/a'))
  assert.deepEqual(removed.order, ['D:/work/extra', 'D:/work/b'])
  assert.deepEqual(removed.hidden, ['D:/work/hidden', 'D:/work/a'])
  const added = plain(api.workspaceRegistryAdd(moved, 'D:/work/new'))
  assert.deepEqual(added.order, ['D:/work/extra', 'D:/work/a', 'D:/work/b'])
  assert.deepEqual(added.custom, ['D:\\work\\custom', 'D:/work/new'])
  assert.deepEqual(plain(api.workspaceRegistryReorder(moved, null)).order, ['D:/work/extra', 'D:/work/a', 'D:/work/b'])

  const options = plain(api.buildWorkspaceOptions({
    defaultCwd: 'D:/work/default',
    threads: [{ cwd: 'D:/work/t1' }, { cwd: 'D:/work/t2' }],
    extraCwds: ['D:/work/extra'],
    registry: {
      version: 1,
      custom: ['D:\\work\\custom', 'D:\\work\\empty'],
      names: [{ id: 'D:/work/custom', name: '自定义' }],
      hidden: ['D:/work/hidden'],
      order: ['D:/work/extra', 'D:/work/custom', 'D:/work/t2', 'D:/work/missing'],
    },
  }))
  assert.deepEqual(options.map((option) => option.id), [
    'D:/work/extra',
    'D:/work/custom',
    'D:/work/t2',
    'D:/work/empty',
    'D:/work/default',
    'D:/work/t1',
  ])
  assert.deepEqual(options.map((option) => option.text), ['extra', '自定义', 't2', 'empty', 'default', 't1'])
})

test('workspace default: normalizes hidden/invalid values, set/clear preserves fields, build marks default and keeps it as a candidate', () => {
  const source = {
    custom: ['D:\\work\\custom'],
    names: [{ id: 'D:/work/custom', name: '自定义' }],
    hidden: ['D:/work/hidden'],
    order: ['D:/work/custom'],
    defaultCwd: ' D:\\work\\custom\\ ',
  }
  assert.deepEqual(plain(api.normalizeWorkspaceRegistry(source)), {
    custom: ['D:\\work\\custom'],
    names: [{ id: 'D:/work/custom', name: '自定义' }],
    hidden: ['D:/work/hidden'],
    order: ['D:/work/custom'],
    defaultCwd: 'D:\\work\\custom\\',
  })
  assert.equal(plain(api.normalizeWorkspaceRegistry({ defaultCwd: 'D:/work/hidden', hidden: ['D:/work/hidden'] })).defaultCwd, '')
  for (const value of ['relative/path', 'D:relative', '', '   ', 42, null, undefined]) {
    assert.equal(plain(api.normalizeWorkspaceRegistry({ defaultCwd: value })).defaultCwd, '', String(value))
  }
  const base = {
    custom: ['/custom'],
    names: [{ id: '/custom', name: '自定义' }],
    hidden: ['/hidden'],
    order: ['/a', '/b'],
  }
  const set = plain(api.workspaceRegistrySetDefault(base, ' /a '))
  assert.deepEqual(set, {
    custom: ['/custom'],
    names: [{ id: '/custom', name: '自定义' }],
    hidden: ['/hidden'],
    order: ['/a', '/b'],
    defaultCwd: '/a',
  })
  assert.deepEqual(plain(api.workspaceRegistrySetDefault(set, '/hidden')), {
    custom: ['/custom'],
    names: [{ id: '/custom', name: '自定义' }],
    hidden: ['/hidden'],
    order: ['/a', '/b'],
    defaultCwd: '',
  })
  assert.equal(plain(api.workspaceRegistrySetDefault(set, 'relative')).defaultCwd, '')
  assert.equal(plain(api.workspaceRegistrySetDefault(set, '')).defaultCwd, '')
  assert.equal(plain(api.workspaceRegistryRename(set, '/a', 'A')).defaultCwd, '/a')
  assert.equal(plain(api.workspaceRegistryAdd(set, '/new')).defaultCwd, '/a')
  assert.equal(plain(api.workspaceRegistryReorder(set, ['/b', '/a'])).defaultCwd, '/a')
  assert.equal(plain(api.workspaceRegistryRemove(set, '/a')).defaultCwd, '')
  assert.equal(plain(api.workspaceRegistryRemove(set, '/b')).defaultCwd, '/a')
  assert.equal(api.workspaceDefaultNewCwd(set, 'D:/configured'), '/a')
  assert.equal(api.workspaceDefaultNewCwd({ ...set, defaultCwd: '' }, 'D:/configured'), 'D:/configured')
  assert.equal(api.workspaceDefaultNewCwd({ ...set, defaultCwd: '' }, null), '')
  assert.equal(api.workspaceDefaultNewCwd({ ...set, hidden: ['/a'] }, 'D:/configured'), 'D:/configured')

  const options = plain(api.buildWorkspaceOptions({
    defaultCwd: 'D:/work/default',
    threads: [{ cwd: 'D:/work/t1' }],
    registry: { custom: [], names: [], hidden: [], order: [], defaultCwd: 'D:\\work\\remembered' },
  }))
  assert.deepEqual(options.map((option) => option.id), ['D:/work/default', 'D:/work/t1', 'D:/work/remembered'])
  assert.deepEqual(options.map((option) => option.isDefault), [false, false, true])
  assert.deepEqual(plain(api.buildWorkspaceOptions({
    threads: [{ cwd: 'D:/work/t1' }],
    registry: { defaultCwd: 'D:\\work\\t1', hidden: ['D:/work/t1'] },
  })), [])
  const slashDefault = plain(api.buildWorkspaceOptions({
    defaultCwd: 'D:/work/default',
    registry: { defaultCwd: 'D:\\work\\default\\' },
  }))
  assert.equal(slashDefault.length, 1)
  assert.equal(slashDefault[0].isDefault, true)
})

test('workspace filter: matches name/path case-insensitively with slash normalization and AND terms, preserving order', () => {
  const options = [
    { id: 'D:/work/alpha', cwd: 'D:\\work\\alpha', text: '项目甲', description: 'D:\\work\\alpha' },
    { id: 'D:/work/app', cwd: 'D:/work/app', text: 'Shared Name', description: 'D:/work/app' },
    { id: 'D:/other/shared', cwd: 'D:/other/shared', text: '另一个', description: 'D:\\other\\shared' },
  ]
  assert.deepEqual(plain(api.filterWorkspaceOptions(options, '')), plain(options))
  assert.deepEqual(plain(api.filterWorkspaceOptions(options, '   ')), plain(options))
  assert.deepEqual(plain(api.filterWorkspaceOptions(options, null)), plain(options))
  assert.deepEqual(plain(api.filterWorkspaceOptions(options, 'shared')), [plain(options[1]), plain(options[2])])
  assert.deepEqual(plain(api.filterWorkspaceOptions(options, 'SHARED name')), [plain(options[1])])
  assert.deepEqual(plain(api.filterWorkspaceOptions(options, '项目甲')), [plain(options[0])])
  assert.deepEqual(plain(api.filterWorkspaceOptions(options, 'd:/work')), [plain(options[0]), plain(options[1])])
  assert.deepEqual(plain(api.filterWorkspaceOptions(options, 'd:/work/alpha/')), [plain(options[0])])
  assert.deepEqual(plain(api.filterWorkspaceOptions(options, 'D:\\work\\alpha\\')), [plain(options[0])])
  assert.deepEqual(plain(api.filterWorkspaceOptions(options, '项目甲 d:/work/alpha/')), [plain(options[0])])
  assert.deepEqual(plain(api.filterWorkspaceOptions(options, 'D:\\other\\')), [plain(options[2])])
  assert.deepEqual(plain(api.filterWorkspaceOptions(options, '项目 d:/work')), [plain(options[0])])
  assert.deepEqual(plain(api.filterWorkspaceOptions(options, '项目 shared')), [])
  assert.deepEqual(plain(api.filterWorkspaceOptions(options, '不存在')), [])
  for (const query of ['', '   ', null, undefined, 42]) {
    assert.equal(api.workspaceMatchesFilter(null, query), true, String(query))
    assert.equal(api.workspaceMatchesFilter(undefined, query), true, String(query))
  }
  for (const query of ['x', '项目']) {
    assert.equal(api.workspaceMatchesFilter(null, query), false, query)
    assert.equal(api.workspaceMatchesFilter({}, query), false, query)
  }
  assert.equal(api.workspaceMatchesFilter({ text: 42, description: null }, 'x'), false)
  assert.equal(api.workspaceMatchesFilter({ text: 'A\\B', description: '' }, 'a/b'), true)
  assert.equal(api.workspaceMatchesFilter({ text: 'A\\B', description: '' }, 'a/b/'), true)
  assert.equal(api.workspaceMatchesFilter({ text: 'root', description: 'D:\\' }, 'd:\\'), true)
  assert.equal(api.workspaceMatchesFilter({ text: 'X', description: '/' }, '/'), true)
  assert.equal(api.workspaceMatchesFilter({ text: 'plain', description: '' }, '/'), false)
  assert.deepEqual(plain(api.filterWorkspaceOptions(null, 'x')), [])
  assert.deepEqual(plain(api.filterWorkspaceOptions({}, 'x')), [])
})

test('workspace order reset: clears order only, preserves fields and returns buildWorkspaceOptions to default candidate order', () => {
  const base = {
    version: 1,
    custom: ['D:\\work\\custom'],
    names: [{ id: 'D:/work/custom', name: '自定义' }],
    hidden: ['D:/work/hidden'],
    order: ['D:/work/b', 'D:/work/a'],
    defaultCwd: 'D:\\work\\custom',
  }
  const baseSnapshot = plain(base)
  const reset = plain(api.workspaceRegistryResetOrder(base))
  assert.deepEqual(reset, {
    custom: ['D:\\work\\custom'],
    names: [{ id: 'D:/work/custom', name: '自定义' }],
    hidden: ['D:/work/hidden'],
    order: [],
    defaultCwd: 'D:\\work\\custom',
  })
  assert.deepEqual(plain(base), baseSnapshot)
  assert.deepEqual(plain(api.workspaceRegistryResetOrder({})), {
    custom: [],
    names: [],
    hidden: [],
    order: [],
    defaultCwd: '',
  })
  assert.deepEqual(plain(api.workspaceRegistryResetOrder(reset)), reset)

  const input = {
    defaultCwd: 'D:/work/default',
    threads: [{ cwd: 'D:/work/t1' }, { cwd: 'D:/work/t2' }],
    extraCwds: ['D:/work/extra'],
  }
  const orderedRegistry = {
    custom: ['D:\\work\\custom'],
    names: [],
    hidden: [],
    order: ['D:/work/t2', 'D:/work/t1'],
    defaultCwd: 'D:\\work\\remembered',
  }
  const ordered = plain(api.buildWorkspaceOptions({ ...input, registry: orderedRegistry }))
  assert.deepEqual(ordered.map((option) => option.id), [
    'D:/work/t2',
    'D:/work/t1',
    'D:/work/custom',
    'D:/work/default',
    'D:/work/extra',
    'D:/work/remembered',
  ])
  const resetOptions = plain(api.buildWorkspaceOptions({
    ...input,
    registry: api.workspaceRegistryResetOrder(orderedRegistry),
  }))
  assert.deepEqual(resetOptions.map((option) => option.id), [
    'D:/work/custom',
    'D:/work/default',
    'D:/work/t1',
    'D:/work/t2',
    'D:/work/extra',
    'D:/work/remembered',
  ])
})

test('workspace drag move: moves source before or after target, preserves other keys and input', () => {
  const ids = ['a', 'b', 'c', 'd']
  const snapshot = ids.slice()
  assert.deepEqual(plain(api.workspaceMoveKey(ids, 'a', 'c', 'before')), ['b', 'a', 'c', 'd'])
  assert.deepEqual(plain(api.workspaceMoveKey(ids, 'a', 'c', 'after')), ['b', 'c', 'a', 'd'])
  assert.deepEqual(plain(api.workspaceMoveKey(ids, 'd', 'a', 'before')), ['d', 'a', 'b', 'c'])
  assert.deepEqual(plain(api.workspaceMoveKey(ids, 'd', 'a', 'after')), ['a', 'd', 'b', 'c'])
  assert.deepEqual(plain(api.workspaceMoveKey(ids, 'b', 'c', 'after')), ['a', 'c', 'b', 'd'])
  assert.deepEqual(plain(api.workspaceMoveKey(ids, 'b', 'b', 'after')), ids)
  assert.deepEqual(plain(api.workspaceMoveKey(ids, 'x', 'a', 'before')), ids)
  assert.deepEqual(plain(api.workspaceMoveKey(ids, 'a', 'x', 'before')), ids)
  assert.deepEqual(plain(api.workspaceMoveKey(ids, 'a', 'c', 'other')), ['b', 'a', 'c', 'd'])
  assert.deepEqual(plain(api.workspaceMoveKey(null, 'a', 'b', 'before')), [])
  assert.deepEqual(plain(api.workspaceMoveKey([], 'a', 'b', 'before')), [])
  assert.deepEqual(plain(api.workspaceMoveKey(['a'], 'a', 'a', 'before')), ['a'])
  assert.deepEqual(ids, snapshot)

  const registry = {
    version: 1,
    custom: [],
    names: [],
    hidden: ['d:/work/hidden'],
    order: ['d:/work/a', 'd:/work/b', 'd:/work/c'],
    defaultCwd: '',
  }
  const moved = api.workspaceRegistryReorder(registry, api.workspaceMoveKey(registry.order, 'd:/work/a', 'd:/work/c', 'after'))
  assert.deepEqual(plain(moved.order), ['d:/work/b', 'd:/work/c', 'd:/work/a'])
  assert.deepEqual(registry.order, ['d:/work/a', 'd:/work/b', 'd:/work/c'])
})

test('workspace restore: removes hidden, optionally re-adds as custom, preserves other fields and does not mutate input', () => {
  const base = {
    custom: ['D:\\work\\other'],
    names: [{ id: 'D:/work/thread', name: '线程工作区' }],
    hidden: ['D:/work/thread', 'D:/work/custom', 'relative'],
    order: ['D:/work/other', 'D:/work/thread'],
    defaultCwd: 'D:\\work\\other',
  }
  const snapshot = plain(base)
  const restoredThread = plain(api.workspaceRegistryRestore(base, 'D:\\work\\thread', false))
  assert.deepEqual(restoredThread, {
    custom: ['D:\\work\\other'],
    names: [{ id: 'D:/work/thread', name: '线程工作区' }],
    hidden: ['D:/work/custom', 'relative'],
    order: ['D:/work/other', 'D:/work/thread'],
    defaultCwd: 'D:\\work\\other',
  })
  assert.deepEqual(plain(base), snapshot)
  const restoredCustom = plain(api.workspaceRegistryRestore(base, 'D:/work/custom'))
  assert.deepEqual(restoredCustom, {
    custom: ['D:\\work\\other', 'D:/work/custom'],
    names: [{ id: 'D:/work/thread', name: '线程工作区' }],
    hidden: ['D:/work/thread', 'relative'],
    order: ['D:/work/other', 'D:/work/thread'],
    defaultCwd: 'D:\\work\\other',
  })
  const restoredNoDuplicate = plain(api.workspaceRegistryRestore({ ...base, custom: ['D:\\work\\other', 'D:/work/custom'] }, 'D:/work/custom'))
  assert.deepEqual(restoredNoDuplicate.custom, ['D:\\work\\other', 'D:/work/custom'])
  const restoredInvalid = plain(api.workspaceRegistryRestore(base, 'relative'))
  assert.deepEqual(restoredInvalid, {
    custom: ['D:\\work\\other'],
    names: [{ id: 'D:/work/thread', name: '线程工作区' }],
    hidden: ['D:/work/thread', 'D:/work/custom'],
    order: ['D:/work/other', 'D:/work/thread'],
    defaultCwd: 'D:\\work\\other',
  })
  assert.deepEqual(plain(api.workspaceRegistryRestore(base, 'D:/work/not-hidden')), snapshot)
  assert.deepEqual(plain(api.workspaceRegistryRestore(base, '')), snapshot)
  assert.deepEqual(plain(api.workspaceRegistryRestore({}, 'D:/work/custom')), {
    custom: [],
    names: [],
    hidden: [],
    order: [],
    defaultCwd: '',
  })

  const input = {
    defaultCwd: 'D:/work/default',
    threads: [{ cwd: 'D:/work/thread' }],
    extraCwds: ['D:/work/extra'],
  }
  const restoreReg = { version: 1, custom: [], names: [], hidden: ['D:/work/custom', 'D:/work/thread'], order: [], defaultCwd: '' }
  const restoredCustomOnly = api.workspaceRegistryRestore(restoreReg, 'D:/work/custom', true)
  const options = plain(api.buildWorkspaceOptions({ ...input, registry: restoredCustomOnly }))
  assert.deepEqual(options.map((option) => option.id), ['D:/work/custom', 'D:/work/default', 'D:/work/extra'])
  const restoredBoth = api.workspaceRegistryRestore(restoredCustomOnly, 'D:/work/thread', false)
  const optionsBoth = plain(api.buildWorkspaceOptions({ ...input, registry: restoredBoth }))
  assert.deepEqual(optionsBoth.map((option) => option.id), ['D:/work/custom', 'D:/work/default', 'D:/work/thread', 'D:/work/extra'])
})

test('workspace restore all: unhides usable entries, adds only non-candidates as custom, preserves invalid hidden and fields', () => {
  const base = {
    custom: ['D:/work/other'],
    names: [{ id: 'D:/work/thread', name: '线程工作区' }],
    hidden: ['D:/work/thread', 'D:/work/custom', 'relative'],
    order: ['D:/work/other', 'D:/work/thread'],
    defaultCwd: 'D:\\work\\other',
  }
  const snapshot = plain(base)
  const restored = plain(api.workspaceRegistryRestoreAll(base, ['D:/work/thread', 'D:/work/other']))
  assert.deepEqual(restored, {
    custom: ['D:/work/other', 'D:/work/custom'],
    names: [{ id: 'D:/work/thread', name: '线程工作区' }],
    hidden: ['relative'],
    order: ['D:/work/other', 'D:/work/thread'],
    defaultCwd: 'D:\\work\\other',
  })
  assert.deepEqual(plain(base), snapshot)

  const allCustom = plain(api.workspaceRegistryRestoreAll({ hidden: ['D:/work/a', 'D:/work/b', 'relative'], custom: [], names: [], order: [], defaultCwd: '' }, []))
  assert.deepEqual(allCustom, {
    custom: ['D:/work/a', 'D:/work/b'],
    names: [],
    hidden: ['relative'],
    order: [],
    defaultCwd: '',
  })

  const noneCandidates = plain(api.workspaceRegistryRestoreAll({ ...base, custom: [] }, []))
  assert.deepEqual(noneCandidates.custom, ['D:/work/thread', 'D:/work/custom'])
  assert.deepEqual(noneCandidates.hidden, ['relative'])

  const alreadyCustom = plain(api.workspaceRegistryRestoreAll({ ...base, custom: ['D:/work/other', 'D:/work/custom'], hidden: ['D:/work/custom', 'relative'] }, ['D:/work/custom']))
  assert.deepEqual(alreadyCustom.custom, ['D:/work/other', 'D:/work/custom'])
  assert.deepEqual(alreadyCustom.hidden, ['relative'])

  const nonArrayCandidates = plain(api.workspaceRegistryRestoreAll(base, 'D:/work/thread'))
  assert.deepEqual(nonArrayCandidates.custom, ['D:/work/other', 'D:/work/thread', 'D:/work/custom'])

  assert.deepEqual(plain(api.workspaceRegistryRestoreAll({}, [])), { custom: [], names: [], hidden: [], order: [], defaultCwd: '' })
  assert.deepEqual(plain(api.workspaceRegistryRestoreAll({ custom: ['D:\\work\\x'], names: [], hidden: [], order: [], defaultCwd: '' })), {
    custom: ['D:\\work\\x'],
    names: [],
    hidden: [],
    order: [],
    defaultCwd: '',
  })

  const rawHidden = {
    custom: [],
    names: [],
    hidden: ['D:\\work\\one', 'D:/work/one/', 'D:/work/two/', 'D:\\work\\three\\', 'D:\\work\\four\\', 'D:\\work\\five\\'],
    order: [],
    defaultCwd: '',
  }
  const rawSnapshot = plain(rawHidden)
  const normalizedCandidates = plain(api.workspaceRegistryRestoreAll(rawHidden, [
    ' D:/work/one/ ',
    'D:\\work\\two',
    'D:/work/three/',
    'D:\\work\\four\\',
  ]))
  assert.deepEqual(normalizedCandidates, {
    custom: ['D:/work/five'],
    names: [],
    hidden: [],
    order: [],
    defaultCwd: '',
  })
  assert.deepEqual(plain(rawHidden), rawSnapshot)
})

test('directoryPickerErrorMessage: formats string and error messages with fallback', () => {
  assert.equal(api.directoryPickerErrorMessage('  目录不可读  '), '选择目录失败：目录不可读')
  assert.equal(api.directoryPickerErrorMessage(new Error(' 权限不足 ')), '选择目录失败：权限不足')
  assert.equal(api.directoryPickerErrorMessage({ message: ' 文件夹已存在 ' }), '选择目录失败：文件夹已存在')
  for (const value of ['', '   ', null, undefined, 42, {}, { message: 42 }]) {
    assert.equal(api.directoryPickerErrorMessage(value), '选择目录失败：未知错误')
  }
})

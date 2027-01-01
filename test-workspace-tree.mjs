// Client bundle forbids import/export, so test its top-level workspace tree helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const moveStart = source.indexOf('function workspaceMoveKey(')
const moveEnd = source.indexOf('function workspaceRegistryResetOrder(', moveStart)
const start = source.indexOf('function workspaceParentKey(')
const end = source.indexOf('function workspaceMenuOptionLabel(', start)
assert.ok(moveStart >= 0 && moveEnd > moveStart, 'workspace move helper block must exist in client source')
assert.ok(start >= 0 && end > start, 'workspace tree helper block must exist in client source')
const snippet = source.slice(moveStart, moveEnd) + '\n' + source.slice(start, end) + `
globalThis.__workspaceTreeApi = { workspaceMoveKey, workspaceParentKey, workspaceTreeItems, workspaceSiblingKeys, workspaceSearchOptions, workspaceAncestorIds, workspaceExpandForIds, workspaceCollapsibleIds }
`
const context = {}
vm.runInNewContext(snippet, context, { filename: 'client-workspace-tree-helpers.js' })
const api = context.__workspaceTreeApi
const plain = (value) => JSON.parse(JSON.stringify(value))

test('workspaceParentKey: handles drives, POSIX roots and UNC share roots without inventing parents', () => {
  assert.equal(api.workspaceParentKey(''), '')
  assert.equal(api.workspaceParentKey(null), '')
  assert.equal(api.workspaceParentKey(42), '')
  assert.equal(api.workspaceParentKey('project-a'), '')
  assert.equal(api.workspaceParentKey('/'), '')
  assert.equal(api.workspaceParentKey('C:/'), '')
  assert.equal(api.workspaceParentKey('C:/work'), 'C:/')
  assert.equal(api.workspaceParentKey('C:/work/app'), 'C:/work')
  assert.equal(api.workspaceParentKey('/home'), '/')
  assert.equal(api.workspaceParentKey('/home/me'), '/home')
  assert.equal(api.workspaceParentKey('//server/share'), '')
  assert.equal(api.workspaceParentKey('//server/share/dir'), '//server/share')
  assert.equal(api.workspaceParentKey('//server/share/dir/sub'), '//server/share/dir')
})

test('workspaceTreeItems: nests by ancestor options and returns parents before children without mutating input', () => {
  const options = [
    { id: 'D:/workspace/project-a/packages/app', cwd: 'D:/workspace/project-a/packages/app', label: 'app' },
    { id: 'D:/workspace', cwd: 'D:/workspace', label: 'workspace' },
    { id: 'D:/workspace/project-a', cwd: 'D:/workspace/project-a', label: 'project-a' },
    { id: 'D:/workspace/project-b', cwd: 'D:/workspace/project-b', label: 'project-b' },
    { id: 'D:/workspace/project-a/packages/app/sub', cwd: 'D:/workspace/project-a/packages/app/sub', label: 'sub' },
    { id: 'D:/workspace/project-ab', cwd: 'D:/workspace/project-ab', label: 'project-ab' },
    { id: 'D:/workspace/project-a/packages/app-alt', cwd: 'D:/workspace/project-a/packages/app-alt', label: 'app-alt' },
  ]
  const snapshot = JSON.stringify(options)
  const result = plain(api.workspaceTreeItems(options))
  assert.deepEqual(result.map((item) => item.id), [
    'D:/workspace',
    'D:/workspace/project-a',
    'D:/workspace/project-a/packages/app',
    'D:/workspace/project-a/packages/app/sub',
    'D:/workspace/project-a/packages/app-alt',
    'D:/workspace/project-b',
    'D:/workspace/project-ab',
  ])
  assert.deepEqual(result.map((item) => item.depth), [0, 1, 2, 3, 2, 1, 1])
  assert.deepEqual(result.map((item) => item.parentId), [
    '',
    'D:/workspace',
    'D:/workspace/project-a',
    'D:/workspace/project-a/packages/app',
    'D:/workspace/project-a',
    'D:/workspace',
    'D:/workspace',
  ])
  assert.deepEqual(result.map((item) => item.label), ['workspace', 'project-a', 'app', 'sub', 'app-alt', 'project-b', 'project-ab'])
  assert.equal(JSON.stringify(options), snapshot)
})

test('workspaceTreeItems: skips missing ancestors, stays case-sensitive and treats drive-relative keys as roots', () => {
  assert.deepEqual(plain(api.workspaceTreeItems([
    { id: 'D:/a/b/c', label: 'c' },
    { id: 'D:/a/b/c/d', label: 'd' },
    { id: 'D:/a', label: 'a' },
  ])).map((item) => [item.id, item.depth, item.parentId]), [
    ['D:/a', 0, ''],
    ['D:/a/b/c', 1, 'D:/a'],
    ['D:/a/b/c/d', 2, 'D:/a/b/c'],
  ])
  assert.deepEqual(plain(api.workspaceTreeItems([
    { id: 'D:/Work/app', label: 'app' },
    { id: 'D:/work/app', label: 'lowercase-app' },
    { id: 'D:/Work', label: 'Work' },
  ])).map((item) => [item.id, item.depth, item.parentId]), [
    ['D:/work/app', 0, ''],
    ['D:/Work', 0, ''],
    ['D:/Work/app', 1, 'D:/Work'],
  ])
  assert.equal(api.workspaceParentKey('C:work'), '')
  assert.equal(api.workspaceParentKey('C:work/app'), 'C:work')
})

test('workspaceTreeItems: collapses descendants and reports hasChildren/expanded flags', () => {
  const options = [
    { id: 'D:/root/a', label: 'a' },
    { id: 'D:/root/b', label: 'b' },
    { id: 'D:/root', label: 'root' },
    { id: 'D:/root/a/deep', label: 'deep' },
    { id: 'D:/other', label: 'other' },
  ]
  const all = plain(api.workspaceTreeItems(options, []))
  assert.deepEqual(all.map((item) => [item.id, item.depth, item.hasChildren, item.expanded]), [
    ['D:/root', 0, true, true],
    ['D:/root/a', 1, true, true],
    ['D:/root/a/deep', 2, false, true],
    ['D:/root/b', 1, false, true],
    ['D:/other', 0, false, true],
  ])
  assert.deepEqual(plain(api.workspaceTreeItems(options, ['D:/root'])).map((item) => [item.id, item.depth, item.hasChildren, item.expanded]), [
    ['D:/root', 0, true, false],
    ['D:/other', 0, false, true],
  ])
  assert.deepEqual(plain(api.workspaceTreeItems(options, ['D:/root/a'])).map((item) => [item.id, item.depth, item.hasChildren, item.expanded]), [
    ['D:/root', 0, true, true],
    ['D:/root/a', 1, true, false],
    ['D:/root/b', 1, false, true],
    ['D:/other', 0, false, true],
  ])
  const leafIgnored = plain(api.workspaceTreeItems(options, ['D:/root/a/deep', 'D:/root/b', '', null]))
  assert.deepEqual(leafIgnored.map((item) => item.id), [
    'D:/root', 'D:/root/a', 'D:/root/a/deep', 'D:/root/b', 'D:/other',
  ])
  assert.deepEqual(leafIgnored.map((item) => [item.id, item.expanded]), [
    ['D:/root', true],
    ['D:/root/a', true],
    ['D:/root/a/deep', true],
    ['D:/root/b', true],
    ['D:/other', true],
  ])
  assert.deepEqual(plain(api.workspaceTreeItems(options, null)).map((item) => item.id), [
    'D:/root', 'D:/root/a', 'D:/root/a/deep', 'D:/root/b', 'D:/other',
  ])
  assert.deepEqual(plain(api.workspaceTreeItems(options, ['D:/root', 'D:/root/a'])).map((item) => [item.id, item.depth, item.expanded]), [
    ['D:/root', 0, false],
    ['D:/other', 0, true],
  ])
  assert.deepEqual(plain(api.workspaceTreeItems(options, ['D:/root/a'])).map((item) => item.id), [
    'D:/root', 'D:/root/a', 'D:/root/b', 'D:/other',
  ])
})

test('workspaceTreeItems: keeps unrelated prefixes flat, supports roots and ignores invalid or duplicate entries', () => {
  const flat = [
    { id: 'D:/workspace/app', label: 'app' },
    { id: 'D:/workspace/app-old', label: 'app-old' },
    { id: 'D:/elsewhere', label: 'elsewhere' },
  ]
  assert.deepEqual(plain(api.workspaceTreeItems(flat)).map((item) => [item.id, item.depth, item.parentId]), [
    ['D:/workspace/app', 0, ''],
    ['D:/workspace/app-old', 0, ''],
    ['D:/elsewhere', 0, ''],
  ])
  const rooted = [
    { id: '/home/me', label: 'me' },
    { id: '/', label: 'root' },
    { id: '/home', label: 'home' },
    { id: 'C:/work', label: 'work' },
    { id: 'C:/', label: 'drive' },
    { id: '//server/share/dir', label: 'dir' },
    { id: '//server/share', label: 'share' },
  ]
  assert.deepEqual(plain(api.workspaceTreeItems(rooted)).map((item) => [item.id, item.depth, item.parentId]), [
    ['/', 0, ''],
    ['/home', 1, '/'],
    ['/home/me', 2, '/home'],
    ['C:/', 0, ''],
    ['C:/work', 1, 'C:/'],
    ['//server/share', 0, ''],
    ['//server/share/dir', 1, '//server/share'],
  ])
  assert.deepEqual(plain(api.workspaceTreeItems([
    null,
    { id: '', label: 'empty' },
    { id: 'C:/work', label: 'first' },
    { id: 'C:/work', label: 'duplicate' },
    { id: 42, label: 'number' },
  ])), [{ id: 'C:/work', label: 'first', depth: 0, parentId: '', hasChildren: false, expanded: true }])
  assert.deepEqual(plain(api.workspaceTreeItems(null)), [])
  assert.deepEqual(plain(api.workspaceTreeItems(undefined)), [])
})

test('workspaceSiblingKeys: returns visible same-parent siblings in tree order only', () => {
  const options = [
    { id: 'D:/work/a', label: 'a' },
    { id: 'D:/work/a/deep', label: 'deep' },
    { id: 'D:/work/b', label: 'b' },
    { id: 'D:/work/a/other', label: 'other' },
    { id: 'D:/work', label: 'work' },
  ]
  const tree = api.workspaceTreeItems(options)
  assert.deepEqual(plain(api.workspaceSiblingKeys(tree, 'D:/work/a')), ['D:/work/a', 'D:/work/b'])
  assert.deepEqual(plain(api.workspaceSiblingKeys(tree, 'D:/work/a/deep')), ['D:/work/a/deep', 'D:/work/a/other'])
  assert.deepEqual(plain(api.workspaceSiblingKeys(tree, 'D:/work')), ['D:/work'])
  assert.deepEqual(plain(api.workspaceSiblingKeys(tree, 'D:/work/missing')), [])
  assert.deepEqual(plain(api.workspaceSiblingKeys(null, 'D:/work/a')), [])
  const collapsed = api.workspaceTreeItems(options, ['D:/work'])
  assert.deepEqual(plain(api.workspaceSiblingKeys(collapsed, 'D:/work')), ['D:/work'])
  assert.deepEqual(plain(api.workspaceSiblingKeys(collapsed, 'D:/work/a')), [])
})

test('workspaceExpandForIds: removes target ids and existing ancestors from collapsed ids without mutating input', () => {
  const options = [
    { id: 'D:/root/a', label: 'a' },
    { id: 'D:/root/a/deep', label: 'deep' },
    { id: 'D:/root/b', label: 'b' },
    { id: 'D:/root', label: 'root' },
    { id: 'D:/root/b/x', label: 'x' },
    { id: 'D:/root/hidden-parent/child', label: 'child' },
  ]
  const collapsed = ['D:/root', 'D:/root/a', 'D:/root/b', 'D:/other', '']
  assert.deepEqual(plain(api.workspaceExpandForIds(collapsed, options, 'D:/root/a/deep')), ['D:/root/b', 'D:/other'])
  assert.deepEqual(plain(api.workspaceExpandForIds(collapsed, options, 'D:/root/a/hidden')), ['D:/root/b', 'D:/other'])
  assert.deepEqual(plain(api.workspaceExpandForIds(['D:/root', 'D:/root/a', 'D:/root/a/hidden', 'D:/root/b'], options, 'D:/root/a/hidden')), ['D:/root/b'])
  assert.deepEqual(plain(api.workspaceExpandForIds(['D:/root', 'D:/root/a', 'D:/root/b'], options, 'D:/root/missing/deep/deeper')), ['D:/root/a', 'D:/root/b'])
  assert.deepEqual(plain(api.workspaceExpandForIds(['D:/root', 'D:/root/a', 'D:/root/hidden-parent', 'D:/root/b'], options, 'D:/root/hidden-parent')), ['D:/root/a', 'D:/root/b'])
  assert.deepEqual(plain(api.workspaceExpandForIds(['D:/root', 'D:/root/a', 'D:/root/b'], options, 'D:/root/a')), ['D:/root/b'])
  assert.deepEqual(plain(api.workspaceExpandForIds(['D:/root', 'D:/root/a', 'D:/root/b'], options, ['D:/root/a/deep', 'D:/root/b/x'])), [])
  assert.deepEqual(plain(api.workspaceExpandForIds(['D:/root', 'D:/root/a'], options, [null, '', 'D:/missing'])), ['D:/root', 'D:/root/a'])
  assert.deepEqual(plain(api.workspaceExpandForIds(null, options, 'D:/root/a')), [])
  assert.deepEqual(collapsed, ['D:/root', 'D:/root/a', 'D:/root/b', 'D:/other', ''])
})

test('workspaceCollapsibleIds: lists visible parent ids in tree order and ignores leaves, duplicates and invalid entries', () => {
  const options = [
    { id: 'D:/work/a/deep/leaf', text: 'leaf' },
    { id: 'D:/work/b', text: 'b' },
    { id: 'D:/work/a', text: 'a' },
    { id: 'D:/work', text: 'work' },
    { id: 'D:/work/a/deep', text: 'deep' },
    { id: 'D:/work/a', text: 'duplicate a' },
    { id: '', text: 'empty' },
    null,
  ]
  const before = plain(options)
  assert.deepEqual(plain(api.workspaceCollapsibleIds(options)), ['D:/work', 'D:/work/a', 'D:/work/a/deep'])
  assert.deepEqual(plain(api.workspaceCollapsibleIds([])), [])
  assert.deepEqual(plain(api.workspaceCollapsibleIds(null)), [])
  assert.deepEqual(plain(api.workspaceCollapsibleIds([{ id: 'D:/root', text: 'root' }])), [])
  assert.deepEqual(plain(api.workspaceCollapsibleIds([{ id: 'D:/root', text: 'root' }, { id: 'D:/root/child', text: 'child' }])), ['D:/root'])
  assert.deepEqual(plain(options), before)
})

test('workspaceMoveKey + workspaceTreeItems: reorders only the target sibling group and keeps other groups intact', () => {
  const options = [
    { id: 'D:/root/p1', label: 'p1' },
    { id: 'D:/root/p1/c1', label: 'c1' },
    { id: 'D:/root/p1/c2', label: 'c2' },
    { id: 'D:/root/p2', label: 'p2' },
    { id: 'D:/root/p2/d1', label: 'd1' },
    { id: 'D:/root/p2/d2', label: 'd2' },
    { id: 'D:/root', label: 'root' },
  ]
  const ids = options.map((option) => option.id)
  const byId = new Map(options.map((option) => [option.id, option]))
  const treeIds = (orderedIds) => plain(api.workspaceTreeItems(orderedIds.map((id) => byId.get(id)))).map((item) => item.id)
  assert.deepEqual(treeIds(ids), [
    'D:/root', 'D:/root/p1', 'D:/root/p1/c1', 'D:/root/p1/c2', 'D:/root/p2', 'D:/root/p2/d1', 'D:/root/p2/d2',
  ])
  assert.deepEqual(treeIds(api.workspaceMoveKey(ids, 'D:/root/p1/c2', 'D:/root/p1/c1', 'before')), [
    'D:/root', 'D:/root/p1', 'D:/root/p1/c2', 'D:/root/p1/c1', 'D:/root/p2', 'D:/root/p2/d1', 'D:/root/p2/d2',
  ])
  assert.deepEqual(treeIds(api.workspaceMoveKey(ids, 'D:/root/p2', 'D:/root/p1', 'before')), [
    'D:/root', 'D:/root/p2', 'D:/root/p2/d1', 'D:/root/p2/d2', 'D:/root/p1', 'D:/root/p1/c1', 'D:/root/p1/c2',
  ])
})

test('workspaceSearchOptions: matches name and normalized path case-insensitively as flat rows, keeps tree order and ignores invalid entries', () => {
  const options = [
    null,
    { id: '', text: 'empty', description: 'D:/work/empty' },
    { id: 'D:/work/a/deep', text: 'deep', description: 'D:/work/a/deep' },
    { id: 'D:/work/b', text: 'bee', description: 'D:/work/b' },
    { id: 'D:/work', text: 'work', description: 'D:/work' },
    { id: 'D:/work/a', text: 'app', description: 'D:/work/a' },
    { id: 'D:/work/a', text: 'duplicate', description: 'D:/work/duplicate' },
  ]
  const before = plain(options)
  assert.deepEqual(plain(api.workspaceSearchOptions(options, 'DEEP')).map((item) => [item.id, item.text, item.depth, item.hasChildren, item.expanded, item.parentId]), [
    ['D:/work/a/deep', 'deep', 0, false, true, ''],
  ])
  assert.deepEqual(plain(api.workspaceSearchOptions(options, 'WORK A')).map((item) => item.id), [
    'D:/work/a', 'D:/work/a/deep',
  ])
  assert.deepEqual(plain(api.workspaceSearchOptions(options, 'WORK\\B')).map((item) => item.id), ['D:/work/b'])
  assert.deepEqual(plain(api.workspaceSearchOptions(options, 'bee D:/WORK')).map((item) => item.id), ['D:/work/b'])
  assert.deepEqual(plain(api.workspaceSearchOptions(options, 'missing')).map((item) => item.id), [])
  for (const query of ['', '   ', null, undefined, 42]) {
    assert.deepEqual(plain(api.workspaceSearchOptions(options, query)).map((item) => [item.id, item.text, item.depth, item.parentId]), [
      ['D:/work', 'work', 0, ''],
      ['D:/work/b', 'bee', 0, ''],
      ['D:/work/a', 'app', 0, ''],
      ['D:/work/a/deep', 'deep', 0, ''],
    ])
  }
  assert.deepEqual(plain(options), before)
  assert.deepEqual(plain(api.workspaceSearchOptions(null, 'x')), [])
})

test('workspaceAncestorIds: returns ancestors nearest parent first and ignores unknown or invalid ids', () => {
  const options = [
    { id: 'D:/work/a/deep', text: 'deep' },
    { id: 'D:/work/b', text: 'bee' },
    { id: 'D:/work', text: 'work' },
    { id: 'D:/work/a', text: 'app' },
    { id: 'D:/other/x', text: 'x' },
  ]
  assert.deepEqual(plain(api.workspaceAncestorIds(options, 'D:/work/a/deep')), ['D:/work/a', 'D:/work'])
  assert.deepEqual(plain(api.workspaceAncestorIds(options, 'D:/work/a')), ['D:/work'])
  assert.deepEqual(plain(api.workspaceAncestorIds(options, 'D:/work')), [])
  assert.deepEqual(plain(api.workspaceAncestorIds(options, 'D:/other/x')), [])
  assert.deepEqual(plain(api.workspaceAncestorIds(options, 'D:/missing')), [])
  assert.deepEqual(plain(api.workspaceAncestorIds(options, '')), [])
  assert.deepEqual(plain(api.workspaceAncestorIds(options, null)), [])
  assert.deepEqual(plain(api.workspaceAncestorIds(options, 42)), [])
  assert.deepEqual(plain(api.workspaceAncestorIds(null, 'D:/work/a')), [])
})

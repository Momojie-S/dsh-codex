// Client bundle forbids import/export, so test its prompt-history helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('function joinTextParts(')
const end = source.indexOf('function finalAgentMessageOfTurn(', start)
assert.ok(start >= 0 && end > start, 'prompt-history helper block must exist in client source')
const snippet = source.slice(start, end) + `
globalThis.__promptHistoryApi = {
  joinTextParts, promptTextOfItem, addPromptHistoryItem, promptHistoryEntryFromThread, promptHistoryStep,
}
`
const context = {
  asRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null
  },
}
vm.runInNewContext(snippet, context, { filename: 'client-prompt-history-helpers.js' })
const api = context.__promptHistoryApi
const plain = (value) => JSON.parse(JSON.stringify(value))

test('promptHistoryEntryFromThread: collects only non-empty user messages in order and indexes by id', () => {
  const entry = api.promptHistoryEntryFromThread({
    turns: [
      {
        items: [
          { id: 'u1', type: 'userMessage', content: [{ type: 'text', text: ' 第一条提示 ' }] },
          { id: 'a1', type: 'agentMessage', text: '回复', content: [{ type: 'text', text: '回复' }] },
          { id: 'u2', type: 'userMessage', content: '第二条提示\n第二行' },
          { id: 'u3', type: 'userMessage', content: [{ type: 'text', text: '   ' }] },
          { type: 'userMessage', content: [{ type: 'text', text: '无 id 提示' }] },
          { id: 'u1', type: 'userMessage', content: [{ type: 'text', text: '第一条提示（更新）' }] },
        ],
      },
      {
        items: [
          { id: 'u4', type: 'userMessage', content: [{ type: 'text', text: ' 第三条提示 ' }, { type: 'image', url: 'x' }] },
        ],
      },
    ],
  })
  assert.deepEqual(Array.from(entry.prompts), ['第一条提示（更新）', '第二条提示\n第二行', '无 id 提示', '第三条提示'])
  assert.equal(entry.indexes.get('u1'), 0)
  assert.equal(entry.indexes.get('u2'), 1)
  assert.equal(entry.indexes.has('a1'), false)
  assert.equal(entry.indexes.has('u3'), false)
  assert.equal(entry.indexes.get('u4'), 3)
  assert.equal(entry.indexes.size, 3)
  const empty = api.promptHistoryEntryFromThread(null)
  assert.deepEqual(Array.from(empty.prompts), [])
  assert.equal(empty.indexes.size, 0)
})

test('addPromptHistoryItem: updates matching ids in place, ignores empty or non-user items, keeps id-less entries', () => {
  const entry = { prompts: ['旧提示'], indexes: new Map([['item-1', 0]]) }
  assert.equal(api.addPromptHistoryItem(entry, { id: 'item-1', type: 'userMessage', content: [{ type: 'text', text: ' 新提示 ' }] }), true)
  assert.deepEqual(Array.from(entry.prompts), ['新提示'])
  assert.equal(entry.indexes.get('item-1'), 0)
  assert.equal(api.addPromptHistoryItem(entry, { id: 'agent-1', type: 'agentMessage', text: '回复' }), false)
  assert.equal(api.addPromptHistoryItem(entry, { id: 'item-2', type: 'userMessage', content: [{ type: 'text', text: '   ' }] }), false)
  assert.equal(api.addPromptHistoryItem(entry, { id: 'item-2', type: 'userMessage', content: '第二条' }), true)
  assert.equal(api.addPromptHistoryItem(entry, { type: 'userMessage', content: '无 id 一' }), true)
  assert.equal(api.addPromptHistoryItem(entry, { type: 'userMessage', content: '无 id 二' }), true)
  assert.deepEqual(Array.from(entry.prompts), ['新提示', '第二条', '无 id 一', '无 id 二'])
  assert.equal(entry.indexes.get('item-2'), 1)
  assert.equal(entry.indexes.size, 2)
  assert.equal(api.promptTextOfItem({ type: 'userMessage', content: [{ type: 'text', text: ' a' }, { type: 'text', text: 'b ' }] }), 'a\nb')
})

test('promptHistoryStep: recalls newest to oldest, stops at oldest, moves down and restores the draft', () => {
  const entry = { prompts: ['第一条提示', '第二条提示'] }
  const initialNav = { index: null, draft: '' }
  const untouched = api.promptHistoryStep(entry, initialNav, 'ArrowUp', { caretOnFirstLine: false, value: '未完成草稿' })
  assert.equal(untouched.handled, false)
  assert.deepEqual(plain(untouched.nav), initialNav)

  const newest = api.promptHistoryStep(entry, initialNav, 'ArrowUp', { caretOnFirstLine: true, value: '未完成草稿' })
  assert.equal(newest.handled, true)
  assert.equal(newest.value, '第二条提示')
  assert.deepEqual(plain(newest.nav), { index: 1, draft: '未完成草稿' })

  const older = api.promptHistoryStep(entry, newest.nav, 'ArrowUp', { caretOnFirstLine: false, value: '忽略' })
  assert.equal(older.handled, true)
  assert.equal(older.value, '第一条提示')
  assert.deepEqual(plain(older.nav), { index: 0, draft: '未完成草稿' })

  const oldest = api.promptHistoryStep(entry, older.nav, 'ArrowUp', { value: '忽略' })
  assert.equal(oldest.handled, true)
  assert.equal(oldest.value, '第一条提示')
  assert.deepEqual(plain(oldest.nav), { index: 0, draft: '未完成草稿' })

  const newer = api.promptHistoryStep(entry, oldest.nav, 'ArrowDown', {})
  assert.equal(newer.handled, true)
  assert.equal(newer.value, '第二条提示')
  assert.deepEqual(plain(newer.nav), { index: 1, draft: '未完成草稿' })

  const restored = api.promptHistoryStep(entry, newer.nav, 'ArrowDown', {})
  assert.equal(restored.handled, true)
  assert.equal(restored.value, '未完成草稿')
  assert.deepEqual(plain(restored.nav), { index: null, draft: '' })

  const outside = api.promptHistoryStep(entry, { index: null, draft: '' }, 'ArrowDown', {})
  assert.equal(outside.handled, false)
  assert.deepEqual(plain(outside.nav), { index: null, draft: '' })
})

test('promptHistoryStep: empty history and non-arrow keys stay untouched; single prompt recalls and restores', () => {
  const emptyEntry = { prompts: [] }
  const emptyNav = { index: 0, draft: '草稿' }
  const emptyResult = api.promptHistoryStep(emptyEntry, emptyNav, 'ArrowUp', { caretOnFirstLine: true, value: '草稿' })
  assert.equal(emptyResult.handled, false)
  assert.deepEqual(plain(emptyResult.nav), { index: null, draft: '' })

  const entry = { prompts: ['唯一提示'] }
  const nav = { index: null, draft: '' }
  const otherKey = api.promptHistoryStep(entry, nav, 'Enter', { caretOnFirstLine: true, value: 'x' })
  assert.equal(otherKey.handled, false)
  assert.deepEqual(plain(otherKey.nav), nav)
  const first = api.promptHistoryStep(entry, nav, 'ArrowUp', { caretOnFirstLine: true, value: '草稿' })
  assert.equal(first.handled, true)
  assert.equal(first.value, '唯一提示')
  assert.deepEqual(plain(first.nav), { index: 0, draft: '草稿' })
  const again = api.promptHistoryStep(entry, first.nav, 'ArrowUp', {})
  assert.equal(again.value, '唯一提示')
  assert.deepEqual(plain(again.nav), { index: 0, draft: '草稿' })
  const back = api.promptHistoryStep(entry, again.nav, 'ArrowDown', {})
  assert.equal(back.handled, true)
  assert.equal(back.value, '草稿')
  assert.deepEqual(plain(back.nav), { index: null, draft: '' })
})

test('promptTextOfItem: ignores the synthetic image-only prompt when localImage is present', () => {
  assert.equal(api.promptTextOfItem({
    type: 'userMessage',
    content: [{ type: 'text', text: '请查看所附图片。' }, { type: 'localImage', path: '/tmp/a.png' }],
  }), '')
  assert.equal(api.promptTextOfItem({
    type: 'userMessage',
    content: [{ type: 'text', text: '  看看这张图  ' }, { type: 'localImage', path: '/tmp/a.png' }],
  }), '看看这张图')
  assert.equal(api.promptTextOfItem({
    type: 'userMessage',
    content: [{ type: 'text', text: '请查看所附图片。' }],
  }), '请查看所附图片。')
  assert.equal(api.promptTextOfItem({
    type: 'userMessage',
    content: [{ type: 'localImage', path: '/tmp/a.png' }],
  }), '')
})

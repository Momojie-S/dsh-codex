// Client bundle forbids import/export, so test its top-level message-search helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('function normalizeSearchSnippet(')
const end = source.indexOf('function isToolActivityItem(', start)
assert.ok(start >= 0 && end > start, 'message-search helper block must exist in client source')
const snippet = source.slice(start, end) + `
globalThis.__searchApi = {
  normalizeSearchSnippet,
  splitSearchSnippet,
  SEARCH_SORT_CHOICES,
  validSearchSort,
  searchSortOptions,
  searchSortLabel,
  compareSearchThreads,
  validSearchDate,
  searchDateBoundary,
  threadMatchesSearchDates,
  searchDateRangeInvalid,
  findSearchMessageKey,
  searchResultMatches,
}
`
const plain = (value) => JSON.parse(JSON.stringify(value))

function loadApi() {
  const context = {}
  vm.runInNewContext(snippet, context, { filename: 'client-message-search-helpers.js' })
  return context.__searchApi
}

const api = loadApi()

test('normalizeSearchSnippet: collapses whitespace and rejects non-string values', () => {
  assert.equal(api.normalizeSearchSnippet('  first line\n\tsecond   line  '), 'first line second line')
  assert.equal(api.normalizeSearchSnippet('  '), '')
  assert.equal(api.normalizeSearchSnippet(''), '')
  for (const value of [null, undefined, 42, true, {}, ['snippet']]) {
    assert.equal(api.normalizeSearchSnippet(value), '')
  }
})

test('splitSearchSnippet: highlights literal case-insensitive matches, preserves source casing and caps at 50 marks', () => {
  assert.deepEqual(plain(api.splitSearchSnippet('', 'alpha')), [])
  assert.deepEqual(plain(api.splitSearchSnippet('   ', 'alpha')), [])
  assert.deepEqual(plain(api.splitSearchSnippet('Alpha', '   ')), [{ text: 'Alpha', match: false }])
  assert.deepEqual(plain(api.splitSearchSnippet('Alpha', null)), [{ text: 'Alpha', match: false }])
  assert.deepEqual(plain(api.splitSearchSnippet('  Alpha\nand   alpha plus ALPHA ', 'alpha')), [
    { text: 'Alpha', match: true },
    { text: ' and ', match: false },
    { text: 'alpha', match: true },
    { text: ' plus ', match: false },
    { text: 'ALPHA', match: true },
  ])
  assert.deepEqual(plain(api.splitSearchSnippet('报价 (USD) [x] 12.5+', '(USD)')), [
    { text: '报价 ', match: false },
    { text: '(USD)', match: true },
    { text: ' [x] 12.5+', match: false },
  ])
  const capped = plain(api.splitSearchSnippet('a'.repeat(60), 'a'))
  assert.equal(capped.filter((part) => part.match).length, 50)
  assert.deepEqual(capped.at(-1), { text: 'a'.repeat(10), match: false })
})

test('search sort helpers: stable choices, newest fallback and ascending/descending updatedAt comparison', () => {
  const options = plain(api.searchSortOptions())
  assert.deepEqual(options.map((option) => option.id), ['newest', 'oldest'])
  assert.deepEqual(options.map((option) => option.text), ['最新在前', '最早在前'])
  assert.deepEqual(options.map((option) => option.label), ['最新在前', '最早在前'])
  assert.deepEqual(options.map((option) => option.description), ['按更新时间从新到旧排列。', '按更新时间从旧到新排列。'])
  assert.notEqual(api.searchSortOptions(), api.searchSortOptions())
  assert.equal(api.validSearchSort('oldest'), 'oldest')
  for (const value of ['newest', '', ' oldest ', 'OLDEST', null, undefined, 1]) {
    assert.equal(api.validSearchSort(value), 'newest')
  }
  assert.equal(api.searchSortLabel('oldest'), '最早在前')
  assert.equal(api.searchSortLabel('newest'), '最新在前')
  assert.equal(api.searchSortLabel('unknown'), '最新在前')
  const rows = [{ id: 'a', updatedAt: 100 }, { id: 'b', updatedAt: 300 }, { id: 'c', updatedAt: 100 }, { id: 'd' }]
  assert.deepEqual(plain([...rows].sort((a, b) => api.compareSearchThreads(a, b, 'newest')).map((row) => row.id)), ['b', 'a', 'c', 'd'])
  assert.deepEqual(plain([...rows].sort((a, b) => api.compareSearchThreads(a, b, 'oldest')).map((row) => row.id)), ['d', 'a', 'c', 'b'])
  assert.deepEqual(plain(rows.map((row) => row.id)), ['a', 'b', 'c', 'd'])
})

test('search date helpers: strict local YYYY-MM-DD validation and inclusive local-day filtering', () => {
  assert.equal(api.validSearchDate('2027-01-10'), '2027-01-10')
  assert.equal(api.validSearchDate(' 2027-01-10 '), '2027-01-10')
  for (const value of [null, undefined, 42, '', '2027-1-1', '2027-13-01', '2027-02-30', '2027-00-10', '2027-01-00', '0000-01-01', '2027-01-10T00:00:00']) {
    assert.equal(api.validSearchDate(value), '')
  }
  const start = api.searchDateBoundary('2027-01-10', false)
  const end = api.searchDateBoundary('2027-01-10', true)
  assert.equal(start, new Date(2027, 0, 10, 0, 0, 0, 0).getTime())
  assert.equal(end, new Date(2027, 0, 10, 23, 59, 59, 999).getTime())
  assert.equal(api.searchDateBoundary('', false), null)
  assert.equal(api.searchDateBoundary('2027-02-30', true), null)
  const jan10Noon = { updatedAt: Math.floor(new Date(2027, 0, 10, 12, 0, 0).getTime() / 1000) }
  const jan9Last = { updatedAt: Math.floor(new Date(2027, 0, 9, 23, 59, 59).getTime() / 1000) }
  const jan11First = { updatedAt: Math.floor(new Date(2027, 0, 11, 0, 0, 0).getTime() / 1000) }
  assert.equal(api.threadMatchesSearchDates(jan10Noon, '', ''), true)
  assert.equal(api.threadMatchesSearchDates(jan10Noon, 'invalid', ''), true)
  assert.equal(api.threadMatchesSearchDates(jan10Noon, '2027-01-10', ''), true)
  assert.equal(api.threadMatchesSearchDates(jan10Noon, '', '2027-01-10'), true)
  assert.equal(api.threadMatchesSearchDates(jan10Noon, '2027-01-10', '2027-01-10'), true)
  assert.equal(api.threadMatchesSearchDates(jan9Last, '2027-01-10', ''), false)
  assert.equal(api.threadMatchesSearchDates(jan11First, '', '2027-01-10'), false)
  assert.equal(api.threadMatchesSearchDates(jan10Noon, '2027-01-11', '2027-01-12'), false)
  assert.equal(api.threadMatchesSearchDates(jan10Noon, '2027-01-11', '2027-01-09'), false)
  assert.equal(api.threadMatchesSearchDates({}, '2027-01-10', ''), false)
  assert.equal(api.threadMatchesSearchDates({}, '', ''), true)
  for (const bad of [null, { updatedAt: null }, { updatedAt: '' }, { updatedAt: '  ' }, { updatedAt: 'not-a-number' }, { updatedAt: NaN }, { updatedAt: Infinity }, { updatedAt: false }]) {
    assert.equal(api.threadMatchesSearchDates(bad, '2027-01-10', ''), false)
    assert.equal(api.threadMatchesSearchDates(bad, '', ''), true)
  }
  assert.equal(api.threadMatchesSearchDates({ updatedAt: String(jan10Noon.updatedAt) }, '2027-01-10', '2027-01-10'), true)
})

test('search date range validation: only two valid dates in reverse order are invalid', () => {
  assert.equal(api.searchDateRangeInvalid('2027-01-10', '2027-01-11'), false)
  assert.equal(api.searchDateRangeInvalid('2027-01-10', '2027-01-10'), false)
  assert.equal(api.searchDateRangeInvalid('2027-01-11', '2027-01-10'), true)
  assert.equal(api.searchDateRangeInvalid(' 2027-01-11 ', '2027-01-10'), true)
  assert.equal(api.searchDateRangeInvalid('2027-02-01', '2027-01-31'), true)
  assert.equal(api.searchDateRangeInvalid('2028-01-01', '2027-12-31'), true)
  assert.equal(api.searchDateRangeInvalid('', '2027-01-10'), false)
  assert.equal(api.searchDateRangeInvalid('2027-01-11', ''), false)
  assert.equal(api.searchDateRangeInvalid('2027-02-30', '2027-01-10'), false)
  assert.equal(api.searchDateRangeInvalid('2027-01-11', 'invalid'), false)
  assert.equal(api.searchDateRangeInvalid(null, undefined), false)
  assert.equal(api.searchDateRangeInvalid(42, '2027-01-10'), false)
})

test('findSearchMessageKey: finds the first loaded user/assistant message containing a trimmed case-insensitive query', () => {
  const thread = {
    turns: [
      {
        id: 't1',
        items: [
          { id: 'reason1', type: 'reasoning', text: 'needle in reasoning' },
          { id: 'user1', type: 'userMessage', content: [{ type: 'text', text: '第一段' }, { type: 'image', url: 'https://example.test/a.png' }, { type: 'text', text: 'NEEDLE 在这里' }] },
          { id: 'agent1', type: 'agentMessage', text: '回答' },
        ],
      },
      {
        id: 't2',
        items: [
          { id: 'agent2', type: 'agentMessage', text: 'AnswerKey in answer' },
          { id: 'user2', type: 'userMessage', content: [{ type: 'text', text: 'again needle' }] },
        ],
      },
      { id: 't3', items: [{ id: 'user3', type: 'userMessage', content: 'string content needle' }] },
    ],
  }
  assert.equal(api.findSearchMessageKey(thread, ' needle '), 't1-user1')
  assert.equal(api.findSearchMessageKey(thread, 'answerkey'), 't2-agent2')
  assert.equal(api.findSearchMessageKey(thread, 'ANSWERKEY'), 't2-agent2')
  assert.equal(api.findSearchMessageKey(thread, 'again'), 't2-user2')
  assert.equal(api.findSearchMessageKey(thread, '第一段'), 't1-user1')
  assert.equal(api.findSearchMessageKey(thread, 'string content'), 't3-user3')
  assert.equal(api.findSearchMessageKey(thread, 'needle in reasoning'), '')
  assert.equal(api.findSearchMessageKey(thread, 'missing'), '')
  assert.equal(api.findSearchMessageKey(thread, '   '), '')
  assert.equal(api.findSearchMessageKey(thread, null), '')
  assert.equal(api.findSearchMessageKey(null, 'needle'), '')
  assert.equal(api.findSearchMessageKey({ turns: 'bad' }, 'needle'), '')
  assert.equal(api.findSearchMessageKey({ turns: [{ id: '', items: [{ id: 'x', type: 'agentMessage', text: 'needle' }] }, { id: 't', items: [{ id: 'x', type: 'agentMessage', text: 'needle' }] }] }, 'needle'), 't-x')
  assert.equal(api.findSearchMessageKey({ turns: [{ id: 't', items: [{ type: 'agentMessage', text: 'needle' }] }] }, 'needle'), '')
})

test('searchResultMatches: accepts only object results with data array and threads carrying non-empty ids', () => {
  assert.deepEqual(plain(api.searchResultMatches(null)), [])
  assert.deepEqual(plain(api.searchResultMatches([])), [])
  assert.deepEqual(plain(api.searchResultMatches({ data: 'not-an-array' })), [])
  assert.deepEqual(plain(api.searchResultMatches({ data: [null, [], 'text', 7, {}, { thread: null }, { thread: [] }, { thread: { id: '' } }, { thread: { id: '   ' } }, { thread: { id: 42 } }] })), [])
})

test('searchResultMatches: preserves raw threads, normalizes snippets and keeps response order', () => {
  const firstThread = { id: 'thread-1', name: 'Alpha', preview: 'preview one', updatedAt: 200, extra: 'kept' }
  const secondThread = { id: 'thread-2', preview: 'preview two' }
  const matches = api.searchResultMatches({
    data: [
      { thread: firstThread, snippet: '  first\n snippet   here ' },
      { thread: secondThread },
    ],
  })
  assert.equal(matches.length, 2)
  assert.equal(matches[0].thread, firstThread)
  assert.equal(matches[1].thread, secondThread)
  assert.equal(matches[0].snippet, 'first snippet here')
  assert.equal(matches[1].snippet, '')
  assert.deepEqual(plain(matches.map((match) => match.thread.id)), ['thread-1', 'thread-2'])
})

// Client bundle forbids import/export, so test its top-level usage-limit helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('const USAGE_LIMIT_STORAGE_KEY =')
const end = source.indexOf('function createMessageTimeFormatter(', start)
assert.ok(start >= 0 && end > start, 'usage-limit helper block must exist in client source')
const snippet = source.slice(start, end) + `
globalThis.__usageApi = {
  USAGE_LIMIT_STORAGE_KEY, USAGE_LIMIT_REFRESH_MS,
  validUsageReset, normalizeStoredUsageLimit, loadStoredUsageLimit,
  classifyUsageLimitError, applyUsageLimitsSnapshot, usageLimitWarningText,
}
`
const context = {
  localStorage: {
    getItem() { return null },
  },
}
vm.runInNewContext(snippet, context, { filename: 'client-usage-limit-helpers.js' })
const api = context.__usageApi

function memoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial))
  return {
    getItem(key) { return store.has(key) ? store.get(key) : null },
    setItem(key, value) { store.set(key, String(value)) },
    removeItem(key) { store.delete(key) },
    _store: store,
  }
}

function loadWithStorage(storage) {
  const localContext = { localStorage: storage }
  vm.runInNewContext(snippet, localContext, { filename: 'client-usage-limit-storage.js' })
  return localContext.__usageApi
}

const plain = (value) => JSON.parse(JSON.stringify(value))
const snapshot = (current, result) => plain(api.applyUsageLimitsSnapshot(current, result))
const classify = (error) => plain(api.classifyUsageLimitError(error))
const existing = (overrides = {}) => ({
  accountId: 'acct-1',
  warning: { limitName: 'Plus', resetsAt: 2000000000 },
  ...overrides,
})

test('validUsageReset: accepts only finite positive timestamps in localStorage range', () => {
  assert.equal(api.validUsageReset(1), 1)
  assert.equal(api.validUsageReset(1700000000), 1700000000)
  assert.equal(api.validUsageReset(0), null)
  assert.equal(api.validUsageReset(-1), null)
  assert.equal(api.validUsageReset(Number.NaN), null)
  assert.equal(api.validUsageReset(Number.POSITIVE_INFINITY), null)
  assert.equal(api.validUsageReset(8640000000000), null)
  assert.equal(api.validUsageReset(8640000000001), null)
  assert.equal(api.validUsageReset('1700000000'), null)
  assert.equal(api.validUsageReset(null), null)
  assert.equal(api.validUsageReset(undefined), null)
})

test('loadStoredUsageLimit: normalizes stored warning and ignores malformed or unavailable storage', () => {
  const key = api.USAGE_LIMIT_STORAGE_KEY
  assert.equal(api.USAGE_LIMIT_REFRESH_MS, 30000)
  const valid = { accountId: 'acct-1', warning: { limitName: 'x'.repeat(400), resetsAt: 1700000000 } }
  const storage = memoryStorage({ [key]: JSON.stringify(valid) })
  const loaded = loadWithStorage(storage)
  assert.deepEqual(plain(loaded.loadStoredUsageLimit()), {
    accountId: 'acct-1',
    warning: { limitName: 'x'.repeat(300), resetsAt: 1700000000 },
  })

  assert.deepEqual(plain(loaded.normalizeStoredUsageLimit({ accountId: 42, warning: null })), { accountId: null, warning: null })
  assert.deepEqual(plain(loaded.normalizeStoredUsageLimit({ accountId: 'acct-2', warning: { limitName: 7, resetsAt: 'soon' } })), {
    accountId: 'acct-2',
    warning: { limitName: '', resetsAt: null },
  })
  assert.equal(loaded.normalizeStoredUsageLimit(null), null)
  assert.equal(loaded.normalizeStoredUsageLimit('text'), null)
  assert.equal(loaded.normalizeStoredUsageLimit({}), null)
  assert.equal(loaded.normalizeStoredUsageLimit({ accountId: 'a', warning: 'broken' }), null)
  assert.equal(loaded.normalizeStoredUsageLimit({ accountId: 'a' }), null)
  assert.equal(loaded.normalizeStoredUsageLimit({ accountId: 'a', warning: false }), null)
  assert.equal(loaded.normalizeStoredUsageLimit({ accountId: 'a', warning: [] }).warning.limitName, '')
  storage.removeItem(key)
  assert.equal(loaded.loadStoredUsageLimit(), null)

  assert.equal(loadWithStorage(memoryStorage({ [key]: '{broken' })).loadStoredUsageLimit(), null)
  assert.equal(loadWithStorage(memoryStorage()).loadStoredUsageLimit(), null)
  assert.equal(loadWithStorage({ getItem() { throw new Error('blocked') } }).loadStoredUsageLimit(), null)
})

test('classifyUsageLimitError: recognizes structured exhaustion, legacy messages and refresh-only throttling', () => {
  assert.equal(api.classifyUsageLimitError(null).exhausted, false)
  assert.equal(api.classifyUsageLimitError('boom').exhausted, false)
  assert.deepEqual(classify({ codexErrorInfo: 'usageLimitExceeded', message: 'nope' }), { exhausted: true, refresh: true })
  assert.deepEqual(classify({ data: { codexErrorInfo: 'usageLimitExceeded' }, message: 'nope' }), { exhausted: true, refresh: true })
  assert.deepEqual(classify({ data: { codexErrorInfo: 'rateLimitExceeded' }, message: 'nope' }), { exhausted: false, refresh: true })
  for (const message of [
    "You've hit your usage limit. Try again later.",
    'You’ve hit your usage limit',
    'You have hit your usage limit.',
    'Your usage limit has been reached.',
    'usage limit exceeded',
    'insufficient_quota',
  ]) {
    assert.deepEqual(classify({ message }), { exhausted: true, refresh: true }, message)
  }
  assert.deepEqual(classify({ codexErrorInfo: 'contextWindowExceeded', message: 'usage limit reached' }), { exhausted: false, refresh: false })
  assert.deepEqual(classify({ codexErrorInfo: 'sessionBudgetExceeded', message: 'hello' }), { exhausted: false, refresh: false })
  assert.deepEqual(classify({ message: 'Too many requests, slowdown' }), { exhausted: false, refresh: false })
  assert.deepEqual(classify({ data: { codexErrorInfo: 'serverOverloaded' }, message: 'insufficient_quota' }), { exhausted: false, refresh: false })
})

test('applyUsageLimitsSnapshot: only explicit backend permission clears an existing warning', () => {
  assert.deepEqual(snapshot(existing(), { accountId: 'acct-1', ordinaryUsageAllowed: true, rateLimits: { primary: { usedPercent: 100 } } }), {
    accountId: 'acct-1',
    warning: null,
  })
  assert.deepEqual(snapshot(existing(), { accountId: 'acct-1', rateLimits: { primary: { usedPercent: 10 } } }), {
    accountId: 'acct-1',
    warning: { limitName: 'Plus', resetsAt: 2000000000 },
  })
  assert.deepEqual(snapshot(existing(), { accountId: 'acct-1', ordinaryUsageAllowed: null, rateLimitsByLimitId: { other: { primary: { usedPercent: 12 } } } }), {
    accountId: 'acct-1',
    warning: { limitName: 'Plus', resetsAt: 2000000000 },
  })
  assert.deepEqual(snapshot(existing(), { rateLimits: { primary: { usedPercent: 99 } }, ordinaryUsageAllowed: true }), {
    accountId: 'acct-1',
    warning: null,
  })
  assert.deepEqual(snapshot(existing(), { accountId: 'acct-2', ordinaryUsageAllowed: true, rateLimits: {} }), {
    accountId: 'acct-2',
    warning: null,
  })
  assert.deepEqual(snapshot(existing(), { accountId: '', rateLimits: { primary: { usedPercent: 5 } } }), {
    accountId: 'acct-1',
    warning: { limitName: 'Plus', resetsAt: 2000000000 },
  })
  assert.deepEqual(snapshot(existing(), { accountId: 'acct-2', rateLimits: {} }), {
    accountId: 'acct-2',
    warning: null,
  })
  assert.deepEqual(snapshot(existing(), null), {
    accountId: 'acct-1',
    warning: { limitName: 'Plus', resetsAt: 2000000000 },
  })
})

test('applyUsageLimitsSnapshot: exhaustion conditions, reset selection and limit names', () => {
  const byPrimary = snapshot(existing(), {
    accountId: 'acct-1',
    ordinaryUsageAllowed: false,
    rateLimits: { limitName: 'Plus', primary: { usedPercent: 100, resetsAt: 1710000000 }, secondary: { usedPercent: 40, resetsAt: 1720000000 } },
  })
  assert.deepEqual(byPrimary, {
    accountId: 'acct-1',
    warning: { limitName: 'Plus', resetsAt: 1710000000 },
  })

  const many = snapshot(existing(), {
    accountId: 'acct-1',
    ordinaryUsageAllowed: false,
    rateLimits: {
      limitName: 'Plus',
      primary: { usedPercent: 100, resetsAt: 1710000100 },
      secondary: { usedPercent: 100, resetsAt: 1710000200 },
      individualLimit: { remainingPercent: 0, resetsAt: 1710000300 },
    },
    rateLimitsByLimitId: {
      workspace: { limitName: 'Plus', rateLimitReachedType: 'workspace_owner_credits_depleted', primary: { usedPercent: 10, resetsAt: 999 } },
      spend: { limitName: 'Workspace', spendControlReached: true, secondary: { usedPercent: 100, resetsAt: 'bad' } },
    },
  })
  assert.deepEqual(many, {
    accountId: 'acct-1',
    warning: { limitName: 'Plus, Workspace', resetsAt: 1710000300 },
  })

  const spend = snapshot(existing(), {
    accountId: 'acct-1',
    ordinaryUsageAllowed: false,
    rateLimits: { limitName: 'Spend', spendControlReached: true },
  })
  assert.deepEqual(spend.warning, { limitName: 'Spend', resetsAt: 2000000000 })

  const individual = snapshot(null, {
    accountId: 'acct-1',
    ordinaryUsageAllowed: false,
    rateLimits: { limitName: 'Monthly', individualLimit: { remainingPercent: 0, resetsAt: 1710000400 } },
  })
  assert.deepEqual(individual.warning, { limitName: 'Monthly', resetsAt: 1710000400 })

  const reached = snapshot(null, {
    accountId: 'acct-1',
    ordinaryUsageAllowed: false,
    rateLimitsByLimitId: { a: { rateLimitReachedType: 'rate_limit_reached', limitName: '' }, b: { limitName: 'Team', primary: { usedPercent: 100, resetsAt: null } } },
  })
  assert.deepEqual(reached.warning, { limitName: 'Team', resetsAt: null })

  const unchangedWhenNotExhausted = snapshot(existing(), {
    accountId: 'acct-1',
    ordinaryUsageAllowed: null,
    rateLimits: { primary: { usedPercent: 99, resetsAt: 1710000000 }, secondary: { usedPercent: 10 } },
  })
  assert.deepEqual(unchangedWhenNotExhausted.warning, { limitName: 'Plus', resetsAt: 2000000000 })

  const longNames = snapshot(null, {
    ordinaryUsageAllowed: false,
    rateLimitsByLimitId: {
      a: { limitName: 'A'.repeat(250), rateLimitReachedType: 'rate_limit_reached' },
      b: { limitName: 'B'.repeat(100), primary: { usedPercent: 100, resetsAt: 1710000000 } },
    },
  })
  assert.equal(longNames.warning.limitName.length, 300)
  assert.match(longNames.warning.limitName, /^A{250}, B{48}$/)
})

test('applyUsageLimitsSnapshot: explicit false without exhausted buckets still surfaces a warning', () => {
  assert.deepEqual(snapshot(existing(), { accountId: 'acct-1', ordinaryUsageAllowed: false, rateLimits: {} }), {
    accountId: 'acct-1',
    warning: { limitName: '', resetsAt: 2000000000 },
  })
  assert.deepEqual(snapshot(null, { accountId: 'acct-1', ordinaryUsageAllowed: false }), {
    accountId: 'acct-1',
    warning: { limitName: '', resetsAt: null },
  })
})

test('usageLimitWarningText: reports limit name, future or elapsed reset time and automatic checking', () => {
  assert.equal(api.usageLimitWarningText(null, 1700000000000, () => 'ignored'), '部分请求可能暂时不可用。可用性会自动检查。')
  assert.equal(api.usageLimitWarningText({ limitName: 'ChatGPT Plus', resetsAt: null }, 1700000000000, () => 'ignored'), 'ChatGPT Plus。可用性会自动检查。')
  assert.equal(api.usageLimitWarningText({ limitName: 'Plus', resetsAt: 1700003600 }, 1700000000000, (value) => `RESET-${value}`), 'Plus。预计重置时间：RESET-1700003600。可用性会自动检查。')
  assert.equal(api.usageLimitWarningText({ limitName: 'Plus', resetsAt: 1699996400 }, 1700000000000, () => 'ignored'), 'Plus。重置时间已过，正在等待用量恢复确认。可用性会自动检查。')
  assert.equal(api.usageLimitWarningText({ limitName: '', resetsAt: 1700000000 }, 1700000000000, () => 'ignored'), '部分请求可能暂时不可用。重置时间已过，正在等待用量恢复确认。可用性会自动检查。')
  assert.equal(api.usageLimitWarningText({ limitName: 'Plus', resetsAt: 1700003600 }, 1700000000000, () => ''), 'Plus。重置时间待确认。可用性会自动检查。')
})

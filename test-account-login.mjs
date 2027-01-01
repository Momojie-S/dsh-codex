// Client bundle forbids import/export, so test its top-level account device-login helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('const ACCOUNT_DEVICE_LOGIN_STORAGE_KEY =')
const end = source.indexOf('function isAbsoluteCwd(', start)
assert.ok(start >= 0 && end > start, 'account device-login helper block must exist before isAbsoluteCwd')
const snippet = source.slice(start, end) + `
globalThis.__accountApi = {
  ACCOUNT_DEVICE_LOGIN_STORAGE_KEY,
  ACCOUNT_DEVICE_LOGIN_TTL_MS,
  accountAuthFailure,
  validAccountDeviceLogin,
  accountDeviceLoginFromResult,
  loadAccountDeviceLogin,
  saveAccountDeviceLogin,
  accountStatusText,
  accountSignInActionText,
  accountLoginRemainingMinutes,
}
`
const context = { URL }
vm.runInNewContext(snippet, context, { filename: 'client-account-login-helpers.js' })
const api = context.__accountApi
const plain = (value) => JSON.parse(JSON.stringify(value))

function memoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial))
  return {
    getItem(key) { return store.has(key) ? store.get(key) : null },
    setItem(key, value) { store.set(key, String(value)) },
    removeItem(key) { store.delete(key) },
    _store: store,
  }
}

const NOW = 1_900_000_000_000
const DEVICE_URL = 'https://auth.openai.com/codex/device'
const deviceLogin = (overrides = {}) => ({
  loginId: 'login-1',
  userCode: 'TEST-CODE1',
  verificationUrl: DEVICE_URL,
  expiresAt: NOW + 60_000,
  previousEmail: 'old@example.com',
  previouslyUnavailable: false,
  ...overrides,
})

test('accountAuthFailure: recognizes unauthorized codes and authentication error messages only', () => {
  const accepted = [
    { codexErrorInfo: 'unauthorized' },
    { data: { codexErrorInfo: 'unauthorized' } },
    { message: 'Your access token could not be refreshed. Please sign in again.' },
    { message: 'access token expired' },
    { message: 'refresh token is invalid' },
    { message: 'Not logged in' },
    { message: 'Not signed in' },
    { message: 'Unauthorized' },
    { message: 'AUTHENTICATION REQUIRED' },
    { message: 'Authentication failed' },
    { message: 'please sign in again' },
  ]
  for (const error of accepted) assert.equal(api.accountAuthFailure(error), true, JSON.stringify(error))
  const rejected = [
    null,
    undefined,
    'unauthorized',
    42,
    {},
    { message: '' },
    { message: 'network timeout' },
    { message: 'MCP connector failed' },
    { codexErrorInfo: 'usageLimitExceeded', message: 'usage limit reached' },
    { data: { codexErrorInfo: 'other' }, message: 'other error' },
  ]
  for (const error of rejected) assert.equal(api.accountAuthFailure(error), false, JSON.stringify(error))
})

test('validAccountDeviceLogin: requires a non-expired 15-minute https device login without URL credentials', () => {
  assert.equal(api.ACCOUNT_DEVICE_LOGIN_STORAGE_KEY, 'dsh-codex-device-login-v1')
  assert.equal(api.ACCOUNT_DEVICE_LOGIN_TTL_MS, 15 * 60 * 1000)
  assert.equal(api.validAccountDeviceLogin(deviceLogin(), NOW), true)
  assert.equal(api.validAccountDeviceLogin(deviceLogin({ expiresAt: NOW + api.ACCOUNT_DEVICE_LOGIN_TTL_MS }), NOW), true)
  assert.equal(api.validAccountDeviceLogin(deviceLogin({ userCode: 'X'.repeat(64) }), NOW), true)
  assert.equal(api.validAccountDeviceLogin(deviceLogin({ expiresAt: NOW }), NOW), false)
  assert.equal(api.validAccountDeviceLogin(deviceLogin({ expiresAt: NOW - 1 }), NOW), false)
  assert.equal(api.validAccountDeviceLogin(deviceLogin({ expiresAt: NOW + api.ACCOUNT_DEVICE_LOGIN_TTL_MS + 1 }), NOW), false)
  for (const expiresAt of [NaN, Infinity, -Infinity, '123', null, undefined]) {
    assert.equal(api.validAccountDeviceLogin(deviceLogin({ expiresAt }), NOW), false, String(expiresAt))
  }
  for (const value of [null, undefined, 'login', 42, [], [{ loginId: 'login-1' }]]) {
    assert.equal(api.validAccountDeviceLogin(value, NOW), false)
  }
  for (const loginId of ['', '   ', 42, null]) {
    assert.equal(api.validAccountDeviceLogin(deviceLogin({ loginId }), NOW), false)
  }
  for (const userCode of ['', '   ', 'X'.repeat(65), 42, null]) {
    assert.equal(api.validAccountDeviceLogin(deviceLogin({ userCode }), NOW), false)
  }
  for (const verificationUrl of [
    '', 'not a url', 'http://auth.openai.com/codex/device', 'javascript:alert(1)',
    'https://user:pass@auth.openai.com/codex/device', 'https://user@auth.openai.com/codex/device', 42, null,
  ]) {
    assert.equal(api.validAccountDeviceLogin(deviceLogin({ verificationUrl }), NOW), false, String(verificationUrl))
  }
  assert.equal(api.validAccountDeviceLogin(deviceLogin({ verificationUrl: 'https://example.com/login?next=device' }), NOW), true)
})

test('accountDeviceLoginFromResult: validates start results, computes expiry and drops unexpected fields', () => {
  const result = {
    type: 'chatgptDeviceCode', loginId: 'login-1', userCode: 'TEST-CODE1',
    verificationUrl: DEVICE_URL, expiresAt: 123, token: 'never-store', extra: 'drop',
  }
  const login = api.accountDeviceLoginFromResult(result, NOW, 'old@example.com', true)
  assert.deepEqual(plain(login), {
    loginId: 'login-1', userCode: 'TEST-CODE1', verificationUrl: DEVICE_URL,
    expiresAt: NOW + api.ACCOUNT_DEVICE_LOGIN_TTL_MS, previousEmail: 'old@example.com', previouslyUnavailable: true,
  })
  assert.deepEqual(Object.keys(login).sort(), ['expiresAt', 'loginId', 'previousEmail', 'previouslyUnavailable', 'userCode', 'verificationUrl'])
  assert.deepEqual(plain(api.accountDeviceLoginFromResult(result, NOW, '', 'true')), {
    loginId: 'login-1', userCode: 'TEST-CODE1', verificationUrl: DEVICE_URL,
    expiresAt: NOW + api.ACCOUNT_DEVICE_LOGIN_TTL_MS, previousEmail: null, previouslyUnavailable: false,
  })
  assert.deepEqual(plain(api.accountDeviceLoginFromResult(result, NOW, 42, 0)), {
    loginId: 'login-1', userCode: 'TEST-CODE1', verificationUrl: DEVICE_URL,
    expiresAt: NOW + api.ACCOUNT_DEVICE_LOGIN_TTL_MS, previousEmail: null, previouslyUnavailable: false,
  })
  assert.equal(api.accountDeviceLoginFromResult({ ...result, type: 'apiKey' }, NOW), null)
  assert.equal(api.accountDeviceLoginFromResult({ ...result, verificationUrl: 'http://auth.openai.com/codex/device' }, NOW), null)
  assert.equal(api.accountDeviceLoginFromResult({ ...result, userCode: '' }, NOW), null)
  assert.equal(api.accountDeviceLoginFromResult({ ...result, loginId: '   ' }, NOW), null)
  for (const value of [null, undefined, 'result', 42, []]) {
    assert.equal(api.accountDeviceLoginFromResult(value, NOW), null)
  }
})

test('load/saveAccountDeviceLogin: round-trips only sanitized fields, drops invalid data and tolerates broken storage', () => {
  const storage = memoryStorage()
  const login = deviceLogin({ token: 'never-store', extra: 'drop' })
  assert.equal(api.saveAccountDeviceLogin(storage, login), true)
  assert.equal(storage._store.size, 1)
  const saved = JSON.parse(storage.getItem(api.ACCOUNT_DEVICE_LOGIN_STORAGE_KEY))
  assert.deepEqual(Object.keys(saved).sort(), ['expiresAt', 'loginId', 'previousEmail', 'previouslyUnavailable', 'userCode', 'verificationUrl'])
  assert.equal('token' in saved, false)
  assert.deepEqual(plain(api.loadAccountDeviceLogin(storage, NOW)), plain(deviceLogin()))

  const defaulted = memoryStorage()
  assert.equal(api.saveAccountDeviceLogin(defaulted, deviceLogin({ previousEmail: '', previouslyUnavailable: 'yes' })), true)
  assert.deepEqual(plain(api.loadAccountDeviceLogin(defaulted, NOW)), plain(deviceLogin({ previousEmail: null, previouslyUnavailable: false })))

  assert.equal(api.loadAccountDeviceLogin(memoryStorage(), NOW), null)
  const malformed = memoryStorage({ [api.ACCOUNT_DEVICE_LOGIN_STORAGE_KEY]: '{bad json' })
  assert.equal(api.loadAccountDeviceLogin(malformed, NOW), null)
  assert.equal(malformed._store.size, 0)
  for (const value of [
    deviceLogin({ expiresAt: NOW }),
    deviceLogin({ expiresAt: NOW + api.ACCOUNT_DEVICE_LOGIN_TTL_MS + 1 }),
    deviceLogin({ verificationUrl: 'javascript:alert(1)' }),
    deviceLogin({ verificationUrl: 'http://auth.openai.com/codex/device' }),
    deviceLogin({ userCode: 'X'.repeat(65) }),
  ]) {
    const bad = memoryStorage({ [api.ACCOUNT_DEVICE_LOGIN_STORAGE_KEY]: JSON.stringify(value) })
    assert.equal(api.loadAccountDeviceLogin(bad, NOW), null)
    assert.equal(bad._store.size, 0)
  }
  const expiring = memoryStorage({ [api.ACCOUNT_DEVICE_LOGIN_STORAGE_KEY]: JSON.stringify(deviceLogin()) })
  assert.deepEqual(plain(api.loadAccountDeviceLogin(expiring, NOW + 59_999)), plain(deviceLogin()))
  assert.equal(api.loadAccountDeviceLogin(expiring, NOW + 60_000), null)

  assert.equal(api.saveAccountDeviceLogin(storage, null), true)
  assert.equal(storage._store.size, 0)
  const noRemove = { getItem: () => JSON.stringify(deviceLogin({ expiresAt: NOW })), setItem() {} }
  assert.equal(api.loadAccountDeviceLogin(noRemove, NOW), null)
  assert.equal(api.loadAccountDeviceLogin({ getItem() { throw new Error('blocked') } }, NOW), null)
  assert.equal(api.saveAccountDeviceLogin({ setItem() { throw new Error('blocked') } }, deviceLogin()), false)
  assert.equal(api.saveAccountDeviceLogin({ removeItem() { throw new Error('blocked') } }, null), false)
  assert.equal(api.saveAccountDeviceLogin(null, deviceLogin()), false)
  assert.equal(api.loadAccountDeviceLogin(null, NOW), null)
})

test('accountStatusText/accountSignInActionText: stable labels for connection, plan and sign-in states', () => {
  assert.equal(api.accountStatusText(null), '正在连接 Codex…')
  assert.equal(api.accountStatusText({ online: false, checking: true }), '正在连接 Codex…')
  assert.equal(api.accountStatusText({ online: true, checking: true, needsSignIn: true }), '正在检查账户…')
  assert.equal(api.accountStatusText({ online: true, needsSignIn: true, checked: true, account: { type: 'chatgpt' } }), '需要登录')
  assert.equal(api.accountStatusText({ online: true, checked: false }), '账户状态不可用')
  assert.equal(api.accountStatusText({ online: true, checked: true, account: { type: 'chatgpt', email: 'user@example.com', planType: 'pro' } }), '已连接 ChatGPT：user@example.com（pro）')
  assert.equal(api.accountStatusText({ online: true, checked: true, account: { type: 'chatgpt', email: 'user@example.com' } }), '已连接 ChatGPT：user@example.com')
  assert.equal(api.accountStatusText({ online: true, checked: true, account: { type: 'chatgpt', planType: 'plus' } }), '已连接 ChatGPT 账户（plus）')
  assert.equal(api.accountStatusText({ online: true, checked: true, account: { type: 'chatgpt' } }), '已连接 ChatGPT 账户')
  assert.equal(api.accountStatusText({ online: true, checked: true, account: { type: 'apiKey' } }), '已使用 API 密钥连接')
  assert.equal(api.accountStatusText({ online: true, checked: true, account: { type: 'other' } }), '已连接其他提供方')
  assert.equal(api.accountStatusText({ online: true, checked: true, account: null }), '当前提供方无需 OpenAI 账户')

  assert.equal(api.accountSignInActionText(null), '使用 ChatGPT 登录')
  assert.equal(api.accountSignInActionText({ busy: true }), '正在获取登录码…')
  assert.equal(api.accountSignInActionText({ busy: true, busyAction: 'start' }), '正在获取登录码…')
  assert.equal(api.accountSignInActionText({ busy: true, busyAction: 'logout', account: { type: 'chatgpt' }, needsSignIn: false }), '切换账户')
  assert.equal(api.accountSignInActionText({ busy: true, busyAction: 'cancel', needsSignIn: true }), '使用 ChatGPT 登录')
  assert.equal(api.accountSignInActionText({ busy: true, busyAction: 'logout' }), '使用 ChatGPT 登录')
  assert.equal(api.accountSignInActionText({ busy: true, login: { loginId: 'login-1' } }), '使用 ChatGPT 登录')
  assert.equal(api.accountSignInActionText({ account: { type: 'chatgpt' }, needsSignIn: false }), '切换账户')
  assert.equal(api.accountSignInActionText({ account: { type: 'apiKey' }, needsSignIn: false }), '切换账户')
  assert.equal(api.accountSignInActionText({ account: { type: 'chatgpt' }, needsSignIn: true }), '使用 ChatGPT 登录')
  assert.equal(api.accountSignInActionText({ account: null, needsSignIn: true }), '使用 ChatGPT 登录')
})

test('accountLoginRemainingMinutes: reports clamped whole-minute remaining validity', () => {
  const login = deviceLogin({ expiresAt: NOW + api.ACCOUNT_DEVICE_LOGIN_TTL_MS })
  assert.equal(api.accountLoginRemainingMinutes(login, NOW), 15)
  assert.equal(api.accountLoginRemainingMinutes(deviceLogin({ expiresAt: NOW + 15 * 60 * 1000 - 1 }), NOW), 15)
  assert.equal(api.accountLoginRemainingMinutes(deviceLogin({ expiresAt: NOW + 14 * 60 * 1000 }), NOW), 14)
  assert.equal(api.accountLoginRemainingMinutes(deviceLogin({ expiresAt: NOW + 61_000 }), NOW), 2)
  assert.equal(api.accountLoginRemainingMinutes(deviceLogin({ expiresAt: NOW + 60_000 }), NOW), 1)
  assert.equal(api.accountLoginRemainingMinutes(deviceLogin({ expiresAt: NOW + 1 }), NOW), 1)
  assert.equal(api.accountLoginRemainingMinutes(deviceLogin({ expiresAt: NOW }), NOW), 1)
  assert.equal(api.accountLoginRemainingMinutes(deviceLogin({ expiresAt: NOW - 1 }), NOW), 1)
  assert.equal(api.accountLoginRemainingMinutes(deviceLogin({ expiresAt: NOW + 30 * 60 * 1000 }), NOW), 15)
  assert.equal(api.accountLoginRemainingMinutes(deviceLogin({ expiresAt: NOW + 30_001 }), NOW + 1), 1)
  assert.equal(api.accountLoginRemainingMinutes(login, NOW + 15 * 60 * 1000 - 1), 1)
  for (const value of [null, undefined, 'login', 42, [], { expiresAt: NaN }, { expiresAt: Infinity }, { expiresAt: '123' }]) {
    assert.equal(api.accountLoginRemainingMinutes(value, NOW), 1, JSON.stringify(value))
  }
  assert.equal(api.accountLoginRemainingMinutes(login, NaN), 1)
})

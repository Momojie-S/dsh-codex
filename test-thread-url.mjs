// Client bundle forbids import/export, so test its top-level thread URL helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const helpersStart = source.indexOf("const THREAD_QUERY_PARAM = 'thread'")
const helpersEnd = source.indexOf('function groupThreads(threads) {', helpersStart)
assert.ok(helpersStart >= 0 && helpersEnd > helpersStart, 'thread URL helper block must exist in client source')
const snippet = source.slice(helpersStart, helpersEnd) + `
globalThis.__threadUrlApi = { threadIdFromSearch, threadUrlWithId, replaceThreadLocation, plainPrimaryClick }
`
const context = { URL, URLSearchParams }
vm.runInNewContext(snippet, context, { filename: 'client-thread-url-helpers.js' })
const api = context.__threadUrlApi

test('threadIdFromSearch: reads trimmed thread query parameter and rejects missing or blank values', () => {
  assert.equal(api.threadIdFromSearch('?thread=thread-1'), 'thread-1')
  assert.equal(api.threadIdFromSearch('foo=1&thread=%20thread-2%20&bar=2'), 'thread-2')
  assert.equal(api.threadIdFromSearch('?thread=%E4%BC%9A%E8%AF%9D+1'), '会话 1')
  assert.equal(api.threadIdFromSearch('?thread=first&thread=second'), 'first')
  assert.equal(api.threadIdFromSearch('?thread='), null)
  assert.equal(api.threadIdFromSearch('?thread=%20%20'), null)
  assert.equal(api.threadIdFromSearch('?other=1&thread-name=x'), null)
  assert.equal(api.threadIdFromSearch(''), null)
  assert.equal(api.threadIdFromSearch(), null)
  assert.equal(api.threadIdFromSearch(null), null)
  assert.equal(api.threadIdFromSearch(42), null)
})

test('threadUrlWithId and replaceThreadLocation: preserve other URL parts and fallback safely', () => {
  assert.equal(
    api.threadUrlWithId('http://127.0.0.1:3099/?token=tok&foo=bar#part', 'thread-1'),
    'http://127.0.0.1:3099/?token=tok&foo=bar&thread=thread-1#part',
  )
  assert.equal(
    api.threadUrlWithId('http://127.0.0.1:3099/?a=1&thread=old&b=2', 'thread-2'),
    'http://127.0.0.1:3099/?a=1&thread=thread-2&b=2',
  )
  assert.equal(
    api.threadUrlWithId('http://127.0.0.1:3099/?a=1&thread=old&b=2', null),
    'http://127.0.0.1:3099/?a=1&b=2',
  )
  assert.equal(api.threadUrlWithId('http://127.0.0.1:3099/?thread=old', ''), 'http://127.0.0.1:3099/')
  assert.equal(api.threadUrlWithId('http://127.0.0.1:3099/?thread=old', 42), 'http://127.0.0.1:3099/')
  const withSpecial = api.threadUrlWithId('https://example.test/app?x=1&threadish=keep', '会话 1&x')
  assert.equal(withSpecial, 'https://example.test/app?x=1&threadish=keep&thread=%E4%BC%9A%E8%AF%9D+1%26x')
  assert.equal(api.threadIdFromSearch(new URL(withSpecial).search), '会话 1&x')
  assert.equal(api.threadUrlWithId('not a url', 'a/b c'), '/?thread=a%2Fb%20c')
  assert.equal(api.threadUrlWithId('', null), '/')
  assert.equal(api.threadUrlWithId('', '  thread 3  '), '/?thread=thread%203')

  const calls = []
  context.window = {
    location: { href: 'http://127.0.0.1:3099/?token=tok&thread=old#frag' },
    history: { replaceState: (state, title, url) => { calls.push([state, title, url]) } },
  }
  api.replaceThreadLocation('thread 2')
  api.replaceThreadLocation(null)
  assert.deepEqual(calls, [
    [null, '', 'http://127.0.0.1:3099/?token=tok&thread=thread+2#frag'],
    [null, '', 'http://127.0.0.1:3099/?token=tok#frag'],
  ])
  context.window = {
    location: { href: 'http://127.0.0.1:3099/' },
    history: { replaceState: () => { throw new Error('denied') } },
  }
  assert.doesNotThrow(() => api.replaceThreadLocation('thread-3'))
  context.window = { location: { href: 'http://127.0.0.1:3099/' }, history: {} }
  assert.doesNotThrow(() => api.replaceThreadLocation('thread-3'))
  delete context.window
  assert.doesNotThrow(() => api.replaceThreadLocation('thread-3'))
})

test('plainPrimaryClick: accepts only unmodified, not-prevented primary clicks', () => {
  assert.equal(api.plainPrimaryClick({ button: 0 }), true)
  assert.equal(api.plainPrimaryClick({}), true)
  assert.equal(api.plainPrimaryClick({ button: 0, detail: 0 }), true)
  assert.equal(api.plainPrimaryClick({ button: 0, defaultPrevented: true }), false)
  assert.equal(api.plainPrimaryClick({ button: 1 }), false)
  assert.equal(api.plainPrimaryClick({ button: 2 }), false)
  assert.equal(api.plainPrimaryClick({ button: 0, ctrlKey: true }), false)
  assert.equal(api.plainPrimaryClick({ button: 0, metaKey: true }), false)
  assert.equal(api.plainPrimaryClick({ button: 0, shiftKey: true }), false)
  assert.equal(api.plainPrimaryClick({ button: 0, altKey: true }), false)
  assert.equal(api.plainPrimaryClick({ button: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }), true)
  assert.equal(api.plainPrimaryClick(null), false)
  assert.equal(api.plainPrimaryClick(undefined), false)
})

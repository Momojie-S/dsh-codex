// Client bundle forbids import/export, so test its attachment helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, isAbsolute, join, resolve, sep } from 'node:path'
import vm from 'node:vm'
import { MAX_UPLOAD_BYTES, isImageUpload, sanitizeUploadName, saveUpload } from './lib/uploads.js'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const start = source.indexOf('function joinTextParts(')
const end = source.indexOf('function promptTextOfItem(', start)
assert.ok(start >= 0 && end > start, 'attachment helper block must exist in client source')
const snippet = source.slice(start, end) + `
globalThis.__attachmentApi = {
  ATTACHED_IMAGE_ONLY_PROMPT, ATTACHED_FILE_ONLY_PROMPT, ATTACHED_FILES_HEADING,
  MAX_ATTACHMENT_COUNT, MAX_ATTACHMENT_BYTES,
  formatAttachmentSize, localImagePaths, splitAttachmentReferences, normalizeMessageAttachments,
  userMessagePresentation, buildAttachmentInput, normalizeUploadedAttachment, steerContentKey,
  mergeAttachments, filesFromTransfer, transferHasFiles,
}
`
const context = {
  asRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null
  },
}
vm.runInNewContext(snippet, context, { filename: 'client-attachment-helpers.js' })
const api = context.__attachmentApi
const plain = (value) => JSON.parse(JSON.stringify(value))

test('host sanitizeUploadName: keeps a safe basename and removes traversal, reserved or trailing characters', () => {
  assert.equal(sanitizeUploadName('photo.png'), 'photo.png')
  assert.equal(sanitizeUploadName('C:\\fakepath\\photo.PNG'), 'photo.PNG')
  assert.equal(sanitizeUploadName('../../evil name?.png'), 'evil name_.png')
  assert.equal(sanitizeUploadName('a<b>c:d"e|f?g*.txt'), 'a_b_c_d_e_f_g_.txt')
  assert.equal(sanitizeUploadName('name...  '), 'name')
  assert.equal(sanitizeUploadName('a\u0001b\u007f.png'), 'ab.png')
  assert.equal(sanitizeUploadName(''), 'upload')
  assert.equal(sanitizeUploadName('.'), 'upload')
  assert.equal(sanitizeUploadName('..'), 'upload')
  assert.equal(sanitizeUploadName(null), 'upload')
  const long = sanitizeUploadName(`${'x'.repeat(200)}.png`)
  assert.ok(long.length <= 120)
  assert.ok(long.endsWith('.png'))
  const emoji = sanitizeUploadName(`${'😀'.repeat(200)}.png`)
  assert.equal(Array.from(emoji).length, 120)
  assert.ok(emoji.endsWith('.png'))
  assert.equal(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(emoji), false)
})

test('host isImageUpload: accepts image MIME types and known extensions, ignores unrelated files', () => {
  assert.equal(isImageUpload('a.txt', 'image/png'), true)
  assert.equal(isImageUpload('PHOTO.JPG', 'application/octet-stream'), true)
  assert.equal(isImageUpload('note.txt', 'text/plain'), false)
  assert.equal(isImageUpload('note.txt'), false)
  assert.equal(isImageUpload('archive.tar.gz', undefined), false)
  assert.equal(MAX_UPLOAD_BYTES, 10 * 1024 * 1024)
})

test('host saveUpload: writes unique files in the target directory and returns absolute metadata', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'dsh-codex-upload-test-'))
  try {
    const nested = join(temp, 'uploads')
    const data = Buffer.from([0x89, 0x50, 0x4e, 0x47])
    const first = await saveUpload(nested, 'C:\\tmp\\图 1?.png', data, 'image/png')
    assert.equal(first.name, '图 1_.png')
    assert.equal(first.size, 4)
    assert.equal(first.image, true)
    assert.equal(isAbsolute(first.path), true)
    assert.equal(resolve(first.path).startsWith(resolve(nested) + sep), true)
    assert.match(basename(first.path), /^[0-9a-f]{12}-图 1_\.png$/)
    assert.deepEqual([...readFileSync(first.path)], [...data])
    const second = await saveUpload(nested, 'C:\\tmp\\图 1?.png', data, 'image/png')
    assert.notEqual(second.path, first.path)
    assert.equal(readdirSync(nested).length, 2)
    const note = await saveUpload(nested, 'note.txt', Buffer.from('hello'), 'text/plain')
    assert.equal(note.image, false)
    assert.equal(note.size, 5)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
})

test('client formatAttachmentSize: formats bytes, KiB and MiB, ignores invalid values', () => {
  assert.equal(api.MAX_ATTACHMENT_COUNT, 12)
  assert.equal(api.MAX_ATTACHMENT_BYTES, 10 * 1024 * 1024)
  assert.equal(api.formatAttachmentSize(0), '0 B')
  assert.equal(api.formatAttachmentSize(1023), '1023 B')
  assert.equal(api.formatAttachmentSize(1024), '1.0 KiB')
  assert.equal(api.formatAttachmentSize(1536), '1.5 KiB')
  assert.equal(api.formatAttachmentSize(10 * 1024 * 1024), '10.0 MiB')
  assert.equal(api.formatAttachmentSize(-1), '')
  assert.equal(api.formatAttachmentSize('bad'), '')
})

test('client userMessagePresentation: shows local images separately and hides the synthetic image-only prompt', () => {
  const content = [
    { type: 'text', text: '看看这张图' },
    { type: 'localImage', path: 'C:\\tmp\\a.png' },
    { type: 'localImage', path: 'C:\\tmp\\a.png' },
    { type: 'image', url: 'https://example.invalid/x.png' },
    { type: 'text', text: '第二行' },
  ]
  assert.deepEqual(plain(api.userMessagePresentation(content)), {
    text: '看看这张图\n第二行',
    images: ['C:\\tmp\\a.png'],
    files: [],
  })
  assert.deepEqual(plain(api.userMessagePresentation([
    { type: 'text', text: api.ATTACHED_IMAGE_ONLY_PROMPT },
    { type: 'localImage', path: '/tmp/x.png' },
  ])), { text: '', images: ['/tmp/x.png'], files: [] })
  assert.deepEqual(plain(api.userMessagePresentation([{ type: 'text', text: api.ATTACHED_IMAGE_ONLY_PROMPT }])), {
    text: api.ATTACHED_IMAGE_ONLY_PROMPT,
    images: [],
    files: [],
  })
  assert.deepEqual(plain(api.userMessagePresentation('纯文本')), { text: '纯文本', images: [], files: [] })
  assert.deepEqual(plain(api.localImagePaths([{ type: 'localImage', path: '   ' }, { type: 'localImage', path: ' /a.png ' }])), ['/a.png'])
})

test('client buildAttachmentInput: builds text, file references and localImage items', () => {
  const img = (path) => ({ path, image: true, name: path.split('/').pop() || '图片' })
  const note = { name: '说明.txt', path: 'D:\\work\\说明.txt', image: false }
  const heading = api.ATTACHED_FILES_HEADING
  assert.deepEqual(plain(api.buildAttachmentInput(' 你好 ', [])), [{ type: 'text', text: '你好' }])
  assert.deepEqual(plain(api.buildAttachmentInput(' 看看 ', [img(' /a.png '), img('/b.png'), img('/a.png'), { path: '' }])), [
    { type: 'text', text: '看看' },
    { type: 'localImage', path: '/a.png' },
    { type: 'localImage', path: '/b.png' },
  ])
  assert.deepEqual(plain(api.buildAttachmentInput('   ', [img('/only.png')])), [
    { type: 'text', text: api.ATTACHED_IMAGE_ONLY_PROMPT },
    { type: 'localImage', path: '/only.png' },
  ])
  assert.deepEqual(plain(api.buildAttachmentInput('', [])), [])
  assert.deepEqual(plain(api.buildAttachmentInput('看看文件', [note, { name: '图.png', path: 'D:\\work\\图.png', image: true }])), [
    { type: 'text', text: `看看文件\n\n${heading}\n- 说明.txt: D:\\work\\说明.txt` },
    { type: 'localImage', path: 'D:\\work\\图.png' },
  ])
  assert.deepEqual(plain(api.buildAttachmentInput('', [note, { name: '图.png', path: 'D:\\work\\图.png', image: true }])), [
    { type: 'text', text: `${api.ATTACHED_FILE_ONLY_PROMPT}\n\n${heading}\n- 说明.txt: D:\\work\\说明.txt` },
    { type: 'localImage', path: 'D:\\work\\图.png' },
  ])
  assert.deepEqual(plain(api.buildAttachmentInput('', [note])), [
    { type: 'text', text: `${api.ATTACHED_FILE_ONLY_PROMPT}\n\n${heading}\n- 说明.txt: D:\\work\\说明.txt` },
  ])
  assert.deepEqual(plain(api.buildAttachmentInput('', [{ path: '/only/file.bin', image: false }])), [
    { type: 'text', text: `${api.ATTACHED_FILE_ONLY_PROMPT}\n\n${heading}\n- file.bin: /only/file.bin` },
  ])
})

test('client attachment references: parses trailing file references, dedupes and strips synthetic file prompt', () => {
  const heading = api.ATTACHED_FILES_HEADING
  const raw = `请看这两个附件\n\n${heading}\n- 说明.txt: D:\\work\\说明.txt\n- 图.png: D:\\work\\图.png`
  const content = [{ type: 'text', text: raw }, { type: 'localImage', path: 'D:\\work\\图.png' }]
  assert.deepEqual(plain(api.userMessagePresentation(content)), {
    text: '请看这两个附件',
    images: ['D:\\work\\图.png'],
    files: [{ name: '说明.txt', path: 'D:\\work\\说明.txt' }],
  })
  const filePrompt = `请查看所附文件。\n\n${heading}\n- 说明.txt: D:\\work\\说明.txt`
  assert.deepEqual(plain(api.userMessagePresentation([{ type: 'text', text: filePrompt }])), {
    text: '',
    images: [],
    files: [{ name: '说明.txt', path: 'D:\\work\\说明.txt' }],
  })
  const malformed = `hello\n\n${heading}\nnot a reference line`
  assert.deepEqual(plain(api.userMessagePresentation([{ type: 'text', text: malformed }])), {
    text: malformed, images: [], files: [],
  })
  const relative = `hello\n\n${heading}\n- note.txt: relative.txt`
  assert.deepEqual(plain(api.userMessagePresentation([{ type: 'text', text: relative }])), {
    text: relative, images: [], files: [],
  })
  assert.deepEqual(plain(api.splitAttachmentReferences(`a ${heading}\n- x: /tmp/x`)), {
    text: `a ${heading}\n- x: /tmp/x`, attachments: [],
  })
})

test('client normalizeUploadedAttachment: accepts image and file metadata with a non-empty path and fills defaults', () => {
  assert.deepEqual(plain(api.normalizeUploadedAttachment({
    name: ' 图.png ', path: ' C:\\tmp\\stored-图.png ', size: 42, image: true,
  })), { name: '图.png', path: 'C:\\tmp\\stored-图.png', size: 42, image: true })
  assert.deepEqual(plain(api.normalizeUploadedAttachment({
    name: '', path: '/tmp/a.png', size: 'bad', image: true,
  })), { name: 'a.png', path: '/tmp/a.png', size: 0, image: true })
  assert.deepEqual(plain(api.normalizeUploadedAttachment({
    name: ' 说明.txt ', path: ' C:\\tmp\\说明.txt ', size: 12, image: false,
  })), { name: '说明.txt', path: 'C:\\tmp\\说明.txt', size: 12, image: false })
  assert.deepEqual(plain(api.normalizeUploadedAttachment({ path: '/tmp/a.txt' })), {
    name: 'a.txt', path: '/tmp/a.txt', size: 0, image: false,
  })
  assert.equal(api.normalizeUploadedAttachment({ path: '  ', image: true }), null)
  assert.equal(api.normalizeUploadedAttachment(null), null)
})

test('client mergeAttachments: dedupes by path while preserving current then incoming order', () => {
  const first = { path: '/a.png', name: 'a' }
  const second = { path: '/b.png', name: 'b' }
  const updated = { path: '/a.png', name: 'a-new' }
  assert.deepEqual(plain(api.mergeAttachments([first], [updated, second, null, { path: '' }])), [first, second])
  assert.deepEqual(plain(api.mergeAttachments(null, [first])), [first])
  assert.deepEqual(plain(api.mergeAttachments([first], null)), [first])
})

test('client filesFromTransfer: reads file lists and falls back to file items for clipboard/drop data', () => {
  const a = { name: 'a.png' }
  const b = { name: 'b.png' }
  const c = { name: 'c.png' }
  assert.deepEqual(plain(api.filesFromTransfer(null)), [])
  assert.deepEqual(plain(api.filesFromTransfer({ files: [a, null, b] })), [a, b])
  assert.deepEqual(plain(api.filesFromTransfer({
    files: [],
    items: [
      { kind: 'string', getAsFile() { return a } },
      { kind: 'file', getAsFile() { return b } },
      { kind: 'file', getAsFile() { return null } },
      { kind: 'file', getAsFile() { return c } },
      null,
    ],
  })), [b, c])
  assert.deepEqual(plain(api.filesFromTransfer({
    files: [],
    items: [
      { kind: 'file', getAsFile() { throw new Error('broken') } },
      { kind: 'file', getAsFile() { return a } },
      { kind: 'file', getAsFile() { return b } },
      { kind: 'file', getAsFile() { throw new Error('broken') } },
    ],
  })), [a, b])
  assert.deepEqual(plain(api.filesFromTransfer({
    files: [],
    items: [{ kind: 'file', getAsFile: 'not-a-function' }, { kind: 'file', getAsFile() { return a } }],
  })), [a])
  assert.deepEqual(plain(api.filesFromTransfer({
    get files() { throw new Error('broken') },
    items: [{ kind: 'file', getAsFile() { return a } }],
  })), [a])
  assert.deepEqual(plain(api.filesFromTransfer({ files: [], get items() { throw new Error('broken') } })), [])
  assert.deepEqual(plain(api.filesFromTransfer({ get files() { throw new Error('broken') } })), [])
})

test('client transferHasFiles: detects drag/drop file payloads but ignores plain text transfers', () => {
  assert.equal(api.transferHasFiles(null), false)
  assert.equal(api.transferHasFiles({ files: [{ name: 'a.png' }], types: [] }), true)
  assert.equal(api.transferHasFiles({ files: [], types: ['text/plain', 'Files'] }), true)
  assert.equal(api.transferHasFiles({ files: [], types: ['text/plain'] }), false)
  assert.equal(api.transferHasFiles({ files: [], items: [{ kind: 'file' }] }), true)
  assert.equal(api.transferHasFiles({ files: [], items: [{ kind: 'string' }] }), false)
  assert.equal(api.transferHasFiles({ get files() { throw new Error('broken') } }), false)
  assert.equal(api.transferHasFiles({ get files() { throw new Error('broken') }, types: ['Files'] }), true)
  assert.equal(api.transferHasFiles({ get files() { throw new Error('broken') }, get types() { throw new Error('broken') }, items: [{ kind: 'file' }] }), true)
  assert.equal(api.transferHasFiles({ get types() { throw new Error('broken') }, items: [{ kind: 'string' }] }), false)
  assert.equal(api.transferHasFiles({ files: [], get types() { throw new Error('broken') }, get items() { throw new Error('broken') } }), false)
})

test('client steerContentKey: compares text and localImage inputs while ignoring unrelated fields', () => {
  const key = api.steerContentKey([
    { type: 'text', text: '看看', extra: 1 },
    { type: 'localImage', path: '/a.png', id: 'ignored' },
  ])
  assert.equal(key, api.steerContentKey([
    { type: 'text', text: '看看' },
    { type: 'localImage', path: '/a.png' },
  ]))
  assert.notEqual(key, api.steerContentKey([
    { type: 'text', text: '看看' },
    { type: 'localImage', path: '/b.png' },
  ]))
  assert.notEqual(api.steerContentKey([{ type: 'text', text: '看看' }]), key)
  assert.equal(api.steerContentKey(undefined), '[]')
})

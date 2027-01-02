// Client bundle forbids import/export, so test its top-level thread copy helpers from source text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('./src/client/index.js', import.meta.url), 'utf8')
const recordStart = source.indexOf('function asRecord(')
const recordEnd = source.indexOf('function createRpcConnectionId(', recordStart)
const presentationStart = source.indexOf('function joinTextParts(')
const presentationEnd = source.indexOf('function filesFromTransfer(', presentationStart)
const finalStart = source.indexOf('function finalAgentMessageOfTurn(')
const finalEnd = source.indexOf('function badgeForStatus(', finalStart)
assert.ok(recordStart >= 0 && recordEnd > recordStart, 'record helper block must exist in client source')
assert.ok(presentationStart >= 0 && presentationEnd > presentationStart, 'user message presentation block must exist in client source')
assert.ok(finalStart >= 0 && finalEnd > finalStart, 'thread copy helper block must exist in client source')
const snippet = source.slice(recordStart, recordEnd) + '\n' + source.slice(presentationStart, presentationEnd) + '\n' + source.slice(finalStart, finalEnd) + `
globalThis.__copyMarkdownApi = { threadCopyMarkdown, threadMarkdownFilename }
`
const context = {}
vm.runInNewContext(snippet, context, { filename: 'client-copy-markdown-helpers.js' })
const api = context.__copyMarkdownApi

test('threadCopyMarkdown: formats title, user blockquotes and final assistant replies per turn', () => {
  const thread = {
    name: '  导出  格式测试  ',
    preview: 'ignored preview',
    turns: [
      { id: 't1', items: [
        { type: 'userMessage', id: 'u1', content: '请检查这个项目\n\n第二段' },
        { type: 'reasoning', id: 'r1' },
        { type: 'agentMessage', id: 'a1', phase: 'commentary', text: '我先查看文件。' },
        { type: 'commandExecution', id: 'c1', command: 'ls' },
        { type: 'agentMessage', id: 'a2', phase: 'final_answer', text: '检查完成。\n\n- 项目正常\n- 可以合并' },
      ] },
      { id: 't2', items: [
        { type: 'userMessage', id: 'u2', content: [{ type: 'text', text: '谢谢' }, { type: 'image', path: 'x.png' }] },
        { type: 'agentMessage', id: 'a3', text: '不客气。' },
      ] },
      { id: 't3', items: [{ type: 'reasoning', id: 'r2' }, { type: 'userMessage', id: 'u3', content: '   ' }] },
    ],
  }
  assert.equal(
    api.threadCopyMarkdown(thread),
    '# 导出 格式测试\n\n> 请检查这个项目\n>\n> 第二段\n\n检查完成。\n\n- 项目正常\n- 可以合并\n\n> 谢谢\n\n不客气。\n',
  )
})

test('threadCopyMarkdown: prefers final_answer and falls back to the last non-empty agent text', () => {
  const thread = {
    name: '',
    preview: '预览标题\n换行',
    turns: [
      { id: 't1', items: [
        { type: 'userMessage', content: '第一问' },
        { type: 'agentMessage', phase: 'final_answer', text: '  最终答案  ' },
        { type: 'agentMessage', phase: 'commentary', text: '最后的过程说明' },
      ] },
      { id: 't2', items: [
        { type: 'userMessage', content: [{ type: 'text', text: '第二问' }] },
        { type: 'agentMessage', text: '第一段回复' },
        { type: 'agentMessage', phase: 'commentary', text: '  ' },
        { type: 'agentMessage', text: '最后非空回复' },
      ] },
      { id: 't3', items: [
        { type: 'userMessage', content: '多用户一' },
        { type: 'userMessage', content: [{ type: 'text', text: '多用户二' }] },
        { type: 'agentMessage', phase: 'final_answer', text: '答复' },
      ] },
    ],
  }
  assert.equal(
    api.threadCopyMarkdown(thread),
    '# 预览标题 换行\n\n> 第一问\n\n最终答案\n\n> 第二问\n\n最后非空回复\n\n> 多用户一\n\n> 多用户二\n\n答复\n',
  )
})

test('threadCopyMarkdown: strips synthetic attachment prompts and exports visible user text only', () => {
  const filePrompt = '请查看所附文件。\n\nAttached files are available locally at these paths:\n- report.pdf: D:/tmp/report.pdf'
  const thread = {
    name: '附件会话',
    turns: [
      { id: 't1', items: [
        { type: 'userMessage', content: [{ type: 'text', text: '请检查附件\n\nAttached files are available locally at these paths:\n- notes.txt: D:/tmp/notes.txt' }] },
        { type: 'agentMessage', text: '已收到附件。' },
      ] },
      { id: 't2', items: [
        { type: 'userMessage', content: filePrompt },
        { type: 'agentMessage', text: '文件内容正常。' },
      ] },
      { id: 't3', items: [
        { type: 'userMessage', content: [{ type: 'localImage', path: 'D:/tmp/photo.png' }, { type: 'text', text: '请查看所附图片。' }] },
        { type: 'agentMessage', text: '图片已查看。' },
      ] },
    ],
  }
  assert.equal(api.threadCopyMarkdown(thread), '# 附件会话\n\n> 请检查附件\n\n已收到附件。\n\n文件内容正常。\n\n图片已查看。\n')
})

test('threadCopyMarkdown: returns empty for invalid or textless threads, falls back title and does not mutate input', () => {
  assert.equal(api.threadCopyMarkdown(null), '')
  assert.equal(api.threadCopyMarkdown(undefined), '')
  assert.equal(api.threadCopyMarkdown('text'), '')
  assert.equal(api.threadCopyMarkdown({ name: '空会话', turns: [] }), '')
  assert.equal(api.threadCopyMarkdown({ name: '仅工具', turns: [{ items: [{ type: 'reasoning' }, { type: 'commandExecution', command: 'ls' }] }] }), '')
  assert.equal(api.threadCopyMarkdown({ turns: [{ id: 't1', items: [{ type: 'userMessage', content: '你好' }] }] }), '# 未命名对话\n\n> 你好\n')
  assert.equal(
    api.threadCopyMarkdown({
      name: '无效回合并存',
      turns: [
        null,
        'x',
        { id: 't1', items: null },
        { id: 't2', items: [null, 'x', { type: 'userMessage', content: 42 }, { type: 'agentMessage', text: null }] },
        { id: 't3', items: [{ type: 'userMessage', content: '有效' }, { type: 'agentMessage', text: '回复' }] },
      ],
    }),
    '# 无效回合并存\n\n> 有效\n\n回复\n',
  )
  const crlf = {
    name: '换行',
    turns: [{ items: [
      { type: 'userMessage', content: '第一行\r\n\r\n第二行' },
      { type: 'agentMessage', text: '完成' },
    ] }],
  }
  assert.equal(api.threadCopyMarkdown(crlf), '# 换行\n\n> 第一行\n>\n> 第二行\n\n完成\n')
  const sample = {
    name: '保留',
    preview: '预览',
    turns: [{ id: 't1', items: [
      { type: 'userMessage', content: '原始内容\n第二行' },
      { type: 'agentMessage', text: '回复' },
    ] }],
  }
  const before = JSON.parse(JSON.stringify(sample))
  assert.equal(api.threadCopyMarkdown(sample), '# 保留\n\n> 原始内容\n> 第二行\n\n回复\n')
  assert.deepEqual(sample, before)
})

test('threadMarkdownFilename: sanitizes unsafe filename characters, reserved names and length', () => {
  assert.equal(api.threadMarkdownFilename('导出/下载测试?'), '导出 下载测试.md')
  assert.equal(api.threadMarkdownFilename('  年度  总结: Q3?  '), '年度 总结 Q3.md')
  assert.equal(api.threadMarkdownFilename('a\\b|c<d>e"f*g/h:i.j'), 'a b c d e f g h i.j.md')
  assert.equal(api.threadMarkdownFilename('a\nb\tc\u0000d'), 'a b c d.md')
  assert.equal(api.threadMarkdownFilename('report...   '), 'report.md')
  assert.equal(api.threadMarkdownFilename('   '), '未命名对话.md')
  assert.equal(api.threadMarkdownFilename('///'), '未命名对话.md')
  assert.equal(api.threadMarkdownFilename(null), '未命名对话.md')
  assert.equal(api.threadMarkdownFilename(42), '未命名对话.md')
  assert.equal(api.threadMarkdownFilename('CON'), '_CON.md')
  assert.equal(api.threadMarkdownFilename('con.txt'), '_con.txt.md')
  assert.equal(api.threadMarkdownFilename('Com1'), '_Com1.md')
  assert.equal(api.threadMarkdownFilename('LPT9.log'), '_LPT9.log.md')
  assert.equal(api.threadMarkdownFilename('console'), 'console.md')
  assert.equal(api.threadMarkdownFilename('a'.repeat(85)), `${'a'.repeat(80)}.md`)
  assert.equal(api.threadMarkdownFilename('😀'.repeat(82)), `${'😀'.repeat(80)}.md`)
  assert.equal(api.threadMarkdownFilename(`${'a'.repeat(79)}...`), `${'a'.repeat(79)}.md`)
  assert.equal(api.threadMarkdownFilename(`${'a'.repeat(79)}.b`), `${'a'.repeat(79)}.md`)
  assert.equal(api.threadMarkdownFilename(`${'a'.repeat(79)} b`), `${'a'.repeat(79)}.md`)
  assert.equal(api.threadMarkdownFilename(`${'.'.repeat(80)}x`), '未命名对话.md')
  assert.equal(api.threadMarkdownFilename('CON.'), '_CON.md')
  assert.equal(api.threadMarkdownFilename('con '), '_con.md')
  assert.equal(api.threadMarkdownFilename('保留中文 与空格'), '保留中文 与空格.md')
})

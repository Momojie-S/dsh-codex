/**
 * dsh-codex — Web client half (bundle body).
 *
 * Registers:
 *  - sidebar.panellist icon 「Codex」 (id `codex`)
 *  - main keyed slot `codex`: an independent Codex Web page that talks to the Host bridge at
 *    /api/plugin-codex (which forwards to the standalone Codex app-server over WebSocket).
 *
 * All conversation state and history belong to Codex. The visual language copies DSH Web:
 * same theme tokens, typography, spacing, user bubble / assistant markdown / composer card.
 * No Harness Client package is imported; React arrives through the loader's require().
 */

const react = require('react')
const { createElement: h, useState, useEffect, useRef, useCallback, useMemo, Component } = react

const API = '/api/plugin-codex'
const inject = ['slots']

const CSS = `
.cdx-root { display:flex; position:relative; height:100%; min-height:0; width:100%; background:var(--dsw-alias-bg-base,#fff); color:var(--dsw-alias-label-primary,#0f1115); font-family:inherit; font-size:14px; line-height:1.5; overflow:hidden; }
.cdx-root * { box-sizing:border-box; }
.cdx-root button, .cdx-root input, .cdx-root select, .cdx-root textarea { font-family:inherit; }

/* ---------------- inner thread list ---------------- */
.cdx-side { width:264px; flex:none; display:flex; flex-direction:column; min-height:0; background:var(--dsw-specific-sidebar-fill,var(--dsw-alias-bg-layer-1,#f9fafb)); border-right:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04)); }
.cdx-side-head { flex:none; padding:14px 12px 8px; }
.cdx-brand-row { display:flex; align-items:center; justify-content:space-between; padding:0 4px 10px; }
.cdx-brand { display:flex; align-items:center; gap:7px; font-size:15px; font-weight:600; letter-spacing:.1px; color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-icon-btn { display:inline-flex; align-items:center; justify-content:center; width:28px; height:28px; padding:0; border:none; border-radius:8px; background:transparent; color:var(--dsw-alias-label-tertiary,#81858c); cursor:pointer; }
.cdx-icon-btn:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-new-btn { display:flex; align-items:center; justify-content:center; gap:8px; width:100%; height:38px; padding:8px 12px; border-radius:12px; border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-primary,#0f1115); font-size:14px; line-height:22px; cursor:pointer; transition:background .12s ease; }
.cdx-new-btn:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); }
.cdx-status-line { display:flex; align-items:center; gap:6px; padding:10px 6px 2px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-dot { width:7px; height:7px; border-radius:50%; background:var(--dsw-alias-state-idle-primary,#81858c); flex:none; }
.cdx-dot.ok { background:var(--dsw-alias-state-success-primary,#22a06b); }
.cdx-dot.wait { background:var(--dsw-alias-state-warn-primary,#d89b1f); }
.cdx-dot.bad { background:var(--dsw-alias-state-error-primary,#d64545); }
.cdx-list { flex:1; min-height:0; overflow-y:auto; padding:4px 8px 12px; scrollbar-width:thin; }
.cdx-group { margin:10px 8px 4px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-thread { display:flex; align-items:center; gap:8px; width:100%; padding:7px 10px; border:none; border-radius:12px; background:transparent; color:var(--dsw-alias-label-primary,#0f1115); text-align:left; cursor:pointer; font-size:13.5px; line-height:20px; }
.cdx-thread:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); }
.cdx-thread.selected { background:rgba(38,49,72,.06); }
.cdx-thread-main { flex:1; min-width:0; display:flex; flex-direction:column; gap:1px; }
.cdx-thread-title { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cdx-thread-meta { display:flex; align-items:center; gap:6px; font-size:11.5px; line-height:16px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-thread-time { flex:none; font-size:11.5px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-list-empty { padding:24px 10px; text-align:center; font-size:12px; color:var(--dsw-alias-label-tertiary,#81858c); line-height:1.7; }
.cdx-side-foot { flex:none; padding:10px 16px 12px; border-top:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04)); font-size:11.5px; line-height:16px; color:var(--dsw-alias-label-tertiary,#81858c); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }

/* ---------------- main column ---------------- */
.cdx-main { flex:1; min-width:0; min-height:0; display:flex; flex-direction:column; background:var(--dsw-alias-bg-base,#fff); }
.cdx-header { flex:none; padding:10px 28px 0 20px; display:flex; flex-direction:column; }
.cdx-title-row { display:flex; align-items:center; justify-content:space-between; gap:16px; min-height:30px; }
.cdx-title-cluster { display:flex; align-items:center; gap:10px; min-width:0; }
.cdx-title { font-size:14px; line-height:20px; font-weight:500; color:var(--dsw-alias-label-primary,#0f1115); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cdx-model-badge { flex:none; font-size:11.5px; line-height:18px; padding:1px 8px; border-radius:999px; color:var(--dsw-alias-label-secondary,#61666b); background:var(--dsw-alias-bg-module-platform,#f5f6f7); border:0.5px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04)); }
.cdx-header-right { flex:none; display:flex; align-items:center; gap:8px; }
.cdx-conn { display:inline-flex; align-items:center; gap:6px; font-size:12px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-tabs { display:flex; align-items:center; gap:32px; margin-top:10px; padding-left:8px; height:25px; }
.cdx-tab { position:relative; padding:10px 10px 9px; margin:-10px -10px 0; border:none; background:transparent; font-size:13px; line-height:16px; color:var(--dsw-alias-label-secondary,#61666b); cursor:default; }
.cdx-tab.active { color:var(--dsw-alias-state-business-primary,#4176e6); }

/* ---------------- messages ---------------- */
.cdx-scroll { flex:1; min-height:0; overflow-y:auto; padding:16px 32px 12px; scrollbar-width:thin; }
.cdx-column { max-width:1760px; width:100%; margin:0 auto; padding-bottom:12px; }
.cdx-loading { padding:48px 0; text-align:center; font-size:13px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-welcome { display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; padding:16vh 20px 40px; color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-welcome-mark { margin-bottom:14px; color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-welcome-title { font-size:22px; line-height:30px; font-weight:600; letter-spacing:.2px; margin-bottom:6px; }
.cdx-welcome-sub { font-size:13px; line-height:22px; color:var(--dsw-alias-label-tertiary,#81858c); max-width:460px; }
.cdx-msg-user { display:flex; justify-content:flex-end; margin-top:8px; }
.cdx-bubble { max-width:72%; padding:10px 16px; border-radius:20px; background:var(--cdx-user-bubble,#edf3fe); color:var(--dsw-alias-label-primary,#0f1115); font-size:var(--dsh-content-font-size,14px); line-height:22px; white-space:pre-wrap; overflow-wrap:anywhere; }
.cdx-msg-assistant { margin-top:16px; display:flex; flex-direction:column; gap:10px; font-size:var(--dsh-content-font-size,14px); line-height:24px; color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-msg-error { margin-top:12px; padding:10px 14px; border-radius:12px; border:0.5px solid var(--dsw-alias-state-error-primary,#d64545); background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#d64545) 6%, transparent); color:var(--dsw-alias-state-error-primary,#d64545); font-size:13px; line-height:20px; white-space:pre-wrap; overflow-wrap:anywhere; }
.cdx-turn-note { margin-top:8px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary,#81858c); }

/* markdown */
.cdx-md { font-size:var(--dsh-content-font-size,14px); line-height:24px; overflow-wrap:anywhere; }
.cdx-md p { margin:0 0 14px; white-space:pre-wrap; }
.cdx-md p:last-child { margin-bottom:0; }
.cdx-md h1, .cdx-md h2, .cdx-md h3, .cdx-md h4 { margin:18px 0 8px; font-weight:600; line-height:1.4; }
.cdx-md h1 { font-size:20px; } .cdx-md h2 { font-size:17px; } .cdx-md h3 { font-size:15px; } .cdx-md h4 { font-size:14px; }
.cdx-md h1:first-child, .cdx-md h2:first-child, .cdx-md h3:first-child { margin-top:0; }
.cdx-md ul, .cdx-md ol { margin:6px 0 14px; padding-left:22px; }
.cdx-md li { margin:3px 0; }
.cdx-md a { color:var(--dsw-alias-state-business-primary,#4176e6); text-decoration:none; }
.cdx-md a:hover { text-decoration:underline; }
.cdx-md strong { font-weight:600; }
.cdx-inline-code { font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace; font-size:12.5px; padding:1px 5px; border-radius:5px; background:var(--dsw-alias-bg-module-platform,#f5f6f7); border:0.5px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04)); }
.cdx-code-block { margin:8px 0 14px; border-radius:12px; border:0.5px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04)); background:var(--dsw-alias-bg-module-platform,#f5f6f7); overflow:hidden; }
.cdx-code-lang { padding:5px 12px 0; font-size:11px; line-height:16px; color:var(--dsw-alias-label-tertiary,#81858c); font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; }
.cdx-code-block pre { margin:0; padding:10px 14px 12px; overflow-x:auto; font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace; font-size:var(--dsh-code-font-size,12px); line-height:1.65; color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-code-block pre code { font-family:inherit; background:none; border:none; padding:0; }

/* tool cards */
.cdx-tool-card { border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); background:var(--dsw-alias-bg-layer-1,#fff); border-radius:14px; padding:9px 12px; font-size:13px; line-height:20px; color:var(--dsw-alias-label-primary,#0f1115); box-shadow:0 1px 2px rgba(0,0,0,.02); }
.cdx-tool-head { display:flex; align-items:center; gap:8px; cursor:pointer; user-select:none; min-width:0; }
.cdx-tool-chevron { flex:none; display:inline-flex; color:var(--dsw-alias-label-tertiary,#81858c); transition:transform .12s ease; }
.cdx-tool-chevron.open { transform:rotate(90deg); }
.cdx-tool-icon { flex:none; display:inline-flex; align-items:center; justify-content:center; width:22px; height:22px; border-radius:7px; background:var(--dsw-alias-bg-module-platform,#f5f6f7); color:var(--dsw-alias-label-secondary,#61666b); }
.cdx-tool-title { flex:none; font-weight:500; color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-tool-sub { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--dsw-alias-label-tertiary,#81858c); font-size:12px; }
.cdx-tool-badge { flex:none; font-size:11px; line-height:16px; padding:0 7px; border-radius:999px; background:var(--dsw-alias-bg-module-platform,#f5f6f7); color:var(--dsw-alias-label-secondary,#61666b); }
.cdx-tool-badge.done { color:var(--dsw-alias-state-success-primary,#22a06b); }
.cdx-tool-badge.fail { color:var(--dsw-alias-state-error-primary,#d64545); }
.cdx-tool-body { margin-top:8px; display:flex; flex-direction:column; gap:6px; }
.cdx-tool-meta { font-size:11.5px; color:var(--dsw-alias-label-tertiary,#81858c); overflow-wrap:anywhere; }
.cdx-pre { margin:0; padding:8px 10px; border-radius:9px; background:var(--dsw-alias-bg-module-platform,#f5f6f7); border:0.5px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04)); font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace; font-size:var(--dsh-code-font-size,12px); line-height:1.6; white-space:pre-wrap; overflow-wrap:anywhere; max-height:360px; overflow-y:auto; color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-pre.cmd { background:transparent; border:none; padding:0; }
.cdx-file-row { display:flex; align-items:center; gap:8px; font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:12px; line-height:18px; }
.cdx-file-kind { flex:none; font-size:11px; padding:0 6px; border-radius:5px; background:var(--dsw-alias-bg-module-platform,#f5f6f7); color:var(--dsw-alias-label-secondary,#61666b); }
.cdx-reasoning-text { font-size:13px; line-height:22px; color:var(--dsw-alias-label-secondary,#61666b); white-space:pre-wrap; overflow-wrap:anywhere; }

/* approvals */
.cdx-approvals { display:flex; flex-direction:column; gap:8px; margin-bottom:10px; }
.cdx-approval { border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); background:var(--dsw-alias-bg-layer-1,#fff); border-radius:16px; padding:12px 14px; box-shadow:0 4px 16px rgba(0,0,0,.04); }
.cdx-approval-title { display:flex; align-items:center; gap:8px; font-size:13.5px; font-weight:600; line-height:20px; margin-bottom:6px; }
.cdx-approval-text { font-size:13px; line-height:20px; color:var(--dsw-alias-label-secondary,#61666b); white-space:pre-wrap; overflow-wrap:anywhere; margin-bottom:8px; }
.cdx-approval-actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:10px; }
.cdx-btn { appearance:none; height:32px; padding:0 14px; border-radius:10px; border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-primary,#0f1115); font-size:13px; line-height:20px; cursor:pointer; }
.cdx-btn:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); }
.cdx-btn.primary { background:var(--dsw-alias-label-primary,#0f1115); color:var(--dsw-alias-bg-base,#fff); border-color:transparent; }
.cdx-btn.primary:hover { opacity:.88; }
.cdx-btn.danger { color:var(--dsw-alias-state-error-primary,#d64545); }
.cdx-btn:disabled { opacity:.45; cursor:default; }

/* composer */
.cdx-composer-wrap { flex:none; padding:0 16px 6px; background:var(--dsw-alias-bg-base,#fff); }
.cdx-composer-column { max-width:1794px; margin:0 auto; width:100%; }
.cdx-alert { display:flex; align-items:flex-start; gap:8px; margin-bottom:8px; padding:9px 12px; border-radius:12px; border:0.5px solid var(--dsw-alias-state-error-primary,#d64545); background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#d64545) 6%, transparent); color:var(--dsw-alias-state-error-primary,#d64545); font-size:12.5px; line-height:19px; overflow-wrap:anywhere; }
.cdx-alert-text { flex:1; min-width:0; white-space:pre-wrap; }
.cdx-alert-close { flex:none; border:none; background:transparent; color:inherit; cursor:pointer; padding:0 2px; font-size:15px; line-height:19px; }
.cdx-composer { display:flex; flex-direction:column; min-height:98px; padding:8px 0 0; border-radius:28px; background:var(--dsw-alias-bg-layer-1,#fff); box-shadow:0 0 0 0.5px rgba(0,0,0,.1),0 4px 16px rgba(0,0,0,.03),0 0 24px rgba(0,0,0,.03); }
.cdx-textarea { width:100%; min-height:36px; max-height:200px; margin:0; padding:4px 20px 0; border:none; outline:none; resize:none; background:transparent; color:var(--dsw-alias-label-primary,#0f1115); font-size:var(--dsh-content-font-size,14px); line-height:24px; overflow-y:auto; }
.cdx-textarea::placeholder { color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-composer-bar { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:6px 14px 10px 18px; }
.cdx-composer-meta { display:flex; align-items:center; gap:8px; min-width:0; flex:1; }
.cdx-select { height:28px; max-width:180px; padding:0 8px; border-radius:10px; border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); background:transparent; color:var(--dsw-alias-label-secondary,#61666b); font-size:12px; line-height:18px; cursor:pointer; outline:none; }
.cdx-select:focus-visible { border-color:var(--dsw-alias-state-business-primary,#4176e6); }
.cdx-cwd-input { height:28px; flex:1; min-width:120px; max-width:360px; padding:0 10px; border-radius:10px; border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); background:transparent; color:var(--dsw-alias-label-secondary,#61666b); font-size:12px; line-height:18px; outline:none; }
.cdx-cwd-input:focus-visible { border-color:var(--dsw-alias-state-business-primary,#4176e6); }
.cdx-chip { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-send { flex:none; width:34px; height:34px; display:inline-flex; align-items:center; justify-content:center; padding:0; border:none; border-radius:50%; background:var(--dsw-alias-label-primary,#0f1115); color:var(--dsw-alias-bg-base,#fff); cursor:pointer; transition:opacity .12s ease; }
.cdx-send:hover { opacity:.86; }
.cdx-send:disabled { opacity:.28; cursor:default; }
.cdx-send.stop { background:var(--dsw-alias-label-primary,#0f1115); }
.cdx-composer-foot { display:flex; justify-content:center; padding-top:6px; font-size:11px; line-height:16px; color:var(--dsw-alias-label-tertiary,#81858c); }

@media (max-width: 900px) {
  .cdx-side { width:200px; }
  .cdx-scroll { padding:12px 16px 8px; }
}
`

// ---------------------------------------------------------------- helpers

function asRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null
}

async function rpc(method, params) {
  const response = await fetch(`${API}/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ method, params: params || {} }),
  })
  let body = null
  try { body = await response.json() } catch { /* 非 JSON 响应 */ }
  if (!response.ok) {
    const text = body && typeof body.error === 'string' ? body.error : `HTTP ${response.status}`
    throw new Error(text)
  }
  if (!body || body.ok !== true) {
    const err = body && body.error
    const message = typeof err === 'string' ? err : (err && typeof err.message === 'string' ? err.message : 'Codex 请求失败')
    throw new Error(message)
  }
  return body.result
}

async function postRespond(body) {
  const response = await fetch(`${API}/respond`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  let json = null
  try { json = await response.json() } catch { /* 忽略 */ }
  if (!response.ok || !json || json.ok !== true) {
    const message = json && typeof json.error === 'string' ? json.error : `HTTP ${response.status}`
    throw new Error(message)
  }
}

function formatRelative(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return ''
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - seconds)
  if (diff < 60) return '刚刚'
  if (diff < 3600) return `${Math.floor(diff / 60)}分钟`
  if (diff < 86400) return `${Math.floor(diff / 3600)}小时`
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)}天`
  return `${Math.floor(diff / (86400 * 30))}个月`
}

function groupThreads(threads) {
  const now = Math.floor(Date.now() / 1000)
  const groups = [
    { label: '今天', items: [] },
    { label: '昨天', items: [] },
    { label: '最近 7 天', items: [] },
    { label: '更早', items: [] },
  ]
  for (const thread of threads) {
    const ts = typeof thread.updatedAt === 'number' ? thread.updatedAt : 0
    const age = now - ts
    if (age < 86400) groups[0].items.push(thread)
    else if (age < 86400 * 2) groups[1].items.push(thread)
    else if (age < 86400 * 7) groups[2].items.push(thread)
    else groups[3].items.push(thread)
  }
  return groups.filter((group) => group.items.length > 0)
}

function threadTitle(thread) {
  if (!thread) return '新对话'
  const name = typeof thread.name === 'string' && thread.name.trim() !== '' ? thread.name.trim() : ''
  if (name !== '') return name
  const preview = typeof thread.preview === 'string' ? thread.preview.replace(/\s+/g, ' ').trim() : ''
  return preview !== '' ? preview.slice(0, 80) : '未命名对话'
}

function threadSummary(raw) {
  const thread = asRecord(raw) || {}
  const status = asRecord(thread.status)
  return {
    id: thread.id,
    name: thread.name ?? null,
    preview: typeof thread.preview === 'string' ? thread.preview : '',
    cwd: thread.cwd ?? '',
    model: thread.model ?? null,
    modelProvider: thread.modelProvider ?? null,
    createdAt: thread.createdAt ?? null,
    updatedAt: thread.updatedAt ?? null,
    status: status ? status.type || null : null,
  }
}

function normalizeThread(raw) {
  const thread = threadSummary(raw)
  return {
    ...thread,
    turns: Array.isArray(raw && raw.turns) ? raw.turns.map(normalizeTurn) : [],
  }
}

function normalizeTurn(raw) {
  const turn = asRecord(raw) || {}
  return {
    ...turn,
    items: Array.isArray(turn.items) ? turn.items : [],
  }
}

function upsertThreadSummary(list, raw) {
  const summary = threadSummary(raw)
  if (!summary.id) return list
  const without = list.filter((t) => t.id !== summary.id)
  const previous = list.find((t) => t.id === summary.id)
  if (previous) {
    for (const key of Object.keys(summary)) {
      if (summary[key] === null || summary[key] === undefined || summary[key] === '') {
        if (previous[key] !== undefined) summary[key] = previous[key]
      }
    }
  }
  return [summary, ...without].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
}

function updateTurn(thread, turnId, updater) {
  if (!thread) return thread
  const turns = Array.isArray(thread.turns) ? thread.turns : []
  let changed = false
  let found = false
  const nextTurns = turns.map((turn) => {
    if (turn.id !== turnId) return turn
    found = true
    const next = updater(turn)
    if (next !== turn) changed = true
    return next
  })
  if (!found) {
    const shell = { id: turnId, status: 'inProgress', items: [] }
    const next = updater(shell)
    nextTurns.push(next)
    return { ...thread, turns: nextTurns }
  }
  return changed ? { ...thread, turns: nextTurns } : thread
}

function upsertTurn(thread, rawTurn) {
  if (!thread || !rawTurn || typeof rawTurn.id !== 'string') return thread
  const turns = Array.isArray(thread.turns) ? thread.turns : []
  const index = turns.findIndex((t) => t.id === rawTurn.id)
  if (index < 0) {
    return { ...thread, turns: [...turns, normalizeTurn(rawTurn)] }
  }
  const existing = turns[index]
  const incoming = normalizeTurn(rawTurn)
  // 通知里的 Turn.items 只携带本帧涉及的条目（turn/completed 只带最后一条 agentMessage），
  // 不能拿它覆盖本地已累积的条目；保留已有条目列表，仅在本地还没有时采用通知带来的条目。
  const existingItems = Array.isArray(existing.items) ? existing.items : []
  const merged = { ...existing, ...incoming, items: existingItems.length > 0 ? existingItems : incoming.items }
  const next = turns.slice()
  next[index] = merged
  return { ...thread, turns: next }
}

function updateItem(thread, turnId, itemId, updater) {
  if (!thread) return thread
  return updateTurn(thread, turnId, (turn) => {
    const items = Array.isArray(turn.items) ? turn.items : []
    const index = items.findIndex((item) => item && item.id === itemId)
    if (index < 0) return turn
    const existing = items[index]
    const nextItem = updater(existing)
    if (nextItem === existing) return turn
    const nextItems = items.slice()
    nextItems[index] = nextItem
    return { ...turn, items: nextItems }
  })
}

function mergeItem(thread, turnId, rawItem, liveUpdater) {
  if (!thread || !rawItem || typeof rawItem.id !== 'string') return thread
  const itemId = rawItem.id
  return updateTurn(thread, turnId, (turn) => {
    const items = Array.isArray(turn.items) ? turn.items : []
    const index = items.findIndex((item) => item && item.id === itemId)
    const nextItems = items.slice()
    if (index < 0) {
      nextItems.push(asRecord(rawItem))
    } else {
      const existing = items[index]
      nextItems[index] = liveUpdater(existing)
    }
    return { ...turn, items: nextItems }
  })
}

// ---------------------------------------------------------------- markdown

function renderInline(text, keyPrefix) {
  if (typeof text !== 'string' || text === '') return null
  const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:\/\/[^)\s]+\))/g
  const nodes = []
  let lastIndex = 0
  let match
  let n = 0
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index))
    const token = match[0]
    if (token.startsWith('`')) {
      nodes.push(h('code', { key: `${keyPrefix}-c${n}`, className: 'cdx-inline-code' }, token.slice(1, -1)))
    } else if (token.startsWith('**')) {
      nodes.push(h('strong', { key: `${keyPrefix}-b${n}` }, token.slice(2, -2)))
    } else {
      const linkMatch = /^\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(token)
      if (linkMatch) {
        nodes.push(h('a', { key: `${keyPrefix}-a${n}`, href: linkMatch[2], target: '_blank', rel: 'noopener noreferrer' }, linkMatch[1]))
      } else {
        nodes.push(token)
      }
    }
    lastIndex = pattern.lastIndex
    n++
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex))
  return nodes
}

function Markdown({ text }) {
  const blocks = useMemo(() => {
    const source = typeof text === 'string' ? text.replace(/\r\n/g, '\n') : ''
    const lines = source.split('\n')
    const result = []
    let i = 0
    let key = 0
    const isBlockStart = (line) => /^\s*```/.test(line) || /^#{1,6}\s+/.test(line) || /^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)
    while (i < lines.length) {
      const line = lines[i]
      if (/^\s*```/.test(line)) {
        const lang = line.replace(/^\s*```/, '').trim()
        const codeLines = []
        i++
        while (i < lines.length && !/^\s*```/.test(lines[i])) { codeLines.push(lines[i]); i++ }
        if (i < lines.length) i++
        result.push({ type: 'code', lang, text: codeLines.join('\n'), key: key++ })
        continue
      }
      if (/^\s*$/.test(line)) { i++; continue }
      const heading = /^(#{1,6})\s+(.*)$/.exec(line)
      if (heading) {
        result.push({ type: 'heading', level: Math.min(4, heading[1].length), text: heading[2], key: key++ })
        i++
        continue
      }
      if (/^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
        const ordered = /^\s*\d+\.\s+/.test(line)
        const items = []
        while (i < lines.length) {
          const m = ordered ? /^\s*\d+\.\s+(.*)$/.exec(lines[i]) : /^\s*[-*]\s+(.*)$/.exec(lines[i])
          if (!m) break
          items.push(m[1])
          i++
        }
        result.push({ type: ordered ? 'ol' : 'ul', items, key: key++ })
        continue
      }
      const paragraph = [line]
      i++
      while (i < lines.length && !/^\s*$/.test(lines[i]) && !isBlockStart(lines[i])) { paragraph.push(lines[i]); i++ }
      result.push({ type: 'p', text: paragraph.join('\n'), key: key++ })
    }
    return result
  }, [text])

  if (typeof text !== 'string' || text === '') return null
  return h('div', { className: 'cdx-md' }, blocks.map((block) => {
    if (block.type === 'code') {
      return h('div', { className: 'cdx-code-block', key: block.key },
        block.lang ? h('div', { className: 'cdx-code-lang' }, block.lang) : null,
        h('pre', null, h('code', null, block.text)))
    }
    if (block.type === 'heading') {
      return h(`h${block.level}`, { key: block.key }, renderInline(block.text, `h${block.key}`))
    }
    if (block.type === 'ul' || block.type === 'ol') {
      return h(block.type, { key: block.key }, block.items.map((item, index) => h('li', { key: index }, renderInline(item, `l${block.key}-${index}`))))
    }
    return h('p', { key: block.key }, renderInline(block.text, `p${block.key}`))
  }))
}

// ---------------------------------------------------------------- icons

function Svg({ size = 16, children, className, ...rest }) {
  return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true, className, ...rest }, children)
}

function CodexMark({ size = 24 }) {
  return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
    h('rect', { x: 2.5, y: 3.5, width: 19, height: 17, rx: 5, stroke: 'currentColor', strokeWidth: 1.5 }),
    h('path', { d: 'M7.6 9.2l2.9 2.8-2.9 2.8', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }),
    h('path', { d: 'M12.6 15h4', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' }))
}

function IconPlus() {
  return h(Svg, { size: 16 }, h('path', { d: 'M12 5v14M5 12h14', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' }))
}
function IconRefresh() {
  return h(Svg, { size: 15 }, h('path', { d: 'M20 11a8 8 0 10-2.34 5.66M20 5v6h-6', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }))
}
function IconChevron({ open }) {
  return h('span', { className: `cdx-tool-chevron${open ? ' open' : ''}` }, h(Svg, { size: 14 }, h('path', { d: 'M9 6l6 6-6 6', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' })))
}
function IconTerminal() {
  return h(Svg, { size: 14 }, h('path', { d: 'M5 8l4 4-4 4M12 16h7', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }))
}
function IconFile() {
  return h(Svg, { size: 14 }, h('path', { d: 'M6 3h8l4 4v14H6V3zm8 0v4h4', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round' }))
}
function IconThinking() {
  return h(Svg, { size: 14 }, h('circle', { cx: 12, cy: 12, r: 8, stroke: 'currentColor', strokeWidth: 1.6 }), h('path', { d: 'M12 8v4l2.6 1.6', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }))
}
function IconTool() {
  return h(Svg, { size: 14 }, h('path', { d: 'M14.7 6.3a4 4 0 01-5 5L6 15l3 3 3.7-3.7a4 4 0 015-5l-2.1 2.1-1.2-1.2 2.1-2.1z', stroke: 'currentColor', strokeWidth: 1.5, strokeLinejoin: 'round' }))
}
function IconSend() {
  return h(Svg, { size: 18 }, h('path', { d: 'M12 19V5M6 11l6-6 6 6', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }))
}
function IconStop() {
  return h(Svg, { size: 14 }, h('rect', { x: 5, y: 5, width: 14, height: 14, rx: 2.5, fill: 'currentColor' }))
}

// ---------------------------------------------------------------- collapsible tool card

function ToolCard({ icon, title, sub, badge, badgeClass, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen)
  return h('div', { className: 'cdx-tool-card' },
    h('div', { className: 'cdx-tool-head', role: 'button', tabIndex: 0, 'aria-expanded': open,
      onClick: () => setOpen(!open),
      onKeyDown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOpen(!open) } } },
      h(IconChevron, { open }),
      h('span', { className: 'cdx-tool-icon' }, icon),
      h('span', { className: 'cdx-tool-title' }, title),
      sub ? h('span', { className: 'cdx-tool-sub' }, sub) : h('span', { className: 'cdx-tool-sub' }),
      badge ? h('span', { className: `cdx-tool-badge${badgeClass ? ' ' + badgeClass : ''}` }, badge) : null),
    open ? h('div', { className: 'cdx-tool-body' }, children) : null)
}

function badgeForStatus(status) {
  if (status === 'completed') return ['完成', 'done']
  if (status === 'failed' || status === 'declined' || status === 'systemError') return ['失败', 'fail']
  if (status === 'inProgress') return ['进行中', '']
  return [String(status || ''), '']
}

// ---------------------------------------------------------------- item rendering

function joinTextParts(value) {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return ''
  return value.map((part) => {
    const rec = asRecord(part)
    return rec && typeof rec.text === 'string' ? rec.text : ''
  }).filter((t) => t !== '').join('\n')
}

function renderItem(item, key) {
  if (!item || typeof item !== 'object') return null
  switch (item.type) {
    case 'userMessage': {
      const text = joinTextParts(item.content)
      return h('div', { className: 'cdx-msg-user', key }, h('div', { className: 'cdx-bubble' }, text))
    }
    case 'agentMessage':
      return h('div', { className: 'cdx-msg-assistant', key }, h(Markdown, { text: typeof item.text === 'string' ? item.text : '' }))
    case 'reasoning': {
      const summaryFinal = joinTextParts(item.summary)
      const contentFinal = joinTextParts(item.content)
      const summaryLive = Array.isArray(item.liveSummary) ? item.liveSummary.join('\n') : ''
      const summary = summaryFinal || summaryLive
      const content = contentFinal || (typeof item.liveText === 'string' ? item.liveText : '')
      const preview = (summary || content || '').replace(/\s+/g, ' ').slice(0, 90)
      return h(ToolCard, { key, icon: h(IconThinking), title: '思考', sub: preview, defaultOpen: false },
        summary ? h('div', { className: 'cdx-reasoning-text' }, summary) : null,
        content && content !== summary ? h('div', { className: 'cdx-reasoning-text' }, content) : null)
    }
    case 'commandExecution': {
      const [label, cls] = badgeForStatus(item.status)
      const output = typeof item.aggregatedOutput === 'string' ? item.aggregatedOutput : ''
      const command = typeof item.command === 'string' ? item.command : ''
      return h(ToolCard, { key, icon: h(IconTerminal), title: '命令', sub: command || '执行中…', badge: label, badgeClass: cls, defaultOpen: item.status === 'inProgress' || item.status === 'failed' },
        h('pre', { className: 'cdx-pre cmd' }, `$ ${command}`),
        output ? h('pre', { className: 'cdx-pre' }, output) : null,
        h('div', { className: 'cdx-tool-meta' }, [item.cwd ? `目录 ${item.cwd}` : '', item.exitCode !== undefined && item.exitCode !== null ? `退出码 ${item.exitCode}` : ''].filter(Boolean).join(' · ')))
    }
    case 'fileChange': {
      const [label, cls] = badgeForStatus(item.status)
      const changes = Array.isArray(item.changes) ? item.changes : []
      const paths = changes.map((c) => c && c.path).filter(Boolean)
      return h(ToolCard, { key, icon: h(IconFile), title: '文件更改', sub: paths.join('  ·  '), badge: label, badgeClass: cls, defaultOpen: false },
        changes.map((change, index) => {
          const kind = asRecord(change && change.kind)
          const kindLabel = kind ? (kind.type || Object.keys(kind)[0] || '') : ''
          return h('div', { key: index },
            h('div', { className: 'cdx-file-row' }, h('span', { className: 'cdx-file-kind' }, kindLabel || 'edit'), h('span', null, change.path)),
            change && typeof change.diff === 'string' && change.diff !== '' ? h('pre', { className: 'cdx-pre' }, change.diff) : null)
        }),
        typeof item._output === 'string' && item._output !== '' ? h('pre', { className: 'cdx-pre' }, item._output) : null)
    }
    case 'mcpToolCall':
    case 'dynamicToolCall': {
      const [label, cls] = badgeForStatus(item.status)
      const name = item.type === 'mcpToolCall' ? `${item.server || ''}${item.tool ? ' / ' + item.tool : ''}` : (item.tool || item.namespace || '工具调用')
      const detail = item.error ? JSON.stringify(item.error, null, 2) : (item.result !== undefined ? JSON.stringify(item.result, null, 2) : '')
      return h(ToolCard, { key, icon: h(IconTool), title: '工具调用', sub: name, badge: label, badgeClass: cls, defaultOpen: false },
        detail ? h('pre', { className: 'cdx-pre' }, detail) : null)
    }
    case 'webSearch': {
      const action = asRecord(item.action)
      return h(ToolCard, { key, icon: h(IconTool), title: '网页搜索', sub: item.query || (action && action.query) || '', defaultOpen: false },
        item.results !== undefined ? h('pre', { className: 'cdx-pre' }, JSON.stringify(item.results, null, 2).slice(0, 4000)) : null)
    }
    case 'plan': {
      return h(ToolCard, { key, icon: h(IconTool), title: '计划', defaultOpen: true }, h(Markdown, { text: typeof item.text === 'string' ? item.text : '' }))
    }
    case 'contextCompaction':
      return h('div', { className: 'cdx-turn-note', key }, '上下文已压缩')
    case 'collabAgentToolCall':
    case 'subAgentActivity':
      return h(ToolCard, { key, icon: h(IconTool), title: '子任务', sub: item.tool || item.kind || item.agentPath || '', defaultOpen: false },
        h('pre', { className: 'cdx-pre' }, JSON.stringify(item, null, 2).slice(0, 3000)))
    case 'enteredReviewMode':
    case 'exitedReviewMode':
      return h('div', { className: 'cdx-turn-note', key }, item.type === 'enteredReviewMode' ? '进入代码审查' : '退出代码审查')
    default:
      return h(ToolCard, { key, icon: h(IconTool), title: item.type || '未知条目', defaultOpen: false },
        h('pre', { className: 'cdx-pre' }, JSON.stringify(item, null, 2).slice(0, 4000)))
  }
}

// ---------------------------------------------------------------- approvals

function approvalTitle(method) {
  switch (method) {
    case 'item/commandExecution/requestApproval': return 'Codex 请求执行命令'
    case 'item/fileChange/requestApproval': return 'Codex 请求修改文件'
    case 'item/permissions/requestApproval': return 'Codex 请求权限'
    case 'item/tool/requestUserInput': return 'Codex 想问你一个问题'
    default: return 'Codex 服务端请求'
  }
}

function ApprovalCard({ request, busy, onAnswer, onReject }) {
  const params = asRecord(request.params) || {}
  const method = request.method
  const isDecision = method === 'item/commandExecution/requestApproval' || method === 'item/fileChange/requestApproval'
  const detail = []
  if (method === 'item/commandExecution/requestApproval') {
    if (params.command) detail.push(`命令：${params.command}`)
    if (params.cwd) detail.push(`目录：${params.cwd}`)
    if (params.reason) detail.push(`原因：${params.reason}`)
  } else if (method === 'item/fileChange/requestApproval') {
    if (params.grantRoot) detail.push(`请求写入目录：${params.grantRoot}`)
    if (params.reason) detail.push(`原因：${params.reason}`)
  } else if (method === 'item/tool/requestUserInput') {
    const questions = Array.isArray(params.questions) ? params.questions : []
    for (const q of questions) {
      const qr = asRecord(q) || {}
      if (qr.question) detail.push(String(qr.question))
    }
  } else if (method === 'item/permissions/requestApproval') {
    if (params.reason) detail.push(`原因：${params.reason}`)
    detail.push(JSON.stringify(params.permissions || {}, null, 2))
  } else {
    detail.push(JSON.stringify(params, null, 2).slice(0, 1500))
  }
  const rejectAll = async () => { await onReject(request, 'dsh-codex 暂不支持在网页上回答这类请求，请到 Codex CLI 中处理。') }
  return h('div', { className: 'cdx-approval' },
    h('div', { className: 'cdx-approval-title' }, approvalTitle(method)),
    h('div', { className: 'cdx-approval-text' }, detail.join('\n')),
    h('div', { className: 'cdx-approval-actions' },
      isDecision ? [
        h('button', { key: 'accept', className: 'cdx-btn primary', disabled: busy, onClick: () => onAnswer(request, { decision: 'accept' }) }, '允许'),
        h('button', { key: 'session', className: 'cdx-btn', disabled: busy, onClick: () => onAnswer(request, { decision: 'acceptForSession' }) }, '本会话内允许'),
        h('button', { key: 'decline', className: 'cdx-btn danger', disabled: busy, onClick: () => onAnswer(request, { decision: 'decline' }) }, '拒绝'),
        h('button', { key: 'cancel', className: 'cdx-btn', disabled: busy, onClick: () => onAnswer(request, { decision: 'cancel' }) }, '中止回合'),
      ] : [
        h('button', { key: 'reject', className: 'cdx-btn', disabled: busy, onClick: rejectAll }, '拒绝并说明需在 CLI 处理'),
      ]))
}

// ---------------------------------------------------------------- page

function StatusLine({ status }) {
  if (!status) return h('span', { className: 'cdx-dot' })
  if (!status.url) return h('span', { className: 'cdx-dot bad' })
  if (status.connected) return h('span', { className: 'cdx-dot ok' })
  if (status.state === 'connecting') return h('span', { className: 'cdx-dot wait' })
  return h('span', { className: 'cdx-dot bad' })
}

function connectionText(status) {
  if (!status) return '正在读取状态…'
  if (!status.url) return '未配置 Codex 服务地址'
  if (status.connected) return 'Codex 服务端已连接'
  if (status.state === 'connecting') return '正在连接 Codex 服务端…'
  return 'Codex 服务端未连接'
}

function CodexPage() {
  const [status, setStatus] = useState(null)
  const statusRef = useRef(null)
  const [threads, setThreads] = useState([])
  const [models, setModels] = useState([])
  const [selectedId, setSelectedId] = useState(null)
  const selectedIdRef = useRef(null)
  const [activeThread, setActiveThread] = useState(null)
  const activeThreadRef = useRef(null)
  const [loadingThread, setLoadingThread] = useState(false)
  const [pending, setPending] = useState([])
  const [responding, setResponding] = useState(false)
  const [alert, setAlert] = useState('')
  const [listError, setListError] = useState('')
  const [draft, setDraft] = useState('')
  const [newCwd, setNewCwd] = useState('')
  const [selectedModel, setSelectedModel] = useState('')
  const [busy, setBusy] = useState(false)
  const selectedModelRef = useRef('')
  const draftRef = useRef('')
  const newCwdRef = useRef('')
  const scrollRef = useRef(null)
  const textareaRef = useRef(null)
  const forceScrollRef = useRef(true)
  const eventHandlerRef = useRef(null)

  useEffect(() => { activeThreadRef.current = activeThread }, [activeThread])
  useEffect(() => { selectedIdRef.current = selectedId }, [selectedId])
  useEffect(() => { selectedModelRef.current = selectedModel }, [selectedModel])
  useEffect(() => { draftRef.current = draft }, [draft])
  useEffect(() => { newCwdRef.current = newCwd }, [newCwd])

  const loadModels = useCallback(async () => {
    try {
      const result = await rpc('model/list', {})
      const data = Array.isArray(result && result.data) ? result.data : []
      setModels(data)
      if (selectedModelRef.current === '' && data.length > 0) {
        const preferred = data.find((m) => m && m.isDefault) || data[0]
        if (preferred && typeof preferred.id === 'string') {
          selectedModelRef.current = preferred.id
          setSelectedModel(preferred.id)
        }
      }
    } catch { /* 模型列表失败不阻塞对话 */ }
  }, [])

  const loadThreads = useCallback(async () => {
    try {
      const result = await rpc('thread/list', { limit: 100, sortKey: 'updated_at' })
      const data = Array.isArray(result && result.data) ? result.data : []
      setThreads(data.map(threadSummary).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)))
      setListError('')
    } catch (error) {
      setListError(error instanceof Error ? error.message : String(error))
    }
  }, [])

  const refreshActive = useCallback(async (id) => {
    if (!id) return
    try {
      const result = await rpc('thread/read', { threadId: id, includeTurns: true })
      const thread = result && result.thread
      if (thread && selectedIdRef.current === id) {
        setActiveThread(normalizeThread(thread))
      }
    } catch { /* 刷新失败保留现状 */ }
  }, [])

  const applyStatus = useCallback((next) => {
    const previous = statusRef.current
    // SSE 的 status 事件只带桥接状态；保留 /status 返回的 config/plugin 字段。
    const merged = next && next.config === undefined && previous && previous.config
      ? { ...previous, ...next, config: previous.config, plugin: next.plugin ?? previous.plugin }
      : next
    statusRef.current = merged
    setStatus(merged)
    if (merged && merged.connected && !(previous && previous.connected)) {
      void loadModels()
      void loadThreads()
      const id = selectedIdRef.current
      if (id) void refreshActive(id)
    }
  }, [loadModels, loadThreads, refreshActive])

  const refreshStatus = useCallback(async () => {
    try {
      const response = await fetch(`${API}/status`, { cache: 'no-store' })
      if (response.ok) applyStatus(await response.json())
    } catch { /* SSE 会负责后续状态 */ }
  }, [applyStatus])

  useEffect(() => { void refreshStatus() }, [refreshStatus])

  // initial cwd from config when status arrives
  useEffect(() => {
    if (status && status.config && typeof status.config.defaultCwd === 'string') {
      setNewCwd((prev) => (prev === '' ? status.config.defaultCwd : prev))
      newCwdRef.current = newCwdRef.current === '' ? status.config.defaultCwd : newCwdRef.current
    }
  }, [status])

  // SSE
  useEffect(() => {
    let source
    try { source = new EventSource(`${API}/events`) } catch { return () => {} }
    source.onmessage = (event) => {
      let payload
      try { payload = JSON.parse(event.data) } catch { return }
      if (eventHandlerRef.current) eventHandlerRef.current(payload)
    }
    source.onerror = () => { /* EventSource 自动重连；重连后 Host 会先发状态与挂起请求 */ }
    return () => { try { source.close() } catch { /* 忽略 */ } }
  }, [])

  const handleEvent = (payload) => {
    if (!payload || typeof payload !== 'object') return
    if (payload.type === 'status') {
      if (payload.status) applyStatus(payload.status)
      return
    }
    if (payload.type === 'server-requests') {
      setPending(Array.isArray(payload.requests) ? payload.requests : [])
      return
    }
    if (payload.type === 'server-request' && payload.request) {
      setPending((prev) => prev.some((r) => r.requestId === payload.request.requestId) ? prev : [...prev, payload.request])
      return
    }
    if (payload.type === 'server-request-resolved') {
      setPending((prev) => prev.filter((r) => r.requestId !== payload.requestId))
      return
    }
    if (payload.type !== 'notification' || typeof payload.method !== 'string') return
    handleNotification(payload.method, asRecord(payload.params) || {})
  }
  eventHandlerRef.current = handleEvent

  const upsertThreadSummaryState = (raw) => {
    setThreads((prev) => upsertThreadSummary(prev, raw))
  }

  const handleNotification = (method, params) => {
    const activeId = selectedIdRef.current
    switch (method) {
      case 'thread/started':
        if (params.thread) upsertThreadSummaryState(params.thread)
        return
      case 'thread/name/updated': {
        const id = params.threadId
        const name = params.threadName
        setThreads((prev) => prev.map((t) => (t.id === id ? { ...t, name } : t)))
        setActiveThread((prev) => (prev && prev.id === id ? { ...prev, name } : prev))
        return
      }
      case 'thread/status/changed': {
        const id = params.threadId
        const statusObj = asRecord(params.status) || {}
        const type = statusObj.type || null
        setThreads((prev) => prev.map((t) => (t.id === id ? { ...t, status: type } : t)))
        setActiveThread((prev) => (prev && prev.id === id ? { ...prev, status: type } : prev))
        return
      }
      case 'thread/archived':
      case 'thread/deleted': {
        const id = params.threadId
        setThreads((prev) => prev.filter((t) => t.id !== id))
        if (id === activeId) {
          selectedIdRef.current = null
          setSelectedId(null)
          setActiveThread(null)
        }
        return
      }
      case 'turn/started': {
        if (params.threadId !== activeId) return
        if (!params.turn) return
        setActiveThread((prev) => (prev && prev.id === params.threadId ? upsertTurn(prev, params.turn) : prev))
        return
      }
      case 'turn/completed': {
        if (params.threadId === activeId && params.turn) {
          setActiveThread((prev) => (prev && prev.id === params.threadId ? upsertTurn(prev, params.turn) : prev))
        }
        void loadThreads()
        return
      }
      case 'item/started': {
        if (params.threadId !== activeId || !params.turnId || !params.item) return
        const incoming = params.item
        setActiveThread((prev) => {
          if (!prev || prev.id !== params.threadId) return prev
          return mergeItem(prev, params.turnId, incoming, (existing) => {
            const merged = { ...existing, ...incoming }
            if (existing.type === 'reasoning') {
              merged.liveSummary = existing.liveSummary
              merged.liveText = existing.liveText
            }
            if (existing.type === 'commandExecution' && typeof existing.aggregatedOutput === 'string' && typeof incoming.aggregatedOutput !== 'string') {
              merged.aggregatedOutput = existing.aggregatedOutput
            }
            return merged
          })
        })
        return
      }
      case 'item/completed': {
        if (params.threadId !== activeId || !params.turnId || !params.item) return
        const incoming = params.item
        setActiveThread((prev) => {
          if (!prev || prev.id !== params.threadId) return prev
          return mergeItem(prev, params.turnId, incoming, () => asRecord(incoming))
        })
        return
      }
      case 'item/agentMessage/delta': {
        if (params.threadId !== activeId || !params.turnId || typeof params.delta !== 'string') return
        const itemId = params.itemId
        if (typeof itemId !== 'string') return
        setActiveThread((prev) => {
          if (!prev || prev.id !== params.threadId) return prev
          return updateTurn(prev, params.turnId, (turn) => {
            const items = Array.isArray(turn.items) ? turn.items : []
            const index = items.findIndex((item) => item && item.id === itemId)
            const nextItems = items.slice()
            if (index < 0) nextItems.push({ type: 'agentMessage', id: itemId, text: params.delta })
            else {
              const existing = items[index]
              nextItems[index] = { ...existing, type: 'agentMessage', text: (typeof existing.text === 'string' ? existing.text : '') + params.delta }
            }
            return { ...turn, items: nextItems }
          })
        })
        return
      }
      case 'item/reasoning/summaryTextDelta':
      case 'item/reasoning/textDelta': {
        if (params.threadId !== activeId || !params.turnId || typeof params.delta !== 'string') return
        const itemId = params.itemId
        if (typeof itemId !== 'string') return
        const isSummary = method === 'item/reasoning/summaryTextDelta'
        setActiveThread((prev) => {
          if (!prev || prev.id !== params.threadId) return prev
          return updateTurn(prev, params.turnId, (turn) => {
            const items = Array.isArray(turn.items) ? turn.items : []
            const index = items.findIndex((item) => item && item.id === itemId)
            const nextItems = items.slice()
            if (index < 0) {
              const draftItem = { type: 'reasoning', id: itemId, summary: [], content: [], liveSummary: [], liveText: '' }
              if (isSummary) draftItem.liveSummary[params.summaryIndex || 0] = params.delta
              else draftItem.liveText += params.delta
              nextItems.push(draftItem)
            } else {
              const existing = items[index]
              const next = { ...existing, type: 'reasoning' }
              if (!Array.isArray(next.liveSummary)) next.liveSummary = []
              if (typeof next.liveText !== 'string') next.liveText = ''
              if (isSummary) {
                const idx = typeof params.summaryIndex === 'number' ? params.summaryIndex : 0
                next.liveSummary = next.liveSummary.slice()
                next.liveSummary[idx] = (next.liveSummary[idx] || '') + params.delta
              } else {
                next.liveText += params.delta
              }
              nextItems[index] = next
            }
            return { ...turn, items: nextItems }
          })
        })
        return
      }
      case 'item/commandExecution/outputDelta': {
        if (params.threadId !== activeId || !params.turnId || typeof params.delta !== 'string') return
        const itemId = params.itemId
        if (typeof itemId !== 'string') return
        setActiveThread((prev) => {
          if (!prev || prev.id !== params.threadId) return prev
          return updateTurn(prev, params.turnId, (turn) => {
            const items = Array.isArray(turn.items) ? turn.items : []
            const index = items.findIndex((item) => item && item.id === itemId)
            const nextItems = items.slice()
            if (index < 0) nextItems.push({ type: 'commandExecution', id: itemId, command: '', status: 'inProgress', aggregatedOutput: params.delta })
            else {
              const existing = items[index]
              nextItems[index] = { ...existing, aggregatedOutput: (typeof existing.aggregatedOutput === 'string' ? existing.aggregatedOutput : '') + params.delta }
            }
            return { ...turn, items: nextItems }
          })
        })
        return
      }
      case 'item/fileChange/outputDelta': {
        if (params.threadId !== activeId || !params.turnId || typeof params.delta !== 'string') return
        const itemId = params.itemId
        if (typeof itemId !== 'string') return
        setActiveThread((prev) => {
          if (!prev || prev.id !== params.threadId) return prev
          return updateItem(prev, params.turnId, itemId, (existing) => ({ ...existing, _output: (typeof existing._output === 'string' ? existing._output : '') + params.delta }))
        })
        return
      }
      case 'item/fileChange/patchUpdated': {
        if (params.threadId !== activeId || !params.turnId || typeof params.itemId !== 'string') return
        setActiveThread((prev) => {
          if (!prev || prev.id !== params.threadId) return prev
          return updateItem(prev, params.turnId, params.itemId, (existing) => ({ ...existing, changes: Array.isArray(params.changes) ? params.changes : existing.changes }))
        })
        return
      }
      case 'turn/plan/updated': {
        if (params.threadId !== activeId || typeof params.turnId !== 'string') return
        setActiveThread((prev) => {
          if (!prev || prev.id !== params.threadId) return prev
          return updateTurn(prev, params.turnId, (turn) => ({ ...turn, plan: params.plan, planExplanation: params.explanation }))
        })
        return
      }
      case 'error': {
        const error = asRecord(params.error)
        const message = error && typeof error.message === 'string' ? error.message : 'Codex 运行出错'
        setAlert(params.willRetry ? `Codex 出错（正在重试）：${message}` : message)
        return
      }
      default:
        return
    }
  }

  const startNew = () => {
    selectedIdRef.current = null
    setSelectedId(null)
    setActiveThread(null)
    setLoadingThread(false)
    setAlert('')
    setDraft('')
    setBusy(false)
    forceScrollRef.current = true
    const defaultModel = models.find((m) => m && m.isDefault) || models[0]
    if (defaultModel && typeof defaultModel.id === 'string') {
      selectedModelRef.current = defaultModel.id
      setSelectedModel(defaultModel.id)
    }
    setTimeout(() => { if (textareaRef.current) textareaRef.current.focus() }, 0)
  }

  const openThread = async (id) => {
    if (!id || busy) return
    if (selectedIdRef.current === id && activeThreadRef.current) return
    selectedIdRef.current = id
    setSelectedId(id)
    setLoadingThread(true)
    setActiveThread(null)
    setAlert('')
    forceScrollRef.current = true
    try {
      const result = await rpc('thread/resume', { threadId: id })
      if (selectedIdRef.current !== id) return
      const thread = result && result.thread
      if (thread) {
        const normalized = normalizeThread(thread)
        setActiveThread(normalized)
        const model = (result && typeof result.model === 'string' && result.model) || normalized.model || ''
        if (model) { selectedModelRef.current = model; setSelectedModel(model) }
        upsertThreadSummaryState(thread)
      }
    } catch (error) {
      if (selectedIdRef.current === id) setAlert(error instanceof Error ? error.message : String(error))
    } finally {
      if (selectedIdRef.current === id) setLoadingThread(false)
    }
  }

  const activeTurn = activeThread && Array.isArray(activeThread.turns) && activeThread.turns.length > 0
    ? activeThread.turns[activeThread.turns.length - 1] : null
  const turnRunning = Boolean(activeTurn && activeTurn.status === 'inProgress')

  const stopTurn = async () => {
    const threadId = selectedIdRef.current
    const turnId = activeTurn && activeTurn.id
    if (!threadId || !turnId) return
    try {
      await rpc('turn/interrupt', { threadId, turnId })
    } catch (error) {
      setAlert(error instanceof Error ? error.message : String(error))
    }
  }

  const handleSend = async () => {
    const text = draft.trim()
    if (text === '' || busy) return
    if (!statusRef.current || !statusRef.current.connected) {
      setAlert(statusRef.current && statusRef.current.url ? 'Codex 服务端尚未连接，无法发送。' : '未配置 Codex 服务地址（appServerUrl）。')
      return
    }
    setBusy(true)
    setAlert('')
    setDraft('')
    draftRef.current = ''
    try {
      let threadId = selectedIdRef.current
      const model = selectedModelRef.current
      if (!threadId) {
        const cwd = (newCwdRef.current || (statusRef.current.config && statusRef.current.config.defaultCwd) || '').trim()
        const started = await rpc('thread/start', { ...(cwd ? { cwd } : {}), ...(model ? { model } : {}) })
        const thread = started && started.thread
        if (!thread || typeof thread.id !== 'string') throw new Error('Codex 服务端没有返回新线程。')
        threadId = thread.id
        selectedIdRef.current = threadId
        setSelectedId(threadId)
        const normalized = normalizeThread(thread)
        normalized.turns = []
        setActiveThread(normalized)
        setThreads((prev) => [threadSummary(thread), ...prev.filter((t) => t.id !== threadId)])
        if (started && typeof started.model === 'string' && started.model) {
          selectedModelRef.current = started.model
          setSelectedModel(started.model)
        }
        forceScrollRef.current = true
      }
      const turnResult = await rpc('turn/start', {
        threadId,
        input: [{ type: 'text', text }],
        ...(model ? { model } : {}),
      })
      if (turnResult && turnResult.turn) {
        setActiveThread((prev) => (prev && prev.id === threadId ? upsertTurn(prev, turnResult.turn) : prev))
      }
    } catch (error) {
      setAlert(error instanceof Error ? error.message : String(error))
      if (draftRef.current === '') { setDraft(text); draftRef.current = text }
    } finally {
      setBusy(false)
    }
  }

  const answerApproval = async (request, result) => {
    setResponding(true)
    setPending((prev) => prev.filter((r) => r.requestId !== request.requestId))
    try {
      await postRespond({ requestId: request.requestId, result })
    } catch (error) {
      setAlert(error instanceof Error ? error.message : String(error))
      void refreshStatus()
    } finally {
      setResponding(false)
    }
  }

  const rejectApproval = async (request, message) => {
    setResponding(true)
    setPending((prev) => prev.filter((r) => r.requestId !== request.requestId))
    try {
      await postRespond({ requestId: request.requestId, error: { code: -32601, message } })
    } catch (error) {
      setAlert(error instanceof Error ? error.message : String(error))
      void refreshStatus()
    } finally {
      setResponding(false)
    }
  }

  // auto-grow textarea
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [draft])

  // scroll to bottom on updates
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 180
    if (forceScrollRef.current || nearBottom) {
      el.scrollTop = el.scrollHeight
      forceScrollRef.current = false
    }
  }, [activeThread, pending, loadingThread])

  const modelOptions = useMemo(() => {
    const list = Array.isArray(models) ? models.slice() : []
    if (selectedModel && !list.some((m) => m && m.id === selectedModel)) list.unshift({ id: selectedModel, displayName: selectedModel })
    return list
  }, [models, selectedModel])

  const title = activeThread ? threadTitle(activeThread) : (selectedId && loadingThread ? '加载中…' : '新对话')
  const displayModel = selectedModel || (activeThread && activeThread.model) || ''
  const threadModelLabel = (() => {
    const found = models.find((m) => m && m.id === displayModel)
    return found && typeof found.displayName === 'string' && found.displayName !== '' ? found.displayName : displayModel
  })()

  const renderItems = (thread) => {
    const turns = Array.isArray(thread.turns) ? thread.turns : []
    const nodes = []
    for (const turn of turns) {
      const items = Array.isArray(turn.items) ? turn.items : []
      for (const item of items) {
        const node = renderItem(item, `${turn.id}-${item && item.id}`)
        if (node) nodes.push(node)
      }
      if (turn.error && typeof turn.error.message === 'string' && turn.error.message !== '') {
        nodes.push(h('div', { className: 'cdx-msg-error', key: `${turn.id}-err` }, turn.error.message))
      }
      if (turn.status === 'inProgress' && items.length === 0) {
        nodes.push(h('div', { className: 'cdx-turn-note', key: `${turn.id}-wait` }, 'Codex 正在思考…'))
      }
    }
    return nodes
  }

  const cwdDisplay = activeThread && activeThread.cwd ? activeThread.cwd : (newCwd || (status && status.config && status.config.defaultCwd) || '')

  return h('div', { className: 'cdx-root' },
    h('style', null, CSS),
    // ---- side ----
    h('aside', { className: 'cdx-side' },
      h('div', { className: 'cdx-side-head' },
        h('div', { className: 'cdx-brand-row' },
          h('span', { className: 'cdx-brand' }, h(CodexMark, { size: 18 }), 'Codex'),
          h('button', { className: 'cdx-icon-btn', title: '刷新会话列表', 'aria-label': '刷新会话列表', onClick: () => { void loadThreads(); void loadModels(); void refreshStatus() } }, h(IconRefresh))),
        h('button', { className: 'cdx-new-btn', onClick: startNew }, h(IconPlus), '新对话'),
        h('div', { className: 'cdx-status-line', title: status && status.url ? status.url : '' },
          h(StatusLine, { status }), connectionText(status))),
      h('div', { className: 'cdx-list' },
        listError ? h('div', { className: 'cdx-list-empty' }, listError) : null,
        threads.length === 0 && !listError ? h('div', { className: 'cdx-list-empty' }, status && status.connected ? '还没有 Codex 对话。新对话会保存在 Codex 服务端。' : '连接 Codex 服务端后显示历史对话。') : null,
        groupThreads(threads).map((group) => h('div', { key: group.label },
          h('div', { className: 'cdx-group' }, group.label),
          group.items.map((thread) => h('button', {
            key: thread.id,
            className: `cdx-thread${thread.id === selectedId ? ' selected' : ''}`,
            onClick: () => { void openThread(thread.id) },
            title: threadTitle(thread),
          },
            h('span', { className: 'cdx-thread-main' },
              h('span', { className: 'cdx-thread-title' }, threadTitle(thread)),
              h('span', { className: 'cdx-thread-meta' },
                thread.model ? h('span', null, thread.model) : null,
                thread.status === 'active' || thread.status === 'running' ? h('span', null, '运行中') : null)),
            h('span', { className: 'cdx-thread-time' }, formatRelative(thread.updatedAt))))))),
      h('div', { className: 'cdx-side-foot', title: (status && status.codexHome) || '' },
        status && status.config && status.config.appServerUrl ? status.config.appServerUrl : '未配置服务地址')),
    // ---- main ----
    h('section', { className: 'cdx-main' },
      h('header', { className: 'cdx-header' },
        h('div', { className: 'cdx-title-row' },
          h('div', { className: 'cdx-title-cluster' },
            h('span', { className: 'cdx-title', title }, title),
            displayModel ? h('span', { className: 'cdx-model-badge' }, threadModelLabel) : null),
          h('div', { className: 'cdx-header-right' },
            h('span', { className: 'cdx-conn' }, h(StatusLine, { status }), status && status.connected ? '已连接' : (status && status.state === 'connecting' ? '连接中' : '未连接')))),
        h('div', { className: 'cdx-tabs' }, h('button', { className: 'cdx-tab active', type: 'button' }, '对话'))),
      h('div', { className: 'cdx-scroll', ref: scrollRef },
        h('div', { className: 'cdx-column' },
          loadingThread ? h('div', { className: 'cdx-loading' }, '正在加载会话…') : null,
          !loadingThread && !activeThread ? h('div', { className: 'cdx-welcome' },
            h('div', { className: 'cdx-welcome-mark' }, h(CodexMark, { size: 44 })),
            h('div', { className: 'cdx-welcome-title' }, 'Codex'),
            h('div', { className: 'cdx-welcome-sub' }, '对话与历史由独立 Codex 服务端保存。在下方输入消息开始，或从左侧打开已有会话。')) : null,
          activeThread ? renderItems(activeThread) : null)),
      h('div', { className: 'cdx-composer-wrap' },
        h('div', { className: 'cdx-composer-column' },
          alert ? h('div', { className: 'cdx-alert' },
            h('span', { className: 'cdx-alert-text' }, alert),
            h('button', { className: 'cdx-alert-close', 'aria-label': '关闭提示', onClick: () => setAlert('') }, '×')) : null,
          pending.length > 0 ? h('div', { className: 'cdx-approvals' },
            pending.map((request) => h(ApprovalCard, { key: request.requestId, request, busy: responding, onAnswer: answerApproval, onReject: rejectApproval }))) : null,
          h('div', { className: 'cdx-composer' },
            h('textarea', {
              className: 'cdx-textarea',
              ref: textareaRef,
              rows: 1,
              placeholder: status && status.connected ? '给 Codex 发消息…（Enter 发送，Shift+Enter 换行）' : 'Codex 服务端未连接…',
              value: draft,
              onChange: (event) => { setDraft(event.target.value); draftRef.current = event.target.value },
              onKeyDown: (event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  void handleSend()
                }
              },
            }),
            h('div', { className: 'cdx-composer-bar' },
              h('div', { className: 'cdx-composer-meta' },
                modelOptions.length > 0 ? h('select', {
                  className: 'cdx-select',
                  value: selectedModel,
                  title: '模型',
                  onChange: (event) => { setSelectedModel(event.target.value); selectedModelRef.current = event.target.value },
                }, modelOptions.map((m) => h('option', { key: m.id, value: m.id }, m.displayName || m.id))) : null,
                activeThread ? h('span', { className: 'cdx-chip', title: cwdDisplay }, cwdDisplay)
                  : h('input', {
                    className: 'cdx-cwd-input',
                    value: newCwd,
                    placeholder: '工作目录（默认用户主目录）',
                    title: '新对话的工作目录',
                    onChange: (event) => { setNewCwd(event.target.value); newCwdRef.current = event.target.value },
                  })),
              turnRunning
                ? h('button', { className: 'cdx-send stop', title: '停止这一回合', 'aria-label': '停止', onClick: () => { void stopTurn() } }, h(IconStop))
                : h('button', {
                  className: 'cdx-send',
                  title: '发送',
                  'aria-label': '发送',
                  disabled: busy || draft.trim() === '' || !(status && status.connected),
                  onClick: () => { void handleSend() },
                }, h(IconSend)))),
          h('div', { className: 'cdx-composer-foot' }, '会话、工具执行与历史全部来自 Codex · 不依赖 DSH 会话核心'))))
  )
}

class CodexPanelBoundary extends Component {
  constructor(props) { super(props); this.state = { failed: false, message: '' } }
  static getDerivedStateFromError(error) { return { failed: true, message: error && error.message ? error.message : String(error) } }
  componentDidCatch(error) { try { console.error('[dsh-codex] panel error:', error) } catch { /* 忽略 */ } }
  render() {
    if (this.state.failed) {
      return h('div', { style: { padding: '32px', color: 'var(--dsw-alias-state-error-primary, #d64545)', fontSize: '13px' } }, `Codex 页面出错：${this.state.message}`)
    }
    return this.props.children
  }
}

function CodexPanel() {
  return h(CodexPanelBoundary, null, h(CodexPage))
}

function CodexSidebarIcon(props) {
  const size = props && typeof props.size === 'number' ? props.size : 20
  return h('span', { style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: size, height: size } }, h(CodexMark, { size }))
}

// ---------------------------------------------------------------- plugin entry

function apply(ctx) {
  ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: 'codex',
  }, CodexPanel)), 'dsh-codex: main panel')

  ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: 'codex',
    order: 20,
    label: () => 'Codex',
  }, CodexSidebarIcon)), 'dsh-codex: sidebar entry')
}

module.exports = { name: '@momojie-s/dsh-codex/client', inject, apply }

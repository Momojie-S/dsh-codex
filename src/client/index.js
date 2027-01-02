/**
 * dsh-codex — Web client half (bundle body).
 *
 * Registers:
 *  - sidebar.panellist icon 「Codex」 (id `codex`)
 *  - main keyed slot `codex`: an independent Codex Web page that talks to the Host bridge at
 *    /api/plugin-codex (which forwards to the standalone Codex app-server over WebSocket).
 *
 * All conversation state and history belong to Codex. The interface builds on the shared
 * `@deepseek-ai/dsh-client-ui-primitives` package (MarkdownText, TerminalBlock, Menu, Button, …)
 * so its controls and rendering match DSH Web, and adapts to a single-column phone layout.
 */

const react = require('react')
const P = require('@deepseek-ai/dsh-client-ui-primitives')
const { createElement: h, useState, useEffect, useRef, useCallback, useMemo, Component } = react
const useLayoutEffect = react.useLayoutEffect || react.useEffect

const API = '/api/plugin-codex'
const inject = ['slots']

// ---------------------------------------------------------------- labels (stable identities)

const CODE_TOOLBAR_LABELS = { codeLabel: '代码', wrapLabel: '自动换行', unwrapLabel: '不换行' }
const MARKDOWN_LABELS = {
  code: { copyLabel: '复制', copiedLabel: '已复制', toolbarLabels: CODE_TOOLBAR_LABELS },
  footnotes: '脚注',
}
const TERMINAL_LABELS = {
  commandLine: (line) => `第 ${line} 行命令`,
  signal: (signal) => `信号 ${signal}`,
  exitCode: (code) => `退出码 ${code}`,
  noExitCode: '无退出码',
  running: '进行中',
  failed: '失败',
  done: '完成',
  copy: '复制',
  copied: '已复制',
  noOutput: '没有输出',
  collapseAria: '收起终端输出',
  collapse: '收起',
  expandAria: (hidden) => `展开其余 ${hidden} 行`,
  expand: (hidden) => `展开其余 ${hidden} 行`,
}
const WEB_BLOCK_LABELS = {
  noResults: '没有搜索结果',
  sourcesTruncated: '来源已截断',
  http: 'HTTP',
  contentTruncated: '内容已截断',
  markdown: MARKDOWN_LABELS,
}
const DIFF_TRUNCATED = (total) => `已截断，共 ${total} 字符`

// ---------------------------------------------------------------- CSS

const CSS = `
.cdx-root { display:flex; position:relative; height:100%; min-height:0; width:100%; max-width:100%; background:var(--dsw-alias-bg-base,#fff); color:var(--dsw-alias-label-primary,#0f1115); font-family:inherit; font-size:14px; line-height:1.5; overflow:hidden; }
.cdx-root.resizing { user-select:none; -webkit-user-select:none; cursor:col-resize; }
.cdx-root * { box-sizing:border-box; }
.cdx-root button, .cdx-root input, .cdx-root select, .cdx-root textarea { font-family:inherit; }
.cdx-root button { -webkit-tap-highlight-color:transparent; }
.cdx-side-swipe-edge { display:none; }

/* ---------------- inner thread list ---------------- */
.cdx-side { width:var(--cdx-sidebar-width,264px); flex:none; display:flex; flex-direction:column; min-height:0; min-width:0; background:var(--dsw-specific-sidebar-fill,var(--dsw-alias-bg-layer-1,#f9fafb)); border-right:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04)); }
.cdx-side-resizer { position:absolute; top:0; bottom:0; left:calc(var(--cdx-sidebar-width,264px) - 4px); width:8px; padding:0; border:none; background:transparent; cursor:col-resize; touch-action:none; z-index:5; }
.cdx-side-resizer::after { content:''; position:absolute; top:0; bottom:0; left:3px; width:2px; border-radius:1px; background:transparent; transition:background-color .12s ease; }
.cdx-side-resizer:hover::after, .cdx-side-resizer:focus-visible::after, .cdx-side-resizer:active::after, .cdx-root.resizing .cdx-side-resizer::after { background:var(--dsw-alias-border-l3,rgba(0,0,0,.16)); }
.cdx-side-resizer:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#4176e6); outline-offset:-2px; border-radius:4px; }
.cdx-side.collapsed { width:64px; }
.cdx-side.collapsed .cdx-side-head { padding:14px 0 8px; }
.cdx-side.collapsed .cdx-brand-row { padding:0; justify-content:center; }
.cdx-side.collapsed .cdx-brand,
.cdx-side.collapsed .cdx-side-archived,
.cdx-side.collapsed .cdx-side-refresh,
.cdx-side.collapsed .cdx-side-head > :not(.cdx-brand-row),
.cdx-side.collapsed .cdx-list,
.cdx-side.collapsed .cdx-side-foot { display:none; }
.cdx-side-head { flex:none; padding:14px 12px 8px; }
.cdx-brand-row { display:flex; align-items:center; justify-content:space-between; padding:0 4px 10px; gap:8px; }
.cdx-brand { display:flex; align-items:center; gap:7px; font-size:15px; font-weight:600; letter-spacing:.1px; color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-side-head-actions { display:flex; align-items:center; gap:2px; }
.cdx-workspace-row { display:flex; align-items:center; gap:6px; margin-top:8px; min-width:0; }
.cdx-workspace-caption { flex:none; font-size:11.5px; line-height:16px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-workspace-row .cdx-picker { flex:1; min-width:0; }
.cdx-workspace-picker.cdx-workspace-picker { width:100%; height:34px; min-height:34px; padding:0 9px; border-radius:10px; justify-content:flex-start; gap:5px; font-size:12px; color:var(--dsw-alias-label-secondary,#61666b); }
.cdx-workspace-picker .cdx-picker-icon { flex:none; display:inline-flex; align-items:center; }
.cdx-workspace-picker .cdx-picker-label { flex:1; min-width:0; max-width:100%; text-align:left; }
.cdx-workspace-picker .cdx-picker-chevron { margin-left:auto; }
.cdx-menu-list.cdx-workspace-menu { max-width:min(320px, calc(100vw - 16px)); }
.cdx-workspace-menu-label { display:flex; align-items:center; gap:6px; width:100%; min-width:0; }
.cdx-workspace-menu-indent { flex:none; height:1px; }
.cdx-workspace-menu-icon { flex:none; display:inline-flex; align-items:center; justify-content:center; width:15px; height:15px; color:var(--dsw-alias-menu-icon,var(--dsw-alias-label-tertiary,#81858c)); }
.cdx-workspace-menu-text { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cdx-workspace-tree-row { display:flex; align-items:center; min-width:0; }
.cdx-workspace-tree-item { flex:1; min-width:0; }
.cdx-workspace-tree-toggle { flex:none; display:inline-flex; align-items:center; justify-content:center; width:22px; height:34px; padding:0; border:none; border-radius:8px; background:transparent; color:var(--dsw-alias-label-tertiary,#81858c); cursor:pointer; }
.cdx-workspace-tree-toggle:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-workspace-tree-toggle:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#4176e6); outline-offset:-2px; }
.cdx-workspace-tree-spacer { flex:none; width:22px; height:34px; }
.cdx-workspace-tree-select { display:flex; align-items:center; gap:6px; width:100%; min-width:0; }
.cdx-workspace-tree-text { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cdx-workspace-tree-check { flex:none; width:14px; height:14px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-workspace-search-empty { padding:10px 8px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary,#81858c); text-align:center; }
.cdx-icon-btn { display:inline-flex; align-items:center; justify-content:center; width:28px; height:28px; min-width:28px; padding:0; border:none; border-radius:8px; background:transparent; color:var(--dsw-alias-label-tertiary,#81858c); cursor:pointer; }
.cdx-icon-btn.cdx-icon-btn { width:30px; height:30px; min-width:30px; padding:0; background:transparent; border:none; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-icon-btn:active { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-new-btn.cdx-new-btn { display:flex; align-items:center; justify-content:center; gap:8px; width:100%; height:38px; padding:8px 12px; border-radius:12px; font-size:14px; line-height:22px; }
.cdx-search-row { position:relative; display:flex; align-items:center; width:100%; margin-top:8px; }
.cdx-search-options { display:flex; align-items:center; gap:6px; margin-top:6px; min-width:0; }
.cdx-search-options-label { flex:none; font-size:11.5px; line-height:16px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-search-dates { display:flex; align-items:center; gap:4px; margin-top:6px; min-width:0; }
.cdx-search-date { display:flex; align-items:center; gap:3px; flex:1; min-width:0; font-size:11.5px; line-height:16px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-search-date-label { flex:none; }
.cdx-search-date-input { flex:1; min-width:0; width:0; height:28px; padding:0 4px; border-radius:8px; border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); background:transparent; color:var(--dsw-alias-label-secondary,#61666b); font:inherit; font-size:11.5px; line-height:16px; }
.cdx-search-date-clear.cdx-search-date-clear { flex:none; width:24px; height:24px; min-width:24px; padding:0; border-radius:8px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-search-date-error { margin-top:4px; font-size:11.5px; line-height:16px; color:var(--dsw-alias-state-error-primary,#d64545); overflow-wrap:anywhere; }
.cdx-search { display:flex; width:100%; margin-top:0; flex:1; min-width:0; }
.cdx-search input { font-size:13px; }
.cdx-search-row .cdx-search input { padding-right:32px; }
.cdx-search-clear.cdx-search-clear { position:absolute; right:4px; top:50%; transform:translateY(-50%); width:24px; height:24px; min-width:24px; padding:0; border-radius:8px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-status-line { display:flex; align-items:center; gap:6px; padding:10px 6px 2px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-pending-hint { display:flex; align-items:center; gap:6px; width:100%; margin-top:8px; padding:8px 10px; border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); border-radius:10px; background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-secondary,#61666b); font-size:12px; line-height:18px; text-align:left; cursor:pointer; }
.cdx-list { flex:1; min-height:0; overflow-y:auto; padding:4px 8px 12px; scrollbar-width:thin; -webkit-overflow-scrolling:touch; }
.cdx-group { margin:10px 8px 4px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-thread { display:flex; align-items:center; gap:0; width:100%; min-height:42px; padding:0; border:none; border-radius:12px; background:transparent; color:var(--dsw-alias-label-primary,#0f1115); font-size:13.5px; line-height:20px; }
.cdx-thread:active { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); }
.cdx-thread.selected { background:rgba(38,49,72,.06); }
.cdx-thread.running { box-shadow:inset 2px 0 0 var(--dsw-alias-state-success-primary,#16a34a); }
.cdx-thread-open { flex:1; min-width:0; display:flex; align-items:center; gap:8px; min-height:42px; padding:7px 4px 7px 10px; border:none; border-radius:12px; background:transparent; color:inherit; font:inherit; text-align:left; text-decoration:none; cursor:pointer; }
.cdx-thread-pinbtn { display:inline-flex; align-items:center; justify-content:center; flex:none; width:28px; height:28px; min-width:28px; margin-right:6px; padding:0; border:none; border-radius:8px; background:transparent; color:var(--dsw-alias-label-tertiary,#81858c); cursor:pointer; opacity:0; pointer-events:none; transition:opacity .12s ease, background .12s ease, color .12s ease; }
.cdx-thread-pinbtn.pinned { opacity:1; pointer-events:auto; color:var(--dsw-alias-state-business-primary,#4176e6); }
.cdx-thread:focus-within .cdx-thread-pinbtn { opacity:1; pointer-events:auto; }
.cdx-thread-main { flex:1; min-width:0; display:flex; flex-direction:column; gap:1px; }
.cdx-thread-title { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cdx-search-snippet { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:11.5px; line-height:16px; color:var(--dsw-alias-label-secondary,#61666b); }
.cdx-search-snippet mark { padding:0; border-radius:2px; background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#4176e6) 18%, transparent); color:inherit; }
.cdx-thread-meta { display:flex; align-items:center; gap:6px; font-size:11.5px; line-height:16px; color:var(--dsw-alias-label-tertiary,#81858c); min-width:0; }
.cdx-thread-meta > span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cdx-thread-meta > .cdx-thread-activity { display:inline-flex; align-items:center; gap:4px; flex:none; overflow:visible; text-overflow:clip; white-space:nowrap; color:var(--dsw-alias-state-success-primary,#15803d); }
.cdx-thread-spinner { display:inline-flex; align-items:center; justify-content:center; flex:none; animation:cdx-thread-spin 1.1s linear infinite; }
@keyframes cdx-thread-spin { to { transform:rotate(360deg); } }
.cdx-thread-pending { display:inline-flex; align-items:center; flex:none; }
.cdx-thread-time { flex:none; font-size:11.5px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-side-archived[aria-pressed="true"] { color:var(--dsw-alias-state-business-primary,#4176e6); }
.cdx-archived-view { display:flex; flex-direction:column; min-width:0; }
.cdx-archived-head { display:flex; align-items:baseline; justify-content:space-between; gap:8px; padding:6px 10px 4px; }
.cdx-archived-heading { font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-archived-count { flex:none; font-size:11.5px; line-height:16px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-archived-row { display:flex; align-items:center; gap:8px; min-height:44px; min-width:0; padding:6px 4px 6px 10px; border-radius:12px; }
.cdx-archived-row:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); }
.cdx-archived-main { flex:1; min-width:0; display:flex; flex-direction:column; gap:1px; }
.cdx-archived-row-title { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:13.5px; line-height:20px; color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-archived-row-meta { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:11.5px; line-height:16px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-archived-restore.cdx-archived-restore { flex:none; height:30px; min-height:30px; padding:0 9px; font-size:12px; line-height:18px; border-radius:8px; }
.cdx-list-empty { padding:24px 10px; text-align:center; font-size:12px; color:var(--dsw-alias-label-tertiary,#81858c); line-height:1.7; }
.cdx-list-search-status { padding:6px 10px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-list-search-error { margin:4px 2px 8px; padding:8px 10px; border-radius:10px; border:0.5px solid var(--dsw-alias-state-error-primary,#d64545); color:var(--dsw-alias-state-error-primary,#d64545); font-size:12px; line-height:18px; overflow-wrap:anywhere; }
.cdx-list-more { display:flex; flex-direction:column; align-items:center; gap:6px; padding:10px 4px 4px; }
.cdx-load-more.cdx-load-more { height:32px; min-height:32px; padding:0 12px; font-size:12px; border-radius:10px; }
.cdx-list-more-error { font-size:12px; line-height:18px; color:var(--dsw-alias-state-error-primary,#d64545); text-align:center; overflow-wrap:anywhere; }
.cdx-side-foot { flex:none; padding:10px 16px 12px; border-top:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04)); font-size:11.5px; line-height:16px; color:var(--dsw-alias-label-tertiary,#81858c); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }

/* ---------------- main column ---------------- */
.cdx-main { flex:1; min-width:0; min-height:0; display:flex; flex-direction:column; background:var(--dsw-alias-bg-base,#fff); }
.cdx-header { flex:none; padding:10px 28px 0 20px; display:flex; flex-direction:column; min-width:0; }
.cdx-title-row { display:flex; align-items:center; justify-content:space-between; gap:12px; min-height:30px; min-width:0; }
.cdx-title-cluster { display:flex; align-items:center; gap:8px; min-width:0; flex:1; }
.cdx-back-btn.cdx-back-btn { display:none; width:32px; height:32px; min-width:32px; padding:0; flex:none; }
.cdx-title { font-size:14px; line-height:20px; font-weight:500; color:var(--dsw-alias-label-primary,#0f1115); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
.cdx-model-badge.cdx-model-badge { flex:none; }
.cdx-header-right { flex:none; display:flex; align-items:center; gap:4px; }
.cdx-conn { display:inline-flex; align-items:center; gap:6px; font-size:12px; color:var(--dsw-alias-label-tertiary,#81858c); white-space:nowrap; }
.cdx-usage-limit { display:flex; flex-direction:column; gap:2px; margin-top:8px; padding:8px 12px; border:0.5px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary,#b45309) 40%, transparent); border-radius:10px; background:var(--dsw-alias-state-warn-tertiary,#fef3c7); color:var(--dsw-alias-state-warn-label,#8a4b08); font-size:12px; line-height:18px; min-width:0; overflow-wrap:anywhere; }
.cdx-usage-limit-title { font-weight:600; color:var(--dsw-alias-state-warn-label,#8a4b08); }
.cdx-usage-limit-detail { color:var(--dsw-alias-state-warn-label,#8a4b08); }
.cdx-tabs { display:flex; align-items:center; gap:32px; margin-top:10px; padding-left:8px; height:25px; }
.cdx-tab { position:relative; padding:10px 10px 9px; margin:-10px -10px 0; font-size:13px; line-height:16px; color:var(--dsw-alias-label-secondary,#61666b); }
.cdx-tab.active { color:var(--dsw-alias-state-business-primary,#4176e6); }

/* ---------------- messages ---------------- */
.cdx-scroll { flex:1; min-height:0; overflow-y:auto; overflow-x:hidden; padding:16px 32px 12px; scrollbar-width:thin; -webkit-overflow-scrolling:touch; }
.cdx-column { max-width:1760px; width:100%; margin:0 auto; padding-bottom:12px; min-width:0; }
.cdx-loading { padding:48px 0; text-align:center; font-size:13px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-welcome { display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; padding:16vh 20px 40px; color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-welcome-mark { margin-bottom:14px; color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-welcome-title { font-size:22px; line-height:30px; font-weight:600; letter-spacing:.2px; margin-bottom:6px; }
.cdx-welcome-sub { font-size:13px; line-height:22px; color:var(--dsw-alias-label-tertiary,#81858c); max-width:460px; }
.cdx-load-error { display:flex; flex-direction:column; align-items:center; gap:8px; width:100%; max-width:460px; margin:14vh auto 0; padding:20px 20px 18px; border-radius:16px; border:0.5px solid var(--dsw-alias-state-error-primary,#d64545); background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#d64545) 6%, var(--dsw-alias-bg-layer-1,#fff)); text-align:center; min-width:0; }
.cdx-load-error-title { font-size:15px; line-height:22px; font-weight:600; color:var(--dsw-alias-state-error-primary,#d64545); }
.cdx-load-error-text { max-width:100%; font-size:13px; line-height:20px; color:var(--dsw-alias-label-secondary,#61666b); white-space:pre-wrap; overflow-wrap:anywhere; }
.cdx-load-retry.cdx-load-retry { height:36px; min-height:36px; margin-top:2px; padding:0 16px; font-size:13px; border-radius:10px; }
.cdx-msg-user { display:flex; justify-content:flex-end; margin-top:8px; min-width:0; }
.cdx-msg-search-hit { border-radius:12px; outline:2px solid var(--dsw-alias-state-business-primary,#4176e6); outline-offset:4px; }
.cdx-msg-user.cdx-msg-search-hit { outline:none; }
.cdx-msg-user.cdx-msg-search-hit .cdx-msg-user-stack { border-radius:12px; outline:2px solid var(--dsw-alias-state-business-primary,#4176e6); outline-offset:4px; }
.cdx-msg-user-stack { display:flex; flex-direction:column; align-items:flex-end; gap:2px; max-width:72%; min-width:0; }
.cdx-msg-user-stack .cdx-bubble { max-width:100%; }
.cdx-msg-pending { opacity:.72; }
.cdx-msg-images { display:flex; flex-wrap:wrap; justify-content:flex-end; gap:6px; max-width:100%; min-width:0; }
.cdx-msg-image-link { display:flex; max-width:100%; border-radius:12px; outline-offset:2px; }
.cdx-msg-image { display:block; width:auto; height:auto; max-width:min(240px,100%); max-height:260px; object-fit:contain; border-radius:12px; border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); background:var(--dsw-alias-bg-layer-2,#f5f6f7); }
.cdx-msg-files { display:flex; flex-wrap:wrap; justify-content:flex-end; gap:6px; max-width:100%; min-width:0; }
.cdx-msg-file-link { display:inline-flex; align-items:center; gap:6px; min-width:0; max-width:100%; padding:6px 10px; border-radius:10px; border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-primary,#0f1115); font-size:12px; line-height:18px; text-decoration:none; }
.cdx-msg-file-link:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); }
.cdx-msg-file-link:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#4176e6); outline-offset:2px; }
.cdx-msg-file-name { min-width:0; max-width:220px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cdx-bubble { max-width:72%; white-space:pre-wrap; overflow-wrap:anywhere; }
.cdx-msg-assistant { margin-top:16px; min-width:0; font-size:var(--dsh-content-font-size,14px); line-height:24px; color:var(--dsw-alias-label-primary,#0f1115); overflow-wrap:anywhere; }
.cdx-msg-meta { display:flex; align-items:center; gap:8px; margin-bottom:2px; min-width:0; }
.cdx-item-time { flex:none; color:var(--dsw-alias-label-tertiary,#81858c); font:var(--dsw-font-xxs-12,12px/16px sans-serif); font-variant-numeric:tabular-nums; white-space:nowrap; }
.cdx-turn-model { flex:0 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--dsw-alias-label-tertiary,#81858c); font:var(--dsw-font-xxs-12,12px/16px sans-serif); }
.cdx-msg-user-stack .cdx-item-time { padding-right:4px; }
.cdx-tool-accessory { display:inline-flex; align-items:center; gap:6px; flex:none; }
.cdx-card-meta { display:flex; justify-content:flex-end; align-items:center; padding:0 2px 2px; min-width:0; }
.cdx-terminal-wrap .cdx-card-meta + .cdx-terminal { margin-top:0; }
.cdx-web-wrap { margin-top:16px; min-width:0; }
.cdx-web-wrap .cdx-card-meta + .cdx-web-block { margin-top:0; }
.cdx-markdown { position:relative; min-width:0; --cdx-table-modal-inset:24px; --cdx-table-modal-header-h:48px; }
.cdx-markdown img[data-cdx-image-link] { cursor:pointer; }
.cdx-markdown img[data-cdx-image-link]:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#4176e6); outline-offset:2px; border-radius:4px; }
.cdx-markdown div[data-cdx-table-index] { position:relative; margin:14px 0; padding:44px 0 0; border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); border-radius:12px; background:var(--dsw-alias-bg-layer-1,#fff); overflow-x:auto; overflow-y:hidden; overscroll-behavior-x:contain; scrollbar-width:thin; -webkit-overflow-scrolling:touch; }
.cdx-markdown div[data-cdx-table-index] table { margin:0; }
.cdx-markdown div[data-cdx-table-index] th { background:var(--dsw-alias-bg-module-platform,var(--dsw-alias-bg-layer-1,#fff)); }
.cdx-markdown div[data-cdx-table-index] th:first-child, .cdx-markdown div[data-cdx-table-index] td:first-child { padding-left:16px; }
.cdx-markdown div[data-cdx-table-index] th:last-child, .cdx-markdown div[data-cdx-table-index] td:last-child { padding-right:16px; }
.cdx-markdown div[data-cdx-table-index]:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#4176e6); outline-offset:-2px; }
.cdx-table-overlay { position:absolute; inset:0; z-index:2; pointer-events:none; }
.cdx-markdown.cdx-table-expanded .cdx-table-overlay { display:none; }
.cdx-table-toolbar { position:absolute; height:44px; display:flex; align-items:center; gap:10px; padding:0 8px 0 14px; pointer-events:none; font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-table-count { flex:none; white-space:nowrap; }
.cdx-table-hint { min-width:0; flex:1 1 auto; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cdx-table-expand.cdx-table-expand { flex:none; margin-left:auto; height:30px; min-height:30px; padding:0 10px; font-size:12px; line-height:18px; border-radius:8px; color:var(--dsw-alias-label-secondary,#61666b); pointer-events:auto; }
.cdx-table-expand.cdx-table-expand:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#4176e6); outline-offset:1px; }
@media (hover: hover) {
  .cdx-table-expand.cdx-table-expand:not(:disabled):hover { color:var(--dsw-alias-label-primary,#0f1115); background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); }
}
.cdx-table-shadow { position:absolute; width:16px; pointer-events:none; z-index:3; }
.cdx-table-shadow-start { background:linear-gradient(to right, rgba(15,17,21,.14), transparent); border-radius:0 0 0 12px; }
.cdx-table-shadow-end { background:linear-gradient(to left, rgba(15,17,21,.14), transparent); border-radius:0 0 12px 0; }
.cdx-table-modal-backdrop { position:fixed; inset:0; z-index:1100; background:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.32)); }
.cdx-markdown div[data-cdx-table-index][data-cdx-table-expanded="true"] { position:fixed; inset:var(--cdx-table-modal-inset,24px); z-index:1101; width:auto; height:auto; max-width:none; margin:0; padding-top:var(--cdx-table-modal-header-h,48px); overflow:auto; border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); border-radius:14px; background:var(--dsw-alias-bg-layer-2,#fff); box-shadow:var(--dsw-elevation-prominent,0 12px 40px rgba(0,0,0,.18)); }
.cdx-markdown div[data-cdx-table-index][data-cdx-table-expanded="true"] thead th { position:sticky; top:0; z-index:2; background:var(--dsw-alias-bg-layer-2,#fff); }
.cdx-table-modal-header { position:fixed; top:var(--cdx-table-modal-inset,24px); left:var(--cdx-table-modal-inset,24px); right:var(--cdx-table-modal-inset,24px); z-index:1102; height:var(--cdx-table-modal-header-h,48px); display:flex; align-items:center; justify-content:space-between; gap:12px; padding:0 12px 0 16px; border:1px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); border-bottom:0.5px solid var(--dsw-alias-border-l1,rgba(0,0,0,.06)); border-radius:14px 14px 0 0; background:var(--dsw-alias-bg-layer-2,#fff); }
.cdx-table-modal-title { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:14px; line-height:20px; font-weight:500; color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-table-modal-close.cdx-table-modal-close { flex:none; height:34px; min-height:34px; padding:0 12px; font-size:13px; border-radius:9px; }
.cdx-msg-actions { display:flex; align-items:center; gap:2px; margin-top:4px; }
.cdx-msg-action.cdx-msg-action { height:26px; min-height:26px; padding:0 8px; font-size:12px; line-height:18px; border-radius:8px; color:var(--dsw-alias-label-tertiary,#81858c); gap:4px; }
.cdx-msg-error { margin-top:12px; padding:10px 14px; border-radius:12px; border:0.5px solid var(--dsw-alias-state-error-primary,#d64545); background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#d64545) 6%, transparent); color:var(--dsw-alias-state-error-primary,#d64545); font-size:13px; line-height:20px; white-space:pre-wrap; overflow-wrap:anywhere; }
.cdx-turn-note { margin-top:8px; display:flex; align-items:center; gap:6px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-thinking { display:flex; align-items:center; gap:6px; width:fit-content; max-width:100%; min-width:0; margin:8px 0; font-size:12px; line-height:18px; white-space:nowrap; color:var(--dsw-alias-label-secondary,#61666b); }
.cdx-thinking-text { min-width:0; overflow:hidden; text-overflow:ellipsis; }
.cdx-thinking-dots { display:inline-flex; align-items:center; flex:none; gap:3px; }
.cdx-thinking.waiting .cdx-thinking-dots { display:none; }
.cdx-thinking-dots > span { width:4px; height:4px; border-radius:50%; background:currentColor; animation:cdx-thinking-pulse 1.2s infinite ease-in-out; }
.cdx-thinking-dots > span:nth-child(2) { animation-delay:.15s; }
.cdx-thinking-dots > span:nth-child(3) { animation-delay:.3s; }
@keyframes cdx-thinking-pulse { 0%, 70%, 100% { opacity:.25; } 35% { opacity:1; } }
.cdx-terminal-wrap { margin-top:8px; min-width:0; }
.cdx-terminal { max-width:100%; }
.cdx-tool-card { border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); background:var(--dsw-alias-bg-layer-1,#fff); border-radius:14px; padding:3px 10px; margin-top:8px; font-size:13px; line-height:20px; color:var(--dsw-alias-label-primary,#0f1115); box-shadow:0 1px 2px rgba(0,0,0,.02); min-width:0; }
.cdx-tool-sub { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--dsw-alias-label-tertiary,#81858c); font-size:12px; }
.cdx-tool-badge.cdx-tool-badge { flex:none; }
.cdx-tool-body { display:flex; flex-direction:column; gap:8px; padding:2px 0 9px; min-width:0; }
.cdx-tool-note { font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary,#81858c); padding:0 2px; }
.cdx-file-change { display:flex; flex-direction:column; gap:6px; min-width:0; }
.cdx-file-row { display:flex; align-items:center; gap:8px; min-width:0; font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:12px; line-height:18px; }
.cdx-file-path { flex:1; min-width:0; overflow-wrap:anywhere; }
.cdx-reasoning-row { margin-top:6px; padding:0 2px; min-width:0; }
.cdx-reasoning-preview { color:var(--dsw-alias-label-tertiary,#81858c); font-size:12.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
.cdx-reasoning-text { padding:4px 0 8px; color:var(--dsw-alias-label-secondary,#61666b); font-size:13px; line-height:22px; overflow-wrap:anywhere; min-width:0; }
.cdx-plan-card { margin-top:10px; border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); border-radius:14px; padding:10px 12px; display:flex; flex-direction:column; gap:6px; background:var(--dsw-alias-bg-layer-1,#fff); }
.cdx-plan-title { display:flex; align-items:center; gap:6px; font-size:13px; font-weight:500; }
.cdx-plan-step { display:flex; align-items:flex-start; gap:8px; font-size:13px; line-height:20px; color:var(--dsw-alias-label-secondary,#61666b); }
.cdx-plan-step-text { min-width:0; overflow-wrap:anywhere; }

/* ---------------- approvals ---------------- */
.cdx-approvals { display:flex; flex-direction:column; gap:8px; margin-bottom:10px; max-height:50vh; overflow-y:auto; scrollbar-width:thin; }
.cdx-approvals[hidden] { display:none; }
.cdx-pending-header { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:6px; padding:4px 6px 4px 12px; border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); border-radius:12px; background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-secondary,#61666b); font-size:12px; line-height:18px; }
.cdx-pending-title { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cdx-pending-toggle.cdx-pending-toggle { flex:none; height:26px; min-height:26px; padding:0 8px; font-size:12px; gap:4px; border-radius:8px; color:var(--dsw-alias-label-secondary,#61666b); }
.cdx-approval { border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); background:var(--dsw-alias-bg-layer-1,#fff); border-radius:16px; padding:12px 14px; box-shadow:0 4px 16px rgba(0,0,0,.04); min-width:0; }
.cdx-approval-title { display:flex; align-items:center; gap:8px; font-size:13.5px; font-weight:600; line-height:20px; margin-bottom:6px; }
.cdx-approval-icon { display:inline-flex; color:var(--dsw-alias-label-secondary,#61666b); flex:none; }
.cdx-approval-text { font-size:13px; line-height:20px; color:var(--dsw-alias-label-secondary,#61666b); white-space:pre-wrap; overflow-wrap:anywhere; margin-bottom:4px; }
.cdx-approval-command { margin:6px 0 8px; padding:8px 10px; border-radius:10px; background:var(--dsw-alias-bg-module-platform,#f5f6f7); border:0.5px solid var(--dsw-alias-border-l1,rgba(0,0,0,.04)); font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:12px; line-height:1.6; white-space:pre-wrap; overflow-wrap:anywhere; max-height:180px; overflow-y:auto; color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-approval-meta { display:flex; flex-direction:column; gap:3px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary,#81858c); margin-bottom:4px; overflow-wrap:anywhere; }
.cdx-approval-meta-line { overflow-wrap:anywhere; }
.cdx-permission-lines { display:flex; flex-direction:column; gap:4px; margin:6px 0 4px; }
.cdx-permission-line { display:flex; align-items:flex-start; gap:8px; font-size:13px; line-height:20px; color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-permission-line-body { min-width:0; overflow-wrap:anywhere; }
.cdx-approval-files { margin-top:6px; display:flex; flex-direction:column; gap:6px; max-height:260px; overflow-y:auto; scrollbar-width:thin; }
.cdx-approval-actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:10px; }
.cdx-approval-btn.cdx-approval-btn { min-height:34px; }
.cdx-danger-btn.cdx-danger-btn { color:var(--dsw-alias-state-error-primary,#d64545); }
.cdx-danger-primary.cdx-danger-primary { background:var(--dsw-alias-state-error-primary,#d64545); color:#fff; border-color:transparent; }
.cdx-question-card .cdx-approval-title { margin-bottom:8px; }
.cdx-question { border-top:1px solid var(--dsw-alias-border-l1,rgba(0,0,0,.06)); padding:10px 0 2px; display:flex; flex-direction:column; gap:6px; }
.cdx-question:first-of-type { border-top:none; padding-top:0; }
.cdx-question-head { display:flex; flex-direction:column; align-items:flex-start; gap:4px; }
.cdx-question-text { font-size:13.5px; line-height:21px; color:var(--dsw-alias-label-primary,#0f1115); font-weight:500; overflow-wrap:anywhere; }
.cdx-options { display:flex; flex-direction:column; gap:6px; margin-top:2px; }
.cdx-option { display:flex; align-items:flex-start; gap:9px; width:100%; min-height:42px; padding:8px 10px; border-radius:12px; border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-primary,#0f1115); text-align:left; cursor:pointer; font-size:13px; line-height:20px; }
.cdx-option.selected { border-color:var(--dsw-alias-state-business-primary,#4176e6); background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#4176e6) 8%, var(--dsw-alias-bg-layer-1,#fff)); }
.cdx-option:disabled { opacity:.55; cursor:default; }
.cdx-option-radio { flex:none; width:16px; height:16px; margin-top:2px; border-radius:50%; border:1.5px solid var(--dsw-alias-border-l4,rgba(0,0,0,.3)); position:relative; }
.cdx-option.selected .cdx-option-radio { border-color:var(--dsw-alias-state-business-primary,#4176e6); }
.cdx-option.selected .cdx-option-radio::after { content:''; position:absolute; inset:3px; border-radius:50%; background:var(--dsw-alias-state-business-primary,#4176e6); }
.cdx-option-body { display:flex; flex-direction:column; gap:2px; min-width:0; flex:1; }
.cdx-option-label { font-weight:500; overflow-wrap:anywhere; }
.cdx-option-desc { font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary,#81858c); overflow-wrap:anywhere; }
.cdx-question-other { display:flex; flex-direction:column; gap:6px; margin-top:2px; }
.cdx-question-input { display:flex; width:100%; }
.cdx-question-input input { font-size:13px; }

/* ---------------- composer ---------------- */
.cdx-composer-wrap { position:relative; flex:none; padding:0 16px 6px; background:var(--dsw-alias-bg-base,#fff); }
.cdx-jump-bottom.cdx-jump-bottom { position:absolute; top:-44px; left:50%; transform:translateX(-50%); z-index:3; height:32px; min-height:32px; padding:0 12px; border-radius:999px; border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); align-items:center; gap:4px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary,#61666b); background:var(--dsw-alias-bg-layer-1,#fff); box-shadow:0 2px 10px rgba(0,0,0,.1); white-space:nowrap; }
.cdx-composer-column { max-width:1794px; margin:0 auto; width:100%; min-width:0; }
.cdx-alert { display:flex; align-items:flex-start; gap:8px; margin-bottom:8px; padding:9px 10px 9px 12px; border-radius:12px; border:0.5px solid var(--dsw-alias-state-error-primary,#d64545); background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#d64545) 6%, transparent); color:var(--dsw-alias-state-error-primary,#d64545); font-size:12.5px; line-height:19px; overflow-wrap:anywhere; }
.cdx-alert-text { flex:1; min-width:0; white-space:pre-wrap; }
.cdx-alert-close.cdx-alert-close { flex:none; width:24px; height:24px; min-width:24px; padding:0; color:inherit; }
.cdx-copy-notice { display:flex; align-items:center; gap:6px; margin-bottom:8px; padding:6px 10px 6px 12px; border-radius:12px; border:0.5px solid color-mix(in srgb, var(--dsw-alias-state-success-primary,#16a34a) 45%, transparent); background:color-mix(in srgb, var(--dsw-alias-state-success-primary,#16a34a) 8%, transparent); color:var(--dsw-alias-label-secondary,#61666b); font-size:12px; line-height:18px; }
.cdx-copy-notice-icon { display:inline-flex; flex:none; color:var(--dsw-alias-state-success-primary,#16a34a); }
.cdx-copy-notice-text { min-width:0; overflow-wrap:anywhere; }
.cdx-catalog-notice { display:flex; align-items:center; gap:8px; margin-bottom:8px; padding:6px 8px 6px 12px; border-radius:12px; border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-secondary,#61666b); font-size:12px; line-height:18px; }
.cdx-catalog-notice.error { border-color:var(--dsw-alias-state-error-primary,#d64545); background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#d64545) 6%, transparent); color:var(--dsw-alias-state-error-primary,#d64545); }
.cdx-catalog-notice-text { flex:1; min-width:0; white-space:pre-wrap; overflow-wrap:anywhere; }
.cdx-catalog-retry.cdx-catalog-retry { flex:none; height:24px; min-height:24px; padding:0 8px; color:inherit; font-size:12px; }
.cdx-composer { display:flex; flex-direction:column; min-height:98px; padding:8px 0 0; border-radius:28px; background:var(--dsw-alias-bg-layer-1,#fff); box-shadow:0 0 0 0.5px rgba(0,0,0,.1),0 4px 16px rgba(0,0,0,.03),0 0 24px rgba(0,0,0,.03); min-width:0; }
.cdx-textarea { width:100%; min-height:36px; max-height:200px; margin:0; padding:4px 20px 0; border:none; outline:none; resize:none; background:transparent; color:var(--dsw-alias-label-primary,#0f1115); font-size:var(--dsh-content-font-size,14px); line-height:24px; overflow-y:auto; }
.cdx-composer.drop-target { background:color-mix(in srgb, var(--dsw-alias-state-success-primary,#16a34a) 6%, var(--dsw-alias-bg-layer-1,#fff)); box-shadow:0 0 0 1px var(--dsw-alias-state-success-primary,#16a34a), 0 4px 16px rgba(0,0,0,.03), 0 0 24px rgba(0,0,0,.03); }
.cdx-textarea::placeholder { color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-attachments { display:flex; flex-wrap:wrap; gap:6px; padding:2px 18px 6px; min-width:0; }
.cdx-attachment { display:inline-flex; align-items:center; gap:8px; min-width:0; max-width:100%; padding:4px 4px 4px 6px; border-radius:12px; border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); background:var(--dsw-alias-bg-layer-2,#f5f6f7); color:var(--dsw-alias-label-primary,#0f1115); font-size:12px; line-height:18px; }
.cdx-attachment-thumb { flex:none; width:28px; height:28px; border-radius:8px; object-fit:cover; background:var(--dsw-alias-bg-layer-1,#fff); }
.cdx-attachment-fileicon { flex:none; width:28px; height:28px; display:inline-flex; align-items:center; justify-content:center; border-radius:8px; background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-secondary,#61666b); }
.cdx-attachment-name { min-width:0; max-width:180px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cdx-attachment-size { flex:none; color:var(--dsw-alias-label-tertiary,#81858c); font-size:11px; }
.cdx-attachment-remove.cdx-attachment-remove { flex:none; width:24px; height:24px; min-width:24px; padding:0; border-radius:8px; color:var(--dsw-alias-label-secondary,#61666b); }
.cdx-attach-btn.cdx-attach-btn { flex:none; height:28px; min-height:28px; padding:0 8px; font-size:12px; border-radius:10px; gap:4px; color:var(--dsw-alias-label-secondary,#61666b); }
.cdx-file-input { display:none; }
.cdx-composer-bar { display:flex; align-items:flex-end; justify-content:space-between; gap:8px; padding:6px 14px 10px 18px; min-width:0; }
.cdx-composer-meta { display:flex; align-items:center; flex-wrap:wrap; gap:6px; min-width:0; flex:1; }
.cdx-picker { display:inline-flex; min-width:0; max-width:100%; }
.cdx-picker-trigger { display:inline-flex; align-items:center; gap:4px; height:28px; max-width:100%; padding:0 8px; border-radius:10px; border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); background:transparent; color:var(--dsw-alias-label-secondary,#61666b); font-size:12px; line-height:18px; cursor:pointer; }
.cdx-picker-trigger:disabled { opacity:.45; cursor:default; }
.cdx-picker-trigger:active { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); }
.cdx-picker-icon { display:inline-flex; align-items:center; flex:none; color:currentColor; }
.cdx-picker-label { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cdx-picker-chevron { flex:none; opacity:.65; transition:transform .12s ease; }
.cdx-picker-chevron.open { transform:rotate(180deg); }
.cdx-settings-btn.cdx-settings-btn { flex:none; height:28px; min-height:28px; padding:0 8px; font-size:12px; border-radius:10px; gap:4px; color:var(--dsw-alias-label-secondary,#61666b); }
.cdx-settings-btn.active.cdx-settings-btn { color:var(--dsw-alias-state-business-primary,#4176e6); background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#4176e6) 8%, transparent); box-shadow:inset 0 0 0 0.5px color-mix(in srgb, var(--dsw-alias-state-business-primary,#4176e6) 45%, transparent); }
.cdx-settings-refresh-models.cdx-settings-refresh-models { min-width:112px; justify-content:center; }
.cdx-settings-dialog.cdx-settings-dialog { max-height:100%; }
.cdx-settings-content.cdx-settings-content { min-height:0; overflow:hidden; }
.cdx-settings-content.cdx-settings-content > :last-child { flex:1 1 auto; min-height:0; overflow-y:auto; }
.cdx-settings-body { display:flex; flex-direction:column; min-width:0; }
.cdx-settings-row { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px 14px; padding:11px 0; border-bottom:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); min-width:0; }
.cdx-settings-row:last-child { border-bottom:none; }
.cdx-settings-row-text { flex:1 1 190px; min-width:0; display:flex; flex-direction:column; gap:2px; }
.cdx-settings-row-title { font-size:13px; line-height:20px; font-weight:500; color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-settings-row-desc { font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary,#81858c); overflow-wrap:anywhere; }
.cdx-settings-row-control { flex:0 0 auto; display:flex; align-items:center; justify-content:flex-end; gap:8px; min-width:0; max-width:100%; }
.cdx-settings-active-turn { max-width:100%; font-size:12px; line-height:18px; font-weight:500; color:var(--dsw-alias-label-secondary,#61666b); text-align:right; overflow-wrap:anywhere; }
.cdx-settings-row-stack .cdx-settings-row-control { flex:1 1 100%; justify-content:flex-start; }
.cdx-settings-cwd-btn.cdx-settings-cwd-btn { height:32px; min-height:32px; padding:0 12px; font-size:12px; border-radius:10px; }
.cdx-account-section { display:flex; flex-direction:column; gap:8px; min-width:0; padding:13px 0 2px; }
.cdx-account-title { margin:0; font-size:13px; line-height:20px; font-weight:600; color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-account-status { margin:0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary,#61666b); overflow-wrap:anywhere; }
.cdx-account-actions { display:flex; flex-wrap:wrap; align-items:center; gap:8px; min-width:0; }
.cdx-account-btn.cdx-account-btn, .cdx-account-refresh.cdx-account-refresh, .cdx-account-logout.cdx-account-logout, .cdx-account-copy.cdx-account-copy, .cdx-account-cancel.cdx-account-cancel { height:32px; min-height:32px; padding:0 12px; font-size:12px; border-radius:10px; }
.cdx-account-login { display:flex; flex-direction:column; align-items:flex-start; gap:8px; min-width:0; padding:10px 12px; border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); border-radius:12px; background:var(--dsw-alias-bg-layer-1,#fff); }
.cdx-account-code-row { display:flex; flex-wrap:wrap; align-items:center; gap:8px; min-width:0; }
.cdx-account-code { font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size:16px; line-height:24px; font-weight:600; letter-spacing:.5px; padding:3px 8px; border-radius:8px; background:var(--dsw-alias-bg-layer-2,#f5f6f8); color:var(--dsw-alias-label-primary,#0f1115); overflow-wrap:anywhere; user-select:all; -webkit-user-select:all; }
.cdx-account-link { align-self:flex-start; font-size:12px; line-height:18px; color:var(--dsw-alias-state-business-primary,#4176e6); text-decoration:underline; text-underline-offset:2px; overflow-wrap:anywhere; }
.cdx-account-note, .cdx-account-message { margin:0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary,#81858c); overflow-wrap:anywhere; }
.cdx-account-message:empty { display:none; }
.cdx-account-banner { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:8px; padding:8px 10px 8px 12px; border-radius:12px; border:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); background:var(--dsw-alias-bg-layer-2,#f5f6f8); color:var(--dsw-alias-label-secondary,#61666b); font-size:12px; line-height:18px; }
.cdx-account-banner-text { flex:1 1 180px; min-width:0; overflow-wrap:anywhere; }
.cdx-account-banner-btn.cdx-account-banner-btn { flex:none; height:28px; min-height:28px; padding:0 10px; font-size:12px; border-radius:9px; }
.cdx-dialog-body { display:flex; flex-direction:column; gap:8px; min-width:0; width:100%; }
.cdx-cwd-input { display:flex; width:100%; height:36px; }
.cdx-cwd-input input { width:100%; font-size:14px; }
.cdx-cwd-row { display:flex; align-items:center; gap:8px; min-width:0; width:100%; }
.cdx-cwd-row .cdx-cwd-input { flex:1 1 auto; min-width:0; width:auto; }
.cdx-dialog-hint { font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary,#81858c); }
.cdx-dialog-error { font-size:12px; line-height:18px; color:var(--dsw-alias-state-error-primary,#d64545); }
.cdx-workspace-manager-dialog.cdx-workspace-manager-dialog { max-height:100%; }
.cdx-workspace-manager-content.cdx-workspace-manager-content { min-height:0; overflow:hidden; }
.cdx-workspace-manager-content.cdx-workspace-manager-content > :last-child { flex:1 1 auto; min-height:0; overflow-y:auto; }
.cdx-workspace-manager { display:flex; flex-direction:column; gap:8px; min-width:0; }
.cdx-wm-add { display:flex; align-items:center; flex-wrap:wrap; gap:8px; min-width:0; }
.cdx-wm-add-input { flex:1 1 140px; min-width:0; height:36px; }
.cdx-wm-add-input input { font-size:13px; }
.cdx-wm-add-btn.cdx-wm-add-btn { flex:none; height:36px; min-height:36px; padding:0 12px; font-size:13px; border-radius:10px; gap:4px; }
.cdx-wm-browse-btn.cdx-wm-browse-btn, .cdx-dir-picker-btn.cdx-dir-picker-btn { flex:none; width:36px; min-width:36px; height:36px; min-height:36px; padding:0; border-radius:10px; }
.cdx-wm-filter-row { display:flex; align-items:center; gap:6px; min-width:0; }
.cdx-wm-filter-input { flex:1 1 auto; min-width:0; height:36px; }
.cdx-wm-filter-input input { font-size:13px; }
.cdx-wm-filter-clear.cdx-wm-filter-clear { flex:none; width:30px; min-width:30px; height:30px; min-height:30px; padding:0; border-radius:9px; }
.cdx-wm-order-lock-hint { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); white-space:nowrap; border:0; }
.cdx-wm-tree-bulk.cdx-wm-tree-bulk { flex:none; height:30px; min-height:30px; padding:0 8px; font-size:12px; border-radius:9px; white-space:nowrap; }
.cdx-wm-tree-toggle { flex:none; display:inline-flex; align-items:center; justify-content:center; width:24px; height:30px; padding:0; border:none; border-radius:6px; background:transparent; color:var(--dsw-alias-label-tertiary,#81858c); cursor:pointer; }
.cdx-wm-tree-toggle:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); color:var(--dsw-alias-label-primary,#0f1115); }
.cdx-wm-tree-toggle:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary,#4176e6); outline-offset:-2px; }
.cdx-wm-tree-spacer { flex:none; width:24px; height:30px; }
.cdx-wm-removed { display:flex; flex-direction:column; gap:4px; margin-top:6px; padding-top:8px; border-top:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); min-width:0; }
.cdx-wm-removed-heading { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:4px 6px; min-width:0; }
.cdx-wm-removed-title { flex:none; font-size:12px; line-height:18px; font-weight:600; color:var(--dsw-alias-label-secondary,#5c6068); }
.cdx-wm-removed-hint { display:block; font-size:11px; line-height:16px; color:var(--dsw-alias-label-tertiary,#81858c); overflow-wrap:anywhere; }
.cdx-wm-removed-row { display:flex; align-items:center; gap:8px 12px; padding:6px 0; border-bottom:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); min-width:0; }
.cdx-wm-removed-row:last-child { border-bottom:none; }
.cdx-wm-restore.cdx-wm-restore { flex:none; height:30px; min-height:30px; padding:0 8px; font-size:12px; border-radius:9px; }
.cdx-wm-list { display:flex; flex-direction:column; min-width:0; margin-top:4px; }
.cdx-wm-row { position:relative; display:flex; align-items:center; flex-wrap:wrap; gap:8px 12px; padding:9px 0; border-bottom:0.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.12)); min-width:0; }
.cdx-wm-row:last-child { border-bottom:none; }
.cdx-wm-row[data-dragging] { opacity:.5; }
.cdx-wm-row[data-drop-target]::after { position:absolute; right:6px; left:6px; height:2px; border-radius:1px; background:var(--dsw-alias-state-business-primary,#4176e6); content:''; pointer-events:none; }
.cdx-wm-row[data-drop-target='before']::after { top:-1px; }
.cdx-wm-row[data-drop-target='after']::after { bottom:-2px; }
.cdx-wm-row:first-child[data-drop-target='before']::after { top:0; }
.cdx-wm-row:last-child[data-drop-target='after']::after { bottom:0; }
.cdx-wm-drag { flex:none; display:inline-flex; align-items:center; justify-content:center; width:24px; height:30px; border-radius:6px; color:var(--dsw-alias-label-tertiary,#81858c); cursor:grab; user-select:none; -webkit-user-select:none; }
.cdx-wm-drag.is-locked { opacity:.35; cursor:not-allowed; }
.cdx-wm-main { flex:1 1 180px; min-width:0; display:flex; flex-direction:column; gap:2px; }
.cdx-wm-heading { display:flex; align-items:center; flex-wrap:wrap; gap:4px 6px; min-width:0; }
.cdx-wm-title { font-size:13px; line-height:20px; font-weight:500; color:var(--dsw-alias-label-primary,#0f1115); overflow-wrap:anywhere; }
.cdx-wm-default-badge { flex:none; display:inline-block; padding:0 5px; border-radius:999px; font-size:11px; line-height:17px; font-weight:500; color:var(--dsw-alias-state-business-primary,#4176e6); background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#4176e6) 12%, transparent); }
.cdx-wm-current-badge { flex:none; display:inline-block; padding:0 5px; border-radius:999px; font-size:11px; line-height:17px; font-weight:500; color:color-mix(in srgb, var(--dsw-alias-state-success-primary,#16a34a) 48%, var(--dsw-alias-label-primary,#0f1115)); background:color-mix(in srgb, var(--dsw-alias-state-success-primary,#16a34a) 12%, transparent); }
.cdx-wm-path { font-size:11.5px; line-height:17px; color:var(--dsw-alias-label-tertiary,#81858c); overflow-wrap:anywhere; }
.cdx-wm-actions { flex:none; display:flex; align-items:center; flex-wrap:wrap; gap:4px; max-width:100%; }
.cdx-wm-action.cdx-wm-action { height:30px; min-height:30px; padding:0 8px; font-size:12px; border-radius:9px; }
.cdx-wm-order.cdx-wm-order { width:30px; min-width:30px; padding:0; }
.cdx-wm-default.is-default { color:var(--dsw-alias-state-business-primary,#4176e6); }
.cdx-wm-rename { flex:1 1 100%; display:flex; align-items:center; flex-wrap:wrap; gap:6px; min-width:0; }
.cdx-wm-rename-input { flex:1 1 160px; min-width:110px; height:34px; }
.cdx-wm-rename-input input { font-size:13px; }
.cdx-wm-add-input input, .cdx-wm-rename-input input, .cdx-wm-filter-input input { align-self:stretch; height:100%; }
.cdx-cwd-field { display:flex; flex:1; min-width:120px; max-width:340px; }
.cdx-cwd-field input { font-size:12px; }
.cdx-cwd-field.cdx-settings-cwd-field { flex:1 1 100%; min-width:0; max-width:none; height:38px; }
.cdx-cwd-row .cdx-settings-cwd-field { flex:1 1 auto; width:auto; min-width:0; max-width:none; }
.cdx-settings-cwd-row .cdx-dir-picker-btn { height:38px; min-height:38px; }
.cdx-settings-cwd-error { display:block; margin-top:4px; }
.cdx-composer-send { flex:none; display:flex; align-items:center; }
.cdx-send.cdx-send { flex:none; width:36px; height:36px; min-width:36px; padding:0; border-radius:50%; display:inline-flex; align-items:center; justify-content:center; background:var(--dsw-alias-label-primary,#0f1115); color:var(--dsw-alias-bg-base,#fff); border:none; }
.cdx-send.cdx-send:disabled { opacity:.28; cursor:default; }
.cdx-send.cdx-send:active { opacity:.86; }
.cdx-composer-foot { display:flex; justify-content:center; gap:6px; padding-top:6px; font-size:11px; line-height:16px; color:var(--dsw-alias-label-tertiary,#81858c); text-align:center; }
.cdx-menu-list { max-width:calc(100vw - 16px); }
.cdx-menu-icon { display:inline-flex; align-items:center; }

/* ---------------- responsive ---------------- */
@media (hover: hover) {
  .cdx-icon-btn:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); color:var(--dsw-alias-label-primary,#0f1115); }
  .cdx-thread:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); }
  .cdx-thread:hover .cdx-thread-pinbtn { opacity:1; pointer-events:auto; }
  .cdx-thread-pinbtn:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); color:var(--dsw-alias-label-primary,#0f1115); }
  .cdx-thread-pinbtn.pinned:hover { color:var(--dsw-alias-state-business-primary,#4176e6); }
  .cdx-picker-trigger:hover { background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); color:var(--dsw-alias-label-primary,#0f1115); }
  .cdx-jump-bottom.cdx-jump-bottom:not(:disabled):hover { background:var(--dsw-alias-bg-layer-1,#fff); color:var(--dsw-alias-label-primary,#0f1115); border-color:var(--dsw-alias-border-l2,rgba(0,0,0,.12)); }
  .cdx-msg-action.cdx-msg-action:not(:disabled):hover { color:var(--dsw-alias-label-primary,#0f1115); background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06)); }
  .cdx-option:hover { border-color:var(--dsw-alias-border-l3,rgba(0,0,0,.12)); }
  .cdx-danger-btn:hover { background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#d64545) 8%, transparent); }
  .cdx-wm-drag:hover { color:var(--dsw-alias-label-primary,#0f1115); }
  .cdx-wm-drag.is-locked:hover { color:var(--dsw-alias-label-tertiary,#81858c); }
}

@media (hover: none), (pointer: coarse) {
  .cdx-wm-drag { display:none; }
}

@media (max-width: 1000px) {
  .cdx-scroll { padding:12px 18px 10px; }
  .cdx-composer-wrap { padding:0 10px 6px; }
  .cdx-model-badge.cdx-model-badge { display:none; }
}

@media (max-width: 760px) {
  .cdx-root[data-mobile-pane="list"] .cdx-main { display:none; }
  .cdx-root[data-mobile-pane="chat"] .cdx-side { display:none; }
  .cdx-side { width:100%; border-right:none; }
  .cdx-side-swipe-edge { display:block; position:absolute; inset:0 auto 0 0; z-index:1; width:max(20px, env(safe-area-inset-left, 0px)); touch-action:pan-y; overscroll-behavior-x:contain; }
  .cdx-side-resizer { display:none; }
  .cdx-side-head { padding:12px 12px 8px; }
  .cdx-brand-row { padding:0 2px 8px; }
  .cdx-brand { font-size:16px; }
  .cdx-icon-btn.cdx-icon-btn { width:40px; height:40px; min-width:40px; border-radius:10px; }
  .cdx-workspace-row { margin-top:10px; }
  .cdx-workspace-caption { font-size:12.5px; line-height:18px; }
  .cdx-workspace-picker.cdx-workspace-picker { height:40px; min-height:40px; padding:0 10px; font-size:13px; }
  .cdx-wm-add-input { flex:1 1 100%; height:40px; }
  .cdx-wm-rename-input { height:40px; }
  .cdx-wm-filter-input { height:40px; }
  .cdx-wm-add-input input, .cdx-wm-rename-input input, .cdx-wm-filter-input input { font-size:16px; }
  .cdx-wm-filter-clear.cdx-wm-filter-clear { width:40px; min-width:40px; height:40px; min-height:40px; }
  .cdx-wm-tree-bulk.cdx-wm-tree-bulk { height:40px; min-height:40px; padding:0 10px; font-size:13px; }
  .cdx-wm-browse-btn.cdx-wm-browse-btn, .cdx-dir-picker-btn.cdx-dir-picker-btn { width:40px; min-width:40px; height:40px; min-height:40px; }
  .cdx-wm-add-btn.cdx-wm-add-btn { flex:1 1 auto; height:40px; min-height:40px; font-size:14px; }
  .cdx-wm-action.cdx-wm-action { height:40px; min-height:40px; padding:0 10px; font-size:13px; }
  .cdx-wm-order.cdx-wm-order { width:40px; min-width:40px; padding:0; }
  .cdx-wm-tree-toggle { width:30px; height:40px; }
  .cdx-wm-tree-spacer { width:30px; height:40px; }
  .cdx-wm-restore.cdx-wm-restore { height:40px; min-height:40px; padding:0 12px; font-size:13px; }
  .cdx-new-btn.cdx-new-btn { height:44px; font-size:15px; }
  .cdx-search-row { margin-top:10px; }
  .cdx-search { margin-top:0; height:40px; padding:0 10px; }
  .cdx-search input { align-self:stretch; height:100%; font-size:16px; }
  .cdx-search-row .cdx-search input { padding-right:42px; }
  .cdx-search-clear.cdx-search-clear { right:3px; width:34px; height:34px; min-width:34px; }
  .cdx-search-date { font-size:12.5px; line-height:18px; }
  .cdx-search-date-input { height:34px; font-size:13px; }
  .cdx-search-date-clear.cdx-search-date-clear { width:34px; height:34px; min-width:34px; }
  .cdx-search-date-error { font-size:12.5px; line-height:18px; }
  .cdx-thread { min-height:52px; padding:0; border-radius:12px; }
  .cdx-thread-open { min-height:52px; padding:10px 4px 10px 12px; }
  .cdx-thread-pinbtn { width:40px; height:40px; min-width:40px; margin-right:6px; border-radius:10px; }
  .cdx-thread-title { font-size:14px; line-height:21px; }
  .cdx-archived-row { min-height:52px; padding:6px 4px 6px 12px; }
  .cdx-archived-row-title { font-size:14px; line-height:21px; }
  .cdx-archived-restore.cdx-archived-restore { height:34px; min-height:34px; padding:0 10px; font-size:13px; }
  .cdx-load-more.cdx-load-more { height:40px; min-height:40px; padding:0 14px; font-size:13px; }
  .cdx-load-error { margin:10vh auto 0; padding:16px 14px 14px; border-radius:14px; }
  .cdx-load-retry.cdx-load-retry { height:40px; min-height:40px; padding:0 18px; font-size:14px; }
  .cdx-side-foot { padding:10px 14px 12px; }
  .cdx-header { position:relative; z-index:2; padding:8px 10px 0; }
  .cdx-title-row { min-height:40px; gap:8px; }
  .cdx-title-cluster { gap:4px; }
  .cdx-back-btn.cdx-back-btn { display:inline-flex; width:40px; height:40px; min-width:40px; padding:0; }
  .cdx-title { font-size:15px; line-height:22px; }
  .cdx-conn-label { display:none; }
  .cdx-usage-limit { margin-top:6px; padding:7px 10px; font-size:12px; line-height:17px; }
  .cdx-tabs { margin-top:6px; padding-left:6px; height:24px; }
  .cdx-scroll { padding:12px 12px 8px; }
  .cdx-column { padding-bottom:8px; }
  .cdx-welcome { padding:14vh 12px 32px; }
  .cdx-welcome-title { font-size:20px; }
  .cdx-msg-user { margin-top:6px; }
  .cdx-msg-user-stack { max-width:88%; }
  .cdx-bubble { max-width:88%; }
  .cdx-msg-assistant { margin-top:14px; line-height:23px; }
  .cdx-msg-action.cdx-msg-action { height:34px; min-height:34px; padding:0 9px; font-size:13px; }
  .cdx-tool-card { padding:2px 8px; }
  .cdx-tool-sub { max-width:100%; }
  .cdx-composer-wrap { z-index:2; padding:0 6px max(6px, env(safe-area-inset-bottom)); }
  .cdx-jump-bottom.cdx-jump-bottom { top:-48px; height:40px; min-height:40px; padding:0 14px; font-size:13px; }
  .cdx-composer { border-radius:24px; min-height:92px; padding-top:7px; }
  .cdx-textarea { padding:2px 14px 0; max-height:160px; font-size:16px; line-height:24px; }
  .cdx-attachments { padding:2px 12px 4px; }
  .cdx-attachment-name { max-width:140px; }
  .cdx-msg-file-name { max-width:180px; }
  .cdx-attachment-remove.cdx-attachment-remove { width:32px; height:32px; min-width:32px; }
  .cdx-attach-btn.cdx-attach-btn { height:34px; min-height:34px; padding:0 9px; font-size:13px; }
  .cdx-composer-bar { padding:6px 10px 9px; gap:6px; align-items:flex-end; }
  .cdx-composer-meta { gap:5px 6px; }
  .cdx-picker-trigger { height:34px; padding:0 9px; font-size:13px; border-radius:10px; }
  .cdx-picker-label { max-width:132px; }
  .cdx-settings-btn.cdx-settings-btn { height:34px; min-height:34px; padding:0 9px; font-size:13px; }
  .cdx-settings-row { padding:10px 0; }
  .cdx-settings-row-control .cdx-picker-trigger { max-width:100%; }
  .cdx-settings-cwd-btn.cdx-settings-cwd-btn { height:34px; min-height:34px; padding:0 14px; font-size:13px; }
  .cdx-account-section { padding:11px 0 2px; }
  .cdx-account-btn.cdx-account-btn, .cdx-account-refresh.cdx-account-refresh, .cdx-account-logout.cdx-account-logout, .cdx-account-copy.cdx-account-copy, .cdx-account-cancel.cdx-account-cancel { height:40px; min-height:40px; padding:0 14px; font-size:13px; }
  .cdx-account-code { font-size:20px; line-height:28px; }
  .cdx-account-banner-btn.cdx-account-banner-btn { height:34px; min-height:34px; padding:0 12px; font-size:13px; }
  .cdx-cwd-field.cdx-settings-cwd-field { flex:1 1 100%; max-width:none; min-width:0; height:40px; padding:0 10px; }
  .cdx-cwd-row .cdx-settings-cwd-field { flex:1 1 auto; width:auto; }
  .cdx-cwd-field input { align-self:stretch; height:100%; font-size:16px; }
  .cdx-question-input { height:40px; padding:0 10px; }
  .cdx-question-input input { align-self:stretch; height:100%; font-size:16px; }
  .cdx-cwd-input { height:40px; }
  .cdx-cwd-input input { font-size:16px; }
  .cdx-send.cdx-send { width:40px; height:40px; min-width:40px; }
  .cdx-pending-toggle.cdx-pending-toggle { height:34px; min-height:34px; padding:0 10px; font-size:13px; }
  .cdx-composer-foot { display:none; }
  .cdx-approval { padding:11px 12px; }
  .cdx-approvals { max-height:52vh; }
  .cdx-approval-btn.cdx-approval-btn { min-height:40px; }
  .cdx-option { min-height:46px; }
  .cdx-question-input input { font-size:16px; }
  .cdx-approvals .cdx-approval-btn { flex:1 1 auto; }
  .cdx-markdown { --cdx-table-modal-inset:8px; --cdx-table-modal-header-h:56px; }
  .cdx-table-toolbar { padding:0 8px 0 12px; }
  .cdx-table-expand.cdx-table-expand { height:36px; min-height:36px; padding:0 12px; font-size:13px; }
  .cdx-table-modal-close.cdx-table-modal-close { height:40px; min-height:40px; }
}

@media (hover: none) {
  .cdx-thread-pinbtn { opacity:1; pointer-events:auto; }
}

@media (pointer: coarse) {
  .cdx-textarea, .cdx-search input, .cdx-cwd-field input, .cdx-question-input input, .cdx-cwd-input input { font-size:16px; }
  .cdx-thread-pinbtn { width:40px; height:40px; min-width:40px; border-radius:10px; }
}

@media (prefers-reduced-motion: reduce) {
  .cdx-thread-spinner { animation:none; }
  .cdx-thinking-dots > span { animation:none; opacity:.7; }
}
`

// ---------------------------------------------------------------- helpers

function asRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null
}

function createRpcConnectionId() {
  try {
    if (typeof crypto !== 'undefined') {
      if (typeof crypto.randomUUID === 'function') return crypto.randomUUID().replace(/-/g, '')
      if (typeof crypto.getRandomValues === 'function') {
        const bytes = new Uint8Array(16)
        crypto.getRandomValues(bytes)
        return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
      }
    }
  } catch { /* 回退到页面内随机标识 */ }
  return `client-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

const RPC_CONNECTION_ID = createRpcConnectionId()

const THREAD_DEVELOPER_INSTRUCTIONS = [
  '## Local files and images in this UI',
  'This UI renders Markdown in assistant replies, reasoning summaries, and plan items.',
  '- To link a local file, use a Markdown link with an absolute host path (for example `/abs/path/file.txt` or `C:/work/file.txt`). If the target path contains spaces, wrap the target in angle brackets. Do not use a `file://` URL or a hand-built `/api/file` URL.',
  '- To show a local image inline, use Markdown image syntax with an absolute host path or a path relative to the conversation working directory. Prefer `.png`, `.jpg`, `.jpeg`, `.gif`, or `.webp` files and give meaningful alt text.',
  '- Use these forms only for files relevant to the task or requested by the user.',
  '## Steering while a turn runs',
  'While a turn is running, the user can send additional text through the normal composer. Treat that text as steering instructions for the current task.',
].join('\n')

function withThreadDeveloperInstructions(method, params) {
  if (method !== 'thread/start' && method !== 'thread/resume' && method !== 'thread/fork') return params
  if (!params || typeof params !== 'object' || Array.isArray(params)) return params
  const existing = params.developerInstructions
  if (existing !== undefined && existing !== null && typeof existing !== 'string') return params
  const parts = []
  if (typeof existing === 'string' && existing.trim() !== '') parts.push(existing.trim())
  parts.push(THREAD_DEVELOPER_INSTRUCTIONS)
  return { ...params, developerInstructions: parts.join('\n\n') }
}

async function rpc(method, params, audit) {
  const requestParams = withThreadDeveloperInstructions(method, params)
  const response = await fetch(`${API}/rpc`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ method, params: requestParams || {}, ...(audit ? { audit } : {}) }),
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
    const failure = new Error(message)
    if (err && typeof err === 'object') {
      if (err.code !== undefined) failure.code = err.code
      if (err.data !== undefined) failure.data = err.data
      if (err.codexErrorInfo !== undefined) failure.codexErrorInfo = err.codexErrorInfo
    }
    throw failure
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

const PINNED_THREADS_STORAGE_KEY = 'dsh-codex-pinned-threads-v1'
const HIDDEN_TOOL_ACTIVITY_STORAGE_KEY = 'dsh-codex-tool-activity-hidden-v1'
const NEW_THREAD_TOOL_ACTIVITY_STORAGE_KEY = 'dsh-codex-new-thread-tool-activity-v1'
const CHAT_PREFS_STORAGE_KEY = 'dsh-codex-chat-prefs-v1'
const MESSAGE_TIMES_STORAGE_KEY = 'dsh-codex-message-times-v1'
const MESSAGE_TIMES_LIMIT = 2000
const TURN_MODELS_STORAGE_KEY = 'dsh-codex-turn-models-v1'
const TURN_MODELS_LIMIT = 2000
const TURN_MODEL_UNAVAILABLE_LABEL = '模型未记录'
const TURN_MODEL_UNAVAILABLE_TITLE = '该回合使用的模型未记录，无法从当前设置推断'
const NEW_DRAFT_KEY = Symbol('new-draft')
const NEAR_BOTTOM_PX = 180
const SEARCH_DEBOUNCE_MS = 250
const SEARCH_JUMP_HIGHLIGHT_MS = 4000
const NON_TOOL_ACTIVITY_TYPES = new Set(['userMessage', 'agentMessage', 'reasoning', 'plan', 'contextCompaction', 'enteredReviewMode', 'exitedReviewMode'])

const USAGE_LIMIT_STORAGE_KEY = 'dsh-codex-usage-limit-v1'
const USAGE_LIMIT_REFRESH_MS = 30000
const USAGE_LIMIT_LEGACY_PATTERN = /\b(?:you(?:'|’)ve|you have) hit your usage limit\b|\busage limit (?:has been )?(?:reached|exceeded)\b|\binsufficient_quota\b/i

function validUsageReset(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 8640000000000 ? value : null
}

function normalizeStoredUsageLimit(saved) {
  if (!saved || typeof saved !== 'object') return null
  const accountId = typeof saved.accountId === 'string' ? saved.accountId : null
  const warning = saved.warning
  if (warning !== null && (!warning || typeof warning !== 'object')) return null
  return {
    accountId,
    warning: warning ? {
      limitName: typeof warning.limitName === 'string' ? warning.limitName.slice(0, 300) : '',
      resetsAt: validUsageReset(warning.resetsAt),
    } : null,
  }
}

function loadStoredUsageLimit() {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(USAGE_LIMIT_STORAGE_KEY)
    if (!raw) return null
    return normalizeStoredUsageLimit(JSON.parse(raw))
  } catch {
    return null
  }
}

function classifyUsageLimitError(error) {
  if (!error || typeof error !== 'object') return { exhausted: false, refresh: false }
  const info = error.codexErrorInfo || (error.data && typeof error.data === 'object' ? error.data.codexErrorInfo : undefined)
  const message = typeof error.message === 'string' ? error.message : ''
  // 普通限流、上下文超限和会话预算不是账户用量耗尽；旧版后端可能只返回文案。
  const exhausted = info === 'usageLimitExceeded' || (!info && USAGE_LIMIT_LEGACY_PATTERN.test(message))
  return { exhausted, refresh: exhausted || info === 'rateLimitExceeded' }
}

function applyUsageLimitsSnapshot(current, result) {
  const base = current && typeof current === 'object' ? current : { accountId: null, warning: null }
  let accountId = typeof base.accountId === 'string' ? base.accountId : null
  let warning = base.warning && typeof base.warning === 'object' ? base.warning : null
  if (!result || typeof result !== 'object') return { accountId, warning }
  const nextAccountId = typeof result.accountId === 'string' ? result.accountId : null
  if (nextAccountId) {
    const changed = accountId && accountId !== nextAccountId
    accountId = nextAccountId
    if (changed) warning = null
  }
  // 只有后端明确允许普通用量才能清除告警；稀疏快照、取整百分比和已过的重置时间都不算恢复。
  if (result.ordinaryUsageAllowed === true) return { accountId, warning: null }
  const byId = result.rateLimitsByLimitId && typeof result.rateLimitsByLimitId === 'object' && !Array.isArray(result.rateLimitsByLimitId)
    ? Object.values(result.rateLimitsByLimitId)
    : []
  const buckets = [result.rateLimits, ...byId].filter((bucket) => bucket && typeof bucket === 'object')
  const exhausted = buckets.filter((bucket) => bucket.rateLimitReachedType
    || bucket.spendControlReached === true
    || (bucket.individualLimit && bucket.individualLimit.remainingPercent === 0)
    || [bucket.primary, bucket.secondary].some((windowInfo) => windowInfo && windowInfo.usedPercent >= 100))
  if (result.ordinaryUsageAllowed !== false && exhausted.length === 0) return { accountId, warning }
  const resets = []
  for (const bucket of exhausted) {
    for (const windowInfo of [bucket.primary, bucket.secondary]) {
      if (windowInfo && windowInfo.usedPercent >= 100) resets.push(windowInfo.resetsAt)
    }
    if (bucket.individualLimit && bucket.individualLimit.remainingPercent === 0) resets.push(bucket.individualLimit.resetsAt)
  }
  const validResets = resets.map(validUsageReset).filter(Boolean)
  const names = [...new Set(exhausted.map((bucket) => bucket.limitName).filter((name) => typeof name === 'string' && name))]
  warning = {
    limitName: names.join(', ').slice(0, 300),
    resetsAt: validResets.length ? Math.max(...validResets) : warning && warning.resetsAt ? warning.resetsAt : null,
  }
  return { accountId, warning }
}

function defaultUsageResetFormatter(resetsAt) {
  const date = new Date(resetsAt * 1000)
  try {
    return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  } catch {
    return date.toLocaleString()
  }
}

function usageLimitWarningText(warning, now = Date.now(), formatReset = defaultUsageResetFormatter) {
  const limitName = warning && typeof warning.limitName === 'string' ? warning.limitName : ''
  const parts = [limitName ? `${limitName}。` : '部分请求可能暂时不可用。']
  if (warning && warning.resetsAt) {
    if (warning.resetsAt * 1000 > now) {
      const formatted = formatReset(warning.resetsAt)
      parts.push(formatted ? `预计重置时间：${formatted}。` : '重置时间待确认。')
    } else {
      parts.push('重置时间已过，正在等待用量恢复确认。')
    }
  }
  parts.push('可用性会自动检查。')
  return parts.join('')
}

function createMessageTimeFormatter(options) {
  try {
    return typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function'
      ? new Intl.DateTimeFormat(undefined, options)
      : null
  } catch {
    return null
  }
}
const MESSAGE_TIME_FORMAT = createMessageTimeFormatter({
  year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
})
const MESSAGE_TIME_DETAIL_FORMAT = createMessageTimeFormatter({ dateStyle: 'full', timeStyle: 'long' })

function loadStoredIdList(key) {
  try {
    if (typeof localStorage === 'undefined') return []
    const raw = localStorage.getItem(key)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? Array.from(new Set(parsed.filter((id) => typeof id === 'string' && id !== ''))).slice(-200)
      : []
  } catch {
    return []
  }
}

function saveStoredIdList(key, ids) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, JSON.stringify(ids))
  } catch { /* 浏览器禁用存储时只保留当前会话内状态 */ }
}

function toggleStoredId(ids, id, limit = 200) {
  const list = Array.from(new Set((Array.isArray(ids) ? ids : []).filter((value) => typeof value === 'string' && value !== '')))
  const max = Number.isFinite(limit) && limit >= 1 ? Math.floor(limit) : 200
  if (typeof id !== 'string' || id === '') return list
  if (list.includes(id)) return list.filter((value) => value !== id)
  return [...list, id].slice(-max)
}

function loadStoredFlag(storage, key) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return false
    return storage.getItem(key) === 'true'
  } catch {
    return false
  }
}

function saveStoredFlag(storage, key, value) {
  try {
    if (storage && typeof storage.setItem === 'function') storage.setItem(key, value === true ? 'true' : 'false')
  } catch { /* 浏览器禁用存储时只保留当前会话内状态 */ }
}

function hiddenToolActivityAfterThreadStart(ids, threadId, hideForNewThread) {
  const list = Array.from(new Set((Array.isArray(ids) ? ids : []).filter((value) => typeof value === 'string' && value !== ''))).slice(-200)
  if (hideForNewThread !== true || typeof threadId !== 'string' || threadId === '' || list.includes(threadId)) return list
  return [...list, threadId].slice(-200)
}

function pinnedThreadLookupBatches(pinnedIds, loadedIds, attemptedIds = [], batchSize = 100) {
  const loaded = new Set((Array.isArray(loadedIds) ? loadedIds : []).filter((id) => typeof id === 'string' && id !== ''))
  const attempted = new Set((Array.isArray(attemptedIds) ? attemptedIds : []).filter((id) => typeof id === 'string' && id !== ''))
  const seen = new Set()
  const missing = []
  for (const value of Array.isArray(pinnedIds) ? pinnedIds : []) {
    if (typeof value !== 'string' || value === '' || seen.has(value)) continue
    seen.add(value)
    if (loaded.has(value) || attempted.has(value)) continue
    missing.push(value)
  }
  const size = Number.isInteger(batchSize) && batchSize > 0 ? Math.min(batchSize, 100) : 100
  const batches = []
  for (let index = 0; index < missing.length; index += size) batches.push(missing.slice(index, index + size))
  return batches
}

function validServiceTier(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function serviceTierChoices(model) {
  const out = [{ id: 'default', name: '标准', description: '标准速度与用量。' }]
  const seen = new Set(['default'])
  const tiers = model && typeof model === 'object' && Array.isArray(model.serviceTiers) ? model.serviceTiers : []
  for (const raw of tiers) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const id = validServiceTier(raw.id)
    if (id === '' || seen.has(id)) continue
    seen.add(id)
    out.push({
      id,
      name: validServiceTier(raw.name) || id,
      description: validServiceTier(raw.description),
    })
  }
  return out
}

function effectiveServiceTier(selected, model) {
  const value = validServiceTier(selected)
  if (value === '') return ''
  if (!model || typeof model !== 'object') return value
  return serviceTierChoices(model).some((tier) => tier.id === value) ? value : 'default'
}

function serviceTierFromThreadResult(result) {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return null
  if (!Object.prototype.hasOwnProperty.call(result, 'serviceTier')) return null
  return validServiceTier(result.serviceTier)
}

const PERSONALITY_CHOICES = [
  { id: '', text: '默认', description: '沿用服务端当前的人格设置。' },
  { id: 'none', text: '无', description: '不添加人格设定。' },
  { id: 'friendly', text: '友好', description: '使用更友好、亲切的回复风格。' },
  { id: 'pragmatic', text: '务实', description: '使用更直接、务实的回复风格。' },
]

function validPersonality(value) {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  return PERSONALITY_CHOICES.some((choice) => choice.id !== '' && choice.id === trimmed) ? trimmed : ''
}

function personalityOptions() {
  return PERSONALITY_CHOICES.map((choice) => ({
    id: choice.id,
    text: choice.text,
    label: choice.text,
    description: choice.description,
  }))
}

function personalityLabel(value) {
  const id = validPersonality(value)
  const found = PERSONALITY_CHOICES.find((choice) => choice.id === id)
  return found ? found.text : '默认'
}

function personalitySupported(model) {
  return !model || typeof model !== 'object' || model.supportsPersonality !== false
}

function effectivePersonality(selected, model) {
  const value = validPersonality(selected)
  if (value === '' || personalitySupported(model)) return value
  return ''
}

const REASONING_SUMMARY_CHOICES = [
  { id: '', text: '默认', description: '沿用服务端当前的推理摘要设置。' },
  { id: 'auto', text: '自动', description: '由服务端自动决定推理摘要。' },
  { id: 'concise', text: '简洁', description: '生成较短的推理摘要。' },
  { id: 'detailed', text: '详细', description: '生成较详细的推理摘要。' },
  { id: 'none', text: '关闭', description: '不生成推理摘要。' },
]

function validReasoningSummary(value) {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  return REASONING_SUMMARY_CHOICES.some((choice) => choice.id !== '' && choice.id === trimmed) ? trimmed : ''
}

function reasoningSummaryOptions() {
  return REASONING_SUMMARY_CHOICES.map((choice) => ({
    id: choice.id,
    text: choice.text,
    label: choice.text,
    description: choice.description,
  }))
}

function reasoningSummaryLabel(value) {
  const id = validReasoningSummary(value)
  const found = REASONING_SUMMARY_CHOICES.find((choice) => choice.id === id)
  return found ? found.text : '默认'
}

function loadChatPrefs() {
  const empty = { model: '', effort: '', serviceTier: '', mode: '', summary: '', personality: '' }
  try {
    if (typeof localStorage === 'undefined') return empty
    const raw = localStorage.getItem(CHAT_PREFS_STORAGE_KEY)
    if (!raw) return empty
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return empty
    return {
      model: typeof parsed.model === 'string' ? parsed.model.trim() : '',
      effort: typeof parsed.effort === 'string' ? parsed.effort.trim() : '',
      serviceTier: validServiceTier(parsed.serviceTier),
      mode: typeof parsed.mode === 'string' ? parsed.mode.trim() : '',
      summary: validReasoningSummary(parsed.summary),
      personality: validPersonality(parsed.personality),
    }
  } catch {
    return empty
  }
}

function saveChatPrefs(prefs) {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(CHAT_PREFS_STORAGE_KEY, JSON.stringify({
      model: typeof prefs.model === 'string' ? prefs.model.trim() : '',
      effort: typeof prefs.effort === 'string' ? prefs.effort.trim() : '',
      serviceTier: validServiceTier(prefs.serviceTier),
      mode: typeof prefs.mode === 'string' ? prefs.mode.trim() : '',
      summary: validReasoningSummary(prefs.summary),
      personality: validPersonality(prefs.personality),
    }))
  } catch { /* 浏览器禁用存储时只保留当前页面状态 */ }
}

function normalizeSearchSnippet(value) {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim()
}

function splitSearchSnippet(snippet, query) {
  const source = normalizeSearchSnippet(snippet)
  if (source === '') return []
  const needle = typeof query === 'string' ? query.trim() : ''
  if (needle === '') return [{ text: source, match: false }]
  const pattern = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
  const segments = []
  let cursor = 0
  let marks = 0
  let found = pattern.exec(source)
  while (found !== null && marks < 50) {
    const start = found.index
    const text = found[0]
    if (start > cursor) segments.push({ text: source.slice(cursor, start), match: false })
    segments.push({ text, match: true })
    cursor = start + text.length
    marks += 1
    found = pattern.exec(source)
  }
  if (cursor < source.length) segments.push({ text: source.slice(cursor), match: false })
  return segments
}

const SEARCH_SORT_CHOICES = [
  { id: 'newest', text: '最新在前', description: '按更新时间从新到旧排列。' },
  { id: 'oldest', text: '最早在前', description: '按更新时间从旧到新排列。' },
]

function validSearchSort(value) {
  return value === 'oldest' ? 'oldest' : 'newest'
}

function searchSortOptions() {
  return SEARCH_SORT_CHOICES.map((choice) => ({
    id: choice.id,
    text: choice.text,
    label: choice.text,
    description: choice.description,
  }))
}

function searchSortLabel(value) {
  return validSearchSort(value) === 'oldest' ? '最早在前' : '最新在前'
}

function compareSearchThreads(a, b, sort) {
  const left = Number(a && a.updatedAt) || 0
  const right = Number(b && b.updatedAt) || 0
  return validSearchSort(sort) === 'oldest' ? left - right : right - left
}

function searchDateParts(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null
  const probe = new Date(2000, 0, 1)
  probe.setFullYear(year, month - 1, day)
  probe.setHours(0, 0, 0, 0)
  if (probe.getFullYear() !== year || probe.getMonth() !== month - 1 || probe.getDate() !== day) return null
  return { year, month, day, normalized: trimmed }
}

function validSearchDate(value) {
  const parts = searchDateParts(value)
  return parts ? parts.normalized : ''
}

function searchDateBoundary(value, endOfDay) {
  const parts = searchDateParts(value)
  if (!parts) return null
  const date = new Date(2000, 0, 1)
  date.setFullYear(parts.year, parts.month - 1, parts.day)
  if (endOfDay) date.setHours(23, 59, 59, 999)
  else date.setHours(0, 0, 0, 0)
  return date.getTime()
}

function threadMatchesSearchDates(thread, from, to) {
  const start = searchDateBoundary(from, false)
  const end = searchDateBoundary(to, true)
  if (start === null && end === null) return true
  const raw = thread && thread.updatedAt
  if (typeof raw !== 'number' && typeof raw !== 'string') return false
  if (typeof raw === 'string' && raw.trim() === '') return false
  const updated = Number(raw)
  if (!Number.isFinite(updated)) return false
  const ms = updated * 1000
  if (start !== null && ms < start) return false
  if (end !== null && ms > end) return false
  return true
}

function searchDateRangeInvalid(from, to) {
  const start = searchDateParts(from)
  const end = searchDateParts(to)
  if (!start || !end) return false
  if (start.year !== end.year) return start.year > end.year
  if (start.month !== end.month) return start.month > end.month
  return start.day > end.day
}

function searchMessageMatchText(item) {
  if (!item || typeof item !== 'object') return ''
  if (item.type === 'agentMessage') return typeof item.text === 'string' ? item.text : ''
  if (item.type !== 'userMessage') return ''
  if (typeof item.content === 'string') return item.content
  if (!Array.isArray(item.content)) return ''
  return item.content
    .map((part) => (part && typeof part === 'object' && typeof part.text === 'string' ? part.text : ''))
    .filter((text) => text !== '')
    .join('\n')
}

function findSearchMessageKey(thread, query) {
  const needle = typeof query === 'string' ? query.trim().toLowerCase() : ''
  if (needle === '' || !thread || typeof thread !== 'object') return ''
  const turns = Array.isArray(thread.turns) ? thread.turns : []
  for (const turn of turns) {
    if (!turn || typeof turn !== 'object' || typeof turn.id !== 'string' || turn.id === '') continue
    const items = Array.isArray(turn.items) ? turn.items : []
    for (const item of items) {
      if (!item || typeof item !== 'object' || typeof item.id !== 'string' || item.id === '') continue
      if (item.type !== 'userMessage' && item.type !== 'agentMessage') continue
      const text = searchMessageMatchText(item)
      if (text !== '' && text.toLowerCase().includes(needle)) return `${turn.id}-${item.id}`
    }
  }
  return ''
}

function searchResultMatches(result) {
  const rec = result !== null && typeof result === 'object' && !Array.isArray(result) ? result : null
  const data = rec && Array.isArray(rec.data) ? rec.data : []
  const matches = []
  for (const item of data) {
    const entry = item !== null && typeof item === 'object' && !Array.isArray(item) ? item : null
    const thread = entry && entry.thread !== null && typeof entry.thread === 'object' && !Array.isArray(entry.thread) ? entry.thread : null
    if (!thread || typeof thread.id !== 'string' || thread.id.trim() === '') continue
    matches.push({ thread, snippet: normalizeSearchSnippet(entry.snippet) })
  }
  return matches
}

function isToolActivityItem(item) {
  if (!item || typeof item !== 'object') return false
  return !(typeof item.type === 'string' && NON_TOOL_ACTIVITY_TYPES.has(item.type))
}

function formatMessageTime(ms, detail = false) {
  const date = new Date(ms)
  try {
    const formatter = detail ? MESSAGE_TIME_DETAIL_FORMAT : MESSAGE_TIME_FORMAT
    if (formatter) return formatter.format(date)
    return date.toLocaleString()
  } catch {
    return date.toLocaleString()
  }
}

function messageTimeKey(threadId, turnId, itemId) {
  return JSON.stringify([String(threadId), String(turnId), String(itemId)])
}

function loadStoredMessageTimes() {
  const times = new Map()
  try {
    if (typeof localStorage === 'undefined') return times
    const raw = localStorage.getItem(MESSAGE_TIMES_STORAGE_KEY)
    if (!raw) return times
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return times
    for (const record of parsed.slice(-MESSAGE_TIMES_LIMIT)) {
      if (!Array.isArray(record)) continue
      const [key, at] = record
      if (typeof key !== 'string' || key === '' || key.length > 1024 || typeof at !== 'number' || !Number.isFinite(at)) continue
      if (Number.isNaN(new Date(at).getTime())) continue
      times.set(key, at)
    }
  } catch { /* 浏览器禁用存储时仅使用原生消息时间 */ }
  return times
}

function saveStoredMessageTimes(times) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(MESSAGE_TIMES_STORAGE_KEY, JSON.stringify([...times]))
  } catch { /* 写入失败时保留内存中的已恢复时间 */ }
}

function rememberStoredMessageTime(times, key, at) {
  if (typeof key !== 'string' || key === '' || key.length > 1024 || typeof at !== 'number' || !Number.isFinite(at)) return false
  if (times.get(key) === at) return false
  times.set(key, at)
  while (times.size > MESSAGE_TIMES_LIMIT) times.delete(times.keys().next().value)
  return true
}

function parseExactMessageTimestamp(value) {
  let numeric = null
  if (typeof value === 'number') numeric = value
  else if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return null
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) numeric = Number(trimmed)
    else {
      const iso = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:?\d{2})$/i.exec(trimmed)
      if (!iso) return null
      const year = Number(iso[1])
      const month = Number(iso[2])
      const day = Number(iso[3])
      const hour = Number(iso[4])
      const minute = Number(iso[5])
      const second = iso[6] === undefined ? 0 : Number(iso[6])
      if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return null
      const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
      const maxDay = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
      if (day < 1 || day > maxDay) return null
      const parsed = Date.parse(trimmed)
      return Number.isFinite(parsed) ? parsed : null
    }
  }
  if (numeric === null || !Number.isFinite(numeric)) return null
  const ms = Math.abs(numeric) < 1e12 ? numeric * 1000 : numeric
  return Number.isNaN(new Date(ms).getTime()) ? null : ms
}

function exactItemTimeMs(item) {
  const rec = asRecord(item)
  if (!rec) return null
  if (rec.timestampSource && rec.timestampSource !== 'message') return null
  for (const value of [rec.createdAt, rec.timestamp, rec.startedAt, rec.startedAtMs, rec.completedAtMs]) {
    const parsed = parseExactMessageTimestamp(value)
    if (parsed !== null) return parsed
  }
  return null
}

function itemMessageTimeMs(threadId, turnId, item, storedTimes) {
  const native = exactItemTimeMs(item)
  if (native !== null) return native
  if (!storedTimes || typeof threadId !== 'string' || typeof turnId !== 'string' || !item || typeof item.id !== 'string' || item.id === '') return null
  const stored = storedTimes.get(messageTimeKey(threadId, turnId, item.id))
  return typeof stored === 'number' && Number.isFinite(stored) ? stored : null
}

function recordActiveMessageTimes(thread, times) {
  if (!thread || typeof thread.id !== 'string' || thread.id === '') return false
  const turns = Array.isArray(thread.turns) ? thread.turns : []
  let changed = false
  for (const turn of turns) {
    if (!turn || typeof turn.id !== 'string' || turn.id === '') continue
    const items = Array.isArray(turn.items) ? turn.items : []
    for (const item of items) {
      if (!item || typeof item.id !== 'string' || item.id === '') continue
      const at = exactItemTimeMs(item)
      if (at === null) continue
      if (rememberStoredMessageTime(times, messageTimeKey(thread.id, turn.id, item.id), at)) changed = true
    }
  }
  return changed
}

function validTurnModel(model) {
  return typeof model === 'string' && model.trim().length > 0 && model.length <= 256
}

function turnModelKey(threadId, turnId) {
  return JSON.stringify([threadId, turnId])
}

function loadStoredTurnModels() {
  const models = new Map()
  try {
    if (typeof localStorage === 'undefined') return models
    const raw = localStorage.getItem(TURN_MODELS_STORAGE_KEY)
    if (!raw) return models
    const stored = JSON.parse(raw)
    if (!Array.isArray(stored)) return models
    for (const record of stored.slice(-TURN_MODELS_LIMIT)) {
      if (!Array.isArray(record)) continue
      const [key, model] = record
      if (typeof key !== 'string' || key.trim() === '' || key.length > 1024 || !validTurnModel(model)) continue
      models.set(key, model)
    }
  } catch { /* 浏览器禁用存储时仅使用当前页面确认的回合模型 */ }
  return models
}

function saveStoredTurnModels(models) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(TURN_MODELS_STORAGE_KEY, JSON.stringify([...models]))
  } catch { /* 写入失败时保留内存中的已确认模型 */ }
}

function rememberTurnModel(models, threadId, turnId, model) {
  if (!models || typeof threadId !== 'string' || threadId.trim() === '' || typeof turnId !== 'string' || turnId.trim() === '' || !validTurnModel(model)) return false
  const key = turnModelKey(threadId, turnId)
  if (key.length > 1024) return false
  if (models.get(key) === model) return false
  models.set(key, model)
  while (models.size > TURN_MODELS_LIMIT) models.delete(models.keys().next().value)
  return true
}

function turnModelFor(threadId, turn, models) {
  const rec = asRecord(turn)
  if (!rec) return ''
  if (validTurnModel(rec.model)) return rec.model
  if (!models || typeof threadId !== 'string' || threadId === '' || typeof rec.id !== 'string' || rec.id === '') return ''
  const stored = models.get(turnModelKey(threadId, rec.id))
  return validTurnModel(stored) ? stored : ''
}

function recordThreadTurnModels(thread, models) {
  if (!models || !thread || typeof thread.id !== 'string' || thread.id === '') return false
  let changed = false
  for (const turn of Array.isArray(thread.turns) ? thread.turns : []) {
    if (!turn || typeof turn.id !== 'string' || turn.id === '') continue
    if (validTurnModel(turn.model) && rememberTurnModel(models, thread.id, turn.id, turn.model)) changed = true
  }
  return changed
}

function modelDisplayNameFor(model, models) {
  if (!validTurnModel(model)) return ''
  const found = (Array.isArray(models) ? models : []).find((m) => m && (m.id === model || m.model === model))
  return found && typeof found.displayName === 'string' && found.displayName.trim() !== '' ? found.displayName : model
}

function activeTurnModelStatus({ connected = false, threadId = '', activeTurnId = '', submitting = false, record = null, models = [] } = {}) {
  if (typeof threadId === 'string' && threadId !== '' && connected !== true) {
    return { modelText: '未连接', effortText: '', text: '未连接' }
  }
  if (typeof activeTurnId === 'string' && activeTurnId !== '') {
    const rec = record && typeof record === 'object' && record.turnId === activeTurnId ? record : null
    if (!rec || rec.pending === true) return { modelText: '正在读取模型…', effortText: '', text: '正在读取模型…' }
    if (!validTurnModel(rec.model)) return { modelText: '模型不可用', effortText: '', text: '模型不可用' }
    const modelText = modelDisplayNameFor(rec.model, models)
    const effort = typeof rec.effort === 'string' ? rec.effort.trim() : ''
    const effortText = effort === '' ? '未知' : effortLabel(effort)
    return { modelText, effortText, text: `${modelText} · 推理强度：${effortText}` }
  }
  if (submitting === true) return { modelText: '正在启动…', effortText: '', text: '正在启动…' }
  return { modelText: '无活动回合', effortText: '', text: '无活动回合' }
}

function activeTurnIdOfThread(thread) {
  const turns = thread && Array.isArray(thread.turns) ? thread.turns : []
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const turn = turns[i]
    if (turn && typeof turn.id === 'string' && turn.id !== '' && turn.status === 'inProgress') return turn.id
  }
  return ''
}

function threadActiveTurnMatches(thread, turnId) {
  const turns = thread && Array.isArray(thread.turns) ? thread.turns : []
  if (turns.length === 0) return false
  const latest = turns[turns.length - 1]
  return Boolean(latest && latest.id === turnId && latest.status === 'inProgress')
}

function bumpTrackedActiveTurnRevision(revisions, threadId) {
  if (typeof threadId !== 'string' || threadId === '') return 0
  const next = (revisions.get(threadId) || 0) + 1
  revisions.set(threadId, next)
  return next
}

function setTrackedActiveTurn(activeTurnIds, revisions, threadId, turnId) {
  if (typeof threadId !== 'string' || threadId === '') return 0
  if (typeof turnId === 'string' && turnId !== '') activeTurnIds.set(threadId, turnId)
  else activeTurnIds.delete(threadId)
  return bumpTrackedActiveTurnRevision(revisions, threadId)
}

function TurnModelLabel({ model, models }) {
  const known = validTurnModel(model)
  const label = known ? modelDisplayNameFor(model, models) : TURN_MODEL_UNAVAILABLE_LABEL
  const title = known ? `该回合使用的模型：${model}` : TURN_MODEL_UNAVAILABLE_TITLE
  return h('span', { className: 'cdx-turn-model', title, 'aria-label': title }, label)
}

const MODEL_CATALOG_PAGE_LIMIT = 100
const MODEL_CATALOG_MAX_CURSORS = 100

async function fetchModelCatalog(fetchPage) {
  if (typeof fetchPage !== 'function') throw new Error('模型目录加载器不可用')
  const models = new Map()
  const cursors = new Set()
  let cursor = ''
  while (true) {
    const page = await fetchPage({
      limit: MODEL_CATALOG_PAGE_LIMIT,
      includeHidden: false,
      ...(cursor !== '' ? { cursor } : {}),
    })
    if (!page || !Array.isArray(page.data)) throw new Error('模型目录响应无效')
    for (const model of page.data) {
      if (!model || typeof model !== 'object' || Array.isArray(model) || typeof model.id !== 'string' || model.id === '') {
        throw new Error('模型目录条目无效')
      }
      if (!model.hidden) models.set(model.id, model)
    }
    const next = page.nextCursor
    if (!next) break
    if (typeof next !== 'string' || cursors.has(next) || cursors.size >= MODEL_CATALOG_MAX_CURSORS) {
      throw new Error('模型目录分页游标无效')
    }
    cursors.add(next)
    cursor = next
  }
  return [...models.values()]
}

const MODEL_CATALOG_ERROR_MAX_LENGTH = 300

function catalogErrorSummary(reason) {
  let text = ''
  if (typeof reason === 'string') text = reason.trim()
  else if (reason && typeof reason === 'object' && typeof reason.message === 'string') text = reason.message.trim()
  if (text === '') return '未知错误'
  return text.length > MODEL_CATALOG_ERROR_MAX_LENGTH ? `${text.slice(0, MODEL_CATALOG_ERROR_MAX_LENGTH)}…` : text
}

function catalogRefreshNotice(status) {
  if (!status || typeof status !== 'object') return null
  if (status.phase === 'loading') {
    return { tone: 'loading', role: 'status', text: '正在刷新模型目录…', retryable: false }
  }
  if (status.phase === 'error') {
    return {
      tone: 'error',
      role: 'alert',
      text: `模型目录刷新失败：${catalogErrorSummary(status.message)}`,
      retryable: true,
    }
  }
  return null
}

function catalogMenuSummaryText(status, count) {
  const parsed = Number(count)
  const modelCount = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0
  const phase = status && typeof status === 'object' ? status.phase : ''
  if (phase === 'loading') return '正在刷新模型目录…'
  if (phase === 'error') {
    return modelCount > 0 ? `模型目录刷新失败，保留上次 ${modelCount} 个模型` : '模型目录刷新失败，暂无可用模型'
  }
  return modelCount > 0 ? `共 ${modelCount} 个模型` : '模型目录为空'
}

function catalogRefreshButtonState(status) {
  const loading = Boolean(status && typeof status === 'object' && status.phase === 'loading')
  return {
    loading,
    disabled: loading,
    busy: loading,
    text: loading ? '刷新中…' : '刷新模型目录',
  }
}

const UNAVAILABLE_MODEL_SUFFIX = '（不可用）'
const MODEL_UNAVAILABLE_ALERT_PREFIX = '当前模型不可用'

function isSelectedModelUnavailable(catalogLoaded, models, modelId) {
  if (catalogLoaded !== true || typeof modelId !== 'string' || modelId === '') return false
  const list = Array.isArray(models) ? models : []
  return !list.some((m) => m && m.id === modelId)
}

function unavailableModelAlertText(modelId) {
  return `${MODEL_UNAVAILABLE_ALERT_PREFIX}：${modelId}。请刷新模型目录或选择其他模型。`
}

function normalizeLocalMarkdownPath(value) {
  let candidate = typeof value === 'string' ? value.trim() : ''
  if (candidate === '') return null
  const cut = candidate.search(/[?#]/)
  if (cut >= 0) candidate = candidate.slice(0, cut)
  if (candidate === '') return null
  try {
    candidate = decodeURIComponent(candidate.replace(/%(?![0-9a-fA-F]{2})/g, '%25'))
  } catch {
    return null
  }
  if (candidate === '' || /[\u0000-\u001f\u007f]/.test(candidate)) return null
  if (/^[/\\]{2}/.test(candidate)) return null
  if (/^[A-Za-z]:[\\/]/.test(candidate) || candidate.startsWith('/')) return candidate
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(candidate)) return null
  return candidate
}

function resolveMarkdownLocalPath(value, cwd, alreadyDecoded = false) {
  let candidate
  if (alreadyDecoded) {
    candidate = typeof value === 'string' ? value : ''
    if (candidate === '' || /[\u0000-\u001f\u007f]/.test(candidate)) return null
    if (/^[/\\]{2}/.test(candidate)) return null
    if (/^[A-Za-z]:[\\/]/.test(candidate) || candidate.startsWith('/')) return candidate
    if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(candidate)) return null
  } else {
    candidate = normalizeLocalMarkdownPath(value)
    if (candidate === null) return null
    if (/^[A-Za-z]:[\\/]/.test(candidate) || candidate.startsWith('/')) return candidate
  }
  const base = typeof cwd === 'string' ? cwd.trim() : ''
  if (base === '') return null
  const windowsBase = /^[A-Za-z]:[\\/]/.test(base)
  if (!windowsBase && !base.startsWith('/')) return null
  const sep = windowsBase && !base.includes('/') ? '\\' : '/'
  const splitter = windowsBase ? /[\\/]+/ : /\//
  const trimTrailing = windowsBase ? /[\\/]+$/ : /\/+$/
  const rest = windowsBase ? candidate.replace(/^\.?[\\/]+/, '') : candidate.replace(/^(?:\.\/)+/, '')
  if (rest === '') return null
  const stack = []
  for (const part of base.replace(trimTrailing, '').split(splitter)) {
    if (part !== '') stack.push(part)
  }
  const prefix = windowsBase ? stack.shift() : ''
  for (const part of rest.split(splitter)) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      if (stack.length > 0) stack.pop()
      continue
    }
    stack.push(part)
  }
  if (windowsBase) return `${prefix}${sep}${stack.join(sep)}`
  return `/${stack.join('/')}`
}

const SIDEBAR_WIDTH_STORAGE_KEY = 'dsh-codex-sidebar-width-v1'
const DEFAULT_SIDEBAR_WIDTH = 264
const MIN_SIDEBAR_WIDTH = 220
const MAX_SIDEBAR_WIDTH = 520
const MIN_CHAT_WIDTH = 440
const SIDEBAR_KEYBOARD_STEP = 16
const SIDEBAR_MOBILE_MAX_WIDTH = 760

function sidebarMaxWidth(viewportWidth) {
  const viewport = Number(viewportWidth)
  const available = Number.isFinite(viewport) ? viewport - MIN_CHAT_WIDTH : MIN_SIDEBAR_WIDTH
  return Math.round(Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, available)))
}

function normalizeSidebarPreferredWidth(value) {
  const parsed = Number(value)
  const width = Number.isFinite(parsed) ? parsed : DEFAULT_SIDEBAR_WIDTH
  return Math.round(Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, width)))
}

function clampSidebarWidth(value, viewportWidth) {
  const parsed = Number(value)
  const width = Number.isFinite(parsed) ? parsed : DEFAULT_SIDEBAR_WIDTH
  return Math.round(Math.max(MIN_SIDEBAR_WIDTH, Math.min(sidebarMaxWidth(viewportWidth), width)))
}

const SWIPE_BACK_OPEN_DISTANCE = 56
const SWIPE_BACK_START_DISTANCE = 6
const SWIPE_BACK_DIRECTION_RATIO = 1.25

function swipeBackDeltas(startX, startY, endX, endY) {
  const horizontal = Number(endX) - Number(startX)
  const vertical = Math.abs(Number(endY) - Number(startY))
  if (!Number.isFinite(horizontal) || !Number.isFinite(vertical)) return null
  return { horizontal, vertical }
}

function swipeBackDragStarted(startX, startY, endX, endY) {
  const deltas = swipeBackDeltas(startX, startY, endX, endY)
  return Boolean(deltas && deltas.horizontal >= SWIPE_BACK_START_DISTANCE && deltas.horizontal >= deltas.vertical * SWIPE_BACK_DIRECTION_RATIO)
}

function swipeBackShouldOpen(startX, startY, endX, endY, canceled = false) {
  if (canceled) return false
  const deltas = swipeBackDeltas(startX, startY, endX, endY)
  return Boolean(deltas && deltas.horizontal >= SWIPE_BACK_OPEN_DISTANCE && deltas.horizontal >= deltas.vertical * SWIPE_BACK_DIRECTION_RATIO)
}

function sidebarStorageObject() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

function loadSidebarPreferredWidth(storage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return DEFAULT_SIDEBAR_WIDTH
    const raw = storage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)
    if (raw === null || raw === undefined || String(raw).trim() === '') return DEFAULT_SIDEBAR_WIDTH
    return normalizeSidebarPreferredWidth(String(raw).trim())
  } catch {
    return DEFAULT_SIDEBAR_WIDTH
  }
}

function saveSidebarPreferredWidth(storage, width) {
  try {
    if (!storage || typeof storage.setItem !== 'function') return
    storage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(normalizeSidebarPreferredWidth(width)))
  } catch {
    // 存储不可用时仍可调整当前页面宽度
  }
}

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'dsh-codex-sidebar-collapsed-v1'

function loadSidebarCollapsed(storage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return false
    const raw = storage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)
    return raw !== null && raw !== undefined && String(raw).trim() === 'true'
  } catch {
    return false
  }
}

function saveSidebarCollapsed(storage, collapsed) {
  try {
    if (!storage || typeof storage.setItem !== 'function') return
    storage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, collapsed === true ? 'true' : 'false')
  } catch {
    // 存储不可用时仍可折叠/展开当前页面
  }
}

function localFileMediaUrl(path) {
  if (typeof path !== 'string' || path === '' || /[\u0000-\u001f\u007f]/.test(path)) return undefined
  if (typeof document === 'undefined' || typeof document.baseURI !== 'string' || document.baseURI === '') return undefined
  const base = document.baseURI
  if (!/^https?:/i.test(base) && !base.startsWith('dsh-app://app/')) return undefined
  try {
    return new URL(`api/file?path=${encodeURIComponent(path)}`, base).href
  } catch {
    return undefined
  }
}

function isSameOriginMediaUrl(value, base) {
  if (typeof value !== 'string' || typeof base !== 'string' || base === '') return false
  const candidateValue = value.trim()
  if (candidateValue === '' || candidateValue.startsWith('#')) return false
  try {
    const baseUrl = new URL(base)
    const candidate = new URL(candidateValue, baseUrl)
    if (baseUrl.protocol === 'http:' || baseUrl.protocol === 'https:') {
      return (candidate.protocol === 'http:' || candidate.protocol === 'https:') && candidate.origin === baseUrl.origin
    }
    if (baseUrl.protocol === 'dsh-app:' && baseUrl.host === 'app') {
      return candidate.protocol === 'dsh-app:' && candidate.host === 'app' && candidate.username === '' && candidate.password === ''
    }
    return false
  } catch {
    return false
  }
}

function openMediaInNewWindow(url) {
  try {
    if (typeof window !== 'undefined' && typeof window.open === 'function') window.open(url, '_blank', 'noopener,noreferrer')
  } catch { /* 浏览器阻止弹窗时保持当前页面不变 */ }
}

const COPY_ERROR_PREFIX = '复制回复失败：'
const COPY_ID_ERROR_PREFIX = '复制对话 ID 失败：'
const COPY_LINK_ERROR_PREFIX = '复制对话链接失败：'
const COPY_CWD_ERROR_PREFIX = '复制工作目录失败：'
const COPY_MARKDOWN_ERROR_PREFIX = '复制对话为 Markdown 失败：'
const DOWNLOAD_MARKDOWN_ERROR_PREFIX = '下载对话为 Markdown 失败：'
const COPY_NOTICE_MS = 1800
const COPY_THREAD_INFO = {
  id: { notice: '对话 ID 已复制。', errorPrefix: COPY_ID_ERROR_PREFIX },
  link: { notice: '对话链接已复制。', errorPrefix: COPY_LINK_ERROR_PREFIX },
  cwd: { notice: '工作目录已复制。', errorPrefix: COPY_CWD_ERROR_PREFIX },
  markdown: { notice: '对话已复制为 Markdown。', errorPrefix: COPY_MARKDOWN_ERROR_PREFIX },
}

async function copyTextToClipboard(text) {
  let clipboardError = null
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text)
      return
    }
  } catch (error) {
    clipboardError = error
  }
  let textarea = null
  const previousFocus = typeof document !== 'undefined' ? document.activeElement : null
  try {
    textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.top = '-9999px'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.select()
    const ok = typeof document.execCommand === 'function' && document.execCommand('copy')
    if (ok) return
  } catch { /* 落入下方统一错误 */ } finally {
    if (textarea && textarea.parentNode) textarea.parentNode.removeChild(textarea)
    if (previousFocus && typeof previousFocus.focus === 'function') {
      try { previousFocus.focus({ preventScroll: true }) } catch { /* 焦点恢复失败忽略 */ }
    }
  }
  throw clipboardError || new Error('浏览器不允许写入剪贴板')
}

// ---------------------------------------------------------------- OpenAI account device login

const ACCOUNT_DEVICE_LOGIN_STORAGE_KEY = 'dsh-codex-device-login-v1'
const ACCOUNT_DEVICE_LOGIN_TTL_MS = 15 * 60 * 1000
const ACCOUNT_AUTH_ERROR_PATTERN = /access token.*(?:refresh|expired)|refresh token|not (?:logged|signed) in|unauthorized|authentication (?:failed|required)|please sign in again/i

function accountSessionStorageObject() {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null
  } catch {
    return null
  }
}

function accountAuthFailure(error) {
  if (!error || typeof error !== 'object') return false
  if (error.codexErrorInfo === 'unauthorized') return true
  if (error.data && typeof error.data === 'object' && error.data.codexErrorInfo === 'unauthorized') return true
  const message = typeof error.message === 'string' ? error.message : ''
  return ACCOUNT_AUTH_ERROR_PATTERN.test(message)
}

function validAccountDeviceLogin(value, now = Date.now()) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  if (typeof value.loginId !== 'string' || value.loginId.trim() === '') return false
  if (typeof value.userCode !== 'string' || value.userCode.trim() === '' || value.userCode.length > 64) return false
  if (typeof value.verificationUrl !== 'string' || value.verificationUrl === '') return false
  let url
  try { url = new URL(value.verificationUrl) } catch { return false }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return false
  if (typeof value.expiresAt !== 'number' || !Number.isFinite(value.expiresAt)) return false
  return value.expiresAt > now && value.expiresAt <= now + ACCOUNT_DEVICE_LOGIN_TTL_MS
}

function accountDeviceLoginFromResult(result, now = Date.now(), previousEmail = null, previouslyUnavailable = false) {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return null
  if (result.type !== 'chatgptDeviceCode') return null
  const login = {
    loginId: result.loginId,
    userCode: result.userCode,
    verificationUrl: result.verificationUrl,
    expiresAt: now + ACCOUNT_DEVICE_LOGIN_TTL_MS,
    previousEmail: typeof previousEmail === 'string' && previousEmail !== '' ? previousEmail : null,
    previouslyUnavailable: previouslyUnavailable === true,
  }
  return validAccountDeviceLogin(login, now) ? login : null
}

function loadAccountDeviceLogin(storage, now = Date.now()) {
  if (!storage || typeof storage.getItem !== 'function') return null
  let raw = null
  try { raw = storage.getItem(ACCOUNT_DEVICE_LOGIN_STORAGE_KEY) } catch { return null }
  if (typeof raw !== 'string' || raw === '') return null
  let parsed = null
  try { parsed = JSON.parse(raw) } catch { parsed = null }
  if (validAccountDeviceLogin(parsed, now)) {
    return {
      loginId: parsed.loginId,
      userCode: parsed.userCode,
      verificationUrl: parsed.verificationUrl,
      expiresAt: parsed.expiresAt,
      previousEmail: typeof parsed.previousEmail === 'string' && parsed.previousEmail !== '' ? parsed.previousEmail : null,
      previouslyUnavailable: parsed.previouslyUnavailable === true,
    }
  }
  try { if (typeof storage.removeItem === 'function') storage.removeItem(ACCOUNT_DEVICE_LOGIN_STORAGE_KEY) } catch { /* 存储不可用时忽略 */ }
  return null
}

function saveAccountDeviceLogin(storage, login) {
  if (!storage) return false
  try {
    if (login) {
      if (typeof storage.setItem !== 'function') return false
      storage.setItem(ACCOUNT_DEVICE_LOGIN_STORAGE_KEY, JSON.stringify({
        loginId: login.loginId,
        userCode: login.userCode,
        verificationUrl: login.verificationUrl,
        expiresAt: login.expiresAt,
        previousEmail: typeof login.previousEmail === 'string' && login.previousEmail !== '' ? login.previousEmail : null,
        previouslyUnavailable: login.previouslyUnavailable === true,
      }))
    } else {
      if (typeof storage.removeItem !== 'function') return false
      storage.removeItem(ACCOUNT_DEVICE_LOGIN_STORAGE_KEY)
    }
    return true
  } catch {
    return false
  }
}

function accountStatusText(state) {
  if (!state || typeof state !== 'object') return '正在连接 Codex…'
  if (!state.online) return '正在连接 Codex…'
  if (state.checking) return '正在检查账户…'
  if (state.needsSignIn) return '需要登录'
  if (!state.checked) return '账户状态不可用'
  const account = state.account && typeof state.account === 'object' ? state.account : null
  if (account && account.type === 'chatgpt') {
    const label = account.email ? `已连接 ChatGPT：${account.email}` : '已连接 ChatGPT 账户'
    return account.planType ? `${label}（${account.planType}）` : label
  }
  if (account && account.type === 'apiKey') return '已使用 API 密钥连接'
  if (account) return '已连接其他提供方'
  return '当前提供方无需 OpenAI 账户'
}

function accountSignInActionText(state) {
  if (state && state.busy && (state.busyAction === undefined || state.busyAction === 'start') && !state.login) return '正在获取登录码…'
  if (state && state.account && !state.needsSignIn) return '切换账户'
  return '使用 ChatGPT 登录'
}

function accountLoginRemainingMinutes(login, now = Date.now()) {
  if (!login || typeof login !== 'object' || !Number.isFinite(login.expiresAt) || !Number.isFinite(now)) return 1
  const totalMinutes = Math.ceil(ACCOUNT_DEVICE_LOGIN_TTL_MS / 60000)
  return Math.min(totalMinutes, Math.max(1, Math.ceil((login.expiresAt - now) / 60000)))
}

function isAbsoluteCwd(value) {
  return /^(?:[A-Za-z]:[\\/]|\/|\\\\)/.test(value)
}

const WORKSPACE_STORAGE_KEY = 'dsh-codex-workspace-v1'
const WORKSPACE_REGISTRY_STORAGE_KEY = 'dsh-codex-workspaces-v1'
const WORKSPACE_COLLAPSED_STORAGE_KEY = 'dsh-codex-workspace-collapsed-v1'
const WORKSPACE_MANAGER_COLLAPSED_STORAGE_KEY = 'dsh-codex-workspace-manager-collapsed-v1'
const WORKSPACE_ALL_OPTION_ID = '__all__'
const WORKSPACE_MANAGE_OPTION_ID = '__manage_workspaces__'
const WORKSPACE_NAME_MAX_LENGTH = 80

function workspacePathKey(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (raw === '') return ''
  const windows = /^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith('\\\\')
  let path = windows ? raw.replace(/\\/g, '/') : raw
  if (path.length > 1) path = path.replace(/\/+$/, '')
  if (path === '') path = raw.startsWith('/') ? '/' : path
  if (windows && /^[A-Za-z]:$/.test(path)) path += '/'
  return path
}

function isUsableWorkspaceCwd(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  return raw !== '' && isAbsoluteCwd(raw) && workspacePathKey(raw) !== ''
}

function workspaceLabel(cwd) {
  const raw = typeof cwd === 'string' ? cwd.trim() : ''
  if (raw === '') return ''
  const trimmed = raw.replace(/[\\/]+$/, '')
  if (trimmed === '' || /^[A-Za-z]:$/.test(trimmed)) return raw
  const parts = trimmed.split(/[\\/]+/)
  return parts[parts.length - 1] || raw
}

function workspaceSuffix(path, peerPaths) {
  const trimSeparators = (value) => {
    const raw = String(value)
    const trimmed = raw.replace(/[\\/]+$/, '')
    return trimmed !== '' ? trimmed : raw
  }
  const parts = trimSeparators(path).split(/([\\/])/)
  const peers = peerPaths.map((peer) => trimSeparators(peer).split(/([\\/])/))
  const suffixAt = (items, count) => items.slice(-(2 * count - 1)).join('')
  let count = 1
  while (2 * count - 1 < parts.length && (suffixAt(parts, count) === '' || peers.some((peer) => suffixAt(peer, count) === suffixAt(parts, count)))) {
    count += 1
  }
  return suffixAt(parts, count)
}

function normalizeWorkspaceName(value) {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  return Array.from(trimmed).slice(0, WORKSPACE_NAME_MAX_LENGTH).join('').trim()
}

function emptyWorkspaceRegistry() {
  return { custom: [], names: [], hidden: [], order: [], defaultCwd: '' }
}

function normalizeWorkspaceRegistry(value) {
  const raw = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const custom = []
  const seenCustom = new Set()
  for (const item of Array.isArray(raw.custom) ? raw.custom : []) {
    const cwd = typeof item === 'string' ? item.trim() : ''
    if (!isUsableWorkspaceCwd(cwd)) continue
    const id = workspacePathKey(cwd)
    if (seenCustom.has(id)) continue
    seenCustom.add(id)
    custom.push(cwd)
  }
  const names = []
  const seenNames = new Set()
  for (const item of Array.isArray(raw.names) ? raw.names : []) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const id = typeof item.id === 'string' ? workspacePathKey(item.id) : ''
    const name = normalizeWorkspaceName(item.name)
    if (id === '' || name === '' || seenNames.has(id)) continue
    seenNames.add(id)
    names.push({ id, name })
  }
  const hidden = []
  const seenHidden = new Set()
  for (const item of Array.isArray(raw.hidden) ? raw.hidden : []) {
    const id = typeof item === 'string' ? workspacePathKey(item) : ''
    if (id === '' || seenHidden.has(id)) continue
    seenHidden.add(id)
    hidden.push(id)
  }
  const order = []
  const seenOrder = new Set()
  for (const item of Array.isArray(raw.order) ? raw.order : []) {
    const id = typeof item === 'string' ? workspacePathKey(item) : ''
    if (id === '' || !isUsableWorkspaceCwd(id) || seenOrder.has(id)) continue
    seenOrder.add(id)
    order.push(id)
  }
  const hiddenKeys = new Set(hidden)
  const defaultRaw = typeof raw.defaultCwd === 'string' ? raw.defaultCwd.trim() : ''
  const defaultCwd = isUsableWorkspaceCwd(defaultRaw) && !hiddenKeys.has(workspacePathKey(defaultRaw)) ? defaultRaw : ''
  return { custom, names, hidden, order, defaultCwd }
}

function loadWorkspaceRegistry(storage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return emptyWorkspaceRegistry()
    const raw = storage.getItem(WORKSPACE_REGISTRY_STORAGE_KEY)
    if (typeof raw !== 'string' || raw.trim() === '') return emptyWorkspaceRegistry()
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || parsed.version !== 1) return emptyWorkspaceRegistry()
    return normalizeWorkspaceRegistry(parsed)
  } catch {
    return emptyWorkspaceRegistry()
  }
}

function saveWorkspaceRegistry(storage, registry) {
  try {
    if (!storage || typeof storage.setItem !== 'function') return
    storage.setItem(WORKSPACE_REGISTRY_STORAGE_KEY, JSON.stringify({ version: 1, ...normalizeWorkspaceRegistry(registry) }))
  } catch { /* 存储不可用时保留当前页面工作区管理 */ }
}

function workspaceRegistryAdd(registry, cwd) {
  const current = normalizeWorkspaceRegistry(registry)
  const raw = typeof cwd === 'string' ? cwd.trim() : ''
  if (!isUsableWorkspaceCwd(raw)) return current
  const id = workspacePathKey(raw)
  const custom = current.custom.slice()
  if (!custom.some((item) => workspacePathKey(item) === id)) custom.push(raw)
  return {
    custom,
    names: current.names.slice(),
    hidden: current.hidden.filter((key) => key !== id),
    order: current.order.filter((key) => key !== id),
    defaultCwd: current.defaultCwd,
  }
}

function workspaceRegistryRename(registry, workspaceKey, name) {
  const current = normalizeWorkspaceRegistry(registry)
  const id = workspacePathKey(workspaceKey)
  if (id === '') return current
  const label = normalizeWorkspaceName(name)
  const names = current.names.filter((entry) => entry.id !== id)
  if (label !== '') names.push({ id, name: label })
  return { custom: current.custom.slice(), names, hidden: current.hidden.slice(), order: current.order.slice(), defaultCwd: current.defaultCwd }
}

function workspaceRegistryRemove(registry, workspaceKey) {
  const current = normalizeWorkspaceRegistry(registry)
  const id = workspacePathKey(workspaceKey)
  if (id === '') return current
  return {
    custom: current.custom.filter((item) => workspacePathKey(item) !== id),
    names: current.names.filter((entry) => entry.id !== id),
    hidden: current.hidden.includes(id) ? current.hidden.slice() : [...current.hidden, id],
    order: current.order.filter((key) => key !== id),
    defaultCwd: current.defaultCwd !== '' && workspacePathKey(current.defaultCwd) === id ? '' : current.defaultCwd,
  }
}

function workspaceRegistryReorder(registry, orderedKeys) {
  const current = normalizeWorkspaceRegistry(registry)
  const hidden = new Set(current.hidden)
  const order = []
  const seen = new Set()
  for (const value of Array.isArray(orderedKeys) ? orderedKeys : []) {
    const id = workspacePathKey(value)
    if (id === '' || !isUsableWorkspaceCwd(id) || hidden.has(id) || seen.has(id)) continue
    seen.add(id)
    order.push(id)
  }
  for (const id of current.order) {
    if (seen.has(id) || hidden.has(id)) continue
    seen.add(id)
    order.push(id)
  }
  return { custom: current.custom.slice(), names: current.names.slice(), hidden: current.hidden.slice(), order, defaultCwd: current.defaultCwd }
}

function workspaceMoveKey(orderedKeys, sourceKey, targetKey, placement = 'before') {
  const list = Array.isArray(orderedKeys) ? orderedKeys.slice() : []
  if (typeof sourceKey !== 'string' || typeof targetKey !== 'string' || sourceKey === targetKey) return list
  const from = list.indexOf(sourceKey)
  const to = list.indexOf(targetKey)
  if (from < 0 || to < 0) return list
  const [moved] = list.splice(from, 1)
  const nextTarget = list.indexOf(targetKey)
  list.splice(nextTarget + (placement === 'after' ? 1 : 0), 0, moved)
  return list
}

function workspaceRegistryResetOrder(registry) {
  const current = normalizeWorkspaceRegistry(registry)
  return {
    custom: current.custom.slice(),
    names: current.names.slice(),
    hidden: current.hidden.slice(),
    order: [],
    defaultCwd: current.defaultCwd,
  }
}

function workspaceRegistryRestore(registry, workspaceKey, addToCustom = true) {
  const current = normalizeWorkspaceRegistry(registry)
  const id = workspacePathKey(workspaceKey)
  if (id === '' || !current.hidden.includes(id)) return current
  const custom = current.custom.slice()
  if (addToCustom === true && isUsableWorkspaceCwd(id) && !custom.some((item) => workspacePathKey(item) === id)) custom.push(id)
  return {
    custom,
    names: current.names.slice(),
    hidden: current.hidden.filter((key) => key !== id),
    order: current.order.slice(),
    defaultCwd: current.defaultCwd,
  }
}

function workspaceRegistryRestoreAll(registry, candidateIds = []) {
  const current = normalizeWorkspaceRegistry(registry)
  const candidates = new Set((Array.isArray(candidateIds) ? candidateIds : []).map((key) => workspacePathKey(key)).filter(Boolean))
  let next = current
  for (const key of current.hidden) {
    if (!isUsableWorkspaceCwd(key)) continue
    next = workspaceRegistryRestore(next, key, !candidates.has(key))
  }
  return next
}

function workspaceRegistrySetDefault(registry, workspaceCwd) {
  const current = normalizeWorkspaceRegistry(registry)
  const raw = typeof workspaceCwd === 'string' ? workspaceCwd.trim() : ''
  const hidden = new Set(current.hidden)
  const defaultCwd = isUsableWorkspaceCwd(raw) && !hidden.has(workspacePathKey(raw)) ? raw : ''
  return {
    custom: current.custom.slice(),
    names: current.names.slice(),
    hidden: current.hidden.slice(),
    order: current.order.slice(),
    defaultCwd,
  }
}

function workspaceDefaultNewCwd(registry, configuredDefaultCwd = '') {
  const normalized = normalizeWorkspaceRegistry(registry)
  if (normalized.defaultCwd !== '') return normalized.defaultCwd
  return typeof configuredDefaultCwd === 'string' ? configuredDefaultCwd : ''
}

function workspaceRegistryHides(registry, workspaceKey) {
  const id = workspacePathKey(workspaceKey)
  if (id === '') return false
  return normalizeWorkspaceRegistry(registry).hidden.includes(id)
}

function buildWorkspaceOptions({ defaultCwd = '', threads = [], extraCwds = [], registry = null } = {}) {
  const reg = normalizeWorkspaceRegistry(registry)
  const hidden = new Set(reg.hidden)
  const nameById = new Map(reg.names.map((entry) => [entry.id, entry.name]))
  const candidates = []
  const candidateById = new Map()
  const add = (value) => {
    const raw = typeof value === 'string' ? value.trim() : ''
    if (!isUsableWorkspaceCwd(raw)) return
    const id = workspacePathKey(raw)
    if (hidden.has(id) || candidateById.has(id)) return
    const item = { id, cwd: raw }
    candidateById.set(id, item)
    candidates.push(item)
  }
  for (const value of reg.custom) add(value)
  add(defaultCwd)
  for (const thread of Array.isArray(threads) ? threads : []) add(thread && thread.cwd)
  for (const value of Array.isArray(extraCwds) ? extraCwds : []) add(value)
  add(reg.defaultCwd)
  const defaultKey = workspacePathKey(reg.defaultCwd)
  const ordered = []
  const placed = new Set()
  for (const id of reg.order) {
    const item = candidateById.get(id)
    if (!item || placed.has(id)) continue
    placed.add(id)
    ordered.push(item)
  }
  for (const item of candidates) {
    if (placed.has(item.id)) continue
    placed.add(item.id)
    ordered.push(item)
  }
  const autoLabels = ordered.map((item) => workspaceLabel(item.cwd) || item.cwd)
  const customNames = ordered.map((item) => nameById.get(item.id) || '')
  const bases = ordered.map((item, index) => customNames[index] || autoLabels[index])
  const counts = new Map()
  for (const base of bases) counts.set(base, (counts.get(base) || 0) + 1)
  return ordered.map((item, index) => {
    const base = bases[index]
    let text = base
    if (counts.get(base) > 1) {
      const peers = ordered
        .filter((other, otherIndex) => otherIndex !== index && bases[otherIndex] === base)
        .map((other) => other.cwd)
      const suffix = workspaceSuffix(item.cwd, peers)
      if (suffix !== '') text = `${base} (${suffix})`
    }
    return {
      id: item.id,
      cwd: item.cwd,
      text,
      label: text,
      description: item.cwd,
      customName: customNames[index],
      autoLabel: autoLabels[index],
      isDefault: defaultKey !== '' && defaultKey === item.id,
    }
  })
}

// 只接收经 workspacePathKey 归一化的正斜杠工作区键，不在本函数内二次归一化。
function workspaceParentKey(key) {
  const value = typeof key === 'string' ? key : ''
  if (value === '' || value === '/' || /^[A-Za-z]:\/$/.test(value)) return ''
  if (value.startsWith('//')) {
    const parts = value.slice(2).split('/')
    return parts.length > 2 ? `//${parts.slice(0, -1).join('/')}` : ''
  }
  const index = value.lastIndexOf('/')
  if (index < 0) return ''
  if (index === 2 && /^[A-Za-z]:\//.test(value)) return value.slice(0, 3)
  const parent = value.slice(0, index)
  return parent === '' ? '/' : parent
}

function workspaceTreeItems(options, collapsedIds = []) {
  const collapsed = new Set((Array.isArray(collapsedIds) ? collapsedIds : []).filter((id) => typeof id === 'string' && id !== ''))
  const list = []
  const byId = new Map()
  for (const option of Array.isArray(options) ? options : []) {
    if (!option || typeof option !== 'object' || typeof option.id !== 'string' || option.id === '' || byId.has(option.id)) continue
    byId.set(option.id, option)
    list.push(option)
  }
  const parentById = new Map()
  for (const option of list) {
    let parent = workspaceParentKey(option.id)
    const visited = new Set()
    while (parent !== '' && !visited.has(parent)) {
      visited.add(parent)
      if (byId.has(parent)) {
        parentById.set(option.id, parent)
        break
      }
      parent = workspaceParentKey(parent)
    }
  }
  const children = new Map()
  for (const option of list) {
    const parent = parentById.get(option.id) || ''
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push(option)
  }
  const result = []
  const append = (option, depth) => {
    const kids = children.get(option.id) || []
    const hasChildren = kids.length > 0
    const expanded = hasChildren ? !collapsed.has(option.id) : true
    result.push({ ...option, depth, parentId: parentById.get(option.id) || '', hasChildren, expanded })
    if (!hasChildren || !expanded) return
    for (const child of kids) append(child, depth + 1)
  }
  for (const option of children.get('') || []) append(option, 0)
  return result
}

function workspaceSiblingKeys(items, id) {
  const list = Array.isArray(items) ? items : []
  const current = list.find((item) => item && item.id === id)
  if (!current) return []
  return list.filter((item) => item && item.parentId === current.parentId).map((item) => item.id)
}

function workspaceSearchOptions(options, query) {
  const tree = workspaceTreeItems(options, [])
  const flatten = (option) => ({ ...option, depth: 0, parentId: '', hasChildren: false, expanded: true })
  const raw = typeof query === 'string' ? query.trim().toLowerCase() : ''
  if (raw === '') return tree.map(flatten)
  const terms = raw.split(/\s+/).filter(Boolean).map((term) => term.replace(/\\/g, '/'))
  return tree.filter((option) => {
    const text = typeof option.text === 'string' ? option.text.toLowerCase() : ''
    const description = typeof option.description === 'string' ? option.description.toLowerCase().replace(/\\/g, '/') : ''
    const haystack = `${text}\n${description}`
    return terms.every((term) => haystack.includes(term))
  }).map(flatten)
}

function workspaceAncestorIds(options, id) {
  if (typeof id !== 'string' || id === '') return []
  const tree = workspaceTreeItems(options, [])
  const parentById = new Map(tree.map((option) => [option.id, option.parentId]))
  const ancestors = []
  let parent = parentById.get(id) || ''
  while (parent !== '' && !ancestors.includes(parent)) {
    ancestors.push(parent)
    parent = parentById.get(parent) || ''
  }
  return ancestors
}

function workspaceExpandForIds(collapsedIds, options, ids) {
  const collapsed = new Set((Array.isArray(collapsedIds) ? collapsedIds : []).filter((id) => typeof id === 'string' && id !== ''))
  const existing = new Set((Array.isArray(options) ? options : [])
    .filter((option) => option && typeof option.id === 'string' && option.id !== '')
    .map((option) => option.id))
  const targets = Array.isArray(ids) ? ids : [ids]
  for (const id of targets) {
    if (typeof id !== 'string' || id === '') continue
    collapsed.delete(id)
    let parent = workspaceParentKey(id)
    const visited = new Set()
    while (parent !== '' && !visited.has(parent)) {
      visited.add(parent)
      if (existing.has(parent)) collapsed.delete(parent)
      parent = workspaceParentKey(parent)
    }
  }
  return Array.from(collapsed)
}

function workspaceCollapsibleIds(options) {
  return workspaceTreeItems(options, []).filter((item) => item.hasChildren).map((item) => item.id)
}

function workspaceMenuOptionLabel(text, depth, icon) {
  const safeDepth = Number.isFinite(depth) && depth > 0 ? Math.floor(depth) : 0
  return h('span', { className: 'cdx-workspace-menu-label' },
    h('span', { className: 'cdx-workspace-menu-indent', 'aria-hidden': 'true', style: { width: `${safeDepth * 12}px` } }),
    h('span', { className: 'cdx-workspace-menu-icon', 'aria-hidden': 'true' }, icon),
    h('span', { className: 'cdx-workspace-menu-text' }, text))
}

function normalizeWorkspaceFilterText(value) {
  const raw = typeof value === 'string' ? value.trim().toLowerCase().replace(/\\/g, '/') : ''
  if (raw === '') return ''
  const trimmed = raw.replace(/\/+$/, '')
  return trimmed === '' ? '/' : trimmed
}

function workspaceMatchesFilter(option, query) {
  const rawQuery = typeof query === 'string' ? query : ''
  const terms = rawQuery.trim().split(/\s+/).map((term) => normalizeWorkspaceFilterText(term)).filter(Boolean)
  if (terms.length === 0) return true
  if (!option || typeof option !== 'object') return false
  const name = normalizeWorkspaceFilterText(option.text)
  const path = normalizeWorkspaceFilterText(option.description)
  return terms.every((term) => name.includes(term) || path.includes(term))
}

function filterWorkspaceOptions(options, query) {
  const list = Array.isArray(options) ? options : []
  return list.filter((option) => workspaceMatchesFilter(option, query))
}

function directoryPickerErrorMessage(reason) {
  const raw = typeof reason === 'string'
    ? reason
    : (reason && typeof reason.message === 'string' ? reason.message : '')
  const message = raw.trim()
  return `选择目录失败：${message || '未知错误'}`
}

function workspaceMatchesThread(thread, workspaceKey) {
  return workspaceKey === '' || workspacePathKey(thread && thread.cwd) === workspaceKey
}

function workspaceMenuValue(workspaceKey) {
  return workspaceKey === '' ? WORKSPACE_ALL_OPTION_ID : workspaceKey
}

function loadStoredWorkspaceCwd(storage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return ''
    const raw = storage.getItem(WORKSPACE_STORAGE_KEY)
    const value = typeof raw === 'string' ? raw.trim() : ''
    return isUsableWorkspaceCwd(value) ? value : ''
  } catch {
    return ''
  }
}

function saveStoredWorkspaceCwd(storage, cwd) {
  try {
    if (!storage || typeof storage.setItem !== 'function') return
    const value = typeof cwd === 'string' ? cwd.trim() : ''
    storage.setItem(WORKSPACE_STORAGE_KEY, isUsableWorkspaceCwd(value) ? value : '')
  } catch { /* 存储不可用时保留当前页面选择 */ }
}

function makeClientMessageId() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  } catch { /* 非安全上下文没有 randomUUID */ }
  return `cdx-${Date.now()}-${Math.random().toString(36).slice(2)}`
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

const THREAD_QUERY_PARAM = 'thread'

function threadIdFromSearch(search = '') {
  try {
    const value = new URLSearchParams(typeof search === 'string' ? search : '').get(THREAD_QUERY_PARAM)
    const id = value === null ? '' : value.trim()
    return id === '' ? null : id
  } catch {
    return null
  }
}

function threadUrlWithId(href, threadId) {
  const id = typeof threadId === 'string' ? threadId.trim() : ''
  try {
    const url = new URL(typeof href === 'string' ? href : '')
    if (id === '') url.searchParams.delete(THREAD_QUERY_PARAM)
    else url.searchParams.set(THREAD_QUERY_PARAM, id)
    return url.href
  } catch {
    return id === '' ? '/' : `/?${THREAD_QUERY_PARAM}=${encodeURIComponent(id)}`
  }
}

function replaceThreadLocation(threadId) {
  if (typeof window === 'undefined' || !window || !window.history || typeof window.history.replaceState !== 'function') return
  let href = ''
  try { href = window.location && typeof window.location.href === 'string' ? window.location.href : '' } catch { href = '' }
  try { window.history.replaceState(null, '', threadUrlWithId(href, threadId)) } catch { /* 地址栏不可写时仍可切换会话 */ }
}

function plainPrimaryClick(event) {
  if (!event || typeof event !== 'object' || event.defaultPrevented) return false
  return (event.button ?? 0) === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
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
  const status = normalizeThreadStatus(thread.status)
  return {
    id: thread.id,
    name: thread.name ?? null,
    preview: typeof thread.preview === 'string' ? thread.preview : '',
    cwd: thread.cwd ?? '',
    model: thread.model ?? null,
    modelProvider: thread.modelProvider ?? null,
    createdAt: thread.createdAt ?? null,
    updatedAt: thread.updatedAt ?? null,
    status,
    ephemeral: thread.ephemeral === true,
  }
}

function threadStatusType(status) {
  if (typeof status === 'string') return status
  if (status && typeof status === 'object' && typeof status.type === 'string') return status.type
  return null
}

function normalizeThreadStatus(status) {
  if (typeof status === 'string') return status
  if (!status || typeof status !== 'object' || Array.isArray(status)) return null
  const type = typeof status.type === 'string' && status.type !== '' ? status.type : null
  const activeFlags = Array.isArray(status.activeFlags)
    ? status.activeFlags.filter((flag) => typeof flag === 'string' && flag !== '')
    : []
  if (type === null && activeFlags.length === 0) return null
  return { type, activeFlags }
}

function threadStatusActiveFlags(status) {
  if (!status || typeof status !== 'object' || Array.isArray(status)) return []
  return Array.isArray(status.activeFlags)
    ? status.activeFlags.filter((flag) => typeof flag === 'string' && flag !== '')
    : []
}

function threadStatusWithType(status, type) {
  const activeFlags = threadStatusActiveFlags(status)
  return activeFlags.length > 0 ? { type, activeFlags } : type
}

function waitingKindForStatus(status) {
  if (!threadStatusIsRunning(status)) return ''
  const flags = threadStatusActiveFlags(status)
  if (flags.includes('waitingOnUserInput')) return 'input'
  if (flags.includes('waitingOnApproval')) return 'approval'
  return ''
}

function threadStatusIsRunning(status) {
  const type = threadStatusType(status)
  return type === 'active' || type === 'running'
}

function resolveThreadRunning(thread, liveStatus, submitting) {
  if (submitting === true) return true
  if (!thread || typeof thread !== 'object') return false
  return threadStatusIsRunning(liveStatus !== undefined ? liveStatus : thread.status)
}

function applyThreadLiveStatus(summary, liveStatus) {
  if (!summary || typeof summary !== 'object') return summary
  return liveStatus === undefined ? summary : { ...summary, status: liveStatus }
}

function pendingRequestThreadId(request) {
  if (!request || typeof request !== 'object') return ''
  const params = request.params
  if (!params || typeof params !== 'object' || Array.isArray(params)) return ''
  if (typeof params.threadId === 'string' && params.threadId !== '') return params.threadId
  if (typeof params.conversationId === 'string' && params.conversationId !== '') return params.conversationId
  return ''
}

function pendingRequestKind(request) {
  if (!request || typeof request !== 'object') return ''
  const method = typeof request.method === 'string' ? request.method : ''
  if (method === 'item/tool/requestUserInput') return 'input'
  if (method === 'item/commandExecution/requestApproval' || method === 'item/fileChange/requestApproval' || method === 'item/permissions/requestApproval') return 'approval'
  return 'request'
}

function waitingRequestKind(pending, threadId) {
  if (!Array.isArray(pending) || typeof threadId !== 'string' || threadId === '') return ''
  let approval = false
  let request = false
  for (const item of pending) {
    if (pendingRequestThreadId(item) !== threadId) continue
    const kind = pendingRequestKind(item)
    if (kind === 'input') return 'input'
    if (kind === 'approval') approval = true
    else if (kind === 'request') request = true
  }
  if (approval) return 'approval'
  return request ? 'request' : ''
}

function waitingThreadKind(pending, threadId, status) {
  const requestKind = waitingRequestKind(pending, threadId)
  if (requestKind === 'input') return 'input'
  const statusKind = waitingKindForStatus(status)
  if (statusKind === 'input') return 'input'
  if (requestKind === 'approval' || statusKind === 'approval') return 'approval'
  return requestKind === 'request' ? 'request' : ''
}

function thinkingIndicatorText(kind, detailText = '') {
  if (kind === 'input') return '等待你的回答'
  if (kind === 'approval') return '等待你的审批'
  if (kind === 'request') return '等待你处理请求'
  const detail = typeof detailText === 'string' ? detailText.trim() : ''
  if (detail === '' || detail === '未连接' || detail === '无活动回合') return 'Codex 正在思考…'
  return `Codex 正在思考… · ${detail}`
}

function threadBusyState(thread, trackedTurnId, submitting) {
  if (!thread || typeof thread !== 'object') return false
  if (submitting === true) return true
  if (typeof trackedTurnId === 'string' && trackedTurnId !== '') return true
  const turns = Array.isArray(thread.turns) ? thread.turns : []
  const last = turns.length > 0 ? turns[turns.length - 1] : null
  return Boolean(last && typeof last === 'object' && last.status === 'inProgress')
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

// ---------------------------------------------------------------- permission modes & labels

const BUILTIN_PERMISSIONS = {
  ':read-only': {
    label: '只读',
    description: '只能读取内容，不能修改文件或执行写入操作',
    approvalPolicy: 'never',
    icon: 'read',
  },
  ':workspace': {
    label: '工作区内修改',
    description: '允许修改工作目录内的文件；需要额外权限时先向你确认',
    approvalPolicy: 'on-request',
    icon: 'workspace',
  },
  ':danger-full-access': {
    label: '完全访问',
    description: '不限制文件访问与命令执行，Codex 完全自主运行',
    approvalPolicy: 'never',
    icon: 'full',
  },
}
const DEFAULT_MODE_ID = ':workspace'
const DEFAULT_APPROVAL_POLICY = 'on-request'
const APPROVAL_POLICY_VALUES = new Set(['untrusted', 'on-request', 'never'])

const EFFORT_LABELS = {
  none: '关闭',
  minimal: '极低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最高',
}

function effortLabel(effort) {
  return EFFORT_LABELS[effort] || String(effort || '')
}

function approvalPolicyForMode(id) {
  const builtin = BUILTIN_PERMISSIONS[id]
  return builtin ? builtin.approvalPolicy : DEFAULT_APPROVAL_POLICY
}

function permissionVisual(id, description) {
  const builtin = BUILTIN_PERMISSIONS[id]
  let menuIcon
  let triggerIcon
  if (builtin && builtin.icon === 'read') {
    menuIcon = h(P.PermissionIconReadOnlyRegular)
    triggerIcon = h(P.PermissionIconReadOnlyMedium)
  } else if (builtin && builtin.icon === 'workspace') {
    menuIcon = h(P.PermissionIconWorkspaceWriteRegular)
    triggerIcon = h(P.PermissionIconWorkspaceWriteMedium)
  } else if (builtin && builtin.icon === 'full') {
    menuIcon = h(P.PermissionIconFullAccessRegular)
    triggerIcon = h(P.PermissionIconFullAccessMedium)
  } else {
    menuIcon = h(P.IconShieldOutlineRegular, { size: 16 })
    triggerIcon = h(P.IconShieldOutlineRegular, { size: 16 })
  }
  return {
    label: builtin ? builtin.label : (description || id || '权限模式'),
    description: builtin ? builtin.description : (description || null),
    approvalPolicy: builtin ? builtin.approvalPolicy : DEFAULT_APPROVAL_POLICY,
    menuIcon,
    triggerIcon,
  }
}

function permissionIdFromThreadResult(result) {
  const rec = asRecord(result)
  if (!rec) return ''
  const active = asRecord(rec.activePermissionProfile)
  if (active && typeof active.id === 'string' && active.id !== '') return active.id
  const sandbox = typeof rec.sandbox === 'string' ? rec.sandbox : (asRecord(asRecord(rec.sandbox)) || {}).type
  if (sandbox === 'readOnly') return ':read-only'
  if (sandbox === 'workspaceWrite') return ':workspace'
  if (sandbox === 'dangerFullAccess') return ':danger-full-access'
  return ''
}

// ---------------------------------------------------------------- official-menu picker

function MenuPicker({ value, options, onChange, ariaLabel, icon, display, className, disabled, side, align, listClassName, triggerClassName, footer }) {
  const [open, setOpen] = useState(false)
  const list = Array.isArray(options) ? options : []
  const current = list.find((o) => o.id === value) || null
  const items = list.map((o) => ({
    id: o.id,
    label: o.label,
    icon: o.icon,
    disabled: o.disabled === true,
  }))
  const isDisabled = disabled === true || list.length === 0
  const anchor = h('button', {
    type: 'button',
    className: `cdx-picker-trigger${open ? ' open' : ''}${triggerClassName ? ' ' + triggerClassName : ''}`,
    'aria-label': ariaLabel || (current ? current.text : ''),
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    disabled: isDisabled,
    title: current && current.description ? current.description : (ariaLabel || undefined),
    onClick: () => { if (!isDisabled) setOpen(!open) },
  },
    icon != null ? h('span', { className: 'cdx-picker-icon', 'aria-hidden': true }, icon) : null,
    h('span', { className: 'cdx-picker-label' }, display != null ? display : (current ? current.text : '')),
    h(P.IconChevronDownOutlineRegular, { size: 12, className: `cdx-picker-chevron${open ? ' open' : ''}` }))
  return h(P.Menu, {
    open: open && !isDisabled,
    anchor,
    items,
    selectedId: value,
    onSelect: (id) => {
      setOpen(false)
      if (id !== value) onChange(id)
    },
    onClose: () => setOpen(false),
    side: side || 'top',
    align: align || 'start',
    portal: true,
    maxVisibleRows: 10,
    className: `cdx-picker${className ? ' ' + className : ''}`,
    listClassName: `cdx-menu-list${listClassName ? ' ' + listClassName : ''}`,
    ...(Array.isArray(footer) && footer.length > 0 ? { footer } : {}),
  })
}

function WorkspacePicker({ value, options, onChange, icon, ariaLabel, display }) {
  const [open, setOpen] = useState(false)
  const [collapsedIds, setCollapsedIds] = useState(() => loadStoredIdList(WORKSPACE_COLLAPSED_STORAGE_KEY))
  const [query, setQuery] = useState('')
  const list = Array.isArray(options) ? options : []
  const searching = typeof query === 'string' && query.trim() !== ''
  const current = value === WORKSPACE_ALL_OPTION_ID ? null : (list.find((option) => option.id === value) || null)
  const title = value === WORKSPACE_ALL_OPTION_ID
    ? '显示所有工作区的会话；新对话使用默认工作区（未设置时用默认工作目录）'
    : ((current && current.description) || ariaLabel)
  const rows = useMemo(
    () => (searching ? workspaceSearchOptions(list, query) : workspaceTreeItems(list, collapsedIds)),
    [list, collapsedIds, searching, query],
  )
  useEffect(() => { saveStoredIdList(WORKSPACE_COLLAPSED_STORAGE_KEY, collapsedIds) }, [collapsedIds])
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key === WORKSPACE_COLLAPSED_STORAGE_KEY || event.key === null) {
        setCollapsedIds(loadStoredIdList(WORKSPACE_COLLAPSED_STORAGE_KEY))
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  const anchor = h('button', {
    type: 'button',
    className: `cdx-picker-trigger${open ? ' open' : ''} cdx-workspace-picker`,
    'aria-label': ariaLabel,
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    title,
    onClick: () => {
      if (open) setQuery('')
      setOpen(!open)
    },
  },
    h('span', { className: 'cdx-picker-icon', 'aria-hidden': true }, icon),
    h('span', { className: 'cdx-picker-label' }, display),
    h(P.IconChevronDownOutlineRegular, { size: 12, className: `cdx-picker-chevron${open ? ' open' : ''}` }))
  const choose = (id) => {
    const ancestors = workspaceAncestorIds(list, id)
    if (ancestors.length > 0) {
      setCollapsedIds((previous) => (previous.some((parentId) => ancestors.includes(parentId))
        ? previous.filter((parentId) => !ancestors.includes(parentId))
        : previous))
    }
    setQuery('')
    setOpen(false)
    if (id !== value) onChange(id)
  }
  const toggleCollapsed = (id) => {
    setCollapsedIds((previous) => toggleStoredId(previous, id))
  }
  const allItem = {
    id: WORKSPACE_ALL_OPTION_ID,
    label: workspaceMenuOptionLabel('全部工作区', 0, h(P.IconWorkspaceTreeOutlineRegular, { size: 15 })),
  }
  const footer = [{
    id: WORKSPACE_MANAGE_OPTION_ID,
    label: '管理工作区…',
    icon: h(P.IconSlidersTwoOutlineRegular, { size: 16 }),
  }]
  const renderRow = (row, showToggle) => {
    const selected = row.id === value
    const toggleLabel = row.expanded ? `折叠 ${row.text}` : `展开 ${row.text}`
    return h('div', {
      key: row.id,
      className: 'cdx-workspace-tree-row',
      'data-workspace-tree-row': row.id,
      'data-depth': row.depth,
      style: { paddingLeft: `${row.depth * 12}px` },
    },
      showToggle && row.hasChildren ? h('button', {
        type: 'button',
        className: 'cdx-workspace-tree-toggle',
        tabIndex: -1,
        'data-workspace-tree-toggle': row.id,
        'aria-label': toggleLabel,
        'aria-expanded': row.expanded,
        title: toggleLabel,
        onClick: (event) => {
          event.stopPropagation()
          toggleCollapsed(row.id)
        },
      }, h(row.expanded ? P.IconChevronDownOutlineRegular : P.IconChevronRightOutlineRegular, { size: 14 }))
        : h('span', { className: 'cdx-workspace-tree-spacer', 'aria-hidden': 'true' }),
      h('div', { className: 'cdx-workspace-tree-item' },
        h(P.MenuItemButton, {
          icon: h(P.IconFolderCloseRegular, { size: 15 }),
          current: selected,
          onSelect: () => choose(row.id),
        }, h('span', { className: 'cdx-workspace-tree-select' },
          h('span', { className: 'cdx-workspace-tree-text' }, row.text),
          selected ? h(P.IconCheckOutlineRegular, { size: 14, className: 'cdx-workspace-tree-check' }) : null))))
  }
  const children = searching
    ? (rows.length > 0
      ? rows.map((row) => renderRow(row, false))
      : [h('div', { key: 'workspace-search-empty', className: 'cdx-workspace-search-empty', role: 'status' }, '未找到匹配的工作区')])
    : rows.map((row) => renderRow(row, true))
  return h(P.Menu, {
    open,
    anchor,
    items: searching ? [] : [allItem],
    footer,
    search: {
      label: '搜索工作区',
      value: query,
      onChange: setQuery,
      clearLabel: query !== '' ? '清除搜索' : undefined,
      skipAutoFocusOnTouch: true,
    },
    selectedId: value,
    onSelect: choose,
    onClose: () => {
      setQuery('')
      setOpen(false)
    },
    side: 'bottom',
    align: 'start',
    portal: true,
    maxVisibleRows: 10,
    className: 'cdx-picker',
    listClassName: 'cdx-menu-list cdx-workspace-menu',
  }, children)
}

// ---------------------------------------------------------------- transcript items

function joinTextParts(value) {
  if (typeof value === 'string') return value
  if (!Array.isArray(value)) return ''
  return value.map((part) => {
    const rec = asRecord(part)
    return rec && typeof rec.text === 'string' ? rec.text : ''
  }).filter((t) => t !== '').join('\n')
}

const ATTACHED_IMAGE_ONLY_PROMPT = '请查看所附图片。'
const ATTACHED_FILE_ONLY_PROMPT = '请查看所附文件。'
const ATTACHED_FILES_HEADING = 'Attached files are available locally at these paths:'
const ATTACHED_FILE_PATH_PATTERN = /^(?:[A-Za-z]:[\\/]|\/|\\\\)[^\r\n]+$/
const MAX_ATTACHMENT_COUNT = 12
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024

function formatAttachmentSize(bytes) {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value < 0) return ''
  if (value < 1024) return `${Math.round(value)} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KiB`
  return `${(value / (1024 * 1024)).toFixed(1)} MiB`
}

function localImagePaths(content) {
  if (!Array.isArray(content)) return []
  const paths = []
  for (const part of content) {
    const rec = asRecord(part)
    if (!rec || rec.type !== 'localImage' || typeof rec.path !== 'string') continue
    const path = rec.path.trim()
    if (path !== '' && !paths.includes(path)) paths.push(path)
  }
  return paths
}

function splitAttachmentReferences(value) {
  const raw = typeof value === 'string' ? value : ''
  const marker = `${ATTACHED_FILES_HEADING}\n`
  const index = raw.lastIndexOf(marker)
  if (index < 0) return { text: raw, attachments: [] }
  const prefix = raw.slice(0, index)
  if (prefix !== '' && !prefix.endsWith('\n\n')) return { text: raw, attachments: [] }
  const lines = raw.slice(index + marker.length).split(/\r?\n/)
  if (lines.length === 0 || lines.some((line) => line === '')) return { text: raw, attachments: [] }
  const attachments = []
  for (const line of lines) {
    const match = /^- (.*?): ([^\r\n]+)$/.exec(line)
    if (!match) return { text: raw, attachments: [] }
    const name = match[1]
    const path = match[2]
    if (name === '' || !ATTACHED_FILE_PATH_PATTERN.test(path)) return { text: raw, attachments: [] }
    attachments.push({ name, path, image: false })
  }
  let text = prefix
  if (text.endsWith('\n\n')) text = text.slice(0, -2)
  return { text, attachments }
}

function normalizeMessageAttachments(attachments) {
  const list = []
  const byPath = new Map()
  for (const attachment of Array.isArray(attachments) ? attachments : []) {
    const rec = asRecord(attachment)
    if (!rec || typeof rec.path !== 'string') continue
    const path = rec.path.trim()
    if (path === '') continue
    const existing = byPath.get(path)
    if (existing) {
      if (rec.image === true) existing.image = true
      continue
    }
    const rawName = typeof rec.name === 'string' ? rec.name.trim() : ''
    const name = rawName || path.split(/[\\/]/).pop() || '附件'
    const item = { name, path, image: rec.image === true }
    byPath.set(path, item)
    list.push(item)
  }
  return list
}

function userMessagePresentation(content) {
  const rawText = joinTextParts(content)
  const parsed = splitAttachmentReferences(rawText)
  const localImages = localImagePaths(content).map((path) => ({
    name: path.split(/[\\/]/).pop() || '图片',
    path,
    image: true,
  }))
  const attachments = normalizeMessageAttachments([...parsed.attachments, ...localImages])
  const images = []
  const files = []
  for (const attachment of attachments) {
    if (attachment.image) images.push(attachment.path)
    else files.push({ name: attachment.name, path: attachment.path })
  }
  let text = parsed.text
  const trimmed = text.trim()
  if (trimmed === ATTACHED_IMAGE_ONLY_PROMPT && images.length > 0) text = ''
  else if (trimmed === ATTACHED_FILE_ONLY_PROMPT && files.length > 0) text = ''
  return { text, images, files }
}

function buildAttachmentInput(text, attachments) {
  const trimmed = typeof text === 'string' ? text.trim() : ''
  const images = []
  const files = []
  const seen = new Set()
  for (const attachment of Array.isArray(attachments) ? attachments : []) {
    const rec = asRecord(attachment)
    if (!rec || typeof rec.path !== 'string') continue
    const path = rec.path.trim()
    if (path === '' || seen.has(path)) continue
    seen.add(path)
    const rawName = typeof rec.name === 'string' ? rec.name.trim() : ''
    const name = rawName || path.split(/[\\/]/).pop() || '附件'
    if (rec.image === true) images.push(path)
    else files.push({ name, path })
  }
  let prompt = trimmed
  if (prompt === '') {
    if (files.length > 0) prompt = ATTACHED_FILE_ONLY_PROMPT
    else if (images.length > 0) prompt = ATTACHED_IMAGE_ONLY_PROMPT
  }
  if (prompt !== '' && files.length > 0) {
    const references = files.map((file) => `- ${file.name}: ${file.path}`).join('\n')
    prompt = `${prompt}\n\n${ATTACHED_FILES_HEADING}\n${references}`
  }
  const input = []
  if (prompt !== '') input.push({ type: 'text', text: prompt })
  for (const path of images) input.push({ type: 'localImage', path })
  return input
}

function filesFromTransfer(transfer) {
  if (!transfer) return []
  const files = []
  try {
    const list = transfer.files
    if (list && typeof list.length === 'number') {
      for (let index = 0; index < list.length; index += 1) {
        const file = list[index]
        if (file) files.push(file)
      }
    }
  } catch { /* 非法 files 列表按空处理 */ }
  if (files.length === 0) {
    try {
      const items = transfer.items
      if (items && typeof items.length === 'number') {
        for (let index = 0; index < items.length; index += 1) {
          try {
            const item = items[index]
            if (!item || item.kind !== 'file' || typeof item.getAsFile !== 'function') continue
            const file = item.getAsFile()
            if (file) files.push(file)
          } catch { /* 单个畸形 item 不影响其余文件 */ }
        }
      }
    } catch { /* 非法 items 列表按空处理 */ }
  }
  return files
}

function transferHasFiles(transfer) {
  if (!transfer) return false
  try {
    const files = transfer.files
    if (files && typeof files.length === 'number' && files.length > 0) return true
  } catch { /* 继续检查 types/items */ }
  try {
    const types = transfer.types
    if (types && typeof types.length === 'number') {
      for (let index = 0; index < types.length; index += 1) {
        if (types[index] === 'Files') return true
      }
    }
  } catch { /* 继续检查 items */ }
  try {
    const items = transfer.items
    if (items && typeof items.length === 'number') {
      for (let index = 0; index < items.length; index += 1) {
        const item = items[index]
        if (item && item.kind === 'file') return true
      }
    }
  } catch { /* 非法 items 按无文件处理 */ }
  return false
}

function normalizeUploadedAttachment(value) {
  const rec = asRecord(value)
  if (!rec) return null
  const path = typeof rec.path === 'string' ? rec.path.trim() : ''
  if (path === '') return null
  const rawName = typeof rec.name === 'string' ? rec.name.trim() : ''
  const fallbackName = path.split(/[\\/]/).pop() || '附件'
  const rawSize = Number(rec.size)
  return {
    name: rawName || fallbackName,
    path,
    size: Number.isFinite(rawSize) && rawSize >= 0 ? rawSize : 0,
    image: rec.image === true,
  }
}

function steerContentKey(content) {
  if (!Array.isArray(content)) return '[]'
  return JSON.stringify(content.map((part) => {
    const rec = asRecord(part) || {}
    return { type: rec.type, text: rec.text, path: rec.path, url: rec.url }
  }))
}

function mergeAttachments(current, additions) {
  const next = []
  const seen = new Set()
  for (const list of [current, additions]) {
    for (const attachment of Array.isArray(list) ? list : []) {
      const rec = asRecord(attachment)
      if (!rec || typeof rec.path !== 'string' || rec.path === '' || seen.has(rec.path)) continue
      seen.add(rec.path)
      next.push(rec)
    }
  }
  return next
}

function promptTextOfItem(item) {
  if (!item || item.type !== 'userMessage') return ''
  return userMessagePresentation(item.content).text.trim()
}

function addPromptHistoryItem(entry, item) {
  const text = promptTextOfItem(item)
  if (text === '') return false
  const itemId = typeof item.id === 'string' && item.id !== '' ? item.id : ''
  const existing = itemId !== '' ? entry.indexes.get(itemId) : undefined
  if (existing === undefined) {
    if (itemId !== '') entry.indexes.set(itemId, entry.prompts.length)
    entry.prompts.push(text)
  } else {
    entry.prompts[existing] = text
  }
  return true
}

function promptHistoryEntryFromThread(thread) {
  const entry = { prompts: [], indexes: new Map() }
  const turns = thread && Array.isArray(thread.turns) ? thread.turns : []
  for (const turn of turns) {
    const items = turn && Array.isArray(turn.items) ? turn.items : []
    for (const item of items) addPromptHistoryItem(entry, item)
  }
  return entry
}

function promptHistoryStep(entry, nav, key, options = {}) {
  const prompts = entry && Array.isArray(entry.prompts) ? entry.prompts : []
  const current = nav && Number.isInteger(nav.index) ? nav : { index: null, draft: '' }
  const draft = typeof current.draft === 'string' ? current.draft : ''
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return { handled: false, nav: current }
  if (prompts.length === 0) return { handled: false, nav: { index: null, draft: '' } }
  if (key === 'ArrowUp') {
    if (current.index === null) {
      if (options.caretOnFirstLine !== true) return { handled: false, nav: current }
      const draftValue = typeof options.value === 'string' ? options.value : ''
      const entryIndex = prompts.length - 1
      return { handled: true, value: prompts[entryIndex], nav: { index: entryIndex, draft: draftValue } }
    }
    const nextIndex = Math.max(0, current.index - 1)
    return { handled: true, value: prompts[nextIndex], nav: { index: nextIndex, draft } }
  }
  if (current.index === null) return { handled: false, nav: current }
  const nextIndex = current.index + 1
  if (nextIndex < prompts.length) {
    return { handled: true, value: prompts[nextIndex], nav: { index: nextIndex, draft } }
  }
  return { handled: true, value: draft, nav: { index: null, draft: '' } }
}

function finalAgentMessageOfTurn(turn) {
  const items = turn && Array.isArray(turn.items) ? turn.items : []
  let fallback = null
  let final = null
  for (const item of items) {
    if (!item || item.type !== 'agentMessage') continue
    if (typeof item.text !== 'string' || item.text.trim() === '') continue
    fallback = item
    if (item.phase === 'final_answer') final = item
  }
  return final || fallback
}

function threadCopyMarkdown(thread) {
  if (!thread || typeof thread !== 'object') return ''
  const rawTitle = typeof thread.name === 'string' && thread.name.trim() !== ''
    ? thread.name.trim()
    : (typeof thread.preview === 'string' ? thread.preview.trim() : '')
  const title = rawTitle.replace(/\s+/g, ' ') || '未命名对话'
  const turns = Array.isArray(thread.turns) ? thread.turns : []
  const blocks = []
  for (const turn of turns) {
    if (!turn || typeof turn !== 'object') continue
    const items = Array.isArray(turn.items) ? turn.items : []
    const parts = []
    for (const item of items) {
      if (!item || typeof item !== 'object' || item.type !== 'userMessage') continue
      const text = userMessagePresentation(item.content).text.trim()
      if (text === '') continue
      parts.push(text.split(/\r?\n/).map((line) => (line === '' ? '>' : `> ${line}`)).join('\n'))
    }
    const final = finalAgentMessageOfTurn(turn)
    const reply = final && typeof final.text === 'string' ? final.text.trim() : ''
    if (reply !== '') parts.push(reply)
    if (parts.length > 0) blocks.push(parts.join('\n\n'))
  }
  if (blocks.length === 0) return ''
  return `# ${title}\n\n${blocks.join('\n\n')}\n`
}

function threadMarkdownFilename(title) {
  const raw = typeof title === 'string' ? title : ''
  let name = raw
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .trim()
  if (name === '') name = '未命名对话'
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = `_${name}`
  const chars = Array.from(name)
  if (chars.length > 80) {
    name = chars.slice(0, 80).join('').replace(/[. ]+$/g, '').trim()
    if (name === '') name = '未命名对话'
  }
  return `${name}.md`
}

function badgeForStatus(status) {
  if (status === 'completed') return ['完成', 'success']
  if (status === 'failed' || status === 'declined' || status === 'systemError') return ['失败', 'danger']
  if (status === 'inProgress') return ['进行中', 'neutral']
  return [String(status || ''), 'neutral']
}

function ItemTime({ ms, className }) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return null
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return null
  const detail = formatMessageTime(ms, true)
  return h('time', {
    className: `cdx-item-time${className ? ' ' + className : ''}`,
    dateTime: date.toISOString(),
    title: `消息时间：${detail}`,
    'aria-label': `消息时间：${detail}`,
  }, formatMessageTime(ms, false))
}

function DisclosureCard({ icon, title, sub, badge, tone, defaultOpen = false, children, className, running, timeMs }) {
  const [open, setOpen] = useState(defaultOpen)
  const accessory = timeMs != null || badge
    ? h('span', { className: 'cdx-tool-accessory' },
      timeMs != null ? h(ItemTime, { ms: timeMs }) : null,
      badge ? h(P.Tag, { tone: tone || 'neutral', className: 'cdx-tool-badge' }, badge) : null)
    : undefined
  return h('div', { className: `cdx-tool-card${className ? ' ' + className : ''}` },
    h(P.DisclosureRow, {
      icon,
      title,
      open,
      expandable: true,
      expandOnRowClick: true,
      running: Boolean(running),
      onToggle: () => setOpen((value) => !value),
      collapsedContent: sub ? h('span', { className: 'cdx-tool-sub' }, sub) : undefined,
      headerAccessory: accessory,
    }, open ? h('div', { className: 'cdx-tool-body' }, children) : undefined))
}

// ---------------------------------------------------------------- markdown table helpers

const TABLE_TOOLBAR_HEIGHT = 44

function tableColumnCount(table) {
  const rows = table && table.rows
  const first = rows && rows.length > 0 ? rows[0] : null
  const cells = first && first.cells
  return cells ? cells.length : 0
}

function tableOverflowState(scrollWidth, clientWidth, scrollLeft) {
  const max = Math.max(0, Number(scrollWidth || 0) - Number(clientWidth || 0))
  const left = Math.max(0, Math.abs(Number(scrollLeft || 0)))
  const scrollable = max > 1
  return { scrollable, hasStart: scrollable && left > 1, hasEnd: scrollable && left < max - 1 }
}

function sameTableInfos(a, b) {
  if (a === b) return true
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i]
    const y = b[i]
    if (!x || !y) return false
    if (x.index !== y.index || x.columns !== y.columns || x.top !== y.top || x.left !== y.left || x.width !== y.width || x.height !== y.height || x.scrollable !== y.scrollable || x.hasStart !== y.hasStart || x.hasEnd !== y.hasEnd) return false
  }
  return true
}

function MarkdownContent({ text, streaming = false, variant, cwd }) {
  const containerRef = useRef(null)
  const expandedHeaderRef = useRef(null)
  const [tableInfos, setTableInfos] = useState([])
  const [expandedTable, setExpandedTable] = useState(null)
  const tableScrollPositionsRef = useRef(new Map())
  const tableWrapperNodesRef = useRef(new Map())
  const savedOuterScrollRef = useRef(null)
  const expandedMainScrollRef = useRef(null)
  const returnFocusTableRef = useRef(null)
  const refreshTablesRef = useRef(() => {})
  const pathImages = useMemo(() => ({
    resolve: (value) => {
      const path = resolveMarkdownLocalPath(value, cwd)
      return path === null ? undefined : localFileMediaUrl(path)
    },
  }), [cwd])
  const openFile = useCallback((path) => {
    const resolved = resolveMarkdownLocalPath(path, cwd, true)
    const url = resolved === null ? undefined : localFileMediaUrl(resolved)
    if (url) openMediaInNewWindow(url)
  }, [cwd])

  useEffect(() => {
    const root = containerRef.current
    if (!root) return undefined
    const syncImages = () => {
      if (typeof document === 'undefined') return
      const base = document.baseURI
      for (const img of root.querySelectorAll('img')) {
        const src = img.getAttribute('src')
        const eligible = !img.closest('a, button') && src !== null && isSameOriginMediaUrl(src, base)
        if (!eligible) {
          if (img.hasAttribute('data-cdx-image-link')) {
            img.removeAttribute('data-cdx-image-link')
            img.removeAttribute('tabindex')
            img.removeAttribute('role')
            img.removeAttribute('aria-label')
            img.removeAttribute('title')
          }
          continue
        }
        const alt = (img.getAttribute('alt') || '').trim()
        img.setAttribute('data-cdx-image-link', '')
        img.setAttribute('tabindex', '0')
        img.setAttribute('role', 'link')
        img.setAttribute('title', '在新窗口打开图片')
        img.setAttribute('aria-label', alt !== '' ? `${alt}（在新窗口打开）` : '在新窗口打开图片')
      }
    }
    const dispatchMediaLayout = () => {
      if (root.isConnected && typeof CustomEvent === 'function') {
        root.dispatchEvent(new CustomEvent('cdx-media-load', { bubbles: true }))
      }
    }
    const notifyMediaLayout = (defer) => {
      if (!defer || typeof requestAnimationFrame !== 'function') {
        dispatchMediaLayout()
        return
      }
      requestAnimationFrame(dispatchMediaLayout)
    }
    syncImages()
    const onMediaLoad = () => notifyMediaLayout(false)
    const onMediaError = () => notifyMediaLayout(true)
    root.addEventListener('load', onMediaLoad, true)
    root.addEventListener('error', onMediaError, true)
    const observer = typeof MutationObserver === 'function' ? new MutationObserver(syncImages) : null
    if (observer) observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'alt'] })
    return () => {
      if (observer) observer.disconnect()
      root.removeEventListener('load', onMediaLoad, true)
      root.removeEventListener('error', onMediaError, true)
    }
  }, [])

  const refreshTables = () => {
    const root = containerRef.current
    if (!root || typeof document === 'undefined') return
    const rootRect = root.getBoundingClientRect()
    const wrappers = []
    for (const table of root.querySelectorAll('table')) {
      if (table.closest && table.closest('.katex')) continue
      const wrapper = table.parentElement
      if (!wrapper || wrapper === root) continue
      wrappers.push({ table, wrapper })
    }
    const infos = []
    let expandedStillExists = false
    for (let index = 0; index < wrappers.length; index += 1) {
      const { table, wrapper } = wrappers[index]
      const columns = tableColumnCount(table)
      wrapper.setAttribute('data-cdx-table-index', String(index))
      const isExpanded = expandedTable === index
      if (isExpanded) expandedStillExists = true
      if (isExpanded) {
        wrapper.setAttribute('data-cdx-table-expanded', 'true')
        wrapper.setAttribute('role', 'dialog')
        wrapper.setAttribute('aria-modal', 'true')
        wrapper.setAttribute('aria-label', '放大表格')
        wrapper.setAttribute('tabindex', '0')
      } else {
        wrapper.removeAttribute('data-cdx-table-expanded')
        wrapper.removeAttribute('aria-modal')
        wrapper.removeAttribute('aria-label')
      }
      if (tableWrapperNodesRef.current.get(index) !== wrapper) {
        const savedLeft = tableScrollPositionsRef.current.get(index)
        if (typeof savedLeft === 'number' && savedLeft > 0) wrapper.scrollLeft = savedLeft
      }
      tableWrapperNodesRef.current.set(index, wrapper)
      const state = tableOverflowState(wrapper.scrollWidth, wrapper.clientWidth, wrapper.scrollLeft)
      if (!isExpanded) {
        if (state.scrollable) {
          wrapper.setAttribute('role', 'region')
          wrapper.setAttribute('aria-label', `表格，${columns} 列，可横向滚动`)
          wrapper.setAttribute('tabindex', '0')
        } else {
          wrapper.removeAttribute('role')
          if (wrapper.classList && wrapper.classList.contains('md-table-wide')) wrapper.setAttribute('tabindex', '0')
          else wrapper.removeAttribute('tabindex')
        }
      }
      tableScrollPositionsRef.current.set(index, wrapper.scrollLeft)
      let top = 0
      let left = 0
      let width = 0
      let height = 0
      if (!isExpanded) {
        const rect = wrapper.getBoundingClientRect()
        top = Math.round(rect.top - rootRect.top)
        left = Math.round(rect.left - rootRect.left)
        width = Math.round(rect.width)
        height = Math.round(rect.height)
      }
      infos.push({ index, columns, top, left, width, height, scrollable: state.scrollable, hasStart: state.hasStart, hasEnd: state.hasEnd })
    }
    for (const key of [...tableScrollPositionsRef.current.keys()]) {
      if (key >= wrappers.length) tableScrollPositionsRef.current.delete(key)
    }
    for (const key of [...tableWrapperNodesRef.current.keys()]) {
      if (key >= wrappers.length) tableWrapperNodesRef.current.delete(key)
    }
    if (expandedTable !== null && !expandedStillExists) {
      returnFocusTableRef.current = null
      expandedMainScrollRef.current = null
      setExpandedTable(null)
    }
    setTableInfos((prev) => sameTableInfos(prev, infos) ? prev : infos)
  }
  refreshTablesRef.current = refreshTables

  useLayoutEffect(() => {
    refreshTablesRef.current()
  })

  useEffect(() => {
    const root = containerRef.current
    if (!root || typeof document === 'undefined') return undefined
    const refresh = () => refreshTablesRef.current()
    const onScrollCapture = (event) => {
      const target = event.target
      if (!target || typeof target.getAttribute !== 'function' || target.getAttribute('data-cdx-table-index') === null) return
      const index = Number(target.getAttribute('data-cdx-table-index'))
      if (Number.isInteger(index)) tableScrollPositionsRef.current.set(index, target.scrollLeft)
      refresh()
    }
    root.addEventListener('scroll', onScrollCapture, true)
    window.addEventListener('resize', refresh)
    let observer = null
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(refresh)
      observer.observe(root)
    }
    refresh()
    return () => {
      if (observer) observer.disconnect()
      window.removeEventListener('resize', refresh)
      root.removeEventListener('scroll', onScrollCapture, true)
    }
  }, [])

  useEffect(() => () => {
    const saved = savedOuterScrollRef.current
    if (saved && saved.el) saved.el.style.overflowY = saved.overflowY
    savedOuterScrollRef.current = null
    expandedMainScrollRef.current = null
    tableWrapperNodesRef.current.clear()
  }, [])

  const openExpandedTable = useCallback((index) => {
    const root = containerRef.current
    if (!root) return
    const outer = typeof root.closest === 'function' ? root.closest('.cdx-scroll') : null
    if (outer && !savedOuterScrollRef.current) {
      savedOuterScrollRef.current = { el: outer, top: outer.scrollTop, overflowY: outer.style.overflowY }
      outer.style.overflowY = 'hidden'
    }
    const wrapper = root.querySelector(`[data-cdx-table-index="${index}"]`)
    expandedMainScrollRef.current = { index, left: wrapper ? wrapper.scrollLeft : 0 }
    returnFocusTableRef.current = index
    setExpandedTable(index)
  }, [])

  const closeExpandedTable = useCallback(() => {
    setExpandedTable(null)
  }, [])

  useLayoutEffect(() => {
    if (expandedTable !== null) {
      const root = containerRef.current
      const wrapper = root ? root.querySelector(`[data-cdx-table-index="${expandedTable}"]`) : null
      if (wrapper && wrapper.scrollTop !== 0) wrapper.scrollTop = 0
      const header = expandedHeaderRef.current
      const closeButton = header ? header.querySelector('button') : null
      if (closeButton && typeof closeButton.focus === 'function') {
        try { closeButton.focus({ preventScroll: true }) } catch { /* 忽略焦点失败 */ }
      }
      return
    }
    const restoredTable = expandedMainScrollRef.current
    expandedMainScrollRef.current = null
    if (restoredTable) {
      const root = containerRef.current
      const wrapper = root ? root.querySelector(`[data-cdx-table-index="${restoredTable.index}"]`) : null
      if (wrapper) {
        wrapper.scrollLeft = restoredTable.left
        tableScrollPositionsRef.current.set(restoredTable.index, wrapper.scrollLeft)
      }
    }
    const saved = savedOuterScrollRef.current
    if (saved) {
      savedOuterScrollRef.current = null
      if (saved.el) {
        saved.el.style.overflowY = saved.overflowY
        saved.el.scrollTop = saved.top
      }
    }
    const returnIndex = returnFocusTableRef.current
    returnFocusTableRef.current = null
    if (returnIndex !== null) {
      const root = containerRef.current
      const buttons = root ? root.querySelectorAll('button.cdx-table-expand') : []
      const button = buttons[returnIndex]
      if (button && typeof button.focus === 'function') {
        try { button.focus({ preventScroll: true }) } catch { /* 忽略焦点失败 */ }
      }
    }
  }, [expandedTable])

  useEffect(() => {
    if (expandedTable === null || typeof document === 'undefined') return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeExpandedTable()
        return
      }
      if (event.key !== 'Tab') return
      const root = containerRef.current
      const wrapper = root ? root.querySelector(`[data-cdx-table-index="${expandedTable}"]`) : null
      const header = expandedHeaderRef.current
      const closeButton = header ? header.querySelector('button') : null
      const focusables = []
      if (closeButton) focusables.push(closeButton)
      if (wrapper) {
        focusables.push(wrapper)
        if (typeof wrapper.querySelectorAll === 'function') {
          for (const el of wrapper.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')) {
            if (el === wrapper) continue
            if (el.closest && el.closest('[hidden]')) continue
            if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) continue
            focusables.push(el)
          }
        }
      }
      if (focusables.length === 0) { event.preventDefault(); return }
      const active = document.activeElement
      let index = focusables.indexOf(active)
      if (index === -1) index = event.shiftKey ? focusables.length : -1
      const nextIndex = event.shiftKey
        ? (index - 1 + focusables.length) % focusables.length
        : (index + 1) % focusables.length
      event.preventDefault()
      try { focusables[nextIndex].focus({ preventScroll: true }) } catch { /* 忽略焦点失败 */ }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [expandedTable, closeExpandedTable])

  const tableControls = tableInfos.length > 0
    ? h('div', { className: 'cdx-table-overlay' },
      tableInfos.flatMap((info) => {
        const nodes = [
          h('div', {
            key: `table-tools-${info.index}`,
            className: 'cdx-table-toolbar',
            style: { top: `${info.top}px`, left: `${info.left}px`, width: `${info.width}px` },
          },
            h('span', { className: 'cdx-table-count' }, `${info.columns} 列`),
            info.scrollable ? h('span', { className: 'cdx-table-hint' }, '左右滑动查看更多') : null,
            h(P.Button, {
              variant: 'ghost',
              size: 'md',
              className: 'cdx-table-expand',
              'aria-label': '放大表格',
              title: '放大表格',
              onClick: () => openExpandedTable(info.index),
            }, '放大')),
        ]
        if (info.hasStart) nodes.push(h('div', {
          key: `table-shadow-start-${info.index}`,
          className: 'cdx-table-shadow cdx-table-shadow-start',
          style: { top: `${info.top + TABLE_TOOLBAR_HEIGHT}px`, left: `${info.left}px`, height: `${Math.max(0, info.height - TABLE_TOOLBAR_HEIGHT)}px` },
        }))
        if (info.hasEnd) nodes.push(h('div', {
          key: `table-shadow-end-${info.index}`,
          className: 'cdx-table-shadow cdx-table-shadow-end',
          style: { top: `${info.top + TABLE_TOOLBAR_HEIGHT}px`, left: `${info.left + Math.max(0, info.width - 16)}px`, height: `${Math.max(0, info.height - TABLE_TOOLBAR_HEIGHT)}px` },
        }))
        return nodes
      }))
    : null

  const tableModal = expandedTable !== null
    ? [
      h('div', { key: 'table-backdrop', className: 'cdx-table-modal-backdrop', onClick: closeExpandedTable }),
      h('div', { key: 'table-header', className: 'cdx-table-modal-header', ref: expandedHeaderRef },
        h('span', { className: 'cdx-table-modal-title' }, '放大表格'),
        h(P.Button, {
          variant: 'outline',
          size: 'md',
          className: 'cdx-table-modal-close',
          'aria-label': '关闭放大表格',
          title: '关闭放大表格',
          onClick: closeExpandedTable,
        }, '关闭')),
    ]
    : null

  const activateImage = (img) => {
    if (!img || img.closest('a, button')) return false
    const src = img.getAttribute('src')
    if (typeof document === 'undefined' || !isSameOriginMediaUrl(src, document.baseURI)) return false
    openMediaInNewWindow(new URL(src, document.baseURI).href)
    return true
  }

  const activateFromPointer = (event) => {
    if (event.defaultPrevented) return
    const target = event.target
    if (!target || typeof target.closest !== 'function') return
    const img = target.closest('img[data-cdx-image-link]')
    if (!img || !containerRef.current || !containerRef.current.contains(img)) return
    if (activateImage(img)) event.preventDefault()
  }

  const handleClick = (event) => {
    if (event.button !== 0) return
    activateFromPointer(event)
  }

  const handleAuxClick = (event) => {
    if (event.button !== 1) return
    activateFromPointer(event)
  }

  const handleKeyDown = (event) => {
    if (event.key !== 'Enter' || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const target = event.target
    if (!target || target.tagName !== 'IMG' || !target.hasAttribute('data-cdx-image-link')) return
    if (activateImage(target)) event.preventDefault()
  }

  return h(P.MarkdownDelegateProvider, { openFile },
    h('div', {
      ref: containerRef,
      className: `cdx-markdown${expandedTable !== null ? ' cdx-table-expanded' : ''}`,
      onClick: handleClick,
      onAuxClick: handleAuxClick,
      onKeyDown: handleKeyDown,
    },
    h(P.MarkdownText, { text: text || '', streaming, variant, labels: MARKDOWN_LABELS, pathImages }),
    tableControls,
    tableModal))
}

function ReasoningItem({ item, running, cwd, timeMs }) {
  const [open, setOpen] = useState(false)
  const summaryFinal = joinTextParts(item.summary)
  const contentFinal = joinTextParts(item.content)
  const summaryLive = Array.isArray(item.liveSummary) ? item.liveSummary.filter((v) => typeof v === 'string').join('\n') : ''
  const summary = summaryFinal || summaryLive
  const content = contentFinal || (typeof item.liveText === 'string' ? item.liveText : '')
  const parts = []
  if (summary.trim() !== '') parts.push(summary)
  if (content.trim() !== '' && content !== summary) parts.push(content)
  const text = parts.join('\n\n')
  const preview = (text || '').replace(/\s+/g, ' ').trim().slice(0, 90)
  return h('div', { className: 'cdx-reasoning-row' },
    h(P.DisclosureRow, {
      icon: h(P.IconThinkOutlineRegular, { size: 14 }),
      title: '思考',
      open,
      expandable: true,
      expandOnRowClick: true,
      running: Boolean(running),
      onToggle: () => setOpen((value) => !value),
      collapsedContent: preview !== ''
        ? h('span', { className: 'cdx-reasoning-preview' }, running ? h(P.TextShimmer, null, preview) : preview)
        : undefined,
      headerAccessory: timeMs != null ? h(ItemTime, { ms: timeMs }) : undefined,
    }, open
      ? h('div', { className: 'cdx-reasoning-text' },
        text !== '' ? h(MarkdownContent, { text, variant: 'compact', cwd }) : null)
      : undefined))
}

function CommandExecutionItem({ item, timeMs }) {
  const status = item.status
  const running = status === 'inProgress'
  const exitCode = typeof item.exitCode === 'number'
    ? item.exitCode
    : (status === 'failed' ? null : undefined)
  const output = typeof item.aggregatedOutput === 'string' ? item.aggregatedOutput : undefined
  const command = typeof item.command === 'string' ? item.command : ''
  return h('div', { className: 'cdx-terminal-wrap' },
    timeMs != null ? h('div', { className: 'cdx-card-meta' }, h(ItemTime, { ms: timeMs })) : null,
    h(P.TerminalBlock, {
      command,
      cwd: typeof item.cwd === 'string' && item.cwd !== '' ? item.cwd : undefined,
      output,
      exitCode,
      running,
      maxLines: 18,
      labels: TERMINAL_LABELS,
      className: 'cdx-terminal',
    }),
    status === 'declined' ? h('div', { className: 'cdx-tool-note' }, '已拒绝执行') : null,
    status === 'failed' && exitCode === null ? h('div', { className: 'cdx-tool-note' }, '执行失败（未返回退出码）') : null)
}

function FileChangeItem({ item, timeMs }) {
  const [label, tone] = badgeForStatus(item.status)
  const changes = Array.isArray(item.changes) ? item.changes : []
  const paths = changes.map((c) => c && c.path).filter(Boolean)
  return h(DisclosureCard, {
    icon: h(P.IconFilesDiffOutlineRegular, { size: 16 }),
    title: '文件更改',
    sub: paths.join('  ·  '),
    badge: label || null,
    tone,
    defaultOpen: false,
    timeMs,
  },
    changes.map((change, index) => {
      const rec = asRecord(change) || {}
      const kind = asRecord(rec.kind)
      const kindLabel = kind ? (kind.type || Object.keys(kind)[0] || '') : ''
      const kindText = kindLabel === 'add' ? '新增' : kindLabel === 'delete' ? '删除' : kindLabel === 'update' ? '修改' : kindLabel
      return h('div', { className: 'cdx-file-change', key: index },
        h('div', { className: 'cdx-file-row' },
          h('span', { className: 'cdx-file-path' }, typeof rec.path === 'string' ? rec.path : ''),
          kindText ? h(P.Tag, { tone: 'neutral' }, kindText) : null),
        typeof rec.diff === 'string' && rec.diff !== ''
          ? h(P.CodeBlock, {
            code: rec.diff,
            lang: 'diff',
            diff: true,
            copyLabel: '复制',
            copiedLabel: '已复制',
            toolbarLabels: CODE_TOOLBAR_LABELS,
          })
          : null)
    }),
    typeof item._output === 'string' && item._output !== ''
      ? h('pre', { className: 'cdx-approval-command' }, item._output)
      : null)
}

function JsonPreview({ label, payload }) {
  if (payload === undefined) return null
  const objectPayload = payload !== null && typeof payload === 'object'
  if (objectPayload || Array.isArray(payload)) {
    return h(P.JsonBlock, {
      label,
      payload,
      defaultOpen: false,
      truncatedLabel: DIFF_TRUNCATED,
    })
  }
  return h(P.CodeBlock, {
    code: typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2),
    showHeader: false,
    copyLabel: '复制',
    copiedLabel: '已复制',
    toolbarLabels: CODE_TOOLBAR_LABELS,
  })
}

function ToolCallItem({ item, timeMs }) {
  const [label, tone] = badgeForStatus(item.status)
  const isMcp = item.type === 'mcpToolCall'
  const name = isMcp
    ? [item.server, item.tool].filter(Boolean).join(' / ')
    : (item.tool || item.namespace || '工具调用')
  return h(DisclosureCard, {
    icon: h(P.IconTerminalOutlineRegular, { size: 16 }),
    title: isMcp ? 'MCP 工具' : (item.type === 'dynamicToolCall' ? '动态工具' : '工具调用'),
    sub: name,
    badge: typeof item.status === 'string' ? label : null,
    tone,
    defaultOpen: false,
    timeMs,
  },
    item.arguments !== undefined ? h(JsonPreview, { label: '参数', payload: item.arguments }) : null,
    item.error !== undefined ? h(JsonPreview, { label: '错误', payload: item.error }) : null,
    item.result !== undefined ? h(JsonPreview, { label: '结果', payload: item.result }) : null,
    item.arguments === undefined && item.error === undefined && item.result === undefined
      ? h('div', { className: 'cdx-tool-note' }, '没有返回内容')
      : null)
}

function webSearchSources(item) {
  const results = Array.isArray(item.results) ? item.results : []
  const out = []
  for (const raw of results) {
    if (typeof raw === 'string' && raw !== '') { out.push({ url: raw }); continue }
    const rec = asRecord(raw)
    if (!rec || typeof rec.url !== 'string' || rec.url === '') continue
    out.push({
      url: rec.url,
      title: typeof rec.title === 'string' ? rec.title : undefined,
      snippet: typeof rec.snippet === 'string' ? rec.snippet : (typeof rec.description === 'string' ? rec.description : undefined),
    })
  }
  return out
}

function WebSearchItem({ item, timeMs }) {
  const action = asRecord(item.action) || {}
  const query = typeof item.query === 'string' ? item.query : (typeof action.query === 'string' ? action.query : '')
  const sources = webSearchSources(item)
  if (sources.length > 0) {
    const block = h(P.WebBlock, {
      kind: 'search',
      sources,
      truncated: Boolean(item.truncated),
      labels: WEB_BLOCK_LABELS,
      className: 'cdx-web-block',
    })
    if (timeMs == null) return block
    return h('div', { className: 'cdx-web-wrap' },
      h('div', { className: 'cdx-card-meta' }, h(ItemTime, { ms: timeMs })),
      block)
  }
  return h(DisclosureCard, {
    icon: h(P.IconGlobeOutlineRegular, { size: 16 }),
    title: '网页搜索',
    sub: query,
    defaultOpen: false,
    timeMs,
  },
    item.results !== undefined
      ? h(JsonPreview, { label: '搜索结果', payload: item.results })
      : h('div', { className: 'cdx-tool-note' }, '没有搜索结果'))
}

function PlanItem({ item, cwd, timeMs }) {
  return h(DisclosureCard, {
    icon: h(P.IconPlanOutlineRegular, { size: 16 }),
    title: '计划',
    badge: null,
    defaultOpen: true,
    timeMs,
  },
    typeof item.text === 'string' && item.text !== ''
      ? h(MarkdownContent, { text: item.text, variant: 'compact', cwd })
      : null)
}

function notifyMediaLayoutEvent(event, defer) {
  const target = event && event.currentTarget
  if (!target || typeof target.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') return
  const dispatch = () => {
    try { target.dispatchEvent(new CustomEvent('cdx-media-load', { bubbles: true })) } catch { /* 节点已卸载或事件不可用 */ }
  }
  if (defer && typeof requestAnimationFrame === 'function') requestAnimationFrame(dispatch)
  else dispatch()
}

function UserMessageImages({ paths }) {
  const seen = new Set()
  const nodes = []
  for (const raw of Array.isArray(paths) ? paths : []) {
    if (typeof raw !== 'string' || raw === '' || seen.has(raw)) continue
    seen.add(raw)
    const src = localFileMediaUrl(raw)
    if (!src) continue
    const name = raw.split(/[\\/]/).pop() || '图片'
    nodes.push(h('a', {
      key: raw,
      className: 'cdx-msg-image-link',
      href: src,
      target: '_blank',
      rel: 'noopener noreferrer',
      title: `查看图片：${name}`,
    }, h('img', {
      className: 'cdx-msg-image',
      src,
      alt: `图片附件 ${name}`,
      loading: 'lazy',
      decoding: 'async',
      onLoad: (event) => notifyMediaLayoutEvent(event, false),
      onError: (event) => notifyMediaLayoutEvent(event, true),
    })))
  }
  return nodes.length > 0 ? h('div', { className: 'cdx-msg-images' }, nodes) : null
}

function UserMessageFiles({ files }) {
  const seen = new Set()
  const nodes = []
  for (const file of Array.isArray(files) ? files : []) {
    const rec = asRecord(file)
    if (!rec || typeof rec.path !== 'string' || rec.path === '' || seen.has(rec.path)) continue
    seen.add(rec.path)
    const href = localFileMediaUrl(rec.path)
    if (!href) continue
    const name = typeof rec.name === 'string' && rec.name.trim() !== '' ? rec.name.trim() : (rec.path.split(/[\\/]/).pop() || '附件')
    nodes.push(h('a', {
      key: rec.path,
      className: 'cdx-msg-file-link',
      href,
      download: name,
      target: '_blank',
      rel: 'noopener noreferrer',
      title: `下载附件：${name}`,
      'aria-label': `下载附件 ${name}`,
    }, h(P.IconPaperclipOutlineRegular, { size: 14 }), h('span', { className: 'cdx-msg-file-name' }, name)))
  }
  return nodes.length > 0 ? h('div', { className: 'cdx-msg-files' }, nodes) : null
}

function renderItem(item, key, ctx) {
  if (!item || typeof item !== 'object') return null
  const streaming = Boolean(ctx && ctx.streaming)
  const searchHit = Boolean(ctx && ctx.searchHit)
  const timeMs = ctx && typeof ctx.timeMs === 'number' && Number.isFinite(ctx.timeMs) ? ctx.timeMs : null
  const turnModel = ctx && typeof ctx.turnModel === 'string' ? ctx.turnModel : ''
  switch (item.type) {
    case 'userMessage': {
      const presentation = userMessagePresentation(item.content)
      return h('div', { className: `cdx-msg-user${searchHit ? ' cdx-msg-search-hit' : ''}`, key, tabIndex: searchHit ? -1 : undefined },
        h('div', { className: 'cdx-msg-user-stack' },
          timeMs !== null ? h(ItemTime, { ms: timeMs }) : null,
          presentation.text !== '' ? h(P.UserMessageBubble, { className: 'cdx-bubble' }, presentation.text) : null,
          h(UserMessageImages, { paths: presentation.images }),
          h(UserMessageFiles, { files: presentation.files })))
    }
    case 'agentMessage':
      return h('div', { className: `cdx-msg-assistant${searchHit ? ' cdx-msg-search-hit' : ''}`, key, tabIndex: searchHit ? -1 : undefined },
        h('div', { className: 'cdx-msg-meta' },
          timeMs !== null ? h(ItemTime, { ms: timeMs }) : null,
          h(TurnModelLabel, { model: turnModel, models: ctx && ctx.models })),
        h(MarkdownContent, { text: typeof item.text === 'string' ? item.text : '', streaming, cwd: ctx && ctx.cwd }),
        ctx && ctx.actions ? ctx.actions : null)
    case 'reasoning':
      return h(ReasoningItem, { key, item, running: streaming, cwd: ctx && ctx.cwd, timeMs })
    case 'commandExecution':
      return h(CommandExecutionItem, { key, item, timeMs })
    case 'fileChange':
      return h(FileChangeItem, { key, item, timeMs })
    case 'mcpToolCall':
    case 'dynamicToolCall':
      return h(ToolCallItem, { key, item, timeMs })
    case 'webSearch':
      return h(WebSearchItem, { key, item, timeMs })
    case 'plan':
      return h(PlanItem, { key, item, cwd: ctx && ctx.cwd, timeMs })
    case 'contextCompaction':
      return h('div', { className: 'cdx-turn-note', key }, '上下文已压缩', timeMs !== null ? h(ItemTime, { ms: timeMs }) : null)
    case 'enteredReviewMode':
      return h('div', { className: 'cdx-turn-note', key }, '进入代码审查', timeMs !== null ? h(ItemTime, { ms: timeMs }) : null)
    case 'exitedReviewMode':
      return h('div', { className: 'cdx-turn-note', key }, '退出代码审查', timeMs !== null ? h(ItemTime, { ms: timeMs }) : null)
    case 'collabAgentToolCall':
    case 'subAgentActivity':
      return h(DisclosureCard, {
        key,
        icon: h(P.IconAgentPresetOutlineRegular, { size: 16 }),
        title: item.type === 'collabAgentToolCall' ? '子任务' : '子智能体活动',
        sub: item.tool || item.kind || item.agentPath || '',
        defaultOpen: false,
        timeMs,
      }, h(JsonPreview, { label: '详情', payload: item }))
    default:
      return h(DisclosureCard, {
        key,
        icon: h(P.IconTerminalOutlineRegular, { size: 16 }),
        title: item.type || '未知条目',
        defaultOpen: false,
        timeMs,
      }, h(JsonPreview, { label: '详情', payload: item }))
  }
}

// ---------------------------------------------------------------- server request rendering

function approvalTitle(method) {
  switch (method) {
    case 'item/commandExecution/requestApproval': return 'Codex 请求执行命令'
    case 'item/fileChange/requestApproval': return 'Codex 请求修改文件'
    case 'item/permissions/requestApproval': return 'Codex 请求额外权限'
    case 'item/tool/requestUserInput': return 'Codex 想问你几个问题'
    case 'mcpServer/elicitation/request': return 'MCP 服务请求输入'
    default: return 'Codex 服务端请求'
  }
}

function approvalIcon(method) {
  if (method === 'item/commandExecution/requestApproval') return h(P.IconTerminalOutlineRegular, { size: 16 })
  if (method === 'item/fileChange/requestApproval') return h(P.IconFilesDiffOutlineRegular, { size: 16 })
  if (method === 'item/permissions/requestApproval') return h(P.IconShieldOutlineRegular, { size: 16 })
  if (method === 'item/tool/requestUserInput') return h(P.IconThinkOutlineRegular, { size: 16 })
  return h(P.IconWarningOutlineRegular, { size: 16 })
}

const COMMAND_DECISION_LABELS = {
  accept: '允许',
  acceptForSession: '本会话内允许',
  decline: '拒绝',
  cancel: '中止回合',
}

function describeDecision(decision) {
  if (typeof decision === 'string') {
    return {
      key: decision,
      label: COMMAND_DECISION_LABELS[decision] || decision,
      value: decision,
      primary: decision === 'accept',
      danger: decision === 'decline' || decision === 'cancel',
    }
  }
  const rec = asRecord(decision)
  if (rec && rec.acceptWithExecpolicyAmendment) {
    const amend = asRecord(rec.acceptWithExecpolicyAmendment) || {}
    const rule = Array.isArray(amend.execpolicy_amendment) ? amend.execpolicy_amendment.join(' ') : ''
    return {
      key: 'execpolicy',
      label: '始终允许此类命令',
      description: rule,
      value: decision,
      primary: false,
      danger: false,
    }
  }
  if (rec && rec.applyNetworkPolicyAmendment) {
    const wrap = asRecord(rec.applyNetworkPolicyAmendment) || {}
    const amend = asRecord(wrap.network_policy_amendment) || {}
    const allow = amend.action === 'allow'
    return {
      key: 'network-policy',
      label: allow ? `始终允许 ${amend.host || '此主机'}` : `始终拒绝 ${amend.host || '此主机'}`,
      description: amend.host ? `${amend.action || ''} ${amend.host}` : '',
      value: decision,
      primary: false,
      danger: !allow,
    }
  }
  return {
    key: JSON.stringify(decision),
    label: '提交决定',
    value: decision,
    primary: false,
    danger: false,
  }
}

function commandDecisions(params) {
  const raw = Array.isArray(params.availableDecisions) ? params.availableDecisions : null
  const list = raw && raw.length > 0 ? raw : ['accept', 'acceptForSession', 'decline', 'cancel']
  return list.map(describeDecision).filter((d) => d && d.value !== undefined)
}

function describeFsPath(value) {
  const rec = asRecord(value)
  if (!rec) return typeof value === 'string' ? value : JSON.stringify(value)
  if (rec.type === 'path') return typeof rec.path === 'string' ? rec.path : JSON.stringify(rec)
  if (rec.type === 'glob_pattern') return typeof rec.pattern === 'string' ? rec.pattern : JSON.stringify(rec)
  if (rec.type === 'special') {
    const special = asRecord(rec.value) || {}
    const kind = special.kind
    if (kind === 'root') return '根目录'
    if (kind === 'minimal') return '最小权限路径'
    if (kind === 'project_roots') return `项目根目录${special.subpath ? ' / ' + special.subpath : ''}`
    if (kind === 'tmpdir') return '临时目录'
    if (kind === 'slash_tmp') return '/tmp'
    if (kind === 'unknown') return typeof special.path === 'string' ? special.path : '未知路径'
    return JSON.stringify(special)
  }
  return JSON.stringify(rec)
}

function describePermissionProfile(profile) {
  const rec = asRecord(profile) || {}
  const lines = []
  const fs = asRecord(rec.fileSystem)
  if (fs) {
    const entries = Array.isArray(fs.entries) ? fs.entries : []
    for (const rawEntry of entries) {
      const entry = asRecord(rawEntry)
      if (!entry) continue
      const access = entry.access === 'write' ? '写入' : entry.access === 'read' ? '读取' : entry.access === 'deny' ? '拒绝访问' : String(entry.access || '访问')
      lines.push({ access, target: describeFsPath(entry.path) })
    }
    if (Array.isArray(fs.read)) {
      for (const target of fs.read) {
        if (typeof target === 'string') lines.push({ access: '读取', target })
      }
    }
    if (Array.isArray(fs.write)) {
      for (const target of fs.write) {
        if (typeof target === 'string') lines.push({ access: '写入', target })
      }
    }
  }
  const network = asRecord(rec.network)
  if (network && network.enabled !== undefined && network.enabled !== null) {
    lines.push({ access: '网络', target: network.enabled ? '允许访问网络' : '禁止访问网络' })
  }
  return lines
}

function PermissionLines({ profile }) {
  const lines = describePermissionProfile(profile)
  if (lines.length === 0) {
    return h('div', { className: 'cdx-approval-meta' }, '请求的权限配置为空')
  }
  return h('div', { className: 'cdx-permission-lines' },
    lines.map((line, index) => h('div', { className: 'cdx-permission-line', key: index },
      h(P.Tag, { tone: line.access === '拒绝访问' || line.access === '禁止访问网络' ? 'danger' : 'neutral' }, line.access),
      h('span', { className: 'cdx-permission-line-body' }, line.target))))
}

function findThreadItem(thread, itemId) {
  if (!thread || !itemId) return null
  const turns = Array.isArray(thread.turns) ? thread.turns : []
  for (const turn of turns) {
    const items = Array.isArray(turn.items) ? turn.items : []
    for (const item of items) {
      if (item && item.id === itemId) return item
    }
  }
  return null
}

function FileChangePreview({ item }) {
  if (!item || item.type !== 'fileChange' || !Array.isArray(item.changes) || item.changes.length === 0) return null
  return h('div', { className: 'cdx-approval-files' },
    item.changes.map((change, index) => {
      const rec = asRecord(change) || {}
      const kind = asRecord(rec.kind)
      const kindLabel = kind ? (kind.type || Object.keys(kind)[0] || '') : ''
      const kindText = kindLabel === 'add' ? '新增' : kindLabel === 'delete' ? '删除' : kindLabel === 'update' ? '修改' : kindLabel
      return h('div', { className: 'cdx-file-change', key: index },
        h('div', { className: 'cdx-file-row' },
          h('span', { className: 'cdx-file-path' }, typeof rec.path === 'string' ? rec.path : ''),
          kindText ? h(P.Tag, { tone: 'neutral' }, kindText) : null),
        typeof rec.diff === 'string' && rec.diff !== ''
          ? h(P.CodeBlock, {
            code: rec.diff,
            lang: 'diff',
            diff: true,
            showHeader: false,
            copyLabel: '复制',
            copiedLabel: '已复制',
            toolbarLabels: CODE_TOOLBAR_LABELS,
          })
          : null)
    }))
}

function CommandApprovalCard({ request, params, busy, onRespond, onError }) {
  const decisions = commandDecisions(params)
  const additional = asRecord(params.additionalPermissions)
  const networkApproval = asRecord(params.networkApprovalContext)
  const meta = []
  if (params.cwd) meta.push(`目录：${params.cwd}`)
  if (params.reason) meta.push(`原因：${params.reason}`)
  if (params.kind && params.kind !== 'command') meta.push(`类型：${params.kind === 'writeStdin' ? '向运行中的终端写入' : params.kind === 'humanCommand' ? '人工确认' : params.kind}`)
  if (networkApproval) meta.push(`网络：${networkApproval.protocol || ''} ${networkApproval.host || ''}`.trim())
  return h('div', { className: 'cdx-approval' },
    h('div', { className: 'cdx-approval-title' }, h('span', { className: 'cdx-approval-icon' }, approvalIcon(request.method)), approvalTitle(request.method)),
    typeof params.command === 'string' && params.command !== ''
      ? h('pre', { className: 'cdx-approval-command' }, params.command)
      : null,
    meta.length > 0 ? h('div', { className: 'cdx-approval-meta' }, meta.map((line, i) => h('div', { className: 'cdx-approval-meta-line', key: i }, line))) : null,
    additional ? h('div', { className: 'cdx-approval-meta' },
      h('div', { className: 'cdx-approval-meta-line' }, '同时申请额外权限：'),
      h(PermissionLines, { profile: additional })) : null,
    h('div', { className: 'cdx-approval-actions' },
      decisions.map((decision) => h(P.Button, {
        key: decision.key,
        variant: decision.primary ? 'primary' : (decision.danger ? 'ghost' : 'outline'),
        size: 'md',
        className: `cdx-approval-btn${decision.danger ? ' cdx-danger-btn' : ''}`,
        disabled: busy,
        title: decision.description || undefined,
        onClick: () => { onRespond(request, { decision: decision.value }) },
      }, decision.label))))
}

function FileApprovalCard({ request, params, busy, onRespond, thread }) {
  const meta = []
  if (params.grantRoot) meta.push(`请求写入目录：${params.grantRoot}`)
  if (params.reason) meta.push(`原因：${params.reason}`)
  const item = findThreadItem(thread, typeof params.itemId === 'string' ? params.itemId : '')
  const decisions = ['accept', 'acceptForSession', 'decline', 'cancel']
  return h('div', { className: 'cdx-approval' },
    h('div', { className: 'cdx-approval-title' }, h('span', { className: 'cdx-approval-icon' }, approvalIcon(request.method)), approvalTitle(request.method)),
    meta.length > 0 ? h('div', { className: 'cdx-approval-meta' }, meta.map((line, i) => h('div', { className: 'cdx-approval-meta-line', key: i }, line))) : null,
    h(FileChangePreview, { item }),
    h('div', { className: 'cdx-approval-actions' },
      decisions.map((decision) => {
        const desc = describeDecision(decision)
        return h(P.Button, {
          key: decision,
          variant: desc.primary ? 'primary' : (desc.danger ? 'ghost' : 'outline'),
          size: 'md',
          className: `cdx-approval-btn${desc.danger ? ' cdx-danger-btn' : ''}`,
          disabled: busy,
          onClick: () => { onRespond(request, { decision }) },
        }, desc.label)
      })))
}

function PermissionsApprovalCard({ request, params, busy, onRespond, onError }) {
  const profile = asRecord(params.permissions) || {}
  const meta = []
  if (params.cwd) meta.push(`目录：${params.cwd}`)
  if (params.reason) meta.push(`原因：${params.reason}`)
  const grant = params.permissions && typeof params.permissions === 'object' ? params.permissions : {}
  return h('div', { className: 'cdx-approval' },
    h('div', { className: 'cdx-approval-title' }, h('span', { className: 'cdx-approval-icon' }, approvalIcon(request.method)), approvalTitle(request.method)),
    meta.length > 0 ? h('div', { className: 'cdx-approval-meta' }, meta.map((line, i) => h('div', { className: 'cdx-approval-meta-line', key: i }, line))) : null,
    h(PermissionLines, { profile }),
    h('div', { className: 'cdx-approval-actions' },
      h(P.Button, {
        variant: 'primary', size: 'md', className: 'cdx-approval-btn', disabled: busy,
        onClick: () => { onRespond(request, { permissions: grant, scope: 'turn' }) },
      }, '允许'),
      h(P.Button, {
        variant: 'outline', size: 'md', className: 'cdx-approval-btn', disabled: busy,
        onClick: () => { onRespond(request, { permissions: grant, scope: 'session' }) },
      }, '本会话内允许'),
      h(P.Button, {
        variant: 'ghost', size: 'md', className: 'cdx-approval-btn cdx-danger-btn', disabled: busy,
        onClick: () => { onError(request, -32000, '用户拒绝了权限请求') },
      }, '拒绝')))
}

function UserInputRequestCard({ request, params, busy, onRespond, onError }) {
  const questions = useMemo(() => (Array.isArray(params.questions) ? params.questions : [])
    .map((raw) => asRecord(raw))
    .filter((q) => q && typeof q.id === 'string')
    .map((q) => ({
      id: q.id,
      header: typeof q.header === 'string' ? q.header : '',
      question: typeof q.question === 'string' ? q.question : '',
      options: Array.isArray(q.options) ? q.options.map((o) => asRecord(o)).filter(Boolean).map((o) => ({ label: String(o.label || ''), description: typeof o.description === 'string' ? o.description : '' })) : [],
      isOther: q.isOther === true,
      isSecret: q.isSecret === true,
    })), [params.questions])
  const [selections, setSelections] = useState({})
  const update = (qid, patch) => {
    setSelections((prev) => ({ ...prev, [qid]: { ...(prev[qid] || {}), ...patch } }))
  }
  const answerValue = (q) => {
    const state = selections[q.id] || {}
    if (q.options.length === 0) return typeof state.text === 'string' ? state.text.trim() : ''
    if (state.choice === 'other') return typeof state.text === 'string' ? state.text.trim() : ''
    if (typeof state.choice === 'number' && q.options[state.choice]) return String(q.options[state.choice].label || '')
    return ''
  }
  const allAnswered = questions.every((q) => answerValue(q) !== '')
  const submit = () => {
    if (busy || !allAnswered) return
    const answers = {}
    for (const q of questions) answers[q.id] = { answers: [answerValue(q)] }
    onRespond(request, { answers })
  }
  return h('div', { className: 'cdx-approval cdx-question-card' },
    h('div', { className: 'cdx-approval-title' }, h('span', { className: 'cdx-approval-icon' }, approvalIcon(request.method)), approvalTitle(request.method)),
    questions.length === 0 ? h('div', { className: 'cdx-approval-text' }, 'Codex 没有给出具体问题。') : null,
    questions.map((q) => {
      const state = selections[q.id] || {}
      return h('div', { className: 'cdx-question', key: q.id },
        h('div', { className: 'cdx-question-head' },
          q.header ? h(P.Tag, { tone: 'neutral', className: 'cdx-question-tag' }, q.header) : null,
          h('div', { className: 'cdx-question-text' }, q.question)),
        q.options.length > 0 ? h('div', { className: 'cdx-options', role: 'radiogroup', 'aria-label': q.header || q.question || '选项' },
          q.options.map((opt, index) => {
            const active = state.choice === index
            return h('button', {
              type: 'button',
              role: 'radio',
              'aria-checked': active,
              className: `cdx-option${active ? ' selected' : ''}`,
              disabled: busy,
              key: index,
              onClick: () => update(q.id, { choice: index }),
            },
              h('span', { className: 'cdx-option-radio', 'aria-hidden': true }),
              h('span', { className: 'cdx-option-body' },
                h('span', { className: 'cdx-option-label' }, opt.label),
                opt.description ? h('span', { className: 'cdx-option-desc' }, opt.description) : null))
          })) : null,
        (q.isOther || q.options.length === 0) ? h('div', { className: 'cdx-question-other' },
          q.options.length > 0 ? h('button', {
            type: 'button',
            role: 'radio',
            'aria-checked': state.choice === 'other',
            className: `cdx-option cdx-option-other${state.choice === 'other' ? ' selected' : ''}`,
            disabled: busy,
            onClick: () => update(q.id, { choice: 'other' }),
          },
            h('span', { className: 'cdx-option-radio', 'aria-hidden': true }),
            h('span', { className: 'cdx-option-body' }, h('span', { className: 'cdx-option-label' }, '其他…'))) : null,
          (q.options.length === 0 || state.choice === 'other') ? h(P.Input, {
            className: 'cdx-question-input',
            type: q.isSecret ? 'password' : 'text',
            autoComplete: 'off',
            value: typeof state.text === 'string' ? state.text : '',
            placeholder: q.options.length === 0 ? (q.isSecret ? '输入你的回答（内容保密）' : '输入你的回答') : '输入其他回答',
            disabled: busy,
            onChange: (event) => update(q.id, { choice: q.options.length === 0 ? undefined : 'other', text: event.target.value }),
          }) : null) : null)
    }),
    h('div', { className: 'cdx-approval-actions' },
      h(P.Button, {
        variant: 'primary', size: 'md', className: 'cdx-approval-btn', disabled: busy || !allAnswered,
        onClick: submit,
      }, '提交回答'),
      h(P.Button, {
        variant: 'ghost', size: 'md', className: 'cdx-approval-btn cdx-danger-btn', disabled: busy,
        onClick: () => { onError(request, -32000, '用户跳过了回答') },
      }, '跳过')))
}

function GenericRequestCard({ request, params, busy, onReject }) {
  return h('div', { className: 'cdx-approval' },
    h('div', { className: 'cdx-approval-title' }, h('span', { className: 'cdx-approval-icon' }, approvalIcon(request.method)), approvalTitle(request.method)),
    h('div', { className: 'cdx-approval-text' }, '这类请求暂未在网页中提供专用表单；可以到 Codex CLI 中处理，或用下面的按钮回绝本次请求。'),
    h('pre', { className: 'cdx-approval-command' }, JSON.stringify(params, null, 2).slice(0, 4000)),
    h('div', { className: 'cdx-approval-actions' },
      h(P.Button, {
        variant: 'ghost', size: 'md', className: 'cdx-approval-btn cdx-danger-btn', disabled: busy,
        onClick: () => onReject(request),
      }, '拒绝并提示到 CLI 处理')))
}

function ServerRequestCard({ request, busy, onRespond, onError, thread }) {
  const params = asRecord(request.params) || {}
  const method = request.method
  if (method === 'item/commandExecution/requestApproval') {
    return h(CommandApprovalCard, { request, params, busy, onRespond, onError })
  }
  if (method === 'item/fileChange/requestApproval') {
    return h(FileApprovalCard, { request, params, busy, onRespond, thread })
  }
  if (method === 'item/permissions/requestApproval') {
    return h(PermissionsApprovalCard, { request, params, busy, onRespond, onError })
  }
  if (method === 'item/tool/requestUserInput') {
    return h(UserInputRequestCard, { request, params, busy, onRespond, onError })
  }
  return h(GenericRequestCard, {
    request, params, busy,
    onReject: (req) => onError(req, -32601, 'dsh-codex 暂不支持在网页上处理该请求，请在 Codex CLI 中处理。'),
  })
}

// ---------------------------------------------------------------- dialogs & misc

function StatusDot({ status, size = 10 }) {
  if (!status) return h(P.StateDot, { state: 'idle', size })
  if (!status.url) return h(P.StateDot, { state: 'error', size })
  if (status.connected) return h(P.StateDot, { state: 'done', size })
  if (status.state === 'connecting') return h(P.StateDot, { state: 'ongoing', size })
  return h(P.StateDot, { state: 'error', size })
}

function connectionText(status) {
  if (!status) return '正在读取状态…'
  if (!status.url) return '未配置 Codex 服务地址'
  if (status.connected) return 'Codex 服务端已连接'
  if (status.state === 'connecting') return '正在连接 Codex 服务端…'
  return 'Codex 服务端未连接'
}

function RenameDialog({ open, initial, busy, onCancel, onSubmit }) {
  const [name, setName] = useState(initial)
  useEffect(() => { if (open) setName(initial) }, [open, initial])
  const trimmed = name.trim()
  return h(P.Modal, {
    open,
    onClose: busy ? () => {} : onCancel,
    title: '重命名对话',
    closeLabel: '关闭',
    footer: [
      h(P.Button, { key: 'cancel', variant: 'outline', size: 'md', disabled: busy, onClick: onCancel }, '取消'),
      h(P.Button, { key: 'ok', variant: 'primary', size: 'md', disabled: busy || trimmed === '', onClick: () => onSubmit(trimmed) }, '保存'),
    ],
  }, h(P.Input, {
    className: 'cdx-dialog-input',
    value: name,
    placeholder: '输入对话名称',
    disabled: busy,
    onChange: (event) => setName(event.target.value),
  }))
}

function useDirectoryPickerFlow({ renderFactorySlot, inputRef, onPicked, fallbackTitle = '选择目录' }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const browseRef = useRef(null)
  const focusTargetRef = useRef('')
  const pickedRef = useRef(onPicked)
  pickedRef.current = onPicked
  useEffect(() => {
    if (open) return
    const target = focusTargetRef.current
    if (target === '') return
    focusTargetRef.current = ''
    const element = target === 'input' ? inputRef.current : browseRef.current
    if (element && typeof element.focus === 'function') {
      try { element.focus({ preventScroll: true }) } catch { element.focus() }
    }
  }, [open, inputRef])
  const openPicker = useCallback(() => {
    setError('')
    focusTargetRef.current = ''
    setOpen(true)
  }, [])
  const closePicker = useCallback((target) => {
    focusTargetRef.current = target || ''
    setOpen(false)
  }, [])
  const dismiss = useCallback(() => {
    focusTargetRef.current = ''
    setError('')
    setOpen(false)
  }, [])
  const clearError = useCallback(() => { setError('') }, [])
  const handlePicked = useCallback((path) => {
    const value = typeof path === 'string' ? path : ''
    closePicker('input')
    setError('')
    pickedRef.current(value)
  }, [closePicker])
  const handleError = useCallback((reason) => {
    setError(directoryPickerErrorMessage(reason))
    closePicker('browse')
  }, [closePicker])
  const handleCancel = useCallback(() => { closePicker('browse') }, [closePicker])
  const owner = {
    open,
    busy: false,
    onPicked: handlePicked,
    onCancel: handleCancel,
    onError: handleError,
  }
  const fallback = h(P.Modal, {
    open: true,
    onClose: handleCancel,
    title: fallbackTitle,
    closeLabel: '关闭',
    className: 'cdx-directory-picker-fallback',
  }, h('p', { className: 'cdx-dialog-hint', role: 'status' }, '当前页面未提供目录选择器，请手动输入目录路径。'))
  const flow = open
    ? (typeof renderFactorySlot === 'function'
      ? renderFactorySlot('directory.browser', owner, { fallback })
      : fallback)
    : null
  return { open, error, browseRef, openPicker, dismiss, clearError, flow }
}

function CwdDialog({ renderFactorySlot, initial, busy, error, onCancel, onSubmit, onEdit }) {
  const [cwd, setCwd] = useState(initial)
  const cwdInputRef = useRef(null)
  const directoryPicker = useDirectoryPickerFlow({
    renderFactorySlot,
    inputRef: cwdInputRef,
    fallbackTitle: '选择工作目录',
    onPicked: (value) => {
      setCwd(value)
      if (onEdit) onEdit()
    },
  })
  const trimmed = cwd.trim()
  const invalid = trimmed === ''
    ? '请输入目录路径。'
    : !isAbsoluteCwd(trimmed)
      ? '请输入绝对路径（例如 C:\\project 或 /home/me/project）。'
      : ''
  const message = invalid || error
  const errorId = 'cdx-cwd-error'
  const hintId = 'cdx-cwd-hint'
  const directoryErrorId = 'cdx-cwd-directory-error'
  const describedBy = [hintId, message ? errorId : '', directoryPicker.error ? directoryErrorId : ''].filter(Boolean).join(' ')
  return h(P.Modal, {
    open: true,
    onClose: busy ? () => {} : onCancel,
    title: '修改工作目录',
    closeLabel: '关闭',
    footer: [
      h(P.Button, { key: 'cancel', variant: 'outline', size: 'md', disabled: busy, onClick: onCancel }, '取消'),
      h(P.Button, { key: 'ok', variant: 'primary', size: 'md', disabled: busy || invalid !== '', onClick: () => onSubmit(trimmed) }, busy ? '保存中…' : '保存'),
    ],
  }, h('div', { className: 'cdx-dialog-body' },
    h('div', { className: 'cdx-cwd-row' },
      h(P.Input, {
        ref: cwdInputRef,
        className: 'cdx-cwd-input',
        icon: h(P.IconFolderOpenRegular, { size: 16 }),
        value: cwd,
        placeholder: '工作目录的绝对路径',
        'aria-label': '工作目录',
        'aria-invalid': Boolean(message),
        'aria-describedby': describedBy,
        'data-modal-autofocus': true,
        disabled: busy,
        onChange: (event) => { setCwd(event.target.value); directoryPicker.clearError(); if (onEdit) onEdit() },
        onKeyDown: (event) => {
          if (event.key === 'Enter' && !busy && invalid === '') {
            event.preventDefault()
            onSubmit(trimmed)
          }
        },
      }),
      typeof renderFactorySlot === 'function' ? h(P.Button, {
        variant: 'outline', size: 'md', className: 'cdx-dir-picker-btn cdx-cwd-browse-btn',
        ref: directoryPicker.browseRef,
        'data-directory-action': 'cwd',
        'aria-label': '从目录选择工作目录', title: '从目录选择工作目录',
        'aria-haspopup': 'dialog', 'aria-expanded': directoryPicker.open,
        icon: h(P.IconFolderOpenRegular, { size: 16 }),
        disabled: busy,
        onClick: directoryPicker.openPicker,
      }) : null),
    h('div', { className: 'cdx-dialog-hint', id: hintId }, '只影响此对话之后的回合：不会移动文件，也不影响正在运行的任务。'),
    message ? h('div', { className: 'cdx-dialog-error', id: errorId, role: 'alert' }, message) : null,
    directoryPicker.error ? h('div', { className: 'cdx-dialog-error', id: directoryErrorId, role: 'alert' }, directoryPicker.error) : null,
    directoryPicker.flow))
}

function ConfirmDeleteDialog({ open, busy, onCancel, onConfirm }) {
  return h(P.Modal, {
    open,
    onClose: busy ? () => {} : onCancel,
    title: '删除对话',
    closeLabel: '关闭',
    footer: [
      h(P.Button, { key: 'cancel', variant: 'outline', size: 'md', disabled: busy, onClick: onCancel }, '取消'),
      h(P.Button, { key: 'del', variant: 'primary', size: 'md', className: 'cdx-danger-primary', disabled: busy, onClick: onConfirm }, '删除对话'),
    ],
  }, h('div', { className: 'cdx-approval-text' }, '删除后对话会从 Codex 服务端移除，且无法恢复。'))
}

function ConfirmLogoutDialog({ open, busy, unavailable, onCancel, onConfirm }) {
  const descriptionRef = useRef(null)
  const descriptionId = 'cdx-logout-description'
  useEffect(() => {
    if (!open) return undefined
    const description = descriptionRef.current
    const dialog = description && typeof description.closest === 'function' ? description.closest('[role="dialog"]') : null
    if (!dialog) return undefined
    const previous = dialog.getAttribute('aria-describedby')
    const describedBy = previous && previous !== descriptionId ? `${previous} ${descriptionId}` : descriptionId
    dialog.setAttribute('aria-describedby', describedBy)
    return () => {
      if (previous === null) dialog.removeAttribute('aria-describedby')
      else dialog.setAttribute('aria-describedby', previous)
    }
  }, [open])
  return h(P.Modal, {
    open,
    onClose: busy ? () => {} : onCancel,
    title: '退出登录',
    closeLabel: '关闭',
    footer: [
      h(P.Button, { key: 'cancel', variant: 'outline', size: 'md', disabled: busy, onClick: onCancel }, '取消'),
      h(P.Button, { key: 'logout', variant: 'primary', size: 'md', className: 'cdx-danger-primary', disabled: busy || unavailable, onClick: onConfirm }, busy ? '正在退出…' : '退出登录'),
    ],
  }, h('div', { id: descriptionId, ref: descriptionRef, className: 'cdx-approval-text' }, '退出登录会清除 Codex 服务端保存的所有登录凭据，并需要重新登录才能继续使用账户。历史对话仍可查看。'))
}

function WorkspaceManagerDialog({ open, options, hiddenWorkspaces = [], currentWorkspaceId = '', canResetOrder, onAdd, onRename, onReorder, onSetDefault, onRemove, onRestore, onRestoreAll, onResetOrder, onClose, renderFactorySlot }) {
  const [addDraft, setAddDraft] = useState('')
  const [addError, setAddError] = useState('')
  const [filterQuery, setFilterQuery] = useState('')
  const [collapsedIds, setCollapsedIds] = useState(() => loadStoredIdList(WORKSPACE_MANAGER_COLLAPSED_STORAGE_KEY))
  const [renameKey, setRenameKey] = useState('')
  const [renameDraft, setRenameDraft] = useState('')
  const [dragKey, setDragKey] = useState('')
  const [dropTarget, setDropTarget] = useState(null)
  const renameInputRef = useRef(null)
  const filterInputRef = useRef(null)
  const addInputRef = useRef(null)
  const pendingFocusRef = useRef(null)
  const dragKeyRef = useRef('')
  const directoryPicker = useDirectoryPickerFlow({
    renderFactorySlot,
    inputRef: addInputRef,
    fallbackTitle: '选择工作区目录',
    onPicked: (value) => {
      setAddDraft(value)
      attemptAdd(value)
    },
  })
  const showFilter = options.length >= 2
  const activeFilter = showFilter ? filterQuery : ''
  const filterActive = activeFilter.trim() !== ''
  const visibleOptions = filterActive ? filterWorkspaceOptions(options, activeFilter) : options
  const allTreeRows = workspaceTreeItems(options, [])
  const collapsibleIds = workspaceCollapsibleIds(options)
  const rows = filterActive
    ? visibleOptions.map((option) => ({ ...option, depth: 0, parentId: '', hasChildren: false, expanded: true }))
    : workspaceTreeItems(options, collapsedIds)
  const treeVisible = !filterActive && allTreeRows.some((item) => item.depth > 0)
  const allCollapsed = collapsibleIds.length > 0 && collapsibleIds.every((id) => collapsedIds.includes(id))
  const optionSignature = options.map((option) => option.id).sort().join('\u0001')
  useEffect(() => {
    if (!showFilter && filterQuery !== '') setFilterQuery('')
  }, [showFilter, filterQuery])
  useEffect(() => {
    saveStoredIdList(WORKSPACE_MANAGER_COLLAPSED_STORAGE_KEY, collapsedIds)
  }, [collapsedIds])
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key === WORKSPACE_MANAGER_COLLAPSED_STORAGE_KEY || event.key === null) {
        setCollapsedIds(loadStoredIdList(WORKSPACE_MANAGER_COLLAPSED_STORAGE_KEY))
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  useEffect(() => {
    setCollapsedIds((current) => {
      if (current.length === 0) return current
      const parentIds = new Set(allTreeRows.filter((item) => item.hasChildren).map((item) => item.id))
      const next = current.filter((id) => parentIds.has(id))
      if (next.length === current.length && next.every((id, index) => id === current[index])) return current
      return next
    })
  }, [options])
  useEffect(() => {
    if (renameKey === '') return
    const input = renameInputRef.current
    if (input && typeof input.focus === 'function') input.focus()
  }, [renameKey])
  useEffect(() => {
    if (renameKey !== '' && !rows.some((row) => row.id === renameKey)) {
      setRenameKey('')
      setRenameDraft('')
    }
  }, [options, filterQuery, collapsedIds, renameKey])
  useEffect(() => {
    if (addError !== '') setAddError('')
    directoryPicker.clearError()
  }, [optionSignature, directoryPicker.clearError])
  useEffect(() => {
    if (dragKey === '') return
    const source = rows.find((row) => row.id === dragKey)
    const sourceSiblings = source ? workspaceSiblingKeys(rows, dragKey) : []
    if (options.length < 2 || filterActive || renameKey === dragKey || !source || sourceSiblings.length < 2) {
      dragKeyRef.current = ''
      setDragKey('')
      setDropTarget(null)
      return
    }
    if (dropTarget) {
      const target = rows.find((row) => row.id === dropTarget.id)
      if (!target || target.parentId !== source.parentId) setDropTarget(null)
    }
  }, [options, filterQuery, collapsedIds, renameKey, dragKey, dropTarget])
  useEffect(() => {
    const pending = pendingFocusRef.current
    if (!pending) return
    pendingFocusRef.current = null
    let target = null
    if (pending.action === 'add') {
      target = document.querySelector('input[aria-label="新工作区路径"]')
    } else if (pending.action === 'filter') {
      target = document.querySelector('input[aria-label="筛选工作区"]')
    } else {
      const buttons = document.querySelectorAll(`button[data-workspace-action="${pending.action}"]`)
      for (const button of buttons) {
        if (button.getAttribute('data-workspace-key') === pending.id) {
          target = button
          break
        }
      }
    }
    if (!target) {
      target = (filterActive ? document.querySelector('input[aria-label="筛选工作区"]') : null)
        || document.querySelector('input[aria-label="新工作区路径"]')
    }
    if (target && typeof target.focus === 'function') {
      try { target.focus({ preventScroll: true }) } catch { target.focus() }
    }
  }, [options, renameKey, filterQuery])
  const expandCollapsedFor = (ids) => {
    setCollapsedIds((current) => workspaceExpandForIds(current, options, ids))
  }
  const attemptAdd = (draft) => {
    const raw = typeof draft === 'string' ? draft : ''
    const error = onAdd(raw)
    if (error) {
      setAddError(error)
      if (filterActive) {
        const trimmed = raw.trim()
        const id = isUsableWorkspaceCwd(trimmed) ? workspacePathKey(trimmed) : ''
        if (id !== ''
          && options.some((option) => option.id === id)
          && !visibleOptions.some((option) => option.id === id)) {
          setFilterQuery('')
        }
      }
      return error
    }
    const addedId = workspacePathKey(raw.trim())
    if (addedId !== '') expandCollapsedFor(addedId)
    setAddDraft('')
    setAddError('')
    if (filterActive) setFilterQuery('')
    return ''
  }
  const submitAdd = () => {
    directoryPicker.clearError()
    attemptAdd(addDraft)
  }
  const startRename = (option) => {
    pendingFocusRef.current = null
    setRenameKey(option.id)
    setRenameDraft(option.customName || option.autoLabel || option.text)
  }
  const resetRename = () => {
    setRenameKey('')
    setRenameDraft('')
  }
  const cancelRename = (option) => {
    pendingFocusRef.current = option ? { id: option.id, action: 'rename' } : null
    resetRename()
  }
  const commitRename = (option) => {
    pendingFocusRef.current = { id: option.id, action: 'rename' }
    onRename(option.id, renameDraft)
    resetRename()
  }
  const removeOption = (option) => {
    const index = rows.findIndex((item) => item.id === option.id)
    const neighbor = index >= 0 ? (rows[index + 1] || rows[index - 1] || null) : null
    pendingFocusRef.current = neighbor
      ? { id: neighbor.id, action: 'rename' }
      : (filterActive ? { action: 'filter' } : { action: 'add' })
    if (renameKey === option.id) resetRename()
    onRemove(option)
  }
  const restoreOption = (item) => {
    expandCollapsedFor(item.id)
    pendingFocusRef.current = { id: item.id, action: 'rename' }
    onRestore(item.id)
  }
  const restoreAllOptions = () => {
    expandCollapsedFor(hiddenWorkspaces.map((item) => item.id))
    pendingFocusRef.current = { action: 'filter' }
    onRestoreAll()
  }
  const moveOption = (option, delta) => {
    if (filterActive) return
    const siblings = workspaceSiblingKeys(rows, option.id)
    const index = siblings.indexOf(option.id)
    const targetIndex = index + delta
    if (index < 0 || targetIndex < 0 || targetIndex >= siblings.length) return
    const ids = options.map((item) => item.id)
    const nextIds = workspaceMoveKey(ids, option.id, siblings[targetIndex], delta < 0 ? 'before' : 'after')
    if (nextIds.join('\u0001') === ids.join('\u0001')) return
    const nextAction = delta < 0
      ? (targetIndex === 0 ? 'down' : 'up')
      : (targetIndex === siblings.length - 1 ? 'up' : 'down')
    pendingFocusRef.current = { id: option.id, action: nextAction }
    onReorder(nextIds)
  }
  const toggleCollapsed = (id) => {
    if (typeof id !== 'string' || id === '') return
    setCollapsedIds((current) => toggleStoredId(current, id))
  }
  const clearFilter = () => {
    setFilterQuery('')
    const input = filterInputRef.current
    if (input && typeof input.focus === 'function') {
      try { input.focus({ preventScroll: true }) } catch { input.focus() }
    }
  }
  const clearDrag = () => {
    dragKeyRef.current = ''
    setDragKey('')
    setDropTarget(null)
  }
  const startDrag = (option, event) => {
    if (options.length < 2 || filterActive || renameKey === option.id || workspaceSiblingKeys(rows, option.id).length < 2) {
      event.preventDefault()
      return
    }
    dragKeyRef.current = option.id
    setDragKey(option.id)
    setDropTarget(null)
    try {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('application/x-dsh-codex-workspace', option.id)
      const row = event.currentTarget && typeof event.currentTarget.closest === 'function'
        ? event.currentTarget.closest('.cdx-wm-row')
        : null
      if (row && typeof event.dataTransfer.setDragImage === 'function') event.dataTransfer.setDragImage(row, 16, 16)
    } catch { /* 拖拽数据传输不可用时仍以本地状态完成排序 */ }
  }
  const placementAt = (event) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return event.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
  }
  const dragOverOption = (option, event) => {
    const sourceId = dragKeyRef.current
    if (sourceId === '') return
    if (sourceId !== option.id) {
      const source = rows.find((row) => row.id === sourceId)
      if (!source || source.parentId !== option.parentId) {
        setDropTarget(null)
        return
      }
    }
    event.preventDefault()
    try { event.dataTransfer.dropEffect = 'move' } catch { /* ignore */ }
    if (sourceId === option.id) {
      setDropTarget(null)
      return
    }
    const placement = placementAt(event)
    setDropTarget((current) => (current && current.id === option.id && current.placement === placement ? current : { id: option.id, placement }))
  }
  const dragLeaveOption = (option, event) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const inside = event.clientX >= rect.left && event.clientX < rect.right && event.clientY >= rect.top && event.clientY < rect.bottom
    if (inside) return
    setDropTarget((current) => (current && current.id === option.id ? null : current))
  }
  const dropOnOption = (option, event) => {
    const sourceId = dragKeyRef.current
    if (sourceId === '') return
    event.preventDefault()
    const placement = placementAt(event)
    clearDrag()
    if (sourceId === option.id) return
    const source = rows.find((row) => row.id === sourceId)
    if (!source || source.parentId !== option.parentId) return
    const ids = options.map((item) => item.id)
    const nextIds = workspaceMoveKey(ids, sourceId, option.id, placement)
    if (nextIds.join('\u0001') === ids.join('\u0001')) return
    onReorder(nextIds)
  }
  const footer = []
  if (canResetOrder === true) {
    footer.push(h(P.Button, {
      key: 'reset-order', variant: 'ghost', size: 'md', className: 'cdx-wm-reset-order',
      title: '清除手动排序，恢复默认顺序',
      icon: h(P.IconRefreshOutlineRegular, { size: 15 }),
      onClick: () => {
        pendingFocusRef.current = showFilter ? { action: 'filter' } : { action: 'add' }
        onResetOrder()
      },
    }, '重置排序'))
  }
  footer.push(h(P.Button, { key: 'done', variant: 'primary', size: 'md', onClick: onClose }, '完成'))
  return h(P.Modal, {
    open,
    onClose,
    title: '管理工作区',
    description: '添加、重命名、移除或设为默认工作区；默认工作区用于「全部工作区」下的新对话；移除只影响当前浏览器的列表，不删除对话或文件。',
    closeLabel: '关闭',
    className: 'cdx-workspace-manager-dialog',
    contentClassName: 'cdx-workspace-manager-content',
    footer,
  }, h('div', { className: 'cdx-workspace-manager' },
    h('div', { className: 'cdx-wm-add' },
      h(P.Input, {
        className: 'cdx-wm-add-input',
        ref: addInputRef,
        icon: h(P.IconFolderOpenRegular, { size: 16 }),
        value: addDraft,
        placeholder: '工作区目录的绝对路径',
        'aria-label': '新工作区路径',
        'aria-invalid': Boolean(addError),
        'aria-describedby': addError ? 'cdx-wm-add-error' : 'cdx-wm-add-hint',
        'data-modal-autofocus': true,
        onChange: (event) => {
          setAddDraft(event.target.value)
          if (addError !== '') setAddError('')
          directoryPicker.clearError()
        },
        onKeyDown: (event) => {
          if (event.key !== 'Enter') return
          if (event.keyCode === 229 || (event.nativeEvent && event.nativeEvent.isComposing)) return
          event.preventDefault()
          submitAdd()
        },
      }),
      typeof renderFactorySlot === 'function' ? h(P.Button, {
        variant: 'outline', size: 'md', className: 'cdx-wm-browse-btn',
        ref: directoryPicker.browseRef,
        'data-workspace-action': 'browse',
        'aria-label': '从目录选择并添加工作区', title: '从目录选择并添加工作区',
        'aria-haspopup': 'dialog', 'aria-expanded': directoryPicker.open,
        icon: h(P.IconFolderOpenRegular, { size: 16 }),
        onClick: directoryPicker.openPicker,
      }) : null,
      h(P.Button, {
        variant: 'primary', size: 'md', className: 'cdx-wm-add-btn',
        icon: h(P.IconPlusOutlineRegular, { size: 15 }),
        onClick: submitAdd,
      }, '添加')),
    h('div', { className: 'cdx-dialog-hint', id: 'cdx-wm-add-hint' }, '可添加尚无对话的目录；只接受绝对路径。'),
    directoryPicker.error ? h('div', { className: 'cdx-dialog-error', id: 'cdx-wm-directory-error', role: 'alert' }, directoryPicker.error) : null,
    addError ? h('div', { className: 'cdx-dialog-error', id: 'cdx-wm-add-error', role: 'alert' }, addError) : null,
    showFilter ? h('div', { className: 'cdx-wm-filter-row' },
      h(P.Input, {
        className: 'cdx-wm-filter-input',
        ref: filterInputRef,
        icon: h(P.IconSearchOutlineRegular, { size: 16 }),
        value: filterQuery,
        placeholder: '按名称或路径筛选工作区',
        'aria-label': '筛选工作区',
        'aria-controls': 'cdx-wm-list',
        onChange: (event) => setFilterQuery(event.target.value),
      }),
      treeVisible && filterQuery === '' ? h(P.Button, {
        variant: 'ghost', size: 'sm', className: 'cdx-wm-tree-bulk',
        title: allCollapsed ? '展开全部工作区' : '折叠全部工作区',
        onClick: () => setCollapsedIds(allCollapsed ? [] : collapsibleIds),
      }, allCollapsed ? '全部展开' : '全部折叠') : null,
      filterQuery !== '' ? h(P.Button, {
        variant: 'ghost', size: 'sm', className: 'cdx-wm-filter-clear',
        'aria-label': '清除工作区筛选', title: '清除工作区筛选',
        icon: h(P.IconCloseOutlineRegular, { size: 14 }),
        onClick: clearFilter,
      }) : null,
      filterActive ? h('span', { id: 'cdx-wm-order-lock-hint', className: 'cdx-wm-order-lock-hint' }, '筛选时不能调整顺序') : null) : null,
    options.length === 0 ? h('div', { className: 'cdx-dialog-hint' }, hiddenWorkspaces.length > 0 ? '还没有可管理的工作区，可在上方添加或从下方恢复。' : '还没有可管理的工作区，可在上方添加。') : null,
    options.length > 0 && filterActive && visibleOptions.length === 0
      ? h('div', { className: 'cdx-dialog-hint', role: 'status' }, '没有匹配的工作区。')
      : null,
    h('div', { id: 'cdx-wm-list', className: 'cdx-wm-list', role: 'list' },
      rows.map((option) => {
        const renaming = renameKey === option.id
        const siblingKeys = workspaceSiblingKeys(rows, option.id)
        const siblingIndex = siblingKeys.indexOf(option.id)
        const first = siblingIndex <= 0
        const last = siblingIndex === siblingKeys.length - 1
        const isDefault = option.isDefault === true
        const isCurrent = currentWorkspaceId !== '' && currentWorkspaceId === option.id
        const orderLocked = filterActive
        const showDragHandle = orderLocked ? options.length >= 2 : siblingKeys.length >= 2
        const canDrag = showDragHandle && !orderLocked && !renaming
        const dragging = dragKey === option.id
        const placement = dropTarget && dropTarget.id === option.id ? dropTarget.placement : ''
        const toggleLabel = option.expanded ? `折叠 ${option.text}` : `展开 ${option.text}`
        const indent = treeVisible ? option.depth * 12 : 0
        return h('div', {
          key: option.id,
          className: 'cdx-wm-row',
          role: 'listitem',
          'data-workspace-row': option.id,
          'data-depth': treeVisible ? option.depth : undefined,
          style: indent > 0 ? { paddingLeft: `${indent}px` } : undefined,
          'aria-current': isCurrent ? 'true' : undefined,
          'data-dragging': dragging ? '' : undefined,
          'data-drop-target': placement || undefined,
          onDragOver: canDrag ? (event) => dragOverOption(option, event) : undefined,
          onDragLeave: canDrag ? (event) => dragLeaveOption(option, event) : undefined,
          onDrop: canDrag ? (event) => dropOnOption(option, event) : undefined,
        },
          showDragHandle && !renaming ? h('span', {
            className: `cdx-wm-drag${orderLocked ? ' is-locked' : ''}`,
            'data-workspace-drag': option.id,
            'aria-hidden': 'true',
            title: orderLocked ? '筛选时不能调整顺序' : '拖动排序',
            draggable: canDrag,
            onDragStart: (event) => startDrag(option, event),
            onDragEnd: clearDrag,
          }, h(P.IconDragHandleOutlineRegular, { size: 14 })) : null,
          treeVisible ? (option.hasChildren ? h('button', {
            type: 'button',
            className: 'cdx-wm-tree-toggle',
            'data-workspace-tree-toggle': option.id,
            'aria-label': toggleLabel,
            'aria-expanded': option.expanded,
            title: toggleLabel,
            onClick: () => toggleCollapsed(option.id),
          }, h(option.expanded ? P.IconChevronDownOutlineRegular : P.IconChevronRightOutlineRegular, { size: 14 }))
            : h('span', { className: 'cdx-wm-tree-spacer', 'aria-hidden': 'true' })) : null,
          h('div', { className: 'cdx-wm-main' },
            h('div', { className: 'cdx-wm-heading' },
              h('div', { className: 'cdx-wm-title', title: option.description }, option.text),
              isDefault ? h('span', { className: 'cdx-wm-default-badge' }, '默认') : null,
              isCurrent ? h('span', { className: 'cdx-wm-current-badge' }, '当前') : null),
            h('div', { className: 'cdx-wm-path', title: option.description }, option.description)),
          renaming
            ? h('div', { className: 'cdx-wm-rename' },
              h(P.Input, {
                className: 'cdx-wm-rename-input',
                ref: renameInputRef,
                value: renameDraft,
                maxLength: WORKSPACE_NAME_MAX_LENGTH,
                placeholder: '留空恢复目录名',
                'aria-label': '工作区名称',
                onChange: (event) => setRenameDraft(event.target.value),
                onKeyDown: (event) => {
                  if (event.keyCode === 229 || (event.nativeEvent && event.nativeEvent.isComposing)) return
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    event.stopPropagation()
                    commitRename(option)
                  } else if (event.key === 'Escape') {
                    event.preventDefault()
                    event.stopPropagation()
                    cancelRename(option)
                  }
                },
              }),
              h(P.Button, { variant: 'primary', size: 'sm', className: 'cdx-wm-action', onClick: () => commitRename(option) }, '保存'),
              h(P.Button, { variant: 'ghost', size: 'sm', className: 'cdx-wm-action', onClick: () => cancelRename(option) }, '取消'))
            : h('div', { className: 'cdx-wm-actions' },
              h(P.Button, {
                variant: 'ghost', size: 'sm', className: 'cdx-wm-action cdx-wm-order',
                'data-workspace-action': 'up', 'data-workspace-key': option.id,
                'aria-label': `上移工作区 ${option.text}`,
                'aria-describedby': orderLocked ? 'cdx-wm-order-lock-hint' : undefined,
                title: orderLocked ? '筛选时不能调整顺序' : (first ? '已是同级第一个工作区' : `上移工作区 ${option.text}`),
                icon: h(P.IconChevronUpOutlineRegular, { size: 14 }),
                disabled: orderLocked || first,
                onClick: () => moveOption(option, -1),
              }),
              h(P.Button, {
                variant: 'ghost', size: 'sm', className: 'cdx-wm-action cdx-wm-order',
                'data-workspace-action': 'down', 'data-workspace-key': option.id,
                'aria-label': `下移工作区 ${option.text}`,
                'aria-describedby': orderLocked ? 'cdx-wm-order-lock-hint' : undefined,
                title: orderLocked ? '筛选时不能调整顺序' : (last ? '已是同级最后一个工作区' : `下移工作区 ${option.text}`),
                icon: h(P.IconChevronDownOutlineRegular, { size: 14 }),
                disabled: orderLocked || last,
                onClick: () => moveOption(option, 1),
              }),
              h(P.Button, {
                variant: 'ghost', size: 'sm', className: `cdx-wm-action cdx-wm-default${isDefault ? ' is-default' : ''}`,
                'data-workspace-action': 'default', 'data-workspace-key': option.id,
                'aria-label': isDefault ? `取消默认工作区 ${option.text}` : `设为默认工作区 ${option.text}`,
                'aria-pressed': isDefault,
                title: isDefault ? `取消默认工作区 ${option.text}` : `设为默认工作区 ${option.text}`,
                onClick: () => onSetDefault(option, !isDefault),
              }, isDefault ? '取消默认' : '设为默认'),
              h(P.Button, {
                variant: 'ghost', size: 'sm', className: 'cdx-wm-action',
                'data-workspace-action': 'rename', 'data-workspace-key': option.id,
                'aria-label': `重命名工作区 ${option.text}`,
                onClick: () => startRename(option),
              }, '重命名'),
              h(P.Button, {
                variant: 'ghost', size: 'sm', className: 'cdx-wm-action cdx-danger-btn',
                'data-workspace-action': 'remove', 'data-workspace-key': option.id,
                'aria-label': `移除工作区 ${option.text}`,
                onClick: () => removeOption(option),
              }, '移除')))
      })),
    hiddenWorkspaces.length > 0 ? h('div', {
      className: 'cdx-wm-removed',
      role: 'group',
      'aria-labelledby': 'cdx-wm-removed-title',
    },
      h('div', { className: 'cdx-wm-removed-heading' },
        h('span', { className: 'cdx-wm-removed-title', id: 'cdx-wm-removed-title' }, `已移除的工作区（${hiddenWorkspaces.length}）`),
        hiddenWorkspaces.length > 1 ? h(P.Button, {
          variant: 'ghost', size: 'sm', className: 'cdx-wm-action cdx-wm-restore-all',
          'data-workspace-action': 'restore-all',
          'aria-label': '恢复全部已移除的工作区', 'aria-describedby': 'cdx-wm-removed-hint', title: '恢复全部已移除的工作区',
          onClick: restoreAllOptions,
        }, '全部恢复') : null),
      h('span', { className: 'cdx-wm-removed-hint', id: 'cdx-wm-removed-hint' }, '恢复后回到工作区列表；线程仍在使用的路径回归原位置，否则加入自定义工作区。'),
      hiddenWorkspaces.map((item) => h('div', {
        key: item.id,
        className: 'cdx-wm-removed-row',
        'data-workspace-removed': item.id,
      },
        h('div', { className: 'cdx-wm-main' },
          h('div', { className: 'cdx-wm-title', title: item.id }, item.label),
          h('div', { className: 'cdx-wm-path', title: item.id }, item.id)),
        h(P.Button, {
          variant: 'ghost', size: 'sm', className: 'cdx-wm-action cdx-wm-restore',
          'data-workspace-action': 'restore', 'data-workspace-key': item.id,
          'aria-label': `恢复工作区 ${item.id}`, title: `恢复工作区 ${item.id}`,
          onClick: () => restoreOption(item),
        }, '恢复')))) : null,
    directoryPicker.flow))
}

function SettingsRow({ title, description, children, stacked, className }) {
  return h('div', { className: `cdx-settings-row${stacked ? ' cdx-settings-row-stack' : ''}${className ? ' ' + className : ''}` },
    h('div', { className: 'cdx-settings-row-text' },
      h('div', { className: 'cdx-settings-row-title' }, title),
      description ? h('div', { className: 'cdx-settings-row-desc' }, description) : null),
    children ? h('div', { className: 'cdx-settings-row-control' }, children) : null)
}

function ThreadActionsMenu({ onRename, onFork, onCopyId, onCopyLink, onCopyCwd, cwd, onCopyMarkdown, onDownloadMarkdown, thread, onCompact, compactDisabled, onArchive, onDelete, onTogglePin, onToggleToolActivity, pinned, hideToolActivity, busy }) {
  const [open, setOpen] = useState(false)
  const hasCwd = typeof cwd === 'string' && cwd.trim() !== ''
  const markdown = open && thread ? threadCopyMarkdown(thread) : ''
  const hasMarkdown = markdown !== ''
  const items = [
    { id: 'pin', label: pinned ? '取消置顶' : '置顶对话', icon: h('span', { className: 'cdx-menu-icon' }, h(pinned ? P.IconPinFillRegular : P.IconPinOutlineRegular, { size: 16 })) },
    { id: 'toolActivity', label: hideToolActivity ? '显示工具活动' : '隐藏工具活动', icon: h('span', { className: 'cdx-menu-icon' }, h(hideToolActivity ? P.IconEyeOutlineRegular : P.IconEyeOffOutlineRegular, { size: 16 })) },
    { id: 'rename', label: '重命名', icon: h('span', { className: 'cdx-menu-icon' }, h(P.IconListPenOutlineRegular, { size: 16 })) },
    { id: 'fork', label: '分叉对话', icon: h('span', { className: 'cdx-menu-icon' }, h(P.IconBranchOutlineRegular, { size: 16 })) },
    { id: 'copyId', label: '复制对话 ID', icon: h('span', { className: 'cdx-menu-icon' }, h(P.IconCopyOutlineRegular, { size: 16 })) },
    { id: 'copyLink', label: '复制对话链接', icon: h('span', { className: 'cdx-menu-icon' }, h(P.IconLinkOutlineRegular, { size: 16 })) },
    ...(hasCwd ? [{ id: 'copyCwd', label: '复制工作目录', icon: h('span', { className: 'cdx-menu-icon' }, h(P.IconFolderCloseRegular, { size: 16 })) }] : []),
    ...(hasMarkdown ? [{ id: 'copyMarkdown', label: '复制对话为 Markdown', icon: h('span', { className: 'cdx-menu-icon' }, h(P.IconCopyOutlineRegular, { size: 16 })) }] : []),
    ...(hasMarkdown ? [{ id: 'downloadMarkdown', label: '下载对话为 Markdown', icon: h('span', { className: 'cdx-menu-icon' }, h(P.IconDownloadOutlineRegular, { size: 16 })) }] : []),
    { id: 'compact', label: '压缩上下文', disabled: compactDisabled === true, icon: h('span', { className: 'cdx-menu-icon' }, h(P.IconCompactOutlineRegular, { size: 16 })) },
    { id: 'archive', label: '归档', icon: h('span', { className: 'cdx-menu-icon' }, h(P.IconArchiveOutlineRegular, { size: 16 })) },
    { type: 'separator', id: 'sep-actions' },
    { id: 'delete', label: '删除对话', danger: true, icon: h('span', { className: 'cdx-menu-icon' }, h(P.IconTrashOutlineRegular, { size: 16 })) },
  ]
  const anchor = h('button', {
    type: 'button',
    className: 'cdx-picker-trigger cdx-icon-btn',
    'aria-label': '会话操作',
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    title: '会话操作',
    onClick: () => { if (!busy) setOpen(!open) },
  }, h(P.IconEllipsisOutlineRegular, { size: 16 }))
  return h(P.Menu, {
    open: open && !busy,
    anchor,
    items,
    onSelect: (id) => {
      setOpen(false)
      if (id === 'pin') onTogglePin()
      else if (id === 'toolActivity') onToggleToolActivity()
      else if (id === 'rename') onRename()
      else if (id === 'fork') onFork()
      else if (id === 'copyId') onCopyId()
      else if (id === 'copyLink') onCopyLink()
      else if (id === 'copyCwd') onCopyCwd()
      else if (id === 'copyMarkdown') onCopyMarkdown(markdown)
      else if (id === 'downloadMarkdown') onDownloadMarkdown(markdown, threadTitle(thread))
      else if (id === 'compact') onCompact()
      else if (id === 'archive') onArchive()
      else if (id === 'delete') onDelete()
    },
    onClose: () => setOpen(false),
    align: 'end',
    portal: true,
    listClassName: 'cdx-menu-list',
  })
}

function CodexMark({ size = 24 }) {
  return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
    h('rect', { x: 2.5, y: 3.5, width: 19, height: 17, rx: 5, stroke: 'currentColor', strokeWidth: 1.5 }),
    h('path', { d: 'M7.6 9.2l2.9 2.8-2.9 2.8', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }),
    h('path', { d: 'M12.6 15h4', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' }))
}

// ---------------------------------------------------------------- OpenAI account state

function accountStateSnapshot(engine) {
  return {
    online: engine.online,
    busy: engine.busy,
    busyAction: engine.busyAction,
    checking: engine.checking,
    checked: engine.checked,
    account: engine.account,
    needsSignIn: engine.needsSignIn,
    message: engine.message,
    login: engine.login,
  }
}

function useCodexAccount() {
  const engineRef = useRef(null)
  if (engineRef.current === null) {
    engineRef.current = {
      mounted: true,
      online: false,
      generation: 0,
      readId: 0,
      busy: false,
      busyAction: '',
      checking: false,
      account: null,
      checked: false,
      needsSignIn: false,
      message: '',
      login: loadAccountDeviceLogin(accountSessionStorageObject(), Date.now()),
      completionPending: false,
      earlyCompletions: new Map(),
      logoutNotice: false,
    }
  }
  const [state, setState] = useState(() => accountStateSnapshot(engineRef.current))
  const [loginClock, setLoginClock] = useState(() => Date.now())
  const publish = () => {
    const engine = engineRef.current
    if (!engine || !engine.mounted) return
    setState(accountStateSnapshot(engine))
  }
  const clearLogin = (engine) => {
    engine.login = null
    saveAccountDeviceLogin(accountSessionStorageObject(), null)
  }
  const refresh = async ({ completed = false } = {}) => {
    const engine = engineRef.current
    if (!engine || !engine.mounted || !engine.online) return
    if (completed) engine.completionPending = true
    const id = ++engine.readId
    const connection = engine.generation
    engine.checking = true
    publish()
    try {
      const result = await rpc('account/read', { refreshToken: false })
      if (!engine.mounted || connection !== engine.generation || id !== engine.readId) return
      if (!result || typeof result !== 'object' || typeof result.requiresOpenaiAuth !== 'boolean') {
        throw new Error('Codex 服务端未返回有效的账户状态。')
      }
      const next = result.account && typeof result.account === 'object' ? result.account : null
      // account/read 可能返回缓存的凭据；ChatGPT 账户再读一次实时请求，识别刷新令牌失效。
      if (next && next.type === 'chatgpt') {
        await rpc('account/rateLimits/read', {})
        if (!engine.mounted || connection !== engine.generation || id !== engine.readId) return
      }
      engine.account = next
      engine.checked = true
      engine.needsSignIn = !next && result.requiresOpenaiAuth
      const activeLogin = engine.login
      const restored = activeLogin && !engine.needsSignIn && next && next.type === 'chatgpt'
        && (activeLogin.previouslyUnavailable || (next.email || null) !== (activeLogin.previousEmail || null))
      const hadLogoutNotice = engine.logoutNotice === true
      if (engine.completionPending || restored) {
        engine.logoutNotice = false
        engine.completionPending = false
        clearLogin(engine)
        engine.message = engine.needsSignIn ? '登录未能连接账户，请重试。' : '登录完成，可以返回对话。'
      } else if (hadLogoutNotice && !next) {
        engine.message = '已退出登录；需要时可以重新登录。'
      } else if (hadLogoutNotice) {
        engine.logoutNotice = false
        if (!activeLogin) engine.message = ''
      } else if (!activeLogin) {
        engine.message = ''
      }
    } catch (error) {
      if (!engine.mounted || connection !== engine.generation || id !== engine.readId) return
      const logoutJustSucceeded = engine.logoutNotice === true
      engine.completionPending = false
      engine.checked = false
      if (logoutJustSucceeded) {
        engine.message = '已退出登录；但无法检查账户，请稍后重试。'
      } else {
        engine.logoutNotice = false
        if (accountAuthFailure(error)) {
          engine.needsSignIn = true
          engine.message = '保存的登录已失效，请重新使用 ChatGPT 登录。'
        } else {
          engine.message = '无法检查账户，请检查连接或重试。'
        }
      }
    } finally {
      if (engine.mounted && connection === engine.generation && id === engine.readId) {
        engine.checking = false
        publish()
      }
    }
  }
  const completeLogin = (params) => {
    const engine = engineRef.current
    if (!engine || !engine.mounted || !engine.login || !params || params.loginId !== engine.login.loginId) return
    clearLogin(engine)
    engine.logoutNotice = false
    if (params.success) {
      engine.message = '登录已完成，正在检查账户…'
      void refresh({ completed: true })
      return
    }
    const detail = typeof params.error === 'string' && params.error.trim() !== '' ? params.error.trim() : '请重试。'
    engine.message = `登录未完成：${detail}`
    publish()
  }
  const start = async () => {
    const engine = engineRef.current
    if (!engine || !engine.mounted || !engine.online || engine.busy || engine.login) return
    const connection = engine.generation
    const previousEmail = engine.account && typeof engine.account.email === 'string' ? engine.account.email : null
    const previouslyUnavailable = engine.needsSignIn
    engine.readId += 1
    engine.checking = false
    engine.busy = true
    engine.busyAction = 'start'
    engine.completionPending = false
    engine.logoutNotice = false
    engine.earlyCompletions.clear()
    engine.message = '正在获取登录码…'
    publish()
    try {
      const result = await rpc('account/login/start', { type: 'chatgptDeviceCode' })
      if (!engine.mounted || connection !== engine.generation) return
      const next = accountDeviceLoginFromResult(result, Date.now(), previousEmail, previouslyUnavailable)
      if (!next) throw new Error('Codex 服务端未返回有效的设备登录码。')
      engine.login = next
      saveAccountDeviceLogin(accountSessionStorageObject(), next)
      engine.message = '请在新标签页打开登录页面并输入登录码；授权完成后会自动检查账户。'
      const early = engine.earlyCompletions.get(next.loginId)
      if (early) {
        engine.earlyCompletions.delete(next.loginId)
        completeLogin(early)
      } else {
        publish()
      }
    } catch (error) {
      if (!engine.mounted || connection !== engine.generation) return
      const message = error instanceof Error ? error.message : String(error)
      engine.message = /unknown variant|method not found|unsupported/i.test(message)
        ? '当前 Codex 服务端不支持设备码登录，请更新 Codex 或在终端中登录。'
        : `无法开始登录：${message}`
    } finally {
      if (engine.mounted && connection === engine.generation) {
        engine.busy = false
        engine.busyAction = ''
        engine.earlyCompletions.clear()
        publish()
      }
    }
  }
  const cancel = async () => {
    const engine = engineRef.current
    if (!engine || !engine.mounted || !engine.online || engine.busy || !engine.login) return
    const current = engine.login
    const connection = engine.generation
    engine.busy = true
    engine.busyAction = 'cancel'
    publish()
    try {
      await rpc('account/login/cancel', { loginId: current.loginId })
      if (!engine.mounted || connection !== engine.generation) return
      if (engine.login === current) {
        clearLogin(engine)
        engine.message = '已取消登录；需要时可以重新开始。'
      }
    } catch (error) {
      if (!engine.mounted || connection !== engine.generation) return
      if (engine.login === current) {
        const message = error instanceof Error ? error.message : String(error)
        engine.message = `无法取消登录：${message}`
      }
    } finally {
      if (engine.mounted && connection === engine.generation) {
        engine.busy = false
        engine.busyAction = ''
        publish()
      }
    }
  }
  const logout = async () => {
    const engine = engineRef.current
    if (!engine || !engine.mounted || !engine.online || engine.busy || engine.checking || engine.login) return false
    if (!engine.account && !engine.needsSignIn) return false
    const connection = engine.generation
    engine.busy = true
    engine.busyAction = 'logout'
    engine.message = '正在退出登录…'
    publish()
    try {
      await rpc('account/logout', {})
      if (!engine.mounted || connection !== engine.generation) return false
      engine.account = null
      engine.checked = false
      engine.needsSignIn = false
      engine.logoutNotice = true
      engine.message = '已退出登录；需要时可以重新登录。'
      void refresh()
      return true
    } catch (error) {
      if (!engine.mounted || connection !== engine.generation) return false
      const message = error instanceof Error ? error.message : String(error)
      engine.message = `无法退出登录：${message}`
      return false
    } finally {
      if (engine.mounted && connection === engine.generation) {
        engine.busy = false
        engine.busyAction = ''
        publish()
      }
    }
  }
  const copy = async () => {
    const engine = engineRef.current
    if (!engine || !engine.mounted || !engine.login) return
    const current = engine.login
    try {
      await copyTextToClipboard(current.userCode)
      if (!engine.mounted || !engine.login || engine.login.loginId !== current.loginId) return
      engine.message = '登录码已复制。'
    } catch {
      if (!engine.mounted || !engine.login || engine.login.loginId !== current.loginId) return
      engine.message = '无法写入剪贴板，请手动选择上方登录码复制。'
    }
    publish()
  }
  const notification = (method, params) => {
    const engine = engineRef.current
    if (!engine || !engine.mounted) return
    const payload = params && typeof params === 'object' ? params : {}
    if (method === 'account/login/completed') {
      if (engine.busy && !engine.login && typeof payload.loginId === 'string' && payload.loginId !== '') {
        engine.earlyCompletions.set(payload.loginId, payload)
        if (engine.earlyCompletions.size > 8) {
          const oldest = engine.earlyCompletions.keys().next().value
          if (oldest !== undefined) engine.earlyCompletions.delete(oldest)
        }
      }
      completeLogin(payload)
    } else if (method === 'account/updated') {
      void refresh()
    }
  }
  const observeError = (error) => {
    if (!accountAuthFailure(error)) return
    const engine = engineRef.current
    if (!engine || !engine.mounted) return
    engine.needsSignIn = true
    engine.checked = false
    publish()
  }
  const connectionChanged = (ready) => {
    const engine = engineRef.current
    if (!engine || !engine.mounted) return
    engine.online = Boolean(ready)
    engine.generation += 1
    engine.readId += 1
    engine.busy = false
    engine.busyAction = ''
    engine.checking = false
    if (!engine.online) {
      engine.checked = false
      if (engine.login) engine.message = '连接已断开。可完成登录，重新连接后会检查账户。'
      publish()
      return
    }
    void refresh()
  }

  useEffect(() => {
    const engine = engineRef.current
    engine.mounted = true
    return () => {
      engine.mounted = false
      engine.generation += 1
      engine.readId += 1
    }
  }, [])

  useEffect(() => {
    const login = state.login
    if (!login) return undefined
    const engine = engineRef.current
    const timer = setTimeout(() => {
      if (!engine.mounted || !engine.login || engine.login.loginId !== login.loginId) return
      clearLogin(engine)
      engine.message = '登录码已过期，请重新开始登录。'
      publish()
    }, Math.max(0, login.expiresAt - Date.now()))
    return () => clearTimeout(timer)
  }, [state.login])

  useEffect(() => {
    if (!state.login) return undefined
    setLoginClock(Date.now())
    const timer = setInterval(() => setLoginClock(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [state.login])

  const loginRemainingMinutes = state.login ? accountLoginRemainingMinutes(state.login, loginClock) : 0
  return { state, loginRemainingMinutes, connectionChanged, refresh, start, cancel, logout, copy, notification, observeError }
}

// ---------------------------------------------------------------- page

function CodexPage({ renderFactorySlot } = {}) {
  const [status, setStatus] = useState(null)
  const statusRef = useRef(null)
  const [threads, setThreads] = useState([])
  const [threadListLoaded, setThreadListLoaded] = useState(false)
  const [threadNextCursor, setThreadNextCursor] = useState(null)
  const [threadsLoadingMore, setThreadsLoadingMore] = useState(false)
  const [loadMoreError, setLoadMoreError] = useState('')
  const threadListEpochRef = useRef(0)
  const threadListReadyEpochRef = useRef(-1)
  const pinnedLookupEpochRef = useRef(-1)
  const pinnedLookupAttemptedRef = useRef(new Set())
  const threadNextCursorRef = useRef(null)
  const seenThreadCursorsRef = useRef(new Set())
  const removedThreadIdsRef = useRef(new Set())
  const localThreadSummariesRef = useRef(new Map())
  const [archivedView, setArchivedView] = useState(false)
  const [archivedThreads, setArchivedThreads] = useState([])
  const [archivedLoading, setArchivedLoading] = useState(false)
  const [archivedError, setArchivedError] = useState('')
  const [archivedBusyId, setArchivedBusyId] = useState('')
  const [archivedNextCursor, setArchivedNextCursor] = useState(null)
  const [archivedLoadingMore, setArchivedLoadingMore] = useState(false)
  const [archivedLoadMoreError, setArchivedLoadMoreError] = useState('')
  const archivedEpochRef = useRef(0)
  const archivedNextCursorRef = useRef(null)
  const archivedSeenCursorsRef = useRef(new Set())
  const [pinnedIds, setPinnedIds] = useState(() => loadStoredIdList(PINNED_THREADS_STORAGE_KEY))
  const [hiddenToolActivityIds, setHiddenToolActivityIds] = useState(() => loadStoredIdList(HIDDEN_TOOL_ACTIVITY_STORAGE_KEY))
  const [newThreadHideToolActivity, setNewThreadHideToolActivity] = useState(() => loadStoredFlag(sidebarStorageObject(), NEW_THREAD_TOOL_ACTIVITY_STORAGE_KEY))
  const [models, setModels] = useState([])
  const modelsRef = useRef([])
  const [profiles, setProfiles] = useState([])
  const profilesRef = useRef([])
  const [collabModes, setCollabModes] = useState([])
  const collabModesRef = useRef([])
  const [selectedId, setSelectedId] = useState(null)
  const selectedIdRef = useRef(null)
  const requestedThreadIdRef = useRef(undefined)
  if (requestedThreadIdRef.current === undefined) {
    requestedThreadIdRef.current = typeof window !== 'undefined' && window && window.location
      ? threadIdFromSearch(window.location.search)
      : null
  }
  const initialThreadAttemptedRef = useRef(false)
  const [activeThread, setActiveThread] = useState(null)
  const activeThreadRef = useRef(null)
  const [loadingThread, setLoadingThread] = useState(false)
  const [threadLoadError, setThreadLoadError] = useState(null)
  const [showJumpToBottom, setShowJumpToBottom] = useState(false)
  const [jumpRequestSeq, setJumpRequestSeq] = useState(0)
  const [pending, setPending] = useState([])
  const pendingRef = useRef([])
  const updatePending = useCallback((updater) => {
    const prev = pendingRef.current
    const next = typeof updater === 'function' ? updater(prev) : updater
    if (next === prev) return prev
    pendingRef.current = next
    setPending(next)
    return next
  }, [])
  const [pendingCollapsed, setPendingCollapsed] = useState(false)
  const [pendingSteers, setPendingSteers] = useState([])
  const pendingSteersRef = useRef([])
  const echoedSteerIdsRef = useRef(new Set())
  const updatePendingSteers = useCallback((updater) => {
    const prev = pendingSteersRef.current
    const next = typeof updater === 'function' ? updater(prev) : updater
    if (next === prev) return prev
    pendingSteersRef.current = next
    setPendingSteers(next)
    return next
  }, [])
  const [responding, setResponding] = useState(false)
  const [alert, setAlert] = useState('')
  const [listError, setListError] = useState('')
  const [draft, setDraft] = useState('')
  const initialWorkspaceRegistryRef = useRef(null)
  if (initialWorkspaceRegistryRef.current === null) initialWorkspaceRegistryRef.current = loadWorkspaceRegistry(sidebarStorageObject())
  const initialWorkspaceCwdRef = useRef(null)
  if (initialWorkspaceCwdRef.current === null) {
    const storedWorkspaceCwd = loadStoredWorkspaceCwd(sidebarStorageObject())
    initialWorkspaceCwdRef.current = workspaceRegistryHides(initialWorkspaceRegistryRef.current, storedWorkspaceCwd) ? '' : storedWorkspaceCwd
  }
  const initialNewCwd = initialWorkspaceCwdRef.current !== ''
    ? initialWorkspaceCwdRef.current
    : workspaceDefaultNewCwd(initialWorkspaceRegistryRef.current, '')
  const [workspaceCwd, setWorkspaceCwd] = useState(initialWorkspaceCwdRef.current)
  const workspaceCwdRef = useRef(initialWorkspaceCwdRef.current)
  const [newCwd, setNewCwd] = useState(initialNewCwd)
  const [workspaceRegistry, setWorkspaceRegistry] = useState(initialWorkspaceRegistryRef.current)
  const workspaceRegistryRef = useRef(initialWorkspaceRegistryRef.current)
  const [workspaceManagerOpen, setWorkspaceManagerOpen] = useState(false)
  const initialChatPrefsRef = useRef(null)
  if (initialChatPrefsRef.current === null) initialChatPrefsRef.current = loadChatPrefs()
  const initialChatPrefs = initialChatPrefsRef.current
  const chatPrefsRef = useRef(initialChatPrefs)
  const updateChatPrefs = useCallback((patch) => {
    const next = { ...chatPrefsRef.current, ...patch }
    chatPrefsRef.current = next
    saveChatPrefs(next)
  }, [])
  const initialModeId = initialChatPrefs.mode || DEFAULT_MODE_ID
  const initialApprovalPolicy = approvalPolicyForMode(initialModeId)
  const [selectedModel, setSelectedModel] = useState(initialChatPrefs.model)
  const selectedModelRef = useRef(initialChatPrefs.model)
  const [selectedEffort, setSelectedEffort] = useState(initialChatPrefs.effort)
  const selectedEffortRef = useRef(initialChatPrefs.effort)
  const [selectedServiceTier, setSelectedServiceTier] = useState(initialChatPrefs.serviceTier)
  const selectedServiceTierRef = useRef(initialChatPrefs.serviceTier)
  const [selectedSummary, setSelectedSummary] = useState(initialChatPrefs.summary)
  const selectedSummaryRef = useRef(initialChatPrefs.summary)
  const [selectedPersonality, setSelectedPersonality] = useState(initialChatPrefs.personality)
  const selectedPersonalityRef = useRef(initialChatPrefs.personality)
  const [catalogStatus, setCatalogStatus] = useState({ phase: 'idle', message: '' })
  const catalogLoadEpochRef = useRef(0)
  const [catalogLoaded, setCatalogLoaded] = useState(false)
  const catalogLoadedRef = useRef(false)
  const [sidebarPreferredWidth, setSidebarPreferredWidth] = useState(() => loadSidebarPreferredWidth(sidebarStorageObject()))
  const sidebarPreferredWidthRef = useRef(sidebarPreferredWidth)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => loadSidebarCollapsed(sidebarStorageObject()))
  const [viewportWidth, setViewportWidth] = useState(() => (typeof window !== 'undefined' && Number.isFinite(window.innerWidth) ? window.innerWidth : 1280))
  const [layoutWidth, setLayoutWidth] = useState(() => (typeof window !== 'undefined' && Number.isFinite(window.innerWidth) ? window.innerWidth : 1280))
  const layoutWidthRef = useRef(layoutWidth)
  const [sidebarResizing, setSidebarResizing] = useState(false)
  const sidebarDragRef = useRef(null)
  const sidebarSwipeRef = useRef(null)
  const sidebarToggleRef = useRef(null)
  const rootRef = useRef(null)
  const [modeId, setModeId] = useState(initialModeId)
  const modeIdRef = useRef(initialModeId)
  const [approvalPolicy, setApprovalPolicy] = useState(initialApprovalPolicy)
  const approvalPolicyRef = useRef(initialApprovalPolicy)
  const [collabMode, setCollabMode] = useState('default')
  const collabModeRef = useRef('default')
  const [search, setSearch] = useState('')
  const [serverSearchResults, setServerSearchResults] = useState([])
  const [serverSearchSnippets, setServerSearchSnippets] = useState(() => new Map())
  const [serverSearchQuery, setServerSearchQuery] = useState('')
  const [serverSearchLoading, setServerSearchLoading] = useState(false)
  const [serverSearchError, setServerSearchError] = useState('')
  const [searchSort, setSearchSort] = useState('newest')
  const [searchFrom, setSearchFrom] = useState('')
  const [searchTo, setSearchTo] = useState('')
  const [searchJump, setSearchJump] = useState(null)
  const searchEpochRef = useRef(0)
  const searchJumpSeqRef = useRef(0)
  const [busy, setBusy] = useState(false)
  const [pane, setPane] = useState('list')
  const [renameOpen, setRenameOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [logoutOpen, setLogoutOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [cwdOpen, setCwdOpen] = useState(false)
  const [cwdDialogId, setCwdDialogId] = useState(null)
  const [cwdInitial, setCwdInitial] = useState('')
  const [cwdSaving, setCwdSaving] = useState(false)
  const [cwdError, setCwdError] = useState('')
  const [copiedResponseKey, setCopiedResponseKey] = useState(null)
  const [copyNotice, setCopyNotice] = useState('')
  const copyTimerRef = useRef(null)
  const copyNoticeTimerRef = useRef(null)
  const copyRequestEpochRef = useRef(0)
  const copyNoticeEpochRef = useRef(0)
  const copyMountedRef = useRef(true)
  const accountMessageRef = useRef(null)
  const cwdNotifySeqRef = useRef(0)
  const cwdNotifyRef = useRef({ threadId: null, cwd: '' })
  const [threadActionBusy, setThreadActionBusy] = useState(false)
  const [forkingResponse, setForkingResponse] = useState(null)
  const forkingResponseRef = useRef(null)
  const draftRef = useRef('')
  const draftKeyRef = useRef(NEW_DRAFT_KEY)
  const threadDraftsRef = useRef(new Map())
  const [attachments, setAttachments] = useState([])
  const attachmentsRef = useRef([])
  const attachmentDraftsRef = useRef(new Map())
  const [uploadingAttachment, setUploadingAttachment] = useState(false)
  const [dragActive, setDragActive] = useState(false)
  const fileInputRef = useRef(null)
  const promptHistoriesRef = useRef(new Map())
  const promptNavRef = useRef({ index: null, draft: '' })
  const forgottenDraftIdsRef = useRef(new Set())
  const newSelectionRef = useRef(0)
  const newCwdRef = useRef(initialNewCwd)
  const newCwdInputRef = useRef(null)
  const newCwdDirectory = useDirectoryPickerFlow({
    renderFactorySlot,
    inputRef: newCwdInputRef,
    fallbackTitle: '选择新对话的工作目录',
    onPicked: (value) => {
      setNewCwd(value)
      newCwdRef.current = value
    },
  })
  useEffect(() => {
    if (!settingsOpen) newCwdDirectory.dismiss()
  }, [settingsOpen, newCwdDirectory.dismiss])
  const scrollRef = useRef(null)
  const followPresentRef = useRef(true)
  const lastScrollTopRef = useRef(0)
  const textareaRef = useRef(null)
  const searchInputRef = useRef(null)
  const searchFromRef = useRef(null)
  const forceScrollRef = useRef(true)
  const eventHandlerRef = useRef(null)
  const pinFocusRequestRef = useRef(null)
  const messageTimesRef = useRef(null)
  if (messageTimesRef.current === null) messageTimesRef.current = loadStoredMessageTimes()
  const turnModelsRef = useRef(null)
  if (turnModelsRef.current === null) turnModelsRef.current = loadStoredTurnModels()
  const activeTurnIdsRef = useRef(new Map())
  const activeTurnRevisionsRef = useRef(new Map())
  const activeModelsRef = useRef(new Map())
  const activeModelConnectionEpochRef = useRef(0)
  const [, setTurnModelsVersion] = useState(0)
  const [, setActiveModelsVersion] = useState(0)
  const liveThreadStatusesRef = useRef(new Map())
  const submittingThreadIdsRef = useRef(new Set())
  const [threadActivityVersion, setThreadActivityVersion] = useState(0)
  const initialUsageRef = useRef(null)
  if (initialUsageRef.current === null) {
    initialUsageRef.current = loadStoredUsageLimit() || { accountId: null, warning: null }
  }
  const [usageLimitWarning, setUsageLimitWarning] = useState(initialUsageRef.current.warning)
  const usageLimitWarningRef = useRef(initialUsageRef.current.warning)
  const usageAccountIdRef = useRef(initialUsageRef.current.accountId)
  const usageRevisionRef = useRef(0)
  const usageConnectionEpochRef = useRef(0)
  const usageRequestRef = useRef(null)
  const usageRefreshTimerRef = useRef(null)
  const usageMountedRef = useRef(true)
  const usageRefreshRef = useRef(() => {})
  const accountConnectionRef = useRef(null)
  const codexAccount = useCodexAccount()
  accountConnectionRef.current = codexAccount.connectionChanged
  const searchQuery = search.trim()
  const clearSearch = () => {
    setSearch('')
    setSearchFrom('')
    setSearchTo('')
    const input = searchInputRef.current
    if (input && typeof input.focus === 'function') input.focus()
  }

  const handleSearchSortChange = (id) => {
    setSearchSort(validSearchSort(id))
  }

  const clearSearchDates = () => {
    setSearchFrom('')
    setSearchTo('')
    const input = searchFromRef.current
    if (input && typeof input.focus === 'function') input.focus()
  }

  const saveUsageLimitState = () => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(USAGE_LIMIT_STORAGE_KEY, JSON.stringify({
          accountId: usageAccountIdRef.current,
          warning: usageLimitWarningRef.current,
        }))
      }
    } catch { /* 浏览器存储不可用时仍保留当前标签页告警 */ }
  }

  const setUsageLimitState = (warning, forceRevision = false) => {
    if (forceRevision || JSON.stringify(warning) !== JSON.stringify(usageLimitWarningRef.current)) {
      usageRevisionRef.current += 1
    }
    usageLimitWarningRef.current = warning
    setUsageLimitWarning(warning)
    saveUsageLimitState()
  }

  const syncUsageLimitFromStorage = () => {
    const stored = loadStoredUsageLimit()
    if (!stored) return
    if (usageAccountIdRef.current && stored.accountId !== usageAccountIdRef.current) return
    usageAccountIdRef.current = stored.accountId
    usageRevisionRef.current += 1
    usageLimitWarningRef.current = stored.warning
    setUsageLimitWarning(stored.warning)
  }

  const applyUsageLimitsResult = (result) => {
    const rec = asRecord(result)
    if (!rec) return
    const previousAccountId = usageAccountIdRef.current
    const next = applyUsageLimitsSnapshot({
      accountId: previousAccountId,
      warning: usageLimitWarningRef.current,
    }, rec)
    const accountChanged = next.accountId !== previousAccountId
    usageAccountIdRef.current = next.accountId
    setUsageLimitState(next.warning, accountChanged)
  }

  const scheduleUsageLimitsRefresh = (delay = USAGE_LIMIT_REFRESH_MS) => {
    if (usageRefreshTimerRef.current !== null) {
      clearTimeout(usageRefreshTimerRef.current)
      usageRefreshTimerRef.current = null
    }
    if (!usageMountedRef.current) return
    const current = statusRef.current
    if (!current || !current.connected) return
    const scheduledEpoch = usageConnectionEpochRef.current
    usageRefreshTimerRef.current = setTimeout(() => {
      usageRefreshTimerRef.current = null
      if (!usageMountedRef.current || scheduledEpoch !== usageConnectionEpochRef.current) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        scheduleUsageLimitsRefresh()
        return
      }
      void refreshUsageLimits()
    }, delay)
  }

  const refreshUsageLimits = () => {
    const current = statusRef.current
    if (!usageMountedRef.current || !current || !current.connected) return Promise.resolve()
    const existingRequest = usageRequestRef.current
    if (existingRequest && existingRequest.epoch === usageConnectionEpochRef.current) return existingRequest.promise
    if (usageRefreshTimerRef.current !== null) {
      clearTimeout(usageRefreshTimerRef.current)
      usageRefreshTimerRef.current = null
    }
    const request = { epoch: usageConnectionEpochRef.current, revision: usageRevisionRef.current, promise: null }
    usageRequestRef.current = request
    let superseded = false
    request.promise = rpc('account/rateLimits/read', { excludeResetCreditDetails: true })
      .then((result) => {
        if (!usageMountedRef.current || usageRequestRef.current !== request) return
        if (request.epoch !== usageConnectionEpochRef.current) return
        superseded = request.revision !== usageRevisionRef.current
        if (!superseded) applyUsageLimitsResult(result)
      })
      .catch(() => {
        // 用量查询失败不打断聊天，也不清除已知告警；期间若有新变化，失败后立即复查。
        if (!usageMountedRef.current || usageRequestRef.current !== request) return
        superseded = request.revision !== usageRevisionRef.current || request.epoch !== usageConnectionEpochRef.current
      })
      .finally(() => {
        if (!usageMountedRef.current || usageRequestRef.current !== request) return
        usageRequestRef.current = null
        if (request.epoch !== usageConnectionEpochRef.current) return
        scheduleUsageLimitsRefresh(superseded ? 0 : USAGE_LIMIT_REFRESH_MS)
      })
    return request.promise
  }

  const observeUsageLimitError = (error) => {
    const verdict = classifyUsageLimitError(error)
    if (verdict.exhausted) {
      setUsageLimitState(usageLimitWarningRef.current || { limitName: '', resetsAt: null }, true)
    }
    if (verdict.refresh) void refreshUsageLimits()
    return verdict.exhausted
  }

  usageRefreshRef.current = refreshUsageLimits

  const resetPromptHistoryNavigation = () => {
    promptNavRef.current = { index: null, draft: '' }
  }

  const currentPromptHistoryEntry = () => {
    const id = selectedIdRef.current
    if (typeof id !== 'string' || id === '') return null
    return promptHistoriesRef.current.get(id) || null
  }

  const setThreadPromptHistory = (thread) => {
    if (!thread || typeof thread.id !== 'string' || thread.id === '') return
    promptHistoriesRef.current.set(thread.id, promptHistoryEntryFromThread(thread))
    if (selectedIdRef.current === thread.id) resetPromptHistoryNavigation()
  }

  const rememberThreadPromptHistory = (threadId, item) => {
    if (typeof threadId !== 'string' || threadId === '' || removedThreadIdsRef.current.has(threadId)) return false
    if (!item || item.type !== 'userMessage' || promptTextOfItem(item) === '') return false
    let entry = promptHistoriesRef.current.get(threadId)
    if (!entry) {
      entry = { prompts: [], indexes: new Map() }
      promptHistoriesRef.current.set(threadId, entry)
    }
    return addPromptHistoryItem(entry, item)
  }

  const forgetThreadPromptHistory = (threadId) => {
    if (typeof threadId !== 'string' || threadId === '') return
    promptHistoriesRef.current.delete(threadId)
    if (selectedIdRef.current === threadId) resetPromptHistoryNavigation()
  }

  const setComposerAttachments = (next) => {
    const value = Array.isArray(next) ? next : []
    attachmentsRef.current = value
    setAttachments(value)
  }

  const notifyAttachmentMediaLayout = (defer) => {
    const el = scrollRef.current
    if (!el || typeof el.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') return
    const dispatch = () => {
      try { el.dispatchEvent(new CustomEvent('cdx-media-load')) } catch { /* 滚动区已卸载或事件不可用 */ }
    }
    if (defer && typeof requestAnimationFrame === 'function') requestAnimationFrame(dispatch)
    else dispatch()
  }

  const restoreAttachmentsForKey = (key, previous) => {
    if (!Array.isArray(previous) || previous.length === 0) return
    if (key !== NEW_DRAFT_KEY && forgottenDraftIdsRef.current.has(key)) return
    if (draftKeyRef.current === key) {
      setComposerAttachments(mergeAttachments(previous, attachmentsRef.current))
    } else {
      const saved = attachmentDraftsRef.current.get(key) || []
      attachmentDraftsRef.current.set(key, mergeAttachments(previous, saved))
    }
  }

  const storeDraft = (key, value) => {
    if (key !== NEW_DRAFT_KEY && (typeof key !== 'string' || key === '')) return
    const next = typeof value === 'string' ? value : ''
    if (next === '') threadDraftsRef.current.delete(key)
    else threadDraftsRef.current.set(key, next)
    if (draftKeyRef.current === key) {
      draftRef.current = next
      setDraft(next)
    }
  }

  const switchDraftKey = (key) => {
    resetPromptHistoryNavigation()
    const nextKey = key === NEW_DRAFT_KEY || (typeof key === 'string' && key !== '') ? key : NEW_DRAFT_KEY
    if (typeof nextKey === 'string') forgottenDraftIdsRef.current.delete(nextKey)
    const currentKey = draftKeyRef.current
    const currentValue = draftRef.current
    if (currentValue === '') threadDraftsRef.current.delete(currentKey)
    else threadDraftsRef.current.set(currentKey, currentValue)
    if (attachmentsRef.current.length === 0) attachmentDraftsRef.current.delete(currentKey)
    else attachmentDraftsRef.current.set(currentKey, attachmentsRef.current)
    draftKeyRef.current = nextKey
    const nextValue = threadDraftsRef.current.get(nextKey) || ''
    draftRef.current = nextValue
    setDraft(nextValue)
    setComposerAttachments(attachmentDraftsRef.current.get(nextKey) || [])
  }

  const forgetThreadDraft = (id) => {
    if (typeof id !== 'string' || id === '') return
    forgottenDraftIdsRef.current.add(id)
    threadDraftsRef.current.delete(id)
    attachmentDraftsRef.current.delete(id)
    if (draftKeyRef.current === id) {
      draftKeyRef.current = NEW_DRAFT_KEY
      const nextValue = threadDraftsRef.current.get(NEW_DRAFT_KEY) || ''
      draftRef.current = nextValue
      setDraft(nextValue)
      setComposerAttachments(attachmentDraftsRef.current.get(NEW_DRAFT_KEY) || [])
      resetPromptHistoryNavigation()
    }
  }

  const showPromptHistoryValue = (value) => {
    storeDraft(draftKeyRef.current, value)
    setTimeout(() => {
      const el = textareaRef.current
      if (!el || el.value !== value) return
      if (typeof el.setSelectionRange === 'function') el.setSelectionRange(value.length, value.length)
    }, 0)
  }

  const navigatePromptHistory = (event) => {
    const native = event.nativeEvent
    if ((native && native.isComposing) || event.isComposing) return false
    if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false
    const key = event.key
    if (key !== 'ArrowUp' && key !== 'ArrowDown') return false
    const entry = currentPromptHistoryEntry()
    const prompts = entry && Array.isArray(entry.prompts) ? entry.prompts : []
    if (prompts.length === 0) {
      resetPromptHistoryNavigation()
      return false
    }
    const el = textareaRef.current
    const value = el && typeof el.value === 'string' ? el.value : draftRef.current
    let caretOnFirstLine = false
    if (promptNavRef.current.index === null) {
      const start = el && Number.isInteger(el.selectionStart) ? el.selectionStart : value.length
      const end = el && Number.isInteger(el.selectionEnd) ? el.selectionEnd : start
      caretOnFirstLine = start === end && !value.slice(0, start).includes('\n')
    }
    const result = promptHistoryStep(entry, promptNavRef.current, key, { caretOnFirstLine, value })
    if (!result.handled) return false
    promptNavRef.current = result.nav
    event.preventDefault()
    showPromptHistoryValue(result.value)
    return true
  }

  useEffect(() => { activeThreadRef.current = activeThread }, [activeThread])
  useEffect(() => { selectedIdRef.current = selectedId }, [selectedId])
  useEffect(() => { workspaceCwdRef.current = workspaceCwd }, [workspaceCwd])
  useEffect(() => { selectedModelRef.current = selectedModel }, [selectedModel])
  useEffect(() => { selectedEffortRef.current = selectedEffort }, [selectedEffort])
  useEffect(() => { selectedServiceTierRef.current = selectedServiceTier }, [selectedServiceTier])
  useEffect(() => { selectedSummaryRef.current = selectedSummary }, [selectedSummary])
  useEffect(() => { selectedPersonalityRef.current = selectedPersonality }, [selectedPersonality])
  useEffect(() => { modeIdRef.current = modeId }, [modeId])
  useEffect(() => { approvalPolicyRef.current = approvalPolicy }, [approvalPolicy])
  useEffect(() => { collabModeRef.current = collabMode }, [collabMode])
  useEffect(() => { modelsRef.current = models }, [models])
  useEffect(() => { sidebarPreferredWidthRef.current = sidebarPreferredWidth }, [sidebarPreferredWidth])
  useEffect(() => {
    if (!isSelectedModelUnavailable(catalogLoaded, models, selectedModel)) {
      setAlert((current) => current.startsWith(MODEL_UNAVAILABLE_ALERT_PREFIX) ? '' : current)
    }
  }, [catalogLoaded, models, selectedModel])
  useEffect(() => {
    const measureLayout = () => {
      const root = rootRef.current
      const rect = root && typeof root.getBoundingClientRect === 'function' ? root.getBoundingClientRect() : null
      const measured = rect && Number.isFinite(rect.width) && rect.width > 0 ? rect.width : window.innerWidth
      const nextLayout = Math.round(measured)
      layoutWidthRef.current = nextLayout
      setLayoutWidth(nextLayout)
      setViewportWidth(window.innerWidth)
      if (window.innerWidth <= SIDEBAR_MOBILE_MAX_WIDTH && sidebarDragRef.current) {
        sidebarDragRef.current = null
        setSidebarResizing(false)
        saveSidebarPreferredWidth(sidebarStorageObject(), sidebarPreferredWidthRef.current)
      }
    }
    measureLayout()
    window.addEventListener('resize', measureLayout)
    let observer = null
    if (typeof ResizeObserver === 'function' && rootRef.current) {
      observer = new ResizeObserver(measureLayout)
      observer.observe(rootRef.current)
    }
    return () => {
      window.removeEventListener('resize', measureLayout)
      if (observer) observer.disconnect()
    }
  }, [])
  useEffect(() => {
    if (pane !== 'chat' || viewportWidth > SIDEBAR_MOBILE_MAX_WIDTH) {
      const swipe = sidebarSwipeRef.current
      sidebarSwipeRef.current = null
      if (swipe && typeof swipe.detachFallback === 'function') swipe.detachFallback()
    }
  }, [pane, viewportWidth])
  useEffect(() => () => {
    const swipe = sidebarSwipeRef.current
    sidebarSwipeRef.current = null
    if (swipe && typeof swipe.detachFallback === 'function') swipe.detachFallback()
  }, [])
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
    const cancelInterruptedGestures = () => {
      if (sidebarDragRef.current) {
        sidebarDragRef.current = null
        setSidebarResizing(false)
        saveSidebarPreferredWidth(sidebarStorageObject(), sidebarPreferredWidthRef.current)
      }
      const swipe = sidebarSwipeRef.current
      if (swipe) {
        sidebarSwipeRef.current = null
        if (typeof swipe.detachFallback === 'function') swipe.detachFallback()
      }
    }
    window.addEventListener('blur', cancelInterruptedGestures)
    return () => window.removeEventListener('blur', cancelInterruptedGestures)
  }, [])
  useEffect(() => { profilesRef.current = profiles }, [profiles])
  useEffect(() => { collabModesRef.current = collabModes }, [collabModes])
  useEffect(() => { if (pending.length === 0) setPendingCollapsed(false) }, [pending.length])
  useEffect(() => { newCwdRef.current = newCwd }, [newCwd])
  useEffect(() => {
    if (searchQuery === '') {
      setSearchFrom('')
      setSearchTo('')
    }
  }, [searchQuery])
  useEffect(() => {
    const epoch = ++searchEpochRef.current
    const query = searchQuery
    if (query === '') {
      setServerSearchResults([])
      setServerSearchSnippets(new Map())
      setServerSearchQuery('')
      setServerSearchLoading(false)
      setServerSearchError('')
      return undefined
    }
    setServerSearchLoading(true)
    setServerSearchError('')
    const timer = setTimeout(async () => {
      try {
        const sort = validSearchSort(searchSort)
        const sortDirection = sort === 'oldest' ? 'asc' : 'desc'
        const [titleResult, contentResult] = await Promise.all([
          rpc('thread/list', { limit: 100, sortKey: 'updated_at', sortDirection, searchTerm: query }),
          rpc('thread/search', { limit: 100, sortKey: 'updated_at', sortDirection, searchTerm: query }),
        ])
        if (epoch !== searchEpochRef.current) return
        const data = Array.isArray(titleResult && titleResult.data) ? titleResult.data : []
        const removed = removedThreadIdsRef.current
        const byId = new Map()
        for (const thread of data.map(threadSummary)) {
          if (!thread.id || removed.has(thread.id)) continue
          byId.set(thread.id, thread)
        }
        const snippets = new Map()
        for (const match of searchResultMatches(contentResult)) {
          const summary = threadSummary(match.thread)
          if (!summary.id || removed.has(summary.id)) continue
          const previous = byId.get(summary.id)
          if (!previous || (summary.updatedAt || 0) > (previous.updatedAt || 0)) byId.set(summary.id, summary)
          if (match.snippet !== '') snippets.set(summary.id, match.snippet)
        }
        setServerSearchResults([...byId.values()].sort((a, b) => compareSearchThreads(a, b, sort)))
        setServerSearchSnippets(snippets)
        setServerSearchQuery(query)
      } catch (error) {
        if (epoch !== searchEpochRef.current) return
        setServerSearchResults([])
        setServerSearchSnippets(new Map())
        setServerSearchQuery(query)
        setServerSearchError(error instanceof Error ? error.message : String(error))
      } finally {
        if (epoch === searchEpochRef.current) setServerSearchLoading(false)
      }
    }, SEARCH_DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      if (searchEpochRef.current === epoch) searchEpochRef.current += 1
    }
  }, [searchQuery, searchSort])
  useEffect(() => { saveStoredIdList(PINNED_THREADS_STORAGE_KEY, pinnedIds) }, [pinnedIds])
  useEffect(() => { saveStoredWorkspaceCwd(sidebarStorageObject(), workspaceCwd) }, [workspaceCwd])
  useEffect(() => { saveWorkspaceRegistry(sidebarStorageObject(), workspaceRegistry) }, [workspaceRegistry])
  const defaultNewCwdFor = (registry = workspaceRegistryRef.current) => {
    const configured = (statusRef.current && statusRef.current.config && statusRef.current.config.defaultCwd) || ''
    return workspaceDefaultNewCwd(registry, configured)
  }
  useEffect(() => {
    const id = pinFocusRequestRef.current
    if (!id) return
    pinFocusRequestRef.current = null
    const buttons = document.querySelectorAll('button.cdx-thread-pinbtn')
    for (const button of buttons) {
      if (button.getAttribute('data-thread-id') === id) {
        button.focus({ preventScroll: true })
        break
      }
    }
  }, [pinnedIds])
  useEffect(() => { saveStoredIdList(HIDDEN_TOOL_ACTIVITY_STORAGE_KEY, hiddenToolActivityIds) }, [hiddenToolActivityIds])
  useEffect(() => { saveStoredFlag(sidebarStorageObject(), NEW_THREAD_TOOL_ACTIVITY_STORAGE_KEY, newThreadHideToolActivity) }, [newThreadHideToolActivity])
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key === PINNED_THREADS_STORAGE_KEY || event.key === null) setPinnedIds(loadStoredIdList(PINNED_THREADS_STORAGE_KEY))
      if (event.key === HIDDEN_TOOL_ACTIVITY_STORAGE_KEY || event.key === null) setHiddenToolActivityIds(loadStoredIdList(HIDDEN_TOOL_ACTIVITY_STORAGE_KEY))
      if (event.key === NEW_THREAD_TOOL_ACTIVITY_STORAGE_KEY || event.key === null) setNewThreadHideToolActivity(loadStoredFlag(sidebarStorageObject(), NEW_THREAD_TOOL_ACTIVITY_STORAGE_KEY))
      if (event.key === CHAT_PREFS_STORAGE_KEY || event.key === null) chatPrefsRef.current = loadChatPrefs()
      if (event.key === WORKSPACE_STORAGE_KEY || event.key === null) {
        const rawNext = loadStoredWorkspaceCwd(sidebarStorageObject())
        const next = workspaceRegistryHides(workspaceRegistryRef.current, rawNext) ? '' : rawNext
        if (next !== workspaceCwdRef.current) {
          workspaceCwdRef.current = next
          setWorkspaceCwd(next)
          const fallback = next !== '' ? next : defaultNewCwdFor()
          newCwdRef.current = fallback
          setNewCwd(fallback)
        }
      }
      if (event.key === WORKSPACE_REGISTRY_STORAGE_KEY || event.key === null) {
        const previousDefault = workspaceRegistryRef.current.defaultCwd
        const nextRegistry = loadWorkspaceRegistry(sidebarStorageObject())
        workspaceRegistryRef.current = nextRegistry
        setWorkspaceRegistry(nextRegistry)
        const defaultChanged = previousDefault !== nextRegistry.defaultCwd
        if (workspaceRegistryHides(nextRegistry, workspaceCwdRef.current)) {
          workspaceCwdRef.current = ''
          setWorkspaceCwd('')
          const fallback = defaultNewCwdFor(nextRegistry)
          newCwdRef.current = fallback
          setNewCwd(fallback)
        } else if (workspaceCwdRef.current === '' && defaultChanged) {
          const fallback = defaultNewCwdFor(nextRegistry)
          newCwdRef.current = fallback
          setNewCwd(fallback)
        }
      }
      if (event.key === USAGE_LIMIT_STORAGE_KEY || event.key === null) syncUsageLimitFromStorage()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  useEffect(() => {
    usageMountedRef.current = true
    const refreshWhenVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      void usageRefreshRef.current()
    }
    window.addEventListener('focus', refreshWhenVisible)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    return () => {
      window.removeEventListener('focus', refreshWhenVisible)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
      usageMountedRef.current = false
      if (usageRefreshTimerRef.current !== null) {
        clearTimeout(usageRefreshTimerRef.current)
        usageRefreshTimerRef.current = null
      }
    }
  }, [])
  useEffect(() => {
    copyMountedRef.current = true
    return () => {
      copyMountedRef.current = false
      if (copyTimerRef.current) { clearTimeout(copyTimerRef.current); copyTimerRef.current = null }
      if (copyNoticeTimerRef.current) { clearTimeout(copyNoticeTimerRef.current); copyNoticeTimerRef.current = null }
    }
  }, [])
  useEffect(() => {
    if (!activeThread) return
    if (!recordThreadTurnModels(activeThread, turnModelsRef.current)) return
    saveStoredTurnModels(turnModelsRef.current)
    setTurnModelsVersion((value) => value + 1)
  }, [activeThread])
  useEffect(() => {
    if (!settingsOpen || !codexAccount.state.message) return
    const node = accountMessageRef.current
    if (!node || typeof node.scrollIntoView !== 'function') return
    try { node.scrollIntoView({ block: 'nearest' }) } catch { /* 忽略滚动失败 */ }
  }, [settingsOpen, codexAccount.state.message])

  const applyThreadResult = useCallback((result) => {
    const rec = asRecord(result)
    if (!rec) return
    const model = typeof rec.model === 'string' && rec.model !== '' ? rec.model : ''
    if (model !== '') {
      selectedModelRef.current = model
      setSelectedModel(model)
      const effort = typeof rec.reasoningEffort === 'string' && rec.reasoningEffort !== ''
        ? rec.reasoningEffort
        : (typeof rec.effort === 'string' && rec.effort !== '' ? rec.effort : '')
      if (effort !== '') {
        selectedEffortRef.current = effort
        setSelectedEffort(effort)
      } else {
        const found = (modelsRef.current || []).find((m) => m && m.id === model)
        const fallback = found && typeof found.defaultReasoningEffort === 'string' ? found.defaultReasoningEffort : ''
        selectedEffortRef.current = fallback
        setSelectedEffort(fallback)
      }
    }
    const threadServiceTier = serviceTierFromThreadResult(rec)
    if (threadServiceTier !== null) {
      selectedServiceTierRef.current = threadServiceTier
      setSelectedServiceTier(threadServiceTier)
    }
    if (model !== '') {
      const foundModel = (modelsRef.current || []).find((m) => m && m.id === model)
      const personalityBase = validPersonality(selectedPersonalityRef.current) || validPersonality(chatPrefsRef.current.personality)
      const nextPersonality = effectivePersonality(personalityBase, foundModel)
      if (nextPersonality !== selectedPersonalityRef.current) {
        selectedPersonalityRef.current = nextPersonality
        setSelectedPersonality(nextPersonality)
      }
    }
    const profileId = permissionIdFromThreadResult(rec)
    if (profileId !== '') {
      modeIdRef.current = profileId
      setModeId(profileId)
    }
    if (typeof rec.approvalPolicy === 'string' && APPROVAL_POLICY_VALUES.has(rec.approvalPolicy)) {
      approvalPolicyRef.current = rec.approvalPolicy
      setApprovalPolicy(rec.approvalPolicy)
    }
    const collab = asRecord(rec.collaborationMode)
    if (collab && (collab.mode === 'plan' || collab.mode === 'default')) {
      collabModeRef.current = collab.mode
      setCollabMode(collab.mode)
    }
  }, [])

  const defaultModelChoice = useCallback(() => {
    const list = Array.isArray(modelsRef.current) ? modelsRef.current : []
    const prefs = chatPrefsRef.current
    if (prefs.model !== '') {
      const found = list.find((m) => m && m.id === prefs.model)
      let effort = prefs.effort
      let serviceTier = prefs.serviceTier
      let personality = validPersonality(prefs.personality)
      if (found) {
        const supported = Array.isArray(found.supportedReasoningEfforts) ? found.supportedReasoningEfforts : []
        const ids = supported.map((e) => asRecord(e) && e.reasoningEffort).filter((v) => typeof v === 'string' && v !== '')
        if (ids.length > 0 && !ids.includes(effort)) {
          effort = typeof found.defaultReasoningEffort === 'string' && found.defaultReasoningEffort !== ''
            ? found.defaultReasoningEffort
            : (ids[0] || '')
        }
        serviceTier = effectiveServiceTier(serviceTier, found)
        personality = effectivePersonality(personality, found)
      }
      if (effort !== prefs.effort) updateChatPrefs({ effort })
      if (serviceTier !== prefs.serviceTier) updateChatPrefs({ serviceTier })
      if (personality !== prefs.personality) updateChatPrefs({ personality })
      return { model: prefs.model, effort, serviceTier, personality }
    }
    const preferred = list.find((m) => m && m.isDefault) || list[0] || null
    if (preferred && typeof preferred.id === 'string') {
      const serviceTier = effectiveServiceTier(prefs.serviceTier, preferred)
      const personality = effectivePersonality(prefs.personality, preferred)
      if (serviceTier !== prefs.serviceTier) updateChatPrefs({ serviceTier })
      if (personality !== prefs.personality) updateChatPrefs({ personality })
      return {
        model: preferred.id,
        effort: typeof preferred.defaultReasoningEffort === 'string' ? preferred.defaultReasoningEffort : '',
        serviceTier,
        personality,
      }
    }
    return { model: '', effort: '', serviceTier: validServiceTier(prefs.serviceTier), personality: validPersonality(prefs.personality) }
  }, [])

  const defaultModeChoice = useCallback(() => {
    const list = Array.isArray(profilesRef.current) ? profilesRef.current : []
    const allowed = list.filter((p) => p && typeof p.id === 'string' && p.allowed !== false)
    if (allowed.length > 0) {
      const prefs = chatPrefsRef.current
      if (prefs.mode !== '' && allowed.some((p) => p.id === prefs.mode)) {
        return { mode: prefs.mode, approval: approvalPolicyForMode(prefs.mode) }
      }
      const workspace = allowed.find((p) => p.id === DEFAULT_MODE_ID)
      const chosen = workspace || allowed.find((p) => p.id === ':workspace') || allowed.find((p) => p.id === ':read-only') || allowed[0]
      return { mode: chosen.id, approval: approvalPolicyForMode(chosen.id) }
    }
    return { mode: DEFAULT_MODE_ID, approval: DEFAULT_APPROVAL_POLICY }
  }, [])

  const loadModels = useCallback(async () => {
    const epoch = ++catalogLoadEpochRef.current
    setCatalogStatus({ phase: 'loading', message: '' })
    let results
    try {
      results = await Promise.allSettled([
        fetchModelCatalog((params) => rpc('model/list', params)),
        rpc('permissionProfile/list', {}),
        rpc('collaborationMode/list', {}),
      ])
    } catch {
      if (catalogLoadEpochRef.current === epoch) setCatalogStatus({ phase: 'error', message: '模型目录请求未完成' })
      return
    }
    if (catalogLoadEpochRef.current !== epoch) return
    const [modelResult, profileResult, collabResult] = results
    if (modelResult.status === 'fulfilled') {
      const data = modelResult.value
      modelsRef.current = data
      setModels(data)
      if (data.length > 0) {
        const selected = selectedModelRef.current
        const preferredModel = data.find((m) => m && m.isDefault) || data[0] || null
        if (selected === '') {
          const preferred = preferredModel
          if (preferred && typeof preferred.id === 'string') {
            selectedModelRef.current = preferred.id
            setSelectedModel(preferred.id)
            const effort = typeof preferred.defaultReasoningEffort === 'string' ? preferred.defaultReasoningEffort : ''
            if (effort !== '') {
              selectedEffortRef.current = effort
              setSelectedEffort(effort)
            }
          }
        } else {
          const found = data.find((m) => m && m.id === selected)
          if (found && Array.isArray(found.supportedReasoningEfforts)) {
            const ids = found.supportedReasoningEfforts.map((e) => asRecord(e) && e.reasoningEffort).filter((v) => typeof v === 'string' && v !== '')
            const previousEffort = selectedEffortRef.current
            if (ids.length > 0 && !ids.includes(previousEffort)) {
              const nextEffort = typeof found.defaultReasoningEffort === 'string' && found.defaultReasoningEffort !== ''
                ? found.defaultReasoningEffort
                : (ids[0] || '')
              selectedEffortRef.current = nextEffort
              setSelectedEffort(nextEffort)
              if (chatPrefsRef.current.model === selected && chatPrefsRef.current.effort === previousEffort) updateChatPrefs({ effort: nextEffort })
            }
          }
        }
        const activeModelId = selectedModelRef.current
        const activeModel = activeModelId !== '' ? data.find((m) => m && m.id === activeModelId) : null
        if (activeModel) {
          const previousTier = selectedServiceTierRef.current
          const nextTier = effectiveServiceTier(previousTier, activeModel)
          if (nextTier !== previousTier) {
            selectedServiceTierRef.current = nextTier
            setSelectedServiceTier(nextTier)
            if ((chatPrefsRef.current.model === activeModelId || chatPrefsRef.current.model === '') && chatPrefsRef.current.serviceTier === previousTier) updateChatPrefs({ serviceTier: nextTier })
          }
          const previousPersonality = selectedPersonalityRef.current
          const personalityBase = validPersonality(previousPersonality) || validPersonality(chatPrefsRef.current.personality)
          const nextPersonality = effectivePersonality(personalityBase, activeModel)
          if (nextPersonality !== previousPersonality) {
            selectedPersonalityRef.current = nextPersonality
            setSelectedPersonality(nextPersonality)
            const savedModelMatches = chatPrefsRef.current.model === activeModelId
              || (chatPrefsRef.current.model === '' && preferredModel !== null && preferredModel.id === activeModelId)
            if (savedModelMatches && chatPrefsRef.current.personality === previousPersonality) updateChatPrefs({ personality: nextPersonality })
          }
        }
      }
      catalogLoadedRef.current = true
      setCatalogLoaded(true)
      setCatalogStatus({ phase: 'idle', message: '' })
    } else {
      setCatalogStatus({ phase: 'error', message: catalogErrorSummary(modelResult.reason) })
    }
    if (profileResult.status === 'fulfilled') {
      const value = profileResult.value
      const data = Array.isArray(value && value.data) ? value.data : []
      profilesRef.current = data
      setProfiles(data)
      const allowed = data.filter((p) => p && typeof p.id === 'string' && p.allowed !== false)
      if (allowed.length > 0 && !allowed.some((p) => p.id === modeIdRef.current)) {
        const workspace = allowed.find((p) => p.id === DEFAULT_MODE_ID)
        const chosen = workspace || allowed.find((p) => p.id === ':read-only') || allowed[0]
        modeIdRef.current = chosen.id
        setModeId(chosen.id)
        const approval = approvalPolicyForMode(chosen.id)
        approvalPolicyRef.current = approval
        setApprovalPolicy(approval)
        if (chatPrefsRef.current.mode !== '' && !allowed.some((p) => p.id === chatPrefsRef.current.mode)) updateChatPrefs({ mode: chosen.id })
      }
    }
    if (collabResult.status === 'fulfilled') {
      const value = collabResult.value
      const data = Array.isArray(value && value.data) ? value.data : []
      collabModesRef.current = data
      setCollabModes(data)
    }
  }, [])

  const loadThreads = useCallback(async () => {
    const epoch = ++threadListEpochRef.current
    threadListReadyEpochRef.current = -1
    threadNextCursorRef.current = null
    seenThreadCursorsRef.current = new Set()
    removedThreadIdsRef.current = new Set()
    setThreadNextCursor(null)
    setThreadsLoadingMore(false)
    setLoadMoreError('')
    try {
      const result = await rpc('thread/list', { limit: 100, sortKey: 'updated_at' })
      if (epoch !== threadListEpochRef.current) return
      const removed = removedThreadIdsRef.current
      const liveStatuses = liveThreadStatusesRef.current
      const data = (Array.isArray(result && result.data) ? result.data : [])
        .map((raw) => {
          const summary = threadSummary(raw)
          return applyThreadLiveStatus(summary, liveStatuses.get(summary.id))
        })
        .filter((thread) => thread.id && !removed.has(thread.id))
      const byId = new Map(data.map((thread) => [thread.id, thread]))
      const localSummaries = localThreadSummariesRef.current
      for (const [id, summary] of localSummaries) {
        if (removed.has(id) || byId.has(id)) continue
        byId.set(id, applyThreadLiveStatus(summary, liveStatuses.get(id)))
      }
      localSummaries.clear()
      threadListReadyEpochRef.current = epoch
      pinnedLookupEpochRef.current = epoch
      pinnedLookupAttemptedRef.current = new Set()
      setThreads([...byId.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)))
      setThreadListLoaded(true)
      const nextCursor = result && typeof result.nextCursor === 'string' && result.nextCursor !== '' ? result.nextCursor : null
      threadNextCursorRef.current = nextCursor
      setThreadNextCursor(nextCursor)
      setListError('')
    } catch (error) {
      if (epoch !== threadListEpochRef.current) return
      setListError(error instanceof Error ? error.message : String(error))
    }
  }, [])

  const loadMoreThreads = useCallback(async () => {
    const cursor = threadNextCursorRef.current
    if (!cursor || threadsLoadingMore) return
    const epoch = threadListEpochRef.current
    setThreadsLoadingMore(true)
    setLoadMoreError('')
    try {
      const result = await rpc('thread/list', { limit: 100, sortKey: 'updated_at', cursor })
      if (epoch !== threadListEpochRef.current) return
      const removed = removedThreadIdsRef.current
      const liveStatuses = liveThreadStatusesRef.current
      const data = Array.isArray(result && result.data) ? result.data : []
      setThreads((prev) => {
        const byId = new Map(prev.map((thread) => [thread.id, thread]))
        for (const raw of data) {
          const rawSummary = threadSummary(raw)
          const summary = applyThreadLiveStatus(rawSummary, liveStatuses.get(rawSummary.id))
          if (!summary.id || byId.has(summary.id) || removed.has(summary.id)) continue
          byId.set(summary.id, summary)
        }
        return [...byId.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      })
      const seen = seenThreadCursorsRef.current
      seen.add(cursor)
      const candidate = result && typeof result.nextCursor === 'string' && result.nextCursor !== '' ? result.nextCursor : null
      const nextCursor = candidate && candidate !== cursor && !seen.has(candidate) ? candidate : null
      threadNextCursorRef.current = nextCursor
      setThreadNextCursor(nextCursor)
    } catch (error) {
      if (epoch !== threadListEpochRef.current) return
      setLoadMoreError(error instanceof Error ? error.message : String(error))
    } finally {
      if (epoch === threadListEpochRef.current) setThreadsLoadingMore(false)
    }
  }, [threadsLoadingMore])

  useEffect(() => {
    if (!threadListLoaded) return
    const epoch = threadListEpochRef.current
    if (threadListReadyEpochRef.current !== epoch) return
    if (!(statusRef.current && statusRef.current.connected)) return
    if (pinnedLookupEpochRef.current !== epoch) {
      pinnedLookupEpochRef.current = epoch
      pinnedLookupAttemptedRef.current = new Set()
    }
    const attempted = pinnedLookupAttemptedRef.current
    const pinnedSet = new Set(pinnedIds)
    for (const id of attempted) {
      if (!pinnedSet.has(id)) attempted.delete(id)
    }
    const batches = pinnedThreadLookupBatches(pinnedIds, threads.map((thread) => thread.id), [...attempted, ...removedThreadIdsRef.current])
    if (batches.length === 0) return
    for (const batch of batches) {
      for (const id of batch) attempted.add(id)
    }
    const requested = new Set(batches.flat())
    void (async () => {
      try {
        const results = await Promise.allSettled(batches.map((batch) => rpc('thread/list', {
          limit: 100,
          sortKey: 'updated_at',
          includedThreadIds: batch,
        })))
        if (epoch !== threadListEpochRef.current) return
        const summaries = new Map()
        for (const result of results) {
          if (result.status !== 'fulfilled') continue
          const data = Array.isArray(result.value && result.value.data) ? result.value.data : []
          for (const raw of data) {
            const summary = threadSummary(raw)
            if (!summary.id || !requested.has(summary.id) || removedThreadIdsRef.current.has(summary.id) || summaries.has(summary.id)) continue
            summaries.set(summary.id, summary)
          }
        }
        if (summaries.size === 0) return
        const liveStatuses = liveThreadStatusesRef.current
        setThreads((prev) => {
          const byId = new Map(prev.map((thread) => [thread.id, thread]))
          let changed = false
          for (const summary of summaries.values()) {
            if (byId.has(summary.id)) continue
            byId.set(summary.id, applyThreadLiveStatus(summary, liveStatuses.get(summary.id)))
            changed = true
          }
          if (!changed) return prev
          return [...byId.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        })
      } catch { /* 补载旧置顶会话失败时保留已加载列表，手动刷新或重新连接后可重试 */ }
    })()
  }, [pinnedIds, threads, threadListLoaded])

  const loadArchivedThreads = useCallback(async () => {
    const epoch = ++archivedEpochRef.current
    archivedNextCursorRef.current = null
    archivedSeenCursorsRef.current = new Set()
    setArchivedNextCursor(null)
    setArchivedLoadingMore(false)
    setArchivedLoadMoreError('')
    setArchivedLoading(true)
    setArchivedError('')
    try {
      const result = await rpc('thread/list', { limit: 100, sortKey: 'updated_at', archived: true })
      if (epoch !== archivedEpochRef.current) return
      const byId = new Map()
      for (const raw of Array.isArray(result && result.data) ? result.data : []) {
        const summary = threadSummary(raw)
        if (!summary.id || byId.has(summary.id)) continue
        byId.set(summary.id, summary)
      }
      setArchivedThreads([...byId.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)))
      const next = result && typeof result.nextCursor === 'string' && result.nextCursor !== '' ? result.nextCursor : null
      archivedNextCursorRef.current = next
      setArchivedNextCursor(next)
    } catch (error) {
      if (epoch !== archivedEpochRef.current) return
      setArchivedError(`加载已归档对话失败：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      if (epoch === archivedEpochRef.current) setArchivedLoading(false)
    }
  }, [])

  const loadMoreArchivedThreads = useCallback(async () => {
    const cursor = archivedNextCursorRef.current
    if (!cursor || archivedLoadingMore) return
    const epoch = archivedEpochRef.current
    setArchivedLoadingMore(true)
    setArchivedLoadMoreError('')
    try {
      const result = await rpc('thread/list', { limit: 100, sortKey: 'updated_at', archived: true, cursor })
      if (epoch !== archivedEpochRef.current) return
      const data = Array.isArray(result && result.data) ? result.data : []
      setArchivedThreads((prev) => {
        const byId = new Map(prev.map((thread) => [thread.id, thread]))
        for (const raw of data) {
          const summary = threadSummary(raw)
          if (!summary.id || byId.has(summary.id)) continue
          byId.set(summary.id, summary)
        }
        return [...byId.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      })
      const seen = archivedSeenCursorsRef.current
      seen.add(cursor)
      const candidate = result && typeof result.nextCursor === 'string' && result.nextCursor !== '' ? result.nextCursor : null
      const next = candidate && candidate !== cursor && !seen.has(candidate) ? candidate : null
      archivedNextCursorRef.current = next
      setArchivedNextCursor(next)
    } catch (error) {
      if (epoch !== archivedEpochRef.current) return
      setArchivedLoadMoreError(error instanceof Error ? error.message : String(error))
    } finally {
      if (epoch === archivedEpochRef.current) setArchivedLoadingMore(false)
    }
  }, [archivedLoadingMore])

  const toggleArchivedView = () => {
    if (archivedView) {
      setArchivedView(false)
      return
    }
    setArchivedView(true)
    void loadArchivedThreads()
  }

  const refreshThreadSummary = useCallback(async (id) => {
    if (!id) return
    const epoch = threadListEpochRef.current
    try {
      const result = await rpc('thread/read', { threadId: id, includeTurns: false })
      if (epoch !== threadListEpochRef.current) return
      const thread = result && result.thread
      if (!thread || typeof thread.id !== 'string' || thread.id !== id) return
      if (removedThreadIdsRef.current.has(id)) return
      const liveStatus = liveThreadStatusesRef.current.get(id)
      const summaryWithLive = applyThreadLiveStatus(threadSummary(thread), liveStatus)
      if (localThreadSummariesRef.current.has(id)) {
        const previous = localThreadSummariesRef.current.get(id)
        const next = { ...summaryWithLive }
        for (const key of Object.keys(next)) {
          if (next[key] === null || next[key] === undefined || next[key] === '') next[key] = previous[key]
        }
        localThreadSummariesRef.current.set(id, next)
      }
      const threadWithLive = liveStatus === undefined
        ? thread
        : { ...thread, status: liveStatus }
      setThreads((prev) => upsertThreadSummary(prev, threadWithLive))
      setActiveThread((prev) => {
        if (!prev || prev.id !== id) return prev
        const merged = { ...summaryWithLive }
        for (const key of Object.keys(merged)) {
          if (merged[key] === null || merged[key] === undefined || merged[key] === '') merged[key] = prev[key]
        }
        return { ...prev, ...merged }
      })
    } catch { /* 刷新摘要失败保留本地摘要 */ }
  }, [])

  const trackActiveTurn = (threadId, turnId) => {
    const result = setTrackedActiveTurn(activeTurnIdsRef.current, activeTurnRevisionsRef.current, threadId, turnId)
    if (typeof threadId !== 'string' || threadId === '') return result
    const current = activeModelsRef.current.get(threadId)
    if (current && (typeof turnId !== 'string' || turnId === '' || current.turnId !== turnId)) {
      activeModelsRef.current.delete(threadId)
      setActiveModelsVersion((value) => value + 1)
    }
    return result
  }

  const refreshActiveTurnModel = useCallback(async (threadId, turnId, force = false) => {
    if (typeof threadId !== 'string' || threadId === '' || typeof turnId !== 'string' || turnId === '') return
    if (activeTurnIdsRef.current.get(threadId) !== turnId) return
    const key = turnModelKey(threadId, turnId)
    const generation = activeModelConnectionEpochRef.current
    const existing = activeModelsRef.current.get(threadId)
    if (!force && existing && existing.turnId === turnId && existing.generation === generation) return existing.promise
    if (key.length > 1024) {
      const promise = Promise.resolve()
      activeModelsRef.current.set(threadId, { turnId, generation, pending: false, model: '', effort: '', promise })
      setActiveModelsVersion((value) => value + 1)
      return promise
    }
    const record = { turnId, generation, pending: true, model: '', effort: '', promise: null }
    activeModelsRef.current.set(threadId, record)
    setActiveModelsVersion((value) => value + 1)
    record.promise = (async () => {
      try {
        // 浏览器里选中的模型和缓存的线程模型都可能早于本回合；只有同一连接下读回的
        // 快照仍是当前跟踪的 active 回合，才采用其中的服务器模型与推理强度。
        const result = await rpc('thread/read', { threadId, includeTurns: true })
        if (activeModelsRef.current.get(threadId) !== record) return
        if (activeModelConnectionEpochRef.current !== generation) return
        if (activeTurnIdsRef.current.get(threadId) !== turnId) return
        const thread = result && result.thread
        const threadStatus = asRecord(thread && thread.status)
        if (!thread || thread.id !== threadId || !threadStatus || threadStatus.type !== 'active') return
        if (!threadActiveTurnMatches(thread, turnId)) return
        record.model = validTurnModel(thread.model) ? thread.model : ''
        record.effort = typeof thread.reasoningEffort === 'string' ? thread.reasoningEffort.trim().slice(0, 64) : ''
        if (record.model && rememberTurnModel(turnModelsRef.current, threadId, turnId, record.model)) {
          saveStoredTurnModels(turnModelsRef.current)
          setTurnModelsVersion((value) => value + 1)
        }
      } catch { /* 读取失败时记录为空，界面显示模型不可用；打开设置可重试 */ } finally {
        record.pending = false
        if (activeModelsRef.current.get(threadId) === record) {
          if (activeModelConnectionEpochRef.current !== generation || activeTurnIdsRef.current.get(threadId) !== turnId) {
            activeModelsRef.current.delete(threadId)
          }
          setActiveModelsVersion((value) => value + 1)
        }
      }
    })()
    return record.promise
  }, [])

  useEffect(() => {
    if (!settingsOpen) return
    const id = selectedIdRef.current
    if (!id) return
    const turnId = activeTurnIdsRef.current.get(id) || ''
    if (turnId) void refreshActiveTurnModel(id, turnId, true)
  }, [settingsOpen, refreshActiveTurnModel])

  const refreshActive = useCallback(async (id) => {
    if (!id) return
    try {
      const revisionAtRequest = activeTurnRevisionsRef.current.get(id) || 0
      const result = await rpc('thread/read', { threadId: id, includeTurns: true })
      const thread = result && result.thread
      if (!thread || selectedIdRef.current !== id) return
      // 等待期间若有实时回合状态变化，较旧的整线程快照不得回退活跃回合或覆盖实时状态。
      if ((activeTurnRevisionsRef.current.get(id) || 0) !== revisionAtRequest) return
      const normalized = normalizeThread(thread)
      setThreadPromptHistory(normalized)
      const runningTurnId = activeTurnIdOfThread(normalized)
      trackActiveTurn(id, runningTurnId)
      setActiveThread(normalized)
      updatePendingSteers((prev) => prev.filter((p) => p.threadId !== id))
      if (runningTurnId) void refreshActiveTurnModel(id, runningTurnId)
    } catch { /* 刷新失败保留现状 */ }
  }, [refreshActiveTurnModel])

  const applyStatus = useCallback((next) => {
    const previous = statusRef.current
    // SSE 的 status 事件只带桥接状态；保留 /status 返回的 config/plugin 字段。
    const merged = next && next.config === undefined && previous && previous.config
      ? { ...previous, ...next, config: previous.config, plugin: next.plugin ?? previous.plugin }
      : next
    const previousIdentity = previous ? `${Boolean(previous.connected)}:${previous.lastConnectedAt ?? 'null'}` : ''
    const nextIdentity = merged ? `${Boolean(merged.connected)}:${merged.lastConnectedAt ?? 'null'}` : ''
    const connectionChanged = previousIdentity !== nextIdentity
    if (connectionChanged) {
      if (accountConnectionRef.current) accountConnectionRef.current(Boolean(merged && merged.connected))
      activeModelConnectionEpochRef.current += 1
      activeModelsRef.current.clear()
      setActiveModelsVersion((value) => value + 1)
      usageConnectionEpochRef.current += 1
      for (const id of activeTurnIdsRef.current.keys()) {
        bumpTrackedActiveTurnRevision(activeTurnRevisionsRef.current, id)
      }
      activeTurnIdsRef.current.clear()
      liveThreadStatusesRef.current.clear()
      submittingThreadIdsRef.current.clear()
      setThreadActivityVersion((value) => value + 1)
    }
    statusRef.current = merged
    setStatus(merged)
    const isConnected = Boolean(merged && merged.connected)
    if (isConnected && connectionChanged) {
      void loadModels()
      void loadThreads()
      const id = selectedIdRef.current
      if (id) void refreshActive(id)
      void usageRefreshRef.current()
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
      const fallback = workspaceCwdRef.current === '' ? defaultNewCwdFor() : status.config.defaultCwd
      setNewCwd((prev) => (prev === '' ? fallback : prev))
      newCwdRef.current = newCwdRef.current === '' ? fallback : newCwdRef.current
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
      const requests = Array.isArray(payload.requests) ? payload.requests : []
      updatePending(requests)
      if (requests.length > 0) setPendingCollapsed(false)
      return
    }
    if (payload.type === 'server-request' && payload.request) {
      if (pendingRef.current.some((r) => r.requestId === payload.request.requestId)) return
      updatePending((prev) => [...prev, payload.request])
      setPendingCollapsed(false)
      return
    }
    if (payload.type === 'server-request-resolved') {
      updatePending((prev) => prev.filter((r) => r.requestId !== payload.requestId))
      return
    }
    if (payload.type !== 'notification' || typeof payload.method !== 'string') return
    handleNotification(payload.method, asRecord(payload.params) || {})
  }
  eventHandlerRef.current = handleEvent

  const rememberThreadActivityStatus = (threadId, status) => {
    if (typeof threadId !== 'string' || threadId === '') return
    const normalized = normalizeThreadStatus(status)
    const type = threadStatusType(normalized)
    if (type === null || type === '') liveThreadStatusesRef.current.delete(threadId)
    else liveThreadStatusesRef.current.set(threadId, normalized)
    setThreadActivityVersion((value) => value + 1)
  }

  const forgetThreadActivity = (threadId) => {
    if (typeof threadId !== 'string' || threadId === '') return
    const hadLive = liveThreadStatusesRef.current.delete(threadId)
    const hadSubmitting = submittingThreadIdsRef.current.delete(threadId)
    if (hadLive || hadSubmitting) setThreadActivityVersion((value) => value + 1)
  }

  const setThreadSubmitting = (threadId, submitting) => {
    if (typeof threadId !== 'string' || threadId === '') return
    const ids = submittingThreadIdsRef.current
    const had = ids.has(threadId)
    if (submitting === true) ids.add(threadId)
    else ids.delete(threadId)
    if (had !== (submitting === true)) setThreadActivityVersion((value) => value + 1)
  }

  const rememberLocalThread = (raw) => {
    const summary = threadSummary(raw)
    if (summary.id) localThreadSummariesRef.current.set(summary.id, summary)
    return summary
  }

  const upsertThreadSummaryState = (raw) => {
    const summary = threadSummary(raw)
    const liveStatus = liveThreadStatusesRef.current.get(summary.id)
    const rawWithLive = liveStatus === undefined
      ? raw
      : { ...(asRecord(raw) || {}), status: liveStatus }
    setThreads((prev) => upsertThreadSummary(prev, rawWithLive))
  }

  const reconcilePendingSteerItem = (threadId, turnId, item) => {
    if (!item || item.type !== 'userMessage' || typeof item.id !== 'string') return
    if (typeof threadId !== 'string' || typeof turnId !== 'string') return
    const incomingKey = steerContentKey(item.content)
    let echoedId = null
    updatePendingSteers((prev) => {
      const relevant = prev.filter((p) => p.threadId === threadId && p.turnId === turnId)
      if (relevant.length === 0) return prev
      // 两阶段匹配：先按 clientUserMessageId 精确命中，再在尚未见过该回声 id 的 pending 里按输入内容（文本与图片路径）回退。
      let match = relevant.find((p) => p.id === item.id) || null
      if (!match) {
        match = relevant.find((p) => {
          const known = Array.isArray(p.knownUserIds) ? p.knownUserIds : []
          return !known.includes(item.id) && p.inputKey === incomingKey
        }) || null
      }
      let changed = match !== null
      const next = []
      for (const pending of prev) {
        if (pending === match) { echoedId = pending.id; continue }
        if (pending.threadId !== threadId || pending.turnId !== turnId) { next.push(pending); continue }
        const known = Array.isArray(pending.knownUserIds) ? pending.knownUserIds : []
        if (known.includes(item.id)) { next.push(pending); continue }
        changed = true
        next.push({ ...pending, knownUserIds: [...known, item.id] })
      }
      return changed ? next : prev
    })
    if (echoedId !== null) {
      const echoed = echoedSteerIdsRef.current
      if (echoed.size >= 200) {
        const oldest = echoed.values().next().value
        if (oldest !== undefined) echoed.delete(oldest)
      }
      echoed.add(echoedId)
    }
  }

  const handleNotification = (method, params) => {
    const activeId = selectedIdRef.current
    const rememberNotificationTurnModel = (threadId, turn) => {
      if (typeof threadId !== 'string' || threadId === '' || !turn || typeof turn.id !== 'string' || turn.id === '') return false
      if (!rememberTurnModel(turnModelsRef.current, threadId, turn.id, turn.model)) return false
      saveStoredTurnModels(turnModelsRef.current)
      setTurnModelsVersion((value) => value + 1)
      return true
    }
    switch (method) {
      case 'account/rateLimits/updated':
        applyUsageLimitsResult(params)
        if (usageLimitWarningRef.current) void refreshUsageLimits()
        return
      case 'account/login/completed':
        codexAccount.notification('account/login/completed', params)
        return
      case 'account/updated':
        // 套餐变更也走这个事件且不携带账号标识；保留告警直到新的读取确认恢复或切换账号。
        usageRevisionRef.current += 1
        if (params.authMode === null) {
          usageAccountIdRef.current = null
          setUsageLimitState(null)
        }
        void refreshUsageLimits()
        codexAccount.notification('account/updated', params)
        return
      case 'thread/started':
        if (params.thread) {
          rememberLocalThread(params.thread)
          upsertThreadSummaryState(params.thread)
        }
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
        const nextStatus = normalizeThreadStatus(params.status)
        const type = threadStatusType(nextStatus) || null
        if (typeof id === 'string' && id !== '') {
          rememberThreadActivityStatus(id, nextStatus)
          if (type !== 'active') trackActiveTurn(id, '')
          else bumpTrackedActiveTurnRevision(activeTurnRevisionsRef.current, id)
        }
        setThreads((prev) => prev.map((t) => (t.id === id ? { ...t, status: nextStatus } : t)))
        setActiveThread((prev) => (prev && prev.id === id ? { ...prev, status: nextStatus } : prev))
        return
      }
      case 'thread/unarchived': {
        const id = params.threadId
        if (typeof id === 'string' && id !== '') {
          removedThreadIdsRef.current.delete(id)
          setArchivedThreads((prev) => prev.filter((t) => t.id !== id))
        }
        return
      }
      case 'thread/archived':
      case 'thread/deleted': {
        const id = params.threadId
        if (typeof id === 'string' && id !== '') {
          removedThreadIdsRef.current.add(id)
          localThreadSummariesRef.current.delete(id)
          forgetThreadActivity(id)
          forgetThreadPromptHistory(id)
          trackActiveTurn(id, '')
          setThreadLoadError((prev) => (prev && prev.threadId === id ? null : prev))
        }
        setThreads((prev) => prev.filter((t) => t.id !== id))
        setServerSearchResults((prev) => prev.filter((t) => t.id !== id))
        setPinnedIds((prev) => prev.filter((x) => x !== id))
        setHiddenToolActivityIds((prev) => prev.filter((x) => x !== id))
        updatePendingSteers((prev) => prev.filter((p) => p.threadId !== id))
        forgetThreadDraft(id)
        if (id === activeId) {
          selectedIdRef.current = null
          setSelectedId(null)
          setActiveThread(null)
          setThreadLoadError(null)
          setPane('list')
        }
        return
      }
      case 'thread/settings/updated': {
        const settings = asRecord(params.threadSettings) || asRecord(params.settings) || params
        if (typeof params.threadId === 'string' && typeof settings.cwd === 'string' && settings.cwd !== '') {
          const cwd = settings.cwd
          cwdNotifySeqRef.current += 1
          cwdNotifyRef.current = { threadId: params.threadId, cwd }
          setThreads((prev) => prev.map((t) => t.id === params.threadId ? { ...t, cwd } : t))
          if (params.threadId === activeId) {
            setActiveThread((prev) => prev && prev.id === params.threadId ? { ...prev, cwd } : prev)
          }
        }
        return
      }
      case 'turn/started': {
        const startedTurn = asRecord(params.turn)
        const startedThreadId = typeof params.threadId === 'string' && params.threadId !== '' ? params.threadId : ''
        if (startedThreadId !== '') {
          const activeStatus = threadStatusWithType(liveThreadStatusesRef.current.get(startedThreadId), 'active')
          rememberThreadActivityStatus(startedThreadId, activeStatus)
          setThreads((prev) => prev.map((t) => (t.id === startedThreadId ? { ...t, status: activeStatus } : t)))
        }
        if (startedThreadId !== '' && startedTurn && typeof startedTurn.id === 'string' && startedTurn.id !== '') {
          trackActiveTurn(startedThreadId, startedTurn.id)
          rememberNotificationTurnModel(startedThreadId, startedTurn)
          updatePendingSteers((prev) => prev.filter((p) => p.threadId !== startedThreadId || p.turnId === startedTurn.id))
        }
        if (params.threadId !== activeId) return
        if (!params.turn) return
        setActiveThread((prev) => (prev && prev.id === params.threadId ? upsertTurn(prev, params.turn) : prev))
        if (startedTurn && typeof startedTurn.id === 'string' && startedTurn.id !== '') {
          void refreshActiveTurnModel(params.threadId, startedTurn.id)
        }
        return
      }
      case 'turn/completed': {
        if (params.turn) {
          observeUsageLimitError(params.turn.error)
          codexAccount.observeError(params.turn.error)
        }
        if (typeof params.threadId === 'string' && params.threadId !== '') {
          const completedThreadId = params.threadId
          const completedTurnId = params.turn && typeof params.turn.id === 'string' ? params.turn.id : ''
          if (completedTurnId === '' || activeTurnIdsRef.current.get(completedThreadId) === completedTurnId) {
            trackActiveTurn(completedThreadId, '')
          }
          const completedTurnStillActive = activeTurnIdsRef.current.get(completedThreadId) || ''
          const completedStatus = completedTurnStillActive === '' ? 'idle' : 'active'
          rememberThreadActivityStatus(completedThreadId, completedStatus)
          rememberNotificationTurnModel(completedThreadId, params.turn)
          updatePendingSteers((prev) => prev.filter((p) => p.threadId !== completedThreadId || (completedTurnId !== '' && p.turnId !== completedTurnId)))
          const rawCompletedAt = params.turn && typeof params.turn.completedAt === 'number' && Number.isFinite(params.turn.completedAt) ? params.turn.completedAt : null
          const completedAt = rawCompletedAt !== null ? rawCompletedAt : Math.floor(Date.now() / 1000)
          setThreads((prev) => {
            let changed = false
            const next = prev.map((t) => {
              if (t.id !== completedThreadId) return t
              const nextUpdatedAt = completedAt > (t.updatedAt || 0) ? completedAt : t.updatedAt
              if (threadStatusType(t.status) === completedStatus && nextUpdatedAt === t.updatedAt) return t
              changed = true
              return { ...t, status: completedStatus, updatedAt: nextUpdatedAt }
            })
            return changed ? next.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)) : prev
          })
          void refreshThreadSummary(completedThreadId)
        }
        if (params.threadId === activeId && params.turn) {
          setActiveThread((prev) => (prev && prev.id === params.threadId ? upsertTurn(prev, params.turn) : prev))
        }
        return
      }
      case 'item/started': {
        if (params.item) reconcilePendingSteerItem(params.threadId, params.turnId, params.item)
        if (params.threadId !== activeId || !params.turnId || !params.item) return
        const incoming = { ...params.item }
        if (incoming.startedAtMs == null && typeof params.startedAtMs === 'number' && Number.isFinite(params.startedAtMs)) {
          incoming.startedAtMs = params.startedAtMs
        }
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
        if (params.item) reconcilePendingSteerItem(params.threadId, params.turnId, params.item)
        if (params.item) rememberThreadPromptHistory(params.threadId, params.item)
        if (params.threadId !== activeId || !params.turnId || !params.item) return
        const incoming = { ...params.item }
        if (incoming.completedAtMs == null && typeof params.completedAtMs === 'number' && Number.isFinite(params.completedAtMs)) {
          incoming.completedAtMs = params.completedAtMs
        }
        setActiveThread((prev) => {
          if (!prev || prev.id !== params.threadId) return prev
          return mergeItem(prev, params.turnId, incoming, (existing) => {
            const next = { ...incoming }
            const previous = asRecord(existing)
            if (!previous) return next
            for (const field of ['createdAt', 'timestamp', 'startedAt', 'startedAtMs', 'completedAtMs', 'timestampSource']) {
              if (next[field] == null && previous[field] != null) next[field] = previous[field]
            }
            return next
          })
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
        observeUsageLimitError(error || params)
        codexAccount.observeError(error || params)
        setAlert(params.willRetry ? `Codex 出错（正在重试）：${message}` : message)
        return
      }
      default:
        return
    }
  }

  const focusComposer = () => {
    const coarse = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
    if (coarse) return
    setTimeout(() => { if (textareaRef.current) textareaRef.current.focus() }, 0)
  }

  const followActiveThreadWorkspace = (nextCwd, previousCwd = null) => {
    const current = workspaceCwdRef.current
    if (current === '') return false
    const next = typeof nextCwd === 'string' ? nextCwd.trim() : ''
    const nextKey = workspacePathKey(next)
    if (!isUsableWorkspaceCwd(next) || nextKey === '') return false
    if (workspaceRegistryHides(workspaceRegistryRef.current, next)) return false
    if (previousCwd !== null && workspacePathKey(previousCwd) !== workspacePathKey(current)) return false
    if (nextKey === workspacePathKey(current)) return false
    workspaceCwdRef.current = next
    setWorkspaceCwd(next)
    newCwdRef.current = next
    setNewCwd(next)
    return true
  }

  const startNew = () => {
    const workspaceStartCwd = workspaceCwdRef.current
    if (workspaceStartCwd !== '') {
      newCwdRef.current = workspaceStartCwd
      setNewCwd(workspaceStartCwd)
    }
    initialThreadAttemptedRef.current = true
    requestedThreadIdRef.current = null
    replaceThreadLocation(null)
    selectedIdRef.current = null
    setSelectedId(null)
    setArchivedView(false)
    setSearchJump(null)
    setActiveThread(null)
    setThreadLoadError(null)
    setLoadingThread(false)
    setAlert('')
    updatePendingSteers(() => [])
    newSelectionRef.current += 1
    switchDraftKey(NEW_DRAFT_KEY)
    setBusy(false)
    forceScrollRef.current = true
    setPane('chat')
    const modelChoice = defaultModelChoice()
    selectedModelRef.current = modelChoice.model
    setSelectedModel(modelChoice.model)
    selectedEffortRef.current = modelChoice.effort
    setSelectedEffort(modelChoice.effort)
    selectedServiceTierRef.current = modelChoice.serviceTier
    setSelectedServiceTier(modelChoice.serviceTier)
    selectedPersonalityRef.current = modelChoice.personality
    setSelectedPersonality(modelChoice.personality)
    const summaryChoice = validReasoningSummary(chatPrefsRef.current.summary)
    selectedSummaryRef.current = summaryChoice
    setSelectedSummary(summaryChoice)
    const modeChoice = defaultModeChoice()
    modeIdRef.current = modeChoice.mode
    setModeId(modeChoice.mode)
    approvalPolicyRef.current = modeChoice.approval
    setApprovalPolicy(modeChoice.approval)
    collabModeRef.current = 'default'
    setCollabMode('default')
    focusComposer()
  }

  const openThread = async (id, jumpQuery = '') => {
    if (!id || busy) return
    requestedThreadIdRef.current = null
    initialThreadAttemptedRef.current = true
    setArchivedView(false)
    const queryForJump = typeof jumpQuery === 'string' ? jumpQuery.trim() : ''
    if (queryForJump !== '') {
      searchJumpSeqRef.current += 1
      setSearchJump({ threadId: id, query: queryForJump, token: searchJumpSeqRef.current })
    } else {
      setSearchJump(null)
    }
    const returningFromList = pane === 'list'
    setPane('chat')
    if (selectedIdRef.current === id && activeThreadRef.current) {
      if (returningFromList) forceScrollRef.current = true
      const runningTurnId = activeTurnIdOfThread(activeThreadRef.current)
      if (runningTurnId) void refreshActiveTurnModel(id, runningTurnId)
      return
    }
    switchDraftKey(id)
    selectedIdRef.current = id
    setSelectedId(id)
    setLoadingThread(true)
    setActiveThread(null)
    setThreadLoadError(null)
    updatePendingSteers((prev) => prev.filter((p) => p.threadId !== id))
    setAlert('')
    forceScrollRef.current = true
    try {
      const revisionAtResume = activeTurnRevisionsRef.current.get(id) || 0
      const result = await rpc('thread/resume', { threadId: id })
      if (selectedIdRef.current !== id) return
      const thread = result && result.thread
      if (thread) {
        const normalized = normalizeThread(thread)
        setThreadPromptHistory(normalized)
        const runningTurnId = activeTurnIdOfThread(normalized)
        const revisionNow = activeTurnRevisionsRef.current.get(id) || 0
        setActiveThread(normalized)
        applyThreadResult(result)
        upsertThreadSummaryState(thread)
        if (revisionNow === revisionAtResume) {
          trackActiveTurn(id, runningTurnId)
          if (runningTurnId) void refreshActiveTurnModel(id, runningTurnId)
        }
      }
    } catch (error) {
      observeUsageLimitError(error)
      codexAccount.observeError(error)
      if (selectedIdRef.current === id) {
        const message = (error instanceof Error ? error.message : String(error)).trim() || '未知错误'
        setThreadLoadError({ threadId: id, message })
      }
    } finally {
      if (selectedIdRef.current === id) setLoadingThread(false)
    }
  }

  useEffect(() => {
    if (selectedId === null && requestedThreadIdRef.current !== null && !initialThreadAttemptedRef.current) return
    replaceThreadLocation(selectedId)
  }, [selectedId])

  useEffect(() => {
    if (!(status && status.connected) || busy) return
    const requested = requestedThreadIdRef.current
    if (!requested || initialThreadAttemptedRef.current) return
    initialThreadAttemptedRef.current = true
    void openThread(requested)
  }, [status && status.connected, busy])

  const activeTurn = activeThread && Array.isArray(activeThread.turns) && activeThread.turns.length > 0
    ? activeThread.turns[activeThread.turns.length - 1] : null
  const turnRunning = Boolean(activeTurn && activeTurn.status === 'inProgress')

  const stopTurn = async () => {
    const threadId = selectedIdRef.current
    const turnId = activeTurn && activeTurn.id
    if (!threadId || !turnId || forkingResponseRef.current !== null) return
    try {
      await rpc('turn/interrupt', { threadId, turnId }, { source: 'composer_stop_button', connectionId: RPC_CONNECTION_ID })
    } catch (error) {
      setAlert(error instanceof Error ? error.message : String(error))
    }
  }

  const planAvailable = useMemo(() => {
    const list = Array.isArray(collabModes) ? collabModes : []
    return list.some((m) => m && m.mode === 'plan')
  }, [collabModes])

  const uploadAttachmentFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter((file) => file && typeof file.name === 'string')
    if (files.length === 0 || busy || uploadingAttachment || forkingResponse !== null || forkingResponseRef.current !== null) return
    if (attachmentsRef.current.length + files.length > MAX_ATTACHMENT_COUNT) {
      setAlert(`最多添加 ${MAX_ATTACHMENT_COUNT} 个附件。`)
      return
    }
    const empty = files.find((file) => file.size === 0)
    if (empty) {
      setAlert(`附件内容为空：${empty.name}`)
      return
    }
    const oversized = files.find((file) => file.size > MAX_ATTACHMENT_BYTES)
    if (oversized) {
      setAlert(`附件过大：${oversized.name}（上限 10 MiB）`)
      return
    }
    const uploadKey = draftKeyRef.current
    setUploadingAttachment(true)
    setAlert('')
    try {
      for (const file of files) {
        const response = await fetch(`${API}/uploads?name=${encodeURIComponent(file.name)}`, {
          method: 'POST',
          headers: { 'content-type': file.type || 'application/octet-stream' },
          body: file,
          cache: 'no-store',
        })
        let payload = null
        try { payload = await response.json() } catch { /* 下方统一报错 */ }
        if (!response.ok || !payload || payload.ok !== true) {
          const reason = payload && typeof payload.error === 'string' && payload.error !== ''
            ? payload.error
            : `上传失败（${response.status}）`
          throw new Error(reason)
        }
        const attachment = normalizeUploadedAttachment(payload.file)
        if (!attachment) throw new Error('服务端返回的附件信息无效')
        if (uploadKey !== NEW_DRAFT_KEY && forgottenDraftIdsRef.current.has(uploadKey)) continue
        if (draftKeyRef.current === uploadKey) {
          setComposerAttachments(mergeAttachments(attachmentsRef.current, [attachment]))
        } else {
          const saved = attachmentDraftsRef.current.get(uploadKey) || []
          attachmentDraftsRef.current.set(uploadKey, mergeAttachments(saved, [attachment]))
        }
      }
    } catch (error) {
      setAlert(`附件上传失败：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setUploadingAttachment(false)
    }
  }

  const handleAttachmentInput = (event) => {
    const input = event && event.target
    const files = input && input.files ? Array.from(input.files) : []
    if (input) input.value = ''
    if (files.length > 0) void uploadAttachmentFiles(files)
  }

  const attachmentsBlocked = () => busy || uploadingAttachment || forkingResponse !== null || forkingResponseRef.current !== null

  const handlePromptPaste = (event) => {
    const files = filesFromTransfer(event && event.clipboardData)
    if (files.length === 0) return
    event.preventDefault()
    void uploadAttachmentFiles(files)
  }

  const handleComposerDragEnter = (event) => {
    if (!transferHasFiles(event && event.dataTransfer)) return
    event.preventDefault()
    if (attachmentsBlocked()) return
    setDragActive(true)
  }

  const handleComposerDragOver = (event) => {
    if (!transferHasFiles(event && event.dataTransfer)) return
    event.preventDefault()
    if (event.dataTransfer) {
      try { event.dataTransfer.dropEffect = 'copy' } catch { /* 部分合成事件禁止写入 dropEffect */ }
    }
    if (attachmentsBlocked()) return
    setDragActive(true)
  }

  const handleComposerDragLeave = (event) => {
    const current = event && event.currentTarget
    const related = event && event.relatedTarget
    try {
      if (current && related && typeof current.contains === 'function' && current.contains(related)) return
    } catch { /* 非节点 relatedTarget 按离开组件处理 */ }
    setDragActive(false)
  }

  const handleComposerDrop = (event) => {
    if (!transferHasFiles(event && event.dataTransfer)) return
    event.preventDefault()
    setDragActive(false)
    const files = filesFromTransfer(event.dataTransfer)
    if (files.length > 0) void uploadAttachmentFiles(files)
  }

  const removeAttachment = (path) => {
    setComposerAttachments(attachmentsRef.current.filter((attachment) => attachment.path !== path))
  }

  const handleSend = async () => {
    const text = draft.trim()
    const sendingAttachments = attachmentsRef.current.slice()
    if ((text === '' && sendingAttachments.length === 0) || busy || uploadingAttachment || forkingResponse !== null || forkingResponseRef.current !== null) return
    if (!statusRef.current || !statusRef.current.connected) {
      setAlert(statusRef.current && statusRef.current.url ? 'Codex 服务端尚未连接，无法发送。' : '未配置 Codex 服务地址（appServerUrl）。')
      return
    }
    if (isSelectedModelUnavailable(catalogLoadedRef.current, modelsRef.current, selectedModelRef.current)) {
      setAlert(unavailableModelAlertText(selectedModelRef.current))
      return
    }
    const input = buildAttachmentInput(text, sendingAttachments)
    if (input.length === 0) return
    setBusy(true)
    setAlert('')
    forceScrollRef.current = true
    followPresentRef.current = true
    setJumpRequestSeq((seq) => seq + 1)
    const originDraftKey = draftKeyRef.current
    let targetDraftKey = originDraftKey
    const submittedFromNew = selectedIdRef.current === null && targetDraftKey === NEW_DRAFT_KEY
    const submittedSelection = newSelectionRef.current
    resetPromptHistoryNavigation()
    storeDraft(targetDraftKey, '')
    attachmentDraftsRef.current.delete(originDraftKey)
    setComposerAttachments([])
    let steeringId = null
    let steeringThreadId = null
    let submittingThreadId = null
    try {
      let threadId = selectedIdRef.current
      const liveThread = activeThread
      const liveTurns = liveThread && Array.isArray(liveThread.turns) ? liveThread.turns : []
      const liveTurn = liveTurns.length > 0 ? liveTurns[liveTurns.length - 1] : null
      if (threadId && liveThread && liveThread.id === threadId && liveTurn && liveTurn.status === 'inProgress' && typeof liveTurn.id === 'string') {
        steeringId = makeClientMessageId()
        steeringThreadId = threadId
        const knownUserIds = []
        for (const item of Array.isArray(liveTurn.items) ? liveTurn.items : []) {
          if (item && item.type === 'userMessage' && typeof item.id === 'string') knownUserIds.push(item.id)
        }
        updatePendingSteers((prev) => [...prev.filter((p) => p.id !== steeringId), {
          id: steeringId, threadId, turnId: liveTurn.id, text, knownUserIds,
          attachments: sendingAttachments, inputKey: steerContentKey(input),
        }])
        const steered = await rpc('turn/steer', {
          threadId,
          expectedTurnId: liveTurn.id,
          input,
          clientUserMessageId: steeringId,
        })
        if (steered && typeof steered.turnId === 'string' && steered.turnId !== liveTurn.id) {
          updatePendingSteers((prev) => prev.map((p) => p.id === steeringId ? { ...p, turnId: steered.turnId } : p))
        }
        return
      }
      let model = selectedModelRef.current
      let effort = selectedEffortRef.current
      let serviceTier = effectiveServiceTier(selectedServiceTierRef.current, (modelsRef.current || []).find((m) => m && m.id === model))
      let personality = effectivePersonality(selectedPersonalityRef.current, (modelsRef.current || []).find((m) => m && m.id === model))
      const summary = validReasoningSummary(selectedSummaryRef.current)
      const mode = modeIdRef.current
      const approval = approvalPolicyRef.current
      let effectiveMode = mode
      let effectiveApproval = approval
      const isPlan = collabModeRef.current === 'plan'
      const planSupported = (collabModesRef.current || []).some((m) => m && m.mode === 'plan')
      if (!threadId) {
        const cwdFallback = workspaceCwdRef.current === ''
          ? defaultNewCwdFor()
          : ((statusRef.current && statusRef.current.config && statusRef.current.config.defaultCwd) || '')
        const cwd = (newCwdRef.current || cwdFallback).trim()
        const workspaceKeyAtStart = workspacePathKey(workspaceCwdRef.current)
        const hideToolActivityOnStart = newThreadHideToolActivity
        const started = await rpc('thread/start', {
          ...(cwd ? { cwd } : {}),
          ...(model ? { model } : {}),
          ...(serviceTier ? { serviceTier } : {}),
          ...(personality ? { personality } : {}),
          ...(mode ? { permissions: mode } : {}),
          ...(approval ? { approvalPolicy: approval } : {}),
        })
        const thread = started && started.thread
        if (!thread || typeof thread.id !== 'string') throw new Error('Codex 服务端没有返回新线程。')
        threadId = thread.id
        if (hideToolActivityOnStart) setHiddenToolActivityIds((prev) => hiddenToolActivityAfterThreadStart(prev, thread.id, true))
        const returnedCwd = typeof thread.cwd === 'string' ? thread.cwd.trim() : ''
        const createdCwd = returnedCwd !== '' ? returnedCwd : cwd
        if (createdCwd !== '' && newSelectionRef.current === submittedSelection && workspacePathKey(workspaceCwdRef.current) === workspaceKeyAtStart) {
          followActiveThreadWorkspace(createdCwd)
        }
        targetDraftKey = threadId
        let adoptView = false
        if (submittedFromNew && newSelectionRef.current === submittedSelection) {
          const carriedDraft = threadDraftsRef.current.get(NEW_DRAFT_KEY) || ''
          const onNewSlot = draftKeyRef.current === NEW_DRAFT_KEY && selectedIdRef.current === null
          threadDraftsRef.current.delete(NEW_DRAFT_KEY)
          if (carriedDraft === '') threadDraftsRef.current.delete(threadId)
          else threadDraftsRef.current.set(threadId, carriedDraft)
          if (onNewSlot) {
            draftKeyRef.current = threadId
            draftRef.current = carriedDraft
            adoptView = true
          }
        }
        const startedSummary = rememberLocalThread(thread)
        setThreads((prev) => [startedSummary, ...prev.filter((t) => t.id !== threadId)].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)))
        if (adoptView) {
          selectedIdRef.current = threadId
          setSelectedId(threadId)
          setPane('chat')
          const normalized = normalizeThread(thread)
          normalized.turns = []
          setActiveThread(normalized)
          applyThreadResult(started)
          // thread/start 不接受 effort / collaborationMode，响应里带的是默认值；
          // 新线程首回合要保留用户在界面上选好的推理强度与计划模式。
          const startedModel = started && typeof started.model === 'string' && started.model !== '' ? started.model : ''
          if (startedModel !== '') model = startedModel
          if (effort !== '') {
            selectedEffortRef.current = effort
            setSelectedEffort(effort)
          } else {
            effort = selectedEffortRef.current
          }
          collabModeRef.current = isPlan ? 'plan' : 'default'
          setCollabMode(isPlan ? 'plan' : 'default')
          effectiveMode = modeIdRef.current || mode
          effectiveApproval = approvalPolicyRef.current || approval
          forceScrollRef.current = true
        }
      }
      serviceTier = effectiveServiceTier(selectedServiceTierRef.current, (modelsRef.current || []).find((m) => m && m.id === model))
      personality = effectivePersonality(selectedPersonalityRef.current, (modelsRef.current || []).find((m) => m && m.id === model))
      const turnParams = {
        threadId,
        input,
        ...(model ? { model } : {}),
        ...(effort ? { effort } : {}),
        ...(summary ? { summary } : {}),
        ...(serviceTier ? { serviceTier } : {}),
        ...(personality ? { personality } : {}),
        ...(effectiveMode ? { permissions: effectiveMode } : {}),
        ...(effectiveApproval ? { approvalPolicy: effectiveApproval } : {}),
      }
      if (planSupported && model) {
        turnParams.collaborationMode = {
          mode: isPlan ? 'plan' : 'default',
          settings: {
            model,
            ...(effort ? { reasoning_effort: effort } : {}),
            developer_instructions: null,
          },
        }
      }
      const turnStartRevision = activeTurnRevisionsRef.current.get(threadId) || 0
      submittingThreadId = threadId
      setThreadSubmitting(threadId, true)
      const turnResult = await rpc('turn/start', turnParams)
      if (removedThreadIdsRef.current.has(threadId)) return
      const startedTurn = asRecord(turnResult && turnResult.turn)
      const startedTurnId = startedTurn && typeof startedTurn.id === 'string' ? startedTurn.id : ''
      const startedTurnStatus = startedTurn && typeof startedTurn.status === 'string' ? startedTurn.status : ''
      if (startedTurn) {
        setActiveThread((prev) => (prev && prev.id === threadId ? upsertTurn(prev, startedTurn) : prev))
        if (startedTurnId !== '') {
          if (validTurnModel(startedTurn.model)) {
            if (rememberTurnModel(turnModelsRef.current, threadId, startedTurnId, startedTurn.model)) {
              saveStoredTurnModels(turnModelsRef.current)
              setTurnModelsVersion((value) => value + 1)
            }
          }
          const currentTurnId = activeTurnIdsRef.current.get(threadId) || ''
          const revisionNow = activeTurnRevisionsRef.current.get(threadId) || 0
          const canTrack = startedTurnStatus === 'inProgress' && (
            currentTurnId === startedTurnId ||
            (currentTurnId === '' && revisionNow === turnStartRevision)
          )
          if (canTrack) {
            if (currentTurnId !== startedTurnId) {
              trackActiveTurn(threadId, startedTurnId)
            }
            void refreshActiveTurnModel(threadId, startedTurnId)
          }
          const trackedAfterResponse = activeTurnIdsRef.current.get(threadId) || ''
          if (startedTurnStatus === 'inProgress') {
            if (canTrack) rememberThreadActivityStatus(threadId, threadStatusWithType(liveThreadStatusesRef.current.get(threadId), 'active'))
          } else if (trackedAfterResponse === '' || trackedAfterResponse === startedTurnId) {
            if (trackedAfterResponse === startedTurnId) {
              trackActiveTurn(threadId, '')
            }
            rememberThreadActivityStatus(threadId, 'idle')
          }
        }
      }
      if (!startedTurn || startedTurnId === '') {
        const trackedAfterResponse = activeTurnIdsRef.current.get(threadId) || ''
        const revisionAfterResponse = activeTurnRevisionsRef.current.get(threadId) || 0
        if (startedTurnStatus === 'inProgress') {
          if (trackedAfterResponse === '' && revisionAfterResponse === turnStartRevision) {
            rememberThreadActivityStatus(threadId, threadStatusWithType(liveThreadStatusesRef.current.get(threadId), 'active'))
          }
        } else if (trackedAfterResponse === '' && revisionAfterResponse === turnStartRevision) {
          rememberThreadActivityStatus(threadId, 'idle')
        }
      }
    } catch (error) {
      observeUsageLimitError(error)
      codexAccount.observeError(error)
      const message = error instanceof Error ? error.message : String(error)
      if (steeringId) {
        const stillPending = pendingSteersRef.current.some((p) => p.id === steeringId)
        const wasEchoed = echoedSteerIdsRef.current.has(steeringId)
        echoedSteerIdsRef.current.delete(steeringId)
        if (stillPending) updatePendingSteers((prev) => prev.filter((p) => p.id !== steeringId))
        const confirmedInThread = !stillPending && wasEchoed
        if (confirmedInThread) {
          setAlert(`追加指令已出现在会话中，但确认响应失败：${message}`)
        } else {
          setAlert(`追加指令失败：${message}`)
          if (steeringThreadId && !forgottenDraftIdsRef.current.has(steeringThreadId)) {
            const current = threadDraftsRef.current.get(steeringThreadId) || ''
            const restored = text === '' ? current : current.trim() === '' ? text : `${text}\n\n${current}`
            storeDraft(steeringThreadId, restored)
            restoreAttachmentsForKey(steeringThreadId, sendingAttachments)
          }
        }
        if (steeringThreadId) void refreshActive(steeringThreadId)
      } else {
        setAlert(message)
        if (!forgottenDraftIdsRef.current.has(targetDraftKey)) {
          if ((threadDraftsRef.current.get(targetDraftKey) || '') === '') storeDraft(targetDraftKey, text)
          restoreAttachmentsForKey(targetDraftKey, sendingAttachments)
        }
      }
    } finally {
      if (submittingThreadId) setThreadSubmitting(submittingThreadId, false)
      setBusy(false)
    }
  }

  const answerRequest = async (request, result) => {
    setResponding(true)
    try {
      await postRespond({ requestId: request.requestId, result })
      updatePending((prev) => prev.filter((r) => r.requestId !== request.requestId))
    } catch (error) {
      setAlert(error instanceof Error ? error.message : String(error))
      void refreshStatus()
    } finally {
      setResponding(false)
    }
  }

  const rejectRequest = async (request, code, message) => {
    setResponding(true)
    try {
      await postRespond({ requestId: request.requestId, error: { code: typeof code === 'number' ? code : -32000, message } })
      updatePending((prev) => prev.filter((r) => r.requestId !== request.requestId))
    } catch (error) {
      setAlert(error instanceof Error ? error.message : String(error))
      void refreshStatus()
    } finally {
      setResponding(false)
    }
  }

  const handleModeChange = (id) => {
    modeIdRef.current = id
    setModeId(id)
    const approval = approvalPolicyForMode(id)
    approvalPolicyRef.current = approval
    setApprovalPolicy(approval)
    updateChatPrefs({ mode: id })
  }

  const handleModelChange = (id) => {
    selectedModelRef.current = id
    setSelectedModel(id)
    const found = (modelsRef.current || []).find((m) => m && m.id === id)
    const efforts = found && Array.isArray(found.supportedReasoningEfforts) ? found.supportedReasoningEfforts : []
    const ids = efforts.map((e) => asRecord(e) && e.reasoningEffort).filter((v) => typeof v === 'string')
    let nextEffort = selectedEffortRef.current
    if (!ids.includes(nextEffort)) {
      nextEffort = found && typeof found.defaultReasoningEffort === 'string' && found.defaultReasoningEffort !== ''
        ? found.defaultReasoningEffort
        : (ids[0] || '')
    }
    selectedEffortRef.current = nextEffort
    setSelectedEffort(nextEffort)
    const nextServiceTier = effectiveServiceTier(selectedServiceTierRef.current, found)
    selectedServiceTierRef.current = nextServiceTier
    setSelectedServiceTier(nextServiceTier)
    const personalityBase = validPersonality(selectedPersonalityRef.current) || validPersonality(chatPrefsRef.current.personality)
    const nextPersonality = effectivePersonality(personalityBase, found)
    selectedPersonalityRef.current = nextPersonality
    setSelectedPersonality(nextPersonality)
    updateChatPrefs({ model: id, effort: nextEffort, serviceTier: nextServiceTier, personality: nextPersonality })
    setAlert((current) => current.startsWith(MODEL_UNAVAILABLE_ALERT_PREFIX) ? '' : current)
  }

  const handleEffortChange = (id) => {
    selectedEffortRef.current = id
    setSelectedEffort(id)
    updateChatPrefs({ effort: id })
  }

  const handleServiceTierChange = (id) => {
    const next = validServiceTier(id)
    selectedServiceTierRef.current = next
    setSelectedServiceTier(next)
    updateChatPrefs({ serviceTier: next })
  }

  const handlePersonalityChange = (id) => {
    const next = validPersonality(id)
    selectedPersonalityRef.current = next
    setSelectedPersonality(next)
    updateChatPrefs({ personality: next })
  }

  const handleSummaryChange = (id) => {
    const next = validReasoningSummary(id)
    selectedSummaryRef.current = next
    setSelectedSummary(next)
    updateChatPrefs({ summary: next })
  }

  const togglePlanMode = () => {
    const next = collabModeRef.current === 'plan' ? 'default' : 'plan'
    collabModeRef.current = next
    setCollabMode(next)
  }

  // thread actions
  const togglePinned = (id) => {
    if (typeof id !== 'string' || id === '') return
    setPinnedIds((prev) => toggleStoredId(prev, id))
  }

  const toggleToolActivity = (id) => {
    if (typeof id !== 'string' || id === '') return
    setHiddenToolActivityIds((prev) => toggleStoredId(prev, id))
  }

  const removeActiveThreadLocally = (id) => {
    if (typeof id === 'string' && id !== '') {
      removedThreadIdsRef.current.add(id)
      localThreadSummariesRef.current.delete(id)
      forgetThreadActivity(id)
      forgetThreadPromptHistory(id)
      trackActiveTurn(id, '')
    }
    setThreads((prev) => prev.filter((t) => t.id !== id))
    setServerSearchResults((prev) => prev.filter((t) => t.id !== id))
    setPinnedIds((prev) => prev.filter((x) => x !== id))
    setHiddenToolActivityIds((prev) => prev.filter((x) => x !== id))
    updatePendingSteers((prev) => prev.filter((p) => p.threadId !== id))
    forgetThreadDraft(id)
    if (selectedIdRef.current === id) {
      selectedIdRef.current = null
      setSelectedId(null)
      setActiveThread(null)
      setThreadLoadError(null)
      setPane('list')
    }
  }

  const renameThread = async (name) => {
    const id = selectedIdRef.current
    if (!id || threadActionBusy) return
    setThreadActionBusy(true)
    try {
      await rpc('thread/name/set', { threadId: id, name })
      setThreads((prev) => prev.map((t) => (t.id === id ? { ...t, name } : t)))
      setActiveThread((prev) => (prev && prev.id === id ? { ...prev, name } : prev))
      setRenameOpen(false)
    } catch (error) {
      setAlert(error instanceof Error ? error.message : String(error))
    } finally {
      setThreadActionBusy(false)
    }
  }

  const compactThread = async () => {
    const id = selectedIdRef.current
    if (!id || busy || turnRunning || activeTurn === null || threadActionBusy || forkingResponse !== null || forkingResponseRef.current !== null) return
    setThreadActionBusy(true)
    try {
      await rpc('thread/compact/start', { threadId: id })
      if (selectedIdRef.current === id) await refreshActive(id)
    } catch (error) {
      if (selectedIdRef.current === id) {
        setAlert(`压缩上下文失败：${error instanceof Error ? error.message : String(error)}`)
      }
    } finally {
      setThreadActionBusy(false)
    }
  }

  const forkThread = async () => {
    const id = selectedIdRef.current
    if (!id || threadActionBusy) return
    setThreadActionBusy(true)
    try {
      const result = await rpc('thread/fork', { threadId: id })
      const thread = result && result.thread
      if (!thread || typeof thread.id !== 'string') throw new Error('Codex 服务端没有返回分叉后的线程。')
      const normalized = normalizeThread(thread)
      switchDraftKey(thread.id)
      selectedIdRef.current = thread.id
      setSelectedId(thread.id)
      setActiveThread(normalized)
      setThreadPromptHistory(normalized)
      const forkedSummary = rememberLocalThread(thread)
      setThreads((prev) => [forkedSummary, ...prev.filter((t) => t.id !== thread.id)].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)))
      applyThreadResult(result)
      setPane('chat')
      forceScrollRef.current = true
    } catch (error) {
      setAlert(error instanceof Error ? error.message : String(error))
    } finally {
      setThreadActionBusy(false)
    }
  }

  const forkFromResponse = async (thread, turn) => {
    const sourceThreadId = selectedIdRef.current
    if (!sourceThreadId || !thread || thread.id !== sourceThreadId || thread.ephemeral === true) return
    if (!turn || typeof turn.id !== 'string' || turn.status === 'inProgress') return
    if (busy || threadActionBusy || forkingResponseRef.current !== null) return
    if (!statusRef.current || !statusRef.current.connected) {
      setAlert('Codex 服务端尚未连接，无法分叉对话。')
      return
    }
    const itemKey = `${thread.id}:${turn.id}`
    forkingResponseRef.current = itemKey
    setForkingResponse(itemKey)
    setThreadActionBusy(true)
    setAlert('')
    try {
      const result = await rpc('thread/fork', {
        threadId: sourceThreadId,
        lastTurnId: turn.id,
        deferGoalContinuation: true,
      })
      const forked = result && result.thread
      if (!forked || typeof forked.id !== 'string' || forked.id === sourceThreadId) {
        throw new Error('Codex 服务端没有返回新的分叉线程。')
      }
      const forkedSummary = rememberLocalThread(forked)
      setThreads((prev) => [forkedSummary, ...prev.filter((t) => t.id !== forked.id)].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)))
      if (selectedIdRef.current !== sourceThreadId) return
      switchDraftKey(forked.id)
      selectedIdRef.current = forked.id
      setSelectedId(forked.id)
      const normalized = normalizeThread(forked)
      setActiveThread(normalized)
      setThreadPromptHistory(normalized)
      applyThreadResult(result)
      updatePendingSteers((prev) => prev.filter((p) => p.threadId !== forked.id))
      setPane('chat')
      forceScrollRef.current = true
    } catch (error) {
      if (selectedIdRef.current === sourceThreadId) {
        setAlert(`从回复分叉失败：${error instanceof Error ? error.message : String(error)}`)
      }
    } finally {
      forkingResponseRef.current = null
      setForkingResponse(null)
      setThreadActionBusy(false)
    }
  }

  const openCwdDialog = () => {
    const thread = activeThread
    if (!thread || typeof thread.id !== 'string' || cwdSaving) return
    setCwdDialogId(thread.id)
    setCwdInitial(typeof thread.cwd === 'string' ? thread.cwd : '')
    setCwdError('')
    setCwdOpen(true)
  }

  const closeCwdDialog = () => {
    if (cwdSaving) return
    setCwdOpen(false)
    setCwdDialogId(null)
    setCwdError('')
  }

  const saveWorkingFolder = async (nextCwd) => {
    const id = cwdDialogId
    if (!id || cwdSaving) return
    if (selectedIdRef.current !== id) {
      setCwdError('当前对话已切换，请关闭后重新打开。')
      return
    }
    if (busy || forkingResponse !== null || threadActionBusy) {
      setCwdError('正在处理其他操作，请稍后再试。')
      return
    }
    setCwdSaving(true)
    setCwdError('')
    try {
      const notifySeqBefore = cwdNotifySeqRef.current
      const previousCwd = activeThread && activeThread.id === id && typeof activeThread.cwd === 'string' ? activeThread.cwd : ''
      await rpc('thread/settings/update', { threadId: id, cwd: nextCwd })
      const latestNotify = cwdNotifyRef.current
      const finalCwd = cwdNotifySeqRef.current !== notifySeqBefore && latestNotify.threadId === id && latestNotify.cwd !== ''
        ? latestNotify.cwd
        : nextCwd
      followActiveThreadWorkspace(finalCwd, previousCwd)
      setActiveThread((prev) => prev && prev.id === id ? { ...prev, cwd: finalCwd } : prev)
      setThreads((prev) => prev.map((t) => t.id === id ? { ...t, cwd: finalCwd } : t))
      setCwdOpen(false)
      setCwdDialogId(null)
      setAlert('')
    } catch (error) {
      setCwdError(error instanceof Error ? error.message : String(error))
    } finally {
      setCwdSaving(false)
    }
  }

  const archiveThread = async () => {
    const id = selectedIdRef.current
    if (!id || threadActionBusy) return
    setThreadActionBusy(true)
    try {
      await rpc('thread/archive', { threadId: id })
      removeActiveThreadLocally(id)
    } catch (error) {
      setAlert(error instanceof Error ? error.message : String(error))
    } finally {
      setThreadActionBusy(false)
    }
  }

  const unarchiveThread = async (id) => {
    if (!id || archivedBusyId) return
    setArchivedBusyId(id)
    setArchivedError('')
    try {
      await rpc('thread/unarchive', { threadId: id })
      setArchivedThreads((prev) => prev.filter((thread) => thread.id !== id))
      void loadArchivedThreads()
      void loadThreads()
    } catch (error) {
      setArchivedError(`取消归档失败：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setArchivedBusyId('')
    }
  }

  const deleteThread = async () => {
    const id = selectedIdRef.current
    if (!id || threadActionBusy) return
    setThreadActionBusy(true)
    try {
      await rpc('thread/delete', { threadId: id })
      setDeleteOpen(false)
      removeActiveThreadLocally(id)
    } catch (error) {
      setAlert(error instanceof Error ? error.message : String(error))
    } finally {
      setThreadActionBusy(false)
    }
  }

  const confirmLogout = async () => {
    await codexAccount.logout()
    setLogoutOpen(false)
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
    if (loadingThread) {
      setShowJumpToBottom(false)
      return
    }
    // 移动端列表页会隐藏 .cdx-main，此时滚动容器没有布局尺寸；不要据此判定跟随状态。
    if (el.clientHeight === 0 || el.scrollHeight === 0) return
    const scrollTop = el.scrollTop
    const distance = el.scrollHeight - scrollTop - el.clientHeight
    const movedUp = scrollTop < lastScrollTopRef.current - 1
    if (!forceScrollRef.current && movedUp && distance >= NEAR_BOTTOM_PX) {
      followPresentRef.current = false
      lastScrollTopRef.current = scrollTop
      setShowJumpToBottom(true)
      return
    }
    if (forceScrollRef.current || followPresentRef.current) {
      el.scrollTop = el.scrollHeight
      forceScrollRef.current = false
      followPresentRef.current = true
      lastScrollTopRef.current = el.scrollTop
      setShowJumpToBottom(false)
    } else {
      lastScrollTopRef.current = scrollTop
    }
  }, [activeThread, pending, pendingSteers, loadingThread, pane, jumpRequestSeq, pendingCollapsed, threadActivityVersion, attachments.length])

  // Markdown 内图片异步加载/失败会改变消息高度；仅在跟随底部时重新贴底，向上阅读时不抢位置。
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return undefined
    const handleMediaLayout = () => {
      if (el.clientHeight === 0 || el.scrollHeight === 0) return
      if (forceScrollRef.current || followPresentRef.current) {
        el.scrollTop = el.scrollHeight
        forceScrollRef.current = false
        followPresentRef.current = true
        lastScrollTopRef.current = el.scrollTop
        setShowJumpToBottom(false)
      }
    }
    el.addEventListener('cdx-media-load', handleMediaLayout)
    return () => el.removeEventListener('cdx-media-load', handleMediaLayout)
  }, [])

  // 只记录条目自身携带的精确时间；不把会话/回合/浏览器接收时间当成消息时间。
  useEffect(() => {
    const thread = activeThread
    if (!thread) return
    if (recordActiveMessageTimes(thread, messageTimesRef.current)) saveStoredMessageTimes(messageTimesRef.current)
  }, [activeThread])

  const activeThreadIdForSearchJump = activeThread && typeof activeThread.id === 'string' ? activeThread.id : null
  // 搜索结果定位：首帧找到高亮条目后滚动到可视区中央并聚焦，4 秒后移除高亮。
  useEffect(() => {
    const target = searchJump
    if (!target) return undefined
    if (selectedId !== target.threadId) {
      if (!loadingThread) setSearchJump(null)
      return undefined
    }
    if (pane !== 'chat') {
      setSearchJump(null)
      return undefined
    }
    if (loadingThread) return undefined
    if (activeThreadIdForSearchJump !== target.threadId) {
      setSearchJump(null)
      return undefined
    }
    const node = scrollRef.current ? scrollRef.current.querySelector('.cdx-msg-search-hit') : null
    if (!node) {
      setSearchJump(null)
      return undefined
    }
    forceScrollRef.current = false
    followPresentRef.current = false
    if (typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'center' })
    if (typeof node.focus === 'function') node.focus({ preventScroll: true })
    const scroller = scrollRef.current
    if (scroller) {
      const distance = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight
      const following = distance < NEAR_BOTTOM_PX
      followPresentRef.current = following
      lastScrollTopRef.current = scroller.scrollTop
      setShowJumpToBottom(!following)
    }
    const timer = setTimeout(() => {
      setSearchJump((current) => (current && current.token === target.token ? null : current))
    }, SEARCH_JUMP_HIGHLIGHT_MS)
    return () => clearTimeout(timer)
  }, [searchJump, selectedId, pane, loadingThread, activeThreadIdForSearchJump])

  const handleScroll = (event) => {
    const el = event.currentTarget
    if (el.clientHeight === 0 || el.scrollHeight === 0) return
    const movedUp = el.scrollTop < lastScrollTopRef.current - 1
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    const following = distance < NEAR_BOTTOM_PX
    followPresentRef.current = following
    if (movedUp) forceScrollRef.current = false
    lastScrollTopRef.current = el.scrollTop
    setShowJumpToBottom(!following)
  }

  const jumpToBottom = () => {
    const el = scrollRef.current
    if (!el) return
    followPresentRef.current = true
    forceScrollRef.current = false
    el.scrollTop = el.scrollHeight
    lastScrollTopRef.current = el.scrollTop
    setShowJumpToBottom(false)
  }

  const permissionOptions = useMemo(() => {
    const raw = Array.isArray(profiles) && profiles.length > 0
      ? profiles
      : [
        { id: ':read-only', allowed: true },
        { id: ':workspace', allowed: true },
        { id: ':danger-full-access', allowed: true },
      ]
    const seen = new Set()
    const out = []
    for (const entry of raw) {
      const rec = asRecord(entry)
      if (!rec || typeof rec.id !== 'string' || seen.has(rec.id)) continue
      seen.add(rec.id)
      const vis = permissionVisual(rec.id, typeof rec.description === 'string' ? rec.description : null)
      out.push({
        id: rec.id,
        text: vis.label,
        label: vis.label,
        description: vis.description,
        approvalPolicy: vis.approvalPolicy,
        icon: vis.menuIcon,
        triggerIcon: vis.triggerIcon,
        disabled: rec.allowed === false,
      })
    }
    if (typeof modeId === 'string' && modeId !== '' && !seen.has(modeId)) {
      const vis = permissionVisual(modeId, null)
      out.push({
        id: modeId,
        text: vis.label,
        label: vis.label,
        description: vis.description,
        approvalPolicy: approvalPolicyRef.current,
        icon: vis.menuIcon,
        triggerIcon: vis.triggerIcon,
        disabled: false,
      })
    }
    return out
  }, [profiles, modeId])

  const currentModeOption = permissionOptions.find((o) => o.id === modeId) || permissionOptions[0] || null

  const modelOptions = useMemo(() => {
    const list = (Array.isArray(models) ? models : [])
      .filter((m) => m && typeof m.id === 'string')
      .map((m) => ({
        id: m.id,
        text: typeof m.displayName === 'string' && m.displayName !== '' ? m.displayName : m.id,
        label: typeof m.displayName === 'string' && m.displayName !== '' ? m.displayName : m.id,
        description: typeof m.description === 'string' ? m.description : null,
      }))
    if (selectedModel && !list.some((m) => m.id === selectedModel)) {
      const unavailable = isSelectedModelUnavailable(catalogLoaded, models, selectedModel)
      const label = unavailable ? `${selectedModel}${UNAVAILABLE_MODEL_SUFFIX}` : selectedModel
      list.unshift({
        id: selectedModel,
        text: label,
        label,
        description: unavailable ? '当前模型不在模型目录中，请刷新模型目录或选择其他模型' : null,
        disabled: unavailable,
      })
    }
    return list
  }, [models, selectedModel, catalogLoaded])

  const currentModel = useMemo(() => (Array.isArray(models) ? models.find((m) => m && m.id === selectedModel) : null), [models, selectedModel])

  const effortOptions = useMemo(() => {
    const supported = currentModel && Array.isArray(currentModel.supportedReasoningEfforts) ? currentModel.supportedReasoningEfforts : []
    const out = []
    for (const raw of supported) {
      const rec = asRecord(raw)
      if (!rec || typeof rec.reasoningEffort !== 'string' || rec.reasoningEffort === '') continue
      out.push({
        id: rec.reasoningEffort,
        text: effortLabel(rec.reasoningEffort),
        label: effortLabel(rec.reasoningEffort),
        description: typeof rec.description === 'string' ? rec.description : null,
      })
    }
    if (selectedEffort && !out.some((o) => o.id === selectedEffort)) {
      out.push({ id: selectedEffort, text: effortLabel(selectedEffort), label: effortLabel(selectedEffort), description: null })
    }
    return out
  }, [currentModel, selectedEffort])

  const serviceTierOptions = useMemo(() => {
    const out = [{ id: '', text: '默认', label: '默认', description: '沿用服务端默认速度' }]
    for (const tier of serviceTierChoices(currentModel)) {
      out.push({ id: tier.id, text: tier.name, label: tier.name, description: tier.description || null })
    }
    if (selectedServiceTier && !out.some((o) => o.id === selectedServiceTier)) {
      out.push({ id: selectedServiceTier, text: selectedServiceTier, label: selectedServiceTier, description: null })
    }
    return out
  }, [currentModel, selectedServiceTier])
  const currentServiceTierOption = serviceTierOptions.find((o) => o.id === selectedServiceTier) || null
  const serviceTierLabel = currentServiceTierOption ? currentServiceTierOption.text : (selectedServiceTier || '默认')
  const personalityAvailable = personalitySupported(currentModel)

  const selectedWorkspaceKey = workspacePathKey(workspaceCwd)
  const workspaceOptions = useMemo(() => buildWorkspaceOptions({
    defaultCwd: (status && status.config && status.config.defaultCwd) || '',
    threads,
    extraCwds: [
      workspaceCwd,
      activeThread && activeThread.cwd,
      ...serverSearchResults.map((thread) => thread && thread.cwd),
    ],
    registry: workspaceRegistry,
  }), [status, threads, workspaceCwd, activeThread, serverSearchResults, workspaceRegistry])
  const hiddenWorkspaceOptions = useMemo(() => workspaceRegistry.hidden
    .filter((key) => isUsableWorkspaceCwd(key))
    .map((key) => ({ id: key, label: workspaceLabel(key) || key })), [workspaceRegistry])
  const selectedWorkspaceOption = workspaceOptions.find((option) => option.id === selectedWorkspaceKey) || null
  const selectedWorkspaceLabel = selectedWorkspaceKey === ''
    ? '全部工作区'
    : (selectedWorkspaceOption ? selectedWorkspaceOption.text : (workspaceLabel(workspaceCwd) || workspaceCwd))
  const workspacePickerValue = workspaceMenuValue(selectedWorkspaceKey)
  const applyWorkspaceRegistry = (next) => {
    workspaceRegistryRef.current = next
    setWorkspaceRegistry(next)
  }
  const openWorkspaceManager = () => { setWorkspaceManagerOpen(true) }
  const closeWorkspaceManager = () => { setWorkspaceManagerOpen(false) }
  const addManagedWorkspace = (draft) => {
    const raw = typeof draft === 'string' ? draft.trim() : ''
    if (!isUsableWorkspaceCwd(raw)) {
      return raw === '' ? '请输入工作区目录的绝对路径。' : '请输入绝对路径（例如 C:\\project 或 /home/me/project）。'
    }
    const id = workspacePathKey(raw)
    if (workspaceOptions.some((option) => option.id === id)) return '该工作区已在列表中。'
    applyWorkspaceRegistry(workspaceRegistryAdd(workspaceRegistryRef.current, raw))
    return ''
  }
  const renameManagedWorkspace = (id, name) => {
    applyWorkspaceRegistry(workspaceRegistryRename(workspaceRegistryRef.current, id, name))
  }
  const reorderManagedWorkspaces = (ids) => {
    applyWorkspaceRegistry(workspaceRegistryReorder(workspaceRegistryRef.current, ids))
  }
  const restoreManagedWorkspace = (workspaceKey) => {
    const id = workspacePathKey(workspaceKey)
    if (id === '') return
    const current = normalizeWorkspaceRegistry(workspaceRegistryRef.current)
    if (!current.hidden.includes(id)) return
    const candidates = buildWorkspaceOptions({
      defaultCwd: (status && status.config && status.config.defaultCwd) || '',
      threads,
      extraCwds: [
        workspaceCwd,
        activeThread && activeThread.cwd,
        ...serverSearchResults.map((thread) => thread && thread.cwd),
      ],
      registry: workspaceRegistryRestore(current, id, false),
    })
    const addToCustom = !candidates.some((option) => option.id === id)
    applyWorkspaceRegistry(workspaceRegistryRestore(current, id, addToCustom))
  }
  const restoreAllManagedWorkspaces = () => {
    const current = normalizeWorkspaceRegistry(workspaceRegistryRef.current)
    const candidates = buildWorkspaceOptions({
      defaultCwd: (status && status.config && status.config.defaultCwd) || '',
      threads,
      extraCwds: [
        workspaceCwd,
        activeThread && activeThread.cwd,
        ...serverSearchResults.map((thread) => thread && thread.cwd),
      ],
      registry: { ...current, hidden: [] },
    })
    applyWorkspaceRegistry(workspaceRegistryRestoreAll(current, candidates.map((option) => option.id)))
  }
  const resetManagedWorkspaceOrder = () => {
    applyWorkspaceRegistry(workspaceRegistryResetOrder(workspaceRegistryRef.current))
  }
  const setDefaultManagedWorkspace = (option, makeDefault) => {
    const next = workspaceRegistrySetDefault(workspaceRegistryRef.current, makeDefault ? option.cwd : '')
    applyWorkspaceRegistry(next)
    if (selectedWorkspaceKey === '') {
      const fallback = defaultNewCwdFor(next)
      newCwdRef.current = fallback
      setNewCwd(fallback)
    }
  }
  const removeManagedWorkspace = (option) => {
    const next = workspaceRegistryRemove(workspaceRegistryRef.current, option.id)
    const defaultChanged = next.defaultCwd !== workspaceRegistryRef.current.defaultCwd
    applyWorkspaceRegistry(next)
    if (selectedWorkspaceKey === option.id) {
      workspaceCwdRef.current = ''
      setWorkspaceCwd('')
      const fallback = defaultNewCwdFor(next)
      newCwdRef.current = fallback
      setNewCwd(fallback)
    } else if (selectedWorkspaceKey === '' && defaultChanged) {
      const fallback = defaultNewCwdFor(next)
      newCwdRef.current = fallback
      setNewCwd(fallback)
    }
  }
  const handleWorkspaceChange = (id) => {
    if (id === WORKSPACE_MANAGE_OPTION_ID) {
      openWorkspaceManager()
      return
    }
    if (id === WORKSPACE_ALL_OPTION_ID) {
      workspaceCwdRef.current = ''
      setWorkspaceCwd('')
      const fallback = defaultNewCwdFor()
      newCwdRef.current = fallback
      setNewCwd(fallback)
      return
    }
    const option = workspaceOptions.find((item) => item.id === id)
    if (!option) return
    workspaceCwdRef.current = option.cwd
    setWorkspaceCwd(option.cwd)
    newCwdRef.current = option.cwd
    setNewCwd(option.cwd)
  }

  const filteredThreads = useMemo(() => {
    const query = searchQuery
    const q = query.toLowerCase()
    if (q === '') return threads.filter((thread) => workspaceMatchesThread(thread, selectedWorkspaceKey))
    const sort = validSearchSort(searchSort)
    const localMatches = threads.filter((t) => {
      if (!workspaceMatchesThread(t, selectedWorkspaceKey)) return false
      if (!threadMatchesSearchDates(t, searchFrom, searchTo)) return false
      const haystack = [threadTitle(t), t.preview || '', t.cwd || '', t.model || ''].join('\n').toLowerCase()
      return haystack.includes(q)
    }).sort((a, b) => compareSearchThreads(a, b, sort))
    if (serverSearchQuery !== query || serverSearchError !== '' || serverSearchResults.length === 0) return localMatches
    const byId = new Map()
    for (const thread of serverSearchResults) {
      if (!workspaceMatchesThread(thread, selectedWorkspaceKey)) continue
      if (threadMatchesSearchDates(thread, searchFrom, searchTo)) byId.set(thread.id, thread)
    }
    for (const thread of localMatches) {
      const existing = byId.get(thread.id)
      if (!existing || (thread.updatedAt || 0) >= (existing.updatedAt || 0)) byId.set(thread.id, thread)
    }
    return [...byId.values()].sort((a, b) => compareSearchThreads(a, b, sort))
  }, [threads, searchQuery, serverSearchQuery, serverSearchResults, serverSearchError, searchSort, searchFrom, searchTo, selectedWorkspaceKey])
  const searchLoadingVisible = searchQuery !== '' && (serverSearchLoading || serverSearchQuery !== searchQuery)
  const searchErrorVisible = searchQuery !== '' && serverSearchQuery === searchQuery && serverSearchError !== '' ? serverSearchError : ''
  const searchDateFilterActive = searchFrom !== '' || searchTo !== ''
  const searchDatesInvalid = searchDateRangeInvalid(searchFrom, searchTo)
  const searchEmptyText = searchErrorVisible !== ''
    ? '已加载的对话中没有匹配项。'
    : (searchDatesInvalid
      ? ''
      : (searchDateFilterActive
        ? (selectedWorkspaceKey === '' ? '所选日期范围内没有匹配的对话。' : '当前工作区所选日期范围内没有匹配的对话。')
        : (selectedWorkspaceKey === '' ? '没有匹配的对话。' : '当前工作区中没有匹配的对话。')))
  const visibleArchivedThreads = useMemo(
    () => (selectedWorkspaceKey === '' ? archivedThreads : archivedThreads.filter((thread) => workspaceMatchesThread(thread, selectedWorkspaceKey))),
    [archivedThreads, selectedWorkspaceKey])
  const effectiveThreadSort = searchQuery !== '' ? validSearchSort(searchSort) : 'newest'

  const mobileLayout = viewportWidth <= SIDEBAR_MOBILE_MAX_WIDTH
  const sidebarRail = !mobileLayout && sidebarCollapsed
  const sidebarMax = sidebarMaxWidth(layoutWidth)
  const sidebarWidth = clampSidebarWidth(sidebarPreferredWidth, layoutWidth)
  const selectedSummaryForTitle = selectedId
    ? (threads.find((t) => t && t.id === selectedId) || serverSearchResults.find((t) => t && t.id === selectedId) || null)
    : null
  const selectedTitleForHeader = selectedSummaryForTitle ? threadTitle(selectedSummaryForTitle) : ''
  const title = activeThread ? threadTitle(activeThread) : (selectedId ? (selectedTitleForHeader || (loadingThread ? '加载中…' : '新对话')) : '新对话')
  const catalogNotice = catalogRefreshNotice(catalogStatus)
  const catalogRefresh = catalogRefreshButtonState(catalogStatus)
  const settingsThreadId = selectedId || ''
  const settingsActiveTurnId = settingsThreadId ? (activeTurnIdsRef.current.get(settingsThreadId) || '') : ''
  const activeTurnStatus = activeTurnModelStatus({
    connected: Boolean(status && status.connected),
    threadId: settingsThreadId,
    activeTurnId: settingsActiveTurnId,
    submitting: settingsThreadId ? submittingThreadIdsRef.current.has(settingsThreadId) : busy,
    record: settingsThreadId ? activeModelsRef.current.get(settingsThreadId) || null : null,
    models,
  })
  const accountView = codexAccount.state
  const accountStatusLabel = accountStatusText(accountView)
  const accountSignInLabel = accountSignInActionText(accountView)
  const accountBannerVisible = accountView.needsSignIn || Boolean(accountView.login)
  const modelCatalogFooter = [{
    type: 'label',
    id: 'model-catalog-summary',
    text: catalogMenuSummaryText(catalogStatus, Array.isArray(models) ? models.length : 0),
  }]
  const selectedModelUnavailable = isSelectedModelUnavailable(catalogLoaded, models, selectedModel)
  const displayModel = selectedModel || (activeThread && activeThread.model) || ''
  const threadModelLabel = (() => {
    const found = (Array.isArray(models) ? models : []).find((m) => m && m.id === displayModel)
    const label = found && typeof found.displayName === 'string' && found.displayName !== '' ? found.displayName : displayModel
    return selectedModelUnavailable ? `${label}${UNAVAILABLE_MODEL_SUFFIX}` : label
  })()

  const copyResponseText = async (text, key) => {
    if (typeof text !== 'string' || text === '') return
    const sourceThreadId = selectedIdRef.current
    const epoch = ++copyRequestEpochRef.current
    try {
      await copyTextToClipboard(text)
      if (!copyMountedRef.current || epoch !== copyRequestEpochRef.current || selectedIdRef.current !== sourceThreadId) return
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      setCopiedResponseKey(key)
      setAlert((prev) => (typeof prev === 'string' && prev.startsWith(COPY_ERROR_PREFIX) ? '' : prev))
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null
        setCopiedResponseKey(null)
      }, 1500)
    } catch (error) {
      if (!copyMountedRef.current || epoch !== copyRequestEpochRef.current || selectedIdRef.current !== sourceThreadId) return
      if (copyTimerRef.current) { clearTimeout(copyTimerRef.current); copyTimerRef.current = null }
      setCopiedResponseKey(null)
      setAlert(`${COPY_ERROR_PREFIX}${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const copyThreadInfo = async (kind, value) => {
    if (typeof value !== 'string' || value === '') return
    const info = COPY_THREAD_INFO[kind] || COPY_THREAD_INFO.id
    const epoch = ++copyNoticeEpochRef.current
    try {
      await copyTextToClipboard(value)
      if (!copyMountedRef.current || epoch !== copyNoticeEpochRef.current) return
      if (copyNoticeTimerRef.current) clearTimeout(copyNoticeTimerRef.current)
      setCopyNotice(info.notice)
      setAlert((prev) => (typeof prev === 'string' && prev.startsWith(info.errorPrefix) ? '' : prev))
      copyNoticeTimerRef.current = setTimeout(() => {
        copyNoticeTimerRef.current = null
        setCopyNotice('')
      }, COPY_NOTICE_MS)
    } catch (error) {
      if (!copyMountedRef.current || epoch !== copyNoticeEpochRef.current) return
      if (copyNoticeTimerRef.current) { clearTimeout(copyNoticeTimerRef.current); copyNoticeTimerRef.current = null }
      setCopyNotice('')
      setAlert(`${info.errorPrefix}${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const copyThreadId = () => copyThreadInfo('id', selectedIdRef.current)
  const copyThreadLink = () => {
    const id = selectedIdRef.current
    if (typeof id !== 'string' || id === '') return undefined
    const href = typeof window !== 'undefined' && window && window.location ? window.location.href : ''
    return copyThreadInfo('link', threadUrlWithId(href, id))
  }
  const copyThreadCwd = () => copyThreadInfo('cwd', activeThread && typeof activeThread.cwd === 'string' ? activeThread.cwd.trim() : '')
  const copyThreadMarkdown = (markdown) => copyThreadInfo('markdown', markdown)
  const downloadThreadMarkdown = (markdown, title) => {
    if (typeof markdown !== 'string' || markdown === '') return
    let href = ''
    let anchor = null
    try {
      if (typeof Blob !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof document === 'undefined') {
        throw new Error('当前浏览器不支持文件下载')
      }
      const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
      href = URL.createObjectURL(blob)
      anchor = document.createElement('a')
      anchor.href = href
      anchor.download = threadMarkdownFilename(title)
      anchor.style.display = 'none'
      document.body.appendChild(anchor)
      anchor.click()
      if (typeof URL.revokeObjectURL === 'function') {
        const objectUrl = href
        setTimeout(() => {
          try { URL.revokeObjectURL(objectUrl) } catch { /* 忽略已失效的对象地址 */ }
        }, 0)
      }
      href = ''
      setAlert((prev) => (typeof prev === 'string' && prev.startsWith(DOWNLOAD_MARKDOWN_ERROR_PREFIX) ? '' : prev))
    } catch (error) {
      setAlert(`${DOWNLOAD_MARKDOWN_ERROR_PREFIX}${error instanceof Error ? error.message : String(error)}`)
    } finally {
      if (anchor && anchor.parentNode) anchor.parentNode.removeChild(anchor)
      if (href !== '' && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        try { URL.revokeObjectURL(href) } catch { /* 忽略已失效的对象地址 */ }
      }
    }
  }

  const renderResponseActions = (thread, turn, item) => {
    const turnKey = `${thread.id}:${turn.id}`
    const copyKey = `${turnKey}:${item.id}`
    const copied = copiedResponseKey === copyKey
    const forking = forkingResponse === turnKey
    const connected = Boolean(status && status.connected)
    const locked = forkingResponse !== null || threadActionBusy || busy
    const title = forking
      ? '正在从这条回复创建新对话…'
      : (forkingResponse !== null || threadActionBusy)
        ? '正在处理会话操作…'
        : busy
          ? '请等待当前发送完成…'
          : !connected
            ? 'Codex 服务端尚未连接'
            : '以该回合为结尾创建新对话（之后的回合不会带入）'
    return h('div', { className: 'cdx-msg-actions' },
      h(P.Button, {
        key: 'copy',
        variant: 'ghost', size: 'sm',
        className: 'cdx-msg-action',
        'aria-label': copied ? '已复制这条回复' : '复制这条回复',
        title: copied ? '已复制到剪贴板' : '复制这条回复的文本',
        icon: h(copied ? P.IconCheckOutlineRegular : P.IconCopyOutlineRegular, { size: 14 }),
        onClick: () => { void copyResponseText(item.text, copyKey) },
      }, copied ? '已复制' : '复制'),
      h(P.Button, {
        key: 'fork',
        variant: 'ghost', size: 'sm',
        className: 'cdx-msg-action',
        'aria-label': forking ? '分叉中：正在从这条回复创建新对话' : '从此回复分叉',
        'aria-busy': forking,
        title,
        disabled: locked || !connected,
        icon: h(P.IconBranchOutlineRegular, { size: 14 }),
        onClick: () => { void forkFromResponse(thread, turn) },
      }, forking ? '分叉中…' : '从此回复分叉'))
  }

  const renderItems = (thread) => {
    const turns = Array.isArray(thread.turns) ? thread.turns : []
    const hideToolActivity = hiddenToolActivitySet.has(thread.id)
    const searchHitKey = searchJump && thread.id === searchJump.threadId ? findSearchMessageKey(thread, searchJump.query) : ''
    const nodes = []
    for (const turn of turns) {
      const items = Array.isArray(turn.items) ? turn.items : []
      const isLastTurn = turn === turns[turns.length - 1]
      const running = turn.status === 'inProgress'
      const finalAgent = !running && thread.ephemeral !== true ? finalAgentMessageOfTurn(turn) : null
      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        if (hideToolActivity && isToolActivityItem(item)) continue
        const streaming = running && isLastTurn && i === items.length - 1
        const actions = finalAgent && item === finalAgent ? renderResponseActions(thread, turn, finalAgent) : null
        const timeMs = itemMessageTimeMs(thread.id, turn.id, item, messageTimesRef.current)
        const turnModel = turnModelFor(thread.id, turn, turnModelsRef.current)
        const itemKey = `${turn.id}-${item && item.id}`
        const node = renderItem(item, itemKey, { streaming, actions, cwd: typeof thread.cwd === 'string' ? thread.cwd : '', timeMs, turnModel, models, searchHit: itemKey === searchHitKey })
        if (node) nodes.push(node)
      }
      for (const pendingSteer of pendingSteers) {
        if (pendingSteer.threadId !== thread.id || pendingSteer.turnId !== turn.id) continue
        const pendingAttachments = Array.isArray(pendingSteer.attachments) ? pendingSteer.attachments : []
        nodes.push(h('div', { className: 'cdx-msg-user cdx-msg-pending', key: `steer-${pendingSteer.id}` },
          h('div', { className: 'cdx-msg-user-stack' },
            pendingSteer.text !== '' ? h(P.UserMessageBubble, { className: 'cdx-bubble' }, pendingSteer.text) : null,
            h(UserMessageImages, { paths: pendingAttachments.filter((attachment) => attachment && attachment.image === true).map((attachment) => attachment.path).filter(Boolean) }),
            h(UserMessageFiles, { files: pendingAttachments.filter((attachment) => attachment && attachment.image !== true).map((attachment) => ({ name: attachment.name, path: attachment.path })) }))))
      }
      if (turn.error && typeof turn.error.message === 'string' && turn.error.message !== '') {
        nodes.push(h('div', { className: 'cdx-msg-error', key: `${turn.id}-err` }, turn.error.message))
      }
      if (Array.isArray(turn.plan) && turn.plan.length > 0) {
        nodes.push(h('div', { className: 'cdx-plan-card', key: `${turn.id}-plan` },
          h('div', { className: 'cdx-plan-title' }, h(P.IconPlanOutlineRegular, { size: 14 }), '计划'),
          turn.plan.map((step, index) => {
            const rec = asRecord(step) || {}
            const status = rec.status
            const state = status === 'completed' ? 'done' : status === 'inProgress' ? 'ongoing' : 'idle'
            return h('div', { className: 'cdx-plan-step', key: index },
              h(P.StateDot, { state, size: 12 }),
              h('span', { className: 'cdx-plan-step-text' }, typeof rec.step === 'string' ? rec.step : (typeof rec.text === 'string' ? rec.text : JSON.stringify(rec))))
          })))
      }
    }
    const trackedTurnId = activeTurnIdsRef.current.get(thread.id) || ''
    const busy = threadBusyState(thread, trackedTurnId, submittingThreadIdsRef.current.has(thread.id))
    if (busy) {
      const liveThreadStatus = liveThreadStatusesRef.current.get(thread.id)
      const waitingKind = waitingThreadKind(pending, thread.id, liveThreadStatus !== undefined ? liveThreadStatus : thread.status)
      const activeStatus = activeTurnModelStatus({
        connected: Boolean(statusRef.current && statusRef.current.connected),
        threadId: thread.id,
        activeTurnId: trackedTurnId,
        submitting: submittingThreadIdsRef.current.has(thread.id),
        record: activeModelsRef.current.get(thread.id) || null,
        models,
      })
      const thinkingText = thinkingIndicatorText(waitingKind, activeStatus.text)
      nodes.push(h('div', {
        className: `cdx-thinking${waitingKind === '' ? '' : ' waiting'}`,
        key: 'cdx-thinking',
        role: 'status',
        'aria-live': 'polite',
        'aria-atomic': 'true',
      },
        h('span', { className: 'cdx-thinking-text', title: thinkingText }, thinkingText),
        h('span', { className: 'cdx-thinking-dots', 'aria-hidden': 'true' }, [0, 1, 2].map((index) => h('span', { key: index })))))
    }
    return nodes
  }

  const cwdDisplay = activeThread
    ? (typeof activeThread.cwd === 'string' && activeThread.cwd !== '' ? activeThread.cwd : '')
    : (newCwd || (workspaceCwd === '' ? defaultNewCwdFor() : ((status && status.config && status.config.defaultCwd) || '')))
  const settingsPermissionLabel = currentModeOption ? currentModeOption.text : (modeId || '未设置')
  const settingsModified = (planAvailable && collabMode === 'plan') || (modeId !== '' && modeId !== ':workspace')
  const settingsButtonTitle = `对话设置（权限：${settingsPermissionLabel}${planAvailable && collabMode === 'plan' ? '；计划模式已开启' : ''}）`
  const pinnedSet = useMemo(() => new Set(pinnedIds), [pinnedIds])
  const hiddenToolActivitySet = useMemo(() => new Set(hiddenToolActivityIds), [hiddenToolActivityIds])
  const activeThreadId = activeThread && typeof activeThread.id === 'string' ? activeThread.id : ''
  const activeThreadHideToolActivity = activeThreadId !== '' && hiddenToolActivitySet.has(activeThreadId)
  const toolActivityForNewThread = !selectedId
  const showToolActivitySettings = toolActivityForNewThread || Boolean(selectedId && activeThread)
  const settingsToolActivityHidden = toolActivityForNewThread ? newThreadHideToolActivity : activeThreadHideToolActivity
  const pendingThreadCounts = useMemo(() => {
    const counts = new Map()
    for (const request of pending) {
      const id = pendingRequestThreadId(request)
      if (id === '') continue
      counts.set(id, (counts.get(id) || 0) + 1)
    }
    return counts
  }, [pending])
  const statusWaitingKinds = useMemo(() => {
    const candidates = new Map()
    const addCandidate = (thread) => {
      if (!thread || typeof thread.id !== 'string' || thread.id === '') return
      const existing = candidates.get(thread.id)
      if (!existing || (thread.updatedAt || 0) > (existing.updatedAt || 0)) candidates.set(thread.id, thread)
    }
    for (const thread of threads) addCandidate(thread)
    for (const thread of serverSearchResults) addCandidate(thread)
    const kinds = new Map()
    for (const thread of candidates.values()) {
      const liveStatus = liveThreadStatusesRef.current.get(thread.id)
      const kind = waitingKindForStatus(liveStatus !== undefined ? liveStatus : thread.status)
      if (kind !== '') kinds.set(thread.id, kind)
    }
    return kinds
  }, [threads, serverSearchResults, threadActivityVersion])
  const pendingExtraCount = useMemo(() => {
    let count = 0
    for (const id of statusWaitingKinds.keys()) {
      if (!pendingThreadCounts.has(id)) count += 1
    }
    return count
  }, [statusWaitingKinds, pendingThreadCounts])
  const pendingIndicatorCount = pending.length + pendingExtraCount
  const pendingThreads = useMemo(
    () => filteredThreads
      .filter((t) => pendingThreadCounts.has(t.id) || statusWaitingKinds.has(t.id))
      .sort((a, b) => (Number(pinnedSet.has(b.id)) - Number(pinnedSet.has(a.id))) || compareSearchThreads(a, b, effectiveThreadSort)),
    [filteredThreads, pendingThreadCounts, statusWaitingKinds, pinnedSet, effectiveThreadSort])
  const nonPendingThreads = useMemo(
    () => filteredThreads.filter((t) => !pendingThreadCounts.has(t.id) && !statusWaitingKinds.has(t.id)),
    [filteredThreads, pendingThreadCounts, statusWaitingKinds])
  const pinnedThreads = useMemo(
    () => nonPendingThreads.filter((t) => pinnedSet.has(t.id)).sort((a, b) => compareSearchThreads(a, b, effectiveThreadSort)),
    [nonPendingThreads, pinnedSet, effectiveThreadSort])
  const normalThreads = useMemo(() => nonPendingThreads.filter((t) => !pinnedSet.has(t.id)), [nonPendingThreads, pinnedSet])
  const normalGroups = groupThreads(normalThreads)
  const orderedNormalGroups = effectiveThreadSort === 'oldest' ? [...normalGroups].reverse() : normalGroups
  const groups = [
    ...(pendingThreads.length > 0 ? [{ label: '待处理', items: pendingThreads }] : []),
    ...(pinnedThreads.length > 0 ? [{ label: '置顶', items: pinnedThreads }] : []),
    ...orderedNormalGroups,
  ]
  const canFork = Boolean(selectedId && activeThread)
  const loadErrorVisible = Boolean(!loadingThread && !activeThread && selectedId && threadLoadError && threadLoadError.threadId === selectedId)

  const setSidebarWidth = (value, persist = false) => {
    const width = clampSidebarWidth(value, layoutWidthRef.current)
    sidebarPreferredWidthRef.current = width
    setSidebarPreferredWidth(width)
    if (persist) saveSidebarPreferredWidth(sidebarStorageObject(), width)
  }
  const toggleSidebarCollapsed = () => {
    if (mobileLayout) return
    const next = !sidebarCollapsed
    if (next) {
      if (sidebarDragRef.current) {
        sidebarDragRef.current = null
        setSidebarResizing(false)
        saveSidebarPreferredWidth(sidebarStorageObject(), sidebarPreferredWidthRef.current)
      }
      const toggle = sidebarToggleRef.current
      if (toggle && typeof toggle.focus === 'function') toggle.focus()
    }
    setSidebarCollapsed(next)
    saveSidebarCollapsed(sidebarStorageObject(), next)
  }
  const pointerSidebarWidth = (event) => {
    const root = rootRef.current
    const left = root && typeof root.getBoundingClientRect === 'function' ? root.getBoundingClientRect().left : 0
    return Number(event.clientX) - left
  }
  const startSidebarResize = (event) => {
    if (mobileLayout || (event.button !== undefined && event.button !== 0)) return
    if (event.preventDefault) event.preventDefault()
    const pointerId = event.pointerId ?? 1
    sidebarDragRef.current = { pointerId }
    setSidebarResizing(true)
    try {
      if (event.currentTarget && typeof event.currentTarget.setPointerCapture === 'function') {
        event.currentTarget.setPointerCapture(pointerId)
      }
    } catch { /* 合成事件或已丢失的指针无法捕获时仍使用本元素上的事件 */ }
    setSidebarWidth(pointerSidebarWidth(event), false)
  }
  const moveSidebarResize = (event) => {
    const drag = sidebarDragRef.current
    if (!drag || drag.pointerId !== (event.pointerId ?? 1)) return
    if (event.preventDefault) event.preventDefault()
    setSidebarWidth(pointerSidebarWidth(event), false)
  }
  const finishSidebarResize = (event) => {
    const drag = sidebarDragRef.current
    if (!drag || drag.pointerId !== (event.pointerId ?? 1)) return
    if (event.type !== 'pointercancel') setSidebarWidth(pointerSidebarWidth(event), false)
    sidebarDragRef.current = null
    setSidebarResizing(false)
    try {
      if (event.currentTarget && typeof event.currentTarget.releasePointerCapture === 'function') {
        event.currentTarget.releasePointerCapture(drag.pointerId)
      }
    } catch { /* 浏览器可能已自动释放指针捕获 */ }
    saveSidebarPreferredWidth(sidebarStorageObject(), sidebarPreferredWidthRef.current)
  }
  const handleSidebarCaptureLoss = (event) => {
    const drag = sidebarDragRef.current
    if (!drag || drag.pointerId !== (event.pointerId ?? 1)) return
    sidebarDragRef.current = null
    setSidebarResizing(false)
    saveSidebarPreferredWidth(sidebarStorageObject(), sidebarPreferredWidthRef.current)
  }
  const resizeSidebarFromKeyboard = (event) => {
    if (mobileLayout) return
    const widths = {
      ArrowLeft: sidebarWidth - SIDEBAR_KEYBOARD_STEP,
      ArrowRight: sidebarWidth + SIDEBAR_KEYBOARD_STEP,
      Home: MIN_SIDEBAR_WIDTH,
      End: sidebarMax,
    }
    if (!(event.key in widths)) return
    if (event.preventDefault) event.preventDefault()
    setSidebarWidth(widths[event.key], true)
  }
  const beginBackSwipe = (event) => {
    if (!mobileLayout || pane !== 'chat' || sidebarSwipeRef.current !== null) return
    if (event.isPrimary === false) return
    if (event.button !== undefined && event.button !== 0) return
    const clientX = Number(event.clientX)
    const clientY = Number(event.clientY)
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return
    const pointerId = event.pointerId ?? 1
    const swipe = { pointerId, startX: clientX, startY: clientY, dragging: false, detachFallback: null }
    sidebarSwipeRef.current = swipe
    let captured = false
    try {
      const target = event.currentTarget
      if (target && typeof target.setPointerCapture === 'function') {
        target.setPointerCapture(pointerId)
        captured = typeof target.hasPointerCapture === 'function' ? target.hasPointerCapture(pointerId) : true
      }
    } catch { /* 无法捕获时退回窗口级监听，指针离开手势区后仍可收尾 */ }
    if (!captured && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      const handleWindowMove = (nativeEvent) => { moveBackSwipe(nativeEvent) }
      const handleWindowEnd = (nativeEvent) => { finishBackSwipe(nativeEvent) }
      const detachFallback = () => {
        window.removeEventListener('pointermove', handleWindowMove)
        window.removeEventListener('pointerup', handleWindowEnd)
        window.removeEventListener('pointercancel', handleWindowEnd)
      }
      window.addEventListener('pointermove', handleWindowMove, { passive: false })
      window.addEventListener('pointerup', handleWindowEnd)
      window.addEventListener('pointercancel', handleWindowEnd)
      swipe.detachFallback = detachFallback
      if (sidebarSwipeRef.current !== swipe) detachFallback()
    }
  }
  const moveBackSwipe = (event) => {
    const swipe = sidebarSwipeRef.current
    if (!swipe || swipe.pointerId !== (event.pointerId ?? 1)) return
    if (!swipe.dragging) {
      if (!swipeBackDragStarted(swipe.startX, swipe.startY, event.clientX, event.clientY)) return
      swipe.dragging = true
    }
    if (event.preventDefault) event.preventDefault()
  }
  const finishBackSwipe = (event) => {
    const swipe = sidebarSwipeRef.current
    if (!swipe || swipe.pointerId !== (event.pointerId ?? 1)) return
    const detachFallback = swipe.detachFallback
    const shouldOpen = event.type !== 'pointercancel'
      && swipe.dragging
      && swipeBackShouldOpen(swipe.startX, swipe.startY, event.clientX, event.clientY)
    sidebarSwipeRef.current = null
    if (typeof detachFallback === 'function') detachFallback()
    try {
      if (event.currentTarget && typeof event.currentTarget.releasePointerCapture === 'function') {
        event.currentTarget.releasePointerCapture(swipe.pointerId)
      }
    } catch { /* 浏览器可能已自动释放指针捕获 */ }
    if (shouldOpen && mobileLayout && pane === 'chat') {
      if (event.preventDefault) event.preventDefault()
      setPane('list')
    }
  }
  const handleBackSwipeCaptureLoss = (event) => {
    const swipe = sidebarSwipeRef.current
    if (!swipe || swipe.pointerId !== (event.pointerId ?? 1)) return
    sidebarSwipeRef.current = null
    if (typeof swipe.detachFallback === 'function') swipe.detachFallback()
  }
  const pageHref = typeof window !== 'undefined' && window && window.location ? window.location.href : ''

  return h('div', {
    className: `cdx-root${sidebarResizing ? ' resizing' : ''}`,
    'data-mobile-pane': pane,
    ref: rootRef,
    style: { '--cdx-sidebar-width': `${sidebarWidth}px` },
  },
    h('style', null, CSS),
    mobileLayout && pane === 'chat' ? h('div', {
      className: 'cdx-side-swipe-edge',
      'aria-hidden': 'true',
      onPointerDown: beginBackSwipe,
      onPointerMove: moveBackSwipe,
      onPointerUp: finishBackSwipe,
      onPointerCancel: finishBackSwipe,
      onLostPointerCapture: handleBackSwipeCaptureLoss,
    }) : null,
    // ---- side ----
    h('aside', { className: `cdx-side${sidebarRail ? ' collapsed' : ''}` },
      h('div', { className: 'cdx-side-head' },
        h('div', { className: 'cdx-brand-row' },
          h('span', { className: 'cdx-brand' }, h(CodexMark, { size: 18 }), 'Codex'),
          h('div', { className: 'cdx-side-head-actions' },
            h(P.Tooltip, { key: 'archived', label: archivedView ? '返回对话列表' : '查看已归档对话', side: 'bottom', portal: true },
              h(P.Button, {
                variant: 'ghost', size: 'sm', className: 'cdx-icon-btn cdx-side-archived',
                'aria-label': archivedView ? '返回对话列表' : '查看已归档对话',
                'aria-pressed': archivedView ? 'true' : 'false',
                icon: h(P.IconArchiveOutlineRegular, { size: 16 }),
                onClick: toggleArchivedView,
              })),
            h(P.Tooltip, { key: 'refresh', label: archivedView ? '刷新已归档对话' : '刷新会话列表', side: 'bottom', portal: true },
              h(P.Button, {
                variant: 'ghost', size: 'sm', className: 'cdx-icon-btn cdx-side-refresh',
                'aria-label': archivedView ? '刷新已归档对话' : '刷新会话列表',
                icon: h(P.IconRefreshOutlineRegular, { size: 16 }),
                onClick: () => {
                  if (archivedView) void loadArchivedThreads()
                  else void loadThreads()
                  void loadModels()
                  void refreshStatus()
                },
              })),
            !mobileLayout ? h(P.Tooltip, {
              key: 'collapse',
              label: sidebarCollapsed ? '展开会话列表' : '收起会话列表',
              side: 'bottom',
              portal: true,
            }, h(P.Button, {
              variant: 'ghost', size: 'sm', className: 'cdx-icon-btn cdx-side-toggle',
              ref: sidebarToggleRef,
              'aria-label': sidebarCollapsed ? '展开会话列表' : '收起会话列表',
              'aria-expanded': !sidebarCollapsed,
              icon: h(P.IconPanelLeftOutlineRegular, { size: 16 }),
              onClick: toggleSidebarCollapsed,
            })) : null)),
        h('div', { className: 'cdx-workspace-row' },
          h('span', { className: 'cdx-workspace-caption' }, '工作区'),
          h(WorkspacePicker, {
            value: workspacePickerValue,
            options: workspaceOptions,
            onChange: handleWorkspaceChange,
            icon: selectedWorkspaceKey === '' ? h(P.IconWorkspaceTreeOutlineRegular, { size: 15 }) : h(P.IconFolderCloseRegular, { size: 15 }),
            ariaLabel: `切换工作区，当前：${selectedWorkspaceLabel}`,
            display: selectedWorkspaceLabel,
          })),
        h(P.Button, {
          variant: 'outline', size: 'md', className: 'cdx-new-btn',
          icon: h(P.IconPlusOutlineRegular, { size: 16 }),
          onClick: startNew,
        }, '新对话'),
        !archivedView ? h('div', { className: 'cdx-search-row' },
          h(P.Input, {
            className: 'cdx-search',
            ref: searchInputRef,
            icon: h(P.IconSearchOutlineRegular, { size: 16 }),
            placeholder: '搜索对话与消息',
            value: search,
            onChange: (event) => setSearch(event.target.value),
            'aria-label': '搜索对话与消息',
          }),
          search !== '' ? h(P.Button, {
            variant: 'ghost', size: 'sm', className: 'cdx-search-clear',
            'aria-label': '清空搜索',
            title: '清空搜索',
            icon: h(P.IconCloseOutlineRegular, { size: 14 }),
            onClick: clearSearch,
          }) : null) : null,
        !archivedView && searchQuery !== '' ? h('div', { className: 'cdx-search-options' },
          h('span', { className: 'cdx-search-options-label' }, '排序'),
          h(MenuPicker, {
            value: searchSort,
            options: searchSortOptions(),
            onChange: handleSearchSortChange,
            icon: h(P.IconChevronsUpDownOutlineRegular, { size: 14 }),
            ariaLabel: `搜索排序，当前：${searchSortLabel(searchSort)}`,
            display: searchSortLabel(searchSort),
            triggerClassName: 'cdx-search-sort-trigger',
          })) : null,
        !archivedView && searchQuery !== '' ? h('div', { className: 'cdx-search-date-box' },
          h('div', { className: 'cdx-search-dates' },
            h('label', { className: 'cdx-search-date' },
              h('span', { className: 'cdx-search-date-label', 'aria-hidden': 'true' }, '从'),
              h('input', {
                type: 'date',
                className: 'cdx-search-date-input cdx-search-date-from',
                ref: searchFromRef,
                value: searchFrom,
                max: searchTo || undefined,
                'aria-label': '搜索起始日期',
                title: '搜索起始日期',
                'aria-invalid': searchDatesInvalid ? 'true' : undefined,
                'aria-describedby': searchDatesInvalid ? 'cdx-search-date-error' : undefined,
                onChange: (event) => setSearchFrom(validSearchDate(event.target.value)),
              })),
            h('label', { className: 'cdx-search-date' },
              h('span', { className: 'cdx-search-date-label', 'aria-hidden': 'true' }, '至'),
              h('input', {
                type: 'date',
                className: 'cdx-search-date-input cdx-search-date-to',
                value: searchTo,
                min: searchFrom || undefined,
                'aria-label': '搜索结束日期',
                title: '搜索结束日期',
                'aria-invalid': searchDatesInvalid ? 'true' : undefined,
                'aria-describedby': searchDatesInvalid ? 'cdx-search-date-error' : undefined,
                onChange: (event) => setSearchTo(validSearchDate(event.target.value)),
              })),
            searchDateFilterActive ? h(P.Button, {
              variant: 'ghost', size: 'sm', className: 'cdx-search-date-clear',
              'aria-label': '清除日期筛选',
              title: '清除日期筛选',
              icon: h(P.IconCloseOutlineRegular, { size: 12 }),
              onClick: clearSearchDates,
            }) : null),
          searchDatesInvalid ? h('div', { id: 'cdx-search-date-error', className: 'cdx-search-date-error', role: 'alert' }, '起始日期不能晚于结束日期。') : null) : null,
        h('div', { className: 'cdx-status-line', title: status && status.url ? status.url : '' },
          h(StatusDot, { status }), connectionText(status)),
        !archivedView && pendingIndicatorCount > 0 ? h('button', {
          type: 'button', className: 'cdx-pending-hint',
          onClick: () => {
            if (pending.length === 0) {
              const firstWaiting = pendingThreads[0] || threads.find((thread) => statusWaitingKinds.has(thread.id))
              if (firstWaiting) {
                void openThread(firstWaiting.id)
                return
              }
            }
            if (pane === 'list') forceScrollRef.current = true
            setPane('chat')
          },
        }, h(P.StateDot, { state: 'warning', size: 10 }), `待处理请求 ${pendingIndicatorCount}`) : null),
      h('div', { className: 'cdx-list' },
        archivedView ? h('div', { className: 'cdx-archived-view' },
          h('div', { className: 'cdx-archived-head' },
            h('span', { className: 'cdx-archived-heading' }, '已归档对话'),
            visibleArchivedThreads.length > 0 ? h('span', { className: 'cdx-archived-count' }, `已加载 ${visibleArchivedThreads.length} 个`) : null),
          archivedError !== '' ? h('div', { className: 'cdx-list-search-error', role: 'alert' }, archivedError) : null,
          archivedLoading ? h('div', { className: 'cdx-list-search-status', role: 'status' }, '正在加载已归档对话…') : null,
          !archivedLoading && visibleArchivedThreads.length === 0 && archivedError === '' ? h('div', { className: 'cdx-list-empty' }, selectedWorkspaceKey === '' ? '还没有已归档的对话。' : '该工作区还没有已归档的对话。') : null,
          visibleArchivedThreads.map((thread) => h('div', { key: thread.id, className: 'cdx-archived-row', title: threadTitle(thread) },
            h('div', { className: 'cdx-archived-main' },
              h('span', { className: 'cdx-archived-row-title' }, threadTitle(thread)),
              h('span', { className: 'cdx-archived-row-meta' }, [thread.model ? `${thread.model} · ` : '', formatRelative(thread.updatedAt)].join(''))),
            h(P.Button, {
              variant: 'outline', size: 'sm', className: 'cdx-archived-restore',
              'aria-label': archivedBusyId === thread.id ? `正在取消归档：${threadTitle(thread)}` : `取消归档：${threadTitle(thread)}`,
              disabled: archivedBusyId !== '',
              onClick: () => { void unarchiveThread(thread.id) },
            }, archivedBusyId === thread.id ? '取消归档中…' : '取消归档'))),
          archivedNextCursor || archivedLoadingMore || archivedLoadMoreError ? h('div', { className: 'cdx-list-more' },
            archivedLoadMoreError ? h('div', { className: 'cdx-list-more-error', role: 'alert' }, `加载更多已归档对话失败：${archivedLoadMoreError}`) : null,
            archivedNextCursor ? h(P.Button, {
              variant: 'outline', size: 'sm', className: 'cdx-load-more',
              'aria-label': archivedLoadingMore ? '正在加载更多已归档对话' : (archivedLoadMoreError ? '重试加载更多已归档对话' : '加载更多已归档对话'),
              disabled: archivedLoadingMore,
              onClick: () => { void loadMoreArchivedThreads() },
            }, archivedLoadingMore ? '加载中…' : (archivedLoadMoreError ? '重试加载更多' : '加载更多已归档对话')) : null) : null) : null,
        !archivedView && listError ? h('div', { className: 'cdx-list-empty' }, listError) : null,
        !archivedView && !listError && searchLoadingVisible ? h('div', { className: 'cdx-list-search-status', role: 'status' }, '正在搜索全部会话…') : null,
        !archivedView && !listError && searchErrorVisible !== '' ? h('div', { className: 'cdx-list-search-error', role: 'alert' }, `搜索全部会话失败：${searchErrorVisible}（仅显示已加载匹配）`) : null,
        !archivedView && !listError && filteredThreads.length === 0 && searchQuery !== '' && !searchLoadingVisible && searchEmptyText !== '' ? h('div', { className: 'cdx-list-empty' }, searchEmptyText) : null,
        !archivedView && !listError && searchQuery === '' && threads.length > 0 && selectedWorkspaceKey !== '' && filteredThreads.length === 0 ? h('div', { className: 'cdx-list-empty' }, '当前工作区还没有 Codex 对话。新对话会使用此工作目录。') : null,
        !archivedView && !listError && threads.length === 0 && searchQuery === '' ? h('div', { className: 'cdx-list-empty' }, status && status.connected ? '还没有 Codex 对话。新对话会保存在 Codex 服务端。' : '连接 Codex 服务端后显示历史对话。') : null,
        !archivedView ? groups.map((group) => h('div', { key: group.label },
          h('div', { className: 'cdx-group' }, group.label),
          group.items.map((thread) => {
            const pendingCount = pendingThreadCounts.get(thread.id) || 0
            const statusWaitingKind = statusWaitingKinds.get(thread.id) || ''
            const pinned = pinnedSet.has(thread.id)
            const liveStatus = liveThreadStatusesRef.current.get(thread.id)
            const running = resolveThreadRunning(thread, liveStatus, submittingThreadIdsRef.current.has(thread.id))
            const snippet = searchQuery !== '' && serverSearchQuery === searchQuery && serverSearchError === ''
              ? (serverSearchSnippets.get(thread.id) || '')
              : ''
            return h('div', {
              key: thread.id,
              className: `cdx-thread${thread.id === selectedId ? ' selected' : ''}${pinned ? ' pinned' : ''}${running ? ' running' : ''}`,
            },
              h('a', {
                className: 'cdx-thread-open',
                href: threadUrlWithId(pageHref, thread.id),
                'aria-current': thread.id === selectedId ? 'page' : undefined,
                'aria-busy': running ? 'true' : 'false',
                onClick: (event) => {
                  if (!plainPrimaryClick(event)) return
                  event.preventDefault()
                  void openThread(thread.id, searchQuery)
                },
                title: threadTitle(thread),
              },
                h('span', { className: 'cdx-thread-main' },
                  h('span', { className: 'cdx-thread-title' }, threadTitle(thread)),
                  snippet !== '' ? h('span', { className: 'cdx-search-snippet', title: snippet },
                    splitSearchSnippet(snippet, searchQuery).map((part, index) => part.match
                      ? h('mark', { key: `search-mark-${index}` }, part.text)
                      : part.text)) : null,
                  h('span', { className: 'cdx-thread-meta' },
                    pendingCount > 0 ? h('span', { className: 'cdx-thread-pending', role: 'img', title: `有待处理请求（${pendingCount}）`, 'aria-label': `有待处理请求（${pendingCount}）` }, h(P.StateDot, { state: 'warning', size: 10 }))
                      : statusWaitingKind !== '' ? h('span', { className: 'cdx-thread-pending', role: 'img', title: statusWaitingKind === 'input' ? '等待你的回答' : '等待你的审批', 'aria-label': statusWaitingKind === 'input' ? '等待你的回答' : '等待你的审批' }, h(P.StateDot, { state: 'warning', size: 10 })) : null,
                    thread.model ? h('span', null, thread.model) : null,
                    running ? h('span', { className: 'cdx-thread-activity' },
                      h('span', { className: 'cdx-thread-spinner', 'aria-hidden': 'true' }, h(P.IconLoadingOutlineRegular, { size: 12 })),
                      h('span', null, '运行中')) : null)),
                h('span', { className: 'cdx-thread-time' }, formatRelative(thread.updatedAt))),
              h('button', {
                type: 'button',
                className: `cdx-thread-pinbtn${pinned ? ' pinned' : ''}`,
                'data-thread-id': thread.id,
                'aria-label': `${pinned ? '取消置顶' : '置顶对话'}：${threadTitle(thread)}`,
                title: `${pinned ? '取消置顶' : '置顶对话'}：${threadTitle(thread)}`,
                onClick: (event) => {
                  if (event && event.detail === 0) pinFocusRequestRef.current = thread.id
                  togglePinned(thread.id)
                },
              }, h(pinned ? P.IconPinFillRegular : P.IconPinOutlineRegular, { size: 15 })))
          }))) : null,
        !archivedView && !listError && searchQuery === '' && (threadNextCursor || threadsLoadingMore || loadMoreError) ? h('div', { className: 'cdx-list-more' },
          loadMoreError ? h('div', { className: 'cdx-list-more-error', role: 'alert' }, `加载更多失败：${loadMoreError}`) : null,
          threadNextCursor ? h(P.Button, {
            variant: 'outline', size: 'sm', className: 'cdx-load-more',
            'aria-label': threadsLoadingMore ? '正在加载更多会话' : (loadMoreError ? '重试加载更多' : '加载更多会话'),
            disabled: threadsLoadingMore,
            onClick: () => { void loadMoreThreads() },
          }, threadsLoadingMore ? '加载中…' : (loadMoreError ? '重试加载更多' : '加载更多会话')) : null) : null),
      h('div', { className: 'cdx-side-foot', title: (status && status.codexHome) || '' },
        status && status.config && status.config.appServerUrl ? status.config.appServerUrl : '未配置服务地址')),
    sidebarRail ? null : !mobileLayout ? h('div', {
      className: 'cdx-side-resizer',
      role: 'separator',
      'aria-orientation': 'vertical',
      'aria-label': '调整会话列表宽度',
      'aria-valuemin': MIN_SIDEBAR_WIDTH,
      'aria-valuemax': sidebarMax,
      'aria-valuenow': sidebarWidth,
      'aria-valuetext': `${sidebarWidth} 像素`,
      tabIndex: 0,
      title: '拖动调整会话列表宽度（方向键微调）',
      onPointerDown: startSidebarResize,
      onPointerMove: moveSidebarResize,
      onPointerUp: finishSidebarResize,
      onPointerCancel: finishSidebarResize,
      onLostPointerCapture: handleSidebarCaptureLoss,
      onKeyDown: resizeSidebarFromKeyboard,
    }) : null,
    // ---- main ----
    h('section', { className: 'cdx-main' },
      h('header', { className: 'cdx-header' },
        h('div', { className: 'cdx-title-row' },
          h('div', { className: 'cdx-title-cluster' },
            h(P.Button, {
              variant: 'ghost', size: 'sm', className: 'cdx-back-btn',
              'aria-label': '返回会话列表',
              icon: h(P.IconChevronLeftOutlineRegular, { size: 16 }),
              onClick: () => setPane('list'),
            }),
            h('span', { className: 'cdx-title', title }, title),
            displayModel ? h(P.Tag, { tone: 'neutral', className: 'cdx-model-badge' }, threadModelLabel) : null),
          h('div', { className: 'cdx-header-right' },
            h('span', { className: 'cdx-conn', title: connectionText(status) }, h(StatusDot, { status }), h('span', { className: 'cdx-conn-label' }, status && status.connected ? '已连接' : (status && status.state === 'connecting' ? '连接中' : '未连接'))),
            selectedId && activeThread ? h(ThreadActionsMenu, {
              busy: threadActionBusy,
              pinned: pinnedSet.has(selectedId),
              hideToolActivity: activeThreadHideToolActivity,
              onTogglePin: () => togglePinned(selectedIdRef.current),
              onToggleToolActivity: () => toggleToolActivity(activeThreadId),
              onRename: () => setRenameOpen(true),
              onFork: () => { void forkThread() },
              onCopyId: () => { void copyThreadId() },
              onCopyLink: () => { void copyThreadLink() },
              onCopyCwd: () => { void copyThreadCwd() },
              cwd: activeThread.cwd,
              onCopyMarkdown: (value) => { void copyThreadMarkdown(value) },
              onDownloadMarkdown: (value, title) => { downloadThreadMarkdown(value, title) },
              thread: activeThread,
              onCompact: () => { void compactThread() },
              compactDisabled: busy || turnRunning || forkingResponse !== null || activeTurn === null,
              onArchive: () => { void archiveThread() },
              onDelete: () => setDeleteOpen(true),
            }) : null)),
        usageLimitWarning ? h('div', { className: 'cdx-usage-limit', role: 'alert', 'aria-atomic': 'true' },
          h('strong', { className: 'cdx-usage-limit-title' }, '已达到用量上限'),
          h('span', { className: 'cdx-usage-limit-detail' }, usageLimitWarningText(usageLimitWarning))) : null,
        h('div', { className: 'cdx-tabs' }, h('span', { className: 'cdx-tab active' }, '对话'))),
      h('div', { className: 'cdx-scroll', id: 'cdx-message-scroll', ref: scrollRef, onScroll: handleScroll },
        h('div', { className: 'cdx-column' },
          loadingThread ? h('div', { className: 'cdx-loading' }, '正在加载会话…') : null,
          loadErrorVisible ? h('div', { className: 'cdx-load-error', role: 'alert', 'aria-atomic': 'true' },
            h('div', { className: 'cdx-load-error-title' }, '加载会话失败'),
            h('div', { className: 'cdx-load-error-text' }, threadLoadError.message),
            h(P.Button, {
              variant: 'outline', size: 'md', className: 'cdx-load-retry',
              'aria-label': '重试加载会话',
              icon: h(P.IconRefreshOutlineRegular, { size: 14 }),
              onClick: () => { if (selectedId) void openThread(selectedId) },
            }, '重试')) : null,
          !loadingThread && !activeThread && !loadErrorVisible ? h('div', { className: 'cdx-welcome' },
            h('div', { className: 'cdx-welcome-mark' }, h(CodexMark, { size: 44 })),
            h('div', { className: 'cdx-welcome-title' }, 'Codex'),
            h('div', { className: 'cdx-welcome-sub' }, '对话与历史由独立 Codex 服务端保存。在下方输入消息开始，或从会话列表打开已有对话。')) : null,
          activeThread ? renderItems(activeThread) : null)),
      h('div', { className: 'cdx-composer-wrap' },
        activeThread && showJumpToBottom ? h(P.Button, {
          variant: 'outline', size: 'sm', className: 'cdx-jump-bottom',
          'aria-label': '回到底部',
          'aria-controls': 'cdx-message-scroll',
          title: '滚动到最新消息',
          icon: h(P.IconChevronDownOutlineRegular, { size: 14 }),
          onClick: jumpToBottom,
        }, '回到底部') : null,
        h('div', { className: 'cdx-composer-column' },
          accountBannerVisible ? h('div', { className: 'cdx-account-banner' },
            h('span', { className: 'cdx-account-banner-text', role: 'status' },
              accountView.login ? '完成 ChatGPT 登录以连接账户。' : '需要登录 Codex；历史会话仍可查看。'),
            h(P.Button, {
              variant: 'ghost', size: 'sm', className: 'cdx-account-banner-btn',
              'aria-label': accountView.login ? '打开对话设置查看登录码' : '打开对话设置登录 ChatGPT',
              onClick: () => setSettingsOpen(true),
            }, accountView.login ? '查看登录' : '登录')) : null,
          copyNotice ? h('div', { className: 'cdx-copy-notice', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' },
            h('span', { className: 'cdx-copy-notice-icon', 'aria-hidden': 'true' }, h(P.IconCheckOutlineRegular, { size: 14 })),
            h('span', { className: 'cdx-copy-notice-text' }, copyNotice)) : null,
          alert ? h('div', { className: 'cdx-alert' },
            h('span', { className: 'cdx-alert-text' }, alert),
            h(P.Button, {
              variant: 'ghost', size: 'sm', className: 'cdx-alert-close',
              'aria-label': '关闭提示',
              icon: h(P.IconCloseOutlineRegular, { size: 14 }),
              onClick: () => setAlert(''),
            })) : null,
          catalogNotice ? h('div', {
            className: `cdx-catalog-notice ${catalogNotice.tone}`,
            role: catalogNotice.role,
            'aria-live': catalogNotice.tone === 'loading' ? 'polite' : undefined,
            'aria-atomic': 'true',
          },
            h('span', { className: 'cdx-catalog-notice-text' }, catalogNotice.text),
            catalogNotice.retryable ? h(P.Button, {
              variant: 'ghost', size: 'sm', className: 'cdx-catalog-retry',
              'aria-label': '重试刷新模型目录',
              onClick: () => { void loadModels() },
            }, '重试') : null) : null,
          pending.length > 0 ? h('div', { className: 'cdx-pending-header' },
            h('span', { className: 'cdx-pending-title', 'aria-live': 'polite' }, `待处理请求 ${pending.length}`),
            h(P.Button, {
              variant: 'ghost', size: 'sm', className: 'cdx-pending-toggle',
              'aria-expanded': !pendingCollapsed,
              'aria-controls': 'cdx-pending-list',
              'aria-label': pendingCollapsed ? '展开待处理请求' : '收起待处理请求',
              title: pendingCollapsed ? '展开待处理请求' : '收起待处理请求',
              icon: h(pendingCollapsed ? P.IconChevronDownOutlineRegular : P.IconChevronUpOutlineRegular, { size: 14 }),
              onClick: () => setPendingCollapsed((value) => !value),
            }, pendingCollapsed ? '展开' : '收起')) : null,
          pending.length > 0 ? h('div', { className: 'cdx-approvals', id: 'cdx-pending-list', hidden: pendingCollapsed },
            pending.map((request) => h(ServerRequestCard, {
              key: request.requestId,
              request,
              busy: responding,
              onRespond: answerRequest,
              onError: rejectRequest,
              thread: activeThread,
            }))) : null,
          h('div', {
            className: `cdx-composer${dragActive && !busy && !uploadingAttachment && forkingResponse === null ? ' drop-target' : ''}`,
            onDragEnter: handleComposerDragEnter,
            onDragOver: handleComposerDragOver,
            onDragLeave: handleComposerDragLeave,
            onDrop: handleComposerDrop,
          },
            h('input', {
              className: 'cdx-file-input',
              ref: fileInputRef,
              type: 'file',
              multiple: true,
              tabIndex: -1,
              'aria-hidden': 'true',
              onChange: handleAttachmentInput,
            }),
            attachments.length > 0 ? h('div', { className: 'cdx-attachments', role: 'list', 'aria-label': '附件' },
              attachments.map((attachment) => h('div', { key: attachment.path, className: 'cdx-attachment', role: 'listitem' },
                attachment.image === true
                  ? h('img', {
                    className: 'cdx-attachment-thumb',
                    src: localFileMediaUrl(attachment.path),
                    alt: '',
                    loading: 'lazy',
                    decoding: 'async',
                    onLoad: () => notifyAttachmentMediaLayout(false),
                    onError: () => notifyAttachmentMediaLayout(true),
                  })
                  : h('span', { className: 'cdx-attachment-fileicon', 'aria-hidden': 'true' }, h(P.IconPaperclipOutlineRegular, { size: 15 })),
                h('span', { className: 'cdx-attachment-name', title: attachment.name }, attachment.name),
                h('span', { className: 'cdx-attachment-size' }, formatAttachmentSize(attachment.size)),
                h(P.Button, {
                  variant: 'ghost', size: 'sm', className: 'cdx-attachment-remove',
                  'aria-label': `移除附件 ${attachment.name}`,
                  title: '移除附件',
                  icon: h(P.IconCloseOutlineRegular, { size: 12 }),
                  onClick: () => removeAttachment(attachment.path),
                })))) : null,
            h('textarea', {
              className: 'cdx-textarea',
              ref: textareaRef,
              rows: 1,
              placeholder: status && status.connected ? '给 Codex 发消息…' : 'Codex 服务端未连接…',
              value: draft,
              onChange: (event) => {
                resetPromptHistoryNavigation()
                storeDraft(draftKeyRef.current, event.target.value)
              },
              onPaste: handlePromptPaste,
              onKeyDown: (event) => {
                if (navigatePromptHistory(event)) return
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  void handleSend()
                }
              },
            }),
            h('div', { className: 'cdx-composer-bar' },
              h('div', { className: 'cdx-composer-meta' },
                h(P.Button, {
                  variant: 'ghost', size: 'sm', className: 'cdx-attach-btn',
                  'aria-label': uploadingAttachment ? '正在上传附件' : '添加附件',
                  'aria-busy': uploadingAttachment,
                  title: uploadingAttachment ? '正在上传附件…' : '添加附件（最多 12 个，单个不超过 10 MiB）',
                  disabled: busy || uploadingAttachment || forkingResponse !== null,
                  icon: h(P.IconPaperclipOutlineRegular, { size: 15 }),
                  onClick: () => { if (fileInputRef.current) fileInputRef.current.click() },
                }, '附件'),
                modelOptions.length > 0 ? h(MenuPicker, {
                  value: selectedModel,
                  options: modelOptions,
                  onChange: handleModelChange,
                  ariaLabel: `模型，当前：${threadModelLabel}`,
                  display: threadModelLabel || '模型',
                  triggerClassName: 'cdx-model-trigger',
                  footer: modelCatalogFooter,
                }) : null,
                h(P.Button, {
                  variant: 'ghost', size: 'sm',
                  className: `cdx-settings-btn${settingsModified ? ' active' : ''}`,
                  icon: h(P.IconSlidersTwoOutlineRegular, { size: 15 }),
                  'aria-label': '对话设置',
                  'aria-haspopup': 'dialog',
                  'aria-expanded': settingsOpen,
                  title: settingsButtonTitle,
                  onClick: () => setSettingsOpen(true),
                }, '设置')),
              h('div', { className: 'cdx-composer-send' },
                turnRunning && draft.trim() === '' && attachments.length === 0
                  ? h(P.Button, {
                    variant: 'primary', size: 'md', className: 'cdx-send stop',
                    'aria-label': forkingResponse !== null ? '正在分叉对话' : busy ? '正在发送追加指令' : '停止这一回合',
                    title: forkingResponse !== null ? '正在分叉对话…' : busy ? '正在发送追加指令…' : '停止这一回合',
                    disabled: busy || forkingResponse !== null,
                    icon: h(P.IconStopFillRegular, { size: 14 }),
                    onClick: () => { void stopTurn() },
                  })
                  : h(P.Button, {
                    variant: 'primary', size: 'md', className: 'cdx-send',
                    'aria-label': forkingResponse !== null ? '正在分叉对话' : turnRunning ? '追加指令' : '发送',
                    title: forkingResponse !== null ? '正在分叉对话…' : turnRunning ? '追加到正在运行的回合（不中断任务）' : '发送',
                    disabled: busy || uploadingAttachment || forkingResponse !== null || (draft.trim() === '' && attachments.length === 0) || !(status && status.connected),
                    icon: h(P.IconSendOutlineRegular, { size: 18 }),
                    onClick: () => { void handleSend() },
                  })))),
          h('div', { className: 'cdx-composer-foot' }, 'Enter 发送（运行中则追加指令）· Shift+Enter 换行 · 会话与历史由 Codex 保存')))),
    settingsOpen ? h(P.Modal, {
      open: true,
      onClose: () => setSettingsOpen(false),
      title: '对话设置',
      description: '修改会立即用于后续回合；模型仍在输入框旁切换。',
      closeLabel: '关闭',
      className: 'cdx-settings-dialog',
      contentClassName: 'cdx-settings-content',
      footer: [
        h(P.Button, { key: 'done', variant: 'primary', size: 'md', onClick: () => setSettingsOpen(false) }, '完成'),
      ],
    }, h('div', { className: 'cdx-settings-body' }, [
      h(SettingsRow, {
        key: 'activeTurn', title: '当前回合', description: '运行中回合实际使用的模型与推理强度；打开设置会重试读取。',
      }, h('span', {
        className: 'cdx-settings-active-turn',
        title: activeTurnStatus.text,
        'aria-label': `当前回合：${activeTurnStatus.text}`,
      }, activeTurnStatus.text)),
      h(SettingsRow, {
        key: 'modelCatalog',
        title: '模型目录',
        description: catalogMenuSummaryText(catalogStatus, Array.isArray(models) ? models.length : 0),
      }, h(P.Button, {
        variant: 'ghost', size: 'sm', className: 'cdx-settings-refresh-models',
        icon: h(P.IconRefreshOutlineRegular, { size: 15 }),
        'aria-label': '刷新模型目录',
        'aria-busy': catalogRefresh.busy ? 'true' : undefined,
        title: '重新加载模型目录',
        disabled: catalogRefresh.disabled,
        onClick: () => { void loadModels() },
      }, catalogRefresh.text)),
      permissionOptions.length > 0 ? h(SettingsRow, {
        key: 'permission', title: '权限模式', description: '决定 Codex 可读取、修改文件或执行命令的范围。',
      }, h(MenuPicker, {
        value: modeId,
        options: permissionOptions,
        onChange: handleModeChange,
        icon: currentModeOption ? currentModeOption.triggerIcon : permissionVisual(modeId, null).triggerIcon,
        ariaLabel: `权限模式，当前：${currentModeOption ? currentModeOption.text : modeId}`,
        side: 'bottom', align: 'end', triggerClassName: 'cdx-settings-picker',
      })) : null,
      planAvailable ? h(SettingsRow, {
        key: 'plan', title: '计划模式', description: '先澄清需求并制定计划，不直接执行。',
      }, h(P.Switch, {
        checked: collabMode === 'plan',
        label: '计划模式',
        disabled: !selectedModel,
        title: collabMode === 'plan' ? '计划模式：先澄清需求并制定计划，不直接执行' : '切换到计划模式',
        onChange: (next) => { if (next !== (collabMode === 'plan')) togglePlanMode() },
      })) : null,
      effortOptions.length > 0 ? h(SettingsRow, {
        key: 'effort', title: '推理强度', description: '控制当前模型用于推理的强度。',
      }, h(MenuPicker, {
        value: selectedEffort, options: effortOptions, onChange: handleEffortChange,
        icon: h(P.IconThinkOutlineRegular, { size: 14 }),
        ariaLabel: `推理强度，当前：${effortLabel(selectedEffort)}`,
        display: effortLabel(selectedEffort),
        side: 'bottom', align: 'end', triggerClassName: 'cdx-settings-picker',
      })) : null,
      h(SettingsRow, {
        key: 'summary', title: '推理摘要', description: '控制回复中展示的推理摘要详细程度。',
      }, h(MenuPicker, {
        value: selectedSummary, options: reasoningSummaryOptions(), onChange: handleSummaryChange,
        icon: h(P.IconWrapLinesOutlineRegular, { size: 14 }),
        ariaLabel: `推理摘要，当前：${reasoningSummaryLabel(selectedSummary)}`,
        display: reasoningSummaryLabel(selectedSummary),
        side: 'bottom', align: 'end', triggerClassName: 'cdx-settings-picker',
      })),
      modelOptions.length > 0 || selectedModel ? h(SettingsRow, {
        key: 'serviceTier', title: '服务档位', description: '选择服务端支持的响应速度档位。',
      }, h(MenuPicker, {
        value: selectedServiceTier, options: serviceTierOptions, onChange: handleServiceTierChange,
        icon: h(P.IconGaugeOutlineRegular, { size: 14 }),
        ariaLabel: `服务档位，当前：${serviceTierLabel}`,
        display: serviceTierLabel,
        side: 'bottom', align: 'end', triggerClassName: 'cdx-settings-picker',
      })) : null,
      h(SettingsRow, {
        key: 'personality',
        title: '人格',
        description: personalityAvailable ? '控制回复的语气与风格；默认沿用服务端设置。' : '当前模型不支持人格设置。',
      }, h(MenuPicker, {
        value: selectedPersonality, options: personalityOptions(), onChange: handlePersonalityChange,
        icon: h(P.IconAgentPresetOutlineRegular, { size: 14 }),
        ariaLabel: `人格，当前：${personalityLabel(selectedPersonality)}`,
        display: personalityLabel(selectedPersonality),
        disabled: !personalityAvailable,
        side: 'bottom', align: 'end', triggerClassName: 'cdx-settings-picker',
      })),
      showToolActivitySettings ? h(SettingsRow, {
        key: 'toolActivity',
        title: '工具活动',
        description: toolActivityForNewThread
          ? (settingsToolActivityHidden
            ? '新对话默认隐藏工具活动；工具仍会运行，只影响本页显示。'
            : '新对话默认显示命令执行、文件更改与工具调用卡片；隐藏后工具仍会运行，只影响本页显示。')
          : (activeThreadHideToolActivity
            ? '当前对话已隐藏工具活动；工具仍会运行，只影响本页显示。'
            : '显示命令执行、文件更改与工具调用卡片；隐藏后工具仍会运行。'),
      }, h(P.Switch, {
        checked: !settingsToolActivityHidden,
        label: '显示工具活动',
        className: 'cdx-settings-tool-activity',
        title: toolActivityForNewThread
          ? (settingsToolActivityHidden ? '新对话默认隐藏工具活动，点击改为显示' : '新对话默认显示工具活动，点击改为隐藏')
          : (activeThreadHideToolActivity ? '当前对话已隐藏工具活动，点击显示' : '隐藏当前对话中的工具活动'),
        onChange: (next) => {
          if (toolActivityForNewThread) {
            if (next === newThreadHideToolActivity) setNewThreadHideToolActivity(!next)
          } else if (next === activeThreadHideToolActivity) {
            toggleToolActivity(activeThreadId)
          }
        },
      })) : null,
      activeThread
        ? h(SettingsRow, {
          key: 'cwd', title: '工作目录', description: cwdDisplay || '未设置',
        }, cwdDisplay ? h(P.Button, {
          variant: 'outline', size: 'sm', className: 'cdx-settings-cwd-btn',
          'aria-label': `修改工作目录，当前：${cwdDisplay}`,
          title: `修改此对话后续回合的工作目录（当前：${cwdDisplay}）`,
          disabled: cwdSaving,
          onClick: () => { setSettingsOpen(false); openCwdDialog() },
        }, '更改…') : null)
        : h(SettingsRow, {
          key: 'cwd-new',
          title: '工作目录',
          description: h(react.Fragment, null,
            '新对话使用的工作目录；留空使用默认目录。',
            newCwdDirectory.error ? h('div', { className: 'cdx-dialog-error cdx-settings-cwd-error', id: 'cdx-settings-cwd-directory-error', role: 'alert' }, newCwdDirectory.error) : null),
          stacked: true,
        }, h('div', { className: 'cdx-cwd-row cdx-settings-cwd-row' },
          h(P.Input, {
            ref: newCwdInputRef,
            className: 'cdx-cwd-field cdx-settings-cwd-field',
            icon: h(P.IconFolderOpenRegular, { size: 16 }),
            value: newCwd,
            placeholder: '工作目录（默认主目录）',
            title: '新对话的工作目录',
            'aria-label': '新对话的工作目录',
            onChange: (event) => { setNewCwd(event.target.value); newCwdRef.current = event.target.value; newCwdDirectory.clearError() },
          }),
          typeof renderFactorySlot === 'function' ? h(P.Button, {
            variant: 'outline', size: 'md', className: 'cdx-dir-picker-btn cdx-settings-cwd-browse-btn',
            ref: newCwdDirectory.browseRef,
            'data-directory-action': 'new-cwd',
            'aria-label': '从目录选择新对话的工作目录', title: '从目录选择新对话的工作目录',
            'aria-haspopup': 'dialog', 'aria-expanded': newCwdDirectory.open,
            icon: h(P.IconFolderOpenRegular, { size: 16 }),
            onClick: newCwdDirectory.openPicker,
          }) : null)),
      h('div', { key: 'account', className: 'cdx-account-section', 'aria-labelledby': 'cdx-account-title' },
        h('h3', { id: 'cdx-account-title', className: 'cdx-account-title' }, 'OpenAI 账户'),
        h('p', { className: 'cdx-account-status', role: 'status', 'aria-live': 'polite' }, accountStatusLabel),
        h('div', { className: 'cdx-account-actions' },
          h(P.Button, {
            variant: 'outline', size: 'sm', className: 'cdx-account-btn',
            disabled: !accountView.online || accountView.busy || Boolean(accountView.login),
            title: accountView.account && !accountView.needsSignIn ? '登录另一个 ChatGPT 账户' : '使用 ChatGPT 设备码登录',
            onClick: () => { void codexAccount.start() },
          }, accountSignInLabel),
          h(P.Button, {
            variant: 'ghost', size: 'sm', className: 'cdx-account-refresh',
            disabled: !accountView.online || accountView.busy || accountView.checking,
            title: '重新检查账户状态',
            onClick: () => { void codexAccount.refresh() },
          }, accountView.checking ? '正在检查…' : '检查账户'),
          accountView.account ? h(P.Button, {
            variant: 'ghost', size: 'sm', className: 'cdx-danger-btn cdx-account-logout',
            disabled: !accountView.online || accountView.busy || accountView.checking || Boolean(accountView.login),
            title: '退出 OpenAI 账户登录',
            onClick: () => setLogoutOpen(true),
          }, '退出登录') : null),
        accountView.login ? h('div', { className: 'cdx-account-login' },
          h('div', { className: 'cdx-account-code-row' },
            h('code', { className: 'cdx-account-code', 'aria-label': 'ChatGPT 登录码' }, accountView.login.userCode),
            h(P.Button, {
              variant: 'outline', size: 'sm', className: 'cdx-account-copy',
              title: '复制登录码',
              onClick: () => { void codexAccount.copy() },
            }, '复制登录码')),
          h('a', {
            className: 'cdx-account-link', href: accountView.login.verificationUrl,
            target: '_blank', rel: 'noopener noreferrer', referrerPolicy: 'no-referrer',
            title: '打开 ChatGPT 登录页面',
          }, '打开登录页面'),
          h('p', { className: 'cdx-account-note' }, `登录码有效期还剩 ${codexAccount.loginRemainingMinutes} 分钟。在登录页面输入并授权后，这里会自动检查账户。`),
          h(P.Button, {
            variant: 'ghost', size: 'sm', className: 'cdx-account-cancel',
            disabled: !accountView.online || accountView.busy,
            title: '取消本次登录',
            onClick: () => { void codexAccount.cancel() },
          }, '取消登录')) : null,
        h('p', { className: 'cdx-account-message', ref: accountMessageRef, role: 'status', 'aria-live': 'polite' }, accountView.message)),
    ])) : null,
    newCwdDirectory.flow,
    workspaceManagerOpen ? h(WorkspaceManagerDialog, {
      open: true,
      options: workspaceOptions,
      hiddenWorkspaces: hiddenWorkspaceOptions,
      currentWorkspaceId: selectedWorkspaceKey,
      canResetOrder: workspaceRegistry.order.length > 0,
      onAdd: addManagedWorkspace,
      onRename: renameManagedWorkspace,
      onReorder: reorderManagedWorkspaces,
      onSetDefault: setDefaultManagedWorkspace,
      onRemove: removeManagedWorkspace,
      onRestore: restoreManagedWorkspace,
      onRestoreAll: restoreAllManagedWorkspaces,
      onResetOrder: resetManagedWorkspaceOrder,
      onClose: closeWorkspaceManager,
      renderFactorySlot,
    }) : null,
    cwdOpen ? h(CwdDialog, {
      renderFactorySlot,
      initial: cwdInitial,
      busy: cwdSaving,
      error: cwdError,
      onCancel: closeCwdDialog,
      onSubmit: (value) => { void saveWorkingFolder(value) },
      onEdit: () => { if (cwdError !== '') setCwdError('') },
    }) : null,
    h(RenameDialog, {
      open: renameOpen,
      initial: activeThread ? (activeThread.name || '') : '',
      busy: threadActionBusy,
      onCancel: () => { if (!threadActionBusy) setRenameOpen(false) },
      onSubmit: (name) => { void renameThread(name) },
    }),
    h(ConfirmDeleteDialog, {
      open: deleteOpen,
      busy: threadActionBusy,
      onCancel: () => { if (!threadActionBusy) setDeleteOpen(false) },
      onConfirm: () => { void deleteThread() },
    }),
    h(ConfirmLogoutDialog, {
      open: logoutOpen,
      busy: codexAccount.state.busy && codexAccount.state.busyAction === 'logout',
      unavailable: !codexAccount.state.online || codexAccount.state.checking || Boolean(codexAccount.state.login),
      onCancel: () => { if (!(codexAccount.state.busy && codexAccount.state.busyAction === 'logout')) setLogoutOpen(false) },
      onConfirm: () => { void confirmLogout() },
    }))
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

function CodexPanel(props) {
  return h(CodexPanelBoundary, null, h(CodexPage, { renderFactorySlot: props && props.renderFactorySlot }))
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

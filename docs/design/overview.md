# dsh-codex 设计总览

## 目标 / 非目标

**目标**
- 在 DSH Web 左栏增加 Codex 标签页，主面板渲染一套仿 DSH Web 风格的独立 Codex 对话界面。
- 对话、流式输出、工具执行卡片、审批、会话列表与历史全部来自独立的 Codex app-server；插件不依赖 DSH 会话日志/Agent 运行时，也不保存 Codex 历史。
- 把官方 `codex` CLI 封装成 DSH Agent 工具，供 Agent 发起/续接 Codex 对话，并查看线程列表与历史摘要。
- 不负责网络代理本身：Codex 服务端与 CLI 经 `~/.codex/.env` → workbench 出口网关 `127.0.0.1:21013` 出网；插件不做代理预检。

**非目标**
- 管理 Codex 的进程生命周期、登录态、配置、代理或网络策略（由独立的服务端与 `momojie-assistant/ops/home/codex/` 自启脚本负责）。
- 把 Codex 网页内容写入 DSH 会话或出现在 DSH 会话列表里。
- 替换/魔改 Codex 的模型或工具策略；插件只调用 Codex 公开的 app-server JSON-RPC 与 `codex exec`。

## 组成

```
浏览器（DSH Web page）
  └─ Client 半部：@momojie-s/dsh-codex/client
       ├─ sidebar.panellist 图标（id=codex，locale 标签「Codex」）
       └─ main keyed slot `codex`：CodexPage（React）
             │ 同源 HTTP：/api/plugin-codex/status、/events(SSE)、/rpc、/respond
             ▼
DSH Host（web profile 内的插件宿主半部）
  ├─ CodexBridge：WebSocket 客户端 → ws://127.0.0.1:21015（JSON-RPC over WS）
  ├─ HTTP 路由（ctx.webServer.register，默认 required 鉴权）
  └─ 工具注册：agent/created → codex_exec / codex_threads
             │
             ├── WebSocket JSON-RPC ──► 独立 codex app-server（常驻，自启任务）
             └── 子进程 `codex -a never exec [resume] --remote ws://127.0.0.1:21015 --json …`
                                           │
                                           ▼
                         Codex 自己的会话存储 / 登录态 / 模型配置
                                   │ 网络
                                   ▼
                         ~/.codex/.env → http://127.0.0.1:21013（workbench 网关）
```

## 关键机制

### 独立 Codex app-server
- 由 `Codex AppServer AutoStart` 计划任务登录自启：`node codex.js app-server --listen ws://127.0.0.1:21015`，只绑回环、无鉴权。
- 插件加载时 `CodexBridge.start()` 建立 WebSocket，发送 `initialize`（`clientInfo` 自报 `dsh_codex`）后收 `initialized`；断线按 1s→2s→4s→8s→10s 退避重连，重连后重新握手。
- 多个 DSH 页面/重载共享同一个 app-server 与同一个线程存储；DSH 重启不打断 Codex 回合。

### Host 路由（`/api/plugin-codex`）
- `GET /status`：桥接状态快照 + 当前 volatile 配置（appServerUrl/codexBin/defaultCwd）。
- `GET /events`：SSE，首帧推当前状态与挂起的服务端请求，随后实时转发所有桥接事件（状态、通知、server request、server request resolved）。心跳注释每 15 秒。
- `POST /rpc`：白名单转发浏览器发起的 JSON-RPC（thread/start|resume|fork|list|read|archive|unarchive|name/set|turns/list|items/list|items/read、turn/start|steer|interrupt、model/list、account/read、collaborationMode/list、config/read 等）；返回 `{ok, result}` 或 `{ok:false, error:{message,code,data}}`。
- `POST /respond`：浏览器对服务端反向请求（命令/文件审批）的应答；映射回原 JSON-RPC id。
- 路由由 `ctx.webServer.register` 注册，沿用 DSH 的默认 `required` 鉴权与来源检查。

### 服务端反向请求
- Codex app-server 发来带 `id` 且有 `method` 的 JSON-RPC 请求时，`CodexBridge` 分配短 id（`s1`、`s2`…）挂起并广播 `server-request`。
- 浏览器应答后 Host 用原 `id` 回发 `{result}` 或 `{error}`；收到 Codex 的 `serverRequest/resolved` 通知（`requestId` = 原 rpc id）或连接断开时清理挂起项并广播。
- 第一版 UI 可决定：命令执行/文件改动审批（accept / acceptForSession / decline / cancel）；权限、提问等其它请求回 JSON-RPC error 并提示去 CLI 处理。

### 浏览器页面
- 通过 `ctx.slots.inject('main' / 'sidebar.panellist')` 注册；没有使用 Harness Client 包作为模块依赖，仅通过 loader 的 `require('react')` 取 React。
- 外观抄 DSH Web：`--dsw-*` 主题变量；用户气泡 `--cdx-user-bubble`（由 `--dsw-alias-state-business-primary` 与底色 mix 出来的浅蓝，浅色主题实测 rgb(237,243,254)，与 DSH 一致）；助手 markdown 无气泡、14px/24px；输入框圆角 28px、居中最大宽 1794px；消息区最大宽 1760px、左右 32px 内边距；头部 76px 高、标题 + 「对话」tab 样式。
- 状态归并（重要）：`turn/completed` 通知的 `turn.items` 只包含最后一条 agentMessage（实测），所以本地按 turnId/itemId 累积合并，不得用通知里的 Turn.items 覆盖本地条目；历史刷新用独立的 `thread/read includeTurns` 结果整体替换。
- 流式通知：`item/agentMessage/delta` 追加到对应 agentMessage；`item/reasoning/summaryTextDelta|textDelta` 落到临时字段，`item/completed` 用最终 reasoning 条目覆盖；`item/commandExecution/outputDelta` 追加输出；`item/fileChange/patchUpdated` 更新 changes。
- 新建对话：首次发送时 `thread/start {cwd, model}` → `turn/start {threadId, input:[{type:'text',text}], model}`，线程立即加入左侧列表。
- 打开历史线程：`thread/resume {threadId}`（返回含 turns 的线程）。断线重连后若当前有选中线程则 `thread/read includeTurns` 重新同步，弥补断线期间漏掉的通知。

### CLI 工具
- `codex_exec`：`codex -a never exec [resume <sessionId>] --remote <appServerUrl> --json --skip-git-repo-check [--model <model>]`，prompt 永远经 stdin 传入（不拼到命令行）。
- Windows 上 `codex` 通常是 npm `.cmd` 垫片：代码显式用 `cmd.exe /d /s /c "<line>"`（`windowsVerbatimArguments: true`）执行，避免 `shell:true` 的拼接告警；`.js` 入口用当前 node 直接跑；`.exe` 直接 spawn。
- 解析 `--json` 的 JSONL：`thread.started`→threadId；`item.completed` 且 `item.type === 'agent_message'`→收集答复；`turn.completed`→usage；`error`/`turn.failed`→错误；保留 stderr 与退出码。超时（默认 15 分钟）或 `AbortSignal` 时结束整棵进程树。
- `codex_threads`：`list` 通过桥接 `thread/list`，`read` 通过 `thread/read includeTurns` 并把每个 turn/item 压缩成简洁摘要（文本截断、只保留最近 12 个 turn、40 个 item）。
- 工具在 `agent/created` 时注册到该 agent 的 `agent.ctx`（和 schedspawn 同一生命周期模式），插件卸载或 agent 销毁都会清理。

### 配置热生效
- 三个字段在 Schemastery 中声明 `.volatile()`；Host 每次读取 `.get()`。`appServerUrl` 变化由 1.5s 轮询检测并调用 `bridge.syncUrl()` 重连；其余字段在下一次使用时读取。
- 客户端通过 `/status` 拿配置；SSE 的 `status` 事件只有桥接状态，客户端合并时保留 `/status` 带来的 `config/plugin` 字段。

## 边界与已知限制

- **代理**：插件不配置、不检查、不代理网络；安全性依赖 Codex 服务端/CLI 读 `~/.codex/.env` 并使用 workbench 网关。改插件配置无法改变出口；要改出口只能改 Codex 配置。
- **审批**：仅实现命令执行 / 文件改动询问；`item/permissions/requestApproval`、`item/tool/requestUserInput`、MCP elicitation 等会被回绝并提示去 CLI，可能导致需要这些交互的 Codex 回合失败（非交互 tool 路径同样会拒绝审批）。
- **历史加载**：`thread/read includeTurns` 在 0.180.0 会触发 `deprecationNotice`（提示改用分页接口）；目前继续使用，后续 Codex 版本若移除需切到 `thread/turns/list` + `thread/items/list`。
- **线程列表分组**：仅按最近活跃时间分「今天/昨天/最近 7 天/更早」；没有服务端搜索框（搜索走 `codex_threads` 工具或 `thread/list searchTerm`）。
- **单连接**：宿主到 app-server 只有一条 WebSocket，多个浏览器标签共享；所有标签都会收到 SSE 广播，审批由最先点击的标签应答，其余标签收到 resolved 后移除。
- **Windows 沙箱命令执行**：Codex app-server 常驻在 S4U 非交互会话时，其沙箱命令 runner 可能需要多次重试才成功（实测一次命令前两次报 `Failed to create unified exec process: timed out after 15000ms connecting runner pipe-in`，之后成功）；这属于 Codex/沙箱环境行为，不是插件的渲染问题。

## 验证锚点

- `node scripts/build.mjs`：tsc 编译 Host → `lib-tmp/`，包裹 Client 为 `window.__ModuleLoader__.load({ id, factory })`，两侧 gate 通过后原子换入 `lib/`。
- `node --test test-*.mjs`：9 项纯逻辑单测（CLI 参数与 JSONL 解析、假 CLI 子进程调用、工具注册与摘要、桥接握手/请求/通知/服务端请求应答/断线）。
- 临时 profile `codex-dev`（`dsh --profile codex-dev --from-default-profile web --port 3099 --no-open`）+ 调试浏览器实测页面与交互；正式安装见 README。

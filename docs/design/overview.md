# dsh-codex 设计总览

## 目标 / 非目标

**目标**
- 在 DSH Web 左栏增加 Codex 标签页，主面板渲染一套与 DSH Web 视觉、交互一致的独立 Codex 对话界面，并适配移动端单列布局；功能参考开源项目 [`sjtrny/codex-web`](https://github.com/sjtrny/codex-web)。
- 对话、流式输出、工具执行卡片、审批、会话列表与历史全部来自独立的 Codex app-server；插件不依赖 DSH 会话日志/Agent 运行时，也不保存 Codex 历史。
- 尽量放开 Codex 自身能力：转发全部应用层 JSON-RPC、启用 experimental API、提供权限模式/计划模式/推理强度选择，并真实应答权限与提问类服务端请求。
- 把官方 `codex` CLI 封装成 DSH Agent 工具，供 Agent 发起/续接 Codex 对话，并查看线程列表与历史摘要。
- 不负责网络代理本身：Codex 服务端与 CLI 经 `~/.codex/.env` → workbench 出口网关 `127.0.0.1:21013` 出网；插件不做代理预检。

**非目标**
- 管理 Codex 的进程生命周期、登录态、配置、代理或网络策略（由独立的服务端与 `momojie-assistant/ops/home/codex/` 自启脚本负责）。
- 把 Codex 网页内容写入 DSH 会话或出现在 DSH 会话列表里。
- 替换/魔改 Codex 的模型或工具策略；插件只调用 Codex 公开的 app-server JSON-RPC 与 `codex exec`。
- 在插件侧维护 RPC 白名单或额外的权限闸门：DSH Web 路由已有登录/鉴权与来源检查，Codex 服务端本身只监听回环。

## 组成

```
浏览器（DSH Web page）
  └─ Client 半部：@momojie-s/dsh-codex/client
       ├─ sidebar.panellist 图标（id=codex，locale 标签「Codex」）
       └─ main keyed slot `codex`：CodexPage（React）
             │ 官方组件库 @deepseek-ai/dsh-client-ui-primitives（Platform baseline external）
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
- 插件加载时 `CodexBridge.start()` 建立 WebSocket，发送 `initialize`（`clientInfo` 自报 `dsh_codex`，并带 `capabilities: { experimentalApi: true }`）后收 `initialized`；断线按 1s→2s→4s→8s→10s 退避重连，重连后重新握手。
- `experimentalApi` 用来访问 `collaborationMode/list`、计划模式与相关实验能力；Codex 服务端不支持这些能力时对应列表为空、UI 自动隐藏相关控件。
- 多个 DSH 页面/重载共享同一个 app-server 与同一个线程存储；DSH 重启不打断 Codex 回合。

### Host 路由（`/api/plugin-codex`）
- `GET /status`：桥接状态快照 + 当前 volatile 配置（appServerUrl/codexBin/defaultCwd）。
- `GET /events`：SSE，首帧推当前状态与挂起的服务端请求，随后实时转发所有桥接事件（状态、通知、server request、server request resolved）。心跳注释每 15 秒。
- `POST /rpc`：把浏览器发起的 JSON-RPC **全部透传**给 Codex app-server（不再维护方法白名单），返回 `{ok, result}` 或 `{ok:false, error:{message,code,data}}`。路由沿用 DSH Web 的登录/鉴权；这样 Codex 新增的线程操作、配置、搜索、目标、技能、MCP 状态等能力无需插件逐版本放行。
- `POST /respond`：浏览器对服务端反向请求（命令/文件审批、权限请求、提问等）的应答；映射回原 JSON-RPC id，支持 `result` 与 `error` 两种应答。
- 路由由 `ctx.webServer.register` 注册，沿用 DSH 的默认 `required` 鉴权与来源检查。

### 服务端反向请求
- Codex app-server 发来带 `id` 且有 `method` 的 JSON-RPC 请求时，`CodexBridge` 分配短 id（`s1`、`s2`…）挂起并广播 `server-request`。
- 浏览器应答后 Host 用原 `id` 回发 `{result}` 或 `{error}`；收到 Codex 的 `serverRequest/resolved` 通知（`requestId` = 原 rpc id）或连接断开时清理挂起项并广播。
- 浏览器端的请求卡片：
  - 命令执行审批：按 `availableDecisions` 动态生成按钮，支持 `accept`、`acceptForSession`、`decline`、`cancel`、`acceptWithExecpolicyAmendment`、`applyNetworkPolicyAmendment`。
  - 文件改动审批：展示条目的路径/diff（如线程中已有该条目），四种决定同上。
  - 权限请求（`item/permissions/requestApproval`）：解析 `permissions.fileSystem.entries` / legacy `read`/`write` 与 `network.enabled`，允许时回 `{permissions, scope:'turn'|'session'}`，拒绝时回 JSON-RPC error（Codex 将其视为空权限授予）。
  - 用户提问（`item/tool/requestUserInput`）：渲染多问题表单，选项单选 + `isOther` 自由输入 + `isSecret` 密码输入；提交回 `{answers: {[questionId]: {answers:[text]}}}`，跳过时回 JSON-RPC error（Codex 收到空 answers）。
  - 其余请求（如 MCP elicitation、动态工具调用、账号刷新）暂显示通用请求详情并允许拒绝/提示到 CLI；后续可按同一机制补充专用表单。
- **待处理请求标记与排序**：客户端 `pending` 列表由 SSE 的 `server-requests`、`server-request`、`server-request-resolved` 以及应答成功后的本地过滤维护；`pendingThreadCounts` 用 `useMemo` 从每条请求的 `params.threadId`（缺失时回退 `params.conversationId`）提取所属线程并计数。侧栏线程行在 `.cdx-thread-meta` 中渲染 `.cdx-thread-pending`（`role="img"`，`aria-label`/`title` 为「有待处理请求（N）」，内含官方 `StateDot { state: 'warning', size: 10 }`，实测颜色为 `rgb(245, 158, 11)`），可与置顶图标同时显示；只标记对应线程，其他线程不受影响。请求被用户允许/拒绝、或收到服务端 resolved 通知/断线清理后，`pending` 移除该条，计数归零时标记自动消失。没有 `threadId`/`conversationId` 的请求以及不在当前已加载列表中的线程不会出现行内标记，但仍计入侧栏顶部「待处理请求 N」提示和输入区卡片。`pendingThreadCounts` 同时驱动会话列表分组：对搜索过滤后的 `filteredThreads` 先拆出 `pendingThreads`（`pendingThreadCounts` 命中；组内 `pinnedSet` 命中的置顶线程优先，其余按 `updatedAt` 降序），剩余 `nonPendingThreads` 再拆为 `pinnedThreads`（按 `updatedAt` 降序）与 `normalThreads`（继续用 `groupThreads` 按今天/昨天/最近 7 天/更早分组）；最终渲染顺序为「待处理」→「置顶」→ 时间分组，空分组不渲染。请求全部解决后 `pendingThreads` 为空、「待处理」分组消失，线程自动回到原置顶或时间分组；搜索在分组之前进行，因此只展示匹配线程所在分组。

### 浏览器页面
- 通过 `ctx.slots.inject('main' / 'sidebar.panellist')` 注册；bundle 内通过 loader 的 `require('@deepseek-ai/dsh-client-ui-primitives')` 直用官方组件库，`react` 通过 loader 的 `require('react')` 获取；官方组件树由 ErrorBoundary 包住。
- 使用的官方组件：`MarkdownText`（完整 GFM/代码高亮/数学公式）、`UserMessageBubble`、`TerminalBlock`、`DisclosureRow`、`CodeBlock`（diff 模式）、`JsonBlock`、`WebBlock`、`Menu`、`Button`、`Input`、`Tag`、`StateDot`、`Modal`、`Tooltip`、`TextShimmer`、权限图标族与常用图标。样式只使用 `--dsw-*` 主题变量与官方组件自带样式；插件 CSS 主要做布局骨架、间距、响应式与少量触发器配色。
- 外观遵循 DSH Web：用户气泡/助手 Markdown 由官方组件原生渲染；输入框圆角 28px、居中最大宽 1794px；消息区最大宽 1760px、左右 32px 内边距；头部约 76px 高。
- **权限模式**：`permissionProfile/list` 的结果映射为菜单项；内置 `:read-only` → 只读 + `approvalPolicy:'never'`、`:workspace` → 工作区内修改 + `'on-request'`、`:danger-full-access` → 完全访问 + `'never'`；自定义 profile 用服务端 `description`/id 展示并配 `on-request`。新对话在 `thread/start` 传 `permissions` + `approvalPolicy`；每个 `turn/start` 也携带当前 `permissions` + `approvalPolicy`，使已打开线程切换后对后续回合生效。打开线程时从 `thread/resume` 响应的 `activePermissionProfile.id` / `approvalPolicy` / `sandbox` 还原当前选择。
- **模型 / 推理强度 / 计划模式**：`model/list` 提供模型与 `supportedReasoningEfforts`；`turn/start` 传 `model`、`effort`。`collaborationMode/list` 包含 `plan` 时显示「计划」开关（新对话默认 `default`）；每个回合传 `collaborationMode: {mode, settings: {model, reasoning_effort, developer_instructions: null}}`，从而可随时切换计划/默认模式。
- 状态归并（重要）：`turn/completed` 通知的 `turn.items` 只包含最后一条 agentMessage（实测），所以本地按 turnId/itemId 累积合并，不得用通知里的 Turn.items 覆盖本地条目；历史刷新用独立的 `thread/read includeTurns` 结果整体替换。
- 流式通知：`item/agentMessage/delta` 追加到对应 agentMessage；`item/reasoning/summaryTextDelta|textDelta` 落到临时字段，`item/completed` 用最终 reasoning 条目覆盖；`item/commandExecution/outputDelta` 追加输出；`item/fileChange/patchUpdated` 更新 changes。
- 新建对话：首次发送时 `thread/start {cwd, model, permissions, approvalPolicy}` → `turn/start {threadId, input, model, effort, permissions, approvalPolicy, collaborationMode}`，线程立即加入左侧列表。
- **工作目录编辑**：活动对话的输入框元信息区把 `thread.cwd` 渲染成可点击按钮（`aria-label` 带当前路径；已有对话不再回退到 `newCwd` 或默认目录，缺失 cwd 时不渲染按钮），点击打开官方 `Modal` + `Input` 对话框 `CwdDialog`。对话框仅在打开时条件挂载（避免重开第一帧残留上次输入），初值由 `openCwdDialog` 捕获为 `cwdInitial` 并与线程 id `cwdDialogId` 绑定；输入框带 `data-modal-autofocus`、`aria-invalid`、`aria-describedby`（关联提示与错误 `role="alert"`），支持 Enter 提交，样式使用专属 `.cdx-cwd-input`（不改变重命名对话框的官方默认输入样式），`pointer: coarse` 下输入字号统一为 16px。保存前校验非空且为绝对路径（Windows 盘符、POSIX `/` 或 UNC `\\`）；确认后调用 `thread/settings/update { threadId, cwd }`。保存中禁用输入与取消/保存按钮并显示「保存中…」（关闭 X 的 `onClose` 为空操作），成功后更新 `activeThread.cwd` 与 `threads` 摘要，若服务端 `thread/settings/updated` 已先到达则采用其中的规范化路径；失败时保留对话框并内联显示错误，继续编辑时清除旧错误；取消不清空原有目录也不发送请求。`thread/settings/updated` 通知现在读取 `params.threadSettings`（兼容 `params.settings`）并只同步 `cwd` 到活动线程与列表，**不再**调用 `applyThreadResult`，避免服务端的已存设置把用户尚未发送的本地模型/推理强度/权限/计划模式选择改回旧值；`applyThreadResult` 仍用于打开线程/新建/fork 响应，并兼容 `reasoningEffort` 与 `effort` 字段。修改不会移动文件，也不影响正在运行的回合；没有提供恢复默认目录按钮（`cwd` 只接受绝对路径）。
- **运行中追加指令（`turn/steer`）**：`turnRunning` 由当前线程最后一个 turn 的 `status === 'inProgress'` 判定。输入框为空时按钮显示停止（`turn/interrupt`），空草稿按 Enter 直接忽略；运行中输入非空文本时按钮切为「追加指令」，点击或 Enter 走 `turn/steer {threadId, expectedTurnId: activeTurn.id, input:[{type:'text',text}], clientUserMessageId}`，不调用 `turn/start`、不打断任务。发送前在本地 `pendingSteers`（state 与 ref 同步维护）登记乐观消息并立即在对应 turn 末尾渲染（`.cdx-msg-pending` 半透明）；请求在途时停止按钮禁用，避免与 `turn/steer` 抢时序。`item/started` 与 `item/completed` 的 `userMessage` 回声按两阶段匹配消费 pending：先按 `item.id === clientUserMessageId` 精确命中，未命中再对尚未见过该回声 id 的 pending 按文本回退；同一回声只消费一条 pending，并把已出现的回声 id 记入同线程同回合其余 pending 的 `knownUserIds`，避免同文本多条追加、started/completed 成对或原消息重放误消费。被回声命中的 pending id 记入 `echoedSteerIdsRef`；若此后 `turn/steer` 的回执仍失败，界面只提示「追加指令已出现在会话中，但确认响应失败：…」而不恢复草稿。`turn/started`（新回合）与 `turn/completed`、打开线程、新对话、`thread/read` 重连刷新、本地归档/删除及对应服务端通知时清理 pending。`turn/steer` 未被回声确认的失败会移除该 pending，弹出「追加指令失败：…」，并把原文恢复到发起线程的草稿槽（若期间该线程已有新输入，则原文在前、新输入在后并用空行分隔；只有当前草稿槽仍是该线程时才立即显示到输入框，已切到其他会话时只保存到发起线程、不写入当前输入框），随后调用 `thread/read` 刷新可能已过期的回合状态；不自动重试。
- **自动跟随与回到底部**：参考 codex-web 的 `jumpToPresent`/`followPresent`/`handleMessagesScroll`（`static/app.js`）与 `#jump-present`（`static/index.html`）：`NEAR_BOTTOM_PX = 180`，`followPresentRef` 记录是否跟随底部，`lastScrollTopRef` 记录上次滚动位置用于识别尚未派发 scroll 事件的向上滚动，`showJumpToBottom` 控制悬浮按钮，`jumpRequestSeq` 在发送时强制触发一次定位。`.cdx-scroll` 的 `onScroll`（`handleScroll`）在容器有布局尺寸时计算 `distance = scrollHeight - scrollTop - clientHeight` 与 `following = distance < 180`，同步 `followPresentRef.current` 与 `lastScrollTopRef.current`，检测到相对上次位置向上移动超过 1px 时清除 `forceScrollRef.current`，并按 `!following` 显示按钮；容器无布局尺寸（移动端列表页隐藏 `.cdx-main` 时 `clientHeight/scrollHeight` 为 0）则直接忽略，不改写跟随状态。`jumpToBottom()` 先把 `followPresentRef.current` 设为 `true`、`forceScrollRef.current` 设为 `false`，再把 `scrollTop` 设为 `scrollHeight`，同步 `lastScrollTopRef.current` 并隐藏按钮（即时滚动，无平滑动画）。自动滚动 effect 依赖 `[activeThread, pending, pendingSteers, loadingThread, pane, jumpRequestSeq]`：`loadingThread` 为真时只隐藏按钮并返回、**不消费** `forceScrollRef.current`（修复打开长对话时加载占位先触发 effect 把强制滚动机会消耗掉、历史加载后停在顶部的问题）；容器无布局尺寸时返回；若 `!forceScrollRef.current && movedUp && distance >= 180`（`movedUp = scrollTop < lastScrollTopRef.current - 1`，覆盖浏览器已改变 scrollTop 但 scroll 事件尚未派发的竞态）则视为用户已上滚，置 `followPresentRef.current = false`、更新 `lastScrollTopRef`、显示按钮并跳过本次滚动；否则当 `forceScrollRef.current || followPresentRef.current` 时滚动到底部、清零 `forceScrollRef.current`、置 `followPresentRef.current = true`、同步 `lastScrollTopRef` 并隐藏按钮；两者皆假时只同步 `lastScrollTopRef`（不再用 `nearBottom` 重新吸附，防止内容收缩到 180px 内后意外吞掉用户的滚动状态）。因 `followPresentRef` 独立于当前距离，停留在底部时一次较大的流式增量即使把内容撑高超过 180px，effect 仍会跟随到底部；用户离开底部后 `followPresentRef.current` 为 `false`，后续内容增长或收缩都不会自动移动滚动位置，按钮保持显示直到用户回到底部附近或点击按钮。`handleSend` 开始时设置 `forceScrollRef.current = true`、`followPresentRef.current = true` 并递增 `jumpRequestSeq`，因此发送消息或追加指令时会回到底部并恢复跟随；打开/新建/分叉路径设置 `forceScrollRef.current = true`；移动端 `openThread` 检测从列表页返回同一活动线程（`pane === 'list'`）时也置 `forceScrollRef.current = true`；列表页顶部「待处理请求 N」提示按钮（`.cdx-pending-hint`）在 `pane === 'list'` 时点击也会先置 `forceScrollRef.current = true` 再切回对话，两者均通过 effect 的 `pane` 依赖重新定位到底部并隐藏按钮。悬浮按钮只在 `activeThread && showJumpToBottom` 时渲染在 `.cdx-composer-wrap` 内（`P.Button` outline/small + `IconChevronDownOutlineRegular`，文字与 `aria-label` 为「回到底部」，`aria-controls="cdx-message-scroll"`，title 为「滚动到最新消息」），`.cdx-jump-bottom` 绝对定位居中、`top:-44px`、桌面高 32px，≤760px 时 `top:-48px`、高 40px，显式设置发丝边框、白底与阴影，`@media (hover: hover)` 下 hover 保持白底与边框；不改变消息区 DOM 或滚动容器高度。参考库还在滚轮/触摸事件中检测向上意图；本实现不做方向意图检测，也不处理平滑滚动；阈值固定 180px。
- **按会话保存输入草稿**：`draft` state 与 `draftRef` 表示当前输入框文本，`draftKeyRef` 记录当前草稿槽（线程 id 或独立 Symbol `NEW_DRAFT_KEY = Symbol('new-draft')`，不与线程 id 冲突），`threadDraftsRef`（Map）保存各槽未发送文本且不保存空串；`forgottenDraftIdsRef` 记录已归档/删除清理的线程 id，`newSelectionRef` 在每次 `startNew()` 时递增。与参考库相比：参考库每次新选择生成带选择代次的新对话 key 并丢弃上一份新对话草稿；本实现有意简化为固定单新对话槽 `NEW_DRAFT_KEY`，点「新对话」会恢复该槽已有草稿，已在新对话时再次点击会保留而不丢弃。`storeDraft(key, value)` 更新 Map，并在 key 为当前槽时同步 `draftRef`/state（draftRef 不再依赖额外同步 effect）；`switchDraftKey(key)` 先把当前 `draftRef.current` 写回旧槽、清除目标线程 id 在 `forgottenDraftIdsRef` 中的记录，再切换 `draftKeyRef` 并恢复新槽文本；`forgetThreadDraft(id)` 把 id 记入 `forgottenDraftIdsRef`、删除对应槽，若删除的是当前槽则切回 `NEW_DRAFT_KEY` 并恢复新对话草稿。输入框 `onChange` 每次写入 `storeDraft(draftKeyRef.current, value)`。`openThread` 在通过忙碌/重复打开守卫后先 `switchDraftKey(id)`；`startNew` 递增 `newSelectionRef` 后调用 `switchDraftKey(NEW_DRAFT_KEY)`；`forkThread` 与 `forkFromResponse` 成功后切到新线程 id 的槽位，因此原会话草稿留在原会话、新分叉会话不继承；`thread/archived`/`thread/deleted` 通知与本地归档/删除清理路径调用 `forgetThreadDraft(id)`。`handleSend` 开始时记录 `submittedFromNew = selectedIdRef.current === null && draftKeyRef.current === NEW_DRAFT_KEY`、`submittedSelection = newSelectionRef.current` 与 `targetDraftKey`，并只清空发起槽位。从新对话成功 `thread/start` 后：`targetDraftKey` 改为新线程 id；仅当 `submittedFromNew && newSelectionRef.current === submittedSelection` 时，从 `threadDraftsRef.current.get(NEW_DRAFT_KEY)`（只读 Map、不读当前输入框）取出在途输入，删除 `NEW_DRAFT_KEY` 槽并把它迁移到新线程槽（为空则删除新线程槽），且仅当当前仍在 `draftKeyRef === NEW_DRAFT_KEY && selectedIdRef.current === null` 时把 `draftKeyRef` 切到新线程 id（`draftRef` 同步为该迁移文本、保留可见输入）并采用新线程视图（设置 selectedId/activeThread、`applyThreadResult`、切到对话区）；否则不切槽、不改当前输入框或当前线程草稿，也不对新线程视图调用 `applyThreadResult`，只把新线程摘要加入列表并继续用提交时捕获的模型/权限设置调用 `turn/start`。因此新对话首条发送在途时重新点「新对话」（`newSelectionRef` 递增）或切到其他已有草稿的会话，线程返回后不会抢走当前视图，也不会复制/覆盖其他会话草稿；原固定新对话槽中属于新选择的草稿保留。普通发送失败时仅当 `targetDraftKey` 槽为空且不在 `forgottenDraftIdsRef` 中才把原文恢复到该槽；追加指令未被回声确认而失败时把“原文 + 空行 + 该线程槽已有输入（若有）”恢复到 `steeringThreadId` 槽（若该线程未被归档/删除）；`storeDraft` 只在槽仍是当前槽时改写输入框，所以切走后失败不会串到别的会话，已归档/删除的线程也不会因在途失败重新写回草稿。草稿只存在于该页面实例内存，不写入 `localStorage`、Codex 服务端或 DSH 会话，刷新/关闭页面后清空；其他标签页/设备不可见。
- 打开历史线程：`thread/resume {threadId}`（返回含 turns 的线程与当前有效设置）。断线重连后若当前有选中线程则 `thread/read includeTurns` 重新同步，弥补断线期间漏掉的通知。
- 会话列表操作：搜索框做客户端过滤；重命名调用 `thread/name/set`；分叉调用 `thread/fork` 并切到新线程；归档调用 `thread/archive`；删除需确认后调用 `thread/delete`。**置顶对话**：会话操作菜单首项根据置顶状态显示「置顶对话」/「取消置顶」（`IconPinOutlineRegular` / `IconPinFillRegular`），点击只更新本地 `pinnedIds`，不发送任何 Codex 请求；`pinnedIds` 从 `localStorage` 键 `dsh-codex-pinned-threads-v1` 惰性初始化（过滤非空字符串并去重，最多保留 200 条），并在每次变化时写回，存储不可用时退化为当前页面状态；页面监听 `window` 的 `storage` 事件，其他同源标签页修改该键（或清空存储 `key === null`）时重新加载置顶列表。渲染侧先把搜索过滤后的 `filteredThreads` 中 `pendingThreadCounts` 命中的线程拆为「待处理」分组（置顶线程优先，其余按 `updatedAt` 降序），剩余线程再由 `pinnedSet` 拆为置顶（按 `updatedAt` 降序，位于「待处理」分组之后的「置顶」分组）与普通线程（继续按今天/昨天/最近 7 天/更早分组），置顶行在 meta 中显示带 `role="img"` 与「已置顶」标签的置顶图标（meta 内其余文本 span 使用省略号收缩，避免窄侧栏挤压）；在本页归档/删除、以及本页收到归档/删除通知时，从 `pinnedIds` 移除对应 id。置顶与工具活动隐藏列表共用通用助手 `loadStoredIdList(key)`/`saveStoredIdList(key, ids)`（过滤非空字符串并去重、最多 200 条、不可用时退化）。
- **工具活动显示/隐藏**：会话操作菜单第二项按当前对话状态显示「隐藏工具活动」/「显示工具活动」（`IconEyeOffOutlineRegular` / `IconEyeOutlineRegular`）；`hiddenToolActivityIds` 与置顶同样惰性读取 `localStorage` 键 `dsh-codex-tool-activity-hidden-v1`、变化时写回、监听 `storage` 事件同步其他同源标签页，并在本页归档/删除或收到通知时清理对应 id。`renderItems` 中 `hideToolActivity = hiddenToolActivitySet.has(thread.id)`，命中时跳过 `isToolActivityItem(item)` 的条目：允许保留的类型白名单为 `userMessage`、`agentMessage`、`reasoning`、`plan`、`contextCompaction`、`enteredReviewMode`、`exitedReviewMode`，其余类型（`commandExecution`、`fileChange`、`mcpToolCall`、`dynamicToolCall`、`webSearch`、`collabAgentToolCall`、`subAgentActivity`、未知类型以及缺失/非字符串 `type` 的条目）都视为工具活动并隐藏。跳过只影响 `renderItem` 的渲染，不改变线程 items 累积、流式状态、分叉按钮、计划卡片、错误提示与输入区审批/提问；「显示工具活动」立即恢复当前已累积的全部条目。
- **回复操作栏与从指定回复分叉**：对每个 `status !== 'inProgress'` 且非 `ephemeral` 的回合，`finalAgentMessageOfTurn` 选取最终助手回复（优先 `phase === 'final_answer'` 的最后一条，否则最后一条非空 `agentMessage`；实测 Codex 0.180.0 历史条目常无 phase，因此保留回退；`threadSummary` 透传 `ephemeral` 字段，`forkFromResponse` 入口也有同样校验），仅当存在最终回复时在该条消息的 `.cdx-msg-assistant` 下方渲染回复操作栏 `.cdx-msg-actions`，包含「复制」和「从此回复分叉」两个小号 ghost Button（共用 `.cdx-msg-action` 样式：桌面 26px 高、≤760px 34px 高）。「复制」使用 `copyTextToClipboard(text)`：优先 `navigator.clipboard.writeText`，不可用或被拒绝时回退到隐藏 `textarea` + `document.execCommand('copy')`，finally 移除 textarea 并对原 `document.activeElement` 调用 `focus({ preventScroll: true })` 恢复焦点；成功写入原始 `item.text` 后 `copiedResponseKey` 记录该条目的 key（线程/turn/item），按钮切为勾选图标 +「已复制」与对应 aria-label/title，1.5 秒后恢复（新复制会清除上一个定时器，组件卸载时清理）；请求带递增 `copyRequestEpochRef`，异步落定后若代次变化、组件已卸载或已切离发起线程则忽略结果；成功会清掉此前以「复制回复失败：」开头的提示，失败会清掉旧的复制状态/定时器并提示「复制回复失败：…」。成功/失败都不修改会话内容。「复制」不依赖 Codex 服务连接，也不受分叉/发送在途禁用影响。「从此回复分叉」仍按前述逻辑工作（官方 `IconBranchOutlineRegular`）。点击调用 `thread/fork { threadId, lastTurnId: turn.id, deferGoalContinuation: true }`：成功后把新线程加入列表并触发一次 `loadThreads()` 校准、`thread/fork` 返回的线程整体替换为当前活动线程、应用返回的模型/权限设置并切到对话区；若请求返回前用户已切走（`selectedIdRef.current !== sourceThreadId`），只更新会话列表，不把用户拉走。失败时若仍在原对话显示「从回复分叉失败：…」，不改动当前线程。请求在途用 `forkingResponse` + `forkingResponseRef` 防重复，并暂时禁用回复分叉按钮、会话操作菜单与发送区；按钮在分叉中显示「分叉中…」。进行中的回合不渲染该操作（没有最终回复）。
- **移动端布局**：≤760px 时 `data-mobile-pane` 控制单列切换——初始 `list` 只显示整屏会话列表；`startNew()` / `openThread()` 切到 `chat` 并隐藏列表；顶部返回按钮切回 `list`；在列表页有待处理请求时显示提示按钮可切回对话。不依靠 JS 判断视口，纯 CSS 切换，桌面端始终双列。输入区控件允许换行，新对话工作目录独占一行；`@media (hover: hover)` 限定悬停样式；`@media (pointer: coarse)` 与移动端规则把文本输入字号提升到 16px，侧栏/返回/发送/审批按钮最小高度放大到 40-44px，输入框控件高度 40px。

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
- **待处理请求标记与排序**：行内标记与「待处理」分组仅依据当前 `pending` 请求列表中每条请求的 `threadId`（缺失回退 `conversationId`）判定，不会猜测当前打开的线程；没有线程 id 的请求、不在最近 100 条已加载列表中的线程、或被搜索词过滤掉的线程不显示行内标记/分组，但仍计入全局「待处理请求 N」提示与输入区卡片。同一线程多条请求只显示一个圆点，数量放在 `aria-label`/`title` 中；置顶线程进入「待处理」分组时仍带置顶图标与状态，但不再出现在「置顶」分组；请求列表清空后分组与顺序自动恢复。
- **剩余的服务端请求**：MCP elicitation（`mcpServer/elicitation/request`）、客户端动态工具调用（`item/tool/call`）、账号令牌刷新/证明生成等暂无专用网页表单，会显示通用请求卡片并允许拒绝或到 CLI 处理；需要这些能力的回合在网页中可能被拒绝。
- **历史加载**：`thread/read includeTurns` 在 0.180.0 会触发 `deprecationNotice`（提示改用分页接口）；目前继续使用，后续 Codex 版本若移除需切到 `thread/turns/list` + `thread/items/list`。
- **工具活动显示/隐藏**：按对话保存在当前浏览器 `localStorage`，不跨浏览器/设备同步，也不影响 Codex 服务端历史或模型；同源标签页通过 `storage` 事件同步。隐藏列表同样受 200 条上限约束，其他设备删除而本页未收到通知时残留 id 不显示任何内容、只会占用上限名额。
- **置顶对话**：仅保存在当前浏览器的 `localStorage`，不跨浏览器/设备同步，也不写入 Codex 服务端；同源标签页通过 `storage` 事件同步，但其他设备或其他浏览器需要各自维护置顶。线程列表当前只加载最近 100 条，因此被置顶但不在 `thread/list` 结果中的旧线程不会显示在「置顶」分组，直到它重新出现在列表里。本页归档/删除或收到通知时会清理置顶 id；若其他设备删除线程而本页未收到通知，残留 id 不再对应任何可见行（只占 200 条上限名额）。
- **工作目录**：只接受绝对路径；只影响后续回合；当前不提供「恢复默认目录」按钮（Codex 0.180.0 实测设置后传 `cwd: null` 不会恢复原目录，因此不依赖它做重置）。修改期间若切到其他对话，保存会拒绝并提示重新打开；若其他客户端在对话框打开期间改动同一线程，目录按钮会随通知更新，但对话框保留打开时的初值，继续保存会以本次输入覆盖（后写生效），取消后重新打开可获取最新目录。
- **复制回复**：真实系统剪贴板写入尚未实测（成功与降级路径均通过替换浏览器 API 验证）。取决于浏览器剪贴板权限与安全上下文；优先 Clipboard API，失败时降级为 `execCommand('copy')`，两者都不可用或被拒才提示失败；不会回退到下载文件等方式。后台/未聚焦标签页可能同时拒绝两条路径，此时页面提示失败。
- **从回复分叉**：依赖 app-server 的 `thread/fork` 支持 `lastTurnId`（Codex 0.180.0 实测可用）；只能从已结束回合的最终助手回复分叉，不能从工具调用或运行中的回复分叉。会话操作菜单里的整线程分叉仍是 `thread/fork {threadId}` 不带 `lastTurnId`，保留原有行为。
- **运行中追加指令**：依赖 app-server 支持 `turn/steer`（Codex 0.180.0 实测可用）。`expectedTurnId` 与当前活跃回合不一致时请求失败，界面把原文恢复到发起会话的草稿槽并提示（若已切走则只保存到发起会话），不自动重试；如果追加指令发出后等待回声期间用户切换/重开线程，乐观气泡会被清理，最终以服务端历史为准。
- **回到底部**：跟随判断使用固定 180px 阈值、滚动位置与上次位置比较（处理 scroll 事件派发前的竞态），不做滚轮/触摸方向意图检测；按钮显示时浮在滚动区底部上方（桌面 12px、移动端 8px），会遮住消息区底部中央一小部分内容；加载中或欢迎页不显示按钮，切换会话、移动端点击会话行或「待处理请求 N」提示返回同一会话会定位到底部并隐藏按钮。
- **输入草稿**：仅保存在当前页面实例的内存中，不写入 `localStorage`、Codex 服务端或 DSH 会话；刷新或关闭页面后清空，不跨标签页、浏览器或设备同步。新对话草稿保存在独立 Symbol 槽位 `NEW_DRAFT_KEY`（不与线程 id 冲突）：切到已有会话后再点「新对话」会恢复它，已经在新对话时再次点击也保留；每次点「新对话」递增选择代次，先前在途的首条发送返回时不会抢走当前视图或复制其他会话草稿。线程归档/删除（含通知）清理对应草稿，并阻止在途失败把草稿写回；被其他客户端删除但本页未收到通知时，残留草稿仅占内存、不会显示到其他会话。
- **线程列表**：一次加载最近 100 个线程，搜索为已加载列表的客户端过滤；服务端 `thread/list searchTerm` 尚未接入。
- **单连接**：宿主到 app-server 只有一条 WebSocket，多个浏览器标签共享；所有标签都会收到 SSE 广播，审批由最先点击的标签应答，其余标签收到 resolved 后移除。SSE 中的服务器请求不区分目标线程，所有页面都会显示待处理卡片；会话行的待处理标记与「待处理」分组按请求参数中的线程 id 归属，只对该请求的 `threadId`（兼容 `conversationId`）标注，同一线程多个请求合并显示数量，没有线程 id 的请求不显示行内标记或参与分组。
- **Windows 沙箱命令执行**：Codex app-server 常驻在 S4U 非交互会话时，其沙箱命令 runner 可能需要多次重试才成功（实测一次命令前两次报 `Failed to create unified exec process: timed out after 15000ms connecting runner pipe-in`，之后成功）；这属于 Codex/沙箱环境行为，不是插件的渲染问题。`完全访问` 模式可绕开沙箱 runner，但也意味着完全信任模型。
- **移动端边界**：≤390px 视口按单列布局验收；更窄屏幕未单独优化；IME 组合输入、Android 返回键等未专门处理。

## 验证锚点

- `node scripts/build.mjs`：tsc 编译 Host → `lib-tmp/`，包裹 Client 为 `window.__ModuleLoader__.load({ id, factory })`，两侧 gate 通过后原子换入 `lib/`；client gate 显式放行 `@deepseek-ai/dsh-client-ui-primitives`。
- `node --test test-*.mjs`：9 项纯逻辑单测（CLI 参数与 JSONL 解析、假 CLI 子进程调用、工具注册与摘要、桥接握手（含 experimentalApi 能力）/请求/通知/权限审批应答/断线）。
- 临时 profile `codex-dev`（`dsh --profile codex-dev --from-default-profile web --port 3099 --no-open`）+ 调试浏览器实测了真实 Codex 服务端的权限模式、计划模式提问表单、命令审批、重命名/分叉/删除与移动端 390×844 布局；另用假 app-server 验证了权限请求卡片与 `scope:'session'` 授予应答。
- 回复复制：真实线程页面（只读打开）替换 `navigator.clipboard.writeText` 捕获到助手原文 `MAXCHECK`（不含操作栏文字）、按钮变「已复制」并 1.5s 复位；模拟 Clipboard API 与 `execCommand` 同时失败得到「复制回复失败：denied」且按钮保持「复制」；模拟 Clipboard API 失败而 `execCommand` 成功时回退捕获同样原文、无残留 textarea、焦点恢复到原元素；再次复制成功会清除此前复制错误提示。真实系统剪贴板写入与后台/未聚焦标签页行为尚未实测。
- 待处理会话优先排序：假 app-server + 临时实例（四个线程：两个置顶、两个普通）验证初始分组为「置顶」[普通置顶线程、待处理置顶线程] 与「今天」[普通线程、待处理普通线程]；仅普通线程有待处理请求时最上方出现「待处理」分组且位于「置顶」之前、该线程移出原时间分组；再给置顶线程发请求后「待处理」组内按置顶优先于更新时间排序为 [待处理置顶线程, 待处理普通线程]、「置顶」组只剩另一个线程；搜索「置顶」时两个分组只保留各自匹配项；依次解决请求后「待处理」分组消失并恢复初始分组与顺序；测试状态、临时 profile、假服务与页面均已清理。
- 待处理请求标记：假 app-server + 临时实例（两个线程，打开线程 A）验证初始无标记；向非当前线程 B 发权限请求后仅 B 行出现 `.cdx-thread-pending`（`role="img"`、aria/title「有待处理请求（1）」、琥珀色 `rgb(245, 158, 11)`），A 行无标记、全局提示「待处理请求 1」；向 B 再发一条请求后计数变「有待处理请求（2）」；在页面依次点两次「拒绝」后请求卡片、全局提示与行内标记依次 2→1→0 消失；再由假服务端发送 `serverRequest/resolved` 验证行内标记与全局提示自动清除；A、B 各一条请求时两行各显示计数 1；置顶 B 后置顶图标与待处理标记可同时显示；390×844 视口下标记可见、行与 meta 无横向溢出（scrollWidth 等于 clientWidth）。测试状态、临时 profile、假服务与页面均已清理。
- 自动滚动与回到底部：假 app-server + 临时实例（长线程 24 回合，`scrollHeight` 3496、`clientHeight` 1110）验证打开后自动到底部（距底部约 1px、无按钮）；通过通知追加长流式内容后继续跟随（`scrollHeight` 3680、距底部 1px、无按钮）；竞态测试中阻止滚动事件派发到 React 后设置 `scrollTop=100` 再追加「竞态增量」，`scrollTop` 仍为 100、距底部 2654px、按钮显示（未被拉回）；上滚后再追加内容时 `scrollTop` 保持 100、按钮保持；点击按钮后回到距底部 1px 且按钮隐藏（文字/aria「回到底部」、`aria-controls="cdx-message-scroll"`、title「滚动到最新消息」、桌面高 32px、边框与白底生效）；再次上滚再手动滚到底部按钮隐藏；上滚显示按钮后发送消息（`turn/start` 成功），视图自动回到底部（距底部 1px）、按钮隐藏、草稿清空；再上滚后切换短线程，`scrollTop` 归 0、距底部 0、按钮隐藏；390×844 触控视口下打开长线程自动到底部（距底部 0、无按钮）、上滚后按钮高 40px 位于视口内（left 144/right 246、bottom 699 在输入区上方）、页面与 body 无横向滚动（scrollWidth 390）；返回列表页（`.cdx-main` 隐藏、滚动容器尺寸 0）期间追加增量后再点同一线程，重新定位到底部（距底部 0、按钮隐藏）；另验证 390×844 下上滚后返回列表并触发权限请求，列表页出现「待处理请求 1」提示，点击 `.cdx-pending-hint` 返回同一对话后定位到底部（distance 0、按钮隐藏、`pane=chat`、`clientHeight` 407）。测试状态、临时 profile、假服务与页面均已清理。
- 按会话保存输入草稿：假 app-server + 临时实例验证线程 A/B 分别输入草稿（`A草稿`/`B的草稿X`）后来回切换各自恢复、新对话槽位草稿切换后恢复且清空后移除、B 发送成功只清 B 草稿而 A 保留、B 普通发送失败后提示「模拟发送失败」并恢复「失败草稿」、新对话立即发送成功后生成新线程且输入框清空并保留 A/B 草稿、整线程分叉与从回复分叉后新线程输入为空而原线程 B 保留「B的草稿X」、把 A 设为运行中后发送追加指令并在在途点「新对话」：假服务端拒绝后「新对话」输入框为空，切回 A 恢复「追加失败草稿」且 B 仍为「失败草稿」。另用假服务端延迟 `thread/start` 1300ms 复现评审场景：从新对话输入「新对话提交」发送后立刻再点「新对话」并打开带草稿的线程 B，线程创建完成后视图仍停在 B、输入仍为「B的草稿X」，列表新增新线程，再点「新对话」输入为空，打开新线程输入也为空，A/B 草稿均未变；延迟 1100ms 时留在新对话槽继续输入「在途输入3」，线程创建后视图切到新线程且输入保留「在途输入3」、新对话槽清空，重新打开该新线程可恢复「在途输入3」；刷新页面后 A 输入框为空（草稿仅在内存，`localStorage` 未新增草稿键）。测试状态、临时 profile、假服务与页面均已清理。
- 工具活动显示/隐藏：假 app-server + 临时实例（含命令/文件/MCP/动态工具/网页搜索/计划/思考/助手/压缩条目）验证初始全显示、隐藏后仅保留消息/思考/计划/压缩/分叉按钮且存储写入、菜单文案切换、另一线程不受影响（按对话隔离）、刷新后保持隐藏、显示后全部恢复且存储清空、删除线程后清理存储；测试状态/临时 profile/假服务均已清理。
- 置顶对话：假 app-server + 临时实例验证菜单文案/图标切换、置顶分组的排序与行内图标（当时无待处理请求）、取消恢复、双置顶与搜索过滤（`Other`/`Pinned`）、刷新后 localStorage 恢复、删除置顶线程后分组与存储清理；日志确认无额外服务端请求；测试状态/临时 profile/假服务均已清理。
- 工作目录：真实 Codex app-server 上修改测试对话 `cwd` 后按钮与 `thread/read` 的 `thread.cwd` 同步，下一回合 `Get-Location` 在该目录执行；假 app-server 验证相对路径/空路径禁用保存并提示、保存失败内联报错且取消后复位、保存中禁用控件、外部 `thread/settings/updated` 更新按钮且推理强度不被覆盖、390px 移动端对话框无横向溢出；真实线程另验证了输入框自动聚焦、重开初值正确，以及 `thread/settings/updated` 到达后尚未发送的「完全访问」权限与计划模式选择保持不变；测试线程与临时实例已清理。
- 从回复分叉：真实 Codex app-server 上两回合对话点击第一回合回复下的「从此回复分叉」，新线程仅含第一回合并在分叉对话中继续发送消息成功；假 app-server 验证请求参数（`lastTurnId`、`deferGoalContinuation: true`）、失败提示且原对话不变、分叉在途时按钮/发送区禁用及文案、切到新对话后 fork 结果仅加入列表不抢占视图。
- 运行中追加指令：真实 Codex app-server 上用 25 秒命令回合验证 `turn/steer` 全链路（按钮切换、乐观气泡、真实回声替换且无重复、模型答复包含追加内容）；假 app-server 验证同文本双 pending 回声去重、失败恢复草稿并保留期间新输入、不自动重发、回合完成清理 pending、空草稿 Enter 不触发停止/追加、追加在途时停止按钮禁用、回声先到但 RPC 回执失败时只提示确认失败且不恢复草稿（日志确认不重发）、steer 在途点新对话失败后不串草稿。正式安装见 README。

# @momojie-s/dsh-codex

在 DSH Web 的侧边栏增加一个 **Codex** 标签页：点开是一套仿 DSH Web 的独立 Codex 对话界面，连到本机独立运行的 Codex app-server；同时把官方 `codex` 命令行封装成两个 DSH Agent 工具（`codex_exec`、`codex_threads`）。

对话、历史、工具执行与登录态全部由 Codex 自己管理，**不经过 DSH 会话核心，也不在插件里落盘**。插件只负责连接 Codex 服务端并提供前端。功能参考开源 Codex Web 客户端 [`sjtrny/codex-web`](https://github.com/sjtrny/codex-web)，视觉与组件遵循 DSH Web。

## 环境要求

- DSH `0.4.0-rc.2`（web profile，bundle 形态，宿主 + 客户端双半部）。
- Codex CLI `0.180.0` 或兼容版本（支持 `app-server --listen ws://…` 与 `exec --remote`）。
- 本机独立常驻一个 Codex app-server，默认地址 `ws://127.0.0.1:21015`（端口在 `momojie-assistant/ops/home/docs/ports.md` 登记，自启脚本与计划任务 `Codex AppServer AutoStart` 在 `momojie-assistant/ops/home/codex/`）。
- 代理不在插件里配置：Codex 服务端与 CLI 都通过 `~/.codex/.env` 指向 workbench 出口网关 `127.0.0.1:21013`，由网关对新的 OpenAI/ChatGPT 连接实时校验出口；插件不做预检、也不会直连外网。

## 用法

### 1. Codex 标签页

打开 DSH Web，点左侧栏的 **Codex**：

- **会话列表**：来自 Codex 服务端 `thread/list`（包含你手敲 `codex` CLI 产生的线程），按今天/昨天/最近 7 天/更早分组；支持搜索框过滤、刷新、「新对话」。打开会话后，标题右侧的「会话操作」菜单可置顶/取消置顶、重命名、分叉对话、归档或删除对话。置顶的会话显示在「置顶」分组（按更新时间排序，行内带置顶图标），不再出现在原时间分组；存在待处理会话时，「置顶」分组排在「待处理」分组之后，有待处理请求的置顶会话临时归入「待处理」分组；置顶状态按线程 id 保存在当前浏览器 `localStorage`（键 `dsh-codex-pinned-threads-v1`，最多 200 条），刷新/重开页面保留，同源的其他标签页通过 `storage` 事件同步，不跨浏览器或设备同步；在本页归档/删除会话或收到对应通知时移除对应置顶；搜索时先按搜索词过滤，匹配线程再归入所属分组（待处理/置顶/时间分组）。
- **工具活动显示/隐藏**：会话操作菜单提供「隐藏工具活动」/「显示工具活动」开关（按对话设置，默认显示）。隐藏后不渲染命令执行卡片、文件更改卡片、MCP/动态工具卡片、网页搜索卡片、子任务/子智能体/未知工具条目，仍保留用户与助手消息、思考过程、计划、上下文压缩/审查模式提示、错误以及审批与提问；只影响网页显示，不修改 Codex 历史或模型行为，也不影响发送与从回复分叉。设置保存在当前浏览器 `localStorage`（键 `dsh-codex-tool-activity-hidden-v1`，最多 200 条，同源标签页通过 `storage` 事件同步），刷新/重开页面保留；在本页归档/删除或收到对应通知时清理该线程设置。
- **回复操作栏**：有最终助手回复的已结束回合下方提供「复制」与「从此回复分叉」两个操作。复制只把该条助手回复的原始文本写入剪贴板（优先 `navigator.clipboard.writeText`，不可用或被拒绝时回退到隐藏文本框 + `execCommand('copy')`，并在结束后恢复原焦点），成功后按钮显示「已复制」约 1.5 秒；两条路径都失败时在输入框上方提示「复制回复失败：…」，再次复制成功会清除该复制错误提示。
- **从回复分叉**：有最终助手回复的已结束回合下方有「从此回复分叉」操作，调用 `thread/fork { threadId, lastTurnId, deferGoalContinuation: true }` 创建只包含到该回合为止的新对话并切换过去（后续回合不会带入，分叉后的新对话可继续发消息）；进行中的回合不显示此操作，分叉请求在途时按钮与发送区暂时禁用；失败时原对话保持不变并提示原因，若请求返回前已切到别的对话则只把新线程加入列表、不把用户拉走。
- **对话区**：流式回答、可展开的思考过程、命令执行卡片（命令、输出、退出码、复制）、文件更改卡片（官方 diff 代码块）、MCP/动态工具调用卡片、网页搜索卡片；会话历史来自 `thread/resume` / `thread/read`。渲染与交互控件直接使用 DSH 官方组件库 `@deepseek-ai/dsh-client-ui-primitives`（MarkdownText、UserMessageBubble、TerminalBlock、DisclosureRow、CodeBlock、JsonBlock、WebBlock、Menu、Button、Input、Tag、StateDot、Modal、Tooltip、权限图标等）。
- **输入框**：`Enter` 发送、`Shift+Enter` 换行。回合进行中：输入框为空时按钮是停止（`turn/interrupt`），在空输入框按 Enter 不会中止任务；输入文字后按钮变为「追加指令」，发送会走 `turn/steer` 把补充说明/修正追加到当前回合而不打断任务，发送后先显示半透明乐观消息气泡，收到服务端回声后去重；未被回声确认的失败会保留并恢复草稿、提示错误、不自动重试（若回声已出现在会话中但回执失败，则只提示确认失败、不再复制一份草稿）；请求在途时停止按钮暂不可点。新对话可填工作目录。
- **模式选择**：输入框元信息区提供 Codex 权限模式菜单——「只读」（`:read-only` + `never`）、「工作区内修改」（`:workspace` + `on-request`）、「完全访问」（`:danger-full-access` + `never`）；服务端返回的自定义权限档案也会列在菜单里。切换后的模式在当前线程后续回合生效。另有模型选择、推理强度选择，以及可用的 Codex **计划模式**开关（`collaborationMode: plan/default`）。
- **工作目录**：已有对话在输入框元信息区显示当前工作目录按钮（线程没有 cwd 时不显示），点击打开「修改工作目录」对话框（输入框自动聚焦）；输入绝对路径保存后调用 `thread/settings/update { threadId, cwd }`，只影响该对话之后的回合（不会移动文件，也不影响正在运行的任务），成功后目录按钮即时更新；其他客户端修改 cwd 时通过 `thread/settings/updated` 同步目录按钮，但不会覆盖界面上尚未发送的模型/推理强度/权限/计划模式选择；非绝对路径或空路径会禁用保存并提示，保存失败会留在对话框内显示错误，继续编辑即清除旧错误。新对话仍用输入框里的工作目录，随 `thread/start` 建立。
- **待处理请求标记与优先排序**：Codex 有待处理请求（审批或提问）时，除了输入框上方的请求卡片和侧栏顶部「待处理请求 N」提示，对应会话行内还会显示琥珀色圆点标记（悬停/读屏文字为「有待处理请求（N）」，多个请求时 N 为数量）。标记只出现在请求所属会话；有待处理请求的会话集中显示在最上方的「待处理」分组（分组内置顶会话优先，再按最近活跃时间排序，优先级高于「置顶」分组），不再出现在「置顶」或原时间分组；请求被应答/拒绝或被服务端解决后标记消失，会话回到原本的置顶或时间分组。搜索时先按搜索词过滤，再对匹配结果分组。
- **审批与提问**：Codex 发来的请求显示在输入框上方并按服务端给出的选项渲染按钮：
  - 命令执行审批：按服务端 `availableDecisions` 提供允许、本会话内允许、拒绝、中止回合、始终允许此类命令（execpolicy 修订）、网络策略修订等决定；
  - 文件改动审批：展示文件路径/diff（若条目已有）与允许/本会话允许/拒绝/中止；
  - 额外权限请求（`item/permissions/requestApproval`）：以可读条目列出文件读取/写入路径与网络权限，可「允许」（本回合）、「本会话内允许」或「拒绝」；
  - 提问请求（`item/tool/requestUserInput`）：渲染问题表单，支持选项单选、其他输入、密码输入和多问题，提交后把回答回传给模型；可跳过；
  - 其它尚未提供专用表单的请求会显示详情并允许拒绝、提示到 Codex CLI 处理。
- **移动端**：窄屏下自动改为单列——先显示整屏会话列表，点进会话或新建对话后切到整屏对话区，顶部有返回按钮；输入框控件自动换行、触控控件放大、文本输入使用 16px 字号避免移动端缩放，页面无横向滚动。

### 2. Agent 工具

- **`codex_exec`**：通过官方 `codex exec` / `codex exec resume` 发起或续接一个 Codex 对话（默认带 `--remote ws://127.0.0.1:21015`，和网页共用同一服务端与线程历史）。参数：`prompt`（必填）、`sessionId`（续接时传上次返回的 `threadId`）、`cwd`（默认当前 DSH 会话目录）、`model`（可选）。返回 `{ ok, threadId, message, messages, usage, ... }`。
- **`codex_threads`**：`action: "list"` 列出最近的 Codex 线程（`limit`、`search`），`action: "read"` 读取指定线程的对话与工具执行摘要，方便发现可续接的 `threadId`。
- 官方 CLI 照常可用：`codex --remote ws://127.0.0.1:21015`、`codex exec --remote …`、`codex resume <threadId>` 等；网页里也能看到 CLI 创建的线程，反之亦然。

### 3. 代理与网络边界

- 插件本身没有任何代理配置，也不发起外网请求（宿主只连本机 `ws://127.0.0.1:21015`）。
- Codex app-server 与 `codex exec` 子进程读 `~/.codex/.env`（已指向 `http://127.0.0.1:21013`），全部经 workbench 出口网关；网关对每条新的 OpenAI/ChatGPT 连接先探测 `loc=US`，不通过即拒绝且无直连兜底。

## 安装

开发机（本机）标准方式：

```powershell
dsh plugin --profile web add D:\code\workspace\deepseek-harness-101\plugins\dsh-codex
```

其他电脑：把插件目录（或其打包产物）用 `dsh plugin --profile web add <路径或包>` 装进 web profile 即可；独立 app-server 需要自行启动并让 `appServerUrl` 指向它。

本机的 Codex app-server 自启任务由 `momojie-assistant/ops/home/codex/register-autostart.ps1` 登记，监听 `127.0.0.1:21015`，只绑回环、无鉴权。

## 配置

插件行的三个配置项都是 volatile 字段，可在 DSH 的 **插件 → Codex** 页面直接修改并热生效（详见 `cordis.patch.yml`）：

| 字段 | 默认值 | 说明 |
|---|---|---|
| `appServerUrl` | `ws://127.0.0.1:21015` | 独立 Codex app-server 的 WebSocket 地址；清空则页面显示未配置、CLI 工具改为本地模式（不带 `--remote`） |
| `codexBin` | `codex` | Codex CLI 可执行文件名或绝对路径（Windows 下可用 `codex` / `codex.cmd` 或显式 `.js` 入口） |
| `defaultCwd` | 空 | 页面「新对话」的默认工作目录；空 = 当前用户主目录 |

## 验证

```powershell
cd D:\code\workspace\deepseek-harness-101\plugins\dsh-codex
node scripts/build.mjs
node --test test-*.mjs
```

- `node scripts/build.mjs` 成功；9 项单元测试通过（CLI 参数与 JSONL 解析、假 CLI 子进程、工具注册与摘要、桥接握手含 `experimentalApi` 能力、请求/通知/权限审批应答/断线）。
- 临时实例 `http://127.0.0.1:3099` + 真实 Codex app-server 已用调试浏览器验证：侧边栏入口、连接与状态、会话列表与搜索、打开历史、发消息流式渲染、官方 Markdown/气泡/TerminalBlock 渲染、权限模式选择（`thread/resume` 实测返回 `:read-only` + `never`）、模型与推理强度菜单、计划模式开关、`requestUserInput` 表单（选择选项提交后模型继续并回复所选颜色）、命令审批卡片动态按钮与执行、重命名/分叉/删除对话。
- 用 `ws://127.0.0.1:21016` 的假 app-server 验证了 `item/permissions/requestApproval` 卡片渲染与应答：勾选「本会话内允许」后收到 `scope: "session"` 的权限授予结果。
- 待处理会话优先排序实测（假 app-server + 临时实例）：四个线程（两个置顶、两个普通）初始分组为「置顶」[普通置顶线程、待处理置顶线程] 与「今天」[普通线程、待处理普通线程]；向普通线程「待处理普通线程」发请求后最上方出现「待处理」分组且它从「今天」移出，位于「置顶」之前；再向置顶线程「待处理置顶线程」发请求后「待处理」分组内顺序为 [待处理置顶线程, 待处理普通线程]（置顶优先于更新时间）、「置顶」分组只剩「普通置顶线程」；搜索「置顶」只保留匹配的 [待处理置顶线程] 与 [普通置顶线程] 分属两个分组；依次解决两个请求后「待处理」分组消失，两个线程分别回到「置顶」与原「今天」分组且顺序恢复初始；测试后已清理临时 profile、假服务与页面。
- 待处理请求标记实测（假 app-server + 临时实例）：打开线程 A 时向非当前线程 B 发权限请求，仅 B 行出现待处理标记（读屏/悬停文字「有待处理请求（1）」），全局提示「待处理请求 1」；向 B 再发一条后计数变为 2，页面依次拒绝两条后标记、全局提示与请求卡片依次消失；服务端发送 `serverRequest/resolved` 也能自动清除标记；两线程各有一条请求时分别显示计数 1，置顶与待处理标记可同时显示；390×844 视口下行无横向溢出；测试后已清理临时 profile、假服务与页面。
- 回复复制实测：在真实 Codex 线程页面验证操作栏顺序为「复制」「从此回复分叉」；替换 `navigator.clipboard.writeText` 为记录函数后点击「复制」，捕获到助手回复原文（不含操作栏文字），按钮变为「已复制」并带对应 aria-label/title，1.5 秒后恢复为「复制」；让剪贴板 API 与 `execCommand` 都失败时提示「复制回复失败：denied」且按钮保持「复制」；让剪贴板 API 失败、`execCommand` 成功时回退路径捕获到同样的原文、按钮显示「已复制」、不残留临时 textarea。真实系统剪贴板写入尚未实测（成功与降级路径均通过替换浏览器 API 验证），后台/未聚焦标签页的行为也未单独验证。
- 工具活动显示/隐藏实测（假 app-server + 临时实例）：打开含用户消息、思考、命令执行、文件更改、MCP 工具、动态工具、网页搜索、助手回复、上下文压缩、计划的线程，初始全部显示（1 个终端卡片、文件更改/MCP/动态工具/网页搜索/计划卡片、助手回复带分叉操作）；菜单点「隐藏工具活动」后命令/文件/MCP/动态/网页搜索卡片消失、存储写入 `["tool-thread"]`，用户与助手消息、思考、上下文压缩、计划、分叉按钮保留，菜单变为「显示工具活动」；打开另一个线程仍正常显示其工具且菜单为「隐藏工具活动」；切回后隐藏状态保持，刷新页面后仍为隐藏且菜单为「显示工具活动」；点「显示工具活动」后终端及全部工具卡恢复、存储变为 `[]`；再次隐藏后删除线程，存储清空、列表移除该线程；测试完成已清理临时状态、profile 与假服务。
- 置顶对话实测（假 app-server + 临时实例）：初始四个线程按「今天 / 最近 7 天 / 更早」分组；会话操作菜单初始显示「置顶对话」，点击后出现「置顶」分组且线程从原分组移出、行内出现置顶图标、`localStorage` 写入 `["pinned-one"]`，菜单变为「取消置顶」；取消后分组与存储恢复；同时置顶两个线程后（无待处理请求时）「置顶」分组按更新时间排在首位、其余分组不含它们，搜索 `Other` 时只显示普通分组、搜索 `Pinned` 时只显示置顶分组；刷新页面后置顶分组与两个线程仍保留；删除其中一个置顶线程后分组、置顶图标与存储同步移除该 id；日志确认置顶操作没有向 Codex 服务端发送请求。测试完成已清理临时状态、profile 与假服务。
- 工作目录实测：真实 Codex app-server 上把测试对话的工作目录从用户主目录改为 `D:\code\workspace\deepseek-harness-101`，目录按钮与 `thread/read` 返回的 `thread.cwd` 同步更新，随后在「完全访问」模式下执行 `Get-Location` 返回该新目录（证明对后续回合生效），且推理强度等设置保持不变；假 app-server 验证了相对路径/空路径禁用保存并提示、保存失败在对话框内显示错误且取消后复位、保存中按钮与输入禁用、外部 `thread/settings/updated` 通知更新目录按钮、390px 移动端对话框提示正常折行、无横向溢出且按钮/目录控件尺寸达标；真实线程另验证了对话框输入框自动聚焦、`thread/settings/updated` 到达后尚未发送的「完全访问」权限与计划模式选择保持不变；测试线程与临时实例均已清理。
- 从回复分叉实测：真实 Codex app-server 上新建两回合对话后，点击第一回合回复下的「从此回复分叉」，服务端返回新线程且仅包含第一回合（第二回合未带入），在新分叉对话里继续发送消息正常；假 app-server 验证了请求参数 `lastTurnId` + `deferGoalContinuation: true`、失败提示「从回复分叉失败：…」且原对话不变、慢请求在途时按钮禁用且标题/aria 切为分叉状态、点击「新对话」后分叉结果只加入会话列表不抢占当前视图。
- 运行中追加指令（`turn/steer`）实测：真实 Codex app-server 上运行 `Start-Sleep -Seconds 25` 命令期间输入追加指令，按钮从停止切为「追加指令」，乐观气泡在等待约 20 秒后由真实 `userMessage` 回声接替且无重复，模型最终答复同时包含命令输出 `STEER_REAL_DONE` 与追加指令要求的 `STEER_ACK_RECEIVED`；假 app-server 上验证了两条同文本追加指令的回声去重、`expectedTurnId` 过期失败时恢复草稿（含临时新输入）且不自动重发、回合完成清理未回声的乐观气泡、空草稿 Enter 不触发停止或追加、追加在途时停止按钮禁用、回声已到但回执失败时不重复恢复草稿、steer 在途时点新对话不串草稿。
- 移动端以 390×844 触控视口验证：列表/对话单列切换、返回按钮、输入框与选择器换行、无横向溢出、触控控件尺寸和 16px 输入字号。
- 已知环境现象：S4U 后台会话下 Codex 沙箱命令偶尔报 `Failed to create unified exec process: timed out after 15000ms connecting runner pipe-in`，属 Codex 沙箱 runner 问题；UI 会如实显示失败卡片。
- 设计说明见 [docs/design/overview.md](docs/design/overview.md)。

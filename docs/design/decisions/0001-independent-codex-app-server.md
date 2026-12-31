# ADR 0001：Codex app-server 独立运行，插件只做客户端

- 状态：accepted（2026-12-31）
- 背景：需要在 DSH Web 里嵌入一套完全走 Codex 的对话界面；同时要求 Codex 的账号流量全部经 workbench 出口网关（127.0.0.1:21013）强控，避免出口 IP 混用。Codex CLI 0.180.0 的 `app-server` 支持三种接入形态：作为插件的 stdio 子进程、插件拉起的 ws 子进程、或独立常驻的 ws 服务。

## 备选

1. 插件按需拉起 `codex app-server`（stdio JSON-RPC），随插件生命周期生灭。
2. 插件拉起 `codex app-server --listen ws://127.0.0.1:…`，仍由插件管理进程。
3. 独立常驻 `codex app-server --listen ws://127.0.0.1:21015`（登录自启），插件只作为 WebSocket 客户端连接；CLI 工具用 `codex exec --remote` 指向同一个服务端。

## 决策

选 **3**。

- 服务端独立于 DSH 与插件：开机自启（计划任务 `Codex AppServer AutoStart`，S4U 无后台窗口），`127.0.0.1` 回环、不设鉴权（本机回环即信任），端口 `21015` 在 MomoYu 专用段登记。
- Codex 的网络出口由它自己的 `~/.codex/.env` 决定（已指向 workbench 网关 `127.0.0.1:21013`），网关对每条新的 OpenAI/ChatGPT 连接实时探测 `loc=US`，不通过即拒绝且无直连兜底。插件不配置代理、不做预检。
- 插件只维护一条到服务端的 WebSocket 桥接（`CodexBridge`），向浏览器暴露同源路由与 SSE；对话状态、历史、登录态全在 Codex。
- DSH 工具 `codex_exec` 封装官方 `codex exec [resume] --remote <appServerUrl> --json`，prompt 走 stdin；这样 CLI 工具与网页共用同一个服务端、同一份线程历史与运行状态，工具创建的线程会实时出现在网页列表里。

## 后果

- 优点：DSH 重启、插件热重载不打断 Codex 回合；多个浏览器标签/多个 DSH 会话共享同一服务端；代理强控只存在于服务端启动处与网关，插件侧没有第二条可能漏配的出口；插件代码量小、可独立升级。
- 代价/边界：必须另有一个常驻服务并保证其存活（计划任务重启兜底）；服务端进程、登录态或网关问题会同时影响网页与工具；app-server 协议字段随 Codex 版本演进（当前按 0.180.0 的 v2 协议实现），升级 Codex 后需回归。
- 不做插件侧代理预检：网关对 OpenAI 连接逐条实时探测已经覆盖“每次调用前检查”的诉求；插件到本机服务端与浏览器到插件的流量不触外网。

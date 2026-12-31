# @momojie-s/dsh-codex

在 DSH Web 的侧边栏增加一个 **Codex** 标签页：点开是一套仿 DSH Web 的独立 Codex 对话界面，连到本机独立运行的 Codex app-server；同时把官方 `codex` 命令行封装成两个 DSH Agent 工具（`codex_exec`、`codex_threads`）。

对话、历史、工具执行与登录态全部由 Codex 自己管理，**不经过 DSH 会话核心，也不在插件里落盘**。插件只负责连接 Codex 服务端并提供前端。

## 环境要求

- DSH `0.4.0-rc.2`（web profile，bundle 形态，宿主 + 客户端双半部）。
- Codex CLI `0.180.0` 或兼容版本（支持 `app-server --listen ws://…` 与 `exec --remote`）。
- 本机独立常驻一个 Codex app-server，默认地址 `ws://127.0.0.1:21015`（端口在 `momojie-assistant/ops/home/docs/ports.md` 登记，自启脚本与计划任务 `Codex AppServer AutoStart` 在 `momojie-assistant/ops/home/codex/`）。
- 代理不在插件里配置：Codex 服务端与 CLI 都通过 `~/.codex/.env` 指向 workbench 出口网关 `127.0.0.1:21013`，由网关对新的 OpenAI/ChatGPT 连接实时校验出口；插件不做预检、也不会直连外网。

## 用法

### 1. Codex 标签页

打开 DSH Web，点左侧栏的 **Codex**：

- 左侧是 Codex 会话列表（来自 Codex 服务端 `thread/list`，包含你手敲 `codex` CLI 产生的线程），可搜索的会话发现交给 `codex_threads` 工具；顶部有「新对话」和刷新按钮。
- 右侧是对话区：流式回答、可展开的思考过程、命令执行卡片（命令、输出、退出码）、文件更改卡片、MCP 工具调用卡片；会话历史来自 `thread/read`。
- 输入框支持 `Enter` 发送、`Shift+Enter` 换行；回合进行中发送按钮变为停止按钮（`turn/interrupt`）。
- 新对话可以填工作目录（默认取配置 `defaultCwd`，空则用户主目录）并选择模型（来自 `model/list`）。
- Codex 发来的审批请求（命令执行、文件改动）会显示在输入框上方，可选允许 / 本会话内允许 / 拒绝 / 中止回合。暂不支持的请求（权限、提问等）会提示到 Codex CLI 中处理并回绝，不会静默挂起。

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

- 临时实例 `http://127.0.0.1:3099` 与真实浏览器已实测：侧边栏入口、主面板渲染、连接状态、会话列表、打开历史（含用户/助手消息）、向已有会话发消息并流式渲染、新对话创建、思考卡片、命令执行卡片、停止按钮；独立 app-server 为 `127.0.0.1:21015` 常驻，状态接口 `/api/plugin-codex/status` 返回 `state: ready`。
- 工具侧在独立脚本里对真实 app-server 跑通了 `runCodexExec`（`codex exec --remote` 新建与续接）并返回正确 `threadId` 与最终答复；`codex_threads` 与 CLI 参数/输出解析由单元测试覆盖。
- 设计说明见 [docs/design/overview.md](docs/design/overview.md)。

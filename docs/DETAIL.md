# Codex

在 DSH Web 侧边栏加入 **Codex** 标签页：一套仿 DSH Web 风格、完全由独立 Codex app-server 驱动的对话界面；另提供 `codex_exec` 与 `codex_threads` 两个 Agent 工具。

## 你能看到什么

- 左侧：Codex 线程列表（按最近活跃时间分组，来自 Codex 服务端，包含 CLI 创建的线程）、「新对话」按钮、刷新按钮、连接状态与服务地址。
- 右侧：仿 DSH Web 的对话区——用户消息气泡、助手 Markdown（标题/列表/行内代码/代码块）、可折叠的思考卡片、命令执行卡片（命令、输出、退出码）、文件更改卡片、MCP 工具调用卡片。
- 输入框：圆角 28px 卡片，`Enter` 发送、`Shift+Enter` 换行；回合进行中发送按钮变为停止；新对话可填工作目录并选模型；命令/文件审批请求显示在输入框上方。
- Agent 工具：`codex_exec` 发起或续接 Codex 对话并返回 `threadId` 与最终答复；`codex_threads` 列出/读取 Codex 线程摘要。

## 前置条件

- 本机独立运行 Codex app-server：`ws://127.0.0.1:21015`（登录自启任务 `Codex AppServer AutoStart`）。
- Codex CLI `0.180.0` 或兼容版本，`codex` 在 PATH（或配置 `codexBin`）。
- 代理不在插件里配置：Codex 服务端与 CLI 经 `~/.codex/.env` → workbench 出口网关 `127.0.0.1:21013`。

## 配置

插件页可改三个热生效配置：`appServerUrl`、`codexBin`、`defaultCwd`。更多说明见包内 README 与 docs/design/overview.md。

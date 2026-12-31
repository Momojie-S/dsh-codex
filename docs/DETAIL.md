# Codex

在 DSH Web 侧边栏加入 **Codex** 标签页：一套仿 DSH Web 风格、完全由独立 Codex app-server 驱动的对话界面；另提供 `codex_exec` 与 `codex_threads` 两个 Agent 工具。

## 你能看到什么

- 会话列表：Codex 线程（按最近活跃时间分组，来自 Codex 服务端，包含 CLI 创建的线程）、搜索框、「新对话」按钮、刷新按钮、连接状态与服务地址；会话操作菜单支持重命名、分叉、归档、删除。
- 对话区：使用 DSH 官方组件库渲染——用户消息气泡、助手 Markdown（标题/列表/表格/代码高亮/数学公式）、可折叠的思考行、官方终端卡片、文件 diff 代码块、MCP/网页搜索卡片等。
- 输入框：圆角 28px 卡片，`Enter` 发送、`Shift+Enter` 换行；回合进行中发送按钮变为停止。元信息区提供权限模式（只读 / 工作区内修改 / 完全访问 / 自定义档案）、模型、推理强度、计划模式开关与新对话工作目录；窗口较窄时自动换行。
- 审批与提问：命令/文件审批（按服务端给出的决定动态渲染）、额外权限请求（可读的读写路径与网络权限，允许一次/本会话/拒绝）、`requestUserInput` 问题表单（选项、其他输入、密码输入、多问题）均在输入框上方显示并回传 Codex。
- 移动端：视口 ≤760px 时改为单列；先看会话列表，进入会话或新建对话后显示对话区，顶部返回按钮可回到列表；触控目标与字号按移动端调整。
- Agent 工具：`codex_exec` 发起或续接 Codex 对话并返回 `threadId` 与最终答复；`codex_threads` 列出/读取 Codex 线程摘要。

## 前置条件

- 本机独立运行 Codex app-server：`ws://127.0.0.1:21015`（登录自启任务 `Codex AppServer AutoStart`）。
- Codex CLI `0.180.0` 或兼容版本，`codex` 在 PATH（或配置 `codexBin`）。
- 代理不在插件里配置：Codex 服务端与 CLI 经 `~/.codex/.env` → workbench 出口网关 `127.0.0.1:21013`。

## 配置

插件页可改三个热生效配置：`appServerUrl`、`codexBin`、`defaultCwd`。更多说明见包内 README 与 docs/design/overview.md。

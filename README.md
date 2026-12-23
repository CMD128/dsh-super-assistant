# DSH Super Assistant · 私人助理

在 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的一个主会话里，把任务交给不同工作区，跟踪进度，在原会话收到结果。Markdown 笔记保存在你选定的目录里。

**开发版 0.8.0-alpha.2.4** · [安装与使用](USAGE.md) · [English](#english) · [MIT](LICENSE)

## 本版变化

- **一次交办多项任务。** 无限制模式可同时安排不同工作区。一个目标忙碌不会影响其他目标，自动交办受阻不会留下审批草稿。可按本轮回执编号追加要求或暂停任务。
- **在原会话继续追问。** 有明确结束记录的待核对结果会保留在看板，追问无需先手动关掉旧任务。丢失投递回执时仍须先核对。

- **交办结果回到原会话。** 新交办的跟踪任务默认唤醒发起助理，结合原问题回答，支持继续追问。默认合并 15 秒内的结果，忙时等空闲。主动汇报会额外使用模型额度，可在[交办反馈](USAGE.md#交办反馈)里改用卡片或仅看板。旧回执不会补发。
- **定时任务。** 可以从聊天创建、查询、调整和暂停 [DSH 原生计划](USAGE.md#定时执行)。日常成功默认留在看板，需要单独通知时说「结果回主会话」。
- **运行中控制。** 可以追加要求、催进度和停止指定会话的本轮执行。修复了计划变更通知和定时任务同时到达时，追加指令找不到目标的问题。多条真实指令仍需先核对。

## 试试这三句话

假设你有一个叫「网站」的工作区。先给助理阅读权限，就能查进度。需要它发消息或开会话时，再给这个工作区管理权限。

| 在主会话里说 | 助理能做什么 |
| --- | --- |
| 网站项目上次让我决定什么？只查进度。 | 查看已授权会话的原始要求和最近回复。 |
| 在网站工作区开个会话，检查手机首页布局，先别改代码，结果回报给我。 | 新建会话并交办，在任务看板跟踪结果。 |
| 记住，我希望测试报告先写失败用例。 | 在可写的记忆目录保存偏好，后续可检索和更正。 |

侧栏「私人助理」打开工作台，点「打开主会话」进入 DSH 原生聊天。聊天顶部的任务按钮可以查看进度、定位原会话。完成回执可归档，待核对的任务会继续显示。

## 安装

以下下载链接指向已发布的 0.8.0-alpha.2.3。要验证开发版，可按下方源码步骤构建并运行 `npm pack`，用生成的本地安装包替换示例中的文件。

已在 Linux、Node.js 24.24.0 和 DSH Web 0.3.0-rc.4 验证。需要已安装的 DSH 和 pnpm。安装在运行 DSH Web 的机器和用户环境中。插件沿用宿主的模型和额度。

1. 从 [GitHub Release](https://github.com/CMD128/dsh-super-assistant/releases/tag/v0.8.0-alpha.2.3) 下载 `dsh-gw-assistant-0.8.0-alpha.2.3.tgz` 和 `SHA256SUMS`，进入下载目录。
2. 先核对校验值，再安装到 Web 配置。

```bash
sha256sum -c SHA256SUMS
dsh plugin --profile web add --offline ./dsh-gw-assistant-0.8.0-alpha.2.3.tgz
```

3. 等在途任务结束，处理好未提交的草稿，重启 DSH Web。升级用户可以继续使用原主会话，建议检查任务回执和执行方式。首次安装请新建「私人助理」预设会话，在「私人助理 → 设置」里绑定主会话、选择专用记忆目录和工作区权限，保存。
4. 首次试用建议选择「逐项确认」，只开放一个测试工作区。也可以按[隔离试用说明](USAGE.md#先在独立环境试用)使用独立配置。

**权限提醒**　已授权的会话内容和笔记片段可能发送给当前模型。无限制模式可直接交办部署、重启等操作，目标会话可能立即执行。不要把凭据目录或整个主目录设为记忆目录。重启和保存设置会清空未提交的草稿。

## 从源码验证

```bash
npm ci --ignore-scripts
npm run verify
npm pack --ignore-scripts
```

`verify` 依次运行类型检查、单元测试和构建。Web 测试另需 Google Chrome、pnpm 和已缓存的依赖，使用临时 DSH 配置和模拟模型。包名保留为 `dsh-gw-assistant`，以兼容现有安装。

## English

DSH Super Assistant is a personal assistant plugin for DeepSeek Harness Web. Delegate tasks across workspaces, monitor progress, receive results in the originating conversation, and search Markdown notes. The interface is primarily in Chinese.

New tracked tasks now default to a follow-up in the originating assistant session. This uses additional model quota. Select card or board-only feedback in settings to opt out. This release also adds native scheduling and in-flight controls.

Download the [preview package](https://github.com/CMD128/dsh-super-assistant/releases/tag/v0.8.0-alpha.2.3) and its checksum. Run the installation commands above, restart DSH Web when idle, and choose the 私人助理 preset. Start with a dedicated notes directory and a read-only test workspace. Authorized content may reach your model provider. Unrestricted mode can send instructions for immediate execution.

## License

[MIT](LICENSE) © 2026 CMD128. The bundled Zod code retains its [MIT notice](THIRD_PARTY_LICENSES.txt).

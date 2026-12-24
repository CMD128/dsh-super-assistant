<img align="right" src="assets/icon.png" alt="" width="86" height="86">

# DSH Super Assistant · 私人助理

在 [DeepSeek Harness Web](https://github.com/deepseek-ai/deepseek-harness) 里用一个主会话协调多个工作区。直接问助理「昨天交办的事，哪些完成了，哪些还在等我？」它可以查找原始要求、跟进执行进度，并把结果带回原会话。

**[0.8.0-alpha.6.1 预览版](https://github.com/CMD128/dsh-super-assistant/releases/tag/v0.8.0-alpha.6.1)** · [安装](#安装) · [使用指南](USAGE.md) · [English](#english) · [MIT](LICENSE)

![桌面端跨工作区任务看板](assets/tasks.png)

<details>
<summary>查看手机端的巡查提醒和设置</summary>

<img src="assets/reminders.png" width="320" alt="手机工作台的临期提醒"> <img src="assets/settings.png" width="320" alt="主动巡查的设置界面">

</details>

截图来自独立的 DSH Web 环境，使用示例任务和模拟模型。笔记保存在你指定的 Markdown 目录里。插件沿用 DSH 的模型、权限和额度，无需额外服务。

## 这次更新

开发版 alpha.8 支持在原会话里改期、搁置、恢复或报完成。比如说「把海蓝样稿改到下周一下午三点半」，再到首页展开「查看依据」核对原话和更正。[巡查提醒](USAGE.md#主动巡查)只在能定位到唯一计划时更新。

alpha.7 支持「先列出拟归档的会话，看看哪些能归档」这类口语预览。巡查会带上本地日期和星期，明确点名取消计划时会撤下唯一匹配的提醒。

alpha.6.3 区分 DSH 引用和本轮要求。引用旧答复问「现在呢？」只解释归档能力。可以先[预览会话清单](USAGE.md#归档和恢复普通会话)，下一条消息再确认执行。

alpha.6.2 改进了主动巡查。现在能识别「明早八点半」和「下周一下午三点半」，也能在提醒下展开用户原话核对时间。[使用说明](USAGE.md#主动巡查) · 下方公开安装链接仍指向 alpha.6.1。

- **停用后再启用。** 修复同一宿主进程中重新启用助理时存储仍被占用的问题。从旧版升级前请先检查排队消息，再停服安装。[升级注意事项](USAGE.md)
- **归档和恢复会话。** 可批量处理普通会话，有未消费指令的会话会跳过。只有你明确要求清理时，才按消息编号移除指定内容。[示例与限制](USAGE.md#归档和恢复普通会话)
- **主动巡查。** 可在有阅读权限的工作区发现临期、受阻、停滞和搁置的计划。支持排除工作区、免打扰、延后和静音。默认关闭。[启用方法](USAGE.md#主动巡查)

## 功能一览

- **会话内查看交办。** 点 DSH 顶部的会话面板，在「共享任务」旁查看「助理交办」。点任务原地展开，保留输入框草稿。只在点「进入会话」时跳转。[面板说明](USAGE.md#会话面板)
- **免打扰与定期汇报。** 可选每日或每周汇报，夜间延后未读结果，执行失败与需要你处理的提醒可分别放行。默认设置不变。[设置方法](USAGE.md#免打扰与定期汇报)

- **单项预算和受阻提示。** 例如「【预算 15分钟 3轮】给校对会话创建目标：核对首页并列出依据」。连续三轮只报告相同阻碍时，助理核对目标归属后暂停。看板也会标出长时间等待审批或输入的任务。[单项设置](USAGE.md#为单项任务设预算)
- **持续推进与补证。** 在主会话管理 DSH 原生 Goal。普通交办缺少明确要求的验证依据时可有限补问。次数、时限和工作区默认方式均可设置，详见[跟进设置](USAGE.md#跟进与原生目标)。
- **换主会话继续做。** 保存项目目标、限制和下一步后，新会话可按项目名找回交接。关注的会话还能附上最近的交办进度。多个候选项目先澄清。[使用示例](USAGE.md#项目交接和个人档案)
- **个人档案区分事实和推测。** 助理可按要求更正或忘记记录。可单独开启定时任务的只读查询，默认关闭。
- **交办前检查本机目录。** 目录失效时提示修复。支持给运行中的会话补充「不要重启，先汇报」。执行方出现工具错误后仍有答复时，回执保留错误和答复供核对。

- **在主会话整理看板。** 无限制模式下可让助理对已允许管理的工作区标记已读、结束待核对任务的跟踪、归档或恢复显示。先核对本轮最新回执，目标正在执行或还有排队消息时保留跟踪。
- **启动失败后可继续交办。** 工作目录失效导致启动失败，且 DSH 已明确撤销原排队消息时，记录为失败并解除占用。仅有退回队列的记录时保留跟踪。不会自动重发。
- **标准模式工具加 15 项助理工具。** 助理可以直接运行终端命令、读写文件、搜索、查看图片和调用子代理。有阅读权限时还可查工作区登记路径，再用终端核实。
- **随消息交办图片。** 把截图和要求放在同一条消息里。默认附上本条消息的全部图片，也可以指定「第一张发给甲，第二张发给乙」。目标模型未声明支持图片时，整条图文消息暂停投递。
- **无限制模式直接交办。** 「不用重复登录」「如果失败就汇报」等措辞不再让整轮任务进入审批。明确说「只起草」或「先别发」仍可留稿。
- **消息和任务草稿保存在本机。** 保存设置、重开网页和重启 DSH 后仍可确认。切换模式不会补发，撤销管理权限会移除对应草稿。
- **一次交办多项任务。** 无限制模式可同时安排不同工作区。一个工作区忙碌时，其他工作区仍可接收任务。自动交办受阻不会留下审批草稿。
- **在原会话继续追问。** 有明确结束记录的待核对结果会保留在看板，追问无需先手动关掉旧任务。丢失投递回执时仍须先核对。
- **按编号跟进。** 收到多项交办回执后，可以接着说「给第一项补充要求：核对出处」或「暂停第二项」。编号按工具调用顺序分配。目标已结束时不会改停其他会话。
- **按需开启同工作区并行。** 默认关闭。在「私人助理 → 设置 → 执行方式」中开启后，同一工作区的不同会话可同时执行。请避免并行修改同一文件。
- **减少看板提醒。** 普通失败、部分完成和已有答复的待核对任务可在「已结束」中查看，不再占用待处理计数。

## 试试这三句话

假设你有一个叫「网站」的工作区。先给助理阅读权限，就能查进度。需要它发消息或开会话时，再给这个工作区管理权限。

| 在主会话里说 | 助理能做什么 |
| --- | --- |
| 网站项目上次让我决定什么？只查进度。 | 查看已授权会话的原始要求和最近回复。 |
| 在网站工作区开个会话，检查手机首页布局，先别改代码，结果回报给我。 | 新建会话并交办，在任务看板跟踪结果。 |
| 记住，我希望测试报告先写失败用例。 | 在可写的记忆目录保存偏好，后续可检索和更正。 |

侧栏「私人助理」打开工作台，点「打开主会话」进入 DSH 原生聊天。点聊天顶部的任务按钮，在右栏或手机抽屉里查看详情、筛选项目、调整设置，聊天和输入框会留在原处。要看完整工作台，点监视栏右上角的展开按钮。完成回执可归档，待核对的任务会继续显示。

## 安装

已在 Linux、Node.js 24.24.0 和 DSH Web 0.3.0-rc.4 验证。需要已安装的 DSH 和 pnpm。安装在运行 DSH Web 的机器和用户环境中。插件沿用宿主的模型和额度。

1. 从当前公开的 [GitHub Release](https://github.com/CMD128/dsh-super-assistant/releases/tag/v0.8.0-alpha.6.1) 下载 `dsh-gw-assistant-0.8.0-alpha.6.1.tgz` 和 `SHA256SUMS`，进入下载目录。
2. 核对校验值。升级前请等在途任务结束，处理好草稿和需要保留的排队消息，先停止 DSH Web。宿主 0.3.0-rc.4 正常退出时可能清空已加载会话的待执行消息。

```bash
sha256sum -c SHA256SUMS &&
  dsh plugin --profile web add --offline ./dsh-gw-assistant-0.8.0-alpha.6.1.tgz
```

3. 启动 DSH Web 并刷新页面。升级用户可以继续使用原主会话，建议检查任务回执和执行方式。首次安装请新建「私人助理」预设会话，在「私人助理 → 设置」里绑定主会话、选择专用记忆目录和工作区权限，保存。
4. 首次试用建议选择「逐项确认」，只开放一个测试工作区。也可以按[隔离试用说明](USAGE.md#先在独立环境试用)使用独立配置。

**权限提醒**　助理的工作区授权控制跨会话访问。终端、文件等原生工具沿用 DSH 会话权限，可能访问授权列表以外的文件。已授权的会话内容和笔记片段可能发送给当前模型。无限制模式可直接交办部署、重启等操作，目标会话可能立即执行。不要把凭据目录或整个主目录设为记忆目录。笔记、计划和新建项目草稿在保存设置或重启后失效。升级前请先处理旧版尚未保存的草稿。

## 从源码验证

构建时，`build.mjs` 将锁定版本的 DSH Web 标准预设工具列表和 `src/assistant.patch.yml` 合成为 `cordis.patch.yml`。本机另行定制的标准预设不会自动同步。

```bash
npm ci --ignore-scripts
npm run verify
npm pack --ignore-scripts
```

`verify` 依次运行类型检查、单元测试和构建。Web 测试另需 Google Chrome、pnpm 和已缓存的依赖，使用临时 DSH 配置和模拟模型。包名保留为 `dsh-gw-assistant`，以兼容现有安装。

## English

DSH Super Assistant is a personal assistant plugin for DeepSeek Harness Web. Delegate tasks across workspaces, monitor progress, receive results in the originating conversation, and search Markdown notes. The interface is primarily in Chinese.

The preview includes the stock DSH standard tools plus 15 assistant tools. DSH session permissions govern shell and file access independently of the plugin workspace list. Images attached to a request are forwarded by default to image-capable destinations.

This preview supports explicit session archiving, unarchiving, and removal of selected queued messages. Opt-in monitoring can flag upcoming deadlines and stalled work in readable workspaces. It uses the default model for grouped summaries. Review pending messages before restarting DSH Web, as the host may clear live queues during shutdown. The native session panel also includes a read-only task section. Quiet hours and daily or weekly reports are optional.

In unrestricted mode, a single request can assign tasks across workspaces. You can follow up on a finished task while its result awaits review, or pause a specific task by its receipt number. Concurrent work in the same workspace is opt-in. Automatic reports use additional model quota. Select card or board-only feedback in settings to opt out.

Download the [preview package](https://github.com/CMD128/dsh-super-assistant/releases/tag/v0.8.0-alpha.6.1) and its checksum. For upgrades, review pending messages and stop DSH Web first. Run the installation commands above, start DSH Web, and choose the 私人助理 preset. Start with a dedicated notes directory and a read-only test workspace. Authorized content may reach your model provider. Unrestricted mode can send instructions for immediate execution.

## License

[MIT](LICENSE) © 2026 CMD128. The bundled Zod code and DSH standard preset retain their [MIT notices](THIRD_PARTY_LICENSES.txt).

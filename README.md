# dsh-guess — 输入框预测

**灵感来自 Codex 的会话预测（conversation prediction）功能**的 DeepSeek Harness 插件：在助手回复完成后、输入框为空时，模型会分析你的**用户画像**和**上下文**，预测你下一句最可能说什么，并用灰字把预测显示在聊天输入框中。按 **Tab** 即可接受并填入草稿（不会自动发送）。

它补全的不是代码，而是**你自己**的下一句话。

## 特性

- **用户画像 `userStyle`**：从你本人最近最多 60 条真实消息统计长度、问句比例、句末标点、语气词、emoji 和中英混排习惯，并附带最近 6 条原话作为示例。被 DSH 注入的消息（`runtime-context`、`skill-catalog`、`time-context`、`tool-jobs`、提醒类消息等）全部剔除，不会污染画像。
- **上下文**：最近 8 轮 user/assistant 对话、首批任务锚点、最近一次工具调用的名称/目标/结果。
- **跟随你的声音**：提示词要求模型以「用户本人在接着打字」的身份来写，而不是助手的口吻；长度跟随你的习惯和当下话题——平时写得短就预测短句，该写大段提示词时也可以写长。
- **不污染会话**：预测是一次独立的一次性模型调用，不写入会话记录、不进入上下文窗口（但会按 token 计费）。
- **安静地出现，也不会消失**：预测只在你停止输入、输入框为空、助手完成回复后生成；按 Tab 接受，按 Esc 可忽略，继续打字时自动隐藏——但**只要把输入框清空（包括 Tab 填入后又全部删掉），同一条预测会重新显示**，不会退回系统默认的占位文字。

## 安装

要求 DSH `>=0.2.2-rc.1 <0.4.0-0`（已在 desktop 0.3.0-rc.2、0.3.0-rc.3、0.3.0-rc.4 上验证）。仓库地址：<https://gitcode.com/MWHAS/dsh-guess>（GitHub 镜像：<https://github.com/Mrmydon/dsh-guess>）。

- 从 Git 仓库：在 DSH 插件管理器里安装 `git+https://gitcode.com/MWHAS/dsh-guess.git#<40 位提交哈希>`（DSH 的 git 源要求锁定到 `commit`）。GitHub 镜像同理：`git+https://github.com/Mrmydon/dsh-guess.git#<commit>`。
- 从 npm：发布后在插件管理器里按包名安装 `dsh-guess`。
- 从本地仓库目录：用 DSH 插件管理器的「从本地目录安装」选择本目录，或使用 `plugin_manager` 的 `install_bundle`。
- 安装后在「设置 → 插件」启用；总开关在「设置 → 通用 → 输入预测」。
- 插件索引：仓库根目录的 `index.json` 是格式 1 的 DSH 插件市场索引。打开实验性的**自定义插件索引**后，在**插件 → 发现 → 添加索引源**输入 `git+https://gitcode.com/MWHAS/dsh-guess.git`，即可在发现页看到并安装本插件。

## 预测是怎么算出来的

每次预测只做一次独立的一次性模型调用：

1. **取消息**：`session.deriveMessages()` 得到当前会话的消息列表；只保留人类 `user` 与 `assistant` 的纯文本。
   - 只认 `source.kind === 'user'` 的消息。被 DSH 注入、但 `role` 也是 `user` 的消息（`runtime-context`、`skill-catalog`、`time-context`、`tool-jobs`、中文提醒等）全部剔除。
   - 最后一条必须是 assistant 的文本回复，否则返回空（这就是「刚发完用户消息时不预测」的原因）。
2. **语言习惯画像 `userStyle`**：从你本人最近最多 60 条消息统计，并取最近 6 条原话作为示例：
   - `examples`：最近 6 条你说过的话（逐条截到 240 字）；
   - `count` / `avgChars` / `medianChars`：样本数、平均长度、长度中位数；
   - `endPunctRate`：句末带 `。.!！?？…~～` 的比例；
   - `questionRate`：问句比例；
   - `particles`：你常用的句末语气词（吧/呢/了/啊/哈…）；
   - `emojiRate`：带 emoji 的比例；
   - `mixedEnglishRate`：中英混排（既有汉字又有拉丁字母）的比例。
3. **上下文**：`turns` 取最近 `maxContextTurns` 轮（默认 8）的 user/assistant 文本，受 `maxInputChars`（默认 6000 字）预算限制，从最近的最多往前保留完整的 user+assistant 对。
4. **工具动态 `actions`**：从最后一条人类 user 消息之后，assistant 的 tool-call 摘要出「工具名 + 目标 + ok/error」，最多 4 条（不发送工具输出内容）。
5. **锚点与附加信息**：`task`（第一条人类消息，长会话时作为任务锚点）、`language`（脚本检测）、`attempt`、`previous`（上一次建议，防止重猜重复）。
6. **发送**：以上合成一个 JSON 作为唯一 user 消息，`prompt.txt` 作为 system 提示词。
7. **输出清洗**：只取第一行非空文本，去掉列表/引号标记；`NONE`、少于 2 字、或模型未正常结束（stop/max-tokens 之外）则丢弃；硬上限 800 字。

## 模型与路由

- 默认跟随当前会话的模型与 provider（例如 `deepseek-official` / `deepseek-flash`）。
- 可在插件设置里填写 `provider` 与 `model`（两个都填才生效）来固定预测模型。
- 推理强度取该模型 `reasoning.efforts` 的第一档（DeepSeek 模型为 `off`，不思考，延迟更低）。

## 可调配置（插件设置页）

| 字段 | 默认 | 作用 |
|---|---|---|
| `showPredictions` | true | 总开关（设置 → 通用里的「输入预测」） |
| `provider` / `model` | 空 | 固定预测路由；留空跟随会话 |
| `maxContextTurns` | 8 | 最近多少轮入上下文 |
| `maxInputChars` | 6000 | 上下文字符预算 |
| `includeToolActivity` | true | 是否附带工具调用摘要 |
| `maxOutputTokens` | 256 | 预测文本 token 上限（16–1024） |
| `timeoutMs` | 10000 | 超时（毫秒） |
| `minIntervalMs` | 1500 | 两次预测的最小间隔 |
| `debug` | false | 往宿主日志打 `[dsh-guess]` 调试信息 |

## 隐私

每次预测都会把下面这些内容发给你配置的模型 provider：最近若干轮对话文本、最近至多 6 条你本人的消息原话及统计、工具名与目标（不含工具输出）。预测调用记入你的模型账单，但不会写入会话记录、不进入上下文窗口。

## 改提示词

`prompt.txt` 每个预测请求会检查 mtime 并重读，**改完下一个请求即生效**，无需重启或重载插件。若文件缺失或为空，回退到 `lib/prompt.js` 里的 `FALLBACK_SYSTEM_PROMPT`。

## 诊断

- 日志：`~/.dsh/logs/dsh-guess-diag.log`（每行一条 JSON：`stage` + 详情）。
- 常见阶段：`host-apply-enter/ok`、`http`、`admit-result`/`admit-throw`、`dock-render`、`attach-ok`、`gen-start`、`gen-finish`、`predict-result`。
- 改了 `lib/*.js` 或 `client.js` 后，需要让宿主重新加载插件（在插件管理器里停用再启用本插件，触发 profile reconcile + 客户端热重载）；只改 `prompt.txt` 不需要。

## 目录结构

- `index.js`：宿主半，Config schema 与启动。
- `lib/`：`http.js`（路由与 CSRF）、`predictions.js`（缓存/节流/去重）、`generate.js`（一次性模型调用）、`prompt.js`（用户画像与上下文打包）、`config.js`、`diag.js`。
- `src/`：客户端源码（`client.head.js` + `ghost.js` + `client.body.js`）；`client.js` 是三者拼接后的客户端 bundle，改了 `src/` 后执行 `npm run build`（即 `node build.mjs`）重新生成。
- `prompt.txt`：预测提示词（可热改）。
- `locale/`：中英文界面文案；`icon.svg`、`cordis.patch.yml`。

## 许可证

MIT。仓库内的 `LICENSE.lsfcy` 与 `LICENSE.wangxiaocuo` 是项目沿用的两份 MIT 许可证，请一并保留。

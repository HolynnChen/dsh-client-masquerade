# dsh-client-masquerade

**DeepSeek Harness 插件：让自定义模型伪装成 Claude Code / Codex 客户端**
**A DeepSeek Harness plugin: make a custom model masquerade as a Claude Code / Codex client.**

> 本仓库是 [ymh0000123/dsh-client-masquerade](https://github.com/ymh0000123/dsh-client-masquerade) 1.8.0 的 0.3.x 移植版（v1.9.3），保留原 MIT 许可证与版权声明；适配与验证细节见 [CHANGELOG.md](CHANGELOG.md)。Windows 离线安装请直接看 [INSTALL-WINDOWS.md](INSTALL-WINDOWS.md)。

一些网关（如 agentrouter、claude-code-router 类代理）按请求头识别客户端并据此路由或放行。本插件把伪造的客户端身份头写入你的 `llm-pi-ai` provider 配置，随每次请求真实发到上游网关——一键开启/关闭/切换，带中英文设置页。

## 版本兼容 / Compatibility

**一份代码同时服务 DSH 0.1.x / 0.2.x / 0.3.x**：补丁按运行时形态自动选锚点，宿主侧 API 双路径回退。1.8.0 起无需按 DSH 版本挑插件；**1.9.0 适配 0.3.0-rc.2，1.9.1 修复 Windows 桌面版（app.asar）的诊断，1.9.2 为桌面版增加无需补丁的运行时注入模式**（本包即为此版本移植，并附带 Windows 安装说明）。

| 项 | 要求 |
| --- | --- |
| DeepSeek Harness | `>=0.1.0-rc.6 <0.4.0-0`（含 `0.2.2-rc.5` 与 **`0.3.0-rc.2`**，已真机验证） |
| Node.js | 插件本身 `>=18`；DSH 0.2.x 自身要求 `>=24.9.0`，0.3.x 要求 `^24.22.3 || >=26.13.1` |
| 安装方式 | 安装模式（需可写 profile 的 `node_modules`）；0.2.x / 0.3.x 请**不要**用动态模式，见下文 |

`dsh plugin add` 会拿 `engines.dsh` 做版本门禁（0.3.x 启动时也会跳过不兼容的 bundle，日志为 `skipping profile bundle ... is incompatible with dsh 0.3.0-rc.2`）。1.9.0 的范围已覆盖 0.3.x，正常安装不会报该错。若你看到这条报错，说明装的是 1.8.0 及更早版本（其范围为 `<0.3.0`）——换成本包，或升级到 1.9.0；不建议用 `dsh plugin allow-version --accept-risk` 强装旧版（旧版面板路由在 0.3.x 上会被新的准入机制挡住）。

### 0.3.0-rc.2 上改了什么

| 位置 | 0.2.x | 0.3.0-rc.2 | 1.9.0 的对策 |
| --- | --- | --- | --- |
| `ctx.webServer.register()` | 路由只有 `kind` / `path` / `handler`，插件自己按 `Host` 头判断本机 | 新增 `webserver/authorize` 准入；路由默认 `auth: 'required'`，handler 收到已认证的 `peer`；`dsh-client-connection` 统一做 Host / Origin / 凭证校验 | 路由声明 `auth: 'required'`，改判 `peer.principal.kind === 'owner'`；旧版仍回退 Host 头检查。局域网/远程打开设置页不再被误拒 |
| 补丁锚点 | `@deepseek-ai/dsh-llm-pi-ai` 归属循环两处、`@earendil-works/pi-ai` 1.7 的 `buildParams` 尾 | `@deepseek-ai/dsh-llm-pi-ai` 0.3.0-rc.2、`@earendil-works/pi-ai` 1.10.0 **锚点逐字未变** | `patch-lib.js` 的 0.2.x / pi-ai 1.x 分支直接复用，并在真机文件上做了 apply→revert 字节级往返验证 |
| 运行时包位置 | 部分版本装在 profile 的 `node_modules` | 0.3.x 的 `dsh-llm-pi-ai` 与 `pi-ai` 都在 DSH 安装目录自带的 `node_modules` 里；ESM 启动器下 `argv[1]` / `require.main` 不再指向 CLI bin | **关键修复**：`apply()` 从 `ctx.get('profileContext').installAnchor` 取安装目录并喂给 `findPackageFile()`；另加 `process.execPath`、`DSH_INSTALL_DIR`、`%APPDATA%\npm` 候选根兜底。少了这步，`list` 会报 `uaPatch`/`bodyPatch` 不支持、补丁无法应用 |
| 版本门禁 | `engines.dsh: >=0.1.0-rc.6 <0.3.0` | 运行 0.3.0-rc.2 | 放宽为 `>=0.1.0-rc.6 <0.4.0-0`，三个可选 peer 同步放宽；`./locale/*.json` 与 `./icon` 让插件页显示中英文标题与图标 |

> 0.3.x 里 `settings.describe()` / `mutate()`、`ctx.tools.register(defineTool())`、`llm.stream()` / `listProviders()` / `providerRetryPolicy()`、`settings.section` 槽位与 `window.__ModuleLoader__` 客户端清单的形状都与 0.2.x 一致，因此 1.8.0 的双形态兼容代码原样保留。

### 桌面版（Desktop / `app.asar`）：1.9.2 起用「运行时注入」支持

打包版桌面端把 `@deepseek-ai/dsh` 及其 `node_modules` 放在只读的 `app.asar` 归档里（Windows 路径类似 `C:\Users\<你>\AppData\Local\Programs\DeepSeek Harness\resources\app.asar\dsh\...`）。**归档内的文件不能写入，运行时补丁（User-Agent 补丁、请求体补丁）在桌面版上无法应用**；归档感知的 fs 能 `stat` 到这些逻辑路径，但 `open`/写入会失败，1.9.0 会把原始 `ENOENT: ... app.asar ...` 直接弹在设置页上。

1.9.1 的处理：

- 自动把 `.asar` 路径映射到物理的 `app.asar.unpacked` 孪生路径；若桌面版确实解包出了可写的真实文件，就对它打补丁（DSH 自己的原生资源也用这个映射）。
- 没有可写副本时，明确报「Desktop `app.asar` 只读，补丁不可用」并给出中英文建议，而不是抛 ENOENT；设置页补丁卡片显示提示、隐藏「全部应用/全部还原」按钮；`mask_client` 的 `list` 带 `desktop.asarBlocked`，`patch` 返回带 `hint`/`hintZh` 的清晰失败，`unpatch` 成为无操作。
- 桌面版上**仍可用**：预设请求头（除 `user-agent` 会被 DSH 归属头覆盖）、排队适配、`on`/`off`/`body` 开关的写入。

**1.9.2 新增：无需文件补丁的运行时注入模式**（桌面版自动启用，普通安装默认关闭）

研究结论：`app.asar` 是只读归档，DSH 没有提供 Host 预载 / `--require` / 模块解析钩子，插件也不能把自己排到 `llm-pi-ai` 之前；`llm/stream` 的请求对象被深冻结、`GenerateOptions` 里没有 `headers` 字段。但有两条**不写文件**的缝：

| 效果 | 机制 | 依据 |
| --- | --- | --- |
| User-Agent | `llm-pi-ai/request-headers` 瀑布允许返回自己的 `Headers` 值；返回一个 `Headers` 子类，其 `set('user-agent', ...)` 在已配置 UA 时忽略，挡住瀑布之后才执行的归属头覆盖 | Cordis `waterfall()` 返回最外层监听器的返回值；`requestHeaders()` 在所有 contributor 之后才 `headers.set()` 归属头。已用真实 Cordis 瀑布 + 真实 `attributionHeaders()` 验证 |
| 请求体指纹 | 只拦截带 `x-dsh-body-masquerade` 开关头的 `globalThis.fetch` 调用，把最终 JSON 请求体改写成与磁盘补丁 `applyDshClientMasquerade()` 完全相同的形状（JSON `metadata.user_id`、身份 system 块、Glob/Grep/Read 哨兵工具），随后剥掉开关头 | `@anthropic-ai/sdk` 在构造 client 时调用 `Shims.getDefaultFetch()` 取全局 `fetch`；`app.asar` 只读与此无关 |

- 桌面版检测到 `app.asar` 只读时**自动启用**；`mask_client action=list` 的 `runtime` 字段报告 `active/ua/body/waterfall/fetch`，`mask_client action=runtime state=on|off` 可手动开关。设置页补丁卡片显示「桌面版已启用运行时注入」说明。
- **无需应用补丁、无需重启**；`on` 预设 + `body state=on` 之后即可用「测试调用」验证。两个注入都通过 `ctx.on()` / `ctx.effect()` 注册，插件卸载时还原 `globalThis.fetch`。
- ⚠️ 这是**实验性、非 DSH 官方背书的运行时注入**：`llm-pi-ai/request-headers` 的文档要求监听器「编辑副本、调用 next() 后释放引用」，返回 `Headers` 子类属于对该契约的合理延展（仍是真正的 `Headers`，运行时无类型检查）；全局 fetch 拦截只匹配我们自己的开关头/已配置线路，不触碰其他请求。真实网关放行与 Windows 桌面版实机行为**未验证**，请先用 `mask_client action=test` 或设置页「测试调用」确认；若仍要最稳妥的方案，用下面的 npm CLI 版。

**最稳妥：npm CLI 版**（与桌面版可并存，profile 不同）：

**要用完整功能，请改用 npm CLI 版**（与桌面版可并存，profile 不同）：

```powershell
npm i -g @deepseek-ai/dsh
dsh --version
dsh plugin --profile web add "C:\dsh-plugins\dsh-client-masquerade"
dsh web
```

然后按 [INSTALL-WINDOWS.md](INSTALL-WINDOWS.md) 的第 2、3 步应用补丁并重启。详见该文档「桌面版 Desktop（app.asar）」章节。

---

## 安装 / Install

### 方式一：官方命令安装（推荐）

```bash
dsh plugin --profile web add github:ymh0000123/dsh-client-masquerade
```

这条命令会在 profile 目录里执行 `pnpm add github:ymh0000123/dsh-client-masquerade`，然后自动把包（其 `dsh.bundle.patch` 声明）并入该 profile 的插件层栈——**不需要手动改任何配置文件**。

### 方式一（离线 / Windows）：从压缩包安装本地目录

本移植包即按这种方式分发。在 Windows 上解压压缩包后，用 **PowerShell** 执行（把路径换成你解压出来的实际目录）：

```powershell
dsh --version                                   # 必须是 0.3.0-rc.2（或 0.1/0.2/0.3 系列）
dsh plugin --profile web add "C:\Users\你的用户名\Downloads\dsh-client-masquerade"
```

`dsh plugin ... add <目录>` 会把本地目录作为 **`link:` 依赖**（本地目录链接）装进 `%USERPROFILE%\.dsh\profiles\web\node_modules`，并把 bundle 追加到该 profile 的 `dsh.profile.bundles`。**解压出来的文件夹在卸载前不要删除或移动**。之后同样要**应用补丁**并真正重启（先停掉正在运行的 `dsh web`）：

```powershell
cd "$env:USERPROFILE\.dsh\profiles\web"
node ".\node_modules\dsh-client-masquerade\patches\apply-pi-ai-useragent-patch.mjs"
node ".\node_modules\dsh-client-masquerade\patches\apply-pi-ai-body-patch.mjs"
dsh web                                         # 重启后补丁生效
```

> 1.9.0 的 `patches/resolve-install.mjs` 会从 `node.exe` 位置、`DSH_INSTALL_DIR`、`%APPDATA%\npm` 与 nvm/pnpm 常见布局推导出 DSH 安装目录，定位里面真正的 `@deepseek-ai/dsh-llm-pi-ai` 与 `@earendil-works/pi-ai`，**不需要**手工去找。若报 `EPERM` / 权限不足，说明 DSH 装在受保护目录，改用「以管理员身份运行」PowerShell，或在设置页点 **运行时补丁 → 全部应用** 前先确认安装目录可写。应用后用 `mask_client action=list` 复核 `patched` 状态：单个补丁失败时设置页仍可能显示「已应用」。
>
> 设置页一键应用补丁后仍需重启 `dsh web`；升级 DSH、重装依赖或 `pnpm install` 后要再应用一次。

**然后应用补丁（必做）**——否则伪装头里的 `user-agent` 会被 pi-ai 适配器的归属机制剥掉并覆盖为 `deepseek-harness/...`，按 User-Agent 识别客户端的网关（agentrouter、claude-code-router 类）会拒绝请求（**401 UNAUTHENTICATED**）。最省事的方式是在设置页点 **运行时补丁 → 全部应用**（一次写入全部三个补丁），或用模型工具：

```text
mask_client action=patch
```

也可以在你的 profile 目录（含 `node_modules` 的那个）逐个执行：

```bash
node node_modules/dsh-client-masquerade/patches/apply-pi-ai-useragent-patch.mjs   # user-agent
node node_modules/dsh-client-masquerade/patches/apply-pi-ai-body-patch.mjs        # 请求体（按请求体识别的网关需要）
node node_modules/dsh-client-masquerade/patches/apply-variant-retry-patch.mjs     # vision-toolkit 变体
```

> 注意：`node_modules` 是相对路径，请先在 profile 目录（含 `node_modules` 的那个）里执行。不记得目录或不在该目录时，直接用**绝对路径**调用脚本即可，脚本会自动定位本 profile 里安装的目标包：
>
> ```bash
> node "C:\Users\你的用户名\.dsh\profiles\web\node_modules\dsh-client-masquerade\patches\apply-pi-ai-useragent-patch.mjs"
> ```

补丁幂等，可重复执行；`pnpm install` 或升级被打补丁的包后需重新应用一次。插件启动时也会自检：未打 UA 补丁会在日志打醒目的 `[client-masquerade] dsh-llm-pi-ai is NOT user-agent patched` 警告；若某条线路开了请求体伪装而请求体补丁没生效，也会单独警告——这个组合的失败表现和"网关繁忙"一模一样，不警告很难发现。

> 兼容旧版：若 `dsh-llm-pi-ai` 的补丁是**旧版插件**（<1.2.0）写入的（requestHeaders 块是另一种等价写法），`还原` 也能正确识别并还原为原始版本；`应用` 会把它升级为当前版本的补丁形态。不再出现 "neither the stock nor the patched requestHeaders block found"。

> 安装模式下也可以直接在网页设置页（Settings → Client Masquerade → **运行时补丁 → 全部应用**）一键写入全部三个补丁，之后重启 `dsh web` 生效；动态模式无文件系统权限，设置页只显示补丁状态，仍需手动执行上面的命令。

之后重启：

```bash
dsh web
```

安装后：

- **Host 侧**：`mask_client` 模型工具自动注册；设置写入逻辑挂载。
- **Web 侧**：`dsh.client` 浏览器清单自动收录，Settings 里出现 **Client Masquerade / 客户端伪装** 设置页。

卸载：`dsh plugin --profile web remove dsh-client-masquerade`。插件可自由安装/卸载、重复安装无副作用；卸载后有两处残留需手动清理（见下）。

### 安装 / 卸载 / 清理速查

| 操作 | 命令 / 位置 |
| --- | --- |
| 安装 | `dsh plugin --profile web add github:ymh0000123/dsh-client-masquerade`，或离线安装本包 `dsh plugin --profile web add <解压目录>` |
| 卸载 | `dsh plugin --profile web remove dsh-client-masquerade` |
| 补丁应用（全部三个） | 设置页 **运行时补丁 → 全部应用**，或 `mask_client action=patch`（重启 `dsh web` 生效） |
| 补丁还原（全部三个） | 设置页 **运行时补丁 → 全部还原**，或 `mask_client action=unpatch`（重启 `dsh web` 生效） |
| 单独应用请求体补丁 | `node node_modules/dsh-client-masquerade/patches/apply-pi-ai-body-patch.mjs`（`--revert` 还原） |
| 清除伪装头 | 设置页点 **Off**，或 `mask_client action=off provider=<id>`（连同请求体伪装开关一并清除） |

一共三个补丁，都是改已安装的第三方包，都需要重启 `dsh web` 生效，都幂等：

| 补丁 | 目标文件 | 作用 | 不打会怎样 |
| --- | --- | --- | --- |
| User-Agent | `@deepseek-ai/dsh-llm-pi-ai/lib/index.js` | 让 profile 显式配置的 `user-agent` 原样上线 | 按 UA 识别的网关回 401 |
| 请求体 | `@earendil-works/pi-ai/dist/api/anthropic-messages.js` | 按需注入 Claude Code 的请求体指纹 | 按请求体识别的网关回 429/503（**看起来像排队**） |
| Vision-toolkit 变体 | `@anionex/dsh-vision-toolkit/lib/image-input-variants.js` | `vision-toolkit-*` 包装路由继承上游重试策略 | 排队策略到不了 agent 实际走的路由 |

> **1.8.0 起三个补丁都按运行时形态自适应**，同一份 `patch-lib.js` 覆盖新旧两代；1.9.0 在 `dsh 0.3.0-rc.2` + `@earendil-works/pi-ai` 1.10.0 上逐个复核过锚点：
>
> - **UA 补丁**：0.1.x 认 `requestHeaders(headers)` 里的归属合并块；0.2.x 的 `requestHeaders` 被整体重写，归属改为往 `Headers` 实例上写，且**同一行源码出现两次**（请求路径与模型发现各一处）——两处会一起替换，否则 `fetch models` 仍带着 `deepseek-harness` 的 UA。
> - **请求体补丁**：0.1.x（pi-ai 0.x）认 `return params;` 尾；0.2.x（pi-ai 1.7）及 0.3.x（pi-ai 1.10）的 `buildParams` 改为返回 `{ params, hasPreferredStrictTools, providerThinkingLevel }` 并在 `tool_choice` 之后追加 `fallbacks`，注入点相应挪到新 return 之前。0.3.x 的 `@earendil-works/pi-ai/api/anthropic-messages.lazy` 首次请求时才 `import("./anthropic-messages.js")`，所以打的仍是这个文件，且必须在首次请求前（重启后）打。
> - **变体补丁**：`dsh-vision-toolkit` 0.1.50+ 已原生实现 `providerRetryPolicy(_provider)` 转发。插件识别到原生实现就报「原生支持」并跳过，`unpatch` 也不会去删上游代码——这正是升级后不该再手打这个补丁的原因。

> **卸载后残留说明**：① 三个补丁都是改在别的包的文件上，**卸载插件不会自动还原**——不用了就 `mask_client action=unpatch`（不动也基本无害：UA 补丁仅在 provider 显式配 `user-agent` 时生效，请求体补丁在没有开关头时完全惰性）；② 已写入 provider 的伪装 `headers` 会保留在设置文档里，需要逐个执行 `off` 或手动清除。

> 注：若之前用「动态插件」方式运行过同一份代码，请先停用/删除动态版本，避免设置页入口重复注册。

### 方式二：动态插件（无需重启、进程级）

1. 创建动态插件（`cordis_define`），或直接在运行界面粘贴代码；
2. **code.host** ← 粘贴 [`host.body.js`](host.body.js) 全文（`exports["./host.body"]` 可编程读取）；
3. **code.client** ← 粘贴 [`client.body.js`](client.body.js) 全文；
4. 运行插件并批准。

两种方式的取舍：方式一随 profile 持久安装，设置页走 `webServer` HTTP 路由（`/dsh-client-masquerade/api`）；方式二为进程级临时加载，设置页走包私有 RPC。

> ⚠️ **方式二只适用于 0.1.x。** `host.body.js` / `client.body.js` 是 0.1.x 形态：宿主侧走 `settings.get(ns)`，而 0.2.x 已删除该方法（只剩 `describe()`），动态加载后读到的 provider 列表会是空的。0.2.x / 0.3.x 请用方式一——`index.js` / `client.js` 已同时支持两代 API（`describe()` 回退、`ctx.slots` 与 `ctx.get('slots')` 双路径）。

> 动态模式同样需要 pi-ai 补丁：在 profile 目录执行 `node node_modules/dsh-client-masquerade/patches/apply-pi-ai-useragent-patch.mjs`（或手动应用 `patches/` 里的改动）并重启，否则 `user-agent` 伪装无法上线。

前提：先在 **Settings → Models** 配置好你的自定义 provider（`llm-pi-ai` 路由），插件才能列出并写入。

## 它能做什么 / What it does

- 为任意已配置的 `llm-pi-ai` provider 一键应用/清除/切换伪装：**Claude Code**、**Codex**、或自定义请求头。
- 伪装头写入 provider 配置的 `headers` 字段（`settings.yaml` 中 `llm-pi-ai.providers.<id>.headers`），由 pi-ai 适配器在**每次请求**（Anthropic Messages 与 OpenAI 兼容协议均覆盖）原样发送。
- **请求体伪装**：按需给 Anthropic 协议的请求体注入 Claude Code 的指纹（`metadata.user_id`、身份 system 块、哨兵工具定义），过 anyrouter 系网关的客户端校验——**这是仅靠请求头过不去的那一关**。
- 三个入口：**设置页**（Settings → Client Masquerade，卡片式面板：顶部四格状态摘要 + 身份伪装 / 请求体伪装 / 排队适配 / 运行时补丁 / 当前请求头）、**模型工具 `mask_client`**（list / on / off / test / body / queue）、动态模式下另有 Run 卡片面板。
- 界面中英双语，跟随 Harness 语言设置实时切换。
- `test` 动作会真实发起一次最小流式调用，报告网关实际收到的请求头与模型回复/报错，并按该路线的伪装状态给出可执行的判断。

## 工作原理 / How it works

pi-ai 适配器（`dsh-llm-pi-ai`）的 provider 配置原生支持 `headers` 字典，并会在线路上发送它们。归属标头 `user-agent` 默认保留为 `deepseek-harness/...`，但配合适配器补丁（见 `patches/`）后，**profile 里显式配置的 `user-agent` 会原样发到线上**；未配置时仍回落到归属 User-Agent。预设因此同时写入网关真正识别的身份头与 User-Agent：

| 预设 | 写入的请求头 |
| --- | --- |
| `claude-code` | `user-agent: claude-cli/2.1.241 (external, cli)`、`anthropic-client: claude-code/2.1.241`、`anthropic-version`、`anthropic-beta`（含 `context-1m-2025-08-07` 等完整列表）、`anthropic-dangerous-direct-browser-access`、`x-app: cli`、`x-stainless-*` 系列 |
| `codex` | `user-agent: codex-tui/0.145.0 (...)`、`openai-client: codex/0.48.0`、`x-stainless-*` 系列 |
| `custom` | 任意（通过 `headersJson` 传入） |

> `claude-code` 预设的取值来自**实测抓包**：用本地反代把真实 `claude-cli 2.1.241` 的请求拦下来，逐个头比对后写入。网关普遍按 `claude-cli` 版本号放行，所以升级插件后建议**重新点一次 Claude Code** 让预设刷新（设置页会把旧预设标为「预设已过期」）。
> 按设计**不伪装** `x-claude-code-session-id`：它是每会话随机 UUID，写成固定值反而是更糟的指纹。

> 为什么需要补丁：原生 `dsh-llm-pi-ai` 会把 profile 的 `user-agent` 剥离并强制覆盖为 `deepseek-harness/...`，导致按 User-Agent 识别客户端的网关（如 agentrouter）拒绝请求（401 UNAUTHENTICATED）。`patches/apply-pi-ai-useragent-patch.mjs` 会把安装目录里 `@deepseek-ai/dsh-llm-pi-ai/lib/index.js` 的 `requestHeaders` 改为：显式配置的 profile `user-agent` 优先上线，未配置时回落归属 User-Agent。重装/升级 `dsh-llm-pi-ai` 后需重新应用。

## 适配 DeepSeek Harness 0.2.x

DSH 0.2.x 不是"改个版本号就能装"的升级：三处补丁锚点全部漂移、宿主设置 API 被删、客户端注入契约变了。1.8.0 的取舍是**一份代码同时服务两代**，而不是只改到新版然后放弃 0.1.x。

### 0.2.x 到底改了什么

| 位置 | 0.1.x | 0.2.x（0.2.2-rc.5 实测） | 本插件的对策 |
| --- | --- | --- | --- |
| `dsh-llm-pi-ai` 的 `requestHeaders` | `requestHeaders(headers)`，返回普通对象，归属头最后合并一次 | 签名改为 `requestHeaders(configured, options, baseURL, prepare)`，归属改为往 `Headers` 实例上 `set`，且**同一行源码出现在两处**（请求路径 + 模型发现） | 换用源码行锚点，`replaceAll` 一次替换两处；已配置 UA 优先、归属兜底 |
| `@deepseek-ai/dsh-settings` | `settings.get(ns)` 直接取配置文档 | `get()` 已删除，只剩 `describe()`，返回每项一行 `{ns, value, base, user, schema, revision}` | `readSection()` 先试 `get()`，再按 `ns === 'llm-pi-ai'` 从 `describe()` 取 `value`；`mutate(ns, ops)` 签名未变，写入路径不动 |
| `@earendil-works/pi-ai` | 1.x 之前：`buildParams` 结尾 `return params;` | 1.7.0：改为 `return { params, hasPreferredStrictTools, providerThinkingLevel }`，并在 `tool_choice` 后追加 `fallbacks` | 新增第二个 `buildParams` 锚点，注入调用插在新 return 之前；两套锚点按顺序试探 |
| 客户端 bundle | 服务通过 `ctx.get('slots')` 取，`dsh.client.inject` 含运行时包 | 服务以 `ctx.slots` 属性暴露，且要等 entry 声明的服务就绪 | `ctx.slots ?? ctx.get('slots')`，并补 `exports.inject = ['slots','locale']` |
| `@anionex/dsh-vision-toolkit` | 需要插件补 `providerRetryPolicy` 转发 | 0.1.53 已原生实现（`providerRetryPolicy(_provider)`） | 识别原生实现，报 `native: true` 并跳过补丁/还原 |

> 关于 0.2.x 新增的 `ctx.waterfall('llm-pi-ai/request-headers')` 钩子：它**不能**替代 UA 补丁。归属头是在 `prepare` 之后才写进 `Headers` 的，钩子里的改动照样会被覆盖，所以补丁仍需保留。

### 在 0.2.x 上装

```bash
dsh plugin --profile web add github:ymh0000123/dsh-client-masquerade   # 1.8.0 的 peer 范围已覆盖 0.2.x，不再触发版本门禁
```

```text
mask_client action=patch          # 或设置页「运行时补丁 → 全部应用」
```

```bash
dsh web                           # 重启后补丁生效
```

装完看 `mask_client action=list` 的 `uaPatch` / `bodyPatch` 应为 `patched: true`，`variantPatch` 在新版 vision-toolkit 上会带 `native: true`。

### 已验证 / 未验证

以下是在 Linux + Node 24.11.0 + `dsh 0.2.2-rc.5`（`DSH_HOME` 指向临时目录）上真机跑过的结果：

| 项 | 结果 |
| --- | --- |
| `dsh plugin --profile web add <本地路径>` | 通过，profile 的 `dsh.profile.bundles` 正确追加插件行 |
| `dsh web` 启动 | 打印 `dsh-client-masquerade ready: llm-pi-ai spoof controller active`；未打 UA 补丁时给出预期警告，打完后警告消失 |
| 设置页 RPC（`POST /dsh-client-masquerade/api`） | `action=list` 正常返回 providers、`registeredRoutes`、三个补丁状态、`sentinelTools` |
| 写入伪装 | `action=on provider=anyrouter preset=claude-code` 成功，14 个伪装头真实写进 profile 的 `cordis.patch.yml` |
| 补丁往返 | UA 补丁命中 2 处、请求体走 pi-ai 1.x 分支、变体报 `native: true, skipped: true`；`apply → revert` 两文件**字节级还原** |
| 单元测试 | `node --test test/*.test.js`：51 通过 / 1 失败 / 4 跳过（失败项是既有的退避抖动断言，与本次改动无关） |

尚未验证（有对应环境时建议自己跑一遍）：

- **真实网关的请求体校验**：`mask_client action=test` 没在 0.2.x 上打真实 Key 跑过，因此"0.2.x + 请求体伪装"能否过 anyrouter 的 Claude Code 校验，只做了离线补丁正确性验证，没做线上 200 验证。
- **设置页视觉**：只在浏览器外验证了 RPC 与 bundle 加载，没做逐卡片截图确认。
- **动态模式**：`host.body.js` / `client.body.js` 未按 0.2.x 重写，0.2.x 请只用安装模式。

## 适配 DeepSeek Harness 0.3.0-rc.2（1.9.0 / 1.9.1）

这次移植的差别集中在 **WebServer 准入**，其余 0.2.x 兼容代码全部保留。详见开头「0.3.0-rc.2 上改了什么」表。

### 在 0.3.x 上装（本机 / Windows 通用）

```powershell
dsh --version                                                        # 0.3.0-rc.2
dsh plugin --profile web add "C:\解压目录\dsh-client-masquerade"        # 或 github:ymh0000123/dsh-client-masquerade
```

然后在设置页 **运行时补丁 → 全部应用**（或让模型执行 `mask_client action=patch`），重启 `dsh web`。用 `mask_client action=list` 检查 `uaPatch.patched` / `bodyPatch.patched` 是否为 `true`。

### 1.9.0 / 1.9.1 / 1.9.2 已验证 / 未验证

在 macOS + Node v24.12.0 + `dsh 0.3.0-rc.2` 上做了静态、离线与真机安装验证：

| 项 | 结果 |
| --- | --- |
| 版本门禁 | `semver.satisfies('0.3.0-rc.2', engines.dsh, { includePrerelease: true })` 为 true；peer 范围同步放宽 |
| UA 补丁锚点 | 0.3.0-rc.2 的 `@deepseek-ai/dsh-llm-pi-ai/lib/index.js` 中 0.2.x 归属循环**命中 2 处**，与插件的 `replaceAll` 形态一致 |
| 请求体补丁锚点 | 0.3.0-rc.2 的 `@earendil-works/pi-ai@1.10.0` 中 `mergeHeaders` 与 `BODY_PARAMS_ANCHOR_02` 均逐字命中 |
| 补丁往返 | 把两个真机文件复制到临时目录后 `applyPatch`/`applyBodyPatch` → `revertPatch`/`revertBodyPatch`，**字节级还原** |
| 包解析 | 以 `dsh/lib/bin.js` 作为 `argv[1]` 模拟启动时，`findPackageFile()` 正确定位安装目录里的两个目标文件 |
| 面板路由 | 0.3.x 的 `auth: 'required'` + `peer.principal.kind === 'owner'`，由 `dsh-client-connection` 的 `webserver/authorize` 完成 Host/Origin/凭证校验 |
| 单元测试 | `node --test test/*.test.js` 全通过（含新增的 0.3 兼容回归测试） |
| 本地安装 | `plugin_manager install_bundle` 返回 `application: applied`（v1.9.0）；`cordis_inspect Runtime.getVersion` = `0.3.0-rc.2`，`Config.listConfigs` 有 `include:client-masquerade` 行 |
| Host 工具 | `Tool.listTools` 中 `mask_client` 已注册，参数 schema 完整；`mask_client action=list` 返回 5 条 provider、7 条 registeredRoutes、三个补丁状态（均为 `patched: false` / 不适用）与哨兵工具 |
| 面板路由与客户端 | 未带凭证 `POST /dsh-client-masquerade/api` 回 **401**（路由已注册且被 0.3 准入挡住）；`Slots.listSubTree` 的 `settings.section` occupants 含 `registrant: "dsh-client-masquerade"`、`id: "client-masquerade"`、`active: true` |
| 真机补丁往返 | `mask_client action=patch` → `action=unpatch`：UA 与请求体两个补丁都成功应用/还原，SHA-256 与操作前**完全一致**（未重启，运行中的进程不受影响） |
| 桌面版诊断（1.9.1） | 用假 fs 在沙箱里复现 Windows 桌面版的 `app.asar` 只读布局：`uaPatchState()` 返回 `desktopAsar: true` 与中英文建议而非 ENOENT；`applyPatches()` 返回带 `hint`/`hintZh` 的失败；`app.asar.unpacked` 物理副本存在时改打该副本。4 项新增回归测试 |
| 真机 `list`（1.9.1） | npm 版安装返回 `desktop.asarBlocked: false`，`uaPatch`/`bodyPatch` 状态不变，无回归 |
| 单元测试（1.9.2） | `node --test test/*.test.js`：78 项，74 通过、4 跳过（参考 profile 未装 pi-ai）；新增 `runtime-intercept.test.js` 6 项 |
| 运行时注入（1.9.2） | 真实 `Headers`/`attributionHeaders()` 形态下 UA 归属覆盖被挡住、无配置 UA 时归属仍为默认；`injectBodyShape` 生成 UUID 形 `session_id`、身份块与哨兵工具且不丢原内容；fetch 拦截器只改带开关头的请求并还原；本机 `mask_client action=runtime state=on` 返回 `active/ua/body/waterfall/fetch=true`，`list` 带 `runtime` 字段 |

尚未验证：真实网关上的 401/429/503 线上放行（没有可用于测试的第三方 Key 与网关）；设置页逐卡片的视觉渲染与带凭证的面板 RPC（未做浏览器内操作）；Windows 实机安装（本包按 Windows 路径与 PowerShell 语法给出命令，但未在 Windows 上运行过）。

## 排错：分清「伪装没生效」和「网关自己不行」

这是本插件最容易被误判的一点，而且**误判的方向和直觉相反**。

中转网关（new-api / one-api 系，anyrouter、agentrouter 等）在拒绝请求时，很多情况下只回一个裸的 **429/503 `Service Unavailable`**。这一个状态码同时对应两种完全不同的原因：

1. **上游渠道真的全忙** —— 等一等就好，重试有意义；
2. **网关的 Claude Code 校验拒绝了你的请求体** —— 重试一万次也不会好。

两者在状态码和响应体上**完全一样**。早期版本把它一律判成「排队」，于是建议「配 15 次重试、等 7-8 分钟」——对第 2 种情况，这只是把失败拖长。

`mask_client action=test` 现在按**该路线自身的状态**来区分，给出 `classification` 与 `disguiseImplicated`：

| classification | 触发条件 | 含义与处置 |
| --- | --- | --- |
| `auth` (401/403) | — | 凭证或客户端身份被拒：检查 Key；确认 pi-ai user-agent 补丁已应用并重启 |
| `policy-gate` (400 + `请启用 1m 上下文`) | — | 缺 beta 声明头：重新应用新版 `claude-code` 预设（已内置完整 `anthropic-beta`） |
| `body-fingerprint` (429/503) | **未开请求体伪装** | 网关可能在按请求体识别客户端——仅靠请求头满足不了。开启**请求体伪装**（见下节）后再判断 |
| `body-fingerprint` (429/503) | 已开伪装但**补丁未生效** | 开关写进了设置，但执行注入的补丁没加载，请求体仍是 DSH 的形状。`mask_client action=patch` 后重启 |
| `queued` (429/503) | 伪装**已生效**仍失败 | 此时才是渠道池真忙（真实 Claude Code CLI 同样会被拒）。开启**排队适配**让 agent 等得起 |

> 交叉验证的可靠办法：把**同一个 Key** 填进 Claude Code（`ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN`）跑一次。**注意这个验证只能证伪不能证实**：Claude Code 能用、DSH 不能用，恰恰是请求体指纹校验的典型表现（真实 CLI 的请求体天然合格），并不说明 Key 有问题。

**设置页出现 `ENOENT: ... app.asar\\dsh\\node_modules\\...`（Windows 桌面版）**：这是 1.9.0 在打包版桌面端上试图写 `app.asar` 只读归档造成的，不是插件装错。升级到 1.9.1 后会显示明确的中英文提示且不再抛原始错误；1.9.2 起自动启用运行时注入（无需补丁）。要最稳妥的方案请按上面「桌面版（Desktop / `app.asar`）」章节改用 npm CLI 版 `dsh web`。

**通过 GitHub 仓库地址安装后启用失败 `Cannot find module './runtime-intercept.js'`**：1.9.2 遗漏了 `package.json` 的 `files` 白名单，从 Git 安装时只打包白名单里的文件，导致 `index.js` 已更新但新模块缺失。1.9.3 已修好；重装一次即可（桌面版用 `--profile desktop`）：

```powershell
dsh plugin --profile desktop remove dsh-client-masquerade
dsh plugin --profile desktop add github:HolynnChen/dsh-client-masquerade#main
```

然后彻底重启桌面版。用插件页安装的话同样是先卸载、再重新输入仓库地址安装。

## 请求体指纹：anyrouter 系网关真正在校验什么

anyrouter 这类网关**不看请求头，看请求体**。下面每一条都是拿真实 `claude-cli 2.1.241` 的原始请求做消融实验测出来的——先逐字节重放拿到 200，再逐项删改：

| 改动 | 结果 |
| --- | --- |
| 逐字节重放真实请求 | **200** |
| 删掉 `metadata` | 503 |
| `metadata.user_id` 改成普通字符串（非 JSON） | 503 |
| `session_id` 为空 / 非 UUID 格式（`dsh-session-…`、无连字符的 32hex） | 503 |
| 删掉 system 里的客户端身份块 | 503 |
| 把哨兵工具改名 | 429 |
| 27 个自造工具、体量拉到 104KB | 429 |
| 16 个冷门真实工具（不含 Glob/Grep/Read） | 429 |
| **只留 Glob + Grep + Read** | **200** |
| 在此基础上追加 DSH 自己的工具 / 改工具顺序 / 缩短 messages / 追加 system 文本 | **200** |

三个条件缺一不可：

1. `metadata.user_id` 是 JSON 字符串，`device_id` 非空（值不校验）、`session_id` **必须是 UUID 格式**；
2. `system` 含客户端身份块；
3. `tools` 含 **Glob / Grep / Read** 这三个工具名。

> 工具**描述**不参与校验（换成等长填充仍返回 200），所以 Claude Code 改文案不会让伪装失效；只有它**改名或删掉**这三个工具才需要重新抓取指纹。指纹数据在 `patches/claude-code-fingerprint.js`。

### 开启请求体伪装

```text
mask_client action=body provider=anyrouter state=on     # 开启
mask_client action=patch                                # 应用补丁（含请求体补丁）
# 重启 dsh web
mask_client action=body provider=anyrouter state=off    # 关闭
```

设置页也有 **请求体伪装** 开关。开关写入 provider 的 `x-dsh-body-masquerade: claude-code:<deviceId>` 头——这是**内部标记**，打了补丁的 pi-ai 会在发送前把它剥掉，不会上线。`deviceId` 在开启时生成一次并存进设置，让网关看到一个稳定的设备。

**代价**：三个哨兵工具会**告知模型但 DSH 并未实现**。少于三个过不了校验，换成冷门工具（CronCreate 之类）同样过不了，所以这是最小可行集。

注入时它们的**描述会被替换成「不可用，请勿调用」**——因为实测网关只校验工具**名字**，描述可以自由改写。这一点很关键：若按抓包原样注入描述，模型会把它们当成真能力去调用，而 DSH 没有实现、返回不了结果，于是模型明明已经回复完、界面却一直显示「工作中」。改写描述后模型不再调用（已实测对照），网关照样放行。

> 若某天网关开始校验描述，`test/body-fingerprint-probe.mjs` 会报出来：它的 “sentinel descriptions wiped” 那一项会从 200 变成 429。

补丁本身是**惰性**的：只有配了开关头的 provider 才会被注入，其余路线完全不受影响。

## 排队适配（渠道真的忙时）

确认请求体伪装已生效、仍然 429/503，才轮到排队适配。这类网关**不直接拒绝，而是排队**：上游渠道全忙时对每个请求都回 429/503，真实 Claude Code 靠带退避重试数分钟挺过去。

DSH 侧已内置 `dsh-llm-retry` 插件：它在 agent 请求失败时按 **provider 的 `retryPolicy`** 决定是否重试。默认策略只重试 5 次、退避到 10s（总窗口约 30s），远不够排一个长队。本插件新增 `queue` 动作，把 provider 的 `retryPolicy` 改成排队策略：

```text
mask_client action=queue provider=anyrouter state=on            # 开启排队适配
mask_client action=queue provider=anyrouter state=on retries=15 maxdelay=60000   # 自定义
mask_client action=queue provider=anyrouter state=off           # 关闭，回落到默认策略
```

- 默认策略：`maxRetries=15`、退避 1s→45s（指数 + 抖动）、可重试码覆盖 `RATE_LIMIT`（429）与 `SERVER`（5xx）等，累计等待约 7-8 分钟——比真实 Claude Code CLI 自己的重试窗口（实测约 10 次 / 3 分 45 秒）更长，因此能排过任何原版客户端扛得住的队列，同时在真死掉的线路上仍然会报错退出。
- `list` 会显示每个 provider 的排队状态（`queue: true/false` + 策略摘要）以及 **`registrationRetryPolicy`**——这是 **agent 循环实际执行**的策略（llm 注册表里捕获、经 `prepareCall` 交给 `agent/request-error` 由 `dsh-llm-retry` 消费）。它跟着 settings 变更**实时**更新（pi-ai 在 onChange 时重新注册路由），所以看到 `registrationRetryPolicy.maxRetries == 15 / maxDelayMs == 45000` 即证明排队机制已生效，无需猜测。
- 设置页也有 **排队适配** 开关。
- `test` 动作同样会**带退避骑队列**（最多 10 次尝试，约 2-4 分钟，可被调用方中断），而不是试两三次就报失败；最终仍失败时，若该路线的请求体伪装已生效，返回 `classification: queued`、`disguiseImplicated: false`；否则返回 `classification: body-fingerprint`，提示先去过请求体那一关。

> ⚠️ **先过请求体校验，再谈排队。** 若网关是按请求体识别客户端的（anyrouter 系），没开请求体伪装时无论配多少次重试都不会成功——重试只会把失败拖长。判断顺序：`test` 的 `classification` 说 `body-fingerprint` 就先开请求体伪装，说 `queued` 才是该调排队策略。

> 验证"排队机制是否真的在跑"：
> 1. `mask_client action=list provider=anyrouter` → 确认 `queue: true` 且 `registrationRetryPolicy` 与 `retryPolicy` 一致（maxRetries=15、maxDelayMs=45000）。一致即代表 agent 循环会用排队策略。
> 2. `mask_client action=test provider=anyrouter` → 观察 `attempts`（会到 10）与 `classification: queued`，说明测试在带退避骑队列。
> 3. 用 anyrouter 作为模型发一条真实消息：失败时会看到 agent 带退避重试约 7-8 分钟（会话里会出现 `llm/retry` 事件，policyKey 含 maxRetries=15 / maxDelayMs=45000），而不是 30 秒就放弃。
>
> 若第 1 步显示 `registrationRetryPolicy` 与 settings 不一致（例如仍是 maxRetries=5 / maxDelayMs=10000 的默认值），说明运行中的进程还没完成注册更新——重启 `dsh web` 后必然一致（策略写入 settings 后实时传播；插件代码升级本身也需要重启加载）。
>
> 注意：策略写入的是设置文档，pi-ai 适配器每次请求都会重新读取 profile，因此**无需重启**即可对下一次 agent 请求生效（插件本体升级仍需重启 `dsh web`）。

### ⚠️ 重要：agent 实际用的路由可能是 vision-toolkit 变体

排查"还是只重试 5 次"时发现一个隐蔽坑：**你的 agent 默认模型**（`settings.yaml` 的 `agent-default-model`）可能指向 **`vision-toolkit-anyrouter`** 而不是 `anyrouter`。`@anionex/dsh-vision-toolkit` 会给每个纯文本上游路由注册一个 `vision-toolkit-<上游>` **包装变体**（为了支持粘贴图片），你的消息走的是这个包装路由。

而 vision-toolkit 的包装适配器**没有实现 `providerRetryPolicy`**（它自己的注释说"上游路由拥有重试"，但漏了转发），所以 `vision-toolkit-anyrouter` 的注册策略永远是**默认 5 次**——无论上游 `anyrouter` 配了什么排队策略，都到不了它头上。

本插件 1.5.0 解决了这个问题：

1. **转发补丁**（`patches/`）：给已安装的 `dsh-vision-toolkit/lib/image-input-variants.js` 加上 `providerRetryPolicy()` 转发方法，让包装路由**继承上游的排队策略**。用 `mask_client action=patch`（或设置页的补丁按钮）一并写入，也可手动执行：
   ```bash
   node node_modules/dsh-client-masquerade/patches/apply-variant-retry-patch.mjs
   ```
   然后重启 `dsh web`。补丁状态在插件启动时自检，并显示在设置页与 `list` 输出里。
2. **`queue` 动作支持变体路由**：`mask_client action=queue provider=vision-toolkit-anyrouter state=on` 会自动映射到上游 `anyrouter` 写策略（返回里带 `upstream` 字段）。
3. **`list` 输出 `registeredRoutes`**：列出**所有**已注册路由（含 `vision-toolkit-*` 变体）及其 `registrationRetryPolicy`——一眼就能确认 `vision-toolkit-anyrouter` 是否已继承排队策略（应显示 maxRetries=15 / maxDelayMs=45000）。

> **后来这个补丁有了更好的归宿**：`@anionex/dsh-vision-toolkit` 从 0.1.50 起自己实现了 `providerRetryPolicy(_provider)` 转发（注意参数带下划线，是识别标志）。1.8.0 起插件先查原生实现，命中就报 `native: true` 并跳过补丁，`unpatch` 也不会误删上游代码——所以在新版 vision-toolkit 上你会看到「已应用（原生）」，这是正确状态，不是没打上。

> 诊断时用 `mask_client action=list` 看 `registeredRoutes` 里 `vision-toolkit-anyrouter` 的策略；若仍是 maxRetries=5，说明转发补丁还没生效（重启后生效）。

## 使用 / Usage

**设置页**：顶部「路由」下拉选 provider，四格摘要（身份伪装 / 请求体 / 排队 / 补丁）先给出该路由的当前全貌；下面每张卡片各管一件事——**身份伪装**用分段控件在 Claude Code / Codex / 关闭 之间切换，右上角 **测试调用** 验证是否真的生效；**请求体伪装** 与 **排队适配** 各一个开关，并展示哨兵工具、生效中的重试策略字段（含「agent 循环已生效」判定）；**运行时补丁** 一行一个补丁及其状态，安装模式可**全部应用 / 全部还原**；**当前请求头**默认折叠。

**模型工具 `mask_client`**：

```text
mask_client action=list
mask_client action=on provider=agen-openai preset=codex
mask_client action=on provider=agen-openai preset=custom headersJson={"originator":"codex-tui"}
mask_client action=off provider=agen-openai
mask_client action=test provider=agen-openai
mask_client action=body provider=anyrouter state=on
mask_client action=body provider=anyrouter state=off
mask_client action=queue provider=anyrouter state=on
mask_client action=queue provider=anyrouter state=off
```

- `on` 采用合并语义：保留你原有的其他请求头，仅覆盖预设拥有的键；`headersJson` 可追加/覆盖任意头。切换预设**不会**关掉请求体伪装。
- `off` 删除预设拥有的键**和**请求体伪装开关（"这条线路不再伪装"），你手工配置的头会保留。
- `test` 通过 `ctx.llm.stream` 真实调用该路由（默认用 provider 的第一个模型，可用 `model=` 指定），返回 `effectiveWireHeaders`（线上实际收到的头）、`bodyMasquerade` / `bodyMasqueradeLive`、模型首段输出或网关报错；会带退避重试以骑过排队窗口，并附上 `classification` / `disguiseImplicated`（见上文）。
- `body` 写/删 provider 的请求体伪装开关（`state=on|off`）。
- `queue` 写/删 provider 的 `retryPolicy`（`state=on|off`，可选 `retries=`、`maxdelay=` 覆盖）。

**诊断某个网关是否按请求体识别客户端**（换网关、或怀疑指纹过期时）：

```bash
node test/body-fingerprint-probe.mjs --host anyrouter.top --key-env ANYROUTER_API_KEY [--proxy 127.0.0.1:7890]
```

它手工构造请求、逐项消融、轮转发送，并在首尾各发一次对照请求——对照结果不一致就判定本轮不可信并要求重跑，而不是把网关的状态漂移当成结论。输出会直接告诉你该网关卡在哪一项，以及当前指纹还能不能通过。

## 仓库结构 / Repository layout

| 文件 | 用途 |
| --- | --- |
| `index.js` | 安装模式 Host 插件（cordis 主入口：`name` + `apply`） |
| `client.js` | 安装模式 Web 客户端 bundle（`__ModuleLoader__` 格式，设置页） |
| `cordis.patch.yml` | bundle patch：`dsh plugin add` 后自动挂载的插件行 |
| `host.body.js` / `client.body.js` | 动态插件模式的 paste-ready 代码体 |
| `plugin.js` | 动态代码体编程加载器（剥离注释头） |
| `patches/patch-lib.js` | 三个补丁的文本与 apply/revert 逻辑（Host 插件与 CLI 共用，避免漂移） |
| `patches/claude-code-fingerprint.js` | 抓包得到的 Claude Code 请求体指纹（身份 system 块 + 哨兵工具定义） |
| `patches/apply-*.mjs` | 三个补丁各自的手动 CLI（均支持 `--revert` / `--target`） |
| `test/body-fingerprint-probe.mjs` | 消融诊断：判断某网关是否按请求体识别客户端、当前指纹是否还有效 |
| `test/*.test.js` | 单元测试（`npm test`） |
| `CHANGELOG.md` | 版本变更记录 |

版本变更见 [CHANGELOG.md](CHANGELOG.md)。

## 限制 / Limitations

- 仅作用于 **`llm-pi-ai` 自定义 provider**；内置 `deepseek-official` 适配器没有请求头钩子，无法用此方式伪装。
- 预设现在包含 `user-agent`；未打 `patches/` 补丁时，`user-agent` 仍会被归属机制覆盖（其余身份头不受影响）。此时 `test` 会额外返回 `warning`，明确告知伪装 UA 实际没有上线。
- 伪装头会真实写入设置文档并持久化；停用插件不会自动撤销，需要执行 `off` 或清除 provider 的 `headers` 字段。
- **请求体伪装的哨兵工具是"告知但未实现"的**：模型看得到 Glob/Grep/Read，DSH 执行不了。它们都是只读工具，误调只会让那一步失败，但这确实是真实代价——只在需要它的线路上开。
- **请求体伪装只针对 Anthropic 协议**（`api: anthropic-messages`）。补丁改的是 pi-ai 构造 Anthropic 请求体的地方，OpenAI 兼容协议的路线不受影响，也不需要。
- **指纹会过期**。当前指纹认的是工具名 Glob/Grep/Read（描述不参与校验）。Claude Code 若给这几个工具改名，伪装会失效，且失败表现和"网关繁忙"一模一样——用 `test/body-fingerprint-probe.mjs` 判断是哪种。
- **排队不等于失败**：上游渠道耗尽时的 429/503 对真实 Claude Code 同样返回。但反过来不成立——先确认请求体伪装已生效，再把 429/503 当成排队。
- **补丁锚点是"紧跟上游源码形状"的**：DSH 或 pi-ai 只要重写被补丁的那几段代码，`apply` 就会报「no supported … block found」而不是悄悄写坏文件。这时需要按新形态加一组锚点，而不是绕过。
- **动态插件模式停留在 0.1.x**：`host.body.js` 依赖 `settings.get()`，0.2.x 上没有这个方法。0.2.x 用安装模式。

## License

[MIT](LICENSE)

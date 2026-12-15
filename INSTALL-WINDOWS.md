# dsh-client-masquerade 1.9.3 · Windows 安装说明

适配 **DeepSeek Harness 0.3.0-rc.2**（本机验证版本），同时兼容 0.1.x / 0.2.x / 0.3.x（`engines.dsh: >=0.1.0-rc.6 <0.4.0-0`）。
解压后目录 `dsh-client-masquerade\` 就是插件包本体，下面所有命令在 **PowerShell** 里执行。也可以直接 `git clone` 本仓库，把克隆出来的目录当作下面的 `dsh-client-masquerade\`。

## 0. 先确认版本

> ✅ **桌面版（安装目录里有 `resources\app.asar`）从 1.9.3 起可直接用**：检测到 `app.asar` 只读归档时会自动启用**运行时注入模式**——User-Agent 与 Claude Code 请求体指纹在内存中注入，无需文件补丁、无需重启。升级后先按本文第 1 步更新目录并**彻底重启桌面版**（托盘退出/结束全部进程），刷新页面，在补丁卡片看到「桌面版已启用运行时注入」即生效；然后正常用预设 + 请求体伪装，并用「测试调用」对真实网关验证一次。
>
> 该模式是实验性、非 DSH 官方背书的运行时注入，若网关仍不放行，最稳妥方案仍是改装 npm CLI 版（与桌面版可并存，profile 不同）：
>
> ```powershell
> npm i -g @deepseek-ai/dsh
> dsh --version
> dsh plugin --profile web add "C:\dsh-plugins\dsh-client-masquerade"
> dsh web
> ```
>
> 然后按下面第 2、3 步操作。若你还在用 1.9.0，点「全部应用」会报 `ENOENT: ... app.asar\dsh\node_modules\...`；1.9.1 起改为明确中文提示，1.9.3 起改为自动运行时注入。

```powershell
dsh --version
```

必须显示 `0.3.0-rc.2`（或 0.1/0.2/0.3 系列）。低于 0.3 也可以用，但本包主要针对 0.3.0-rc.2 移植；高于 0.4 会被版本门禁拒绝。

## 1. 安装插件

> **profile 名要看你用的是哪个端**：桌面版（Desktop app）用 `--profile desktop`（错误截图里的路径 `...\.dsh\profiles\desktop\node_modules\...` 就是它）；npm CLI 版 `dsh web` 用 `--profile web`。下面命令以 `web` 为例，桌面版请把 `web` 全部换成 `desktop`。可用 `$env:DSH_PROFILE`（在 DSH 的 shell 里）确认当前 profile。
>
> **如果你是在 DSH 插件页输入 GitHub 仓库地址安装的**（而不是解压本地目录）：从 Git 安装时 pnpm 只打包 `package.json` 的 `files` 白名单文件。1.9.2 曾漏掉 `runtime-intercept.js` 导致 `Cannot find module`；1.9.3 已修好，重装一次即可（桌面版 profile 是 `desktop`）：
>
> ```powershell
> dsh plugin --profile desktop remove dsh-client-masquerade
> dsh plugin --profile desktop add github:HolynnChen/dsh-client-masquerade#main
> ```
>
> 插件页安装的话：先卸载，再重新输入仓库地址安装，然后彻底重启桌面版。


把压缩包解压到任意**不含空格、便于输入**的目录，例如 `C:\dsh-plugins\`（解压后得到 `C:\dsh-plugins\dsh-client-masquerade\`），然后：

```powershell
dsh plugin --profile web add "C:\dsh-plugins\dsh-client-masquerade"
```

这条命令把本地目录作为 **`link:` 依赖**（pnpm 的本地目录链接，Windows 上是目录联接/符号链接）装进 `%USERPROFILE%\.dsh\profiles\web\node_modules`，并自动把 bundle 追加到该 profile 的 `dsh.profile.bundles`，**不需要手工改任何配置文件**。看到 `+ dsh-client-masquerade` 且退出码 0 即成功。

> ⚠️ 因为是链接安装，**解压出来的 `dsh-client-masquerade\` 文件夹在卸载前不要删除、改名或移动**，否则插件会加载失败。想让它固定在某处，就解压到长期保留的目录（如 `C:\dsh-plugins\`）。

> 也可以在线安装：`dsh plugin --profile web add github:ymh0000123/dsh-client-masquerade`，但那会拉 GitHub 上的 1.8.0（不支持 0.3.x）。**请用本压缩包里的本地目录。**

## 2. 应用运行时补丁（必做）

不打补丁时，伪装头里的 `user-agent` 会被 DSH 的归属机制覆盖成 `deepseek-harness/...`，按 User-Agent 识别客户端的网关会回 401；按请求体识别的网关还需要请求体补丁。

**推荐：图形界面** —— 打开 DSH 网页 → **设置 → 客户端伪装 / Client Masquerade** → **运行时补丁 → 全部应用**。或让模型执行 `mask_client action=patch`（下面所有 `mask_client ...` 都是**给 DSH 里的模型/工具**用的，不是 PowerShell 命令）。这一条会一次写入全部三个补丁（第三个只在装了 `@anionex/dsh-vision-toolkit` 时才需要）。

**命令行等价做法**（在 profile 目录里执行，写入前两个补丁）：

```powershell
cd "$env:USERPROFILE\.dsh\profiles\web"
node ".\node_modules\dsh-client-masquerade\patches\apply-pi-ai-useragent-patch.mjs"
node ".\node_modules\dsh-client-masquerade\patches\apply-pi-ai-body-patch.mjs"
# 仅当你装了 @anionex/dsh-vision-toolkit 时：
node ".\node_modules\dsh-client-masquerade\patches\apply-variant-retry-patch.mjs"
```

1.9.0 的脚本会从当前 `node.exe` 的位置、`DSH_INSTALL_DIR`、`%APPDATA%\npm` 与 nvm/pnpm 常见布局推导出 DSH 安装目录，再定位 `@deepseek-ai\dsh\node_modules\` 下的目标文件，**不用手工去找**。若报 `EPERM`，说明 DSH 装在受保护目录，改用「以管理员身份运行」的 PowerShell。应用后用 `mask_client action=list` 看 `uaPatch` / `bodyPatch` 的 `patched` 是否都为 `true`——某个补丁因权限失败时，设置页的「全部应用」提示可能仍显示成功。

## 3. 重启生效

补丁改的是已经加载进内存的模块文件，**必须真正重启**运行中的 `dsh web`：先在运行 `dsh web` 的终端按 `Ctrl+C`（或关闭启动器），再重新执行：

```powershell
dsh web
```

然后刷新浏览器页面。之后用 `mask_client action=list` 或设置页的补丁状态确认 `uaPatch.patched` 与 `bodyPatch.patched` 都为 `true`。直接再开一个 `dsh web` 不是重启原有的图形界面。

## 4. 使用

在 **设置 → 客户端伪装** 里选线路，点 **Claude Code** / **Codex** 预设即可写入伪装请求头；按请求体识别的网关再打开 **请求体伪装**，渠道池常回 429/503 的可打开 **排队适配**。也可用模型工具：

```text
mask_client action=list
mask_client action=on provider=<线路id> preset=claude-code
mask_client action=body state=on provider=<线路id>
mask_client action=off provider=<线路id>
```

完整功能、原理和排错见 `dsh-client-masquerade\README.md`。

## 5. 常见问题

| 现象 | 处理 |
| --- | --- |
| 启动日志 `skipping profile bundle "dsh-client-masquerade": ... is incompatible with dsh 0.3.0-rc.2` | 装的是 1.8.0 或更早版本：先 `dsh plugin --profile web remove dsh-client-masquerade`，再用本包 1.9.3 重装。不要 `allow-version --accept-risk` 强装旧版 |
| 启用插件报 `1 entry did not activate ... Cannot find module './runtime-intercept.js'` | 更新不完整：只换了 `index.js`，缺 `runtime-intercept.js`。把 1.9.3 包里**全部文件**覆盖到插件目录，或执行 `dsh plugin --profile desktop remove dsh-client-masquerade` 后重新 `dsh plugin --profile desktop add "C:\dsh-plugins\dsh-client-masquerade"`，再彻底重启；1.9.3 已加降级保护，缺文件也能加载但运行时注入会关闭 |
| 设置页报 `ENOENT: ... app.asar\dsh\node_modules\...` | 仍是 1.9.0 的旧代码驻留内存；升级到 1.9.3 并彻底重启桌面版后会自动启用运行时注入。仍不行才改用上面的 npm CLI 版 |
| 设置页里补丁显示「未应用」或 `list` 报 `uaPatch` / `bodyPatch` 不支持 | 确认 `dsh --version`，重启一次；再执行第 2 步。1.9.0 已通过 `profileContext.installAnchor` 定位安装目录 |
| 伪装开了但网关回 401 | User-Agent 补丁没应用或没重启 `dsh web` |
| 网关回裸 429/503，像渠道忙 | 打开**请求体伪装**并确认请求体补丁已应用；仍失败才是渠道池忙，用排队适配 |
| 升级 DSH / `pnpm install` 后失效 | 补丁是改第三方包的文件，重装后需重新执行第 2、3 步 |
| 用 curl 直连 `/dsh-client-masquerade/api` 返回 401 | 正常：0.3.x 要求已认证的浏览器 Peer；请从 DSH 网页设置页操作。若**设置页**也报 401/认证失效，关闭页面后用带凭证的 DSH 链接重新打开并登录 |

## 6. 卸载

```powershell
dsh plugin --profile web remove dsh-client-masquerade
```

卸载前建议在设置页点 **运行时补丁 → 全部还原**（或 `mask_client action=unpatch`），并对已伪装线路点 **Off** 清除写进 profile 的请求头；卸载不会自动做这两件事。卸载完成后再删除解压出来的文件夹。

---

打包内容：`dsh-client-masquerade\`（插件本体，含 `README.md`、`CHANGELOG.md`、`LICENSE`、`patches\`、`locale\`、`icon.svg`、`test\`）。
本机（macOS，`dsh 0.3.0-rc.2`）已验证：安装成功、`mask_client` 工具与设置页槽位注册、补丁应用/还原字节级还原、78 项单测（74 通过 / 4 跳过）、两个手动补丁脚本在无 `DSH_*` 环境变量时也能定位安装目录。Windows 桌面版（app.asar 只读）由用户截图反馈，已在沙箱中复现并加入回归测试，1.9.2 增加运行时注入模式、1.9.3 修复 GitHub 安装的打包清单；npm CLI 版 Windows 实机安装、浏览器内设置页渲染与真实网关放行未验证。

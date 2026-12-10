# magpie-hud

Magpie 模型网关的 Windows 桌面悬浮窗仪表盘：只读网关的四个接口（trace、requests、usage、concurrency），一屏显示实时输出速率、今日消耗、缓存命中率与当前并发；不改 Magpie 的 provider、路由、额度或任何网关配置，应用自身只写 `%APPDATA%\magpie-hud`。

## 目录

```
src/
  gateway.mjs       网关地址解析与四类只读请求（超时、串行去重、重试一次）
  trace.mjs         trace 增量合并（pid/seq 重建、按 id 覆盖、ids 裁剪）
  rates.mjs         实时速率采样、完成速率、5 分钟环形缓冲、时间戳解析
  metrics.mjs       快照汇总（Token/费用/缓存命中率/并发）
  collect.mjs       轮询编排（500ms/1s/15s/10s）、stale 与离线降频
  cli.mjs           --selftest：内置假网关跑一轮并输出 JSON 快照
  main.mjs          Electron 主进程：窗口、托盘、IPC、心跳、设置
  preload.cjs       contextBridge 白名单（沙箱 preload 必须是 CommonJS）
  renderer/         渲染页（原生 JS，无框架）
  format.mjs        展示格式化纯函数
  settings.mjs      设置默认值/校验/原子写入/位置回拉
  heartbeat.mjs     %APPDATA%\magpie-hud\alive 心跳
  selftest-ui.mjs   UI 自检入口（npm run verify）
  launch.mjs        启动器（固定 Electron 缓存到 E 盘）
plugin/             Magpie 启动器插件（magpie-hud-launcher，看护 HUD）
assets/icon.png     32×32 托盘图标
test/               node:test 单测与本地 JSON 夹具
```

## 安装

磁盘约束：所有依赖与 Electron 二进制必须落在 E 盘（C 盘空间紧张）。

```powershell
# 1. 在 E 盘仓库根安装依赖（node_modules 落在 E 盘）
cd E:\DevProjects\magpie-hud
$env:ELECTRON_CACHE = 'E:\DevCaches\electron-cache'
$env:ELECTRON_MIRROR = 'https://registry.npmmirror.com/-/binary/electron/'
npm install

# 2. 在 C 盘工作区用 junction 指向 E 盘的 node_modules
cmd /c mklink /J "C:\path\to\worktree\node_modules" "E:\DevProjects\magpie-hud\node_modules"
```

npm 源使用 `https://registry.npmmirror.com/`，`npm config get cache` 应为 `E:\npm-cache`。

## 运行

```powershell
npm start
```

`launch.mjs` 会把 `ELECTRON_CACHE` 指到 `E:\DevCaches\electron-cache` 再启动 Electron。窗口默认 340×150（最小 320×120）、无边框、透明、置顶、跳过任务栏。

旧版（380×168）配置在首次升级时自动迁移到 340×150；手动改过尺寸的配置保持原样（`settings.json` 里的 `defaultsVersion` 标记）。

## 托盘与快捷键

- 拖动：面板空白区。
- 滚轮：背景不透明度 40%–100% 按 5% 步进，立即生效并持久化。
- 托盘菜单：显示/隐藏、鼠标穿透、置顶、透明度重置、退出。
- 关闭窗口 = 隐藏到托盘；真正退出用托盘菜单「退出」。

## 随 Magpie 自动启动

`plugin/` 是 Magpie 本地路径插件 `magpie-hud-launcher`：插件宿主启动时检查 HUD 心跳，不在就以 detached 方式拉起（HUD 独立于宿主存活），之后每 30 秒复查；靠心跳保证幂等，宿主重启不会重复拉起。

在仓库根执行：

```powershell
npm run install-plugin                   # 安装：magpie plugin add <仓库绝对路径>\plugin
npm run uninstall-plugin                 # 卸载：magpie plugin rm <仓库绝对路径>\plugin
magpie plugin off <仓库绝对路径>\plugin    # 临时停用看护
magpie plugin on  <仓库绝对路径>\plugin    # 恢复看护
```

- 本地路径插件的 `add`/`rm`/`off`/`on`/`options` 只认**绝对路径**（`npm run install-plugin` 已代为解析），用包名 `magpie-hud-launcher` 或 `.\plugin` 都会报 `no plugin`；`magpie plugin list` 里显示为 `…\plugin  on`。
- HUD 可执行文件优先级：`MAGPIE_HUD_EXE` 环境变量 → 插件选项 `exePath` → `%LOCALAPPDATA%\Programs\magpie-hud\Magpie HUD.exe` → `E:\DevCaches\magpie-hud-dist\win-unpacked\Magpie HUD.exe`。都找不到只记一条日志，不影响 Magpie 启动。
- 心跳：`%APPDATA%\magpie-hud\alive`，HUD 每 10 秒写一次；托盘「退出」写 `quitByUser:true`，本次插件加载期间不再拉起；宿主重启后会按心跳时间与本次加载时刻重新判断，所以托盘退出只在本次宿主生命周期内生效。
- 停用插件只停止看护，**不会结束已在运行的 HUD**（HUD 由系统 shell 拉起，不在 Magpie 插件宿主的作业里）；窗口仍由托盘菜单「退出」关闭。

## 构建

```powershell
npm run build   # 离线目录构建（scripts/build.mjs），产物在 E:\DevCaches\magpie-hud-dist\win-unpacked\
npm run dist    # 同 build（当前只出目录版，未做安装包）
```

electron-builder 缓存位于 `E:\DevCaches\electron-builder-cache`（`%LOCALAPPDATA%\electron-builder` 已 junction 过去），Electron 缓存位于 `E:\DevCaches\electron-cache`。

## 自检

```powershell
node --test                  # 纯函数与集成单测
node src/cli.mjs --selftest  # 数据层假网关快照，退出码 0
npm run verify               # UI 自检：固定假快照渲染后断言 DOM 文本
```

`npm run verify` 以 `MAGPIE_HUD_SELFTEST=1` 启动隐藏窗口，注入固定快照并断言页面里出现 `29`、`36.7`、`141.7M`、`$6.89`、`3 次未定价`、`81.3%`、`运行中 2`、`等待 1`。失败时退出码非 0。

`MAGPIE_HUD_START_CHECK=1 npm start` 会在窗口就绪后打印 `WINDOW_READY` 并 2 秒后优雅退出，用于冒烟验证。

截图（给 Owner 看尺寸与信息密度）：`MAGPIE_HUD_SHOT=E:\DevCaches\Temp\hud.png npm start`，真实采集器跑起来、拿到首批快照后再等 1.5s 抓图并退出 0；`MAGPIE_HUD_START_CHECK_MS` 可调冒烟存活时长。

## 数据来源

只读以下四个接口（地址优先级 `MAGPIE_ADDR` → `MAGPIE_GATEWAY` → `http://127.0.0.1:3425`，有 `MAGPIE_KEY` 时带 Bearer 鉴权）：

| 接口 | 频率 | 喂给的指标 |
| --- | --- | --- |
| `GET /v1/magpie/trace?after=<seq>` | 500ms | 实时速率（`estTok`/`contentAt` 差分）、进行中路由、完成路由的真实 `out`/`ms`/`ttft` |
| `GET /v1/magpie/usage/requests?period=today&limit=200` | 10s | 近 5 分钟生成速度的回补行（按 `route_id` 去重，取 out 最大的重试行） |
| `GET /v1/magpie/usage?period=today` | 15s | 今日 Token、今日费用 `cost`、`unpriced` 次数、今日缓存命中率、小时桶 |
| `GET /v1/magpie/usage?period=7d` | 15s | 7 日缓存命中率（UI 放在 tooltip） |
| `GET /v1/magpie/concurrency` | 1s | 运行中（`requests`）与等待（`waiting`） |

同一接口同一时刻只保留一个在飞请求，重叠调用复用在飞 Promise；失败自动重试一次。

## 指标口径

- **实时速率**：每条进行中路由取最近 3 秒采样，速率 = ΔestTok / ΔcontentAt（tok/s），所有进行中路由求和；采样间隔 >5s 视为无效。UI 标注「估算」。
- **estTok 是估算值**：其绝对值与真实 `out` 最大约 -62% 偏差，**不可**直接当作已输出 token 数展示或累加；只有相邻采样差分可用于实时速率。
- **生成窗口 `genMs`**：`ms - start`，起点取 `ttft` / `firstReasoning` / `firstText`（requests 为 `ttft_ms` / `first_reasoning_ms` / `first_text_ms`）中最小的正数。含思考段时从思考首 token 起算，不把网络与排队算进去；没有正数起点按 unrated 处理，不用 0 兜底。
- **完成速率**：`out / (genMs / 1000)`；仅 `out > 0` 且 `200 ≤ genMs < 3600s` 可评分（rated），否则不参与，不用 `out/ms` 替代。
- **近 5 分钟**：**生成速度**，`Σrated_out ÷ Σrated_genMs × 1000`（加权，绝不逐请求算术平均）。只统计窗口内可评分行；首字等待、工具等待与空闲时间都不进分母。没有 rated 行返回 `null`，UI 显示「—」，不是墙钟吞吐（旧口径 `Σout / 300s` 会把空闲算进分母，实测低 5.7 倍）。完成路由（真实 out + 完成时刻）与 requests 回补行按 `route_id` 去重后进环形缓冲。回补行时间戳支持 ISO 8601（含时区）、毫秒、秒；无法解析或窗口外的行直接丢弃，不用 `now` 兜底。
- **今日 Token**：`input + output + cache_read + cache_write`。
- **今日费用**：网关 `cost`（USD）。`unpriced > 0` 时单独显示「N 次未定价」；`credits` 不是 USD，不混算。
- **缓存命中率**：`cache_read / (input + cache_read + cache_write - cache_unknown)`；分母 ≤ 0 显示「—」。
- **并发**：运行中 = `requests`，等待 = `waiting`。
- **失败处理**：任一接口失败保留上次数据并标记 stale；网关连续不可达 >10s 置 offline 并降频到每 5s，恢复后复位。

## 已知取舍

- **只有目录版产物**：`npm run build` 与 `npm run dist` 同为 `--dir` 目录版（`E:\DevCaches\magpie-hud-dist\win-unpacked\`），不做 NSIS 安装包。
- **7 日缓存命中率只在 tooltip**：340×150 的空间留给实时速率、今日 Token/费用与今日命中率；未定价次数以角标呈现，不占主行。
- **插件路径绑定当前 worktree**：`magpie plugin add` 记录的是绝对路径，worktree 移动或删除后需要重新 `npm run install-plugin`。
- **托盘退出只在本次插件宿主生命周期内生效**：宿主重启后会按心跳重新判断并可能重新拉起。

## 故障排查

- **网关离线**：窗口显示离线标记并降频到每 5s 重试；确认 Magpie 网关在监听（默认 `127.0.0.1:3425`），检查 `MAGPIE_ADDR` 是否被插件宿主注入了 `0.0.0.0:` 前缀（会自动归一为 `127.0.0.1`）。
- **穿透后找不到窗口**：托盘菜单是唯一入口；右键托盘图标关闭「鼠标穿透」，或选「显示」。
- **窗口跑到屏幕外**：重启后会自动检测并拉回主屏中心；也可删除 `%APPDATA%\magpie-hud\settings.json` 重置。
- **退出后又被拉起**：M2 启动器会读取 `%APPDATA%\magpie-hud\alive` 的 `quitByUser`；用户从托盘「退出」会写 `true`。
- **electron-builder 卡在下载 electron zip**：不要直接调 electron-builder，用 `npm run build`（`scripts/build.mjs` 固定 `--config.electronDist` 为已安装的 `node_modules/electron/dist`、缓存指向 E 盘、关闭签名）。
- **构建报 `EPERM: ... unlink '...\Magpie HUD.exe'`**：正在运行的 HUD 锁住了产物；先从托盘退出（或 `magpie plugin off <绝对路径>\plugin` 并结束 HUD）再构建。
- **`magpie plugin` 报 `no plugin`**：本地路径插件的 `rm`/`off`/`on`/`options` 只认绝对路径；用 `npm run uninstall-plugin` 或在命令里写完整路径。
- **卸载**：退出应用后删除 `%APPDATA%\magpie-hud` 与仓库目录；依赖缓存可删 `E:\DevCaches\electron-cache`、`E:\DevCaches\electron-builder-cache`。

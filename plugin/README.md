# magpie-hud-plugin

Magpie HUD 的 Magpie 插件：在 Magpie 启动时看护 Windows 桌面悬浮窗，并提供一个状态页面和五个工具。

- **页面**：Magpie 侧栏「插件 → Magpie HUD」，显示运行状态、实时速率、今日 Token/费用、缓存命中率与并发，可直接启停、重启和改运行时配置。
- **工具**：`hud_status`、`hud_start`、`hud_stop`、`hud_restart`、`hud_config`。
- **只读网关**：只读取 Magpie 的 trace、requests、usage、concurrency 四类接口，从不修改 providers、路由组、额度或 keys。

## 安装

```powershell
magpie plugin add magpie-hud-plugin
```

或从本仓库的 `plugin/` 目录本地安装（`add` 支持相对路径，其余子命令要绝对路径）：

```powershell
magpie plugin add .\plugin
```

首次使用前需要有一个可用的 HUD 可执行文件。优先级：

1. 插件选项 `exePath`
2. 环境变量 `MAGPIE_HUD_EXE`
3. `%LOCALAPPDATA%\Programs\magpie-hud\Magpie HUD.exe`

都找不到时插件只记一条日志，不影响 Magpie 启动。HUD 本体的构建与使用见主仓库：
<https://github.com/WMM321/magpie-hud>。

## 选项

| 选项 | 默认 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 是否看护启动 |
| `exePath` | `""` | HUD exe 路径，空则按优先级查找 |
| `respawnSeconds` | `30` | 心跳复查间隔 |
| `staleSeconds` | `90` | 心跳过期阈值 |
| `controlPort` | `3497` | 页面与控制服务端口（仅绑定 127.0.0.1） |
| `opacity` / `alwaysOnTop` / `clickThrough` | `0.9` / `true` / `false` | HUD 初值 |
| `width` / `height` | `340` / `150` | HUD 初值 |

## 行为说明

- 插件宿主启动时读取 `%APPDATA%\magpie-hud\alive` 心跳；新鲜且 pid 存活就不重复拉起，否则用 `explorer.exe` detached 启动，使其独立于插件宿主。
- `hud_stop` 是协作式停止：写控制文件让 HUD 自己退出，不强杀进程。
- 停用插件只停止看护与页面服务，不会结束已经在运行的 HUD。
- 托盘「退出」只在本次插件宿主生命周期内生效；宿主重启后会按心跳重新判断。

MIT License。

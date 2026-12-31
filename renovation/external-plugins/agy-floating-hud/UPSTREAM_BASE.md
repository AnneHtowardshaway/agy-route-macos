# AGY Floating HUD — 本机外置持久化基线与适配清单

## 上游基线信息

- **上游仓库**：`https://github.com/biTQ-m/agy-floating-hud.git`
- **拉取分支**：`main`
- **基线 Commit SHA**：`b542adc`（`fix(hud): harden WebSocket jump bridge against orphaned sidecars & ignore server-restart housekeeping turns`）
- **本机持久化目录**：`~/AGY-Studio/external-plugins/agy-floating-hud`
- **部署归属哨兵**：`.agy-external-managed`（与 AGY Studio 托管哨兵 `.agy-studio-managed` 严格物理隔离，避免官包升级/还原冲突）

---

## 本机定制适配清单（同步上游时对照重放）

### 1. H1 — Hooks 入口安全封装与降载
- **新增**：`hooks/run_hud_tracker.sh`
  - 优先查找 `/opt/homebrew/bin/python3`、`/usr/local/bin/python3`、`~/.pyenv/shims/python3` 等有效 Python 3 运行时，显式跳过未同意 Xcode 许可时会阻塞/报错的 `/usr/bin/python3` xcrun shim；
  - 任意异常情况下始终输出合法 Hook JSON（`Stop` 输出 `{"decision":"allow"}`，其余输出 `{}`）并以退出码 `0` 结束，绝不阻塞 Agent。
- **修改**：`hooks.json`
  - 统一通过 `./hooks/run_hud_tracker.sh` 调用 `hooks/hud_tracker.py`；
  - 移除高频冗余的 `PostToolUse(*)`（因 `AgyFloatingHud.app` 已通过 `DispatchSource` + `0.5s` 只读 SQLite WAL 实时感知工具执行），保留 `SessionStart`、`PreInvocation`、`PostInvocation`、`Stop`。
  - **恢复方法**：若希望恢复每次工具调用即写 `hud_state.json`，只需在 `hooks.json` 的 `agy-floating-hud-tracker` 下补回 `PostToolUse`（`matcher: "*"`，命令 `./hooks/run_hud_tracker.sh`）。

### 2. H1 — 排除 Antigravity IDE 误激活 & 保留 H3 设置字段
- **修改**：`macos/AgyFloatingHud.swift`
  - `activateAntigravity()` 回退遍历运行中应用时，显式排除 `com.google.antigravity-ide` 与名称包含 `Antigravity IDE` 的进程，防止 Desktop App 未运行时误唤起 IDE 窗口；
  - `struct HudSettings` 新增可选字段 `followHostTheme`、`darkTheme`、`lightTheme`、`lastHostTone`，避免原生悬浮窗 `saveSettings()` 写盘时覆盖 Sidecar 写入的 H3 主题联动配置。

### 3. H1 — 零 `rm -rf` 安全部署脚本
- **新增**：`scripts/safe-deploy.sh`
  - 支持 `--check-env`、`--install`、`--rebuild`、`--uninstall`、`--status`；
  - 全部清理/替换路径移入 `~/.Trash`（绝不使用 `rm -rf`）；
  - 编译前校验 `swiftc` 与 Xcode 许可协议，未同意时输出清晰指引 `sudo xcodebuild -license accept` 并安全退出；
  - 以 `copy` 模式部署至 `~/.gemini/config/plugins/agy-floating-hud` 并写入 `.agy-external-managed` 元数据。

### 4. H3 — 跟随 Antigravity 宿主全局明暗主题联动桥（对接路线 T1）
- **新增**：`sidecars/floating_hud/theme_sync.mjs`
  - 封装 `followHostTheme`（默认 `true`）、`darkTheme`（默认 `'cosmos'`）、`lightTheme`（默认 `'pewter'`）、`lastHostTone` 归一化与原子同步状态机。
- **修改**：`sidecars/floating_hud/main.mjs`
  - 接入 `theme_sync.mjs`，新增 `POST /api/host-theme` 与 `fastServer` 的 `POST /host-theme`；
  - 开启 `followHostTheme` 时，宿主切浅色自动写 `theme = lightTheme`，切深色自动写 `theme = darkTheme`，经 Swift `DispatchSource` `<5ms` 热换肤；关闭时完全保留用户手动主题。
- **修改**：`sidecars/floating_hud/web/index.html`
  - 复用与 `plan-tracker` / `agy-memory` / `workspace-explorer` 同构的 `MutationObserver` + `--background` 亮度探针（回退 `prefers-color-scheme`），自动上报宿主明暗态；
  - 设置栏新增「跟随 Antigravity 全局明暗主题」开关及暗色态偏好选择。

### 5. H2 — 与 `agy-studio-manager.sh` 外置继承联动
- `~/AGY-Studio/agy-studio-manager.sh` 的 `backup_shared_config_snapshot()` 自动备份 `plugin_data/workspace-explorer/settings.json` 与 `plugin_data/agy-floating-hud/settings.json`；
- `print_shared_inventory()` / `status` 纳入外置 HUD 状态与 Xcode 编译环境体检；
- 提供子命令 `hud-status`、`hud-install`、`hud-rebuild`、`hud-uninstall`。

### 6. H4 — 原生悬浮窗与 Sidecar 低 CPU 深度优化
- **修改**：`macos/AgyFloatingHud.swift`
  - 新增 POSIX `stat()`（`posixFileMtime` / `posixEffectiveSQLiteMtime`）替代 `FileManager.attributesOfItem`，彻底消除高频 `listxattr` / `getxattr` / `NSURL` 内核开销；
  - `listRecentConversationDBs` 改为常规高频仅 `stat()` 候选活跃会话（~40–65 个文件），全目录扫描采用 POSIX `opendir`/`readdir` 并降频至每 `25s` 或目录事件防抖（`0.35s`）触发；
  - 全部 SQLite / 文件 I/O 与合并计算移至后台串行 `utility` 队列（`refreshQueue`），避免阻塞 `@MainActor`；
  - 新增纯 ASCII ISO-8601 解析器 `parseFastISO8601`，替代热路径中的 ICU `ISO8601DateFormatter`；
  - 为 `readHookSessions`、`readSiblingSessions`、`readAnnotationTitle`、`inspectTaskChecklist` 增加基于 `stat()` mtime 的缓存并按上限裁剪历史缓存；
  - 隐藏态/收起态暂停常驻抽屉中的 `GlassProgressWash` / `SessionStatusGlyph` / `LivingAuroraMeshView` 动画；并将 `LivingAuroraMeshView`（`AuroraMeshNSView` + 预烘烤 `CGImage` 极光球）与 `SessionStatusGlyph` / `BeaconMiniActiveGlyph`（`BreathingStarNSView` + `CAShapeLayer`）彻底改为原生 AppKit `CALayer` Core Animation（由 WindowServer GPU 独立插值，实现 0Hz 主线程 SwiftUI DisplayList 重建），消除 120Hz ProMotion 下的 SwiftUI `.repeatForever` 动画开销；`VisualEffectBlur.updateNSView` 仅在属性变化时更新；
  - `inspectConversationDB` 遍历历史步骤时仅解码工具名（`decodeGenericToolNameOnly`），跳过非活跃历史行的 JSON 反序列化与 `URL(fileURLWithPath:)` `lstat`；
  - 定时心跳改为活跃/空闲自适应节奏并配置 `tolerance`，`hoverPollTimer` 兜底频率从 `25Hz (0.04s)` 降至 `0.30s`。
- **修改**：`sidecars/floating_hud/main.mjs`
  - `checkNavFileAndWake` 增加 `mtimeMs` 门控并将保底轮询从 `250ms` 降至 `2000ms`；
  - `writeBridgeStatus` 仅在状态实质变更时原子写盘并将保底心跳从 `5s` 调整至 `15s`。

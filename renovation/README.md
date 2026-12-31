# AGY Renovation 公共定制模块（macOS 跨版本继承与外置插件源码）

本目录收录自本地 `agy_Renovation` 脱敏接入的公共源码与使用文档，用于在 `agy-route` 仓库内持续维护 macOS 侧 AGY Studio 跨版本继承套件、Local Overlay 自动重放补丁及两个独立外置插件源码，同时通过 [sync-agy-renovation.sh](../scripts/sync-agy-renovation.sh) 保证后续本地增量更新可重复、幂等且经过零隐私（Zero-PII）门禁校验。

> **English Summary**: Sanitized public modules ingested from a local `agy_Renovation` workspace (`local-overlay`, `agy-mac-inherit-kit`, `external-plugins/workspace-explorer`, `external-plugins/agy-floating-hud`, and the macOS inheritance guide). Use `./scripts/sync-agy-renovation.sh` to re-sync future local updates safely with a built-in zero-PII and binary-hygiene gate.

---

## 目录结构（Included Modules）

| 路径 | 职责说明 |
| :--- | :--- |
| `local-overlay/` | **跨版本 Local Overlay 自动重放补丁层**（`apply-overlay.mjs` + `patches/`）：包含左栏运行中对话四色流动光条（Tier 1 融合 / Tier 2 独立兜底）、L3 虚拟器展开与主标题折叠修复、项目对话默认 20 条分页、L2 模型路由自定义 Tooltip、配置透传防清洗、`process-guard` 外置 Sidecar 识别、macOS `codesign` 交换目录隔离保护及单文件构建短用户名词边界规则。 |
| `agy-mac-inherit-kit/` | **macOS 跨版本权限与配置继承套件**：包含 `bootstrap-install.sh`、`agy-studio-manager.sh`、`agy-studio.command`、`agy-heal.command` 及公开零隐私预设 `presets/recommended.agypack.json`，用于初始化 `~/AGY-Studio` 持久化工作区（TCC 责任进程锚定、`ditto` 去隔离、相对软链 `user-data -> ../shared-user-data`）。 |
| `external-plugins/workspace-explorer/` | **文件工作台（Workspace Explorer）外置插件源码**：右侧辅助面板多工作区目录树、词级 Diff、四套光学主题、零锁 Node 运行时 Shim（`runtime/agy-node-shim.sh`）、安全部署脚本（`scripts/safe-deploy.sh`）与单元测试。 |
| `external-plugins/agy-floating-hud/` | **桌面悬浮窗（AGY Floating HUD）外置插件源码**：基于上游 `biTQ-m/agy-floating-hud`（MIT 协议，保留 `LICENSE` 与 `UPSTREAM_BASE.md` 归属说明）及本地 H1–H4 低 CPU / 主题联动适配源码。仅收录源码、测试与文档配图，不提交预编译的 `macos/AgyFloatingHud.app/`；在 macOS 上部署时由 `scripts/safe-deploy.sh --install` 或 `./install.sh` 按需本地编译。 |
| `AGY-Studio-Mac一键继承使用说明.md` | **macOS 权限与配置跨版本继承架构说明与全量命令速查**（已脱敏工作区路径为 `~/AGY-Studio`）。 |

---

## 有意排除的非公开/构建产物（Intentionally Excluded）

以下本地运行态数据、私密文件、官方发行包及编译产物**绝不纳入**本仓库，并由 `scripts/sync-agy-renovation.sh` 的硬排除清单与 `--check` 门禁双重拦截：

- **个人运行态数据**：`shared-user-data/`（本机原厂母本、偏好配置、私密规则、侧栏分组、日志、快照）、`backups-archive/`、`snapshots/`、`.local-overlay-backup/`、`.local-overlay-state.json`、`current` 软链。
- **官方独立发行包与草稿**：`AGY-Studio-v*-发行版-Mac/`、`*.zip`、`design-proposals/`。
- **编译产物与环境缓存**：`macos/AgyFloatingHud.app/`、任意 Mach-O / ELF 可执行文件、`*.dSYM/`、`*.dylib`、`*.so`、`*.o`、`__pycache__/`、`*.pyc`、`node_modules/`、`.build/`、`dist/`。
- **系统垃圾与敏感文件**：`.DS_Store`、`.git/`、`*.log`、`*.db*`、`.env*`、`*.local.*`、`private.*`。

---

## 源工作区入口路径说明（Upstream Root Entrypoint Note）

在本地 `agy_Renovation` 源工作区根目录中，顶层 `agy-studio.command` 与 `agy-heal.command` 通过 `exec /bin/zsh "$SELF_DIR/agy-studio-manager.sh" "$@"` 调用同目录的 `agy-studio-manager.sh`，而实际的 `agy-studio-manager.sh` 文件位于 `agy-mac-inherit-kit/` 目录内（与套件自带的 `agy-studio.command` / `agy-heal.command` 同级）。

因此：
- 本仓库仅统一收录 `renovation/agy-mac-inherit-kit/` 内完整配套的三个脚本入口（不单独复制可能断链的源根 `.command` 文件）。
- 如需在本机初始化独立运行工作区（默认 `~/AGY-Studio`），直接运行套件部署器即可自动把 `agy-studio.command`、`agy-heal.command` 与 `agy-studio-manager.sh` 一并部署至目标工作区根目录：
  ```zsh
  zsh renovation/agy-mac-inherit-kit/bootstrap-install.sh --target ~/AGY-Studio
  ```
  如需在该工作区启用 Local Overlay 与外置插件，可将 `renovation/local-overlay` 与 `renovation/external-plugins` 复制到 `~/AGY-Studio/` 同级目录。

---

## 后续同步与零隐私门禁（Future Local Updates）

在仓库根目录执行 `./scripts/sync-agy-renovation.sh` 即可从本地 `agy_Renovation` 目录幂等同步最新改动（源目录严格只读）：

```bash
# 1. 只读干跑预览：展示将要同步的文件差异与确定性脱敏规则（不修改 renovation/）
./scripts/sync-agy-renovation.sh --dry-run

# 2. 正式同步：默认读取 $AGY_RENOVATION_DIR 或 ../agy_Renovation，自动脱敏并执行零隐私门禁
./scripts/sync-agy-renovation.sh

# 3. 指定自定义源目录
./scripts/sync-agy-renovation.sh --source /path/to/agy_Renovation

# 4. 纯只读门禁审计（不依赖源目录，适用于 CI 与提交前核验）
./scripts/sync-agy-renovation.sh --check
```

同步脚本内置以下安全机制：
1. **Fail-Closed 隔离暂存**：先在临时目录完成白名单模块同步、硬排除过滤、确定性脱敏（替换绝对家目录路径、清理历史个人目录名、替换短用户名示例）与零隐私预检，全部通过后才按校验和幂等写入 `renovation/`（且不覆盖仓库自有 `renovation/README.md` 与 `renovation/.gitignore`）。
2. **零隐私与卫生门禁（`--check`）**：检测任何违禁目录/后缀、软链、编译态 Mach-O/ELF 二进制、真实绝对家目录路径（`/Users/<username>` / `/home/<username>` / Windows Users 路径）、本机短用户名泄漏、私密邮箱/密钥/JWT/内网 IP/非白名单 UUID，并核验 MIT `LICENSE` 与 `UPSTREAM_BASE.md` 归属文件完整存在。

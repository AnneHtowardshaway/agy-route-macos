# AGY Studio macOS 权限与配置跨版本继承架构说明（v2.1 整理版）

本工作区（`~/AGY-Studio`）采用 **「固定纯英文终端入口 + 程序与数据物理分离 + 外置独立插件仓 + Local Overlay 自动重放 + 同进程树 TCC 授权锚定」** 架构。无论后续 AGY Studio 发布多少个新版本（`v2.3.1`、`v2.3.2`、`v2.4.0`、`v3.0.0`……），或官方 Antigravity 客户端自动升级冲掉了补丁，均能做到 **直接拖入 `.zip` 一键直装、左栏四色光条与外置文件工作台自动无损叠加、一次授权终身免重弹、秒级升级与回滚**。

---

## 一、方案核心原理：为什么官方默认方式会反复弹权限，而本方案只需一次？

在 macOS（Sonoma 14 / Sequoia 15 / Tahoe 26.x+）安全体系下，修改 `/Applications/Antigravity.app` 内的 `app.asar` 与 `Info.plist` 并执行本地重签名（`codesign`），受两道系统级安全门禁约束：**Gatekeeper 隔离属性（`com.apple.quarantine`）** 与 **TCC「App 管理」（`kTCCServiceSystemPolicyAppBundles`）**。

### 1. 官方便携包直接解压使用的四大痛点
1. **每次换版 `.app` 身份变化触发 TCC 重授权**：每个新版压缩包里的 `AGY-Studio-vX.Y.Z-发行版-Mac.app` 都是未购买苹果企业证书的新路径 Bundle，给旧版 `.app` 授过的权限对新版无效。
2. **后台 `nohup` 脱离导致权限责任链漂移**：若子进程脱离终端会话成为 `launchd` 托管的孤儿进程，或残留了旧版后台 `studio-server` 占用会话，容易出现权限主体不一致或端口串版。
3. **浏览器/解压工具自带 Gatekeeper 隔离拦截**：新下载的 `.zip` 解压后会被打上 `com.apple.quarantine` 标记，直接双击会被系统拦截提示「无法验证开发者」。
4. **配置与原厂母本随旧文件夹散落**：每个发行版自带独立实体 `user-data/`，换新版后原厂纯净母本（`baselines/`）、L1–L6 细调开关、12 项实验特性、四大插件配置、外部记忆库路径、侧栏分组与个人私密规则均需手动搬迁。

### 2. 本方案的五层破局机制

```mermaid
flowchart LR
  Entry["固定纯英文入口<br/>agy-studio.command"] -->|"同进程树 exec"| Engine["跨版本继承引擎<br/>agy-studio-manager.sh"]
  Engine -->|"1. SemVer 锁定最高版<br/>ditto 无乱码自动解压"| Release["新版发行版目录<br/>AGY-Studio-vX.Y.Z-发行版-Mac"]
  Engine -->|"2. xattr -cr 剥离隔离<br/>校准 +x 可执行权限"| Release
  Release -->|"3. 相对软链 user-data"| Shared["唯一持久化共享仓<br/>../shared-user-data/"]
  Engine -->|"4. 原子切换 current<br/>三级清理旧版后台进程"| Server["前台同进程树托管<br/>studio-server / silent-heal"]
  Server -->|"5. 终端作为 TCC 责任进程<br/>终身复用同一份 App 管理权限"| App["/Applications/Antigravity.app<br/>写入补丁 + Ad-hoc 重签验签"]
```

| 核心机制 | 具体实现 | 解决的问题 |
| :--- | :--- | :--- |
| **① 终端同进程树托管（TCC 权限继承核心）** | 通过固定英文入口 `agy-studio.command` 启动，**不使用 `nohup` 脱离终端**，让 Node / Electron Helper 始终作为当前终端（`Terminal` / `iTerm` / `Ghostty`）的直接子进程运行 | macOS TCC 将终端判定为 `Responsible Process`；**只需在「系统设置 → 隐私与安全性 → App 管理」勾选一次终端，未来所有新版终身继承授权，零弹窗** |
| **② 自动解压与静默去隔离** | 自动发现未解压的 `AGY-Studio-v*.zip`，调用 macOS 原生 `ditto -x -k` 无乱码保权限解压，并自动执行 `xattr -cr` | 彻底消除浏览器下载隔离拦截弹窗与中文文件名编码乱码 |
| **③ 零侵入相对软链数据分离** | 所有配置统一收口于顶层 `shared-user-data/`；新版接入时先增量合入新 `baselines`，再将 `<发行版>/user-data` 软链至 `../shared-user-data`，并更新 `current` 软链 | **零修改官方发行版一行代码**，L1–L6、实验特性、四大受管插件、外部记忆库、私密规则、侧栏分组与原厂母本 100% 跨版本延续；整个工作区移动或改名也绝不断链 |
| **④ APFS CoW 零空间隔离运行时** | 若本机未装 Node.js (`>=20`)，用 `cp -cR` 写时复制克隆 `Antigravity.app` 到 `$TMPDIR/agy-studio-runtime` 借用其静默 Helper 运行 | 零额外磁盘占用、Dock 不弹多余图标，且修改 `/Applications/Antigravity.app` 重签名时绝不自锁文件句柄 |
| **⑤ 三级防串版回收 + 零永久删除** | 切换版本前依次核查共享 `runtime-session.json`、历史残留 `session` 与 `pgrep` 进程表并优雅停止旧版；所有清理与快照均走 `backups-archive/` 或 `~/.Trash` | 杜绝“打开新版却复用旧版后台端口”，切换前自动留存配置快照，严守零 `rm -rf` 安全底线 |
| **⑥ Local Overlay 双轨自动重放 + 外置独立插件仓** | `prepare_release` 钩子自动对新解压官方包幂等重放 `local-overlay/apply-overlay.mjs`（左栏运行中 2px 谷歌四色光条、L3 主题透传防洗与 macOS 严格重签名保护），并将 `workspace-explorer` 抽离至 `external-plugins/workspace-explorer` 独立托管 | 上游发布 `2.3.2` / `2.4.0` 新 `.zip` 时无需人工合并任何管理台源码；若远期上游大改 L3，自动从 Tier 1 原生融合平滑降级至 Tier 2 独立尾挂层，100% 带语法门禁与原厂备份 |

---

## 二、工作区目录契约

```text
~/AGY-Studio/
├── agy-studio.command                  # 【永久固定纯英文双击/CLI入口】锚定终端 TCC 授权与版本调度
├── agy-studio-manager.sh               # 核心跨版本继承/升级/Overlay重放/自愈/回滚引擎（v2.1，零硬编码路径）
├── agy-mac-inherit-kit/                # 【通用零隐私便捷安装包】可发给他人或新 Mac 让 AI 读 README 一键部署
├── local-overlay/                      # 【跨版本自动重放补丁层】新包解压时自动叠加左栏四色光条、配置透传与验签保护
│   ├── apply-overlay.mjs               #   幂等重放/干跑/原厂备份/语法门禁/一键还原 CLI
│   └── patches/                        #   Tier 1 原生深度融合 + Tier 2 独立尾挂兜底变换集
├── shared-user-data/                   # 【唯一持久化配置与基线仓】跨版本永久共享
│   ├── baselines/                      #   官方纯净原版母本 (app.clean.asar + Info.clean.plist)
│   ├── state/                          #   ui-preferences.json（L1-L6/插件/实验特性/记忆库）或 .agypack.json
│   ├── rules-overlay/                  #   private.local.md 个人私密 AI 规则笔记
│   ├── private/                        #   sidebar-sections.local.json 左侧栏本地/云端分组镜像
│   ├── backups-archive/                #   每次切版或外置插件部署前自动生成的时间戳快照
│   ├── snapshots/                      #   预编译六层快照缓存
│   └── logs/                           #   统一服务日志、自愈日志与 WAL 安装审计日志
├── external-plugins/                   # 【独立外置源码插件仓】脱离官方发行版独立演进，跨版本免合并
│   ├── workspace-explorer/             #   右侧辅助面板文件工作台（v1.1.0，.agy-external-managed 独立托管）
│   └── agy-floating-hud/               #   macOS 桌面动态胶囊悬浮窗 HUD
├── current -> AGY-Studio-v2.3.1-发行版-Mac   # 自动维护的当前活跃版本相对软链
└── AGY-Studio-vX.Y.Z-发行版-Mac(.zip)  # 任意历史版本与新放入的发行版压缩包/文件夹
```

---

## 三、日常高频工作流（两大场景）

### 场景 A：AGY Studio 发布了新版本（如放入 `AGY-Studio-v2.3.1-发行版-Mac.zip`）
1. 将新下载的 `AGY-Studio-vX.Y.Z-发行版-Mac.zip`（无需手动解压）直接拖入本目录。
2. 任选一种方式生效：
   - **可视化确认安装（双击即可）**：双击 **`agy-studio.command`** → 自动解压最新版、去隔离、打快照、挂接 `shared-user-data`、停旧服务并弹出新版网页管理台 → 点击 **「立即安装生效」**。
   - **纯命令行全自动升级（零网页点击）**：
     ```zsh
     ~/AGY-Studio/agy-studio.command apply --force-close --relaunch
     ```
     > 先在纯内存跑完新版组装与四道安全门禁预检（预检不过绝不关客户端），通过后自动关闭 Antigravity、写入全部继承配置（含 L1–L6、四大插件、实验特性与模块化规则）、执行 `codesign --verify --deep --strict` 严格验签并重开客户端。

### 场景 B：官方 Antigravity 客户端自动更新，冲掉了汉化与增强补丁
无需打开网页管理台，在 Antigravity 退出状态下直接执行一行自愈命令：
```zsh
~/AGY-Studio/agy-studio.command heal
```
脚本会在当前终端进程树下调用活跃版本的防降级原位自愈引擎，自动备份新版官方原厂母本、重装全套继承补丁并直接拉起 `/Applications/Antigravity.app`。

---

## 四、全量命令速查表

| 场景 | 命令 | 说明 |
| :--- | :--- | :--- |
| **一键继承并打开新版管理台（默认）** | `./agy-studio.command` | 自动解压/接入最高版本并打开浏览器可视化界面 |
| **仅接入新版并挂接共享配置** | `./agy-studio.command sync` | 解压 + `xattr -cr` 去隔离 + 挂共享仓 + 切 `current`（不启服务，适合脚本/AI 调用） |
| **只读干跑新版四道内存门禁** | `./agy-studio.command apply --dry-run` | 不改 `Antigravity.app`，验证原厂母本与新版补丁兼容性 |
| **全自动 CLI 继承升级（需先退出客户端）** | `./agy-studio.command apply` | 按共享仓完整配置写入补丁/插件/实验特性/规则并严格验签 |
| **全自动预检→强关→升级→重启客户端** | `./agy-studio.command apply --force-close --relaunch` | 内存门禁通过后一站式完成升级与重开 |
| **客户端官方更新后一键自愈并启动** | `./agy-studio.command heal` | 防降级原位自愈恢复补丁并启动客户端（支持 `--dry-run` / `--no-launch`） |
| **全景只读体检** | `./agy-studio.command status` | 查看所有版本、共享仓资产、外置 HUD 与客户端挂载状态 |
| **秒级回滚切换到指定历史版本** | `./agy-studio.command use v2.3.0 --launch` | 切回指定版本并保留同一份共享配置 |
| **一键无痕还原官方纯净原版** | `./agy-studio.command restore` | 用共享仓纯净母本逐字节还原 `Antigravity.app` 并验签 |
| **Local Overlay 叠加状态 / 手动重放 / 原厂还原** | `./agy-studio.command overlay-status` / `overlay-apply` / `overlay-revert` | 查看或管理左栏四色光条等本地叠加层（支持 `--dry-run` 与 `--no-overlay`） |
| **外置文件工作台插件管理** | `./agy-studio.command explorer-status` / `explorer-install` / `explorer-test` | 管理 `external-plugins/workspace-explorer` 独立部署与设置双向同步 |
| **外置悬浮窗插件管理（可选）** | `./agy-studio.command hud-status` / `hud-install` | 管理 `external-plugins/agy-floating-hud` 的编译与安全部署 |

---

## 五、macOS 权限一次性配置备忘

1. **「App 管理」权限（核心，只需一次）**：
   - 首次写入 `/Applications/Antigravity.app` 时若系统弹窗或报权限拒绝，前往 **「系统设置 → 隐私与安全性 → App 管理（App Management）」**，开启你运行命令所用的终端（如 `Terminal` / `iTerm` / `Ghostty`）。此后所有新版本升级与 `heal` 自愈均自动继承该授权。
2. **极少数机器 `/Applications/Antigravity.app` 属主为 `root`**：
   - 若提示目标目录属主无写权限，终端执行一次 `sudo chown -R "$(whoami):staff" /Applications/Antigravity.app` 即可永久解决。

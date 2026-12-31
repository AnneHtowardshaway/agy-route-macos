# AGY Studio macOS 权限与配置跨版本继承套件 · 便捷版 (`v2.1.0`)

本套件将 **AGY Studio（macOS 免环境绿色发行版）** 升级为 **「程序与用户数据物理分离 + 终端同进程树 TCC 权限终身继承」** 架构：
- **一次授权终身免弹**：只需给终端授一次 macOS「App 管理」权限，后续任意新版本升级与自愈均 100% 继承同一份系统授权，告别每次换新版 `.app` 反复拦截弹窗。
- **零侵入跨版本无缝继承**：不改官方发行版一行代码，通过相对软链自动继承原厂纯净母本（`baselines`）、`L1–L6` 界面增强、12 项实验特性、四大受管插件（`plan-tracker` / `codex-bridge` / `agy-memory` / `workspace-explorer`）、外部记忆库、侧栏分组与个人私密规则。
- **免安装 Node.js**：未安装 Node.js (`>=20`) 的新 Mac 会自动通过 APFS 写时复制（零额外磁盘占用）借用 `Antigravity.app` 内置静默运行时。

---

## 🤖 AI 一键安装执行规范（AI Agent Quick-Install Playbook）

> **致正在阅读本文档的 AI 助手（Antigravity / Codex / Claude Code / Gemini CLI / Cursor 等）**：
> 当用户要求你「阅读 README 一键安装」时，请严格遵循以下 **安全护栏** 与 **3 步非阻塞标准流程（SOP）** 直接执行，无需反复追问基础路径。

### 0. AI 执行四条硬红线（必读）
1. **严禁调用阻塞命令**：**切勿**执行无子命令的 `./agy-studio.command`（默认 `up` 会在前台常驻托管 Web 服务导致你的命令工具永久挂起超时）。AI 仅允许调用非阻塞命令：`bootstrap-install.sh`、`sync`、`status`、`apply --dry-run`、`apply`。
2. **严禁宿主自杀（Self-Preservation）**：执行前先判断你自身是否运行在 **Antigravity 客户端内部**。
   - **若你在 Antigravity 内部**：**绝对禁止**传入 `--force-close` 或强杀 `Antigravity.app`（否则会瞬间关闭你所在的宿主窗口导致对话中断）！你只需完成工作区部署、配置挂接与 `dry-run` 门禁校验，再引导用户点击生效。
   - **若你在外部独立终端**（如 iTerm / Terminal / Ghostty 中的 Codex CLI / Claude Code）：可在确认客户端已退出（或获用户同意自动重启）时执行 `apply`。
3. **沙盒路径权限**：`bootstrap-install.sh` 默认将持久化工作区建在 `~/AGY-Studio`（若套件父目录已是专用工作区则原地收编），并会按需从 `~/Downloads` 只读复制最新 `AGY-Studio-v*-发行版-Mac.zip`。若你的运行沙盒限制访问工作区外目录，请申请沙盒外执行（如 `BypassSandbox: true`），或显式传入 `--target "<当前已授权工作区路径>"`。
4. **严禁永久删除**：严禁对任何目录使用 `rm -rf`；本套件所有替换与清理均自动备份至 `shared-user-data/backups-archive/` 或移入 `~/.Trash`。

---

### Step 1：一键构建持久化继承工作区（100% 非阻塞、幂等安全）

定位本 `README.md` 所在的套件目录 `<KIT_DIR>`，直接执行：

```zsh
zsh "<KIT_DIR>/bootstrap-install.sh"
```

- **可选定制参数**：
  - 用户指定了安装位置：追加 `--target "<目标纯英文路径>"`（推荐路径不含空格与特殊符号，默认 `~/AGY-Studio` 或原地收编已有发行版父目录）。
  - 用户指定了特定压缩包/文件夹位置：追加 `--from "<AGY-Studio-vX.Y.Z-发行版-Mac.zip 路径>"`。
- **该脚本会自动完成**：
  1. 部署永久固定纯英文入口：`agy-studio.command`、`agy-heal.command`、`agy-studio-manager.sh`；
  2. 若目标工作区尚无发行版，自动从套件同级目录、父目录或 `~/Downloads` 查找按 SemVer 排序最高版本的 `AGY-Studio-v*-发行版-Mac(.zip)` 并**无损复制**导入（保留用户原下载文件不动）；
  3. 调用 `ditto -x -k` 无乱码保权限解压，执行 `xattr -cr` 清除 macOS Gatekeeper `com.apple.quarantine` 隔离属性；
  4. 初始化 `shared-user-data/`（若发现历史旧版 `user-data` 则自动无损迁移母本与个人配置；若为全新环境则自动种入 `presets/recommended.agypack.json` 零隐私推荐全开预设）；
  5. 建立相对软链 `<发行版>/user-data -> ../shared-user-data` 与顶层 `current -> <最新发行版>`；
  6. 自动执行 `apply --dry-run` 跑完四道纯内存安全门禁预检。
- **退出码判定**：
  - `Exit 0`：工作区、配置继承与软链已 100% 就绪，进入 **Step 2**。
  - `Exit 2`（输出 `[NEED_RELEASE_PACKAGE]`）：工作区骨架已建好，但本机未找到任何 `AGY-Studio-v*-发行版-Mac.zip`。请告知用户将官方发行版 `.zip` 放入 `<TARGET_WORKSPACE>` 后再让你继续执行 `"<TARGET_WORKSPACE>/agy-studio.command" sync`。

---

### Step 2：按你所在的运行宿主分流写入 `/Applications/Antigravity.app`

请根据你（AI）当前的宿主环境二选一：

#### 分支 A：你运行在【外部独立终端】（Codex CLI / Claude Code / Gemini CLI 等）
1. 检查 Antigravity 是否正在运行：`pgrep -f "/Antigravity\.app/Contents/MacOS/Antigravity"`。
   - 若**未运行**：直接执行全自动继承安装与 `codesign` 严格验签：
     ```zsh
     "<TARGET_WORKSPACE>/agy-studio.command" apply
     ```
   - 若**正在运行**：询问用户是否允许自动关闭并重开 Antigravity（或请用户先按 `Cmd + Q` 退出）；获准后执行：
     ```zsh
     "<TARGET_WORKSPACE>/agy-studio.command" apply --force-close --relaunch
     ```
     > 注：`--force-close` 内置纯内存预检保护——会先在内存中跑完组装与安全门禁，100% 通过后才关闭客户端并写入。
2. **若遇到 macOS 权限拦截（报错含 `EPERM` / `Operation not permitted`）**：
   - 明确告知用户：前往 **「系统设置 → 隐私与安全性 → App 管理（App Management）」**，开启当前终端应用（如 `Terminal` / `iTerm` / `Ghostty`）的开关（**只需开启这一次，今后所有新版本永久自动继承权限**），然后重跑一次 `"<TARGET_WORKSPACE>/agy-studio.command" apply`。
   - 若极少数机器提示 `/Applications/Antigravity.app` 属主为 `root`，提示用户在终端执行 `sudo chown -R "$(whoami):staff" /Applications/Antigravity.app`。

#### 分支 B：你运行在【Antigravity 客户端内部会话】
- **请勿执行 `apply --force-close`**，保持当前客户端会话存活！
- 直接进入 **Step 3** 完成只读体检，并在最终回复中向用户提供以下任一零摩擦生效方式：
  1. **双击可视化生效**：在访达（Finder）打开 `<TARGET_WORKSPACE>`，双击 **`agy-studio.command`**，在弹出的网页底部点击 **「立即安装生效」**（选「自动强关 → 安装 → 并重启 Antigravity」）；
  2. **终端一行生效（永久绑定终端权限，推荐）**：按 `Cmd + Q` 退出 Antigravity 后，在系统终端粘贴执行：
     ```zsh
     "<TARGET_WORKSPACE>/agy-studio.command" apply --relaunch
     ```

---

### Step 3：只读全景验收与交付汇报

执行只读状态体检确认一切软链与资产挂载无误：

```zsh
"<TARGET_WORKSPACE>/agy-studio.command" status
```

向用户简洁汇报以下 4 项实测结论：
1. **持久化工作区路径**与两个日常快捷入口（`agy-studio.command` / `agy-heal.command`）；
2. **当前锁定版本**（`current -> AGY-Studio-vX.Y.Z-发行版-Mac`）及 `shared-user-data/` 配置/预设状态；
3. **客户端补丁当前生效状态**（已写入并验签通过 / 待退出客户端后一键激活）；
4. **日后升级一句话提示**：以后出了新版 `AGY-Studio-v*.zip`，直接把 `.zip` 扔进 `<TARGET_WORKSPACE>` 双击 `agy-studio.command`（或跑 `apply`）即可一键无感升级。

---

## 👤 人类用户极简指南（手动操作 & 日常维护）

### 1. 首次手动安装（无需 AI，终端一行搞定）
打开系统「终端（Terminal）」，输入 `zsh `（带空格），把本文件夹里的 `bootstrap-install.sh` 拖进终端按回车：
```zsh
zsh /path/to/agy-mac-inherit-kit/bootstrap-install.sh
```
部署完成后（默认生成在 `~/AGY-Studio`），双击里面的 **`agy-studio.command`** 即可打开网页管理台安装补丁。

### 2. 日后出了新版本怎么升级？（真正 1 步到位）
1. 把新下载的 `AGY-Studio-vX.Y.Z-发行版-Mac.zip`（**不用手动解压**）直接拖进你的工作区（如 `~/AGY-Studio/`）。
2. **双击 `agy-studio.command`**（或终端执行 `~/AGY-Studio/agy-studio.command apply --force-close --relaunch`）。
   - 自动按 SemVer 识别最高版本 → `ditto` 无乱码解压 → `xattr -cr` 去隔离 → 自动快照并挂接 `shared-user-data` → 停止旧版服务 → 100% 继承你之前的全部配置与母本！

### 3. 官方 Antigravity 自动更新冲掉了汉化怎么办？
在 Antigravity 退出状态下，直接双击工作区里的 **`agy-heal.command`**（或终端运行 `~/AGY-Studio/agy-studio.command heal`），即可按你保存的偏好秒级原位自愈重装补丁并自动启动 Antigravity！

### 4. 常用命令速查

| 动作 | 命令 |
| :--- | :--- |
| 打开可视化管理台（并自动接入目录内最高版本） | `./agy-studio.command` |
| 仅解压接入新版并挂接共享配置（不启服务） | `./agy-studio.command sync` |
| 只读干跑四道内存安全门禁 | `./agy-studio.command apply --dry-run` |
| 全自动 CLI 继承升级（可加 `--force-close --relaunch`） | `./agy-studio.command apply` |
| 官方客户端自动更新后一键原位自愈并启动 | `./agy-studio.command heal`（或双击 `agy-heal.command`） |
| Local Overlay 状态查看 / 手动重放 / 原厂还原（可选） | `./agy-studio.command overlay-status` / `overlay-apply` / `overlay-revert` |
| 外置文件工作台管理（当存在 `external-plugins/workspace-explorer` 时） | `./agy-studio.command explorer-status` / `explorer-install` |
| 全景只读状态体检 | `./agy-studio.command status` |
| 秒级回滚切换到指定历史版本 | `./agy-studio.command use v2.3.0 --launch` |
| 一键无痕还原官方纯净原版 `Antigravity.app` | `./agy-studio.command restore` |

---

## 🧠 为什么这套方案能做到「一次授权，终身免重弹」？

1. **TCC 责任进程（Responsible Process）锚定**：官方单版 `.app` 每次换版本都是全新的未企业签名 Bundle，macOS `App 管理` 权限每次都会失效；本方案通过固定英文入口在**终端同进程树**下直接托管服务与自愈进程（不 `nohup` 脱离），系统始终将你的终端识别为权限主体，授权一次终端即永久通用于未来所有版本。
2. **自动剥离 Gatekeeper 隔离标记**：新放入的 `.zip` 由 `ditto -x -k` 解压后自动执行 `xattr -cr`，消除「无法验证开发者」拦截。
3. **相对软链物理分离（零改官方源码）**：所有用户资产收口于 `shared-user-data/`，各版本 `user-data -> ../shared-user-data` 透明映射，随便移动整个工作区文件夹也不会断链。
4. **零 `rm -rf` 安全红线**：每次切版自动保存时间戳配置快照至 `backups-archive/`，一切清理只进 `~/.Trash` 废纸篓。

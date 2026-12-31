---
trigger: model_decision
description: "Git 远端核验细则、Rust 构建/测试/macOS 打包门禁、运行中守护进程保护、docs/plans/gemini/ 归档及双语文档同步规范。当执行构建、测试、打包、Git 操作、计划落盘或文档更新时激活并读取。"
---

# Git 核验、构建测试门禁与计划文档归档规范

## 一、Git 远端二次核验与提交细则

1. **远端权威映射与双分支同步（以实际 URL 为准，绝不凭别名猜测）**：
   - **默认独立管控主仓（`origin`）**：`https://github.com/AnneHtowardshaway/agy-route-macos.git` → `main` 与 `feat/macos-native-support` 保持双分支同步，必须显式执行 `git push origin main` / `git push origin feat/macos-native-support`（或 `git push origin <branch>`），**严禁**裸 `git push`。
   - **只读上游参考源（`upstream`）与归档旧 Fork（`legacy-fork`）**：`https://github.com/weidu12123/agy-route.git` 与 `https://github.com/AnneHtowardshaway/agy-route.git` 均已将 push URL 锁为 `DISABLED`，仅允许只读 `git fetch` 拉取对比，严禁推送。
2. **推送前强制核验**：收到用户明确提交/推送指令后，先执行 `git remote -v`、`git branch -vv` 与 `git status`，复查 diff 确保零凭据、零 `/Users/*` 本机绝对路径、零运行期库/日志/产物（`*.db*`、`*.log`、`.env*`、`target/`、`dist/`、`shared-user-data/`、`AGY-Studio-v*-发行版-Mac*`、`*.app/`）且未误提交本地过程目录 `docs/plans/`；若触及 `renovation/`，须先通过 `./scripts/sync-agy-renovation.sh --check`。
3. **Commit Message 与共创尾标风格**：沿用 Conventional Commits（如 `feat(macos,ui): ...`、`fix(bridge,cli): ...`、`chore: ...`）；若本地设置了 `git config --local commit.template`（含 `Co-authored-by:`），每次提交自动附带对应 `Co-authored-by:` 尾标。

---

## 二、构建、测试与打包验证门禁

改动代码后按影响面执行真实校验，交付时如实报告命令与输出（严禁以“代码看起来支持”代替实测）：

```bash
# macOS 若默认 xcode-select 指向未签署许可的 Xcode.app，命令前显式加上：
# DEVELOPER_DIR=/Library/Developer/CommandLineTools

# 全量测试（与 GitHub Actions CI 一致：单元测试 + TCP 代理桥 E2E + Headless GPUI）
cargo test --locked

# 按模块定向测试（快速迭代）
cargo test --test bridge_e2e
cargo test --test ui

# 静态检查与 Release 构建（同时编译 agy-route 与 agy-route-cli）
cargo check --all-targets --locked
cargo build --release --locked

# macOS 本地应用包与安装包打包（输出到 dist/ 并自动 ad-hoc codesign）
./scripts/package-macos.sh

# renovation/ 公共定制模块（local-overlay / agy-mac-inherit-kit / external-plugins）同步与零隐私门禁
./scripts/sync-agy-renovation.sh --dry-run                       # 只读预览同步差异与脱敏结果
./scripts/sync-agy-renovation.sh [--source /path/to/agy_Renovation] # 幂等同步并自动运行零隐私门禁
./scripts/sync-agy-renovation.sh --check                         # 纯只读零隐私/违禁文件/归属审计（不依赖源目录）
```

- **`renovation/` 零隐私提交红线**：`renovation/` 仅收录脱敏后的公共源码与手册，**严禁**提交 `shared-user-data/`、官方 `AGY-Studio-v*-发行版-Mac*` 目录或 `.zip`、预编译 `.app`/Mach-O/ELF 二进制以及任何 `/Users/*` 个人绝对路径；涉及该目录变更前必须以 `./scripts/sync-agy-renovation.sh --check` 退出码 0 验收。
- **保护本机运行中守护进程**：若本机菜单栏/托盘已有旧版 `agy-route` 正在守护 `:18921` 与 `:109XX` 活跃会话，构建与测试期间**严禁未经用户同意强杀（`kill`/`pkill`）运行中实例**，应在交付说明中提示用户空闲时退出托盘重开新包。
- **验收分层报告**：明确区分静态编译、单元测试/E2E、Headless GPUI 与真实桌面窗口 / Antigravity / Camoufox 联调验证；跨 OS 未实测分支（如在 macOS 上未测 Windows 分支）必须显式标注 `未验证`。

---

## 三、实施计划归档与双语文档同步

1. **跨模块计划与复盘归档（`docs/plans/gemini/`）**：复杂功能或架构改动按 `docs/plans/gemini/<三位编号>-<需求名称>/` 顺延编号归档实施计划（`implementation_plan.md` 及编号同名文件）与真实测试复盘（`walkthrough.md` 及编号同名文件）；该目录默认属于本地研发过程资产，**不提交至远端仓库**。
2. **双语手册同步**：涉及面向用户的核心功能、界面入口、命令行参数或安装步骤变化时，同步评估更新 `README.md`、`README_EN.md` 及专项手册（如 `docs/web-bridge-manual.md`、`docs/manuals/*.md`）。
3. **最小精准改动**：遵循 KISS / DRY，尊重工作区已有未提交改动，不擅自回滚、覆盖或重构无关模块。

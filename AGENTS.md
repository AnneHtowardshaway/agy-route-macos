# AGENTS.md — agy-route 协作总纲

> 仅留最高红线与按需路由表。**执行前按表读专项规则；未触及模块禁预读。**

## 1. Git 提交与推送红线

- **禁擅自操作**：未获明确指令，禁 `git add` / `commit` / `push`。
- **独立仓远端路由与双分支同步（以 URL 为准）**：本项目已脱离原上游独立管控，默认推送目标为独立仓 `origin`（`https://github.com/AnneHtowardshaway/agy-route-macos.git`），`main` 与 `feat/macos-native-support` 保持同步且须显式 `git push origin <branch>`（禁裸 `git push`）；`upstream`（`https://github.com/weidu12123/agy-route.git`）与 `legacy-fork`（`https://github.com/AnneHtowardshaway/agy-route.git`）均已锁死 `push=DISABLED`，仅供只读 `git fetch` 参考。
- **共创署名**：提交时若本地已配置 `commit.template`（如 `.git/coauthor-template.txt`），默认在 commit message 末尾保留其中的 `Co-authored-by:` 尾标。
- **禁提交敏感资产与 `renovation/` 零隐私门禁**：禁提交 `*.db*`、`*.log`、`.env*`、`target/`、`dist/`、`docs/plans/`、`shared-user-data/`、官方 `AGY-Studio-v*-发行版-Mac*` 发行包/压缩包、编译态 `.app`/二进制及真实凭据/邮箱/`/Users/*` 个人绝对路径；同步或修改 `renovation/` 后须通过 `./scripts/sync-agy-renovation.sh --check` 门禁。

## 2. 基线与命名边界

- **技术栈**：Rust 2024（≥1.85）+ GPUI，锁定 `gpui-kit = "=0.7.3"`；双入口 `agy-route` / `agy-route-cli`（Windows x64 / macOS），核心零 Node/Python 依赖。
- **命名与契约**：可见文案严格区分 **`Antigravity`**（`SwitchTarget::Classic`，2.x 主程序）与 **`Antigravity IDE`**（`SwitchTarget::Ide`）；既有 CLI、`/api/ide/*` 与 SQLite 字段向后兼容。

## 3. BUG 闭环铁律

- **发现必入库**：审计/排障/测试发现新 BUG 或漏洞，必须单文件登记至 `docs/bugs/active/<module>/` 并更新 [INDEX.md](docs/bugs/INDEX.md)。
- **解决必归档**：修复实测通过后必须追加验收记录并移入 `docs/bugs/archive/<module>/`，更新 [ARCHIVE_INDEX.md](docs/bugs/ARCHIVE_INDEX.md)。
- **零全量读取**：新增/归档仅读 `INDEX.md` 与目标单文件，禁全量扫读历史 BUG。

## 4. 按需专项规则路由表

| 任务范围 | 按需读取 | 核心约束 |
| :--- | :--- | :--- |
| BUG 发现/新增/归档 | [bug-lifecycle.md](.agents/rules/bug-lifecycle.md) | `P0`–`P3`、取号、单文件入库与归档 |
| 代理/分流/切号/MCP/CLI/守护 | [routing-and-core-safety.md](.agents/rules/routing-and-core-safety.md) | Fail-Closed、TLS 预检、双端 `#[cfg]` |
| Web 桥接/Camoufox/CDP/回环 API | [web-bridge-and-cdp.md](.agents/rules/web-bridge-and-cdp.md) | 固定指纹、Quarantine、进程树、CDP |
| 加密存储/UI 脱敏/终端展示 | [privacy-and-credentials.md](.agents/rules/privacy-and-credentials.md) | DPAPI/Keychain、11 类遮蔽、防落库 |
| 构建/测试/打包/Git/同步/文档 | [build-verify-and-plans.md](.agents/rules/build-verify-and-plans.md) | 远端核验、双分支、`renovation/` 门禁、禁杀守护 |

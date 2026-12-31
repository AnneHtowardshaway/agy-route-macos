# Workspace Explorer（文件工作台）· 独立外置插件仓

零侵入 Antigravity 右侧辅助面板（`SIDECAR_UI_ENTRYPOINT_AUX_PANE`）项目文件工作台插件。抽离为独立 `external-plugins/workspace-explorer` 仓库后，与官方 `AGY-Studio-vX.Y.Z` 发行版源码彻底物理隔离：上游未来发布 `2.3.2`、`2.4.0` 等任意新版 `.zip` 时无需再人工合并插件源码与管理台前端页面。

## 核心特性

- **右侧辅助面板零侵入架构**：Material Icon Theme 全量文件夹图标、多工作区实时同步、懒加载目录树与收起态变更聚合徽标。
- **高效导航与 AI 协同**：非连续模糊搜索与 `⌘K` 命令面板、双击直达 macOS Finder、相对/绝对/`@引用` 复制、划词直发 AI 与原生批注暂存篮、对话产出轮次时间线与词级 Diff。
- **四套液态光学主题 + 跟随宿主**：内置 `follow-host`、`onyx-dark`、`smoked-glass`、`midnight-sapphire`、`clean-light`，可在右侧面板内直接切换并实时持久化至 `~/.gemini/antigravity/plugin_data/workspace-explorer/settings.json`。
- **零锁运行时与零永久删除**：自带 `runtime/agy-node-shim.sh`（优先烘焙稳定系统 Node `>=20`，无系统 Node 时自动通过 APFS CoW 克隆 `Antigravity Helper` 零锁回退）；所有替换与卸载 100% 移入 `~/.Trash`。

## 常用命令

可通过顶层继承管理器统一调用，也可在本目录独立执行：

```bash
# 通过顶层管理器调用
./agy-studio.command explorer-status
./agy-studio.command explorer-install
./agy-studio.command explorer-test
./agy-studio.command explorer-uninstall

# 在本仓库独立运行
./scripts/safe-deploy.sh --status
./scripts/safe-deploy.sh --install
./scripts/safe-deploy.sh --test
./scripts/safe-deploy.sh --uninstall
```

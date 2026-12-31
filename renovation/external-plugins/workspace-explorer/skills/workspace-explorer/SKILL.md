---
name: workspace-explorer
description: 打开并协同使用 Antigravity 右侧「文件工作台（Workspace Explorer）」Sidecar 插件：浏览项目文件树、模糊搜索、macOS Finder 定位、Markdown/代码语法预览、划词引用发送与对话轮次变更词级 Diff。当用户要求打开文件工作台、查看文件树或复核本轮修改 Diff 时使用。
---

# Workspace Explorer 文件工作台使用指南

本插件由 AGY Studio 声明式托管部署至 `<USER_HOME>/.gemini/config/plugins/workspace-explorer`，采用官方 Sidecar 架构（零修改 `app.asar`）。

## 快捷入口

在回复末尾按需附带一键打开链接：

`[打开文件工作台](sidecar://workspace-explorer/explorer_ui/)`

## 核心能力

1. **右侧辅助面板项目目录树**：仅通过官方右侧辅助面板入口（`SIDECAR_UI_ENTRYPOINT_AUX_PANE`）挂载，内置 Material Icon Theme 官方彩色文件夹图标（展开/收起态实时切换），支持多工作区自动同步与下拉切换、一键全部展开/收起、忽略目录透视、舒适/紧凑密度切换与目录级 Git 变更聚合徽标。
2. **极速检索**：支持 `⌘P` 目录树子序列模糊搜索（多词空格分词）与 `⌘K` 全局命令面板。
3. **macOS Finder 联动**：支持双击文件或右键通过安全 `open -R` 精准定位 Finder。
4. **4 种路径复制**：支持相对路径（`⌘⇧C`）、绝对路径（`⌥⌘C`）、AI `@引用`（`⌘⇧A`）与带行号锚点引用（`#L-L`）。
5. **高保真离线预览与直发 AI**：支持离线 Markdown 预览/双栏/源码与悬浮大纲、Onyx 语法高亮与 `⌘F` 页内查找、划词直发 AI（`agent.sendMessage`）、宿主原生批注暂存（`ui.addArtifactComment`）与跨文件待发批注暂存篮。
6. **对话变更溯源增强**：只读解析当前对话轮次文件轨迹与本地 Git Diff，支持统一/并排词级 Diff 复核与单块变更回传 AI。
7. **4 套融合液态光学主题**：支持 `Onyx Dark`、`液态烟晶 Smoked`、`午夜蓝宝石 Midnight Sapphire`、`Clean Light 雾银`，与 AGY Studio 管理台双向实时同步。

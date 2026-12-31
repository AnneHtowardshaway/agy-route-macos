# 文件工作台协同规范（workspace-explorer）

你已挂载全局零侵入 Sidecar 插件 `workspace-explorer`，仅挂载于 Antigravity 右侧辅助面板（`SIDECAR_UI_ENTRYPOINT_AUX_PANE`），提供 Material Icon Theme 彩色项目文件树、多工作区同步、Finder 联动、Markdown/代码预览、划词引用与宿主原生批注暂存，以及本轮变更词级 Diff 能力。

## 1. 打开与导航入口

- 当用户希望在右侧辅助面板浏览项目文件树、预览 Markdown/源码、定位 macOS Finder 或查看本轮对话变更与词级 Diff 时，在回复中附上快捷入口链接：`[打开文件工作台](sidecar://workspace-explorer/explorer_ui/)`。
- 严禁修改宿主 `app.asar` 或绕过工作区安全边界读写系统内部状态文件（`config.json`、`.db`、`.pb`、`.pbtxt`）。

## 2. 路径引用与批注协同

- 用户从文件工作台直接发送 `@相对路径#L起始-L结束`、通过宿主原生批注（`addArtifactComment`）暂存附带、或合并发送跨文件批注时，优先按锚定行号核对最新源码内容再作答，避免仅凭片段臆断上下文。

# Local Overlay 自动重放补丁层（跨版本一键叠加引擎）

本目录与官方 `AGY-Studio-vX.Y.Z-发行版-Mac` 程序目录完全物理分离，由顶层 `agy-studio-manager.sh` 在 `prepare_release` 阶段自动调用。当直接拖入上游新发布的 `2.3.2`、`2.4.0` 等 `.zip` 压缩包时，解压后会自动、幂等、零冲突地重放以下本地定制增强：

## 自动叠加模块清单

1. **左栏运行中四色渐变光条与四主题适配（`l3-running-glow`）**
   - 仅对运行中（`running` / `bgRunning`）会话底部通过 `::after` 叠加 2px 谷歌四色渐变流动光条（`#4285f4 → #9b72cb → #d96570 → #9b72cb → #4285f4`）与双层遮罩微光晕，零入侵 React DOM，支持 `onyx-dark`、`smoked-glass`、`midnight-sapphire`、`clean-light` 四套光学主题、折叠/后台自动暂停及 `prefers-reduced-motion`。
   - **双轨自适应机制**：
     - **Tier 1（原生深度融合）**：语义锚点完整命中时直接并入 L3 单帧渲染循环，零额外 Observer 开销；
     - **Tier 2（独立自包含尾挂兜底）**：若未来上游大版本重构 L3 内部函数名导致锚点漂移，自动无损回退原源码并追加零外部依赖的自包含尾挂 IIFE，确保永不产生半截脏代码且光条持续生效。
2. **顶层项目主标题折叠死锁根治与超大会话列表智能虚拟器解锁（`l3-virtualizer-expand-fix` · V3）**
   - 监听 `sidebar_collapsed_section_headers` 并在顶层主标题折叠时自动自愈或干净退避（绝不渲染点不开的补位假行），将虚拟器 `count > 600` 硬熔断升级为「项目域全量保底 + 基础配额 750 + 触底渐进扩容至 2600」，并提高直接拖拽阈值至 `9px` 防止 MacBook Force Touch 触控板误吞点击。
3. **L3 细调开关透传与共享偏好防清洗（`l3-prefs-passthrough`）**
   - 在 `unified-patch-loader.mjs` 与 `studio-server.mjs` 中幂等保留 `l3.sessionStatusGlow`、`l3.themeVariant` 以及 `shared-user-data/state/ui-preferences.json` 中的 `plugins.workspaceExplorer` / `plugins.agyFloatingHud` 配置快照，防止新版官方管理台白名单误洗字段。
4. **外置插件 Sidecar 进程守卫对齐（`process-guard-sidecar-compat`）**
   - 在 `process-guard.mjs` 中幂等补充 `workspace-explorer` 与 `agy-floating-hud` 的 Sidecar / MCP 子进程识别规则，确保强关客户端或自愈升级时零孤儿句柄残留。
5. **L2 上游新包裁剪门禁对齐（`l2-upstream-prune-compat`）**
   - 对 `<=v2.3.1` 幂等对齐 `ContextViewer v1.0.12+` 的 CLI 辅助脚本裁剪白名单；检测到 `v2.4.0+` 原生内置 `DEFAULT_PRUNED_L2_ASAR_FILES`（9 项真源）时自动无感跳过。
6. **macOS 严格重签名交换目录保护（`macos-codesign-swap-guard`）**
   - 在 `codesign` 前将 `.swap-old` 移至包外 `$TMPDIR`，杜绝签后回收临时备份导致 `codesign --verify --deep --strict` 报 `sealed resource missing`。
7. **单文件 UI 构建短用户名词边界防误杀（`build-singlefile-short-user-compat`）**
   - 将 `build_singlefile.mjs` 的本机用户名隐私扫描升级为路径前缀 + 词边界精确匹配，避免 3 字母短用户名（如 `dev`）误命中 `device` / `devtools` 等普通英文词。
8. **项目对话默认展示 20 条 + 展示更多分页（`l3-project-convo-pagination`）**
   - L3 默认启用单项目 20 条对话分页，末尾按需渲染「展示更多（还有 N 条）」（每次 +20）与「收起至 20 条」，自动兼容 L1 汉化按钮文本（`显示更多` / `查看全部 N 项`）、选中超页会话自动定位与超 97 条动态 CSS `order` 无碰撞重排，并同步更新 Studio `view-workshop.js` / `state-and-i18n.js` 开关文案。
9. **L2 模型路由自定义瞬显 Tooltip（`l2-model-tooltip`）**
   - 根治 macOS Electron 0x0 fixed Shadow DOM 浮层内原生 HTML `title` 不弹出的问题：在 `telemetry-renderer.js` 同源 Shadow DOM 内渲染 `pointer-events: none` 自适应亮暗主题玻璃态浮层 `.mtip`，鼠标移入「请求明细」模型列或顶栏 Hover 速览卡底部「最近一次」行即刻展示期望请求、实际路由（`responseModel`）、完整路由与漂移状态（服务端未回传时亦清晰标注）。
10. **Antigravity 2.43.1+ L3 侧边栏兼容修复（`l3-antigravity-243-compat`）**
   - 在 `sidebar-sections-v220.js` 与 `ipc-sidebar-v220.js` 中放行 `rc~<machineId>~<uuid>` 远程主机复合 ID（含 `%7e` 编码归一），根治远程项目头与子会话被误判进底部「对话（standalone）」导致无法正常收展的问题；补齐 2.43+ 原生中文「再显示 N 项」分页按钮正则；并取消 L3 激活态下 `main-section-header` 强行 `position: sticky` 吸顶，杜绝滚动后遮挡工具栏与下方分区头并吞并点击。

## 独立调试与无损还原命令

```zsh
# 查看指定发行版的 Overlay 状态
./agy-studio.command overlay-status

# 手动对当前活跃版本执行干跑 / 重放 / 一键还原为官方纯净包
node local-overlay/apply-overlay.mjs ./current --dry-run
node local-overlay/apply-overlay.mjs ./current --apply
node local-overlay/apply-overlay.mjs ./current --revert
```

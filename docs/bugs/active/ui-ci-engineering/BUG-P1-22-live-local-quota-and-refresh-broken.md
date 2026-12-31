# BUG-P1-22：Antigravity 左下角面板额度静止未直读本机实时源，且「刷新当前账号额度」短路失效

- **级别**：`P1`
- **状态**：`OPEN`（代码修复与单测已完成，待真实运行中 Antigravity 重载复测后归档）
- **所属模块**：`ui-ci-engineering`
- **实证状态**：`已实锤`（代码根因已定位并修复，静态/单测通过；真实宿主 UI `待实机复测`）
- **核心源码定位**：`assets/native_ui/native-client.js`、`assets/native_ui/native-ui.js`、`assets/native_ui/native-panels.js`、`assets/native_ui/account-helpers.mjs`、`assets/native_ui/dashboard.mjs`、`src/core/ide_ui.rs`、`src/core/autoswitch.rs`、`src/daemon/mod.rs`
- **发现日期**：`2026-12-31`

## 实证依据

用户反馈受 `agy-route` 管控的 Antigravity 左下角面板显示额度静止不动，且点击「刷新当前账号额度」异常；实读源码定位到 6 个叠加根因：

1. **本地实时额度直连缺失**：`assets/native_ui/native-client.js` 原 `retrieveUserQuotaSummary` 未调用本机回环 ConnectRPC 端点 `POST ${origin}/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary`（携带 `Connect-Protocol-Version: 1` 与 `x-codeium-csrf-token`），也未接入 `window.__AGY_RPC_BUS__` 互操作，且 Redux 读取仅硬编码 `modelQuotaApi.queries.all.data`；同时 `native-ui.js` 仅解包 `reply.response`、`dashboard.mjs::timestampToMs` 与 `native-ui.js::toResetMs` 均不支持 ConnectRPC JSON 的 ISO-8601 字符串与 `windowName`/`7d`/`每周` 周期标识。
2. **「刷新当前账号额度」短路走错链路**：`assets/native_ui/native-ui.js` 中 `refreshAccountQuotas(accountId)` 在 `accountsState.agSwitchManaged` 为真且传入当前账号 UUID 时，于首行短路直接走 Rust `accounts.refreshLocalQuotas`（发起外部代理云端 HTTP 刷新），**完全跳过本机实时读取 `refreshAccount(true)`**，也不会更新浏览器侧 `quotaSnapshot`；且若旧 `quotaSnapshot` 存在，`fuseActiveAccount` 反而会用旧缓存盖掉回传结果。输入框弹窗的刷新按钮则被 30 秒 `MANUAL_FORCE_COOLDOWN_MS` 静默降级并吞掉全部异常。
3. **有效本地实时额度被误清空**：`native-ui.js` 在 `multiAccount=true` 下若 `cap.email` 暂空或 `accounts.syncActive` 暂不可用，直接把 `quotaSnapshot` 置空，导致 `AccountSwitcher` 退回 SQLite 静态旧快照。
4. **左下角面板缺主动订阅与打开刷新**：`AccountSwitcher`（`native-panels.js`）打开时未触发本地实时读取，`needsBackgroundQuotaSync()` 漏掉了 `options.accountSwitcher`，且未订阅 Redux `modelQuotaApi` / `__AGY_RPC_BUS__` / 回环 `fetch` 响应，导致本机 Antigravity 更新额度后左下角面板静止不动。
5. **Rust 侧只读探针漏读 `modelQuotaApi.queries`**：`src/core/autoswitch.rs` 的 `CDP_READONLY_PROBE_EXPR` 仅查 `userStatus.quotaSummary / st.quota / st.userQuota`，未读 `st.modelQuotaApi.queries` 且不解析 ISO-8601 重置时间；`src/daemon/mod.rs` 合并探针数据后未保存快照并触发桌面端状态广播。
6. **Rust `accounts.syncActive` 解析不完整**：`src/core/ide_ui.rs::apply_powertools_sync_active` 未兼容 ISO-8601 `resetTime`、`windowName`/`7d`、`groupKey`/`groupId`、protobuf `remaining.case` 及重复桶去重；且页面 `email` 暂空时未回退本机活跃账号。

## 风险与影响

- 用户在 Antigravity 左下角账号面板看到的剩余百分比长期静止，与官方左下角 `查看用量 > 用量`（Gemini / Claude & GPT 5h + 每周限额）严重脱节。
- 点击「刷新当前账号额度」触发慢速云端代理请求或静默无响应，无法实时刷新当前账号额度。

## 低副作用修复方案（最终架构：严格禁止注入层主动刷新，被动本地读 + `agy-route` 刷新即时回显）

1. **统一本地额度解析契约**：在 `assets/native_ui/account-helpers.mjs` 新增 `parseQuotaResetMs`、`classifyQuotaWindow`、`normalizeQuotaSummaryPayload`、`extractReduxQuotaSummary`、`formatInlineQuotaReset` 并同步增强 `dashboard.mjs::timestampToMs`，完整兼容 ConnectRPC JSON（ISO-8601 / epoch / `{seconds,nanos}`、protobuf `remainingFraction` oneof、`windowName`/`5h`/`7d`/`每周`、扁平 `buckets[]` 与重复桶按标签优选去重），在 `powertools_bundle.rs` 暴露至 `globalThis.__agyAccounts`。
2. **严格禁止注入层主动刷新（零主动 RPC / 零代理刷新）**：
   - `assets/native_ui/native-client.js` 彻底移除 `POST .../RetrieveUserQuotaSummary`、`triggerQuotaSummary` 与所有主动 RPC 调用，仅保留对本机 Antigravity 当前活跃账号额度的**纯被动只读观测**：① 深度 Fiber/BFS 定位 Redux Store 并订阅 `modelQuotaApi.queries` 与 `authState`（带冷启动退避重试与 `dispose()` 完整清理）；② 优先被动订阅 `window.__AGY_RPC_BUS__.subscribeQuotaSummary` / `subscribeRedux`（不双包 `fetch`/`WebSocket`），否则挂载可逆回环 `fetch` 响应旁路（仅观测 Antigravity 自身响应，绝不主动发起请求，`dispose()` 还原）。
   - `assets/native_ui/native-ui.js` 移除全部后台主动额度轮询与 `accounts.refreshLocalQuotas` 调用（Rust `ide_ui.rs` 亦将 `accounts.refreshLocalQuotas` 收敛为纯只读返回本地快照）；各面板同步图标仅执行只读本地重拉（`syncLocalAndHostQuota`：重读本地 Redux 缓存 + 经本地 CDP 拉取 `agy-route` 的 `accounts.list`，文案统一为「同步本地与 agy-route 额度」）；仅当 Antigravity 被动观测到严格更新于 `agy-route`（`fetchedAt > hostSyncedAt`）的本地额度时才回写 `accounts.syncActive`，绝不拿旧缓存倒灌覆盖 `agy-route`。
3. **`agy-route` 刷新额度即时回显 + 时间戳仲裁**：
   - Rust `src/core/ide_ui.rs` 新增 `PowertoolsHostHandle::broadcast_accounts_updated()`（触发页面 `globalThis.__agyPowertoolsNotifyAccountsUpdated?.()`），`src/daemon/mod.rs` 在 `emit_state` 中通过账号/额度指纹变化自动广播（覆盖单号刷新、批量巡检、周额唤醒、切号与控制 API，无无关刷屏）。
   - 前端 `native-ui.js::resolveEffectiveActiveQuota()` 与 `native-panels.js::fuseActiveAccount()` 比较 `acct.syncedAtMs` 与本地被动 `localFetchedAt`：当用户在 `agy-route` 中刷新额度（`syncedAtMs >= localFetchedAt`）时，**立刻优先回显 `agy-route` 的最新 `5H` / `周额` / `重置时间`**（页脚标注 `agy-route 同步 · ...`），不被较旧的本地被动快照覆盖；当本地 Antigravity 被动产生更新数据时切回 `本机实时 · ...`。
4. **Rust 只读探针与守护闭环**：升级 `src/core/ide_ui.rs`（`accounts.syncActive` 活跃邮箱兜底 + 全量格式解析去重）、`src/core/autoswitch.rs`（`CDP_READONLY_PROBE_EXPR` 纯只读支持 `modelQuotaApi.queries` 与变更去重防写放大）及 `src/daemon/mod.rs`（变化时 `save_quota_snapshot` + `emit_state`）。
5. **内联三要素直出 UI 升级（5H / 周额 / 重置时间）**：
   - 右侧/右下浮层 `OverviewQuota`（`native-panels.js`）：改版为分组卡片直出 `5H` 与 `周额` 百分比、内联重置倒计时与细进度条，增加 30s 倒计时刷新与标题栏「同步本地与 agy-route 额度」按钮（`agy-overview-quota-refresh` + 内联报错）。
   - 左下角账号面板 `AccountSwitcher`（`native-panels.js`）：拓宽至 `344px`（自适应窄屏），每组同时直出 `5H` 与 `周额` 百分比、内联重置倒计时与进度条，`[5H | 周]` 仅调整主序与高亮不再隐藏另一周期。
   - 输入框额度弹窗 `ComposerQuotaDetails`（`native-ui.js`）：统一 `5H` / `周额` 文案、`classifyQuotaWindow` 识别、共用 `formatInlineQuotaReset` 与 30s 倒计时刷新。

## 可检查验收标准

- [x] `node --check` 通过全部 11 个 `assets/native_ui/*.{js,mjs}`（`native-bindings.js` 未改动，`BUG-P1-21` 完好）。
- [x] `node --test tests/live_local_quota.test.mjs`（**12/12 PASS**）验证零主动刷新守卫、被动 Redux/`__AGY_RPC_BUS__`/回环观测、`agy-route` 刷新时间戳仲裁回显及 `OverviewQuota`/`AccountSwitcher` 内联 `5H` / `周额` / `重置时间` 渲染。
- [x] `cargo check --all-targets --locked` 与 `cargo test --locked`（**183 passed / 0 failed / 2 ignored**）全量通过（含 `powertools_bundle` 负向断言、`ide_ui` 模拟 CDP `broadcast_accounts_updated` 与 `autoswitch` 变更去重单测）。
- [ ] **真机宿主复测**：重启/重载 `agy-route` 与 Antigravity 后，验证右侧/右下浮层、左下角面板与输入框弹窗内联展示当前账号 `5H` / `周额` / `重置时间`，确认注入层零主动刷新，且在 `agy-route` 桌面端手动刷新额度后 Antigravity 面板即时回显（`agy-route 同步 · 刚刚`）。

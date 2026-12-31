# BUG-P1-23：3 秒 CDP 探针与 Redux 伪造时间戳引发额度「回旋镖」回滚（点击 5H 刷新 56→30 后数秒又被盖回 56）

- **级别**：`P1`
- **状态**：`OPEN`（代码修复与单测已完成，待实机重启 `agy-route.app` 复测后归档）
- **所属模块**：`ui-ci-engineering`
- **实证状态**：`已实锤`（真机截图复现 `56% / 63%` vs L2 底栏 `5H 30% / 7D 57%`，源码 3 处耦合根因已定位并修复）
- **核心源码定位**：`src/core/autoswitch.rs`、`src/core/ide_ui.rs`、`assets/native_ui/account-helpers.mjs`、`assets/native_ui/native-client.js`、`assets/native_ui/native-ui.js`、`assets/native_ui/native-panels.js`
- **发现日期**：`2026-12-31`

## 实证依据

用户在 Antigravity 中点击底栏 `5H` 同步配额后，输入框内 `agy-route` 额度环先从 `56%` 变为 `30%`（与底栏 `5H 30% / 7D 57%` 对齐），但数秒后又自动跳回 `56% / 63%`。源码实证存在 3 处耦合时间戳伪造缺陷：

1. **守护进程 3 秒 CDP 探针丢弃真实时间戳并用 `Utc::now()` 覆盖新配额（主因）**：
   - `src/daemon/mod.rs` 每 3 秒执行 `probe_running_ide_readonly()`，其中的 `CDP_READONLY_PROBE_EXPR`（`src/core/autoswitch.rs`）仅读取 Redux `modelQuotaApi.queries` / `userStatus.quotaSummary`（不感知 `__AGY_RPC_BUS__` / `fetch-tap` 被动观测到的最新 RPC 配额），且提取时完全丢弃了 `fulfilledTimeStamp`。
   - `merge_live_probe_into_account()` 未比对探针配额自身时间戳与 `acc.quota.fetched_at`，一旦检测到旧 Redux（`56%`）与刚落库的新配额（`30%`）指纹不同，立即将 `acc.quota` 倒灌回旧值 `56%` 并伪造 `snap.fetched_at = probe.observed_at`（最新秒级时间戳），随后经 `emit_state()` → `broadcast_accounts_updated()` 推送回前端，前端仲裁 `hostSyncedAt >= localFetchedAt` 误判后端更新，把输入框硬生生回滚回 `56%`。
2. **前端 `extractReduxQuotaSummary` 对无时间戳 Redux 缓存伪造 `Date.now()`（次因）**：
   - `assets/native_ui/account-helpers.mjs` 在 `fulfilledTimeStamp` 缺失或回退 `userStatus.quotaSummary` 时强打 `fetchedAt: Date.now()`；任意后续 Redux tick 触发 `inspectRedux()` 时，`fromRedux.fetchedAt > lastPassiveQuota.fetchedAt` 恒成立，导致旧 Redux 反杀刚捕获的被动 RPC 配额。
3. **`accounts.syncActive` 与前端 `applyLivePushedQuota` / `fuseActiveAccount` 缺少严格单调时间守卫**：
   - `native-ui.js` 调用 `accounts.syncActive` 未透传 `fetchedAtMs`，`ide_ui.rs::apply_powertools_sync_active` 直接以 `Utc::now().timestamp()` 覆写，多窗口或旧缓存可能倒灌；`applyLivePushedQuota` 对无时间戳事件亦会兜底 `Date.now()`。

## 风险与影响

- 输入框与账号面板长期展示过时虚高的剩余额度（如实际已剩 `30%` 却反复回滚成 `56%`），既误导人工判断，也导致基于本地配额的自动切号与低额预警失效。
- 即使在 `agy-route` 桌面端手动触发云端刷新，3 秒后同样会被 Antigravity 内陈旧 Redux 缓存倒灌覆盖。

## 低副作用修复方案

1. **后端探针透传真实配额时间戳并优先读取被动观测缓存（`src/core/autoswitch.rs`）**：
   - `CDP_READONLY_PROBE_EXPR` 输出真实 `quotaFetchedAtMs`（Redux `fulfilledTimeStamp`，回退项为 `0`），并在 `globalThis.__agyLastPassiveQuota` 严格更新于 Redux 时优先取被动观测缓存；多窗口按最新 `quotaFetchedAtMs` 优选。
   - `IdeLiveProbe` / `CdpProbeData` 新增 `quota_fetched_at_ms: Option<i64>`；`merge_live_probe_into_account` 实施严格单调时间守卫——当账号已有带时间戳的非空配额时，拒绝无时间戳或 `probe_ts <= snap.fetched_at` 的陈旧探针，落库时写入真实 `probe_ts` 绝不伪造 `observed_at`。
2. **`accounts.syncActive` 单调时间防倒灌（`src/core/ide_ui.rs`、`assets/native_ui/native-ui.js`）**：
   - `native-ui.js` 透传 `fetchedAtMs`；`apply_powertools_sync_active` 拒绝 `incoming_ts < existing.fetched_at` 或无时间戳覆写已有带时间戳快照。
3. **前端杜绝 `Date.now()` 伪造（`account-helpers.mjs`、`native-client.js`、`native-ui.js`、`native-panels.js`）**：
   - `extractReduxQuotaSummary` 对无时间戳 Redux 返回 `fetchedAt: 0`；`normalizeQuotaReply` 保留原始 `raw.fetchedAt`；`rememberPassiveQuota` 镜像至 `globalThis.__agyLastPassiveQuota`（`auth-reset` 与 `dispose()` 清理）；`readCachedLocalQuota` / `applyLivePushedQuota` / `resolveEffectiveActiveQuota` / `fuseActiveAccount` 统一保证无时间戳或较旧快照绝不覆盖较新快照。

## 可检查验收标准

- [x] `node --test tests/live_local_quota.test.mjs`（**13/13 PASS**）通过新增回归用例（验证陈旧/无时间戳 Redux 触发后续 tick 时绝不覆盖 `__AGY_RPC_BUS__` 推送的最新 `30% / 57%`）。
- [x] `cargo test --locked`（**190 passed / 0 failed / 2 ignored**）通过新增单测（`merge_live_probe_rejects_stale_redux_overwriting_fresher_snapshot`、`apply_powertools_sync_active_rejects_stale_fetched_at_overwrite`）。
- [ ] **真机宿主复测**：重启新版 `agy-route.app` 后，在 Antigravity 点击底栏 `5H` 刷新，确认输入框额度环与底栏稳定同步且超过 10 秒不再回弹。

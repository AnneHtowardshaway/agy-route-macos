import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { inspectReleaseOverlayStatus, runOverlayOnRelease } from './apply-overlay.mjs';
import {
  L3_AGY_243_COMPAT_SENTINEL,
  L3_IPC_AGY_243_COMPAT_SENTINEL,
  transformL3Antigravity243Compat,
  transformL3IpcAntigravity243Compat,
} from './patches/l3-antigravity-243-compat.mjs';
import { transformL3SidebarSource } from './patches/l3-glow-shared.mjs';
import {
  L3_PROJECT_CONVO_PAGINATION_SENTINEL,
  transformL3ProjectConvoPagination,
} from './patches/l3-project-convo-pagination.mjs';
import { L3_VIRTUALIZER_FIX_SENTINEL, transformL3VirtualizerExpandFix } from './patches/l3-virtualizer-expand-fix.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const L3_TARGET_PATH = path.join(
  REPO_ROOT,
  'current',
  'packages',
  'patch-layers',
  'l3-sidebar',
  'sidebar-sections-v220.js'
);
const L3_IPC_TARGET_PATH = path.join(
  REPO_ROOT,
  'current',
  'packages',
  'patch-layers',
  'l3-sidebar',
  'ipc-sidebar-v220.js'
);

function extractFunction(code, signature) {
  const start = code.indexOf(signature);
  assert.notEqual(start, -1, `Signature not found: ${signature}`);
  const braceStart = code.indexOf('{', start);
  let depth = 0;
  for (let i = braceStart; i < code.length; i += 1) {
    const ch = code[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return code.slice(start, i + 1);
    }
  }
  throw new Error(`Unbalanced braces for ${signature}`);
}

test('L3 Overlay V3 编译门禁与关键哨兵校验', () => {
  const src = fs.readFileSync(L3_TARGET_PATH, 'utf8');
  assert.ok(src.includes(L3_VIRTUALIZER_FIX_SENTINEL), '必须包含 V3 修复哨兵');
  assert.ok(!src.includes('AGY_L3_SMART_VIRTUALIZER_UNLOCK_V2'), '不得残留旧版 V2 哨兵');
  assert.ok(src.includes("'sidebar_collapsed_section_headers'"), '必须监听 sidebar_collapsed_section_headers');
  assert.ok(src.includes('nativeMainHeaderCollapsedBypassed'), '必须包含主标题折叠干净退避分支');
  assert.ok(src.includes('Math.max(DRAG_THRESHOLD_PX, 9)'), '必须包含触控板 9px 点击防误吞阈值');
  new vm.Script(src, { filename: 'sidebar-sections-v220.js' });
});

test('场景 A1~A3：顶层 main-section-header 折叠死锁检测、A4 h2 切换按钮隔离与双层 JSON 兜底', () => {
  const src = fs.readFileSync(L3_TARGET_PATH, 'utf8');
  const probeHeaderCode = extractFunction(src, 'function probeNativeMainProjectsHeader(sidebarEl, canvas)');
  const isCollapsedStorageCode = extractFunction(src, 'function isMainProjectsCollapsedInStorage()');

  let storageVal = '["main-section-header"]';
  let headerActionClicked = 0;
  let toggleClicked = 0;
  let isCollapsed = true;

  const toggleBtn = {
    getAttribute(attr) {
      if (attr === 'aria-expanded') return isCollapsed ? 'false' : 'true';
      return null;
    },
    click() {
      toggleClicked += 1;
      isCollapsed = !isCollapsed;
    },
  };
  const newProjectActionBtn = {
    getAttribute() {
      return null;
    },
    click() {
      headerActionClicked += 1;
    },
  };
  const sectionHdrEl = {
    getAttribute(attr) {
      if (attr === 'data-collapsed') return isCollapsed ? 'true' : 'false';
      if (attr === 'data-section-id') return 'main-section-header';
      return null;
    },
    querySelector(sel) {
      if (sel.includes('h2 > button[aria-expanded]')) return toggleBtn;
      if (sel === 'button') return newProjectActionBtn;
      return null;
    },
  };
  const hostEl = {
    getAttribute(attr) {
      if (attr === 'data-sidebar-section-collapsed') return isCollapsed ? 'true' : null;
      return null;
    },
    querySelector(sel) {
      if (sel.includes('data-testid="section-header"')) return sectionHdrEl;
      return null;
    },
  };
  const mockCanvas = {
    querySelector(sel) {
      if (sel.includes('main-section-header')) return hostEl;
      return null;
    },
  };

  const sandbox = {
    readOfficialStorageValue: (k) => (k === 'sidebar_collapsed_section_headers' ? storageVal : null),
    findMainSidebarContainer: () => mockCanvas,
    resolveSidebarCanvas: (x) => x,
  };
  vm.createContext(sandbox);
  vm.runInContext(`${isCollapsedStorageCode}\n${probeHeaderCode}`, sandbox);

  // A1: 折叠死锁检测与 h2 按钮精准隔离（绝不误点右侧 + 新建项目）
  const p1 = sandbox.probeNativeMainProjectsHeader(mockCanvas, mockCanvas);
  assert.equal(p1.found, true);
  assert.equal(p1.collapsed, true);
  assert.equal(p1.domCollapsed, true);
  assert.equal(p1.storageCollapsed, true);
  assert.equal(p1.toggleBtn, toggleBtn);
  p1.toggleBtn.click();
  assert.equal(toggleClicked, 1);
  assert.equal(headerActionClicked, 0);

  // A2: DOM 展开后即便异步 appStorage 尚未回写，DOM 实时状态优先判定为未折叠
  const p2 = sandbox.probeNativeMainProjectsHeader(mockCanvas, mockCanvas);
  assert.equal(p2.domCollapsed, false);
  assert.equal(p2.collapsed, false);

  // A3: DOM 未挂载时的双层序列化 JSON 存储兜底
  storageVal = JSON.stringify('["main-section-header"]');
  const p3 = sandbox.probeNativeMainProjectsHeader({ querySelector: () => null }, { querySelector: () => null });
  assert.equal(p3.collapsed, true);
});

test('场景 B1~B4：超大会话列表（count=1500）智能虚拟器解锁、DOM 缺口重通知、触底渐进扩容与干净还原', () => {
  const src = fs.readFileSync(L3_TARGET_PATH, 'utf8');
  const mwSyncCode = extractFunction(src, 'function mwSyncVirtualizer(enableUnlock, forceProjectId)');

  const totalCount = 1500;
  const flatItems = [{ type: 'section-header', id: 'main-section-header' }];
  for (let i = 0; i < 49; i += 1) {
    const pid = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    flatItems.push({ type: 'header', id: `header-${pid}`, folderId: pid });
    for (let c = 0; c < 4; c += 1) {
      flatItems.push({ type: 'row', id: `conv-${i}-${c}`, groupId: pid });
    }
  }
  flatItems.push({ type: 'section-header', id: 'section-standalone' });
  while (flatItems.length < totalCount) {
    flatItems.push({ type: 'row', id: `standalone-${flatItems.length}`, groupId: 'standalone' });
  }

  let domMountedCount = 24;
  let onChangeCalls = 0;

  const virtualizer = {
    options: {
      enabled: true,
      count: totalCount,
      onChange() {
        onChangeCalls += 1;
        const r = virtualizer.calculateRange();
        domMountedCount = r.endIndex - r.startIndex + 1;
      },
    },
    range: { startIndex: 10, endIndex: 33 },
    prevRange: { startIndex: 10, endIndex: 33 },
    getSize() {
      return totalCount * 34;
    },
    getTotalSize() {
      return totalCount * 34;
    },
    getScrollOffset() {
      return 340;
    },
    calculateRange() {
      return { startIndex: 10, endIndex: 33 };
    },
    getMeasurements() {
      return Array.from({ length: totalCount }, (_, idx) => ({
        index: idx,
        start: idx * 34,
        end: (idx + 1) * 34,
      }));
    },
    getVirtualItems() {
      const r = this.calculateRange();
      return Array.from({ length: r.endIndex - r.startIndex + 1 }, (_, k) => ({ index: r.startIndex + k }));
    },
    maybeNotify() {},
  };

  const fakeCanvas = {
    nodeType: 1,
    tagName: 'DIV',
    className: 'relative w-full',
    __reactFiber$test: {
      memoizedProps: { items: flatItems },
      memoizedState: { memoizedState: virtualizer, next: null },
      return: null,
    },
    children: [],
    style: { position: 'relative' },
    hasAttribute: () => false,
    getAttribute(attr) {
      return attr === 'data-agy-sec-canvas' ? '1' : null;
    },
    querySelector(sel) {
      if (sel.includes('data-index')) return { nodeType: 1 };
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '[data-index]') return { length: domMountedCount };
      return [];
    },
  };

  const fakeSidebar = {
    nodeType: 1,
    tagName: 'DIV',
    scrollTop: 0,
    clientHeight: 800,
    scrollHeight: 2000,
    children: [fakeCanvas],
    hasAttribute: () => false,
    getAttribute(attr) {
      return attr === 'data-agy-sec-host' ? '1' : null;
    },
    querySelector(sel) {
      return sel.includes('data-agy-sec-canvas') ? fakeCanvas : null;
    },
    querySelectorAll() {
      return [];
    },
  };
  fakeCanvas.parentElement = fakeSidebar;

  const sandbox = {
    document: {
      querySelector(sel) {
        if (sel.includes('data-agy-sec-host')) return fakeSidebar;
        if (sel.includes('data-agy-sec-canvas')) return fakeCanvas;
        return null;
      },
      querySelectorAll(sel) {
        if (sel.includes('data-agy-sec-canvas')) return [fakeCanvas];
        return [];
      },
    },
    Set,
    WeakSet,
    Object,
    Array,
    Math,
    Number,
    Boolean,
    String,
  };
  vm.createContext(sandbox);
  vm.runInContext(mwSyncCode, sandbox);

  // B1: count=1500 (>600) 首屏智能解锁 750 项（完整覆盖全部 49 项目与展开子会话），startIndex 锁定为 0
  const r1 = sandbox.mwSyncVirtualizer(true);
  assert.equal(r1.found, true);
  assert.equal(r1.unlocked, true);
  assert.equal(r1.targetCount, 750);
  assert.equal(r1.mounted, 750);
  assert.equal(domMountedCount, 750);
  assert.equal(virtualizer.calculateRange().startIndex, 0);

  // B2: DOM [data-index] 实际挂载数掉回 30 时，即使 __agyUnlocked 已为 true 也强制触发 onChange 重渲染
  domMountedCount = 30;
  const prevOnChange = onChangeCalls;
  const r2 = sandbox.mwSyncVirtualizer(true);
  assert.equal(r2.notified, true);
  assert.equal(onChangeCalls, prevOnChange + 1);
  assert.equal(domMountedCount, 750);

  // B3: 滚动触底渐进扩容 (750 -> 1150 -> 1500)
  fakeSidebar.scrollHeight = 750 * 34;
  fakeSidebar.scrollTop = fakeSidebar.scrollHeight - fakeSidebar.clientHeight - 40;
  const r3 = sandbox.mwSyncVirtualizer(true);
  assert.equal(r3.targetCount, 1150);
  assert.equal(domMountedCount, 1150);

  fakeSidebar.scrollHeight = 1150 * 34;
  fakeSidebar.scrollTop = fakeSidebar.scrollHeight - fakeSidebar.clientHeight - 20;
  const r4 = sandbox.mwSyncVirtualizer(true);
  assert.equal(r4.targetCount, 1500);
  assert.equal(domMountedCount, 1500);

  // B4: 主标题折叠或退出分区时 mwSyncVirtualizer(false) 无损还原原生虚拟器高度与区间
  const r5 = sandbox.mwSyncVirtualizer(false);
  assert.equal(r5.unlocked, false);
  assert.equal(virtualizer.getSize(), totalCount * 34);
  assert.deepEqual(virtualizer.calculateRange(), { startIndex: 10, endIndex: 33 });
});

test('场景 C：活跃发行版 current 全模块 Overlay 就绪态与二次重放零增量幂等校验', () => {
  const currentDir = path.join(REPO_ROOT, 'current');
  const st = inspectReleaseOverlayStatus(currentDir);
  assert.equal(st.l3GlowReady, true, '左栏四色渐变光条必须就绪');
  assert.equal(st.l3VirtualizerFixReady, true, 'L3 折叠死锁与虚拟器扩容修复必须就绪');
  assert.equal(st.l3ProjectConvoPaginationReady, true, 'L3 项目对话默认 20 条 + 展示更多分页必须就绪');
  assert.equal(st.l3Antigravity243CompatReady, true, 'L3 2.43+ 侧栏兼容补丁必须就绪');
  assert.equal(st.l3IpcAntigravity243CompatReady, true, 'L3 IPC 2.43+ 复合 ID 兼容补丁必须就绪');
  assert.equal(st.l3PrefsPassthroughReady, true, 'L3 配置防洗透传必须就绪');
  assert.equal(st.macCodesignGuardReady, true, 'macOS 严格重签名交换目录保护必须就绪');
  assert.equal(st.externalSidecarGuardReady, true, '外置插件 Sidecar 进程守卫必须就绪');
  assert.equal(st.fullyReady, true, 'fullyReady 综合状态必须为 true');

  const dry = runOverlayOnRelease(currentDir, { dryRun: true });
  assert.equal(dry.ok, true);
  assert.equal(dry.modifiedCount, 0, '已叠加发行版二次重放必须 100% 幂等零改动');
});

test('场景 D：从纯净母本完整重放（glow + virtualizer + 20条分页）与当前发行版字节级一致、支持 V1→V2 迁移且幂等', () => {
  const backupPath = path.join(
    REPO_ROOT,
    'current',
    '.local-overlay-backup',
    'packages',
    'patch-layers',
    'l3-sidebar',
    'sidebar-sections-v220.js'
  );
  if (!fs.existsSync(backupPath)) return;
  const rawBackup = fs.readFileSync(backupPath, 'utf8');
  const glowRes = transformL3SidebarSource(rawBackup);
  const virtRes = transformL3VirtualizerExpandFix(glowRes.code);
  const pageRes = transformL3ProjectConvoPagination(virtRes.code);
  const compat243Res = transformL3Antigravity243Compat(pageRes.code);

  assert.equal(pageRes.changed, true);
  assert.equal(compat243Res.changed, true);
  assert.ok(compat243Res.code.includes(L3_PROJECT_CONVO_PAGINATION_SENTINEL));
  assert.ok(compat243Res.code.includes(L3_AGY_243_COMPAT_SENTINEL));
  assert.ok(compat243Res.code.includes('const DEFAULT_PROJECT_CONVOS_LIMIT = 20;'));
  assert.ok(compat243Res.code.includes('const PROJECT_CONVOS_PAGE_STEP = 20;'));
  assert.ok(!compat243Res.code.includes('const DEFAULT_PROJECT_CONVOS_LIMIT = 40;'));
  new vm.Script(compat243Res.code, { filename: 'sidebar-sections-v220.replayed.js' });

  const currentSrc = fs.readFileSync(L3_TARGET_PATH, 'utf8');
  assert.equal(compat243Res.code, currentSrc, '纯净母本重放产物必须与当前发行版源码完全一致');
  assert.ok(currentSrc.includes('const DEFAULT_PROJECT_CONVOS_LIMIT = 20;'));
  assert.ok(currentSrc.includes('const PROJECT_CONVOS_PAGE_STEP = 20;'));
  assert.ok(!currentSrc.includes('const DEFAULT_PROJECT_CONVOS_LIMIT = 40;'));

  const workshopPath = path.join(REPO_ROOT, 'current', 'apps', 'desktop', 'ui', 'js', 'view-workshop.js');
  const workshopSrc = fs.readFileSync(workshopPath, 'utf8');
  assert.ok(workshopSrc.includes('关闭 20 条分页'), 'view-workshop.js 开关文案必须更新为 20 条分页');
  assert.ok(workshopSrc.includes('默认展示 20 条'), 'view-workshop.js toast 文案必须更新为默认展示 20 条');
  assert.ok(!workshopSrc.includes('40 条分页'), 'view-workshop.js 不得残留 40 条分页文案');

  const simulatedV1 = pageRes.code
    .replaceAll(L3_PROJECT_CONVO_PAGINATION_SENTINEL, 'AGY_L3_PROJECT_CONVO_PAGINATION_V1')
    .replace('const DEFAULT_PROJECT_CONVOS_LIMIT = 20;', 'const DEFAULT_PROJECT_CONVOS_LIMIT = 40;')
    .replace('const PROJECT_CONVOS_PAGE_STEP = 20;', 'const PROJECT_CONVOS_PAGE_STEP = 40;')
    .replace(
      '/* 项目对话分页控制行（默认展示 20 条 + 展示更多 / 收起） */',
      '/* 项目对话分页控制行（默认展示 40 条 + 展示更多 / 收起） */'
    )
    .replace(
      '// 统一排序展开项目内部子对话、默认分页 20 条 + 「展示更多」并防超 100 条 order 冲突',
      '// 统一排序展开项目内部子对话、默认分页 40 条 + 「展示更多」并防超 100 条 order 冲突'
    )
    .replace(
      '// ==================== 安全原生解锁：放宽单项目 6 条会话上限以支持默认 20 条分页 + 「展示更多」与关闭安全还原 ====================',
      '// ==================== 安全原生解锁：放宽单项目 6 条会话上限以支持默认 40 条分页 + 「展示更多」与关闭安全还原 ===================='
    );
  const migrated = transformL3ProjectConvoPagination(simulatedV1);
  assert.equal(migrated.changed, true);
  assert.deepEqual(migrated.tags, ['project-convo-pagination-20-migrated-from-40']);
  assert.equal(migrated.code, pageRes.code, 'V1→V2 原地迁移产物必须与纯净母本重放字节级一致');

  const second = transformL3ProjectConvoPagination(pageRes.code);
  assert.equal(second.changed, false);
  assert.deepEqual(second.tags, ['already-present']);

  const second243 = transformL3Antigravity243Compat(compat243Res.code);
  assert.equal(second243.changed, false);
  assert.deepEqual(second243.tags, ['already-present']);
});

test('场景 E：Antigravity 2.43.1+ rc~ 远程项目/对话识别、中文「再显示 N 项」正则与非吸顶主标题校验', () => {
  const src = fs.readFileSync(L3_TARGET_PATH, 'utf8');
  assert.ok(src.includes(L3_AGY_243_COMPAT_SENTINEL), 'sidebar-sections-v220.js 必须包含 2.43+ 兼容哨兵');
  assert.ok(!src.includes('position: sticky !important;\n  top: 0px !important;\n  z-index: 12 !important;'), 'main-section-header 不得强行 sticky 遮挡下方分区');

  const rcPid = 'rc~00000000-0000-4000-8000-000000000001-v2~00000000-0000-4000-8000-000000000002';
  const rcCid = 'rc~00000000-0000-4000-8000-000000000001-v2~00000000-0000-4000-8000-000000000003';
  const localUuid = '00000000-0000-4000-8000-000000000004';

  const uuidLine = src.match(/const UUID_RE = .*?;/)?.[0];
  const pathLine = src.match(/const PATH_CASCADE_UUID_RE = .*?;/)?.[0];
  const expandReMatch = src.match(/const EXPAND_ALL_CONVO_TEXT_RE =\s*\/[\s\S]*?\/i;/)?.[0];
  const nativePagingReMatch = src.match(/const NATIVE_CONVO_PAGING_BTN_RE =\s*\/[\s\S]*?\/i;/)?.[0];
  assert.ok(uuidLine && pathLine && expandReMatch && nativePagingReMatch, '必须提取到关键正则定义');

  const normUuidFn = extractFunction(src, 'function normalizeUuid(raw)');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(
    `${uuidLine}\n${pathLine}\n${expandReMatch}\n${nativePagingReMatch}\n${normUuidFn}\n` +
      `globalThis.res = { UUID_RE, PATH_CASCADE_UUID_RE, EXPAND_ALL_CONVO_TEXT_RE, NATIVE_CONVO_PAGING_BTN_RE, normalizeUuid };`,
    sandbox
  );

  // E1: 复合 rc~ ID 与标准 UUID 均合法，standalone/非 UUID/不安全字符均拒绝
  assert.equal(sandbox.res.normalizeUuid(rcPid), rcPid);
  assert.equal(sandbox.res.normalizeUuid(rcPid.replaceAll('~', '%7E')), rcPid);
  assert.equal(sandbox.res.normalizeUuid(localUuid), localUuid);
  assert.equal(sandbox.res.normalizeUuid('standalone'), '');
  assert.equal(sandbox.res.normalizeUuid('main-section-header'), '');
  assert.equal(sandbox.res.normalizeUuid('rc~bad"quote~00000000-0000-4000-8000-000000000002'), '');

  // E2: 路由 URL 提取兼容原始 ~ 与 %7E
  const mRaw = sandbox.res.PATH_CASCADE_UUID_RE.exec(`/c/${rcCid}?project=${rcPid}`);
  assert.equal(sandbox.res.normalizeUuid(mRaw?.[1]), rcCid);
  const mEnc = sandbox.res.PATH_CASCADE_UUID_RE.exec(`/c/${rcCid.replaceAll('~', '%7E')}`);
  assert.equal(sandbox.res.normalizeUuid(mEnc?.[1]), rcCid);

  // E3: 2.43+ 中文与英文分页按钮正则全覆盖
  for (const label of ['再显示 217 项', '再显示 10 条', '再顯示 5 項', 'See 12 more', 'Show 8 more', 'See all (22)']) {
    assert.equal(sandbox.res.EXPAND_ALL_CONVO_TEXT_RE.test(label), true, `EXPAND_ALL 应匹配 ${label}`);
    assert.equal(sandbox.res.NATIVE_CONVO_PAGING_BTN_RE.test(label), true, `NATIVE_PAGING 应匹配 ${label}`);
  }
  assert.equal(sandbox.res.NATIVE_CONVO_PAGING_BTN_RE.test('收起'), true);
  assert.equal(sandbox.res.EXPAND_ALL_CONVO_TEXT_RE.test('收起'), false);

  // E4: IPC 持久层同样接受 rc~ 复合 ID 且语法编译通过 + 幂等
  if (fs.existsSync(L3_IPC_TARGET_PATH)) {
    const ipcSrc = fs.readFileSync(L3_IPC_TARGET_PATH, 'utf8');
    assert.ok(ipcSrc.includes(L3_IPC_AGY_243_COMPAT_SENTINEL), 'ipc-sidebar-v220.js 必须包含 2.43+ 兼容哨兵');
    new vm.Script(ipcSrc, { filename: 'ipc-sidebar-v220.js' });
    const ipcUuidLine = ipcSrc.match(/const UUID_RE = .*?;/)?.[0];
    assert.ok(ipcUuidLine, 'IPC 脚本必须存在 UUID_RE');
    const ipcSandbox = {};
    vm.createContext(ipcSandbox);
    vm.runInContext(`${ipcUuidLine}\nglobalThis.IPC_UUID_RE = UUID_RE;`, ipcSandbox);
    assert.equal(ipcSandbox.IPC_UUID_RE.test(rcPid), true);
    assert.equal(ipcSandbox.IPC_UUID_RE.test(localUuid), true);
    assert.equal(ipcSandbox.IPC_UUID_RE.test('standalone'), false);

    const ipcSecond = transformL3IpcAntigravity243Compat(ipcSrc);
    assert.equal(ipcSecond.changed, false);
    assert.deepEqual(ipcSecond.tags, ['already-present']);
  }
});

test('场景 F：上游未来新版已原生修复 2.43 项时，Overlay 自动无感跳过绝不抛锚点异常', () => {
  const futureSidebarSrc = `
  const UUID_RE = /^(?:rc~[^~]+~)?[0-9a-f-]{36}$/i;
  const EXPAND_ALL_CONVO_TEXT_RE = /^再显示\\s*\\d+\\s*项$/i;
  `;
  const rSidebar = transformL3Antigravity243Compat(futureSidebarSrc);
  assert.equal(rSidebar.changed, false);
  assert.deepEqual(rSidebar.tags, ['upstream-native-skip']);
  assert.equal(rSidebar.code, futureSidebarSrc);

  const futureIpcSrc = `const UUID_RE = /^(?:rc~[^~]+~)?[0-9a-f-]{36}$/i;`;
  const rIpc = transformL3IpcAntigravity243Compat(futureIpcSrc);
  assert.equal(rIpc.changed, false);
  assert.deepEqual(rIpc.tags, ['upstream-native-skip']);
  assert.equal(rIpc.code, futureIpcSrc);
});

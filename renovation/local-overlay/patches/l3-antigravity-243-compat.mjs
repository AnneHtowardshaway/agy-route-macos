/**
 * L3 左侧边栏 Antigravity 2.43.1+ 兼容叠加补丁模块 (V1 · 上游兼容自动跳过版)
 *
 * 根因与修复要点：
 * 1. [Remote Control 复合 ID 识别] Antigravity 2.43+ 的远程主机项目与会话使用带前缀复合 ID
 *    （形如 `rc~<machineId>~<uuid>`）。旧版 L3 与 IPC 清洗逻辑仅校验 36 位纯 UUID，导致：
 *    - 全部远程项目头在 `inspectCanvasChild()` 中被误判为 `standalone-header`（`order: 900000`），
 *      与底部原生「对话」标题重叠碰撞；
 *    - 远程项目的全部子会话与分页按钮被误判为 `standalone-row`/`aux` 倾倒进 `bottomStandaloneItems`，
 *      即使用户折叠「对话」，远程会话仍滞留下方无法收起；
 *    - `mwSnapshotFolderStatuses` / `mwSyncVirtualizer` 与 `ipc-sidebar-v220.js` 丢弃所有 `rc~` 归档与目录记录。
 * 2. [2.43+ 原生中文分页按钮匹配] 补齐「再显示 N 项 / 再顯示 N 項 / See N more」正则。
 * 3. [消除「项目」主标题吸顶遮挡] L3 激活态下取消 `main-section-header` / `section-projects` 强制吸顶。
 * 4. [跨版本前向兼容] 所有变换块采用逐项精确单命中 + 上游已原生修复自动无感跳过策略，
 *    未来 AGY Studio 官方新版已原生修复其中任意项或全部项时，绝不会因锚点变化阻断升级。
 */

export const L3_AGY_243_COMPAT_SENTINEL = 'AGY_L3_AGY_243_COMPAT_V1';
export const L3_IPC_AGY_243_COMPAT_SENTINEL = 'AGY_L3_IPC_AGY_243_COMPAT_V1';

function tryReplaceExactOnce(src, anchor, replacement) {
  const firstIdx = src.indexOf(anchor);
  if (firstIdx === -1) {
    return { code: src, applied: false };
  }
  const secondIdx = src.indexOf(anchor, firstIdx + anchor.length);
  if (secondIdx !== -1) {
    return { code: src, applied: false };
  }
  return {
    code: src.slice(0, firstIdx) + replacement + src.slice(firstIdx + anchor.length),
    applied: true,
  };
}

const TARGET_TOP_UUID_REGEX = `  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const PATH_CASCADE_UUID_RE = /\\/c\\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[/?#]|$)/i;`;

const REPL_TOP_UUID_REGEX = `  /* ${L3_AGY_243_COMPAT_SENTINEL} */
  const UUID_RE = /^(?:[a-z][a-z0-9_-]{0,15}~(?:[0-9a-z._-]{2,96}~)?)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const PATH_CASCADE_UUID_RE = /\\/c\\/((?:[a-z][a-z0-9_-]{0,15}(?:~|%7e)(?:[0-9a-z._-]{2,96}(?:~|%7e))?)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[/?#]|$)/i;`;

const TARGET_MW_SYNC_UUID = `      var UUID_TEST_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;`;
const REPL_MW_SYNC_UUID = `      var UUID_TEST_RE = /^(?:[a-z][a-z0-9_-]{0,15}~(?:[0-9a-z._-]{2,96}~)?)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;`;

const TARGET_MW_SNAP_UUID = `      var UUID_CHECK = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      var PATH_RE = /\\/c\\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[/?#]|$)/i;

      function normUuid(v) {
        if (typeof v !== 'string') return '';
        var t = v.trim();
        return UUID_CHECK.test(t) ? t.toLowerCase() : '';
      }`;

const REPL_MW_SNAP_UUID = `      var UUID_CHECK = /^(?:[a-z][a-z0-9_-]{0,15}~(?:[0-9a-z._-]{2,96}~)?)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      var PATH_RE = /\\/c\\/((?:[a-z][a-z0-9_-]{0,15}(?:~|%7e)(?:[0-9a-z._-]{2,96}(?:~|%7e))?)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[/?#]|$)/i;

      function normUuid(v) {
        if (typeof v !== 'string') return '';
        var t = v.trim().replace(/%7e/gi, '~');
        return UUID_CHECK.test(t) ? t.toLowerCase() : '';
      }`;

const TARGET_NORMALIZE_UUID = `  function normalizeUuid(raw) {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    return UUID_RE.test(trimmed) ? trimmed.toLowerCase() : '';
  }`;

const REPL_NORMALIZE_UUID = `  function normalizeUuid(raw) {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim().replace(/%7e/gi, '~');
    return UUID_RE.test(trimmed) ? trimmed.toLowerCase() : '';
  }`;

const TARGET_CLOUD_DOM = `      const projectIcon = headerBtn.getAttribute('data-project-icon') || '';
      const locationId = headerBtn.getAttribute('data-location-id') || '';
      const isCloudDom = Boolean(
        projectIcon === 'cloud' ||
          locationId ||
          el.querySelector('[data-project-icon="cloud"], [data-testid="conversation-cloud-icon"]')
      );`;

const REPL_CLOUD_DOM = `      const projectIcon = headerBtn.getAttribute('data-project-icon') || '';
      const locationId = headerBtn.getAttribute('data-location-id') || '';
      const isCloudDom = Boolean(
        projectIcon === 'cloud' ||
          projectIcon === 'remote_control' ||
          /^rc~/i.test(projectId) ||
          locationId ||
          el.querySelector('[data-project-icon="cloud"], [data-project-icon="remote_control"], [data-testid="conversation-cloud-icon"]')
      );`;

const TARGET_ROW_PATH_AND_CLOUD = `      let pathActive = false;
      try {
        const curPath = typeof window.location?.pathname === 'string' ? window.location.pathname.toLowerCase() : '';
        if (cascadeId && curPath && curPath.indexOf(\`/c/\${cascadeId}\`) !== -1) {
          pathActive = true;
        }
      } catch (_) {}
      const selectedOrActive = isSelected || pathActive;
      const rowUnread =
        !rowBlocked &&
        !rowRunning &&
        !rowBgRunning &&
        !selectedOrActive &&
        Boolean(el.querySelector('[data-testid="status-unread-dot"], [data-unread="true"]'));
      const hasRowIndicator = rowBlocked || rowRunning || rowBgRunning || rowUnread;
      const isCloudRow = Boolean(
        el.querySelector('[data-testid="conversation-cloud-icon"], [data-project-icon="cloud"]')
      );`;

const REPL_ROW_PATH_AND_CLOUD = `      let pathActive = false;
      try {
        const curPath =
          typeof window.location?.pathname === 'string'
            ? window.location.pathname.toLowerCase().replace(/%7e/gi, '~')
            : '';
        if (cascadeId && curPath && curPath.indexOf(\`/c/\${cascadeId}\`) !== -1) {
          pathActive = true;
        }
      } catch (_) {}
      const selectedOrActive = isSelected || pathActive;
      const rowUnread =
        !rowBlocked &&
        !rowRunning &&
        !rowBgRunning &&
        !selectedOrActive &&
        Boolean(el.querySelector('[data-testid="status-unread-dot"], [data-unread="true"]'));
      const hasRowIndicator = rowBlocked || rowRunning || rowBgRunning || rowUnread;
      const isCloudRow = Boolean(
        /^rc~/i.test(uuid) ||
          /^rc~/i.test(cascadeId) ||
          el.querySelector('[data-testid="conversation-cloud-icon"], [data-project-icon="cloud"], [data-project-icon="remote_control"]')
      );`;

const TARGET_STICKY_MAIN_HEADER_CSS = `\${MAIN_SIDEBAR_SELECTOR}[data-agy-sec-active="1"] > \${SIDEBAR_CANVAS_SELECTOR} > [data-index][data-sidebar-section-drop-id="section-projects"],
\${MAIN_SIDEBAR_SELECTOR}[data-agy-sec-active="1"] > \${SIDEBAR_CANVAS_SELECTOR} > [data-index][data-sidebar-section-drop-id="main-section-header"] {
  position: sticky !important;
  top: 0px !important;
  z-index: 12 !important;
  width: 100% !important;
  flex-shrink: 0 !important;
  background-color: var(--sidebar, #111114);
}`;

const REPL_STICKY_MAIN_HEADER_CSS = `\${MAIN_SIDEBAR_SELECTOR}[data-agy-sec-active="1"] > \${SIDEBAR_CANVAS_SELECTOR} > [data-index][data-sidebar-section-drop-id="section-projects"],
\${MAIN_SIDEBAR_SELECTOR}[data-agy-sec-active="1"] > \${SIDEBAR_CANVAS_SELECTOR} > [data-index][data-sidebar-section-drop-id="main-section-header"] {
  position: static !important;
  transform: none !important;
  top: auto !important;
  left: auto !important;
  z-index: auto !important;
  width: 100% !important;
  flex-shrink: 0 !important;
}`;

const TARGET_PAGING_REGEXES = `    const EXPAND_ALL_CONVO_TEXT_RE =
      /^(see\\s+all|show\\s+all|show\\s+more|view\\s+all|查看全部|显示全部|展开全部|显示更多|展开更多)(\\s*[\\(（]\\s*\\d+\\s*[\\)）]|\\s+\\d+\\s*项?)?$|^show\\s+\\d+\\s+more$|^显示其余\\s*\\d+\\s*条$/i;
    const NATIVE_CONVO_PAGING_BTN_RE =
      /^(see\\s+all|show\\s+all|show\\s+more|view\\s+all|show\\s+less|see\\s+less|show\\s+fewer|collapse|查看全部|显示全部|展开全部|显示更多|展开更多|收起|收起部分|显示更少)(\\s*[\\(（]\\s*\\d+\\s*[\\)）]|\\s+\\d+\\s*项?)?$|^show\\s+\\d+\\s+more$|^显示其余\\s*\\d+\\s*条$/i;`;

const REPL_PAGING_REGEXES = `    const EXPAND_ALL_CONVO_TEXT_RE =
      /^(see\\s+all|show\\s+all|show\\s+more|view\\s+all|查看全部|显示全部|展开全部|显示更多|展开更多)(\\s*[\\(（]\\s*\\d+\\s*[\\)）]|\\s+\\d+\\s*[项項条條个個]?)?$|^(?:show|see)\\s+\\d+\\s+more(?:\\s+items?)?$|^显示其余\\s*\\d+\\s*条$|^再[显顯]示\\s*\\d+\\s*[项項条條个個]?$/i;
    const NATIVE_CONVO_PAGING_BTN_RE =
      /^(see\\s+all|show\\s+all|show\\s+more|view\\s+all|show\\s+less|see\\s+less|show\\s+fewer|collapse|查看全部|显示全部|展开全部|显示更多|展开更多|收起|收起部分|显示更少)(\\s*[\\(（]\\s*\\d+\\s*[\\)）]|\\s+\\d+\\s*[项項条條个個]?)?$|^(?:show|see)\\s+\\d+\\s+more(?:\\s+items?)?$|^显示其余\\s*\\d+\\s*条$|^再[显顯]示\\s*\\d+\\s*[项項条條个個]?$/i;`;

const TARGET_IPC_UUID = `        const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;`;
const REPL_IPC_UUID = `        /* ${L3_IPC_AGY_243_COMPAT_SENTINEL} */
        const UUID_RE = /^(?:[a-z][a-z0-9_-]{0,15}~(?:[0-9a-z._-]{2,96}~)?)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;`;

export function transformL3Antigravity243Compat(rawSrc) {
  if (rawSrc.includes(L3_AGY_243_COMPAT_SENTINEL)) {
    return { changed: false, tags: ['already-present'], code: rawSrc };
  }
  let code = rawSrc;
  const tags = [];

  const h1 = tryReplaceExactOnce(code, TARGET_TOP_UUID_REGEX, REPL_TOP_UUID_REGEX);
  code = h1.code;
  const h2 = tryReplaceExactOnce(code, TARGET_MW_SYNC_UUID, REPL_MW_SYNC_UUID);
  code = h2.code;
  const h3 = tryReplaceExactOnce(code, TARGET_MW_SNAP_UUID, REPL_MW_SNAP_UUID);
  code = h3.code;
  const h4 = tryReplaceExactOnce(code, TARGET_NORMALIZE_UUID, REPL_NORMALIZE_UUID);
  code = h4.code;
  const h5 = tryReplaceExactOnce(code, TARGET_CLOUD_DOM, REPL_CLOUD_DOM);
  code = h5.code;
  const h6 = tryReplaceExactOnce(code, TARGET_ROW_PATH_AND_CLOUD, REPL_ROW_PATH_AND_CLOUD);
  code = h6.code;
  if (h1.applied || h2.applied || h3.applied || h4.applied || h5.applied || h6.applied) {
    tags.push('agy-243-rc-uuid');
  }

  const h7 = tryReplaceExactOnce(code, TARGET_STICKY_MAIN_HEADER_CSS, REPL_STICKY_MAIN_HEADER_CSS);
  code = h7.code;
  if (h7.applied) {
    tags.push('agy-243-non-sticky-main-header');
  }

  const h8 = tryReplaceExactOnce(code, TARGET_PAGING_REGEXES, REPL_PAGING_REGEXES);
  code = h8.code;
  if (h8.applied) {
    tags.push('agy-243-zh-paging-re');
  }

  if (tags.length === 0) {
    return { changed: false, tags: ['upstream-native-skip'], code: rawSrc };
  }
  if (!code.includes(L3_AGY_243_COMPAT_SENTINEL)) {
    code = `/* ${L3_AGY_243_COMPAT_SENTINEL} */\n${code}`;
  }
  return { changed: true, tags, code };
}

export function transformL3IpcAntigravity243Compat(rawSrc) {
  if (rawSrc.includes(L3_IPC_AGY_243_COMPAT_SENTINEL)) {
    return { changed: false, tags: ['already-present'], code: rawSrc };
  }
  const h = tryReplaceExactOnce(rawSrc, TARGET_IPC_UUID, REPL_IPC_UUID);
  if (!h.applied) {
    return { changed: false, tags: ['upstream-native-skip'], code: rawSrc };
  }
  return {
    changed: true,
    tags: ['ipc-agy-243-rc-uuid'],
    code: h.code,
  };
}

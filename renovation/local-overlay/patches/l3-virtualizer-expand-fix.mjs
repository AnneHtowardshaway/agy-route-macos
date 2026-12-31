/**
 * L3 左侧边栏「顶层项目主标题 (main-section-header) 折叠死锁根治 & 超大会话列表智能虚拟器解锁」Overlay 修复模块 (V3)
 *
 * 根因与修复要点：
 * 1. [核心死锁根治] Antigravity 2.38.0 在 app_storage.json 的 sidebar_collapsed_section_headers 包含 "main-section-header"
 *    时，原生 uSc() 会过滤掉全部项目分组与子会话（仅保留顶部 main-section-header 与底部 standalone 独立会话）。
 *    原版 L3 未监听 sidebar_collapsed_section_headers 且忽略了 main-section-header 上的 data-sidebar-section-collapsed="true"，
 *    看到 mountedProjectHeadersMap.size === 0 后误以为项目被虚拟器裁切，把全部已知项目渲染成 .agy-sec-fallback-row 补位假行；
 *    用户在界面上看到“所有分区和项目都在”，点击任意项目却只会触发补位行 fallback 跳空白新建对话页，永远无法展开任何项目的历史对话列表。
 *    修复：
 *    - 将 sidebar_collapsed_section_headers / sidebar_collapsed_sections 纳入 OFFICIAL_FILTER_STORAGE_KEYS 实时同步缓存与变更重绘；
 *    - 新增 probeNativeMainProjectsHeader 精准识别 main-section-header 折叠态及其 A4 组件内 h2 > button[aria-expanded] 折叠切换按钮；
 *    - 启动检测到历史折叠死锁（或 Studio 配置 l3.keepNativeCollapse === false）时自动异步触发一次真实点击解开死锁并落盘自愈标记；
 *    - 当用户后续主动折叠顶层“项目”主标题时，干净退避（clearLayoutEffects + 恢复原生虚拟器高度），绝不渲染幽灵 .agy-sec-fallback-row 假项目卡片；
 *    - toggleAllProjects(false) 与 activateProjectFromFallback(projectId) 若遇顶层主标题折叠，自动先展开顶层主标题再联动展开目标项目。
 * 2. [超大列表智能虚拟器解锁] 将 count > 600 硬熔断升级为「项目域全量保底 + 基础配额（750）+ 触底渐进扩容（上限 2600）」智能窗口解锁，
 *    修正 getVirtualItems() 预调用导致的漏通知问题，并锁定 calculateRange startIndex: 0 防止顶部项目被裁切。
 * 3. [触控板点击防误吞] 将直接点击/按住项目头（directProjectDrag）的拖拽激活位移阈值从 5px 提升至 9px（6 点手柄与 Alt 拖拽保持 5px），
 *    杜绝 MacBook Force Touch 触控板按压微移误触发 installClickSwallower 吞掉项目展开 click。
 */

export const L3_VIRTUALIZER_FIX_SENTINEL = 'AGY_L3_SMART_VIRTUALIZER_UNLOCK_V3';

function replaceExactOnce(src, anchor, replacement, label) {
  const firstIdx = src.indexOf(anchor);
  if (firstIdx === -1) {
    const err = new Error(`未命中锚点: ${label}`);
    err.code = 'ANCHOR_NOT_FOUND';
    throw err;
  }
  const secondIdx = src.indexOf(anchor, firstIdx + anchor.length);
  if (secondIdx !== -1) {
    const err = new Error(`锚点非唯一: ${label}`);
    err.code = 'ANCHOR_NOT_UNIQUE';
    throw err;
  }
  return src.slice(0, firstIdx) + replacement + src.slice(firstIdx + anchor.length);
}

const TARGET_STORAGE_KEYS = `  const OFFICIAL_FILTER_STORAGE_KEYS = [
    'projectsFilterBy',
    'projectsArchivedOnlyView',
    'projectsSortBy',
    'projectsFolderSortBy',
  ];`;

const REPLACEMENT_STORAGE_KEYS = `  const OFFICIAL_FILTER_STORAGE_KEYS = [
    'projectsFilterBy',
    'projectsArchivedOnlyView',
    'projectsSortBy',
    'projectsFolderSortBy',
    'sidebar_collapsed_section_headers',
    'sidebar_collapsed_sections',
  ];`;

const TARGET_MW_SYNC_HEAD = `  function mwSyncVirtualizer(enableUnlock) {`;
const REPLACEMENT_MW_SYNC_HEAD = `  /* ${L3_VIRTUALIZER_FIX_SENTINEL} */
  function mwSyncVirtualizer(enableUnlock, forceProjectId) {`;

const TARGET_MW_SYNC_BODY = `      function scanHooks(fiber) {
        var cur = fiber;
        var depth = 0;
        while (cur && depth < 32) {
          var hook = cur.memoizedState;
          var steps = 0;
          while (hook && steps < 48) {
            var val = hook.memoizedState;
            if (isVirtualizerInstance(val)) return val;
            if (Array.isArray(val) && isVirtualizerInstance(val[0])) return val[0];
            if (val && typeof val === 'object' && val.current && isVirtualizerInstance(val.current)) {
              return val.current;
            }
            hook = hook.next;
            steps += 1;
          }
          cur = cur.return;
          depth += 1;
        }
        return null;
      }

      for (var p = 0; p < probes.length && !virtualizer; p += 1) {
        var el = probes[p];
        if (!el) continue;
        var keys = Object.keys(el);
        for (var k = 0; k < keys.length; k += 1) {
          var key = keys[k];
          if (key.indexOf('__reactFiber$') === 0 || key.indexOf('__reactInternalInstance$') === 0) {
            var fiber = el[key];
            if (!fiber || (visited && visited.has(fiber))) continue;
            if (visited) visited.add(fiber);
            virtualizer = scanHooks(fiber);
            if (virtualizer) break;
          }
        }
      }

      if (!virtualizer) return { found: false, unlocked: false };

      if (!virtualizer.__agyOrigGetSize) {
        virtualizer.__agyOrigGetSize = virtualizer.getSize;
      }
      if (!virtualizer.__agyOrigGetScrollOffset && typeof virtualizer.getScrollOffset === 'function') {
        virtualizer.__agyOrigGetScrollOffset = virtualizer.getScrollOffset;
      }

      if (enableUnlock) {
        var count =
          virtualizer.options && typeof virtualizer.options.count === 'number'
            ? virtualizer.options.count
            : 0;
        if (count > 600) {
          return { found: true, unlocked: false, count: count, skippedLargeList: true };
        }
        if (!virtualizer.__agyMethodsPatched) {
          virtualizer.__agyMethodsPatched = true;
          virtualizer.getSize = function () {
            if (!this.options || !this.options.enabled) return 0;
            if (this.__agyUnlocked && this.options.count <= 600) return 10000000;
            return this.__agyOrigGetSize.call(this);
          };
          if (virtualizer.__agyOrigGetScrollOffset) {
            virtualizer.getScrollOffset = function () {
              if (this.__agyUnlocked && this.options && this.options.count <= 600) return 0;
              return this.__agyOrigGetScrollOffset.call(this);
            };
          }
        }

        var prevUnlocked = Boolean(virtualizer.__agyUnlocked);
        virtualizer.__agyUnlocked = true;
        var items = virtualizer.getVirtualItems() || [];
        var needNotify = !prevUnlocked || (count > 0 && items.length < count);
        if (needNotify) {
          virtualizer.maybeNotify();
        }
        var updatedItems = virtualizer.getVirtualItems() || [];
        return {
          found: true,
          unlocked: true,
          count: count,
          mounted: updatedItems.length,
          notified: needNotify,
        };
      }

      virtualizer.__agyUnlocked = false;
      if (virtualizer.__agyOrigGetSize) {
        virtualizer.getSize = virtualizer.__agyOrigGetSize;
      }
      if (virtualizer.__agyOrigGetScrollOffset) {
        virtualizer.getScrollOffset = virtualizer.__agyOrigGetScrollOffset;
      }
      virtualizer.__agyMethodsPatched = false;
      virtualizer.maybeNotify();
      return { found: true, unlocked: false, notified: true };`;

const REPLACEMENT_MW_SYNC_BODY = `      var flatItems = null;
      function scanHooks(fiber) {
        var cur = fiber;
        var depth = 0;
        while (cur && depth < 48) {
          var pProps = cur.memoizedProps;
          if (
            !flatItems &&
            pProps &&
            Array.isArray(pProps.items) &&
            pProps.items.length > 0 &&
            pProps.items[0] &&
            typeof pProps.items[0] === 'object'
          ) {
            flatItems = pProps.items;
          }
          var hook = cur.memoizedState;
          var steps = 0;
          while (hook && steps < 64) {
            var val = hook.memoizedState;
            if (isVirtualizerInstance(val)) return val;
            if (Array.isArray(val) && isVirtualizerInstance(val[0])) return val[0];
            if (val && typeof val === 'object' && val.current && isVirtualizerInstance(val.current)) {
              return val.current;
            }
            hook = hook.next;
            steps += 1;
          }
          cur = cur.return;
          depth += 1;
        }
        return null;
      }

      function scanAncestorFlatItems(fiber) {
        var cur = fiber;
        var depth = 0;
        while (cur && depth < 160) {
          var pProps = cur.memoizedProps;
          if (
            pProps &&
            Array.isArray(pProps.items) &&
            pProps.items.length > 0 &&
            pProps.items[0] &&
            typeof pProps.items[0] === 'object'
          ) {
            return pProps.items;
          }
          cur = cur.return;
          depth += 1;
        }
        return null;
      }

      var matchedFiber = null;
      for (var p = 0; p < probes.length && !virtualizer; p += 1) {
        var el = probes[p];
        if (!el) continue;
        var keys = Object.keys(el);
        for (var k = 0; k < keys.length; k += 1) {
          var key = keys[k];
          if (key.indexOf('__reactFiber$') === 0 || key.indexOf('__reactInternalInstance$') === 0) {
            var fiber = el[key];
            if (!fiber || (visited && visited.has(fiber))) continue;
            if (visited) visited.add(fiber);
            virtualizer = scanHooks(fiber);
            if (virtualizer) {
              matchedFiber = fiber;
              break;
            }
          }
        }
      }

      if (!virtualizer) return { found: false, unlocked: false };
      if (!flatItems && matchedFiber) {
        flatItems = scanAncestorFlatItems(matchedFiber);
      }
      if (flatItems) {
        virtualizer.__agyFlatItems = flatItems;
      }

      if (!virtualizer.__agyOrigGetSize) {
        virtualizer.__agyOrigGetSize = virtualizer.getSize;
      }
      if (!virtualizer.__agyOrigGetScrollOffset && typeof virtualizer.getScrollOffset === 'function') {
        virtualizer.__agyOrigGetScrollOffset = virtualizer.getScrollOffset;
      }
      if (!virtualizer.__agyOrigCalculateRange && typeof virtualizer.calculateRange === 'function') {
        virtualizer.__agyOrigCalculateRange = virtualizer.calculateRange;
      }

      var BASE_UNLOCK_CAP = 750;
      var HARD_UNLOCK_CAP = 2600;
      var UUID_TEST_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

      if (enableUnlock) {
        var count =
          virtualizer.options && typeof virtualizer.options.count === 'number'
            ? virtualizer.options.count
            : 0;
        var normForcePid =
          typeof forceProjectId === 'string' && UUID_TEST_RE.test(forceProjectId.trim())
            ? forceProjectId.trim().toLowerCase()
            : '';

        var activeFlat = flatItems || virtualizer.__agyFlatItems || null;
        var lastProjDomainIdx = -1;
        var forcedTargetIdx = -1;
        var standaloneHeaderSeen = false;
        if (Array.isArray(activeFlat) && activeFlat.length > 0) {
          var scanLim = Math.min(activeFlat.length, HARD_UNLOCK_CAP);
          for (var fi = 0; fi < scanLim; fi += 1) {
            var fit = activeFlat[fi];
            if (!fit || typeof fit !== 'object') continue;
            var rawFitId = String(fit.id || '').trim();
            var lowFitId = rawFitId.toLowerCase();
            var rawOwner = String(fit.folderId || fit.groupId || fit.projectId || fit.sectionId || '').trim();
            var lowOwner = rawOwner.toLowerCase();
            if (
              lowFitId === 'standalone' ||
              lowFitId === 'section-standalone' ||
              lowFitId === 'header-standalone'
            ) {
              standaloneHeaderSeen = true;
              if (fi > lastProjDomainIdx) lastProjDomainIdx = fi;
            } else if (!standaloneHeaderSeen) {
              lastProjDomainIdx = fi;
            } else if (
              UUID_TEST_RE.test(lowOwner) ||
              (fit.type === 'header' && lowFitId !== 'all' && lowFitId.indexOf('standalone') === -1)
            ) {
              lastProjDomainIdx = fi;
            }
            if (
              normForcePid &&
              (lowFitId.indexOf(normForcePid) !== -1 || lowOwner === normForcePid)
            ) {
              forcedTargetIdx = Math.max(forcedTargetIdx, fi + 100);
            }
          }
        }

        var prevTargetCap = Number(virtualizer.__agyTargetCount) || 0;
        if (
          count > BASE_UNLOCK_CAP &&
          sidebarEl &&
          sidebarEl.scrollHeight > sidebarEl.clientHeight + 24 &&
          sidebarEl.scrollTop + sidebarEl.clientHeight >= sidebarEl.scrollHeight - 180
        ) {
          var baseForStep = Math.max(BASE_UNLOCK_CAP, prevTargetCap);
          if (baseForStep < count && baseForStep < HARD_UNLOCK_CAP) {
            virtualizer.__agyScrollCap = Math.min(count, HARD_UNLOCK_CAP, baseForStep + 400);
          }
        }
        if (forcedTargetIdx > (Number(virtualizer.__agyForcedCap) || 0)) {
          virtualizer.__agyForcedCap = forcedTargetIdx;
        }

        var requiredCount = Math.max(
          BASE_UNLOCK_CAP,
          lastProjDomainIdx + 120,
          forcedTargetIdx,
          Number(virtualizer.__agyScrollCap) || 0,
          Number(virtualizer.__agyForcedCap) || 0
        );
        var targetCount = count <= 0 ? 0 : Math.min(count, Math.min(HARD_UNLOCK_CAP, requiredCount));
        virtualizer.__agyTargetCount = targetCount;

        if (!virtualizer.__agyMethodsPatched) {
          virtualizer.__agyMethodsPatched = true;
          virtualizer.getSize = function () {
            if (!this.options || this.options.enabled === false) return 0;
            if (this.__agyUnlocked) {
              var tot = typeof this.options.count === 'number' ? this.options.count : 0;
              var cap =
                typeof this.__agyTargetCount === 'number' && this.__agyTargetCount > 0
                  ? Math.min(tot, this.__agyTargetCount)
                  : Math.min(tot, BASE_UNLOCK_CAP);
              if (cap >= tot) return 10000000;
              if (cap > 0 && typeof this.getMeasurements === 'function') {
                try {
                  var ms = this.getMeasurements();
                  var endItem = ms && ms[cap - 1];
                  if (endItem && typeof endItem.end === 'number' && endItem.end > 0) {
                    return endItem.end + 32;
                  }
                } catch (_) {}
              }
              return Math.max(4000, cap * 36);
            }
            return this.__agyOrigGetSize.call(this);
          };
          if (virtualizer.__agyOrigGetScrollOffset) {
            virtualizer.getScrollOffset = function () {
              if (this.__agyUnlocked && this.options && this.options.enabled !== false) return 0;
              return this.__agyOrigGetScrollOffset.call(this);
            };
          }
          if (virtualizer.__agyOrigCalculateRange) {
            virtualizer.calculateRange = function () {
              var origRange = this.__agyOrigCalculateRange.call(this);
              if (this.__agyUnlocked && this.options && this.options.enabled !== false) {
                var tot = typeof this.options.count === 'number' ? this.options.count : 0;
                var cap =
                  typeof this.__agyTargetCount === 'number' && this.__agyTargetCount > 0
                    ? Math.min(tot, this.__agyTargetCount)
                    : Math.min(tot, BASE_UNLOCK_CAP);
                if (cap > 0) {
                  var wantEnd = cap - 1;
                  if (!origRange || origRange.startIndex !== 0 || origRange.endIndex !== wantEnd) {
                    var fixedRange = {
                      startIndex: 0,
                      endIndex: wantEnd,
                    };
                    this.range = fixedRange;
                    return fixedRange;
                  }
                }
              }
              return origRange;
            };
          }
        }

        // 必须在调用 getVirtualItems() 之前采样真实 DOM 已挂载数并触发通知，避免 getVirtualItems() 预先改写 range 导致漏通知 React
        var domMountedBefore = resolvedCanvas
          ? resolvedCanvas.querySelectorAll('[data-index]').length
          : 0;
        var prevUnlocked = Boolean(virtualizer.__agyUnlocked);
        virtualizer.__agyUnlocked = true;
        var needNotify =
          !prevUnlocked ||
          Boolean(normForcePid) ||
          (targetCount > 0 && domMountedBefore < targetCount) ||
          targetCount > prevTargetCap;

        if (needNotify) {
          if (virtualizer.prevRange && typeof virtualizer.prevRange === 'object') {
            try {
              virtualizer.prevRange = { startIndex: -1, endIndex: -1 };
            } catch (_) {}
          }
          virtualizer.maybeNotify();
          if (
            domMountedBefore < targetCount &&
            virtualizer.options &&
            typeof virtualizer.options.onChange === 'function'
          ) {
            try {
              virtualizer.options.onChange(virtualizer, false);
            } catch (_) {}
          }
        }
        var updatedItems = virtualizer.getVirtualItems() || [];
        return {
          found: true,
          unlocked: true,
          count: count,
          targetCount: targetCount,
          domMountedBefore: domMountedBefore,
          mounted: updatedItems.length,
          cappedLargeList: count > targetCount,
          notified: needNotify,
        };
      }

      virtualizer.__agyUnlocked = false;
      virtualizer.__agyTargetCount = 0;
      virtualizer.__agyScrollCap = 0;
      virtualizer.__agyForcedCap = 0;
      if (virtualizer.__agyOrigGetSize) {
        virtualizer.getSize = virtualizer.__agyOrigGetSize;
      }
      if (virtualizer.__agyOrigGetScrollOffset) {
        virtualizer.getScrollOffset = virtualizer.__agyOrigGetScrollOffset;
      }
      if (virtualizer.__agyOrigCalculateRange) {
        virtualizer.calculateRange = virtualizer.__agyOrigCalculateRange;
      }
      virtualizer.__agyMethodsPatched = false;
      virtualizer.maybeNotify();
      return { found: true, unlocked: false, notified: true };`;

const TARGET_INSPECT_SECTION_ID = `    const dropId = el.getAttribute('data-sidebar-section-drop-id');
    const rowSectionId = el.getAttribute('data-sidebar-section-id');`;

const REPLACEMENT_INSPECT_SECTION_ID = `    const dropId = el.getAttribute('data-sidebar-section-drop-id');
    let rowSectionId = el.getAttribute('data-sidebar-section-id');
    if (rowSectionId === null && typeof el.querySelector === 'function') {
      const nestedSecNode = el.querySelector('[data-sidebar-section-id]');
      if (nestedSecNode) {
        rowSectionId = nestedSecNode.getAttribute('data-sidebar-section-id');
      }
    }`;

const TARGET_POINTER_MOVE_THRESHOLD = `      if (!dragCtx.active) {
        const dist = Math.hypot(e.clientX - dragCtx.startX, e.clientY - dragCtx.startY);
        if (dist < DRAG_THRESHOLD_PX) return;`;

const REPLACEMENT_POINTER_MOVE_THRESHOLD = `      if (!dragCtx.active) {
        const dist = Math.hypot(e.clientX - dragCtx.startX, e.clientY - dragCtx.startY);
        const effectiveThreshold = dragCtx.directProjectDrag ? Math.max(DRAG_THRESHOLD_PX, 9) : DRAG_THRESHOLD_PX;
        if (dist < effectiveThreshold) return;`;

const TARGET_SCROLL_HANDLER = `      sidebarScrollHandler = () => {
        hideQuickPill();
        if (menuState) {
          const delta = Math.abs(sidebarEl.scrollTop - (Number(menuState.openedScrollTop) || 0));
          if (delta >= 2) {
            closePopupMenu();
          }
        }
      };`;

const REPLACEMENT_SCROLL_HANDLER = `      sidebarScrollHandler = () => {
        hideQuickPill();
        if (menuState) {
          const delta = Math.abs(sidebarEl.scrollTop - (Number(menuState.openedScrollTop) || 0));
          if (delta >= 2) {
            closePopupMenu();
          }
        }
        if (
          state.enabled &&
          !state.destroyed &&
          !state.officialFilterBypassed &&
          sidebarEl.scrollHeight > sidebarEl.clientHeight + 24 &&
          sidebarEl.scrollTop + sidebarEl.clientHeight >= sidebarEl.scrollHeight - 180
        ) {
          maybeTriggerVirtualizerUnlock(
            state.lastStats && typeof state.lastStats.mountedProjectCount === 'number'
              ? state.lastStats.mountedProjectCount
              : 0
          );
        }
      };`;

const TARGET_TOGGLE_ALL_PROJECTS = `    function toggleAllProjects(forceCollapsed) {
      const headers = collectSidebarProjectHeaders();
      if (headers.length === 0) {
        return { ok: true, collapsed: Boolean(forceCollapsed), toggledCount: 0, totalProjects: 0 };
      }`;

const REPLACEMENT_TOGGLE_ALL_PROJECTS = `    const MAIN_HEADER_DEADLOCK_HEAL_KEY = 'agy_l3_healed_main_header_deadlock_v1';
    let lastMainHeaderAutoExpandAttemptMs = 0;
    let mainHeaderAutoExpandAttempts = 0;

    function isMainProjectsCollapsedInStorage() {
      const raw = readOfficialStorageValue('sidebar_collapsed_section_headers');
      if (raw === null || raw === undefined || raw === '') return false;
      let parsed = raw;
      if (typeof parsed === 'string') {
        const trimmed = parsed.trim();
        if (!trimmed) return false;
        try {
          parsed = JSON.parse(trimmed);
          if (typeof parsed === 'string') {
            parsed = JSON.parse(parsed);
          }
        } catch (_) {
          return trimmed.indexOf('main-section-header') !== -1 || trimmed.indexOf('section-projects') !== -1;
        }
      }
      if (Array.isArray(parsed)) {
        for (let i = 0; i < parsed.length; i += 1) {
          const item = String(parsed[i] || '').trim();
          if (item === 'main-section-header' || item === 'section-projects') return true;
        }
      }
      return false;
    }

    function probeNativeMainProjectsHeader(sidebarEl, canvas) {
      const sb = sidebarEl || findMainSidebarContainer();
      const scope = canvas || resolveSidebarCanvas(sb) || sb;
      let hostEl = null;
      let sectionHdrEl = null;
      let toggleBtn = null;
      if (scope && typeof scope.querySelector === 'function') {
        hostEl = scope.querySelector(
          '[data-sidebar-section-drop-id="main-section-header"], [data-sidebar-section-drop-id="section-projects"]'
        );
        sectionHdrEl =
          (hostEl &&
            typeof hostEl.querySelector === 'function' &&
            hostEl.querySelector(
              '[data-testid="section-header"][data-section-id="main-section-header"], [data-testid="section-header"][data-section-id="section-projects"], [data-testid="section-header"], [data-testid="projects-section-header"]'
            )) ||
          scope.querySelector(
            '[data-testid="section-header"][data-section-id="main-section-header"], [data-testid="section-header"][data-section-id="section-projects"], [data-testid="projects-section-header"]'
          );
        const btnRoot = sectionHdrEl || hostEl;
        if (btnRoot && typeof btnRoot.querySelector === 'function') {
          toggleBtn =
            btnRoot.querySelector('h2 > button[aria-expanded], h2 button[type="button"][aria-expanded], h2 button') ||
            btnRoot.querySelector('button[aria-expanded]');
        }
      }

      let domCollapsed = null;
      if (hostEl && hostEl.getAttribute('data-sidebar-section-collapsed') === 'true') {
        domCollapsed = true;
      } else if (sectionHdrEl && sectionHdrEl.getAttribute('data-collapsed') === 'true') {
        domCollapsed = true;
      } else if (sectionHdrEl && sectionHdrEl.getAttribute('data-collapsed') === 'false') {
        domCollapsed = false;
      }
      if (toggleBtn) {
        const ariaExp = toggleBtn.getAttribute('aria-expanded');
        if (ariaExp === 'false') domCollapsed = true;
        else if (ariaExp === 'true' && domCollapsed === null) domCollapsed = false;
      }

      const storageCollapsed = isMainProjectsCollapsedInStorage();
      const collapsed = domCollapsed !== null ? domCollapsed : storageCollapsed;
      return {
        found: Boolean(hostEl || sectionHdrEl || toggleBtn),
        hostEl,
        sectionHdrEl,
        toggleBtn,
        domCollapsed,
        storageCollapsed,
        collapsed: Boolean(collapsed),
      };
    }

    function isKeepNativeCollapseDisabledByStudio() {
      const studioPrefs =
        (typeof window !== 'undefined' && window.__AGY_STUDIO_LAYER_PREFS__) ||
        (typeof globalThis !== 'undefined' && globalThis.__AGY_STUDIO_LAYER_PREFS__) ||
        null;
      return Boolean(studioPrefs && studioPrefs.l3 && studioPrefs.l3.keepNativeCollapse === false);
    }

    function hasPendingMainHeaderDeadlockHeal(hasProjectsHeaderFlag) {
      try {
        if (window.localStorage.getItem(MAIN_HEADER_DEADLOCK_HEAL_KEY) === '1') {
          return false;
        }
      } catch (_) {
        return false;
      }
      return Boolean(
        hasProjectsHeaderFlag ||
          (Array.isArray(state.knownProjects) && state.knownProjects.length > 0) ||
          (state.config && Array.isArray(state.config.sections) && state.config.sections.length > 0)
      );
    }

    function markMainHeaderDeadlockHealed() {
      try {
        window.localStorage.setItem(MAIN_HEADER_DEADLOCK_HEAL_KEY, '1');
      } catch (_) {}
    }

    function scheduleAutoExpandMainProjectsHeader(reason) {
      if (state.destroyed || !state.enabled) return false;
      if (mainHeaderAutoExpandAttempts >= 4) return false;
      const now = Date.now();
      if (now - lastMainHeaderAutoExpandAttemptMs < 350) return false;
      lastMainHeaderAutoExpandAttemptMs = now;
      mainHeaderAutoExpandAttempts += 1;
      window.setTimeout(() => {
        if (state.destroyed || !state.enabled) return;
        const sbNow = findMainSidebarContainer();
        const cvNow = resolveSidebarCanvas(sbNow);
        const probeNow = probeNativeMainProjectsHeader(sbNow, cvNow);
        if (!probeNow.collapsed) {
          markMainHeaderDeadlockHealed();
          scheduleRender({ immediate: true });
          return;
        }
        if (probeNow.toggleBtn) {
          try {
            probeNow.toggleBtn.click();
            if (reason === 'deadlock-heal') {
              markMainHeaderDeadlockHealed();
            }
          } catch (_) {}
          window.setTimeout(() => {
            if (state.destroyed) return;
            runInMainWorld(mwSyncVirtualizer, [true])
              .catch(() => {})
              .then(() => {
                if (!state.destroyed) scheduleRender({ immediate: true });
              });
          }, 24);
        }
      }, 0);
      return true;
    }

    function toggleAllProjects(forceCollapsed) {
      const sbForMain = findMainSidebarContainer();
      const cvForMain = resolveSidebarCanvas(sbForMain);
      const mainProbe = probeNativeMainProjectsHeader(sbForMain, cvForMain);
      if (mainProbe.collapsed && forceCollapsed !== true && mainProbe.toggleBtn) {
        try {
          mainProbe.toggleBtn.click();
          markMainHeaderDeadlockHealed();
        } catch (_) {}
        if (forceCollapsed === false) {
          window.setTimeout(() => {
            if (state.destroyed) return;
            runInMainWorld(mwSyncVirtualizer, [true])
              .catch(() => {})
              .then(() => {
                if (state.destroyed) return;
                const hdrs = collectSidebarProjectHeaders();
                for (let i = 0; i < hdrs.length; i += 1) {
                  if (hdrs[i].getAttribute('aria-expanded') !== 'true') {
                    try {
                      hdrs[i].click();
                    } catch (_) {}
                  }
                }
                scheduleRender({ immediate: true });
              });
          }, 36);
        } else {
          scheduleRender({ immediate: true });
        }
        return { ok: true, collapsed: false, toggledCount: 1, totalProjects: state.knownProjects.length || 1 };
      }
      const headers = collectSidebarProjectHeaders();
      if (headers.length === 0) {
        return { ok: true, collapsed: Boolean(forceCollapsed), toggledCount: 0, totalProjects: 0 };
      }`;

const TARGET_ACTIVATE_FALLBACK = `    function activateProjectFromFallback(projectId) {
      const sidebarEl = findMainSidebarContainer();
      if (sidebarEl) {
        const nativeWrapper = sidebarEl.querySelector(\`[data-sidebar-section-drop-id="\${projectId}"]\`);
        const nativeBtn = nativeWrapper ? nativeWrapper.querySelector('button[data-testid="project-header"]') : null;
        if (nativeBtn) {
          nativeBtn.click();
          return;
        }
      }
      runInMainWorld(mwSyncVirtualizer, [true]).then(() => {
        window.setTimeout(() => {
          if (state.destroyed) return;
          const sb = findMainSidebarContainer();
          const nw = sb ? sb.querySelector(\`[data-sidebar-section-drop-id="\${projectId}"]\`) : null;
          const nb = nw ? nw.querySelector('button[data-testid="project-header"]') : null;
          if (nb) {
            if (nb.getAttribute('aria-expanded') !== 'true') {
              nb.click();
            }
            scheduleRender();
            return;
          }
          runInMainWorld(mwNavigateToNewProjectChat, [projectId]);
          scheduleRender();
        }, 32);
      });
    }`;

const REPLACEMENT_ACTIVATE_FALLBACK = `    function findMountedNativeProjectHeaderBtn(sidebarEl, projectId) {
      if (!sidebarEl || !projectId) return null;
      const pid = normalizeUuid(projectId) || String(projectId).trim().toLowerCase();
      const exactWrap =
        sidebarEl.querySelector(\`[data-sidebar-section-drop-id="\${projectId}"]\`) ||
        (pid !== projectId ? sidebarEl.querySelector(\`[data-sidebar-section-drop-id="\${pid}"]\`) : null);
      if (exactWrap) {
        const btn = exactWrap.querySelector('button[data-testid="project-header"], [data-testid="project-header"]');
        if (btn) return btn;
      }
      const dropWraps = sidebarEl.querySelectorAll('[data-sidebar-section-drop-id]');
      for (let i = 0; i < dropWraps.length; i += 1) {
        const w = dropWraps[i];
        if (normalizeUuid(w.getAttribute('data-sidebar-section-drop-id') || '') === pid) {
          const btn = w.querySelector('button[data-testid="project-header"], [data-testid="project-header"]');
          if (btn) return btn;
        }
      }
      const projLinks = sidebarEl.querySelectorAll('a[href*="?project="]');
      for (let i = 0; i < projLinks.length; i += 1) {
        const href = projLinks[i].getAttribute('href') || '';
        if (href.toLowerCase().indexOf(pid) !== -1) {
          const host = projLinks[i].closest('[data-index], [data-sidebar-section-drop-id]');
          const btn = host
            ? host.querySelector('button[data-testid="project-header"], [data-testid="project-header"]')
            : null;
          if (btn) return btn;
        }
      }
      return null;
    }

    function activateProjectFromFallback(projectId) {
      const sidebarEl = findMainSidebarContainer();
      const immediateBtn = findMountedNativeProjectHeaderBtn(sidebarEl, projectId);
      if (immediateBtn) {
        immediateBtn.click();
        scheduleRender();
        return;
      }
      const mainProbe = probeNativeMainProjectsHeader(sidebarEl, null);
      if (mainProbe.collapsed && mainProbe.toggleBtn) {
        try {
          mainProbe.toggleBtn.click();
          markMainHeaderDeadlockHealed();
        } catch (_) {}
      }
      const retryDelays = [16, 48, 110, 220];
      const probeWave = (waveIdx) => {
        window.setTimeout(() => {
          if (state.destroyed) return;
          const sb = findMainSidebarContainer();
          const nb = findMountedNativeProjectHeaderBtn(sb, projectId);
          if (nb) {
            if (nb.getAttribute('aria-expanded') !== 'true') {
              nb.click();
            }
            scheduleRender();
            return;
          }
          if (waveIdx + 1 < retryDelays.length) {
            if (waveIdx === 1) {
              runInMainWorld(mwSyncVirtualizer, [true, projectId]);
            }
            probeWave(waveIdx + 1);
            return;
          }
          runInMainWorld(mwNavigateToNewProjectChat, [projectId]);
          scheduleRender();
        }, retryDelays[waveIdx]);
      };
      runInMainWorld(mwSyncVirtualizer, [true, projectId]).then(() => {
        if (state.destroyed) return;
        const sb = findMainSidebarContainer();
        const nb = findMountedNativeProjectHeaderBtn(sb, projectId);
        if (nb) {
          if (nb.getAttribute('aria-expanded') !== 'true') {
            nb.click();
          }
          scheduleRender();
          return;
        }
        probeWave(0);
      });
    }`;

const TARGET_QUICK_STATS_BYPASS = `        nonProjectViewBypassed: Boolean(extraFlags && extraFlags.nonProjectViewBypassed),`;
const REPLACEMENT_QUICK_STATS_BYPASS = `        nonProjectViewBypassed: Boolean(extraFlags && extraFlags.nonProjectViewBypassed),
        nativeMainHeaderCollapsedBypassed: Boolean(extraFlags && extraFlags.nativeMainHeaderCollapsedBypassed),`;

const TARGET_MAYBE_TRIGGER = `      const missingKnown = state.knownProjects.length > 0 && mountedHeaderCount < state.knownProjects.length;`;
const REPLACEMENT_MAYBE_TRIGGER = `      const hasUnmountedFallbacks = Boolean(state.lastStats && state.lastStats.fallbackProjectCount > 0);
      const missingKnown =
        hasUnmountedFallbacks || (state.knownProjects.length > 0 && mountedHeaderCount < state.knownProjects.length);`;

const TARGET_RENDER_MAIN_COLLAPSE_BYPASS = `          state.lastStats = buildQuickStats(sidebarEl, canvas, theme, urlActiveProjectId, [], {
            nonProjectViewBypassed: true,
          });
          return state.lastStats;
        }

        setAttrIfDiff(sidebarEl, 'data-agy-sec-active', '1');`;

const REPLACEMENT_RENDER_MAIN_COLLAPSE_BYPASS = `          state.lastStats = buildQuickStats(sidebarEl, canvas, theme, urlActiveProjectId, [], {
            nonProjectViewBypassed: true,
          });
          return state.lastStats;
        }

        // 顶层原生「项目」(main-section-header) 折叠态检测：
        // 1) 若命中历史折叠死锁或 Studio 显式设置 keepNativeCollapse === false，异步自动点击主标题解锁恢复真实项目树；
        // 2) 在主标题折叠期间绝不渲染自定义分区头与 .agy-sec-fallback-row 假项目卡片，杜绝“看着像展开、点击却打不开对话”的视觉死锁。
        if (mountedProjectHeadersMap.size > 0 || projectRowCount > 0) {
          mainHeaderAutoExpandAttempts = 0;
          markMainHeaderDeadlockHealed();
        } else {
          const mainHeaderProbe = probeNativeMainProjectsHeader(sidebarEl, canvas);
          if (mainHeaderProbe.collapsed) {
            const forceUncollapseByPrefs = isKeepNativeCollapseDisabledByStudio();
            const needDeadlockHeal = !forceUncollapseByPrefs && hasPendingMainHeaderDeadlockHeal(hasProjectsHeader);
            if ((forceUncollapseByPrefs || needDeadlockHeal) && mainHeaderProbe.toggleBtn) {
              scheduleAutoExpandMainProjectsHeader(forceUncollapseByPrefs ? 'studio-prefs' : 'deadlock-heal');
            }
            const wasActiveBeforeMainCollapse = sidebarEl.getAttribute('data-agy-sec-active') === '1';
            hideQuickPill();
            clearLayoutEffects(sidebarEl, canvas, false);
            removeProjectFoldBadgesFromCanvas(canvas);
            setAttrIfDiff(sidebarEl, 'data-agy-sec-theme', theme);
            if (typeof THEME_VARIANT_ATTR !== 'undefined' && typeof themeVariant !== 'undefined') {
              setAttrIfDiff(sidebarEl, THEME_VARIANT_ATTR, themeVariant);
            }
            syncToolbar(sidebarEl, canvas, true, false);
            if (typeof syncConversationRowStatusFx === 'function') {
              syncConversationRowStatusFx(sidebarEl, canvas, bridgeSnap, inspectedList);
            }
            state.lastVirtualizerSyncMs = 0;
            if (wasActiveBeforeMainCollapse) {
              runInMainWorld(mwSyncVirtualizer, [false]);
            }

            state.renderCount += 1;
            const elapsedMainCollapsed =
              (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startTime;
            state.lastRenderDurationMs = Math.round(elapsedMainCollapsed * 100) / 100;
            state.lastStats = buildQuickStats(sidebarEl, canvas, theme, urlActiveProjectId, [], {
              nativeMainHeaderCollapsedBypassed: true,
            });
            return state.lastStats;
          }
        }

        setAttrIfDiff(sidebarEl, 'data-agy-sec-active', '1');`;

export function transformL3VirtualizerExpandFix(rawSrc) {
  if (rawSrc.includes(L3_VIRTUALIZER_FIX_SENTINEL)) {
    return { changed: false, tags: ['already-present'], code: rawSrc };
  }

  let next = rawSrc;
  const applied = [];

  if (!next.includes("'sidebar_collapsed_section_headers'")) {
    const storageKeysBlockRe = /(const OFFICIAL_FILTER_STORAGE_KEYS = \[[\s\S]*?)(\n  \];)/;
    if (next.includes(TARGET_STORAGE_KEYS)) {
      next = replaceExactOnce(
        next,
        TARGET_STORAGE_KEYS,
        REPLACEMENT_STORAGE_KEYS,
        'official-storage-keys-collapsed-headers'
      );
      applied.push('watch-collapsed-section-headers');
    } else if (storageKeysBlockRe.test(next)) {
      next = next.replace(
        storageKeysBlockRe,
        `$1\n    'sidebar_collapsed_section_headers',\n    'sidebar_collapsed_sections',$2`
      );
      applied.push('watch-collapsed-section-headers');
    }
  }

  next = replaceExactOnce(next, TARGET_MW_SYNC_HEAD, REPLACEMENT_MW_SYNC_HEAD, 'mwSyncVirtualizer-head');
  next = replaceExactOnce(next, TARGET_MW_SYNC_BODY, REPLACEMENT_MW_SYNC_BODY, 'mwSyncVirtualizer-smart-quota');
  applied.push('smart-virtualizer-quota');

  if (next.includes(TARGET_INSPECT_SECTION_ID)) {
    next = replaceExactOnce(
      next,
      TARGET_INSPECT_SECTION_ID,
      REPLACEMENT_INSPECT_SECTION_ID,
      'inspectCanvasChild-nested-section-id'
    );
    applied.push('nested-section-id-compat');
  }

  if (next.includes(TARGET_POINTER_MOVE_THRESHOLD)) {
    next = replaceExactOnce(
      next,
      TARGET_POINTER_MOVE_THRESHOLD,
      REPLACEMENT_POINTER_MOVE_THRESHOLD,
      'direct-project-drag-threshold-9px'
    );
    applied.push('trackpad-click-guard');
  }

  if (next.includes(TARGET_SCROLL_HANDLER)) {
    next = replaceExactOnce(next, TARGET_SCROLL_HANDLER, REPLACEMENT_SCROLL_HANDLER, 'sidebar-scroll-progressive-cap');
    applied.push('progressive-scroll-cap');
  }

  next = replaceExactOnce(
    next,
    TARGET_TOGGLE_ALL_PROJECTS,
    REPLACEMENT_TOGGLE_ALL_PROJECTS,
    'main-header-probe-and-toggleAllProjects'
  );
  next = replaceExactOnce(
    next,
    TARGET_RENDER_MAIN_COLLAPSE_BYPASS,
    REPLACEMENT_RENDER_MAIN_COLLAPSE_BYPASS,
    'renderNow-main-header-collapse-deadlock-fix'
  );
  applied.push('main-header-collapse-deadlock-fix');

  if (next.includes(TARGET_QUICK_STATS_BYPASS)) {
    next = replaceExactOnce(
      next,
      TARGET_QUICK_STATS_BYPASS,
      REPLACEMENT_QUICK_STATS_BYPASS,
      'buildQuickStats-main-header-collapsed-flag'
    );
  }

  if (next.includes(TARGET_ACTIVATE_FALLBACK)) {
    next = replaceExactOnce(
      next,
      TARGET_ACTIVATE_FALLBACK,
      REPLACEMENT_ACTIVATE_FALLBACK,
      'activateProjectFromFallback-multiwave'
    );
    applied.push('fallback-multiwave-expand');
  }

  if (next.includes(TARGET_MAYBE_TRIGGER)) {
    next = replaceExactOnce(
      next,
      TARGET_MAYBE_TRIGGER,
      REPLACEMENT_MAYBE_TRIGGER,
      'maybeTriggerVirtualizerUnlock-fallbacks'
    );
    applied.push('fallback-aware-unlock');
  }

  return {
    changed: next !== rawSrc,
    tags: applied,
    code: next,
  };
}

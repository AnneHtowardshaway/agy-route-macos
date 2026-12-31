/**
 * L3 左侧边栏「项目对话默认展示 20 条 + 展示更多 / 收起」跨版本 Overlay 补丁模块 (V2)
 *
 * 功能要点：
 * 1. 默认每项目展示 20 条对话（expandAllProjectConvos=false 时自动解锁原生 6 条上限并保留备份，关闭 L3 时无损还原）；
 * 2. 超过 20 条时注入 .agy-sec-convo-more-row（「展示更多（还有 N 条）」每次 +20，展开后提供「收起」/「收起至 20 条」）；
 * 3. 使用独立属性 data-agy-sec-convo-paged="1" 隐藏超页行并暂停隐藏行呼吸动画，不影响折叠状态计数与排序记录；
 * 4. 选中超页会话（含 URL /c/<cid>）自动展开至覆盖页，手动收起后不反弹；
 * 5. 动态按真实跨度重排超 97 条展开项目的分区 CSS order，避免 PROJECT_ORDER_STEP=100 碰撞；
 * 6. 补齐 L1 中文汉化按钮文本（显示更多 / 展开更多 / 查看全部 N 项 / Show N more / 显示其余 N 条）与 chevron-down 图标；
 * 7. 仅在项目实际挂载超过 6 条后隐藏原生冗余分页按钮，避免误点原生收起回退到 6 条；
 * 8. 保留 expandAllProjectConvos=true 语义为「单项目直接展开全部（取消默认 20 条分页）」，并同步更新 Studio UI 文案。
 */

export const L3_PROJECT_CONVO_PAGINATION_SENTINEL = 'AGY_L3_PROJECT_CONVO_PAGINATION_V2';
const L3_PROJECT_CONVO_PAGINATION_V1_SENTINEL = 'AGY_L3_PROJECT_CONVO_PAGINATION_V1';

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

function replaceExactOnceAny(src, variants, label) {
  for (const [anchor, replacement] of variants) {
    const firstIdx = src.indexOf(anchor);
    if (firstIdx === -1) continue;
    const secondIdx = src.indexOf(anchor, firstIdx + anchor.length);
    if (secondIdx !== -1) {
      const err = new Error(`锚点非唯一: ${label}`);
      err.code = 'ANCHOR_NOT_UNIQUE';
      throw err;
    }
    return src.slice(0, firstIdx) + replacement + src.slice(firstIdx + anchor.length);
  }
  const err = new Error(`未命中锚点: ${label}`);
  err.code = 'ANCHOR_NOT_FOUND';
  throw err;
}

const HUNK_CONSTANTS_TARGET = `  const PROJECT_ORDER_STEP = 100;
  const CLOUD_ROOT_ORDER = 500000;`;
const HUNK_CONSTANTS_REPL = `  const PROJECT_ORDER_STEP = 100;
  /* ${L3_PROJECT_CONVO_PAGINATION_SENTINEL} */
  const DEFAULT_PROJECT_CONVOS_LIMIT = 20;
  const PROJECT_CONVOS_PAGE_STEP = 20;
  const CLOUD_ROOT_ORDER = 500000;`;

const HUNK_SVG_TARGET = `    if (kind === 'chevron') {
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('stroke-width', '2.2');
      svg.setAttribute('class', 'agy-sec-chevron');
      addPath('m9 18 6-6-6-6');`;
const HUNK_SVG_REPL = `    if (kind === 'chevron') {
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('stroke-width', '2.2');
      svg.setAttribute('class', 'agy-sec-chevron');
      addPath('m9 18 6-6-6-6');
    } else if (kind === 'chevron-down') {
      svg.setAttribute('width', '12');
      svg.setAttribute('height', '12');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('stroke-width', '2.1');
      addPath('m6 9 6 6 6-6');`;

const HUNK_CSS_HIDE_TARGET = `\${MAIN_SIDEBAR_SELECTOR}[data-agy-sec-active="1"] [data-agy-sec-collapsed="1"] {
  display: none !important;
}`;
const HUNK_CSS_HIDE_REPL = `\${MAIN_SIDEBAR_SELECTOR}[data-agy-sec-active="1"] [data-agy-sec-collapsed="1"],
\${MAIN_SIDEBAR_SELECTOR}[data-agy-sec-active="1"] [data-agy-sec-convo-paged="1"] {
  display: none !important;
}`;

const HUNK_CSS_NESTED_TARGET = `.agy-sec-empty-dropzone[data-agy-sec-cloud-nested="1"],
.agy-sec-inline-editor[data-agy-sec-cloud-nested="1"] {
  margin-left: 10px !important;
  width: calc(100% - 10px) !important;
  box-sizing: border-box !important;
}`;
const HUNK_CSS_NESTED_REPL = `.agy-sec-empty-dropzone[data-agy-sec-cloud-nested="1"],
.agy-sec-inline-editor[data-agy-sec-cloud-nested="1"],
.agy-sec-convo-more-row[data-agy-sec-cloud-nested="1"] {
  margin-left: 10px !important;
  width: calc(100% - 10px) !important;
  box-sizing: border-box !important;
}`;

const HUNK_CSS_BTN_TARGET = `.agy-sec-fallback-link:hover {
  background-color: var(--sidebar-secondary, rgb(128 128 128 / 0.14));
  color: var(--foreground, inherit);
}`;
const HUNK_CSS_BTN_REPL = `.agy-sec-fallback-link:hover {
  background-color: var(--sidebar-secondary, rgb(128 128 128 / 0.14));
  color: var(--foreground, inherit);
}

/* 项目对话分页控制行（默认展示 20 条 + 展示更多 / 收起） */
.agy-sec-convo-more-row {
  width: 100%;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 1px 6px 2px 24px;
  box-sizing: border-box;
  font-family: var(--font-sans, system-ui, -apple-system, sans-serif);
}

.agy-sec-convo-more-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  max-width: 100%;
  padding: 0 8px;
  border: none;
  border-radius: 6px;
  background-color: transparent;
  color: var(--muted-foreground, #87888f);
  font-family: inherit;
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
  transition: background-color 0.12s ease, color 0.12s ease;
}

.agy-sec-convo-more-btn:hover,
.agy-sec-convo-more-btn:focus-visible {
  background-color: var(--sidebar-secondary, rgb(128 128 128 / 0.14));
  color: var(--foreground, inherit);
  outline: none;
}

.agy-sec-convo-more-btn svg {
  width: 12px;
  height: 12px;
  flex-shrink: 0;
  opacity: 0.85;
}

.agy-sec-convo-more-btn.agy-sec-convo-collapse-btn {
  margin-left: auto;
  padding: 0 6px;
  font-size: 11px;
  opacity: 0.82;
}

.agy-sec-convo-more-btn.agy-sec-convo-collapse-btn:hover,
.agy-sec-convo-more-btn.agy-sec-convo-collapse-btn:focus-visible {
  opacity: 1;
}`;

const HUNK_CSS_FOLD_PAUSE_TARGET = `[data-agy-sec-collapsed="1"] .agy-proj-fold-blocked-dot::after,
[data-agy-sec-collapsed="1"] .agy-proj-fold-dots > i,
[data-agy-sec-collapsed="1"] .agy-proj-fold-bg-dot,`;
const HUNK_CSS_FOLD_PAUSE_REPL = `[data-agy-sec-collapsed="1"] .agy-proj-fold-blocked-dot::after,
[data-agy-sec-collapsed="1"] .agy-proj-fold-dots > i,
[data-agy-sec-collapsed="1"] .agy-proj-fold-bg-dot,
[data-agy-sec-convo-paged="1"] .agy-proj-fold-blocked-dot::after,
[data-agy-sec-convo-paged="1"] .agy-proj-fold-dots > i,
[data-agy-sec-convo-paged="1"] .agy-proj-fold-bg-dot,`;

const HUNK_CSS_GLOW_PAUSE_TARGET = `[data-agy-sec-collapsed="1"] [data-agy-conv-fx="running"]::after,
[data-agy-sec-collapsed="1"][data-agy-conv-fx="running"]::after,`;
const HUNK_CSS_GLOW_PAUSE_REPL = `[data-agy-sec-collapsed="1"] [data-agy-conv-fx="running"]::after,
[data-agy-sec-collapsed="1"][data-agy-conv-fx="running"]::after,
[data-agy-sec-convo-paged="1"] [data-agy-conv-fx="running"]::after,
[data-agy-sec-convo-paged="1"][data-agy-conv-fx="running"]::after,`;

const HUNK_STATE_TARGET = `    let expandAllHasPendingBackup = null;
    let expandConvoBtnStatsMap = new WeakMap();`;
const HUNK_STATE_REPL = `    let expandAllHasPendingBackup = null;
    let expandConvoBtnStatsMap = new WeakMap();
    const projectConvoLimitByPid = new Map();
    const lastAutoRevealedSelectedCidByPid = new Map();`;

const HUNK_PREDICATE_TARGET = `    function isExpandAllProjectConvosEnabled() {
      const l3 = getStudioL3Prefs();
      return Boolean(l3 && l3.expandAllProjectConvos === true);
    }`;
const HUNK_PREDICATE_REPL = `    function isExpandAllProjectConvosEnabled() {
      const l3 = getStudioL3Prefs();
      return Boolean(l3 && l3.expandAllProjectConvos === true);
    }

    function isProjectConvoPaginationActive() {
      return Boolean(state.enabled && !state.officialFilterBypassed && !isExpandAllProjectConvosEnabled());
    }`;

const HUNK_CLEAR_TARGET = `            removeAttrIfPresent(child, 'data-agy-sec-collapsed');
            removeAttrIfPresent(child, 'data-agy-sec-current');`;
const HUNK_CLEAR_REPL = `            removeAttrIfPresent(child, 'data-agy-sec-collapsed');
            removeAttrIfPresent(child, 'data-agy-sec-convo-paged');
            removeAttrIfPresent(child, 'data-agy-sec-current');`;

const HUNK_HELPER_TARGET = `      if (opts.collapsed) setAttrIfDiff(zoneEl, 'data-agy-sec-collapsed', '1');
      else removeAttrIfPresent(zoneEl, 'data-agy-sec-collapsed');
    }`;
const HUNK_HELPER_REPL = `      if (opts.collapsed) setAttrIfDiff(zoneEl, 'data-agy-sec-collapsed', '1');
      else removeAttrIfPresent(zoneEl, 'data-agy-sec-collapsed');
    }

    function isNativePaginationAuxElement(el) {
      if (!el || el.nodeType !== 1 || el.getAttribute('data-agy-injected') === '1') return false;
      const buttons =
        typeof el.querySelectorAll === 'function' ? el.querySelectorAll('button, [role="button"]') : [];
      if (!buttons || buttons.length !== 1) return false;
      const btn = buttons[0];
      const tid = (btn.getAttribute('data-testid') || '').toLowerCase();
      if (
        tid.includes('show-more') ||
        tid.includes('see-all') ||
        tid.includes('show-less') ||
        tid.includes('expand-all-convos')
      ) {
        return true;
      }
      const txt = (btn.textContent || '').replace(/\\s+/g, ' ').trim();
      return NATIVE_CONVO_PAGING_BTN_RE.test(txt);
    }

    function syncProjectConvoMoreRow(canvas, existingMap, pid, orderVal, remaining, totalRows, curLimit, meta) {
      let rowEl = existingMap.get(pid);
      if (!rowEl) {
        rowEl = createInjectedEl('div', 'agy-sec-convo-more-row');
        rowEl.setAttribute('data-agy-sec-convo-more', pid);
        rowEl.setAttribute('data-agy-sec-no-drag', '1');
        rowEl.setAttribute('data-ag-localization-skip', 'true');
        canvas.appendChild(rowEl);
        existingMap.set(pid, rowEl);
      }
      const canExpand = remaining > 0;
      const canCollapse = curLimit > DEFAULT_PROJECT_CONVOS_LIMIT && totalRows > DEFAULT_PROJECT_CONVOS_LIMIT;
      let expandBtn = rowEl.querySelector('[data-agy-sec-convo-more-action="expand"]');
      if (canExpand) {
        if (!expandBtn) {
          expandBtn = document.createElement('button');
          expandBtn.type = 'button';
          expandBtn.className = 'agy-sec-convo-more-btn';
          expandBtn.setAttribute('data-agy-sec-convo-more-action', 'expand');
          expandBtn.setAttribute('data-agy-sec-no-drag', '1');
          expandBtn.setAttribute('data-ag-localization-skip', 'true');
          const icon = createSvgIcon('chevron-down');
          const labelSpan = document.createElement('span');
          labelSpan.className = 'agy-sec-convo-more-label';
          expandBtn.appendChild(icon);
          expandBtn.appendChild(labelSpan);
          expandBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const current = projectConvoLimitByPid.get(pid) || DEFAULT_PROJECT_CONVOS_LIMIT;
            projectConvoLimitByPid.set(pid, current + PROJECT_CONVOS_PAGE_STEP);
            scheduleRender({ immediate: true });
          });
          rowEl.appendChild(expandBtn);
        }
        const labelEl = expandBtn.querySelector('.agy-sec-convo-more-label');
        const nextText = \`展示更多（还有 \${remaining} 条）\`;
        if (labelEl && labelEl.textContent !== nextText) labelEl.textContent = nextText;
        const stepCount = Math.min(PROJECT_CONVOS_PAGE_STEP, remaining);
        const nextTitle = \`再展开 \${stepCount} 条（共 \${totalRows} 条）\`;
        setAttrIfDiff(expandBtn, 'title', nextTitle);
        setAttrIfDiff(expandBtn, 'aria-label', nextTitle);
      } else if (expandBtn) {
        expandBtn.remove();
      }
      let collapseBtn = rowEl.querySelector('[data-agy-sec-convo-more-action="collapse"]');
      if (canCollapse) {
        if (!collapseBtn) {
          collapseBtn = document.createElement('button');
          collapseBtn.type = 'button';
          collapseBtn.className = 'agy-sec-convo-more-btn agy-sec-convo-collapse-btn';
          collapseBtn.setAttribute('data-agy-sec-convo-more-action', 'collapse');
          collapseBtn.setAttribute('data-agy-sec-no-drag', '1');
          collapseBtn.setAttribute('data-ag-localization-skip', 'true');
          collapseBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            projectConvoLimitByPid.delete(pid);
            scheduleRender({ immediate: true });
          });
          rowEl.appendChild(collapseBtn);
        }
        const nextCollapseText = canExpand ? '收起' : \`收起至 \${DEFAULT_PROJECT_CONVOS_LIMIT} 条\`;
        if (collapseBtn.textContent !== nextCollapseText) collapseBtn.textContent = nextCollapseText;
        const nextCollapseTitle = \`收起至默认 \${DEFAULT_PROJECT_CONVOS_LIMIT} 条\`;
        setAttrIfDiff(collapseBtn, 'title', nextCollapseTitle);
        setAttrIfDiff(collapseBtn, 'aria-label', nextCollapseTitle);
      } else if (collapseBtn) {
        collapseBtn.remove();
      }
      setStylePropIfDiff(rowEl, 'order', String(orderVal));
      if (meta && meta.cloudNested) setAttrIfDiff(rowEl, 'data-agy-sec-cloud-nested', '1');
      else removeAttrIfPresent(rowEl, 'data-agy-sec-cloud-nested');
      if (meta && meta.collapsed) setAttrIfDiff(rowEl, 'data-agy-sec-collapsed', '1');
      else removeAttrIfPresent(rowEl, 'data-agy-sec-collapsed');
    }`;

const HUNK_RENDER_FLAG_TARGET = `      let shouldTryVirtualizer = false;
      let mountedHeadersForSync = 0;`;
const HUNK_RENDER_FLAG_REPL = `      let shouldTryVirtualizer = false;
      let mountedHeadersForSync = 0;
      let nativeMainHeaderCollapsedThisPass = false;`;

const HUNK_INJECTED_MAP_TARGET = `        const injectedHeaders = new Map();
        const injectedFallbacks = new Map();
        const injectedEmptyZones = new Map();

        const allChildren = canvas.children;
        for (let i = 0; i < allChildren.length; i += 1) {
          const child = allChildren[i];
          if (child.getAttribute('data-agy-injected') === '1') {
            if (editorState && child === editorState.el) continue;
            const hId = child.getAttribute('data-agy-sec-header');
            const fId = child.getAttribute('data-agy-sec-fallback');
            const eId = child.getAttribute('data-agy-sec-empty-dropzone');
            if (hId) injectedHeaders.set(hId, child);
            else if (fId) injectedFallbacks.set(fId, child);
            else if (eId) injectedEmptyZones.set(eId, child);
            continue;
          }`;
const HUNK_INJECTED_MAP_REPL = `        const injectedHeaders = new Map();
        const injectedFallbacks = new Map();
        const injectedEmptyZones = new Map();
        const injectedConvoMore = new Map();

        const allChildren = canvas.children;
        for (let i = 0; i < allChildren.length; i += 1) {
          const child = allChildren[i];
          if (child.getAttribute('data-agy-injected') === '1') {
            if (editorState && child === editorState.el) continue;
            const hId = child.getAttribute('data-agy-sec-header');
            const fId = child.getAttribute('data-agy-sec-fallback');
            const eId = child.getAttribute('data-agy-sec-empty-dropzone');
            const mId = child.getAttribute('data-agy-sec-convo-more');
            if (hId) injectedHeaders.set(hId, child);
            else if (fId) injectedFallbacks.set(fId, child);
            else if (eId) injectedEmptyZones.set(eId, child);
            else if (mId) injectedConvoMore.set(mId, child);
            continue;
          }`;

const HUNK_MAIN_COLLAPSED_FLAG_TARGET = `            state.lastRenderDurationMs = Math.round(elapsedMainCollapsed * 100) / 100;
            state.lastStats = buildQuickStats(sidebarEl, canvas, theme, urlActiveProjectId, [], {
              nativeMainHeaderCollapsedBypassed: true,
            });
            return state.lastStats;`;
const HUNK_MAIN_COLLAPSED_FLAG_REPL = `            state.lastRenderDurationMs = Math.round(elapsedMainCollapsed * 100) / 100;
            nativeMainHeaderCollapsedThisPass = true;
            state.lastStats = buildQuickStats(sidebarEl, canvas, theme, urlActiveProjectId, [], {
              nativeMainHeaderCollapsedBypassed: true,
            });
            return state.lastStats;`;

const HUNK_CONV_ELS_TARGET = `        const bottomStandaloneItems = [];
        const projectRowsByPid = new Map();
        const projectAuxByPid = new Map();`;
const HUNK_CONV_ELS_REPL = `        const bottomStandaloneItems = [];
        const projectRowsByPid = new Map();
        const projectAuxByPid = new Map();
        const mountedSectionConvElsById = new Map();`;

const HUNK_CONV_OWNER_TARGET = `              currentOwner = {
                type: 'section-conv',
                collapsed: convCollapsed,
                cloudNested: convCloudNested,
                baseOrder: convOrder,
                subSeq: 0,
              };`;
const HUNK_CONV_OWNER_REPL = `              currentOwner = {
                type: 'section-conv',
                cascadeId: info.cascadeId,
                collapsed: convCollapsed,
                cloudNested: convCloudNested,
                baseOrder: convOrder,
                subSeq: 0,
              };
              mountedSectionConvElsById.set(info.cascadeId, { el, auxEls: [] });`;

const HUNK_SPACER_AUX_TARGET = `            if (currentOwner && currentOwner.type === 'top-native') {
              // 保留 2.38.0 原生对话组末尾 spacer-conversation-groups 间距，不误隐藏或挪走
              topGroupSeq += 1;
              setStylePropIfDiff(el, 'order', String(TOP_NATIVE_GROUP_BASE_ORDER + topGroupSeq));
              removeAttrIfPresent(el, 'data-agy-sec-collapsed');
              removeAttrIfPresent(el, 'data-agy-sec-in-section');
            } else {
              setAttrIfDiff(el, 'data-agy-sec-collapsed', '1');
              removeAttrIfPresent(el, 'data-agy-sec-in-section');
              setStylePropIfDiff(el, 'order', String(STANDALONE_BASE_ORDER + 9999));
            }
          } else if (info.type === 'aux') {
            removeAttrIfPresent(el, 'data-agy-sec-in-section');
            if (currentOwner && currentOwner.type === 'project' && currentOwner.meta) {
              const auxPid = currentOwner.meta.projectId;
              let auxList = projectAuxByPid.get(auxPid);
              if (!auxList) {
                auxList = [];
                projectAuxByPid.set(auxPid, auxList);
              }
              auxList.push({ el, info, meta: currentOwner.meta });
            } else if (currentOwner && currentOwner.type === 'section-conv') {
              currentOwner.subSeq += 1;
              setStylePropIfDiff(el, 'order', String(currentOwner.baseOrder + currentOwner.subSeq));`;
const HUNK_SPACER_AUX_REPL = `            if (currentOwner && currentOwner.type === 'top-native') {
              // 保留 2.38.0 原生对话组末尾 spacer-conversation-groups 间距，不误隐藏或挪走
              topGroupSeq += 1;
              setStylePropIfDiff(el, 'order', String(TOP_NATIVE_GROUP_BASE_ORDER + topGroupSeq));
              removeAttrIfPresent(el, 'data-agy-sec-collapsed');
              removeAttrIfPresent(el, 'data-agy-sec-convo-paged');
              removeAttrIfPresent(el, 'data-agy-sec-in-section');
            } else {
              setAttrIfDiff(el, 'data-agy-sec-collapsed', '1');
              removeAttrIfPresent(el, 'data-agy-sec-convo-paged');
              removeAttrIfPresent(el, 'data-agy-sec-in-section');
              setStylePropIfDiff(el, 'order', String(STANDALONE_BASE_ORDER + 9999));
            }
          } else if (info.type === 'aux') {
            removeAttrIfPresent(el, 'data-agy-sec-in-section');
            removeAttrIfPresent(el, 'data-agy-sec-convo-paged');
            if (currentOwner && currentOwner.type === 'project' && currentOwner.meta) {
              const auxPid = currentOwner.meta.projectId;
              let auxList = projectAuxByPid.get(auxPid);
              if (!auxList) {
                auxList = [];
                projectAuxByPid.set(auxPid, auxList);
              }
              auxList.push({ el, info, meta: currentOwner.meta });
            } else if (currentOwner && currentOwner.type === 'section-conv') {
              currentOwner.subSeq += 1;
              setStylePropIfDiff(el, 'order', String(currentOwner.baseOrder + currentOwner.subSeq));
              if (currentOwner.cascadeId && mountedSectionConvElsById.has(currentOwner.cascadeId)) {
                mountedSectionConvElsById.get(currentOwner.cascadeId).auxEls.push(el);
              }`;

const HUNK_ROWS_AND_FALLBACKS_TARGET = `        // 统一排序展开项目内部子对话并让 See all 等 aux 永远垫底
        const touchedProjectIdsForRows = new Set();
        projectRowsByPid.forEach((_, pid) => touchedProjectIdsForRows.add(pid));
        projectAuxByPid.forEach((_, pid) => touchedProjectIdsForRows.add(pid));

        const projectConversationMountedOrders = {};
        const cfgProjectConvOrders =
          state.config && state.config.projectConversationOrders && typeof state.config.projectConversationOrders === 'object'
            ? state.config.projectConversationOrders
            : {};

        touchedProjectIdsForRows.forEach((pid) => {
          const rows = projectRowsByPid.get(pid) || [];
          const auxList = projectAuxByPid.get(pid) || [];
          const fallbackMeta =
            mountedProjectHeadersMap.get(pid) ||
            rowOrderTrackerMap.get(pid) ||
            (rows[0] && rows[0].meta) ||
            (auxList[0] && auxList[0].meta) ||
            null;
          if (!fallbackMeta) return;

          const cfgCids = Array.isArray(cfgProjectConvOrders[pid]) ? cfgProjectConvOrders[pid] : [];
          if (cfgCids.length > 0 && rows.length > 0) {
            const rankMap = new Map();
            for (let idx = 0; idx < cfgCids.length; idx += 1) {
              rankMap.set(cfgCids[idx], idx);
            }
            const getRowSortRank = (rowItem) => {
              const cid = rowItem.info && rowItem.info.cascadeId ? rowItem.info.cascadeId : '';
              if (cid) {
                if (rankMap.has(cid)) return rankMap.get(cid);
                return -10000 + rowItem.nativeIndex;
              }
              return 100000 + rowItem.nativeIndex;
            };
            rows.sort((a, b) => getRowSortRank(a) - getRowSortRank(b));
          }

          const mountedCids = [];
          for (let k = 0; k < rows.length; k += 1) {
            const rowItem = rows[k];
            const rowMeta = rowItem.meta || fallbackMeta;
            setStylePropIfDiff(rowItem.el, 'order', String(rowMeta.baseOrder + 1 + k));
            removeAttrIfPresent(rowItem.el, 'data-agy-sec-in-section');
            removeAttrIfPresent(rowItem.el, 'data-agy-sec-current');
            if (rowMeta.cloudNested) setAttrIfDiff(rowItem.el, 'data-agy-sec-cloud-nested', '1');
            else removeAttrIfPresent(rowItem.el, 'data-agy-sec-cloud-nested');
            if (rowMeta.collapsed) setAttrIfDiff(rowItem.el, 'data-agy-sec-collapsed', '1');
            else removeAttrIfPresent(rowItem.el, 'data-agy-sec-collapsed');
            if (rowItem.info && rowItem.info.cascadeId) {
              syncRowDragGripElement(rowItem.el, rowItem.el, 'project-row', rowItem.info.cascadeId, pid);
              mountedCids.push(rowItem.info.cascadeId);
            }
          }
          if (mountedCids.length > 0) {
            projectConversationMountedOrders[pid] = mountedCids;
          }

          for (let aIdx = 0; aIdx < auxList.length; aIdx += 1) {
            const auxItem = auxList[aIdx];
            const auxMeta = auxItem.meta || fallbackMeta;
            setStylePropIfDiff(auxItem.el, 'order', String(auxMeta.baseOrder + rows.length + 1 + aIdx));
            removeAttrIfPresent(auxItem.el, 'data-agy-sec-in-section');
            if (auxMeta.cloudNested) setAttrIfDiff(auxItem.el, 'data-agy-sec-cloud-nested', '1');
            else removeAttrIfPresent(auxItem.el, 'data-agy-sec-cloud-nested');
            if (auxMeta.collapsed) setAttrIfDiff(auxItem.el, 'data-agy-sec-collapsed', '1');
            else removeAttrIfPresent(auxItem.el, 'data-agy-sec-collapsed');
          }
        });

        // 更新 DOM 观测粘性缓存、任务栏角标与原生折叠文件夹徽标
        syncTaskbarBadge(bridgeSnap);
        projectRowsByPid.forEach((rows, pid) => {
          recordExpandedProjectDomStats(pid, rows, urlActiveProjectId);
        });
        syncConversationRowStatusFx(sidebarEl, canvas, bridgeSnap, inspectedList);
        const renderedFoldStatusByPid = Object.create(null);
        mountedProjectHeadersMap.forEach((meta, pid) => {
          const isUrlActive = Boolean(urlActiveProjectId && pid === urlActiveProjectId);
          const headerBtn = meta.el ? meta.el.querySelector('button[data-testid="project-header"]') : null;
          const isProjCollapsed = Boolean(
            (headerBtn && headerBtn.getAttribute('aria-expanded') === 'false') ||
              (meta.el && meta.el.getAttribute('data-sidebar-section-collapsed') === 'true')
          );
          const pRows = projectRowsByPid.get(pid);
          if (!isProjCollapsed && !meta.collapsed) {
            recordExpandedProjectDomStats(pid, pRows || [], urlActiveProjectId);
          }
          const foldInfo = resolveProjectFolderStatus(pid, bridgeSnap, isUrlActive, pRows);
          const badgeVisible = !meta.collapsed
            ? syncProjectFoldBadgeElement(meta.el, meta.el, pid, isProjCollapsed, foldInfo)
            : false;
          if (meta.collapsed) {
            // 外层分区已折叠隐藏行时也刷新底层徽标属性（供展开瞬间零闪烁显示）
            syncProjectFoldBadgeElement(meta.el, meta.el, pid, isProjCollapsed, foldInfo);
          }
          renderedFoldStatusByPid[pid] = Object.assign({}, foldInfo, { collapsedBadgeVisible: badgeVisible });
        });

        // 统一排序底部「会话列表」中未归属分区的独立对话（按 standaloneConversationIds 顺序，其余保留原生相对顺位）
        const standaloneRankByCid = new Map();
        const cfgStandaloneIds = state.config.standaloneConversationIds || [];
        for (let i = 0; i < cfgStandaloneIds.length; i += 1) {
          standaloneRankByCid.set(cfgStandaloneIds[i], i);
        }
        bottomStandaloneItems.sort((a, b) => {
          const cidA = a.info && a.info.cascadeId ? a.info.cascadeId : '';
          const cidB = b.info && b.info.cascadeId ? b.info.cascadeId : '';
          const rankA = cidA && standaloneRankByCid.has(cidA) ? standaloneRankByCid.get(cidA) : -1000000 + a.nativeIndex;
          const rankB = cidB && standaloneRankByCid.has(cidB) ? standaloneRankByCid.get(cidB) : -1000000 + b.nativeIndex;
          return rankA - rankB;
        });

        const standaloneMountedIds = [];
        for (let i = 0; i < bottomStandaloneItems.length; i += 1) {
          const item = bottomStandaloneItems[i];
          setStylePropIfDiff(item.el, 'order', String(STANDALONE_BASE_ORDER + 1 + i));
          removeAttrIfPresent(item.el, 'data-agy-sec-in-section');
          removeAttrIfPresent(item.el, 'data-agy-sec-collapsed');
          removeAttrIfPresent(item.el, 'data-agy-sec-cloud-nested');
          if (!item.isAux && item.info.isSelected) {
            setAttrIfDiff(item.el, 'data-agy-sec-current', '1');
          } else {
            removeAttrIfPresent(item.el, 'data-agy-sec-current');
          }
          if (!item.isAux && item.info.cascadeId) {
            standaloneMountedIds.push(item.info.cascadeId);
          }
        }

        // 虚拟列表卸载项目元数据补位（双域隔离：本地磁盘目录 vs 云端 projectManagementService/运行期观测，严格排除 sidecar 与已显式归档项目）
        const cloudKnownById = new Map();
        state.observedCloudProjectsMap.forEach((rec, pid) => {
          if (state.excludedProjectIds.has(pid)) return;
          const liveCat = catalogMap && catalogMap[pid];
          if (liveCat && (liveCat.archived || liveCat.isPlaceholder || liveCat.isSidecar)) return;
          cloudKnownById.set(pid, rec.name || resolveProjectDisplayName(pid) || pid);
        });

        const knownById = new Map();
        for (let i = 0; i < state.knownProjects.length; i += 1) {
          const kp = state.knownProjects[i];
          if (!state.excludedProjectIds.has(kp.id) && !cloudKnownById.has(kp.id)) {
            const liveCat = catalogMap && catalogMap[kp.id];
            if (liveCat && liveCat.archived) continue;
            knownById.set(kp.id, kp.name);
          }
        }

        const activeFallbackIds = new Set();
        let cloudFallbackCount = 0;
        if (knownById.size > 0) {
          for (let sIdx = 0; sIdx < lookup.orderedSections.length; sIdx += 1) {
            const sec = lookup.orderedSections[sIdx];
            const secMap = sectionProjectsMap.get(sec.id);
            for (let r = 0; r < sec.projectIds.length; r += 1) {
              const pid = sec.projectIds[r];
              if (!mountedProjectHeadersMap.has(pid) && knownById.has(pid)) {
                const pname = knownById.get(pid) || sec.projectNames[r] || resolveProjectDisplayName(pid);
                const itemRank = sec.manualOrder
                  ? sec.itemRankByToken.has(\`proj:\${pid}\`)
                    ? sec.itemRankByToken.get(\`proj:\${pid}\`)
                    : r
                  : allocNativeSectionRank(sec.id);
                secMap.set(pid, { id: pid, name: pname, rank: itemRank, isMounted: false, isCloud: false });
              }
            }
          }

          const uncatMap = sectionProjectsMap.get(UNCATEGORIZED_ID);
          knownById.forEach((pname, pid) => {
            if (!mountedProjectHeadersMap.has(pid) && !lookup.byId.has(pid)) {
              const slot = resolveProjectSlot(pid, pname, 'local');
              if (slot.section.id === UNCATEGORIZED_ID && !uncatMap.has(pid)) {
                const fbRank = uncatSlot.manualOrder ? slot.rank : allocNativeSectionRank(UNCATEGORIZED_ID);
                uncatMap.set(pid, { id: pid, name: pname, rank: fbRank, isMounted: false, isCloud: false });
              }
            }
          });
        }

        // 云端空项目补位保活：归档会话后宿主卸载 DOM 时，依据 projectManagementService 实时目录自动保活
        if (cloudKnownById.size > 0) {
          for (let sIdx = 0; sIdx < lookup.orderedCloudSections.length; sIdx += 1) {
            const csec = lookup.orderedCloudSections[sIdx];
            const secMap = sectionProjectsMap.get(csec.id);
            for (let r = 0; r < csec.projectIds.length; r += 1) {
              const pid = csec.projectIds[r];
              if (!mountedProjectHeadersMap.has(pid) && cloudKnownById.has(pid)) {
                const pname = cloudKnownById.get(pid) || csec.projectNames[r] || resolveProjectDisplayName(pid);
                const itemRank = csec.manualOrder
                  ? csec.itemRankByToken.has(\`proj:\${pid}\`)
                    ? csec.itemRankByToken.get(\`proj:\${pid}\`)
                    : r
                  : allocNativeSectionRank(csec.id);
                secMap.set(pid, { id: pid, name: pname, rank: itemRank, isMounted: false, isCloud: true });
              }
            }
          }

          const cloudUncatMap = sectionProjectsMap.get(CLOUD_UNCATEGORIZED_ID);
          cloudKnownById.forEach((pname, pid) => {
            if (!mountedProjectHeadersMap.has(pid) && !lookup.cloudById.has(pid)) {
              const slot = resolveProjectSlot(pid, pname, 'cloud');
              if (slot.section.id === CLOUD_UNCATEGORIZED_ID && !cloudUncatMap.has(pid)) {
                const fbRank = cloudUncatSlot.manualOrder ? slot.rank : allocNativeSectionRank(CLOUD_UNCATEGORIZED_ID);
                cloudUncatMap.set(pid, { id: pid, name: pname, rank: fbRank, isMounted: false, isCloud: true });
              }
            }
          });
        }`;

const HUNK_ROWS_AND_FALLBACKS_REPL = `        // 统一排序展开项目内部子对话、默认分页 20 条 + 「展示更多」并防超 100 条 order 冲突
        const touchedProjectIdsForRows = new Set();
        projectRowsByPid.forEach((_, pid) => touchedProjectIdsForRows.add(pid));
        projectAuxByPid.forEach((_, pid) => touchedProjectIdsForRows.add(pid));

        // 虚拟列表卸载项目元数据补位（双域隔离：本地磁盘目录 vs 云端 projectManagementService/运行期观测，严格排除 sidecar 与已显式归档项目）
        const cloudKnownById = new Map();
        state.observedCloudProjectsMap.forEach((rec, pid) => {
          if (state.excludedProjectIds.has(pid)) return;
          const liveCat = catalogMap && catalogMap[pid];
          if (liveCat && (liveCat.archived || liveCat.isPlaceholder || liveCat.isSidecar)) return;
          cloudKnownById.set(pid, rec.name || resolveProjectDisplayName(pid) || pid);
        });

        const knownById = new Map();
        for (let i = 0; i < state.knownProjects.length; i += 1) {
          const kp = state.knownProjects[i];
          if (!state.excludedProjectIds.has(kp.id) && !cloudKnownById.has(kp.id)) {
            const liveCat = catalogMap && catalogMap[kp.id];
            if (liveCat && liveCat.archived) continue;
            knownById.set(kp.id, kp.name);
          }
        }

        const activeFallbackIds = new Set();
        let cloudFallbackCount = 0;
        if (knownById.size > 0) {
          for (let sIdx = 0; sIdx < lookup.orderedSections.length; sIdx += 1) {
            const sec = lookup.orderedSections[sIdx];
            const secMap = sectionProjectsMap.get(sec.id);
            for (let r = 0; r < sec.projectIds.length; r += 1) {
              const pid = sec.projectIds[r];
              if (!mountedProjectHeadersMap.has(pid) && knownById.has(pid)) {
                const pname = knownById.get(pid) || sec.projectNames[r] || resolveProjectDisplayName(pid);
                const itemRank = sec.manualOrder
                  ? sec.itemRankByToken.has(\`proj:\${pid}\`)
                    ? sec.itemRankByToken.get(\`proj:\${pid}\`)
                    : r
                  : allocNativeSectionRank(sec.id);
                secMap.set(pid, { id: pid, name: pname, rank: itemRank, isMounted: false, isCloud: false });
              }
            }
          }

          const uncatMap = sectionProjectsMap.get(UNCATEGORIZED_ID);
          knownById.forEach((pname, pid) => {
            if (!mountedProjectHeadersMap.has(pid) && !lookup.byId.has(pid)) {
              const slot = resolveProjectSlot(pid, pname, 'local');
              if (slot.section.id === UNCATEGORIZED_ID && !uncatMap.has(pid)) {
                const fbRank = uncatSlot.manualOrder ? slot.rank : allocNativeSectionRank(UNCATEGORIZED_ID);
                uncatMap.set(pid, { id: pid, name: pname, rank: fbRank, isMounted: false, isCloud: false });
              }
            }
          });
        }

        // 云端空项目补位保活：归档会话后宿主卸载 DOM 时，依据 projectManagementService 实时目录自动保活
        if (cloudKnownById.size > 0) {
          for (let sIdx = 0; sIdx < lookup.orderedCloudSections.length; sIdx += 1) {
            const csec = lookup.orderedCloudSections[sIdx];
            const secMap = sectionProjectsMap.get(csec.id);
            for (let r = 0; r < csec.projectIds.length; r += 1) {
              const pid = csec.projectIds[r];
              if (!mountedProjectHeadersMap.has(pid) && cloudKnownById.has(pid)) {
                const pname = cloudKnownById.get(pid) || csec.projectNames[r] || resolveProjectDisplayName(pid);
                const itemRank = csec.manualOrder
                  ? csec.itemRankByToken.has(\`proj:\${pid}\`)
                    ? csec.itemRankByToken.get(\`proj:\${pid}\`)
                    : r
                  : allocNativeSectionRank(csec.id);
                secMap.set(pid, { id: pid, name: pname, rank: itemRank, isMounted: false, isCloud: true });
              }
            }
          }

          const cloudUncatMap = sectionProjectsMap.get(CLOUD_UNCATEGORIZED_ID);
          cloudKnownById.forEach((pname, pid) => {
            if (!mountedProjectHeadersMap.has(pid) && !lookup.cloudById.has(pid)) {
              const slot = resolveProjectSlot(pid, pname, 'cloud');
              if (slot.section.id === CLOUD_UNCATEGORIZED_ID && !cloudUncatMap.has(pid)) {
                const fbRank = cloudUncatSlot.manualOrder ? slot.rank : allocNativeSectionRank(CLOUD_UNCATEGORIZED_ID);
                cloudUncatMap.set(pid, { id: pid, name: pname, rank: fbRank, isMounted: false, isCloud: true });
              }
            }
          });
        }

        // 若某分区下存在任一展开项目（行+辅助+分页控制 >= PROJECT_ORDER_STEP），按真实跨度对该分区内全部节点执行无碰撞顺序重排
        const repackedOrderByKey = new Map();
        const sectionsNeedRepack = new Set();
        touchedProjectIdsForRows.forEach((pid) => {
          const rows = projectRowsByPid.get(pid) || [];
          const auxList = projectAuxByPid.get(pid) || [];
          const m =
            mountedProjectHeadersMap.get(pid) ||
            rowOrderTrackerMap.get(pid) ||
            (rows[0] && rows[0].meta) ||
            (auxList[0] && auxList[0].meta) ||
            null;
          if (m && m.section && rows.length + auxList.length + 3 >= PROJECT_ORDER_STEP) {
            sectionsNeedRepack.add(m.section.id);
          }
        });
        if (sectionsNeedRepack.size > 0) {
          const allSectionsForRepack = lookup.orderedSections.concat(lookup.orderedCloudSections);
          for (let rs = 0; rs < allSectionsForRepack.length; rs += 1) {
            const rSec = allSectionsForRepack[rs];
            if (!sectionsNeedRepack.has(rSec.id)) continue;
            const secItems = [];
            const seenPids = new Set();
            const rProjMap = sectionProjectsMap.get(rSec.id);
            if (rProjMap) {
              rProjMap.forEach((pItem) => {
                seenPids.add(pItem.id);
                secItems.push({ kind: 'proj', id: pItem.id, rank: pItem.rank });
              });
            }
            rowOrderTrackerMap.forEach((orphanMeta, orphanPid) => {
              if (!seenPids.has(orphanPid) && orphanMeta && orphanMeta.section && orphanMeta.section.id === rSec.id) {
                seenPids.add(orphanPid);
                secItems.push({ kind: 'proj', id: orphanPid, rank: orphanMeta.rank });
              }
            });
            const rConvMap = sectionConvsMap.get(rSec.id);
            if (rConvMap) {
              rConvMap.forEach((cItem) => {
                secItems.push({ kind: 'conv', id: cItem.id, rank: cItem.rank });
              });
            }
            secItems.sort((a, b) => a.rank - b.rank);
            const secStart = computeProjectBaseOrder(rSec, 0);
            const secMax =
              rSec.scope === 'cloud' && !cloudUseNestedMode && rSec.isUncategorized
                ? STANDALONE_BASE_ORDER - 10
                : secStart + SECTION_ORDER_STEP - 10;
            let cursor = secStart;
            for (let ii = 0; ii < secItems.length; ii += 1) {
              const sItem = secItems[ii];
              const safeOrder = Math.min(cursor, secMax);
              repackedOrderByKey.set(\`\${rSec.id}|\${sItem.kind}:\${sItem.id}\`, safeOrder);
              if (sItem.kind === 'proj') {
                const mMeta = mountedProjectHeadersMap.get(sItem.id) || rowOrderTrackerMap.get(sItem.id);
                if (mMeta) {
                  mMeta.baseOrder = safeOrder;
                  if (mMeta.el) setStylePropIfDiff(mMeta.el, 'order', String(safeOrder));
                }
                const rCnt = (projectRowsByPid.get(sItem.id) || []).length;
                const aCnt = (projectAuxByPid.get(sItem.id) || []).length;
                cursor += Math.max(1, 1 + rCnt + aCnt + 2);
              } else {
                const cDom = mountedSectionConvElsById.get(sItem.id);
                if (cDom && cDom.el) {
                  setStylePropIfDiff(cDom.el, 'order', String(safeOrder));
                  for (let ca = 0; ca < cDom.auxEls.length; ca += 1) {
                    setStylePropIfDiff(cDom.auxEls[ca], 'order', String(Math.min(safeOrder + 1 + ca, secMax)));
                  }
                  cursor += 1 + cDom.auxEls.length;
                } else {
                  cursor += 1;
                }
              }
            }
          }
        }
        const getEffectiveFallbackOrder = (sec, item) => {
          const override = repackedOrderByKey.get(\`\${sec.id}|proj:\${item.id}\`);
          return override !== undefined ? override : computeProjectBaseOrder(sec, item.rank);
        };

        const projectConversationMountedOrders = {};
        const activeConvoMorePids = new Set();
        const paginationActive = isProjectConvoPaginationActive();
        const cfgProjectConvOrders =
          state.config && state.config.projectConversationOrders && typeof state.config.projectConversationOrders === 'object'
            ? state.config.projectConversationOrders
            : {};

        touchedProjectIdsForRows.forEach((pid) => {
          const rows = projectRowsByPid.get(pid) || [];
          const auxList = projectAuxByPid.get(pid) || [];
          const fallbackMeta =
            mountedProjectHeadersMap.get(pid) ||
            rowOrderTrackerMap.get(pid) ||
            (rows[0] && rows[0].meta) ||
            (auxList[0] && auxList[0].meta) ||
            null;
          if (!fallbackMeta) return;

          const cfgCids = Array.isArray(cfgProjectConvOrders[pid]) ? cfgProjectConvOrders[pid] : [];
          if (cfgCids.length > 0 && rows.length > 0) {
            const rankMap = new Map();
            for (let idx = 0; idx < cfgCids.length; idx += 1) {
              rankMap.set(cfgCids[idx], idx);
            }
            const getRowSortRank = (rowItem) => {
              const cid = rowItem.info && rowItem.info.cascadeId ? rowItem.info.cascadeId : '';
              if (cid) {
                if (rankMap.has(cid)) return rankMap.get(cid);
                return -10000 + rowItem.nativeIndex;
              }
              return 100000 + rowItem.nativeIndex;
            };
            rows.sort((a, b) => getRowSortRank(a) - getRowSortRank(b));
          }

          let visibleLimit = rows.length;
          let curLimit = DEFAULT_PROJECT_CONVOS_LIMIT;
          if (paginationActive) {
            curLimit = projectConvoLimitByPid.get(pid) || DEFAULT_PROJECT_CONVOS_LIMIT;
            if (rows.length > curLimit) {
              for (let sIdx = 0; sIdx < rows.length; sIdx += 1) {
                const sInfo = rows[sIdx] && rows[sIdx].info;
                if (sInfo && sInfo.isSelected && sInfo.cascadeId) {
                  if (sIdx >= curLimit && lastAutoRevealedSelectedCidByPid.get(pid) !== sInfo.cascadeId) {
                    curLimit = Math.ceil((sIdx + 1) / PROJECT_CONVOS_PAGE_STEP) * PROJECT_CONVOS_PAGE_STEP;
                    projectConvoLimitByPid.set(pid, curLimit);
                    lastAutoRevealedSelectedCidByPid.set(pid, sInfo.cascadeId);
                  }
                  break;
                }
              }
            }
            visibleLimit = Math.min(rows.length, curLimit);
          }

          const mountedCids = [];
          for (let k = 0; k < rows.length; k += 1) {
            const rowItem = rows[k];
            const rowMeta = rowItem.meta || fallbackMeta;
            setStylePropIfDiff(rowItem.el, 'order', String(rowMeta.baseOrder + 1 + k));
            removeAttrIfPresent(rowItem.el, 'data-agy-sec-in-section');
            removeAttrIfPresent(rowItem.el, 'data-agy-sec-current');
            if (rowMeta.cloudNested) setAttrIfDiff(rowItem.el, 'data-agy-sec-cloud-nested', '1');
            else removeAttrIfPresent(rowItem.el, 'data-agy-sec-cloud-nested');
            if (rowMeta.collapsed) setAttrIfDiff(rowItem.el, 'data-agy-sec-collapsed', '1');
            else removeAttrIfPresent(rowItem.el, 'data-agy-sec-collapsed');
            if (paginationActive && k >= visibleLimit) {
              setAttrIfDiff(rowItem.el, 'data-agy-sec-convo-paged', '1');
            } else {
              removeAttrIfPresent(rowItem.el, 'data-agy-sec-convo-paged');
            }
            if (rowItem.info && rowItem.info.cascadeId) {
              syncRowDragGripElement(rowItem.el, rowItem.el, 'project-row', rowItem.info.cascadeId, pid);
              mountedCids.push(rowItem.info.cascadeId);
            }
          }
          if (mountedCids.length > 0) {
            projectConversationMountedOrders[pid] = mountedCids;
          }

          const hideNativePagingAux = paginationActive && rows.length > 6;
          for (let aIdx = 0; aIdx < auxList.length; aIdx += 1) {
            const auxItem = auxList[aIdx];
            const auxMeta = auxItem.meta || fallbackMeta;
            setStylePropIfDiff(auxItem.el, 'order', String(auxMeta.baseOrder + rows.length + 1 + aIdx));
            removeAttrIfPresent(auxItem.el, 'data-agy-sec-in-section');
            if (auxMeta.cloudNested) setAttrIfDiff(auxItem.el, 'data-agy-sec-cloud-nested', '1');
            else removeAttrIfPresent(auxItem.el, 'data-agy-sec-cloud-nested');
            if (auxMeta.collapsed) setAttrIfDiff(auxItem.el, 'data-agy-sec-collapsed', '1');
            else removeAttrIfPresent(auxItem.el, 'data-agy-sec-collapsed');
            if (hideNativePagingAux && isNativePaginationAuxElement(auxItem.el)) {
              setAttrIfDiff(auxItem.el, 'data-agy-sec-convo-paged', '1');
            } else {
              removeAttrIfPresent(auxItem.el, 'data-agy-sec-convo-paged');
            }
          }

          if (paginationActive && rows.length > DEFAULT_PROJECT_CONVOS_LIMIT) {
            const remaining = Math.max(0, rows.length - visibleLimit);
            const showCollapse = curLimit > DEFAULT_PROJECT_CONVOS_LIMIT;
            if (remaining > 0 || showCollapse) {
              activeConvoMorePids.add(pid);
              syncProjectConvoMoreRow(
                canvas,
                injectedConvoMore,
                pid,
                fallbackMeta.baseOrder + rows.length + 1 + auxList.length,
                remaining,
                rows.length,
                curLimit,
                fallbackMeta
              );
            }
          }
        });

        // 更新 DOM 观测粘性缓存、任务栏角标与原生折叠文件夹徽标
        syncTaskbarBadge(bridgeSnap);
        projectRowsByPid.forEach((rows, pid) => {
          recordExpandedProjectDomStats(pid, rows, urlActiveProjectId);
        });
        syncConversationRowStatusFx(sidebarEl, canvas, bridgeSnap, inspectedList);
        const renderedFoldStatusByPid = Object.create(null);
        mountedProjectHeadersMap.forEach((meta, pid) => {
          const isUrlActive = Boolean(urlActiveProjectId && pid === urlActiveProjectId);
          const headerBtn = meta.el ? meta.el.querySelector('button[data-testid="project-header"]') : null;
          const isProjCollapsed = Boolean(
            (headerBtn && headerBtn.getAttribute('aria-expanded') === 'false') ||
              (meta.el && meta.el.getAttribute('data-sidebar-section-collapsed') === 'true')
          );
          const pRows = projectRowsByPid.get(pid);
          if (!isProjCollapsed && !meta.collapsed) {
            recordExpandedProjectDomStats(pid, pRows || [], urlActiveProjectId);
          }
          const foldInfo = resolveProjectFolderStatus(pid, bridgeSnap, isUrlActive, pRows);
          const badgeVisible = !meta.collapsed
            ? syncProjectFoldBadgeElement(meta.el, meta.el, pid, isProjCollapsed, foldInfo)
            : false;
          if (meta.collapsed) {
            // 外层分区已折叠隐藏行时也刷新底层徽标属性（供展开瞬间零闪烁显示）
            syncProjectFoldBadgeElement(meta.el, meta.el, pid, isProjCollapsed, foldInfo);
          }
          renderedFoldStatusByPid[pid] = Object.assign({}, foldInfo, { collapsedBadgeVisible: badgeVisible });
        });

        // 统一排序底部「会话列表」中未归属分区的独立对话（按 standaloneConversationIds 顺序，其余保留原生相对顺位）
        const standaloneRankByCid = new Map();
        const cfgStandaloneIds = state.config.standaloneConversationIds || [];
        for (let i = 0; i < cfgStandaloneIds.length; i += 1) {
          standaloneRankByCid.set(cfgStandaloneIds[i], i);
        }
        bottomStandaloneItems.sort((a, b) => {
          const cidA = a.info && a.info.cascadeId ? a.info.cascadeId : '';
          const cidB = b.info && b.info.cascadeId ? b.info.cascadeId : '';
          const rankA = cidA && standaloneRankByCid.has(cidA) ? standaloneRankByCid.get(cidA) : -1000000 + a.nativeIndex;
          const rankB = cidB && standaloneRankByCid.has(cidB) ? standaloneRankByCid.get(cidB) : -1000000 + b.nativeIndex;
          return rankA - rankB;
        });

        const standaloneMountedIds = [];
        for (let i = 0; i < bottomStandaloneItems.length; i += 1) {
          const item = bottomStandaloneItems[i];
          setStylePropIfDiff(item.el, 'order', String(STANDALONE_BASE_ORDER + 1 + i));
          removeAttrIfPresent(item.el, 'data-agy-sec-in-section');
          removeAttrIfPresent(item.el, 'data-agy-sec-collapsed');
          removeAttrIfPresent(item.el, 'data-agy-sec-convo-paged');
          removeAttrIfPresent(item.el, 'data-agy-sec-cloud-nested');
          if (!item.isAux && item.info.isSelected) {
            setAttrIfDiff(item.el, 'data-agy-sec-current', '1');
          } else {
            removeAttrIfPresent(item.el, 'data-agy-sec-current');
          }
          if (!item.isAux && item.info.cascadeId) {
            standaloneMountedIds.push(item.info.cascadeId);
          }
        }`;

const HUNK_LOCAL_FB_TARGET = `              const fbBadgeVisible = syncFallbackRow(
                canvas,
                injectedFallbacks,
                item,
                computeProjectBaseOrder(sec, item.rank),
                collapsed,
                urlActiveProjectId === item.id,
                fbFoldInfo,
                { cloudNested: false }
              );`;
const HUNK_LOCAL_FB_REPL = `              const fbBadgeVisible = syncFallbackRow(
                canvas,
                injectedFallbacks,
                item,
                getEffectiveFallbackOrder(sec, item),
                collapsed,
                urlActiveProjectId === item.id,
                fbFoldInfo,
                { cloudNested: false }
              );`;

const HUNK_CLOUD_FB_TARGET = `                syncFallbackRow(
                  canvas,
                  injectedFallbacks,
                  item,
                  computeProjectBaseOrder(csec, item.rank),
                  effectiveCollapsed,
                  urlActiveProjectId === item.id,
                  fbFoldInfo,
                  { cloudNested: cloudUseNestedMode }
                );`;
const HUNK_CLOUD_FB_REPL = `                syncFallbackRow(
                  canvas,
                  injectedFallbacks,
                  item,
                  getEffectiveFallbackOrder(csec, item),
                  effectiveCollapsed,
                  urlActiveProjectId === item.id,
                  fbFoldInfo,
                  { cloudNested: cloudUseNestedMode }
                );`;

const HUNK_CLEANUP_MORE_TARGET = `        injectedEmptyZones.forEach((el, secId) => {
          if (!activeEmptyZoneIds.has(secId)) el.remove();
        });`;
const HUNK_CLEANUP_MORE_REPL = `        injectedEmptyZones.forEach((el, secId) => {
          if (!activeEmptyZoneIds.has(secId)) el.remove();
        });
        injectedConvoMore.forEach((el, pid) => {
          if (!activeConvoMorePids.has(pid)) el.remove();
        });`;

const HUNK_FINALLY_V290_TARGET = `        if (!state.destroyed) {
          if (isExpandAllProjectConvosEnabled()) {
            if (!isDocumentHidden() && getExternalInteractionBackoffRemainingMs() === 0) {
              expandAllDirtyFromRender = false;
              maybeExpandProjectConvoLimits(canvas);
            } else {
              expandAllDirtyFromRender = true;
            }
          } else {
            expandAllDirtyFromRender = false;
            maybeRestoreProjectConvoLimits();
          }
        }
      }
    }

    // ==================== 安全原生解锁：放宽单项目 6 条会话上限与关闭安全还原 (l3.expandAllProjectConvos) ====================

    const EXPAND_ALL_CONVO_TEXT_RE =
      /^(see\\s+all|show\\s+all|show\\s+more|view\\s+all|查看全部|显示全部|显示更多|展开全部)(\\s*[\\(（]\\s*\\d+(?:\\s*[项条个])?\\s*[\\)）])?$/i;`;

const HUNK_ROWS_AND_FALLBACKS_V290_TARGET = `        // 统一排序展开项目内部子对话并让 See all 等 aux 永远垫底
        const touchedProjectIdsForRows = new Set();
        projectRowsByPid.forEach((_, pid) => touchedProjectIdsForRows.add(pid));
        projectAuxByPid.forEach((_, pid) => touchedProjectIdsForRows.add(pid));

        const projectConversationMountedOrders = {};
        const cfgProjectConvOrders =
          state.config && state.config.projectConversationOrders && typeof state.config.projectConversationOrders === 'object'
            ? state.config.projectConversationOrders
            : {};

        touchedProjectIdsForRows.forEach((pid) => {
          const rows = projectRowsByPid.get(pid) || [];
          const auxList = projectAuxByPid.get(pid) || [];
          const fallbackMeta =
            mountedProjectHeadersMap.get(pid) ||
            rowOrderTrackerMap.get(pid) ||
            (rows[0] && rows[0].meta) ||
            (auxList[0] && auxList[0].meta) ||
            null;
          if (!fallbackMeta) return;

          const cfgCids = Array.isArray(cfgProjectConvOrders[pid]) ? cfgProjectConvOrders[pid] : [];
          if (cfgCids.length > 0 && rows.length > 0) {
            const rankMap = new Map();
            for (let idx = 0; idx < cfgCids.length; idx += 1) {
              rankMap.set(cfgCids[idx], idx);
            }
            const getRowSortRank = (rowItem) => {
              const cid = rowItem.info && rowItem.info.cascadeId ? rowItem.info.cascadeId : '';
              if (cid) {
                if (rankMap.has(cid)) return rankMap.get(cid);
                return -10000 + rowItem.nativeIndex;
              }
              return 100000 + rowItem.nativeIndex;
            };
            rows.sort((a, b) => getRowSortRank(a) - getRowSortRank(b));
          }

          const mountedCids = [];
          for (let k = 0; k < rows.length; k += 1) {
            const rowItem = rows[k];
            const rowMeta = rowItem.meta || fallbackMeta;
            setStylePropIfDiff(rowItem.el, 'order', String(rowMeta.baseOrder + 1 + k));
            removeAttrIfPresent(rowItem.el, 'data-agy-sec-in-section');
            removeAttrIfPresent(rowItem.el, 'data-agy-sec-current');
            if (rowMeta.cloudNested) setAttrIfDiff(rowItem.el, 'data-agy-sec-cloud-nested', '1');
            else removeAttrIfPresent(rowItem.el, 'data-agy-sec-cloud-nested');
            if (rowMeta.collapsed) setAttrIfDiff(rowItem.el, 'data-agy-sec-collapsed', '1');
            else removeAttrIfPresent(rowItem.el, 'data-agy-sec-collapsed');
            if (rowItem.info && rowItem.info.cascadeId) {
              syncRowDragGripElement(rowItem.el, rowItem.el, 'project-row', rowItem.info.cascadeId, pid);
              mountedCids.push(rowItem.info.cascadeId);
            }
          }
          if (mountedCids.length > 0) {
            projectConversationMountedOrders[pid] = mountedCids;
          }

          for (let aIdx = 0; aIdx < auxList.length; aIdx += 1) {
            const auxItem = auxList[aIdx];
            const auxMeta = auxItem.meta || fallbackMeta;
            setStylePropIfDiff(auxItem.el, 'order', String(auxMeta.baseOrder + rows.length + 1 + aIdx));
            removeAttrIfPresent(auxItem.el, 'data-agy-sec-in-section');
            if (auxMeta.cloudNested) setAttrIfDiff(auxItem.el, 'data-agy-sec-cloud-nested', '1');
            else removeAttrIfPresent(auxItem.el, 'data-agy-sec-cloud-nested');
            if (auxMeta.collapsed) setAttrIfDiff(auxItem.el, 'data-agy-sec-collapsed', '1');
            else removeAttrIfPresent(auxItem.el, 'data-agy-sec-collapsed');
          }
        });

        // 更新 DOM 观测粘性缓存、任务栏角标与原生折叠文件夹徽标
        syncTaskbarBadge(bridgeSnap);
        projectRowsByPid.forEach((rows, pid) => {
          recordExpandedProjectDomStats(pid, rows, urlActiveProjectId);
        });
        syncConversationRowStatusFx(sidebarEl, canvas, bridgeSnap, inspectedList);
        const renderedFoldStatusByPid = Object.create(null);
        mountedProjectHeadersMap.forEach((meta, pid) => {
          const isUrlActive = Boolean(urlActiveProjectId && pid === urlActiveProjectId);
          const headerBtn = meta.el ? meta.el.querySelector('button[data-testid="project-header"]') : null;
          const isProjCollapsed = Boolean(
            (headerBtn && headerBtn.getAttribute('aria-expanded') === 'false') ||
              (meta.el && meta.el.getAttribute('data-sidebar-section-collapsed') === 'true')
          );
          const pRows = projectRowsByPid.get(pid);
          if (!isProjCollapsed && !meta.collapsed) {
            recordExpandedProjectDomStats(pid, pRows || [], urlActiveProjectId);
          }
          const foldInfo = resolveProjectFolderStatus(pid, bridgeSnap, isUrlActive, pRows);
          const badgeVisible = !meta.collapsed
            ? syncProjectFoldBadgeElement(meta.el, meta.el, pid, isProjCollapsed, foldInfo)
            : false;
          if (meta.collapsed) {
            // 外层分区已折叠隐藏行时也刷新底层徽标属性（供展开瞬间零闪烁显示）
            syncProjectFoldBadgeElement(meta.el, meta.el, pid, isProjCollapsed, foldInfo);
          }
          renderedFoldStatusByPid[pid] = Object.assign({}, foldInfo, { collapsedBadgeVisible: badgeVisible });
        });

        // 统一排序底部「会话列表」中未归属分区的独立对话（按 standaloneConversationIds 顺序，其余保留原生相对顺位）
        const standaloneRankByCid = new Map();
        const cfgStandaloneIds = state.config.standaloneConversationIds || [];
        for (let i = 0; i < cfgStandaloneIds.length; i += 1) {
          standaloneRankByCid.set(cfgStandaloneIds[i], i);
        }
        bottomStandaloneItems.sort((a, b) => {
          const cidA = a.info && a.info.cascadeId ? a.info.cascadeId : '';
          const cidB = b.info && b.info.cascadeId ? b.info.cascadeId : '';
          const rankA = cidA && standaloneRankByCid.has(cidA) ? standaloneRankByCid.get(cidA) : -1000000 + a.nativeIndex;
          const rankB = cidB && standaloneRankByCid.has(cidB) ? standaloneRankByCid.get(cidB) : -1000000 + b.nativeIndex;
          return rankA - rankB;
        });

        const standaloneMountedIds = [];
        for (let i = 0; i < bottomStandaloneItems.length; i += 1) {
          const item = bottomStandaloneItems[i];
          setStylePropIfDiff(item.el, 'order', String(STANDALONE_BASE_ORDER + 1 + i));
          removeAttrIfPresent(item.el, 'data-agy-sec-in-section');
          removeAttrIfPresent(item.el, 'data-agy-sec-collapsed');
          removeAttrIfPresent(item.el, 'data-agy-sec-cloud-nested');
          if (!item.isAux && item.info.isSelected) {
            setAttrIfDiff(item.el, 'data-agy-sec-current', '1');
          } else {
            removeAttrIfPresent(item.el, 'data-agy-sec-current');
          }
          if (!item.isAux && item.info.cascadeId) {
            standaloneMountedIds.push(item.info.cascadeId);
          }
        }

        // 补充扫描同侧栏内位于画布之外的原生项目头（例如顶部独立 Pinned Workspaces 面板），杜绝已固定空项目在分区中重复生成补位行
        const pinScanScope = findMainSidebarNavScope(sidebarEl) || sidebarEl;
        if (pinScanScope) {
          collectMountedProjectIdsFromElement(pinScanScope, externallyMountedProjectIds, true);
        }

        // 本地目录零误杀删除同步：仅当 pms 已初始化且本地列表就绪，且项目此前确实出现在权威目录随后又消失且 DOM 未挂载时才淘汰
        if (localCatalogReady && catalogMap) {
          const obsLocalKeys = Array.from(state.observedLocalProjectsMap.keys());
          for (let oli = 0; oli < obsLocalKeys.length; oli += 1) {
            const opid = obsLocalKeys[oli];
            const obsRec = state.observedLocalProjectsMap.get(opid);
            const liveRec = catalogMap[opid];
            if (liveRec) {
              if (isNonKeepableCatalogRecord(liveRec) || isCatalogRecordCloud(liveRec)) {
                state.observedLocalProjectsMap.delete(opid);
              }
            } else if (obsRec && obsRec.seenInCatalog === true && !isProjectMountedAnywhere(opid)) {
              state.observedLocalProjectsMap.delete(opid);
              state.deletedLocalProjectIds.add(opid);
            }
          }
          state.seenCatalogLocalIds.forEach((seenPid) => {
            if (!catalogMap[seenPid] && !isProjectMountedAnywhere(seenPid)) {
              state.observedLocalProjectsMap.delete(seenPid);
              state.deletedLocalProjectIds.add(seenPid);
            }
          });
        }

        // 虚拟列表卸载项目元数据补位（双域隔离：本地磁盘目录+运行期实时观测 vs 云端 projectManagementService/运行期观测，严格排除 sidecar/coordinator/占位/显式归档与安全淘汰的已删项目）
        const cloudKnownById = new Map();
        state.observedCloudProjectsMap.forEach((rec, pid) => {
          if (state.excludedProjectIds.has(pid)) return;
          const liveCat = catalogMap && catalogMap[pid];
          if (liveCat && (isNonKeepableCatalogRecord(liveCat) || !isCatalogRecordCloud(liveCat))) return;
          cloudKnownById.set(pid, rec.name || resolveProjectDisplayName(pid) || pid);
        });

        const knownById = new Map();
        for (let i = 0; i < state.knownProjects.length; i += 1) {
          const kp = state.knownProjects[i];
          if (!kp || !kp.id) continue;
          if (
            state.excludedProjectIds.has(kp.id) ||
            state.deletedLocalProjectIds.has(kp.id) ||
            cloudKnownById.has(kp.id)
          ) {
            continue;
          }
          const liveCat = catalogMap && catalogMap[kp.id];
          if (liveCat && (isNonKeepableCatalogRecord(liveCat) || isCatalogRecordCloud(liveCat))) continue;
          knownById.set(
            kp.id,
            (liveCat && normalizeName(liveCat.name)) || kp.name || resolveProjectDisplayName(kp.id) || kp.id
          );
        }
        state.observedLocalProjectsMap.forEach((rec, pid) => {
          if (
            !pid ||
            state.excludedProjectIds.has(pid) ||
            state.deletedLocalProjectIds.has(pid) ||
            cloudKnownById.has(pid)
          ) {
            return;
          }
          const liveCat = catalogMap && catalogMap[pid];
          if (liveCat && (isNonKeepableCatalogRecord(liveCat) || isCatalogRecordCloud(liveCat))) return;
          knownById.set(
            pid,
            (liveCat && normalizeName(liveCat.name)) ||
              normalizeName(rec && rec.name) ||
              resolveProjectDisplayName(pid) ||
              pid
          );
        });

        const activeFallbackIds = new Set();
        let cloudFallbackCount = 0;
        if (knownById.size > 0) {
          for (let sIdx = 0; sIdx < lookup.orderedSections.length; sIdx += 1) {
            const sec = lookup.orderedSections[sIdx];
            const secMap = sectionProjectsMap.get(sec.id);
            for (let r = 0; r < sec.projectIds.length; r += 1) {
              const pid = sec.projectIds[r];
              if (!isProjectMountedAnywhere(pid) && knownById.has(pid)) {
                const pname = knownById.get(pid) || sec.projectNames[r] || resolveProjectDisplayName(pid);
                const itemRank = sec.manualOrder
                  ? sec.itemRankByToken.has(\`proj:\${pid}\`)
                    ? sec.itemRankByToken.get(\`proj:\${pid}\`)
                    : r
                  : allocNativeSectionRank(sec.id);
                secMap.set(pid, { id: pid, name: pname, rank: itemRank, isMounted: false, isCloud: false });
              }
            }
          }

          const uncatMap = sectionProjectsMap.get(UNCATEGORIZED_ID);
          knownById.forEach((pname, pid) => {
            if (!isProjectMountedAnywhere(pid) && !lookup.byId.has(pid)) {
              const slot = resolveProjectSlot(pid, pname, 'local');
              if (slot.section.id === UNCATEGORIZED_ID && !uncatMap.has(pid)) {
                const fbRank = uncatSlot.manualOrder ? slot.rank : allocNativeSectionRank(UNCATEGORIZED_ID);
                uncatMap.set(pid, { id: pid, name: pname, rank: fbRank, isMounted: false, isCloud: false });
              }
            }
          });
        }

        // 云端空项目补位保活：归档会话后宿主卸载 DOM 时，依据 projectManagementService 实时目录自动保活
        if (cloudKnownById.size > 0) {
          for (let sIdx = 0; sIdx < lookup.orderedCloudSections.length; sIdx += 1) {
            const csec = lookup.orderedCloudSections[sIdx];
            const secMap = sectionProjectsMap.get(csec.id);
            for (let r = 0; r < csec.projectIds.length; r += 1) {
              const pid = csec.projectIds[r];
              if (!isProjectMountedAnywhere(pid) && cloudKnownById.has(pid)) {
                const pname = cloudKnownById.get(pid) || csec.projectNames[r] || resolveProjectDisplayName(pid);
                const itemRank = csec.manualOrder
                  ? csec.itemRankByToken.has(\`proj:\${pid}\`)
                    ? csec.itemRankByToken.get(\`proj:\${pid}\`)
                    : r
                  : allocNativeSectionRank(csec.id);
                secMap.set(pid, { id: pid, name: pname, rank: itemRank, isMounted: false, isCloud: true });
              }
            }
          }

          const cloudUncatMap = sectionProjectsMap.get(CLOUD_UNCATEGORIZED_ID);
          cloudKnownById.forEach((pname, pid) => {
            if (!isProjectMountedAnywhere(pid) && !lookup.cloudById.has(pid)) {
              const slot = resolveProjectSlot(pid, pname, 'cloud');
              if (slot.section.id === CLOUD_UNCATEGORIZED_ID && !cloudUncatMap.has(pid)) {
                const fbRank = cloudUncatSlot.manualOrder ? slot.rank : allocNativeSectionRank(CLOUD_UNCATEGORIZED_ID);
                cloudUncatMap.set(pid, { id: pid, name: pname, rank: fbRank, isMounted: false, isCloud: true });
              }
            }
          });
        }`;

const HUNK_ROWS_AND_FALLBACKS_V290_REPL = `        // 统一排序展开项目内部子对话、默认分页 20 条 + 「展示更多」并防超 100 条 order 冲突
        const touchedProjectIdsForRows = new Set();
        projectRowsByPid.forEach((_, pid) => touchedProjectIdsForRows.add(pid));
        projectAuxByPid.forEach((_, pid) => touchedProjectIdsForRows.add(pid));

        // 补充扫描同侧栏内位于画布之外的原生项目头（例如顶部独立 Pinned Workspaces 面板），杜绝已固定空项目在分区中重复生成补位行
        const pinScanScope = findMainSidebarNavScope(sidebarEl) || sidebarEl;
        if (pinScanScope) {
          collectMountedProjectIdsFromElement(pinScanScope, externallyMountedProjectIds, true);
        }

        // 本地目录零误杀删除同步：仅当 pms 已初始化且本地列表就绪，且项目此前确实出现在权威目录随后又消失且 DOM 未挂载时才淘汰
        if (localCatalogReady && catalogMap) {
          const obsLocalKeys = Array.from(state.observedLocalProjectsMap.keys());
          for (let oli = 0; oli < obsLocalKeys.length; oli += 1) {
            const opid = obsLocalKeys[oli];
            const obsRec = state.observedLocalProjectsMap.get(opid);
            const liveRec = catalogMap[opid];
            if (liveRec) {
              if (isNonKeepableCatalogRecord(liveRec) || isCatalogRecordCloud(liveRec)) {
                state.observedLocalProjectsMap.delete(opid);
              }
            } else if (obsRec && obsRec.seenInCatalog === true && !isProjectMountedAnywhere(opid)) {
              state.observedLocalProjectsMap.delete(opid);
              state.deletedLocalProjectIds.add(opid);
            }
          }
          state.seenCatalogLocalIds.forEach((seenPid) => {
            if (!catalogMap[seenPid] && !isProjectMountedAnywhere(seenPid)) {
              state.observedLocalProjectsMap.delete(seenPid);
              state.deletedLocalProjectIds.add(seenPid);
            }
          });
        }

        // 虚拟列表卸载项目元数据补位（双域隔离：本地磁盘目录+运行期实时观测 vs 云端 projectManagementService/运行期观测，严格排除 sidecar/coordinator/占位/显式归档与安全淘汰的已删项目）
        const cloudKnownById = new Map();
        state.observedCloudProjectsMap.forEach((rec, pid) => {
          if (state.excludedProjectIds.has(pid)) return;
          const liveCat = catalogMap && catalogMap[pid];
          if (liveCat && (isNonKeepableCatalogRecord(liveCat) || !isCatalogRecordCloud(liveCat))) return;
          cloudKnownById.set(pid, rec.name || resolveProjectDisplayName(pid) || pid);
        });

        const knownById = new Map();
        for (let i = 0; i < state.knownProjects.length; i += 1) {
          const kp = state.knownProjects[i];
          if (!kp || !kp.id) continue;
          if (
            state.excludedProjectIds.has(kp.id) ||
            state.deletedLocalProjectIds.has(kp.id) ||
            cloudKnownById.has(kp.id)
          ) {
            continue;
          }
          const liveCat = catalogMap && catalogMap[kp.id];
          if (liveCat && (isNonKeepableCatalogRecord(liveCat) || isCatalogRecordCloud(liveCat))) continue;
          knownById.set(
            kp.id,
            (liveCat && normalizeName(liveCat.name)) || kp.name || resolveProjectDisplayName(kp.id) || kp.id
          );
        }
        state.observedLocalProjectsMap.forEach((rec, pid) => {
          if (
            !pid ||
            state.excludedProjectIds.has(pid) ||
            state.deletedLocalProjectIds.has(pid) ||
            cloudKnownById.has(pid)
          ) {
            return;
          }
          const liveCat = catalogMap && catalogMap[pid];
          if (liveCat && (isNonKeepableCatalogRecord(liveCat) || isCatalogRecordCloud(liveCat))) return;
          knownById.set(
            pid,
            (liveCat && normalizeName(liveCat.name)) ||
              normalizeName(rec && rec.name) ||
              resolveProjectDisplayName(pid) ||
              pid
          );
        });

        const activeFallbackIds = new Set();
        let cloudFallbackCount = 0;
        if (knownById.size > 0) {
          for (let sIdx = 0; sIdx < lookup.orderedSections.length; sIdx += 1) {
            const sec = lookup.orderedSections[sIdx];
            const secMap = sectionProjectsMap.get(sec.id);
            for (let r = 0; r < sec.projectIds.length; r += 1) {
              const pid = sec.projectIds[r];
              if (!isProjectMountedAnywhere(pid) && knownById.has(pid)) {
                const pname = knownById.get(pid) || sec.projectNames[r] || resolveProjectDisplayName(pid);
                const itemRank = sec.manualOrder
                  ? sec.itemRankByToken.has(\`proj:\${pid}\`)
                    ? sec.itemRankByToken.get(\`proj:\${pid}\`)
                    : r
                  : allocNativeSectionRank(sec.id);
                secMap.set(pid, { id: pid, name: pname, rank: itemRank, isMounted: false, isCloud: false });
              }
            }
          }

          const uncatMap = sectionProjectsMap.get(UNCATEGORIZED_ID);
          knownById.forEach((pname, pid) => {
            if (!isProjectMountedAnywhere(pid) && !lookup.byId.has(pid)) {
              const slot = resolveProjectSlot(pid, pname, 'local');
              if (slot.section.id === UNCATEGORIZED_ID && !uncatMap.has(pid)) {
                const fbRank = uncatSlot.manualOrder ? slot.rank : allocNativeSectionRank(UNCATEGORIZED_ID);
                uncatMap.set(pid, { id: pid, name: pname, rank: fbRank, isMounted: false, isCloud: false });
              }
            }
          });
        }

        // 云端空项目补位保活：归档会话后宿主卸载 DOM 时，依据 projectManagementService 实时目录自动保活
        if (cloudKnownById.size > 0) {
          for (let sIdx = 0; sIdx < lookup.orderedCloudSections.length; sIdx += 1) {
            const csec = lookup.orderedCloudSections[sIdx];
            const secMap = sectionProjectsMap.get(csec.id);
            for (let r = 0; r < csec.projectIds.length; r += 1) {
              const pid = csec.projectIds[r];
              if (!isProjectMountedAnywhere(pid) && cloudKnownById.has(pid)) {
                const pname = cloudKnownById.get(pid) || csec.projectNames[r] || resolveProjectDisplayName(pid);
                const itemRank = csec.manualOrder
                  ? csec.itemRankByToken.has(\`proj:\${pid}\`)
                    ? csec.itemRankByToken.get(\`proj:\${pid}\`)
                    : r
                  : allocNativeSectionRank(csec.id);
                secMap.set(pid, { id: pid, name: pname, rank: itemRank, isMounted: false, isCloud: true });
              }
            }
          }

          const cloudUncatMap = sectionProjectsMap.get(CLOUD_UNCATEGORIZED_ID);
          cloudKnownById.forEach((pname, pid) => {
            if (!isProjectMountedAnywhere(pid) && !lookup.cloudById.has(pid)) {
              const slot = resolveProjectSlot(pid, pname, 'cloud');
              if (slot.section.id === CLOUD_UNCATEGORIZED_ID && !cloudUncatMap.has(pid)) {
                const fbRank = cloudUncatSlot.manualOrder ? slot.rank : allocNativeSectionRank(CLOUD_UNCATEGORIZED_ID);
                cloudUncatMap.set(pid, { id: pid, name: pname, rank: fbRank, isMounted: false, isCloud: true });
              }
            }
          });
        }

        // 若某分区下存在任一展开项目（行+辅助+分页控制 >= PROJECT_ORDER_STEP），按真实跨度对该分区内全部节点执行无碰撞顺序重排
        const repackedOrderByKey = new Map();
        const sectionsNeedRepack = new Set();
        touchedProjectIdsForRows.forEach((pid) => {
          const rows = projectRowsByPid.get(pid) || [];
          const auxList = projectAuxByPid.get(pid) || [];
          const m =
            mountedProjectHeadersMap.get(pid) ||
            rowOrderTrackerMap.get(pid) ||
            (rows[0] && rows[0].meta) ||
            (auxList[0] && auxList[0].meta) ||
            null;
          if (m && m.section && rows.length + auxList.length + 3 >= PROJECT_ORDER_STEP) {
            sectionsNeedRepack.add(m.section.id);
          }
        });
        if (sectionsNeedRepack.size > 0) {
          const allSectionsForRepack = lookup.orderedSections.concat(lookup.orderedCloudSections);
          for (let rs = 0; rs < allSectionsForRepack.length; rs += 1) {
            const rSec = allSectionsForRepack[rs];
            if (!sectionsNeedRepack.has(rSec.id)) continue;
            const secItems = [];
            const seenPids = new Set();
            const rProjMap = sectionProjectsMap.get(rSec.id);
            if (rProjMap) {
              rProjMap.forEach((pItem) => {
                seenPids.add(pItem.id);
                secItems.push({ kind: 'proj', id: pItem.id, rank: pItem.rank });
              });
            }
            rowOrderTrackerMap.forEach((orphanMeta, orphanPid) => {
              if (!seenPids.has(orphanPid) && orphanMeta && orphanMeta.section && orphanMeta.section.id === rSec.id) {
                seenPids.add(orphanPid);
                secItems.push({ kind: 'proj', id: orphanPid, rank: orphanMeta.rank });
              }
            });
            const rConvMap = sectionConvsMap.get(rSec.id);
            if (rConvMap) {
              rConvMap.forEach((cItem) => {
                secItems.push({ kind: 'conv', id: cItem.id, rank: cItem.rank });
              });
            }
            secItems.sort((a, b) => a.rank - b.rank);
            const secStart = computeProjectBaseOrder(rSec, 0);
            const secMax =
              rSec.scope === 'cloud' && !cloudUseNestedMode && rSec.isUncategorized
                ? STANDALONE_BASE_ORDER - 10
                : secStart + SECTION_ORDER_STEP - 10;
            let cursor = secStart;
            for (let ii = 0; ii < secItems.length; ii += 1) {
              const sItem = secItems[ii];
              const safeOrder = Math.min(cursor, secMax);
              repackedOrderByKey.set(\`\${rSec.id}|\${sItem.kind}:\${sItem.id}\`, safeOrder);
              if (sItem.kind === 'proj') {
                const mMeta = mountedProjectHeadersMap.get(sItem.id) || rowOrderTrackerMap.get(sItem.id);
                if (mMeta) {
                  mMeta.baseOrder = safeOrder;
                  if (mMeta.el) setStylePropIfDiff(mMeta.el, 'order', String(safeOrder));
                }
                const rCnt = (projectRowsByPid.get(sItem.id) || []).length;
                const aCnt = (projectAuxByPid.get(sItem.id) || []).length;
                cursor += Math.max(1, 1 + rCnt + aCnt + 2);
              } else {
                const cDom = mountedSectionConvElsById.get(sItem.id);
                if (cDom && cDom.el) {
                  setStylePropIfDiff(cDom.el, 'order', String(safeOrder));
                  for (let ca = 0; ca < cDom.auxEls.length; ca += 1) {
                    setStylePropIfDiff(cDom.auxEls[ca], 'order', String(Math.min(safeOrder + 1 + ca, secMax)));
                  }
                  cursor += 1 + cDom.auxEls.length;
                } else {
                  cursor += 1;
                }
              }
            }
          }
        }
        const getEffectiveFallbackOrder = (sec, item) => {
          const override = repackedOrderByKey.get(\`\${sec.id}|proj:\${item.id}\`);
          return override !== undefined ? override : computeProjectBaseOrder(sec, item.rank);
        };

        const projectConversationMountedOrders = {};
        const activeConvoMorePids = new Set();
        const paginationActive = isProjectConvoPaginationActive();
        const cfgProjectConvOrders =
          state.config && state.config.projectConversationOrders && typeof state.config.projectConversationOrders === 'object'
            ? state.config.projectConversationOrders
            : {};

        touchedProjectIdsForRows.forEach((pid) => {
          const rows = projectRowsByPid.get(pid) || [];
          const auxList = projectAuxByPid.get(pid) || [];
          const fallbackMeta =
            mountedProjectHeadersMap.get(pid) ||
            rowOrderTrackerMap.get(pid) ||
            (rows[0] && rows[0].meta) ||
            (auxList[0] && auxList[0].meta) ||
            null;
          if (!fallbackMeta) return;

          const cfgCids = Array.isArray(cfgProjectConvOrders[pid]) ? cfgProjectConvOrders[pid] : [];
          if (cfgCids.length > 0 && rows.length > 0) {
            const rankMap = new Map();
            for (let idx = 0; idx < cfgCids.length; idx += 1) {
              rankMap.set(cfgCids[idx], idx);
            }
            const getRowSortRank = (rowItem) => {
              const cid = rowItem.info && rowItem.info.cascadeId ? rowItem.info.cascadeId : '';
              if (cid) {
                if (rankMap.has(cid)) return rankMap.get(cid);
                return -10000 + rowItem.nativeIndex;
              }
              return 100000 + rowItem.nativeIndex;
            };
            rows.sort((a, b) => getRowSortRank(a) - getRowSortRank(b));
          }

          let visibleLimit = rows.length;
          let curLimit = DEFAULT_PROJECT_CONVOS_LIMIT;
          if (paginationActive) {
            curLimit = projectConvoLimitByPid.get(pid) || DEFAULT_PROJECT_CONVOS_LIMIT;
            if (rows.length > curLimit) {
              for (let sIdx = 0; sIdx < rows.length; sIdx += 1) {
                const sInfo = rows[sIdx] && rows[sIdx].info;
                if (sInfo && sInfo.isSelected && sInfo.cascadeId) {
                  if (sIdx >= curLimit && lastAutoRevealedSelectedCidByPid.get(pid) !== sInfo.cascadeId) {
                    curLimit = Math.ceil((sIdx + 1) / PROJECT_CONVOS_PAGE_STEP) * PROJECT_CONVOS_PAGE_STEP;
                    projectConvoLimitByPid.set(pid, curLimit);
                    lastAutoRevealedSelectedCidByPid.set(pid, sInfo.cascadeId);
                  }
                  break;
                }
              }
            }
            visibleLimit = Math.min(rows.length, curLimit);
          }

          const mountedCids = [];
          for (let k = 0; k < rows.length; k += 1) {
            const rowItem = rows[k];
            const rowMeta = rowItem.meta || fallbackMeta;
            setStylePropIfDiff(rowItem.el, 'order', String(rowMeta.baseOrder + 1 + k));
            removeAttrIfPresent(rowItem.el, 'data-agy-sec-in-section');
            removeAttrIfPresent(rowItem.el, 'data-agy-sec-current');
            if (rowMeta.cloudNested) setAttrIfDiff(rowItem.el, 'data-agy-sec-cloud-nested', '1');
            else removeAttrIfPresent(rowItem.el, 'data-agy-sec-cloud-nested');
            if (rowMeta.collapsed) setAttrIfDiff(rowItem.el, 'data-agy-sec-collapsed', '1');
            else removeAttrIfPresent(rowItem.el, 'data-agy-sec-collapsed');
            if (paginationActive && k >= visibleLimit) {
              setAttrIfDiff(rowItem.el, 'data-agy-sec-convo-paged', '1');
            } else {
              removeAttrIfPresent(rowItem.el, 'data-agy-sec-convo-paged');
            }
            if (rowItem.info && rowItem.info.cascadeId) {
              syncRowDragGripElement(rowItem.el, rowItem.el, 'project-row', rowItem.info.cascadeId, pid);
              mountedCids.push(rowItem.info.cascadeId);
            }
          }
          if (mountedCids.length > 0) {
            projectConversationMountedOrders[pid] = mountedCids;
          }

          const hideNativePagingAux = paginationActive && rows.length > 6;
          for (let aIdx = 0; aIdx < auxList.length; aIdx += 1) {
            const auxItem = auxList[aIdx];
            const auxMeta = auxItem.meta || fallbackMeta;
            setStylePropIfDiff(auxItem.el, 'order', String(auxMeta.baseOrder + rows.length + 1 + aIdx));
            removeAttrIfPresent(auxItem.el, 'data-agy-sec-in-section');
            if (auxMeta.cloudNested) setAttrIfDiff(auxItem.el, 'data-agy-sec-cloud-nested', '1');
            else removeAttrIfPresent(auxItem.el, 'data-agy-sec-cloud-nested');
            if (auxMeta.collapsed) setAttrIfDiff(auxItem.el, 'data-agy-sec-collapsed', '1');
            else removeAttrIfPresent(auxItem.el, 'data-agy-sec-collapsed');
            if (hideNativePagingAux && isNativePaginationAuxElement(auxItem.el)) {
              setAttrIfDiff(auxItem.el, 'data-agy-sec-convo-paged', '1');
            } else {
              removeAttrIfPresent(auxItem.el, 'data-agy-sec-convo-paged');
            }
          }

          if (paginationActive && rows.length > DEFAULT_PROJECT_CONVOS_LIMIT) {
            const remaining = Math.max(0, rows.length - visibleLimit);
            const showCollapse = curLimit > DEFAULT_PROJECT_CONVOS_LIMIT;
            if (remaining > 0 || showCollapse) {
              activeConvoMorePids.add(pid);
              syncProjectConvoMoreRow(
                canvas,
                injectedConvoMore,
                pid,
                fallbackMeta.baseOrder + rows.length + 1 + auxList.length,
                remaining,
                rows.length,
                curLimit,
                fallbackMeta
              );
            }
          }
        });

        // 更新 DOM 观测粘性缓存、任务栏角标与原生折叠文件夹徽标
        syncTaskbarBadge(bridgeSnap);
        projectRowsByPid.forEach((rows, pid) => {
          recordExpandedProjectDomStats(pid, rows, urlActiveProjectId);
        });
        syncConversationRowStatusFx(sidebarEl, canvas, bridgeSnap, inspectedList);
        const renderedFoldStatusByPid = Object.create(null);
        mountedProjectHeadersMap.forEach((meta, pid) => {
          const isUrlActive = Boolean(urlActiveProjectId && pid === urlActiveProjectId);
          const headerBtn = meta.el ? meta.el.querySelector('button[data-testid="project-header"]') : null;
          const isProjCollapsed = Boolean(
            (headerBtn && headerBtn.getAttribute('aria-expanded') === 'false') ||
              (meta.el && meta.el.getAttribute('data-sidebar-section-collapsed') === 'true')
          );
          const pRows = projectRowsByPid.get(pid);
          if (!isProjCollapsed && !meta.collapsed) {
            recordExpandedProjectDomStats(pid, pRows || [], urlActiveProjectId);
          }
          const foldInfo = resolveProjectFolderStatus(pid, bridgeSnap, isUrlActive, pRows);
          const badgeVisible = !meta.collapsed
            ? syncProjectFoldBadgeElement(meta.el, meta.el, pid, isProjCollapsed, foldInfo)
            : false;
          if (meta.collapsed) {
            // 外层分区已折叠隐藏行时也刷新底层徽标属性（供展开瞬间零闪烁显示）
            syncProjectFoldBadgeElement(meta.el, meta.el, pid, isProjCollapsed, foldInfo);
          }
          renderedFoldStatusByPid[pid] = Object.assign({}, foldInfo, { collapsedBadgeVisible: badgeVisible });
        });

        // 统一排序底部「会话列表」中未归属分区的独立对话（按 standaloneConversationIds 顺序，其余保留原生相对顺位）
        const standaloneRankByCid = new Map();
        const cfgStandaloneIds = state.config.standaloneConversationIds || [];
        for (let i = 0; i < cfgStandaloneIds.length; i += 1) {
          standaloneRankByCid.set(cfgStandaloneIds[i], i);
        }
        bottomStandaloneItems.sort((a, b) => {
          const cidA = a.info && a.info.cascadeId ? a.info.cascadeId : '';
          const cidB = b.info && b.info.cascadeId ? b.info.cascadeId : '';
          const rankA = cidA && standaloneRankByCid.has(cidA) ? standaloneRankByCid.get(cidA) : -1000000 + a.nativeIndex;
          const rankB = cidB && standaloneRankByCid.has(cidB) ? standaloneRankByCid.get(cidB) : -1000000 + b.nativeIndex;
          return rankA - rankB;
        });

        const standaloneMountedIds = [];
        for (let i = 0; i < bottomStandaloneItems.length; i += 1) {
          const item = bottomStandaloneItems[i];
          setStylePropIfDiff(item.el, 'order', String(STANDALONE_BASE_ORDER + 1 + i));
          removeAttrIfPresent(item.el, 'data-agy-sec-in-section');
          removeAttrIfPresent(item.el, 'data-agy-sec-collapsed');
          removeAttrIfPresent(item.el, 'data-agy-sec-convo-paged');
          removeAttrIfPresent(item.el, 'data-agy-sec-cloud-nested');
          if (!item.isAux && item.info.isSelected) {
            setAttrIfDiff(item.el, 'data-agy-sec-current', '1');
          } else {
            removeAttrIfPresent(item.el, 'data-agy-sec-current');
          }
          if (!item.isAux && item.info.cascadeId) {
            standaloneMountedIds.push(item.info.cascadeId);
          }
        }`;

const HUNK_POLL_V290_TARGET = `      if (!inExternalBackoff) {
        if (isExpandAllProjectConvosEnabled()) {
          if (expandAllDirtyFromRender) {
            expandAllDirtyFromRender = false;
            maybeExpandProjectConvoLimits();
          }
        } else {
          maybeRestoreProjectConvoLimits();
        }
      }`;
const HUNK_POLL_V290_REPL = `      if (!inExternalBackoff) {
        if (!state.enabled) {
          maybeRestoreProjectConvoLimits();
        } else if (!state.officialFilterBypassed && expandAllDirtyFromRender) {
          expandAllDirtyFromRender = false;
          maybeExpandProjectConvoLimits();
        }
      }`;

const HUNK_FINALLY_TARGET = `        if (!state.destroyed) {
          if (isExpandAllProjectConvosEnabled()) {
            if (!isDocumentHidden() && getExternalInteractionBackoffRemainingMs() === 0) {
              expandAllDirtyFromRender = false;
              maybeExpandProjectConvoLimits(canvas);
            } else {
              expandAllDirtyFromRender = true;
            }
          } else {
            expandAllDirtyFromRender = false;
            maybeRestoreProjectConvoLimits();
          }
        }
      }
    }

    // ==================== 安全原生解锁：放宽单项目 6 条会话上限与关闭安全还原 (l3.expandAllProjectConvos) ====================

    const EXPAND_ALL_CONVO_TEXT_RE =
      /^(see\\s+all|show\\s+all|show\\s+more|view\\s+all|查看全部|显示全部|展开全部)(\\s*[\\(（]\\s*\\d+\\s*[\\)）])?$/i;`;
const HUNK_FINALLY_REPL = `        if (!state.destroyed) {
          if (!state.enabled) {
            expandAllDirtyFromRender = false;
            maybeRestoreProjectConvoLimits();
          } else if (!state.officialFilterBypassed && !nativeMainHeaderCollapsedThisPass) {
            if (!isDocumentHidden() && getExternalInteractionBackoffRemainingMs() === 0) {
              expandAllDirtyFromRender = false;
              maybeExpandProjectConvoLimits(canvas);
            } else {
              expandAllDirtyFromRender = true;
            }
          }
        }
      }
    }

    // ==================== 安全原生解锁：放宽单项目 6 条会话上限以支持默认 20 条分页 + 「展示更多」与关闭安全还原 ====================

    const EXPAND_ALL_CONVO_TEXT_RE =
      /^(see\\s+all|show\\s+all|show\\s+more|view\\s+all|查看全部|显示全部|展开全部|显示更多|展开更多)(\\s*[\\(（]\\s*\\d+\\s*[\\)）]|\\s+\\d+\\s*项?)?$|^show\\s+\\d+\\s+more$|^显示其余\\s*\\d+\\s*条$/i;
    const NATIVE_CONVO_PAGING_BTN_RE =
      /^(see\\s+all|show\\s+all|show\\s+more|view\\s+all|show\\s+less|see\\s+less|show\\s+fewer|collapse|查看全部|显示全部|展开全部|显示更多|展开更多|收起|收起部分|显示更少)(\\s*[\\(（]\\s*\\d+\\s*[\\)）]|\\s+\\d+\\s*项?)?$|^show\\s+\\d+\\s+more$|^显示其余\\s*\\d+\\s*条$/i;`;

const HUNK_SYNC_STORAGE_TARGET = `    function syncSidebarSectionDisplayStorageForExpandAll(projectIds) {
      if (!isExpandAllProjectConvosEnabled()) return false;`;
const HUNK_SYNC_STORAGE_REPL = `    function syncSidebarSectionDisplayStorageForExpandAll(projectIds) {
      if (!state.enabled) return false;`;

const HUNK_RESTORE_TARGET = `    function maybeRestoreProjectConvoLimits() {
      if (state.destroyed || isExpandAllProjectConvosEnabled()) {
        return { restored: false, restoredCount: 0, removedKey: false };
      }`;
const HUNK_RESTORE_REPL = `    function maybeRestoreProjectConvoLimits() {
      if (state.destroyed || state.enabled) {
        return { restored: false, restoredCount: 0, removedKey: false };
      }`;

const HUNK_MAYBE_EXPAND_TARGET = `    function maybeExpandProjectConvoLimits(canvasArg) {
      if (state.destroyed || !isExpandAllProjectConvosEnabled()) {
        return { clickedCount: 0, storageUpdated: false };
      }`;
const HUNK_MAYBE_EXPAND_REPL = `    function maybeExpandProjectConvoLimits(canvasArg) {
      if (state.destroyed || !state.enabled || state.officialFilterBypassed) {
        return { clickedCount: 0, storageUpdated: false };
      }`;

const HUNK_POLL_TARGET = `          if (!docHidden && !inExternalBackoff) {
            if (isExpandAllProjectConvosEnabled()) {
              if (expandAllDirtyFromRender) {
                expandAllDirtyFromRender = false;
                maybeExpandProjectConvoLimits();
              }
            } else {
              maybeRestoreProjectConvoLimits();
            }
          }`;
const HUNK_POLL_REPL = `          if (!docHidden && !inExternalBackoff) {
            if (!state.enabled) {
              maybeRestoreProjectConvoLimits();
            } else if (!state.officialFilterBypassed && expandAllDirtyFromRender) {
              expandAllDirtyFromRender = false;
              maybeExpandProjectConvoLimits();
            }
          }`;

const HUNK_TEARDOWN_TARGET = `      expandAllHasPendingBackup = null;

      const styleEl = document.getElementById(STYLE_ELEMENT_ID);`;
const HUNK_TEARDOWN_REPL = `      expandAllHasPendingBackup = null;
      projectConvoLimitByPid.clear();
      lastAutoRevealedSelectedCidByPid.clear();

      const styleEl = document.getElementById(STYLE_ELEMENT_ID);`;

export function transformL3ProjectConvoPagination(rawSrc) {
  if (rawSrc.includes(L3_PROJECT_CONVO_PAGINATION_SENTINEL)) {
    return { changed: false, tags: ['already-present'], code: rawSrc };
  }
  if (rawSrc.includes(L3_PROJECT_CONVO_PAGINATION_V1_SENTINEL)) {
    const migrated = rawSrc
      .replaceAll(L3_PROJECT_CONVO_PAGINATION_V1_SENTINEL, L3_PROJECT_CONVO_PAGINATION_SENTINEL)
      .replace('const DEFAULT_PROJECT_CONVOS_LIMIT = 40;', 'const DEFAULT_PROJECT_CONVOS_LIMIT = 20;')
      .replace('const PROJECT_CONVOS_PAGE_STEP = 40;', 'const PROJECT_CONVOS_PAGE_STEP = 20;')
      .replace(
        '/* 项目对话分页控制行（默认展示 40 条 + 展示更多 / 收起） */',
        '/* 项目对话分页控制行（默认展示 20 条 + 展示更多 / 收起） */'
      )
      .replace(
        '// 统一排序展开项目内部子对话、默认分页 40 条 + 「展示更多」并防超 100 条 order 冲突',
        '// 统一排序展开项目内部子对话、默认分页 20 条 + 「展示更多」并防超 100 条 order 冲突'
      )
      .replace(
        '// ==================== 安全原生解锁：放宽单项目 6 条会话上限以支持默认 40 条分页 + 「展示更多」与关闭安全还原 ====================',
        '// ==================== 安全原生解锁：放宽单项目 6 条会话上限以支持默认 20 条分页 + 「展示更多」与关闭安全还原 ===================='
      );
    return {
      changed: migrated !== rawSrc,
      tags: ['project-convo-pagination-20-migrated-from-40'],
      code: migrated,
    };
  }
  if (rawSrc.includes('const DEFAULT_PROJECT_CONVOS_LIMIT = 20;')) {
    return { changed: false, tags: ['already-present-no-sentinel'], code: rawSrc };
  }

  let next = rawSrc;
  next = replaceExactOnce(next, HUNK_CONSTANTS_TARGET, HUNK_CONSTANTS_REPL, 'project-convo-paging-constants');
  next = replaceExactOnce(next, HUNK_SVG_TARGET, HUNK_SVG_REPL, 'createSvgIcon-chevron-down');
  next = replaceExactOnce(next, HUNK_CSS_HIDE_TARGET, HUNK_CSS_HIDE_REPL, 'css-convo-paged-hide');
  next = replaceExactOnce(next, HUNK_CSS_NESTED_TARGET, HUNK_CSS_NESTED_REPL, 'css-convo-more-cloud-nested');
  next = replaceExactOnce(next, HUNK_CSS_BTN_TARGET, HUNK_CSS_BTN_REPL, 'css-convo-more-btn');
  next = replaceExactOnce(next, HUNK_CSS_FOLD_PAUSE_TARGET, HUNK_CSS_FOLD_PAUSE_REPL, 'css-convo-paged-fold-pause');
  next = replaceExactOnce(next, HUNK_CSS_GLOW_PAUSE_TARGET, HUNK_CSS_GLOW_PAUSE_REPL, 'css-convo-paged-glow-pause');
  next = replaceExactOnce(next, HUNK_STATE_TARGET, HUNK_STATE_REPL, 'engine-convo-paging-state');
  next = replaceExactOnce(next, HUNK_PREDICATE_TARGET, HUNK_PREDICATE_REPL, 'isProjectConvoPaginationActive');
  next = replaceExactOnce(next, HUNK_CLEAR_TARGET, HUNK_CLEAR_REPL, 'clearLayoutEffects-convo-paged');
  next = replaceExactOnce(next, HUNK_HELPER_TARGET, HUNK_HELPER_REPL, 'syncProjectConvoMoreRow');
  next = replaceExactOnce(next, HUNK_RENDER_FLAG_TARGET, HUNK_RENDER_FLAG_REPL, 'renderNow-main-collapsed-flag');
  next = replaceExactOnce(next, HUNK_INJECTED_MAP_TARGET, HUNK_INJECTED_MAP_REPL, 'renderNow-injected-convo-more-map');
  if (next.includes(HUNK_MAIN_COLLAPSED_FLAG_TARGET)) {
    next = replaceExactOnce(
      next,
      HUNK_MAIN_COLLAPSED_FLAG_TARGET,
      HUNK_MAIN_COLLAPSED_FLAG_REPL,
      'renderNow-set-main-collapsed-flag'
    );
  }
  next = replaceExactOnce(next, HUNK_CONV_ELS_TARGET, HUNK_CONV_ELS_REPL, 'renderNow-conv-els-map');
  next = replaceExactOnce(next, HUNK_CONV_OWNER_TARGET, HUNK_CONV_OWNER_REPL, 'renderNow-conv-owner-track');
  next = replaceExactOnce(next, HUNK_SPACER_AUX_TARGET, HUNK_SPACER_AUX_REPL, 'renderNow-spacer-aux-paged');
  next = replaceExactOnceAny(
    next,
    [
      [HUNK_ROWS_AND_FALLBACKS_V290_TARGET, HUNK_ROWS_AND_FALLBACKS_V290_REPL],
      [HUNK_ROWS_AND_FALLBACKS_TARGET, HUNK_ROWS_AND_FALLBACKS_REPL],
    ],
    'renderNow-repack-and-paginate'
  );
  next = replaceExactOnce(next, HUNK_LOCAL_FB_TARGET, HUNK_LOCAL_FB_REPL, 'local-fallback-effective-order');
  next = replaceExactOnce(next, HUNK_CLOUD_FB_TARGET, HUNK_CLOUD_FB_REPL, 'cloud-fallback-effective-order');
  next = replaceExactOnce(next, HUNK_CLEANUP_MORE_TARGET, HUNK_CLEANUP_MORE_REPL, 'cleanup-injected-convo-more');
  next = replaceExactOnceAny(
    next,
    [
      [HUNK_FINALLY_V290_TARGET, HUNK_FINALLY_REPL],
      [HUNK_FINALLY_TARGET, HUNK_FINALLY_REPL],
    ],
    'renderNow-finally-expand-regex'
  );
  next = replaceExactOnce(next, HUNK_SYNC_STORAGE_TARGET, HUNK_SYNC_STORAGE_REPL, 'syncSidebarSectionDisplay-enabled-guard');
  next = replaceExactOnce(next, HUNK_RESTORE_TARGET, HUNK_RESTORE_REPL, 'maybeRestoreProjectConvoLimits-enabled-guard');
  next = replaceExactOnce(next, HUNK_MAYBE_EXPAND_TARGET, HUNK_MAYBE_EXPAND_REPL, 'maybeExpandProjectConvoLimits-enabled-guard');
  next = replaceExactOnceAny(
    next,
    [
      [HUNK_POLL_V290_TARGET, HUNK_POLL_V290_REPL],
      [HUNK_POLL_TARGET, HUNK_POLL_REPL],
    ],
    'taskbarPollTimer-enabled-guard'
  );
  next = replaceExactOnce(next, HUNK_TEARDOWN_TARGET, HUNK_TEARDOWN_REPL, 'teardown-clear-convo-paging-state');

  return {
    changed: next !== rawSrc,
    tags: ['project-convo-pagination-20', 'dynamic-order-repack', 'zh-show-more-regex'],
    code: next,
  };
}

export function transformViewWorkshopConvoPagingCopy(rawSrc) {
  let next = rawSrc;
  const applied = [];

  const toastAnchor = `        notifyAndRender(
          l3[k] ? '已开启：解除单项目默认最多显示 6 条会话的折叠上限' : '已恢复单项目默认最多 6 条会话折叠显示',
          l3[k] ? 'Expanded all conversations per project (lifts 6-item cap)' : 'Restored default 6-conversation fold cap',
          l3[k] ? 'green' : 'blue'
        );`;
  const toastRepl = `        notifyAndRender(
          l3[k] ? '已开启：单项目直接展开全部对话（取消默认 20 条分页）' : '已恢复：单项目默认展示 20 条并提供「展示更多」',
          l3[k] ? 'Showing all conversations per project (20-item paging off)' : 'Restored 20-conversation default with "Show more"',
          l3[k] ? 'green' : 'blue'
        );`;
  const toastAnchors = [
    toastAnchor,
    `        notifyAndRender(
          l3[k] ? '已开启：单项目直接展开全部对话（取消默认 40 条分页）' : '已恢复：单项目默认展示 40 条并提供「展示更多」',
          l3[k] ? 'Showing all conversations per project (40-item paging off)' : 'Restored 40-conversation default with "Show more"',
          l3[k] ? 'green' : 'blue'
        );`,
  ];
  for (const anchor of toastAnchors) {
    if (next.includes(anchor)) {
      next = next.replace(anchor, toastRepl);
      applied.push('view-workshop-convo-paging-toast');
      break;
    }
  }

  const labelAnchor = `        '    <span>' + t('解除单项目 6 条折叠上限', 'Lift 6-Chat Fold Cap') + '</span>',`;
  const labelRepl = `        '    <span>' + t('单项目全部展开（关闭 20 条分页）', 'Expand All (Disable 20-Chat Paging)') + '</span>',`;
  const labelAnchors = [
    labelAnchor,
    `        '    <span>' + t('单项目全部展开（关闭 40 条分页）', 'Expand All (Disable 40-Chat Paging)') + '</span>',`,
  ];
  for (const anchor of labelAnchors) {
    if (next.includes(anchor)) {
      next = next.replace(anchor, labelRepl);
      applied.push('view-workshop-convo-paging-label');
      break;
    }
  }

  return { changed: next !== rawSrc, applied, code: next };
}

export function transformStateI18nConvoPagingCopy(rawSrc) {
  const anchor = `      expandAllProjectConvos: { zh: '功能 3「解除 6 条折叠」', en: 'Item 3 (Lift 6-Cap)' },`;
  const repl = `      expandAllProjectConvos: { zh: '功能 3「单项目全部展开」', en: 'Item 3 (Expand All Chats)' },`;
  if (!rawSrc.includes(anchor)) {
    return { changed: false, applied: [], code: rawSrc };
  }
  return {
    changed: true,
    applied: ['state-i18n-convo-paging-label'],
    code: rawSrc.replace(anchor, repl),
  };
}

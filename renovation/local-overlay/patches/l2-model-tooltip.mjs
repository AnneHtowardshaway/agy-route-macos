/**
 * L2 自研轻量监控 · 自定义瞬显路由 Tooltip Overlay（l2-model-tooltip.mjs）
 *
 * 根因修复：
 * 1. macOS Electron 无边框窗口下，L2 浮层位于 0x0 fixed Shadow DOM 宿主内，原生 HTML `title` 属性常被系统抑制无法弹出；
 * 2. 原版顶栏 Hover 速览卡底部「最近一次」行在路由一致时未挂任何提示，仅漂移胶囊有 `title`。
 *
 * 方案：
 * - 在 `H.ovSr`（同一 Shadow DOM，自动跟随 light/dark 主题）内渲染单个 `pointer-events: none` 自定义玻璃态浮层 `.mtip`；
 * - 零 innerHTML、零动态代码生成、零外部依赖，完整通过 AGY Studio 四道预检门禁；
 * - 鼠标移入「请求明细」模型单元格或 Hover 速览卡「最近一次」行即刻弹出，展示模型/档位、路由状态、期望请求、实际路由（responseModel）与完整路由；若服务端未回传 `responseModel` 也给出明确标注；
 * - 移出、滚动、重绘、关闭浮窗或卸载时自动清理，零泄漏、零挡点击。
 */

export const L2_MODEL_TOOLTIP_SENTINEL = 'AGY_L2_CUSTOM_MODEL_TOOLTIP_V1';

const CUSTOM_TOOLTIP_CSS = `
/* ${L2_MODEL_TOOLTIP_SENTINEL} */
.mcell-tip{cursor:default}
.last.mcell-tip{border-radius:6px;transition:background .12s}
.last.mcell-tip:hover{background:var(--hover)}
.mtip{position:fixed;z-index:9200;pointer-events:none;min-width:220px;max-width:370px;padding:10px 12px;border-radius:11px;background:var(--glass);border:1px solid var(--glass-line);box-shadow:var(--shadow);backdrop-filter:blur(18px) saturate(1.4);-webkit-backdrop-filter:blur(18px) saturate(1.4);color:var(--text);font-size:11.5px;line-height:1.45;opacity:0;transform:translateY(3px);transition:opacity .12s ease,transform .12s ease}
.mtip.show{opacity:1;transform:translateY(0)}
.mtip-hd{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px}
.mtip-hd .mn{font-size:12.5px;font-weight:700;color:var(--text);white-space:normal}
.mtip-st{display:inline-flex;align-items:center;height:17px;padding:0 6px;border-radius:999px;font-size:10px;font-weight:650;margin-left:auto;white-space:nowrap}
.mtip-st.ok{background:var(--green-bg);color:var(--green)}
.mtip-st.warn{background:var(--amber-bg);color:var(--amber)}
.mtip-st.mute{background:var(--elev2);color:var(--sub);border:1px solid var(--line)}
.mtip-kv{display:grid;grid-template-columns:56px minmax(0,1fr);column-gap:8px;row-gap:4px;padding-top:6px;border-top:1px solid var(--line)}
.mtip-k{color:var(--mute);font-size:10.5px;white-space:nowrap}
.mtip-v{color:var(--text);font-family:"Cascadia Mono",Consolas,monospace;font-size:10.5px;word-break:break-all}
.mtip-v.warn{color:var(--amber);font-weight:650}
.mtip-v.mu{color:var(--mute);font-family:inherit}
.mtip-note{margin-top:6px;padding-top:5px;border-top:1px solid var(--line);color:var(--mute);font-size:10.5px}`;

const CUSTOM_TOOLTIP_HELPERS = `
    function hideModelTip() {
      if (H.mtip) { H.mtip.remove(); H.mtip = null; }
      H.mtipAnchor = null;
    }
    function routeReasonLabel(reason) {
      if (reason === 'family') return '跨系列';
      if (reason === 'variant') return '变体分流';
      if (reason === 'level') return '档位差异';
      if (reason === 'unknown_route') return '未知路由';
      return '路由不一致';
    }
    function showModelTip(anchorEl, rec, extraNote) {
      if (!anchorEl || !rec) return;
      if (!H.ovHost || !H.ovHost.isConnected) { buildOverlay(); if (doc && doc.body) doc.body.appendChild(H.ovHost); }
      if (!H.ovSr) return;
      hideModelTip();
      const box = E('div', 'mtip');
      box.setAttribute('data-agy-l2-mtip', '1');
      const hd = add(E('div', 'mtip-hd'), E('span', 'mn', rec.model || '未知模型'));
      if (rec.level) add(hd, E('span', 'lv ' + rec.level, rec.level));
      if (extraNote) {
        add(hd, E('span', 'mtip-st mute', '进行中'));
      } else if (rec.routeMismatch) {
        add(hd, E('span', 'mtip-st warn', '⚠ 路由漂移 · ' + routeReasonLabel(rec.routeMismatchReason)));
      } else if (rec.actualModel) {
        add(hd, E('span', 'mtip-st ok', '✓ 路由一致'));
      } else {
        add(hd, E('span', 'mtip-st mute', '未回传实际路由'));
      }
      add(box, hd);
      const kv = E('div', 'mtip-kv');
      const expText = rec.requestedModel || (rec.model ? rec.model + (rec.level ? ' (' + rec.level + ')' : '') : '—');
      add(kv, E('span', 'mtip-k', '期望请求'), E('span', 'mtip-v', expText));
      if (!extraNote) {
        if (rec.actualModel) {
          add(kv, E('span', 'mtip-k', '实际路由'), E('span', 'mtip-v' + (rec.routeMismatch ? ' warn' : ''), rec.actualModel));
        } else {
          add(kv, E('span', 'mtip-k', '实际路由'), E('span', 'mtip-v mu', '服务端未回传 (responseModel 为空)'));
        }
        if (rec.responseModelFull && rec.responseModelFull !== rec.actualModel && rec.responseModelFull !== rec.responseModel) {
          add(kv, E('span', 'mtip-k', '完整路由'), E('span', 'mtip-v', rec.responseModelFull));
        }
      }
      add(box, kv);
      if (extraNote) add(box, E('div', 'mtip-note', extraNote));
      box.style.left = '-9999px';
      box.style.top = '-9999px';
      add(H.ovSr, box);
      H.mtip = box;
      H.mtipAnchor = anchorEl;
      const rect = typeof anchorEl.getBoundingClientRect === 'function' ? anchorEl.getBoundingClientRect() : { left: 16, top: 60, bottom: 84, width: 160, height: 24 };
      const vw = Number(win && win.innerWidth) || 1280;
      const vh = Number(win && win.innerHeight) || 800;
      const tw = box.offsetWidth || 280;
      const th = box.offsetHeight || 104;
      let left = Math.max(10, Math.min(vw - tw - 10, rect.left));
      let top = rect.bottom + 8;
      if (top + th > vh - 10) top = Math.max(10, rect.top - th - 8);
      box.style.left = Math.round(left) + 'px';
      box.style.top = Math.round(top) + 'px';
      box.classList.add('show');
    }
    function bindModelTip(el, rec, extraNote) {
      if (!el || !rec || typeof el.addEventListener !== 'function') return el;
      if (el.classList && typeof el.classList.add === 'function') el.classList.add('mcell-tip');
      const tipText = extraNote || modelTooltip(rec) || rec.model || '';
      if (typeof el.setAttribute === 'function') el.setAttribute('data-agy-model-tip', tipText);
      el.addEventListener('mouseenter', () => showModelTip(el, rec, extraNote));
      el.addEventListener('mouseleave', () => { if (H.mtipAnchor === el) hideModelTip(); });
      el.addEventListener('pointerdown', hideModelTip);
      return el;
    }`;

export function transformL2TelemetryRenderer(rawSrc) {
  if (typeof rawSrc !== 'string' || !rawSrc) {
    return { changed: false, tags: [], code: rawSrc };
  }
  if (rawSrc.includes(L2_MODEL_TOOLTIP_SENTINEL)) {
    return { changed: false, tags: ['already-present'], code: rawSrc };
  }

  const cssAnchor = `.menu label:hover{background:var(--hover)}.menu .hd{font-size:11px;color:var(--mute);padding:4px 8px 6px}\n\`;`;
  const hideHoverAnchor = `function hideHover() { if (H.hc) { H.hc.remove(); H.hc = null; } }`;
  const updateHoverStartAnchor = `function updateHover() {\n      if (!H.hc) return;\n      const hc = H.hc; hc.textContent = '';`;
  const hoverLastAnchor = `        const ls = add(E('div', 'last'), E('span', 'mu', '最近一次'), E('span', 'm', last.model));
        if (last.level) add(ls, E('span', 'lv ' + last.level, last.level));
        if (last.routeMismatch && last.actualModel) {
          const dr = E('span', 'rt-drift', '⚠ ' + midTrunc(last.actualModel, 16));
          dr.setAttribute('data-route-mismatch', '1');
          dr.title = modelTooltip(last);
          add(ls, dr);
        }
        add(ls, E('span', 'srcb' + (last.source === 'sub' ? ' sa' : ''), last.source === 'sub' ? '子代理' : '主会话'), E('span', 'rt num', '缓存读 ' + fmtK(last.cacheRead)));
        add(hc, ls);`;
  const closePopAnchor = `    function closePop() {
      if (!H.pop) return;
      H.pop.remove(); H.pop = null;`;
  const renderPopStartAnchor = `    function renderPop() {
      const pop = H.pop; if (!pop) return;
      const keepScroll = H.rows ? H.rows.scrollTop : 0;
      pop.textContent = '';`;
  const rowsScrollAnchor = `      add(tbl, th, rows); add(pop, tbl);
      H.rows = rows; rows.scrollTop = keepScroll;`;
  const modelCellAnchor = `    function modelCell(modelOrRec, levelArg) {
      const rec = modelOrRec && typeof modelOrRec === 'object'
        ? modelOrRec
        : { model: String(modelOrRec || ''), level: levelArg || null, routeMismatch: false, actualModel: null };
      const tip = modelTooltip(rec) || rec.model;
      // 方案 A（一致零多余行，仅在检测到路由漂移时上行放「模型 + 档位」、下行整宽醒目展示实际路由）
      if (rec.routeMismatch && rec.actualModel) {
        const top = add(E('div', 'mn-row'), E('div', 'mn', rec.model));
        if (rec.level) add(top, E('span', 'lv ' + rec.level, rec.level));
        const dr = E('span', 'rt-drift', '⚠ ' + midTrunc(rec.actualModel, 22));
        dr.setAttribute('data-route-mismatch', '1');
        dr.setAttribute('data-actual-model', rec.actualModel);
        const ms = add(E('div', 'ms'), dr);
        const c = cell('', [top, ms]);
        c.title = tip;
        return c;
      }
      const ms = E('div', 'ms'); if (rec.level) add(ms, E('span', 'lv ' + rec.level, rec.level));
      const n = E('div', 'mn', rec.model);
      const c = cell('', [n, ms]);
      c.title = tip;
      return c;
    }`;
  const pendingModelAnchor = `const mc = modelCell(prev ? prev.model : '当前请求', prev ? prev.level : null); mc.title = '模型以回执为准';`;
  const stopAnchor = `      stop() {
        closePop(); hideHover(); closeBarMenu();`;

  const requiredAnchors = [
    ['css', cssAnchor],
    ['hideHover', hideHoverAnchor],
    ['updateHoverStart', updateHoverStartAnchor],
    ['hoverLast', hoverLastAnchor],
    ['closePop', closePopAnchor],
    ['renderPopStart', renderPopStartAnchor],
    ['rowsScroll', rowsScrollAnchor],
    ['modelCell', modelCellAnchor],
    ['pendingModel', pendingModelAnchor],
    ['stop', stopAnchor],
  ];

  const missing = requiredAnchors.filter(([, anchor]) => !rawSrc.includes(anchor)).map(([name]) => name);
  if (missing.length > 0) {
    return {
      changed: false,
      tags: [],
      note: `skipped:missing-anchors(${missing.join(',')})`,
      code: rawSrc,
    };
  }

  let src = rawSrc;

  src = src.replace(
    cssAnchor,
    `.menu label:hover{background:var(--hover)}.menu .hd{font-size:11px;color:var(--mute);padding:4px 8px 6px}${CUSTOM_TOOLTIP_CSS}\n\`;`
  );

  src = src.replace(
    hideHoverAnchor,
    `function hideHover() { hideModelTip(); if (H.hc) { H.hc.remove(); H.hc = null; } }${CUSTOM_TOOLTIP_HELPERS}`
  );

  src = src.replace(
    updateHoverStartAnchor,
    `function updateHover() {\n      if (!H.hc) return;\n      hideModelTip();\n      const hc = H.hc; hc.textContent = '';`
  );

  src = src.replace(
    hoverLastAnchor,
    `        const ls = add(E('div', 'last'), E('span', 'mu', '最近一次'), E('span', 'm', last.model));
        if (last.level) add(ls, E('span', 'lv ' + last.level, last.level));
        if (last.routeMismatch && last.actualModel) {
          const dr = E('span', 'rt-drift', '⚠ ' + midTrunc(last.actualModel, 16));
          dr.setAttribute('data-route-mismatch', '1');
          add(ls, dr);
        }
        add(ls, E('span', 'srcb' + (last.source === 'sub' ? ' sa' : ''), last.source === 'sub' ? '子代理' : '主会话'), E('span', 'rt num', '缓存读 ' + fmtK(last.cacheRead)));
        bindModelTip(ls, last);
        add(hc, ls);`
  );

  src = src.replace(
    closePopAnchor,
    `    function closePop() {
      hideModelTip();
      if (!H.pop) return;
      H.pop.remove(); H.pop = null;`
  );

  src = src.replace(
    renderPopStartAnchor,
    `    function renderPop() {
      const pop = H.pop; if (!pop) return;
      hideModelTip();
      const keepScroll = H.rows ? H.rows.scrollTop : 0;
      pop.textContent = '';`
  );

  src = src.replace(
    rowsScrollAnchor,
    `      add(tbl, th, rows); add(pop, tbl);
      if (typeof rows.addEventListener === 'function') rows.addEventListener('scroll', hideModelTip, { passive: true });
      H.rows = rows; rows.scrollTop = keepScroll;`
  );

  src = src.replace(
    modelCellAnchor,
    `    function modelCell(modelOrRec, levelArg, extraNote) {
      const rec = modelOrRec && typeof modelOrRec === 'object'
        ? modelOrRec
        : { model: String(modelOrRec || ''), level: levelArg || null, routeMismatch: false, actualModel: null };
      // 方案 A（一致零多余行，仅在检测到路由漂移时上行放「模型 + 档位」、下行整宽醒目展示实际路由；悬停即显 Shadow DOM 自定义浮层）
      if (rec.routeMismatch && rec.actualModel) {
        const top = add(E('div', 'mn-row'), E('div', 'mn', rec.model));
        if (rec.level) add(top, E('span', 'lv ' + rec.level, rec.level));
        const dr = E('span', 'rt-drift', '⚠ ' + midTrunc(rec.actualModel, 22));
        dr.setAttribute('data-route-mismatch', '1');
        dr.setAttribute('data-actual-model', rec.actualModel);
        const ms = add(E('div', 'ms'), dr);
        const c = cell('', [top, ms]);
        return bindModelTip(c, rec, extraNote);
      }
      const ms = E('div', 'ms'); if (rec.level) add(ms, E('span', 'lv ' + rec.level, rec.level));
      const n = E('div', 'mn', rec.model);
      const c = cell('', [n, ms]);
      return bindModelTip(c, rec, extraNote);
    }`
  );

  src = src.replace(
    pendingModelAnchor,
    `const mc = modelCell(prev ? prev.model : '当前请求', prev ? prev.level : null, '模型与实际路由以本轮回执为准');`
  );

  src = src.replace(
    stopAnchor,
    `      stop() {
        hideModelTip(); closePop(); hideHover(); closeBarMenu();`
  );

  return {
    changed: src !== rawSrc,
    tags: ['l2-custom-model-tooltip', 'hover-card-last-model-tip'],
    code: src,
  };
}

/**
 * L3 左侧边栏「运行中对话底部 2px 谷歌四色渐变光条 + 四套光学主题适配」Overlay 模块
 *
 * 双轨自适应策略：
 * - 幂等判定：若目标源码已包含 data-agy-conv-fx 与 agyConvProgressFlow，直接跳过（already-present）。
 * - Tier 1（原生深度融合）：按语义锚点无损融合进 sidebar-sections-v*.js 渲染循环，零额外 MutationObserver 开销。
 * - Tier 2（独立自包含尾挂层）：若未来上游重构 L3 内部函数导致任一锚点漂移，自动无损回退原源码并追加零外部耦合的独立尾挂 IIFE，
 *   确保未来任意版本 100% 自动生效且绝不产生半截脏代码。
 */

export const L3_GLOW_OVERLAY_SENTINEL = 'agyConvProgressFlow';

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

export function buildRunningGlowCssBlock(sidebarSelectorExpr = '${MAIN_SIDEBAR_SELECTOR}') {
  return `
/* === [AGY Local Overlay] 运行中对话底部 2px 谷歌原生渐变过渡进度光条（独占 ::after，零破坏 React DOM） === */
@keyframes agyConvProgressFlow {
  from { background-position: 0% 0; }
  to { background-position: -200% 0; }
}

/* 默认浅色兜底 Token（clean-light 同源：2px 锐利核心条 + 克制浅底柔光晕） */
${sidebarSelectorExpr} {
  --agy-fx-bar-grad: linear-gradient(90deg, #4285f4 0%, #9b72cb 25%, #d96570 50%, #9b72cb 75%, #4285f4 100%);
  --agy-fx-bar-opacity: 0.94;
  --agy-fx-glow-bottom: 0.26;
  --agy-fx-glow-edge: 0.56;
  --agy-fx-glow-near: 0.30;
  --agy-fx-glow-mid: 0.14;
  --agy-fx-glow-far: 0.04;
}

/* 主题 1：onyx-dark（原厂深色）与深色默认兜底 */
.dark ${sidebarSelectorExpr},
${sidebarSelectorExpr}[data-agy-sec-theme="dark"],
${sidebarSelectorExpr}[data-agy-theme-variant="onyx-dark"] {
  --agy-fx-bar-grad: linear-gradient(90deg, #4285f4 0%, #9b72cb 25%, #d96570 50%, #9b72cb 75%, #4285f4 100%);
  --agy-fx-bar-opacity: 0.98;
  --agy-fx-glow-bottom: 0.44;
  --agy-fx-glow-edge: 0.76;
  --agy-fx-glow-near: 0.52;
  --agy-fx-glow-mid: 0.28;
  --agy-fx-glow-far: 0.11;
}

/* 主题 2：smoked-glass（液态烟晶半透深灰玻璃） */
${sidebarSelectorExpr}[data-agy-theme-variant="smoked-glass"] {
  --agy-fx-bar-grad: linear-gradient(90deg, #4285f4 0%, #9b72cb 25%, #d96570 50%, #9b72cb 75%, #4285f4 100%);
  --agy-fx-bar-opacity: 0.98;
  --agy-fx-glow-bottom: 0.42;
  --agy-fx-glow-edge: 0.74;
  --agy-fx-glow-near: 0.48;
  --agy-fx-glow-mid: 0.25;
  --agy-fx-glow-far: 0.10;
}

/* 主题 3：midnight-sapphire（午夜蓝宝石深邃靛蓝玻璃） */
${sidebarSelectorExpr}[data-agy-theme-variant="midnight-sapphire"] {
  --agy-fx-bar-grad: linear-gradient(90deg, #4285f4 0%, #9b72cb 25%, #d96570 50%, #9b72cb 75%, #4285f4 100%);
  --agy-fx-bar-opacity: 1;
  --agy-fx-glow-bottom: 0.46;
  --agy-fx-glow-edge: 0.78;
  --agy-fx-glow-near: 0.56;
  --agy-fx-glow-mid: 0.30;
  --agy-fx-glow-far: 0.12;
}

/* 主题 4：clean-light（雾银浅色纸感高对比） */
.dark ${sidebarSelectorExpr}[data-agy-theme-variant="clean-light"],
${sidebarSelectorExpr}[data-agy-theme-variant="clean-light"] {
  --agy-fx-bar-grad: linear-gradient(90deg, #4285f4 0%, #9b72cb 25%, #d96570 50%, #9b72cb 75%, #4285f4 100%);
  --agy-fx-bar-opacity: 0.94;
  --agy-fx-glow-bottom: 0.26;
  --agy-fx-glow-edge: 0.56;
  --agy-fx-glow-near: 0.30;
  --agy-fx-glow-mid: 0.14;
  --agy-fx-glow-far: 0.04;
}

/* 运行中对话宿主锚点（保留原生背景与圆角，绝不干涉 ::before 气泡微标） */
${sidebarSelectorExpr} [data-agy-conv-fx="running"] {
  position: relative;
}

/* 仅运行中（running）对话底部 2px 谷歌原生渐变流动进度光条 */
${sidebarSelectorExpr} [data-agy-conv-fx="running"]::after {
  content: "";
  position: absolute;
  left: 6px;
  right: 6px;
  bottom: 1px;
  height: 2px;
  border-radius: 2px;
  pointer-events: none !important;
  z-index: 1;
  background-image: var(--agy-fx-bar-grad, linear-gradient(90deg, #4285f4 0%, #9b72cb 25%, #d96570 50%, #9b72cb 75%, #4285f4 100%));
  background-size: 200% 100%;
  background-repeat: repeat-x;
  background-position: 0% 0;
  -webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 14%, #000 86%, transparent 100%);
  -webkit-mask-size: 100% 100%;
  -webkit-mask-repeat: no-repeat;
  mask-image: linear-gradient(90deg, transparent 0%, #000 14%, #000 86%, transparent 100%);
  mask-size: 100% 100%;
  mask-repeat: no-repeat;
  opacity: var(--agy-fx-bar-opacity, 0.96);
  animation: agyConvProgressFlow 1.6s linear infinite;
}

@supports (mask-composite: intersect) or (-webkit-mask-composite: source-in) {
  ${sidebarSelectorExpr} [data-agy-conv-fx="running"]::after {
    bottom: 0;
    height: 8px;
    border-radius: 0;
    -webkit-mask-image:
      linear-gradient(90deg, transparent 0%, #000 14%, #000 86%, transparent 100%),
      linear-gradient(
        to top,
        rgba(0, 0, 0, var(--agy-fx-glow-bottom, 0.44)) 0px,
        rgba(0, 0, 0, var(--agy-fx-glow-edge, 0.76)) 0.75px,
        #000 1px,
        #000 3px,
        rgba(0, 0, 0, var(--agy-fx-glow-near, 0.52)) 3.4px,
        rgba(0, 0, 0, var(--agy-fx-glow-mid, 0.28)) 5.2px,
        rgba(0, 0, 0, var(--agy-fx-glow-far, 0.11)) 6.8px,
        transparent 8px
      );
    -webkit-mask-composite: source-in;
    -webkit-mask-size: 100% 100%;
    -webkit-mask-repeat: no-repeat;
    mask-image:
      linear-gradient(90deg, transparent 0%, #000 14%, #000 86%, transparent 100%),
      linear-gradient(
        to top,
        rgba(0, 0, 0, var(--agy-fx-glow-bottom, 0.44)) 0px,
        rgba(0, 0, 0, var(--agy-fx-glow-edge, 0.76)) 0.75px,
        #000 1px,
        #000 3px,
        rgba(0, 0, 0, var(--agy-fx-glow-near, 0.52)) 3.4px,
        rgba(0, 0, 0, var(--agy-fx-glow-mid, 0.28)) 5.2px,
        rgba(0, 0, 0, var(--agy-fx-glow-far, 0.11)) 6.8px,
        transparent 8px
      );
    mask-composite: intersect;
    mask-size: 100% 100%;
    mask-repeat: no-repeat;
  }
}

html[data-agy-sec-hidden="1"] ${sidebarSelectorExpr} [data-agy-conv-fx="running"]::after,
${sidebarSelectorExpr}[data-agy-fx-paused="1"] [data-agy-conv-fx="running"]::after,
[data-agy-sec-collapsed="1"] [data-agy-conv-fx="running"]::after,
[data-agy-sec-collapsed="1"][data-agy-conv-fx="running"]::after,
[data-collapsed="true"] ${sidebarSelectorExpr} [data-agy-conv-fx="running"]::after,
[aria-hidden="true"] ${sidebarSelectorExpr} [data-agy-conv-fx="running"]::after,
[hidden] ${sidebarSelectorExpr} [data-agy-conv-fx="running"]::after,
.sidebar-collapsed ${sidebarSelectorExpr} [data-agy-conv-fx="running"]::after {
  animation-play-state: paused !important;
}

@media (prefers-reduced-motion: reduce) {
  ${sidebarSelectorExpr} [data-agy-conv-fx="running"]::after {
    animation: none !important;
    background-position: 0% 0;
  }
}`;
}

function applyTier1NativeIntegration(rawSrc) {
  let src = rawSrc;

  // 1. 注入顶层常量
  src = replaceExactOnce(
    src,
    "  const SERVER_BOOT_MS_ATTR = 'data-agy-server-boot-ms';",
    [
      "  const SERVER_BOOT_MS_ATTR = 'data-agy-server-boot-ms';",
      "  const CONV_FX_ATTR = 'data-agy-conv-fx';",
      "  const THEME_VARIANT_ATTR = 'data-agy-theme-variant';",
      "  const CONV_FX_PAUSED_ATTR = 'data-agy-fx-paused';",
      "  const RESOLVED_THEME_VARIANTS = new Set(['onyx-dark', 'smoked-glass', 'midnight-sapphire', 'clean-light']);",
    ].join('\n'),
    'SERVER_BOOT_MS_ATTR'
  );

  // 2. 扩展 isDarkTheme 并补充四套光学主题探测
  src = replaceExactOnce(
    src,
    `  function isDarkTheme() {
    const body = document.body;
    const docEl = document.documentElement;
    if (body && body.classList.contains('dark')) return true;
    if (docEl && docEl.classList.contains('dark')) return true;
    if (docEl && docEl.style && docEl.style.colorScheme === 'dark') return true;
    return false;
  }`,
    `  function normalizeThemeVariantToken(raw) {
    if (typeof raw !== 'string') return '';
    const s = raw.trim().toLowerCase();
    if (!s) return '';
    if (RESOLVED_THEME_VARIANTS.has(s)) return s;
    if (s === 'smoked' || s === 'smoked-glass') return 'smoked-glass';
    if (s === 'sapphire' || s === 'midnight-sapphire') return 'midnight-sapphire';
    if (s === 'clean-light') return 'clean-light';
    if (s === 'onyx-dark') return 'onyx-dark';
    return '';
  }

  function isDarkTheme() {
    const body = document.body;
    const docEl = document.documentElement;
    const rawAttr = String(
      (docEl && docEl.getAttribute('data-theme')) ||
        (body && body.getAttribute('data-theme')) ||
        (docEl && docEl.getAttribute('data-agy-theme')) ||
        (body && body.getAttribute('data-agy-theme')) ||
        (docEl && docEl.getAttribute('data-newux-theme')) ||
        (body && body.getAttribute('data-newux-theme')) ||
        ''
    )
      .trim()
      .toLowerCase();
    if (rawAttr === 'light' || rawAttr === 'clean-light') return false;
    if (rawAttr === 'dark' || rawAttr === 'onyx-dark' || rawAttr === 'smoked-glass' || rawAttr === 'midnight-sapphire') {
      return true;
    }
    if (
      (body && (body.classList.contains('dark') || body.classList.contains('theme-dark') || body.classList.contains('vscode-dark'))) ||
      (docEl && (docEl.classList.contains('dark') || docEl.classList.contains('theme-dark') || docEl.classList.contains('vscode-dark')))
    ) {
      return true;
    }
    if (
      (body && (body.classList.contains('light') || body.classList.contains('theme-light') || body.classList.contains('vscode-light'))) ||
      (docEl && (docEl.classList.contains('light') || docEl.classList.contains('theme-light') || docEl.classList.contains('vscode-light')))
    ) {
      return false;
    }
    if (docEl && docEl.style && docEl.style.colorScheme === 'dark') return true;
    if (docEl && docEl.style && docEl.style.colorScheme === 'light') return false;
    return false;
  }

  function detectHostThemeVariant() {
    const docEl = document.documentElement;
    const body = document.body;
    const attrs = [
      docEl && docEl.getAttribute('data-agy-theme-variant'),
      body && body.getAttribute('data-agy-theme-variant'),
      docEl && docEl.getAttribute('data-agy-theme'),
      body && body.getAttribute('data-agy-theme'),
      docEl && docEl.getAttribute('data-newux-theme'),
      body && body.getAttribute('data-newux-theme'),
      docEl && docEl.getAttribute('data-theme'),
      body && body.getAttribute('data-theme'),
    ];
    for (let i = 0; i < attrs.length; i += 1) {
      const hit = normalizeThemeVariantToken(attrs[i]);
      if (hit) return hit;
    }
    const hosts = [docEl, body];
    for (let i = 0; i < hosts.length; i += 1) {
      const h = hosts[i];
      if (!h || !h.classList) continue;
      if (h.classList.contains('smoked-glass')) return 'smoked-glass';
      if (h.classList.contains('midnight-sapphire')) return 'midnight-sapphire';
      if (h.classList.contains('clean-light')) return 'clean-light';
      if (h.classList.contains('onyx-dark')) return 'onyx-dark';
    }
    return isDarkTheme() ? 'onyx-dark' : 'clean-light';
  }`,
    'isDarkTheme'
  );

  // 3. 在 inspectCanvasChild 前注入运行态 DOM 行信号识别器
  src = replaceExactOnce(
    src,
    '  function inspectCanvasChild(el) {',
    `  const ROW_ACTION_IGNORE_SELECTOR = [
    '[data-agy-injected="1"]',
    '.agy-row-actions',
    'button[aria-label*="delete" i]',
    'button[aria-label*="remove" i]',
    'button[aria-label*="archive" i]',
    'button[aria-label*="删除"]',
    'button[aria-label*="移除"]',
    'button[aria-label*="归档"]',
  ].join(', ');
  const ROW_RUNNING_SELECTOR = [
    '[data-testid="status-loading-spinner"]',
    '[data-agent-state-dot]',
    '[aria-label="Stop execution"]',
    '[aria-label="停止执行"]',
    '[data-status="running"]',
    '[data-agent-state="running"]',
    '[data-active="true"]',
    '.animate-pulse',
  ].join(', ');
  const ROW_BG_RUNNING_SELECTOR = '[data-testid="status-task-running"], [data-agent-state-caret]';

  function isIgnoredStatusNode(node) {
    if (!node || node.nodeType !== 1) return true;
    if (typeof node.closest === 'function' && node.closest(ROW_ACTION_IGNORE_SELECTOR)) return true;
    return false;
  }

  function hasMatchingStatusNode(el, selector) {
    if (!el || el.nodeType !== 1) return false;
    if (typeof el.matches === 'function' && el.matches(selector) && !isIgnoredStatusNode(el)) {
      return true;
    }
    const found = typeof el.querySelectorAll === 'function' ? el.querySelectorAll(selector) : [];
    for (let i = 0; i < found.length; i += 1) {
      if (!isIgnoredStatusNode(found[i])) return true;
    }
    return false;
  }

  function detectRowDomStatusSignals(el, cascadeIdHint) {
    if (!el || el.nodeType !== 1) {
      return { cascadeId: cascadeIdHint || '', rowRunning: false, rowBgRunning: false };
    }
    const rowRunning = hasMatchingStatusNode(el, ROW_RUNNING_SELECTOR);
    const rowBgRunning = !rowRunning && hasMatchingStatusNode(el, ROW_BG_RUNNING_SELECTOR);
    const cascadeId = cascadeIdHint || extractStandaloneCascadeId(el);
    return { cascadeId, rowRunning, rowBgRunning };
  }

  function inspectCanvasChild(el) {`,
    'inspectCanvasChild'
  );

  // 4. 在 buildInjectedCss() 结尾注入四套光学主题 Token 与 2px 谷歌四色渐变光条样式
  src = replaceExactOnce(
    src,
    `.agy-sec-header[data-agy-sec-state="collapsed"]:not([data-agy-sec-fold-status="none"]) .agy-sec-header-btn {
  color: var(--foreground, inherit);
}
\`;
  }`,
    `.agy-sec-header[data-agy-sec-state="collapsed"]:not([data-agy-sec-fold-status="none"]) .agy-sec-header-btn {
  color: var(--foreground, inherit);
}
${buildRunningGlowCssBlock('${MAIN_SIDEBAR_SELECTOR}')}
\`;
  }`,
    'buildInjectedCss_tail'
  );

  // 5. 注入光条同步引擎函数
  src = replaceExactOnce(
    src,
    `    function isExpandAllProjectConvosEnabled() {
      const l3 = getStudioL3Prefs();
      return Boolean(l3 && l3.expandAllProjectConvos === true);
    }`,
    `    function isExpandAllProjectConvosEnabled() {
      const l3 = getStudioL3Prefs();
      return Boolean(l3 && l3.expandAllProjectConvos === true);
    }

    function isSessionStatusGlowEnabled() {
      const l3 = getStudioL3Prefs();
      return !(l3 && l3.sessionStatusGlow === false);
    }

    function resolveActiveThemeVariant() {
      const l3 = getStudioL3Prefs();
      const configured =
        l3 && typeof l3.themeVariant === 'string' ? l3.themeVariant.trim().toLowerCase() : 'auto';
      if (RESOLVED_THEME_VARIANTS.has(configured)) {
        return configured;
      }
      return detectHostThemeVariant();
    }

    function clearAllConversationFxAttrs(scopeRoot) {
      const root = scopeRoot && typeof scopeRoot.querySelectorAll === 'function' ? scopeRoot : document;
      if (!root) return;
      if (root.nodeType === 1 && root.hasAttribute(CONV_FX_ATTR)) {
        removeAttrIfPresent(root, CONV_FX_ATTR);
      }
      const marked = root.querySelectorAll(\`[\${CONV_FX_ATTR}]\`);
      for (let i = 0; i < marked.length; i += 1) {
        removeAttrIfPresent(marked[i], CONV_FX_ATTR);
      }
    }

    function syncSidebarFxPausedState(sidebarEl) {
      if (!sidebarEl || sidebarEl.nodeType !== 1) return;
      const isCollapsedHost = Boolean(
        sidebarEl.getAttribute('aria-hidden') === 'true' ||
          sidebarEl.hasAttribute('hidden') ||
          sidebarEl.getAttribute('data-collapsed') === 'true' ||
          (typeof sidebarEl.closest === 'function' &&
            sidebarEl.closest('[data-collapsed="true"], [aria-hidden="true"], [hidden], .sidebar-collapsed'))
      );
      if (isCollapsedHost) {
        setAttrIfDiff(sidebarEl, CONV_FX_PAUSED_ATTR, '1');
      } else {
        removeAttrIfPresent(sidebarEl, CONV_FX_PAUSED_ATTR);
      }
    }

    function resolveConversationFxState(wrapperEl, rowTargetEl, infoHint, bridgeSnap) {
      const scanEl = wrapperEl || rowTargetEl;
      const cascadeId =
        (infoHint && infoHint.cascadeId) ||
        (rowTargetEl ? extractStandaloneCascadeId(rowTargetEl) : '') ||
        (wrapperEl && wrapperEl !== rowTargetEl ? extractStandaloneCascadeId(wrapperEl) : '');
      const bridgeConv =
        cascadeId && bridgeSnap && bridgeSnap.conversations && typeof bridgeSnap.conversations === 'object'
          ? bridgeSnap.conversations[cascadeId] || null
          : null;
      const sig = infoHint || detectRowDomStatusSignals(scanEl, cascadeId);
      const isStale = Boolean(bridgeConv && bridgeConv.staleInterrupted);
      const isRunning = Boolean(
        (bridgeConv && (bridgeConv.running || bridgeConv.bgRunning)) ||
          (!isStale && (sig.rowRunning || sig.rowBgRunning))
      );
      return isRunning ? 'running' : '';
    }

    function syncConversationRowStatusFx(sidebarEl, canvas, bridgeSnap, inspectedList) {
      if (!sidebarEl || sidebarEl.nodeType !== 1) return;
      syncSidebarFxPausedState(sidebarEl);
      if (!isSessionStatusGlowEnabled()) {
        clearAllConversationFxAttrs(sidebarEl);
        return;
      }

      const handledTargets = new Set();

      if (Array.isArray(inspectedList)) {
        for (let i = 0; i < inspectedList.length; i += 1) {
          const entry = inspectedList[i];
          if (!entry || !entry.el || !entry.info) continue;
          if (entry.info.type !== 'row' && entry.info.type !== 'standalone-row') continue;
          const wrapperEl = entry.el;
          if (wrapperEl.getAttribute('data-agy-injected') === '1') continue;
          const innerRow =
            typeof wrapperEl.matches === 'function' && wrapperEl.matches('[data-testid="conversation-row-sidebar"]')
              ? wrapperEl
              : typeof wrapperEl.querySelector === 'function'
                ? wrapperEl.querySelector('[data-testid="conversation-row-sidebar"]')
                : null;
          const rowTargetEl = innerRow || wrapperEl;
          if (rowTargetEl !== wrapperEl) {
            removeAttrIfPresent(wrapperEl, CONV_FX_ATTR);
          }
          const fx = resolveConversationFxState(wrapperEl, rowTargetEl, entry.info, bridgeSnap);
          if (fx) setAttrIfDiff(rowTargetEl, CONV_FX_ATTR, fx);
          else removeAttrIfPresent(rowTargetEl, CONV_FX_ATTR);
          handledTargets.add(rowTargetEl);
        }
      }

      const allRowEls =
        typeof sidebarEl.querySelectorAll === 'function'
          ? sidebarEl.querySelectorAll('[data-testid="conversation-row-sidebar"]')
          : [];
      for (let i = 0; i < allRowEls.length; i += 1) {
        const rowEl = allRowEls[i];
        if (!rowEl || handledTargets.has(rowEl)) continue;
        if (typeof rowEl.closest === 'function' && rowEl.closest(\`[data-agy-injected="1"], \${SETTINGS_EXCLUDE_SELECTOR}\`)) {
          continue;
        }
        const wrapperEl =
          (typeof rowEl.closest === 'function' &&
            rowEl.closest('[data-sidebar-section-id], [data-sidebar-row-id], [data-index]')) ||
          rowEl;
        const scanHost = wrapperEl && sidebarEl.contains(wrapperEl) ? wrapperEl : rowEl;
        if (scanHost !== rowEl) {
          removeAttrIfPresent(scanHost, CONV_FX_ATTR);
        }
        const fx = resolveConversationFxState(scanHost, rowEl, null, bridgeSnap);
        if (fx) setAttrIfDiff(rowEl, CONV_FX_ATTR, fx);
        else removeAttrIfPresent(rowEl, CONV_FX_ATTR);
        handledTargets.add(rowEl);
      }

      if (!Array.isArray(inspectedList) && canvas && canvas.children) {
        const children = canvas.children;
        for (let i = 0; i < children.length; i += 1) {
          const ch = children[i];
          if (!ch || ch.nodeType !== 1 || handledTargets.has(ch)) continue;
          if (ch.getAttribute('data-agy-injected') === '1') continue;
          if (ch.getAttribute('data-sidebar-section-id') === null) continue;
          if (typeof ch.querySelector === 'function' && ch.querySelector('[data-testid="conversation-row-sidebar"]')) {
            continue;
          }
          const txt = String(ch.textContent || '').trim();
          if (EMPTY_CONVO_PLACEHOLDER_RE.test(txt)) {
            removeAttrIfPresent(ch, CONV_FX_ATTR);
            continue;
          }
          const info = inspectCanvasChild(ch);
          if (info.type !== 'row' && info.type !== 'standalone-row') continue;
          const fx = resolveConversationFxState(ch, ch, info, bridgeSnap);
          if (fx) setAttrIfDiff(ch, CONV_FX_ATTR, fx);
          else removeAttrIfPresent(ch, CONV_FX_ATTR);
          handledTargets.add(ch);
        }
      }

      const staleMarked =
        typeof sidebarEl.querySelectorAll === 'function' ? sidebarEl.querySelectorAll(\`[\${CONV_FX_ATTR}]\`) : [];
      for (let i = 0; i < staleMarked.length; i += 1) {
        if (!handledTargets.has(staleMarked[i])) {
          removeAttrIfPresent(staleMarked[i], CONV_FX_ATTR);
        }
      }
    }`,
    'isExpandAllProjectConvosEnabled'
  );

  // 6. themeObserver 监听扩展
  src = replaceExactOnce(
    src,
    `          const nextTheme = isDarkTheme() ? 'dark' : 'light';
          if (sidebarEl.getAttribute('data-agy-sec-theme') !== nextTheme) {
            scheduleRender();
          }
        });
      }
      themeObserver.disconnect();
      if (document.documentElement) {
        themeObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['class', 'style', 'data-agy-theme', 'data-newux-theme', FOLDER_STATUS_REV_ATTR],
        });
      }
      if (document.body) {
        themeObserver.observe(document.body, {
          attributes: true,
          attributeFilter: ['class', 'style', 'data-agy-theme', 'data-newux-theme'],
        });
      }`,
    `          const nextTheme = isDarkTheme() ? 'dark' : 'light';
          const nextVariant = resolveActiveThemeVariant();
          if (
            sidebarEl.getAttribute('data-agy-sec-theme') !== nextTheme ||
            sidebarEl.getAttribute(THEME_VARIANT_ATTR) !== nextVariant
          ) {
            scheduleRender();
          }
        });
      }
      themeObserver.disconnect();
      if (document.documentElement) {
        themeObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['class', 'style', 'data-theme', 'data-agy-theme', 'data-agy-theme-variant', 'data-newux-theme', FOLDER_STATUS_REV_ATTR],
        });
      }
      if (document.body) {
        themeObserver.observe(document.body, {
          attributes: true,
          attributeFilter: ['class', 'style', 'data-theme', 'data-agy-theme', 'data-agy-theme-variant', 'data-newux-theme'],
        });
      }`,
    'themeObserver'
  );

  // 7. clearLayoutEffects 清理扩展
  src = replaceExactOnce(
    src,
    `        if (removeToolbar) {
          removeAttrIfPresent(sidebarEl, MAIN_SIDEBAR_HOST_ATTR);
        }`,
    `        if (removeToolbar) {
          removeAttrIfPresent(sidebarEl, THEME_VARIANT_ATTR);
          removeAttrIfPresent(sidebarEl, CONV_FX_PAUSED_ATTR);
          removeAttrIfPresent(sidebarEl, MAIN_SIDEBAR_HOST_ATTR);
          clearAllConversationFxAttrs(sidebarEl);
        }`,
    'clearLayoutEffects'
  );

  // 8. 渲染主函数各分支挂载光条与主题属性
  src = replaceExactOnce(
    src,
    `        const theme = isDarkTheme() ? 'dark' : 'light';
        const urlActiveProjectId = getUrlActiveProjectId();`,
    `        const theme = isDarkTheme() ? 'dark' : 'light';
        const themeVariant = resolveActiveThemeVariant();
        const urlActiveProjectId = getUrlActiveProjectId();`,
    'render_entry_themeVariant'
  );

  src = replaceExactOnce(
    src,
    `          clearLayoutEffects(sidebarEl, canvas, false);
          setAttrIfDiff(sidebarEl, 'data-agy-sec-theme', theme);
          syncToolbar(sidebarEl, canvas, false, false);
          state.lastVirtualizerSyncMs = 0;
          const nativeFoldSummary = syncNativeCollapsedFolderBadges(canvas, urlActiveProjectId);`,
    `          clearLayoutEffects(sidebarEl, canvas, false);
          setAttrIfDiff(sidebarEl, 'data-agy-sec-theme', theme);
          setAttrIfDiff(sidebarEl, THEME_VARIANT_ATTR, themeVariant);
          syncToolbar(sidebarEl, canvas, false, false);
          state.lastVirtualizerSyncMs = 0;
          const nativeFoldSummary = syncNativeCollapsedFolderBadges(canvas, urlActiveProjectId);
          syncConversationRowStatusFx(sidebarEl, canvas, readFolderStatusBridgeSnapshot(), null);`,
    'render_disabled_branch'
  );

  const officialFilterAnchorV280 = `          clearLayoutEffects(sidebarEl, canvas, false);
          setAttrIfDiff(sidebarEl, 'data-agy-sec-theme', theme);
          setAttrIfDiff(sidebarEl, 'data-agy-sec-filter-bypass', officialFilterState.reasons.join(','));
          syncToolbar(sidebarEl, canvas, false, false);
          const hintMode = officialFilterState.inboxModeActive
            ? 'inbox'
            : (officialFilterState.nonProjectGroupByMode || (officialFilterState.statusGroupByActive ? 'status' : ''));
          syncGroupByStatusHint(sidebarEl, hintMode);
          state.lastVirtualizerSyncMs = 0;
          state.lastVirtualizerFound = null;
          if (wasActiveBeforeBypass) {
            runInMainWorld(mwSyncVirtualizer, [false]);
          }
          const nativeFoldSummary = syncNativeCollapsedFolderBadges(canvas, urlActiveProjectId);`;

  const officialFilterAnchorV250 = `          clearLayoutEffects(sidebarEl, canvas, false);
          setAttrIfDiff(sidebarEl, 'data-agy-sec-theme', theme);
          setAttrIfDiff(sidebarEl, 'data-agy-sec-filter-bypass', officialFilterState.reasons.join(','));
          syncToolbar(sidebarEl, canvas, false, false);
          syncGroupByStatusHint(sidebarEl, Boolean(officialFilterState.statusGroupByActive));
          state.lastVirtualizerSyncMs = 0;
          state.lastVirtualizerFound = null;
          if (wasActiveBeforeBypass) {
            runInMainWorld(mwSyncVirtualizer, [false]);
          }
          const nativeFoldSummary = syncNativeCollapsedFolderBadges(canvas, urlActiveProjectId);`;

  const officialFilterAnchorLegacy = `          clearLayoutEffects(sidebarEl, canvas, false);
          setAttrIfDiff(sidebarEl, 'data-agy-sec-theme', theme);
          setAttrIfDiff(sidebarEl, 'data-agy-sec-filter-bypass', officialFilterState.reasons.join(','));
          syncToolbar(sidebarEl, canvas, false, false);
          state.lastVirtualizerSyncMs = 0;
          state.lastVirtualizerFound = null;
          if (wasActiveBeforeBypass) {
            runInMainWorld(mwSyncVirtualizer, [false]);
          }
          const nativeFoldSummary = syncNativeCollapsedFolderBadges(canvas, urlActiveProjectId);`;

  if (src.includes(officialFilterAnchorV280)) {
    src = replaceExactOnce(
      src,
      officialFilterAnchorV280,
      `          clearLayoutEffects(sidebarEl, canvas, false);
          setAttrIfDiff(sidebarEl, 'data-agy-sec-theme', theme);
          setAttrIfDiff(sidebarEl, THEME_VARIANT_ATTR, themeVariant);
          setAttrIfDiff(sidebarEl, 'data-agy-sec-filter-bypass', officialFilterState.reasons.join(','));
          syncToolbar(sidebarEl, canvas, false, false);
          const hintMode = officialFilterState.inboxModeActive
            ? 'inbox'
            : (officialFilterState.nonProjectGroupByMode || (officialFilterState.statusGroupByActive ? 'status' : ''));
          syncGroupByStatusHint(sidebarEl, hintMode);
          state.lastVirtualizerSyncMs = 0;
          state.lastVirtualizerFound = null;
          if (wasActiveBeforeBypass) {
            runInMainWorld(mwSyncVirtualizer, [false]);
          }
          const nativeFoldSummary = syncNativeCollapsedFolderBadges(canvas, urlActiveProjectId);
          syncConversationRowStatusFx(sidebarEl, canvas, readFolderStatusBridgeSnapshot(), null);`,
      'render_official_filter_branch'
    );
  } else if (src.includes(officialFilterAnchorV250)) {
    src = replaceExactOnce(
      src,
      officialFilterAnchorV250,
      `          clearLayoutEffects(sidebarEl, canvas, false);
          setAttrIfDiff(sidebarEl, 'data-agy-sec-theme', theme);
          setAttrIfDiff(sidebarEl, THEME_VARIANT_ATTR, themeVariant);
          setAttrIfDiff(sidebarEl, 'data-agy-sec-filter-bypass', officialFilterState.reasons.join(','));
          syncToolbar(sidebarEl, canvas, false, false);
          syncGroupByStatusHint(sidebarEl, Boolean(officialFilterState.statusGroupByActive));
          state.lastVirtualizerSyncMs = 0;
          state.lastVirtualizerFound = null;
          if (wasActiveBeforeBypass) {
            runInMainWorld(mwSyncVirtualizer, [false]);
          }
          const nativeFoldSummary = syncNativeCollapsedFolderBadges(canvas, urlActiveProjectId);
          syncConversationRowStatusFx(sidebarEl, canvas, readFolderStatusBridgeSnapshot(), null);`,
      'render_official_filter_branch'
    );
  } else {
    src = replaceExactOnce(
      src,
      officialFilterAnchorLegacy,
      `          clearLayoutEffects(sidebarEl, canvas, false);
          setAttrIfDiff(sidebarEl, 'data-agy-sec-theme', theme);
          setAttrIfDiff(sidebarEl, THEME_VARIANT_ATTR, themeVariant);
          setAttrIfDiff(sidebarEl, 'data-agy-sec-filter-bypass', officialFilterState.reasons.join(','));
          syncToolbar(sidebarEl, canvas, false, false);
          state.lastVirtualizerSyncMs = 0;
          state.lastVirtualizerFound = null;
          if (wasActiveBeforeBypass) {
            runInMainWorld(mwSyncVirtualizer, [false]);
          }
          const nativeFoldSummary = syncNativeCollapsedFolderBadges(canvas, urlActiveProjectId);
          syncConversationRowStatusFx(sidebarEl, canvas, readFolderStatusBridgeSnapshot(), null);`,
      'render_official_filter_branch'
    );
  }

  src = replaceExactOnce(
    src,
    `          clearLayoutEffects(sidebarEl, canvas, false);
          removeProjectFoldBadgesFromCanvas(canvas);
          syncToolbar(sidebarEl, canvas, false, false);
          state.lastVirtualizerSyncMs = 0;`,
    `          clearLayoutEffects(sidebarEl, canvas, false);
          removeProjectFoldBadgesFromCanvas(canvas);
          setAttrIfDiff(sidebarEl, 'data-agy-sec-theme', theme);
          setAttrIfDiff(sidebarEl, THEME_VARIANT_ATTR, themeVariant);
          syncToolbar(sidebarEl, canvas, false, false);
          syncConversationRowStatusFx(sidebarEl, canvas, bridgeSnap, inspectedList);
          state.lastVirtualizerSyncMs = 0;`,
    'render_l2_filter_bypass_branch'
  );

  src = replaceExactOnce(
    src,
    `        setAttrIfDiff(sidebarEl, 'data-agy-sec-active', '1');
        setAttrIfDiff(sidebarEl, 'data-agy-sec-theme', theme);
        syncSidebarCanvasMark(sidebarEl, canvas);`,
    `        setAttrIfDiff(sidebarEl, 'data-agy-sec-active', '1');
        setAttrIfDiff(sidebarEl, 'data-agy-sec-theme', theme);
        setAttrIfDiff(sidebarEl, THEME_VARIANT_ATTR, themeVariant);
        syncSidebarCanvasMark(sidebarEl, canvas);`,
    'render_active_mark'
  );

  src = replaceExactOnce(
    src,
    `        syncTaskbarBadge(bridgeSnap);
        projectRowsByPid.forEach((rows, pid) => {
          recordExpandedProjectDomStats(pid, rows, urlActiveProjectId);
        });`,
    `        syncTaskbarBadge(bridgeSnap);
        projectRowsByPid.forEach((rows, pid) => {
          recordExpandedProjectDomStats(pid, rows, urlActiveProjectId);
        });
        syncConversationRowStatusFx(sidebarEl, canvas, bridgeSnap, inspectedList);`,
    'render_active_sync_fx'
  );

  src = replaceExactOnce(
    src,
    `      clearLayoutEffects(sidebarEl, canvas, true);
      if (prevHostEl && prevHostEl !== sidebarEl) {
        removeAttrIfPresent(prevHostEl, MAIN_SIDEBAR_HOST_ATTR);`,
    `      clearLayoutEffects(sidebarEl, canvas, true);
      clearAllConversationFxAttrs(document);
      if (prevHostEl && prevHostEl !== sidebarEl) {
        removeAttrIfPresent(prevHostEl, THEME_VARIANT_ATTR);
        removeAttrIfPresent(prevHostEl, CONV_FX_PAUSED_ATTR);
        removeAttrIfPresent(prevHostEl, MAIN_SIDEBAR_HOST_ATTR);`,
    'destroy_cleanup'
  );

  return src;
}

export function buildTier2StandaloneGlowTail() {
  const standaloneCss = JSON.stringify(buildRunningGlowCssBlock('[data-agy-main-sidebar="1"]'));
  return `
/* === [AGY Local Overlay · Tier 2 Standalone Fallback] 左栏运行中四色光条独立尾挂层 === */
;(function initAgyStandaloneSidebarRunningGlow(globalScope) {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__AGY_STANDALONE_RUNNING_GLOW_ACTIVE__) return;
  window.__AGY_STANDALONE_RUNNING_GLOW_ACTIVE__ = true;

  const STYLE_ID = 'agy-local-overlay-running-glow-style';
  const BRIDGE_ID = 'agy-sidebar-folder-status-bridge';
  const CONV_FX_ATTR = 'data-agy-conv-fx';
  const THEME_VARIANT_ATTR = 'data-agy-theme-variant';
  const HOST_ATTR = 'data-agy-main-sidebar';
  const THEMES = new Set(['onyx-dark', 'smoked-glass', 'midnight-sapphire', 'clean-light']);
  const RUN_SEL = '[data-testid="status-loading-spinner"], [data-agent-state-dot], [aria-label="Stop execution"], [aria-label="停止执行"], [data-status="running"], [data-agent-state="running"], [data-active="true"], [data-testid="status-task-running"], [data-agent-state-caret], .animate-pulse';
  const CSS_TEXT = ${standaloneCss};

  function getL3Prefs() {
    try {
      const p = (globalScope && globalScope.__AGY_STUDIO_LAYER_PREFS__) || window.__AGY_STUDIO_LAYER_PREFS__;
      return p && p.l3 && typeof p.l3 === 'object' ? p.l3 : null;
    } catch (_) {
      return null;
    }
  }

  function detectTheme() {
    const l3 = getL3Prefs();
    const cfg = l3 && typeof l3.themeVariant === 'string' ? l3.themeVariant.trim().toLowerCase() : 'auto';
    if (THEMES.has(cfg)) return cfg;
    const docEl = document.documentElement;
    const body = document.body;
    for (const el of [docEl, body]) {
      if (!el) continue;
      for (const a of ['data-agy-theme-variant', 'data-agy-theme', 'data-newux-theme', 'data-theme']) {
        const v = String(el.getAttribute(a) || '').trim().toLowerCase();
        if (THEMES.has(v)) return v;
        if (v === 'light') return 'clean-light';
        if (v === 'dark') return 'onyx-dark';
      }
      if (el.classList && (el.classList.contains('dark') || el.classList.contains('vscode-dark'))) return 'onyx-dark';
    }
    return 'onyx-dark';
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const head = document.head || document.documentElement;
    if (!head) return;
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = CSS_TEXT;
    head.appendChild(st);
  }

  function readBridgeConvs() {
    try {
      const el = document.getElementById(BRIDGE_ID);
      if (!el || !el.textContent) return null;
      const parsed = JSON.parse(el.textContent);
      return parsed && parsed.conversations ? parsed.conversations : null;
    } catch (_) {
      return null;
    }
  }

  function extractCid(el) {
    if (!el || typeof el.querySelector !== 'function') return '';
    const raw = el.getAttribute('data-cascade-id') || el.getAttribute('data-conversation-id') || '';
    if (raw) return raw.trim().toLowerCase();
    const link = el.tagName === 'A' ? el : el.querySelector('a[href*="/c/"]');
    const href = link ? String(link.getAttribute('href') || '') : '';
    const m = href.match(/\\/c\\/([0-9a-f-]{32,36})/i);
    return m ? m[1].toLowerCase() : '';
  }

  function syncGlow() {
    ensureStyle();
    const sidebar = document.querySelector('[data-agy-main-sidebar="1"]') ||
      document.querySelector('[data-testid="main-sidebar"], aside, nav');
    if (!sidebar) return;
    if (sidebar.getAttribute(HOST_ATTR) !== '1') sidebar.setAttribute(HOST_ATTR, '1');
    const variant = detectTheme();
    if (sidebar.getAttribute(THEME_VARIANT_ATTR) !== variant) {
      sidebar.setAttribute(THEME_VARIANT_ATTR, variant);
    }
    const l3 = getL3Prefs();
    if (l3 && l3.sessionStatusGlow === false) {
      for (const n of sidebar.querySelectorAll('[' + CONV_FX_ATTR + ']')) n.removeAttribute(CONV_FX_ATTR);
      return;
    }
    const convs = readBridgeConvs();
    const seen = new Set();
    for (const row of sidebar.querySelectorAll('[data-testid="conversation-row-sidebar"]')) {
      seen.add(row);
      const cid = extractCid(row);
      const bc = cid && convs ? convs[cid] : null;
      const running = Boolean((bc && (bc.running || bc.bgRunning)) || (!(bc && bc.staleInterrupted) && row.querySelector(RUN_SEL)));
      if (running) {
        if (row.getAttribute(CONV_FX_ATTR) !== 'running') row.setAttribute(CONV_FX_ATTR, 'running');
      } else if (row.hasAttribute(CONV_FX_ATTR)) {
        row.removeAttribute(CONV_FX_ATTR);
      }
    }
    for (const old of sidebar.querySelectorAll('[' + CONV_FX_ATTR + ']')) {
      if (!seen.has(old)) old.removeAttribute(CONV_FX_ATTR);
    }
  }

  let rafId = 0;
  function schedule() {
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      syncGlow();
    });
  }

  function boot() {
    syncGlow();
    const obs = new MutationObserver(schedule);
    obs.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'data-status', 'data-agent-state', 'data-active', 'data-agy-folder-status-rev', 'data-theme', 'data-agy-theme', 'data-agy-theme-variant'],
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
`;
}

export function transformL3SidebarSource(rawSrc, options = {}) {
  if (rawSrc.includes(L3_GLOW_OVERLAY_SENTINEL) && rawSrc.includes('data-agy-conv-fx')) {
    return { changed: false, mode: 'already-present', code: rawSrc };
  }

  if (options.forceTier2 !== true) {
    try {
      const tier1 = applyTier1NativeIntegration(rawSrc);
      return { changed: true, mode: 'tier1-native', code: tier1 };
    } catch (tier1Err) {
      const tier2 = `${rawSrc.trimEnd()}\n${buildTier2StandaloneGlowTail()}`;
      return {
        changed: true,
        mode: 'tier2-standalone-fallback',
        fallbackReason: tier1Err && tier1Err.message ? tier1Err.message : String(tier1Err),
        code: tier2,
      };
    }
  }

  return {
    changed: true,
    mode: 'tier2-standalone-forced',
    code: `${rawSrc.trimEnd()}\n${buildTier2StandaloneGlowTail()}`,
  };
}

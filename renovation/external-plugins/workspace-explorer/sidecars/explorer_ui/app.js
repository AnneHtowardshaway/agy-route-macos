(() => {
  'use strict';

  /* ==================== 常量与默认设置 ==================== */
  const COMPACT_TOPBAR_BREAKPOINT = 760;
  const NARROW_BREAKPOINT = 520;
  const ULTRA_NARROW_BREAKPOINT = 360;
  const HOT_RELOAD_POLL_MS = 2000;
  const TREE_WIDTH_KEY = 'agy_we_tree_width_v1';
  const RECENT_FILES_KEY = 'agy_we_recent_files_v1';
  const OPEN_IN_HOST_TAB_KEY = 'agy_we_open_in_host_tab_v1';
  const MAX_RENDER_CODE_LINES = 5000;

  /* 宿主原生 fileView 可直接渲染的常见媒体/文档类二进制扩展名 */
  const HOST_PREVIEWABLE_BINARY_EXTS = new Set([
    '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp', '.pdf',
    '.mp4', '.mov', '.mp3', '.wav',
  ]);
  /* 不适合强推给原生代码/文档 Tab 的归档与编译二进制扩展名 */
  const NON_PREVIEWABLE_BINARY_EXTS = new Set([
    '.zip', '.tar', '.gz', '.bz2', '.xz', '.7z', '.rar', '.asar', '.dmg', '.pkg',
    '.woff', '.woff2', '.ttf', '.otf', '.eot', '.exe', '.dll', '.dylib', '.so',
    '.node', '.o', '.a', '.class', '.pyc', '.wasm', '.bin',
  ]);

  const THEME_LIST = [
    { id: 'follow-host', label: '跟随 Antigravity 全局主题', desc: '推荐 · 自动同步宿主明暗色板' },
    { id: 'onyx-dark', label: 'Onyx Dark', desc: '原厂深色' },
    { id: 'smoked-glass', label: '液态烟晶 Smoked', desc: 'HUD 3D 高光玻璃' },
    { id: 'midnight-sapphire', label: '午夜蓝宝石', desc: 'HUD T2 海洋靛蓝' },
    { id: 'clean-light', label: 'Clean Light 雾银', desc: '浅色高对比纸感' },
  ];

  const DEFAULT_SETTINGS = {
    enabled: true,
    themeVariant: 'follow-host',
    pinnedWorkspaces: [],
    openInHostTab: true,
    doubleClickAction: 'finder',
    defaultCopyFormat: 'relative',
    selectionPopoverEnabled: true,
    changesDiffEnabled: true,
    collapsedBadgesEnabled: true,
    showIgnoredDirs: false,
    ignoredDirs: ['.git', 'node_modules', 'dist', '.DS_Store', '__pycache__', '.next', '.nuxt', 'target', 'build'],
    density: 'comfortable',
    markdownFontSize: 14,
    codeWrapLines: false,
    updatedAt: 0,
    updatedBy: 'default',
  };

  /* ==================== 内联矢量图标（100% 离线零外链） ==================== */
  const FALLBACK_FOLDER_CLOSED_SVG =
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="#90a4ae" aria-hidden="true"><path d="m6.922 3.768-.644-.536A1 1 0 0 0 5.638 3H2a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1H7.562a1 1 0 0 1-.64-.232"/></svg>';
  const FALLBACK_FOLDER_OPEN_SVG =
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="#90a4ae" aria-hidden="true"><path d="M14.483 6H4.721a1 1 0 0 0-.949.684L2 12V5h12a1 1 0 0 0-1-1H7.562a1 1 0 0 1-.64-.232l-.644-.536A1 1 0 0 0 5.638 3H2a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h11l2.403-5.606A1 1 0 0 0 14.483 6"/></svg>';

  /**
   * 统一渲染 Material Icon Theme 官方彩色文件夹图标（含展开/收起切换、斜杠合并路径末段匹配、根目录图标及安全回退）
   */
  function renderMaterialFolderIcon(folderName, isOpen = false, extraClass = '', opts = null) {
    const api = window.AGY_MATERIAL_FOLDER_ICONS;
    if (api && typeof api.renderFolderIcon === 'function') {
      return api.renderFolderIcon(folderName, Boolean(isOpen), extraClass || '', opts || undefined);
    }
    const cls = extraClass
      ? `file-ico mi-folder-ico mi-folder-fallback ${extraClass}`
      : 'file-ico mi-folder-ico mi-folder-fallback';
    const id = opts && opts.isRoot ? (isOpen ? 'folder-root-open' : 'folder-root') : (isOpen ? 'folder-open' : 'folder');
    return `<span class="${cls}" data-mi-folder="${id}" aria-hidden="true">${isOpen ? FALLBACK_FOLDER_OPEN_SVG : FALLBACK_FOLDER_CLOSED_SVG}</span>`;
  }

  const ICO = {
    chevDown: '<svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5"/></svg>',
    chevRight: '<svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4.5 3 7.5 6 4.5 9"/></svg>',
    search: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.6"/><path d="m10.5 10.5 3 3"/></svg>',
    finder: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2" width="12" height="12" rx="3"/><path d="M8.4 2.2c-.8 2.4-.9 4.7-.4 6.6h1.6"/><path d="M5.4 5.5v1.1M10.6 5.5v1.1"/><path d="M5.2 10.6c1.4 1.1 4.2 1.1 5.6 0"/></svg>',
    copy: '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.6"/><path d="M3.5 10.5H3a1.5 1.5 0 0 1-1.5-1.5V3A1.5 1.5 0 0 1 3 1.5h6A1.5 1.5 0 0 1 10.5 3v.5"/></svg>',
    spark: '<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 1.2 9.7 6.3 14.8 8 9.7 9.7 8 14.8 6.3 9.7 1.2 8 6.3 6.3 8 1.2Z"/></svg>',
    expandAll: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4.5 6 8 2.8 11.5 6M4.5 10 8 13.2 11.5 10"/></svg>',
    collapseAll: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M4.5 3.2 8 6.4 11.5 3.2M4.5 12.8 8 9.6 11.5 12.8"/></svg>',
    eye: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M1.6 8s2.4-4.2 6.4-4.2S14.4 8 14.4 8s-2.4 4.2-6.4 4.2S1.6 8 1.6 8Z"/><circle cx="8" cy="8" r="1.8"/></svg>',
    refresh: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M13.4 8a5.4 5.4 0 1 1-1.4-3.6"/><path d="M13.4 2.4v2.8h-2.8"/></svg>',
    locate: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="3.8"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2"/></svg>',
    palette: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M8 2a6 6 0 1 0 0 12h1a1.5 1.5 0 0 0 0-3h-.6a1.4 1.4 0 0 1 0-2.8H11a3 3 0 0 0 3-3A6 6 0 0 0 8 2Z"/><circle cx="5.4" cy="6.2" r=".7" fill="currentColor"/><circle cx="8" cy="4.8" r=".7" fill="currentColor"/><circle cx="10.8" cy="6.1" r=".7" fill="currentColor"/></svg>',
    sidebar: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M10 2.5v11"/></svg>',
    external: '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5l-6 6M6.5 4H3.8A1.3 1.3 0 0 0 2.5 5.3v6.9a1.3 1.3 0 0 0 1.3 1.3h6.9a1.3 1.3 0 0 0 1.3-1.3V9.5"/></svg>',
    diff: '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M5 3v6M2 6h6M10 11h4M10 6h4"/></svg>',
    trash: '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.7 8.5h6.6l.7-8.5"/></svg>',
    check: '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8.4 6.5 11.7 12.8 4.6"/></svg>',
  };

  /* ==================== 全局应用状态 ==================== */
  const urlParams = new URLSearchParams(window.location.search);
  const $ = (id) => document.getElementById(id);

  const state = {
    rootDir: '',
    workspaceName: '',
    hostWorkspacePaths: [], // 宿主 getWorkspaceUris / onWorkspaceChange 下发的原始路径
    workspaces: [], // [{ id, rootDir, uri, name, label, source, isPinned, isGitRepo, changedCount }]
    workspaceEpoch: 0,
    bootstrapped: false,
    wsManagerOpen: false,
    conversationId: '',
    platform: 'darwin',
    version: '1.0.0',
    isGitRepo: false,
    changedCount: 0,
    settings: { ...DEFAULT_SETTINGS },
    settingsSaving: false,

    activeView: 'workspace', // 'workspace' | 'changes'
    isCompactTopbar: false,
    isNarrow: false,
    isUltraNarrow: false,
    drawerOpen: false,
    sidebarCollapsed: false,
    sidebarOnlyMode: window.location.pathname === '/sidebar' || urlParams.get('mode') === 'sidebar',
    openInHostTab: loadSavedOpenInHostTab(), // Antigravity 宿主环境下默认直开顶部原生 Aux Pane 文件 Tab 栏（持久化同步）
    lastHostOpenUri: '',
    lastHostOpenAt: 0,

    // 多根目录树状态（全部采用复合键 "${wsId}::${relPath}"）
    dirCache: new Map(), // "${wsId}::${dirRelPath}" -> entries[]
    expandedRoots: new Set(), // wsId
    expandedDirs: new Set(), // "${wsId}::${dirRelPath}"
    loadingDirs: new Set(), // "${wsId}::${dirRelPath}"
    visibleTreeRows: [], // 扁平化用于键盘导航
    focusedTreeKey: '',
    selectedKey: '',
    finderPulseKey: '',
    finderPulseTimer: null,

    // 搜索状态
    searchQuery: '',
    searchFilter: 'all',
    searchResults: [],
    searchCounts: { all: 0, code: 0, markdown: 0, changed: 0 },
    searchTruncated: false,
    searchFocusedIdx: 0,
    searchDebounceTimer: null,

    // 多标签与预览状态
    openTabs: [], // [{ key, wsId, wsLabel, rootDir, source, relPath, name, ext, language, isMarkdown, gitStatus }]
    activeFile: null, // full file payload from /api/file (+ key, wsId, wsLabel, rootDir, source)
    recentFiles: loadRecentFiles(),
    mdMode: 'render', // 'render' | 'split' | 'source'
    mdTocOpen: true,
    mdTocItems: [],
    selectedLineRange: null, // { start, end }
    lineAnchor: null,
    currentSelection: null, // { key, wsId, wsLabel, rootDir, source, relPath, startLine, endLine, text }
    hotBadgeTimer: null,

    // 页内查找状态
    findOpen: false,
    findQuery: '',
    findCaseSensitive: false,
    findMatches: [], // [{ lineNo, start, end }]
    findCurrentIdx: -1,

    // 批注暂存篮
    annotations: [],
    annotationsOpen: false,
    hostSyncedAnnotationIds: new Set(),

    // 本轮产出与 Diff
    changesReport: null,
    changesFilter: 'all',
    selectedChangeKey: '',
    currentDiff: null,
    diffMode: 'unified', // 'unified' | 'split'

    // 命令面板
    cmdOpen: false,
    cmdQuery: '',
    cmdItems: [],
    cmdFocusedIdx: 0,

    // 轮询句柄
    hotReloadTimer: null,
  };

  /* ==================== 基础安全与格式化工具 ==================== */
  function escapeHtml(raw) {
    return String(raw ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeAttr(raw) {
    return escapeHtml(raw).replace(/`/g, '&#96;');
  }

  function sanitizeHref(raw) {
    const s = String(raw || '').trim();
    if (!s) return '#';
    if (s.startsWith('#') || s.startsWith('./') || s.startsWith('../')) return s;
    try {
      const parsed = new URL(s, 'https://example.invalid');
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:') {
        return s;
      }
    } catch {
      return '#';
    }
    return '#';
  }

  function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatShortTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return String(ts).slice(11, 16);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  function getFileIconMeta(ext, name) {
    const e = String(ext || '').toLowerCase();
    const n = String(name || '').toLowerCase();
    if (e === '.ts' || e === '.tsx' || e === '.mts' || e === '.cts') return { cls: 'ico-ts', label: 'TS' };
    if (e === '.js' || e === '.mjs' || e === '.cjs' || e === '.jsx') return { cls: 'ico-js', label: 'JS' };
    if (e === '.css' || e === '.scss' || e === '.less') return { cls: 'ico-css', label: 'CS' };
    if (e === '.md' || e === '.markdown' || e === '.mdx') return { cls: 'ico-md', label: 'MD' };
    if (e === '.json' || e === '.jsonc') return { cls: 'ico-json', label: '{}' };
    if (e === '.sh' || e === '.bash' || e === '.zsh' || e === '.command' || n === 'makefile' || n === 'dockerfile') {
      return { cls: 'ico-sh', label: 'SH' };
    }
    if (e === '.html' || e === '.htm' || e === '.xml' || e === '.svg') return { cls: 'ico-html', label: '<>' };
    if (e === '.py') return { cls: 'ico-py', label: 'PY' };
    if (e === '.go') return { cls: 'ico-go', label: 'GO' };
    if (e === '.rs') return { cls: 'ico-rs', label: 'RS' };
    if (e === '.yaml' || e === '.yml' || e === '.toml') return { cls: 'ico-json', label: 'YM' };
    if (e === '.sql') return { cls: 'ico-ts', label: 'SQ' };
    return { cls: 'ico-sys', label: (e.replace('.', '').slice(0, 2) || 'TX').toUpperCase() };
  }

  function loadSavedOpenInHostTab() {
    try {
      const raw = window.localStorage.getItem(OPEN_IN_HOST_TAB_KEY);
      if (raw === '0' || raw === 'false') return false;
      if (raw === '1' || raw === 'true') return true;
    } catch {
      // 忽略存储限制
    }
    return true;
  }

  function saveOpenInHostTabLocal(val) {
    try {
      window.localStorage.setItem(OPEN_IN_HOST_TAB_KEY, val ? '1' : '0');
    } catch {
      // 忽略存储限制
    }
  }

  function loadRecentFiles() {
    try {
      const raw = JSON.parse(window.localStorage.getItem(RECENT_FILES_KEY) || '[]');
      return Array.isArray(raw) ? raw.slice(0, 12) : [];
    } catch {
      return [];
    }
  }

  function pushRecentFile(file) {
    if (!file || !file.relPath) return;
    const ref = resolveTargetRef(file);
    const key = ref.key || file.relPath;
    const next = [
      {
        key,
        wsId: ref.wsId,
        wsLabel: ref.wsLabel,
        rootDir: ref.rootDir,
        source: ref.source,
        relPath: ref.relPath,
        name: file.name || ref.relPath.split('/').pop() || ref.relPath,
        ext: file.ext || '',
        at: Date.now(),
      },
      ...state.recentFiles.filter((r) => (r.key || r.relPath) !== key),
    ].slice(0, 12);
    state.recentFiles = next;
    try {
      window.localStorage.setItem(RECENT_FILES_KEY, JSON.stringify(next));
    } catch {
      // 忽略存储限制
    }
  }

  function showToast(message, tone = 'success') {
    const box = $('toast-container');
    if (!box) return;
    const pill = document.createElement('div');
    pill.className = `toast-pill${tone === 'error' ? ' is-error' : tone === 'info' ? ' is-info' : ''}`;
    pill.innerHTML = `${tone === 'error' ? '⚠' : ICO.check}<span>${escapeHtml(message)}</span>`;
    box.appendChild(pill);
    window.setTimeout(() => {
      pill.style.opacity = '0';
      pill.style.transition = 'opacity 0.2s ease';
      window.setTimeout(() => pill.remove(), 220);
    }, 2600);
  }

  async function copyToClipboard(text) {
    const val = String(text ?? '');
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(val);
        return true;
      }
    } catch {
      // 走 textarea 回退
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = val;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return Boolean(ok);
    } catch {
      return false;
    }
  }

  /* ==================== Sidecar SDK、URI 解码与后端 HTTP 通信 ==================== */
  function getFetchImpl() {
    if (window.sidecar && typeof window.sidecar.fetch === 'function') {
      return window.sidecar.fetch.bind(window.sidecar);
    }
    return window.fetch.bind(window);
  }

  /**
   * 将 file:// URI 解码为本地文件系统路径（兼容中文/空格百分号编码、macOS/Linux 与 Windows 盘符前缀）
   */
  function decodeFileUriToPath(raw) {
    const str = String(raw || '').trim();
    if (!str) return '';
    if (!/^file:\/\//i.test(str)) {
      if (/^[A-Za-z]:[\\/]?$/.test(str)) return str;
      return str.length > 1 ? str.replace(/[\\/]+$/, '') : str;
    }
    // 拦截非法空 file:// URI（如 file://、file://localhost、file:///），避免落到系统根目录 '/'
    if (/^file:\/\/(?:localhost)?\/*$/i.test(str)) {
      return '';
    }
    try {
      const u = new URL(str);
      let pathname = u.pathname || '';
      pathname = pathname
        .split('/')
        .map((seg) => {
          try {
            return decodeURIComponent(seg);
          } catch {
            return seg;
          }
        })
        .join('/');
      if (!pathname || /^\/+$/.test(pathname)) return '';
      if (/^\/[A-Za-z]:(?:\/|$)/.test(pathname)) {
        pathname = pathname.slice(1);
      } else if (u.hostname && u.hostname.toLowerCase() !== 'localhost') {
        pathname = `//${u.hostname}${pathname}`;
      }
      if (/^[A-Za-z]:\/?$/.test(pathname)) return pathname;
      const trimmed = pathname.replace(/\/+$/, '');
      return trimmed || '';
    } catch {
      let stripped = str.replace(/^file:\/\/(?:localhost)?/i, '');
      try {
        stripped = decodeURIComponent(stripped);
      } catch {
        // 保留原始片段
      }
      if (!stripped || /^[\\/]+$/.test(stripped)) return '';
      if (/^\/[A-Za-z]:(?:[\\/]|$)/.test(stripped)) {
        stripped = stripped.slice(1);
      }
      if (/^[A-Za-z]:[\\/]?$/.test(stripped)) return stripped;
      const trimmed = stripped.replace(/[\\/]+$/, '');
      return trimmed || '';
    }
  }

  function extractWorkspaceBaseName(fsPath) {
    const norm = String(fsPath || '').trim().replace(/[\\/]+$/, '');
    if (!norm) return '工作区';
    const segs = norm.split(/[\\/]/).filter(Boolean);
    return segs[segs.length - 1] || norm;
  }

  function normalizeWorkspaceCompareKey(fsPath) {
    const p = decodeFileUriToPath(fsPath).replace(/\\/g, '/');
    return p.length > 1 && !/^[A-Za-z]:\/?$/.test(p) ? p.replace(/\/+$/, '') : p;
  }

  /**
   * 兼容解析 getWorkspaceUris / onWorkspaceChange 的全部入参形态：
   * string[] | string | { workspaceUris / uris / uri / workspaceFolders / workspaceRoot / workspacePath / root / path }
   */
  function extractWorkspacePaths(input) {
    const rawItems = [];
    const pushItem = (val) => {
      if (!val) return;
      if (typeof val === 'string') {
        const trimmed = val.trim();
        if (trimmed) rawItems.push(trimmed);
        return;
      }
      if (Array.isArray(val)) {
        for (const item of val) pushItem(item);
        return;
      }
      if (typeof val === 'object') {
        if (val.workspaceUris !== undefined) pushItem(val.workspaceUris);
        if (val.uris !== undefined) pushItem(val.uris);
        if (val.workspaceFolders !== undefined) pushItem(val.workspaceFolders);
        if (typeof val.uri === 'string') pushItem(val.uri);
        if (typeof val.workspaceRoot === 'string') pushItem(val.workspaceRoot);
        if (typeof val.workspacePath === 'string') pushItem(val.workspacePath);
        if (typeof val.root === 'string') pushItem(val.root);
        if (typeof val.path === 'string') pushItem(val.path);
      }
    };

    pushItem(input);

    const seen = new Set();
    const out = [];
    for (const raw of rawItems) {
      const path = decodeFileUriToPath(raw);
      if (!path) continue;
      const key = normalizeWorkspaceCompareKey(path);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        path,
        uri: /^file:\/\//i.test(raw) ? raw : buildFileUri(path),
        name: extractWorkspaceBaseName(path),
      });
    }
    return out;
  }

  /* ==================== 多工作区复合键与目标解析原语 ==================== */
  function normalizeRelClean(relPath) {
    return String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
  }

  function makeNodeKey(wsId, relPath = '') {
    const cleanRel = normalizeRelClean(relPath);
    return `${String(wsId || '').trim()}::${cleanRel}`;
  }

  function parseNodeKey(rawKey) {
    const str = String(rawKey || '');
    const sep = str.indexOf('::');
    if (sep >= 0) {
      return {
        wsId: str.slice(0, sep),
        relPath: normalizeRelClean(str.slice(sep + 2)),
      };
    }
    const primary = getPrimaryWorkspace();
    return {
      wsId: primary ? primary.id : '',
      relPath: normalizeRelClean(str),
    };
  }

  function getPrimaryWorkspace() {
    return state.workspaces[0] || null;
  }

  function getWorkspaceById(wsId) {
    if (!wsId) return null;
    return state.workspaces.find((w) => w.id === wsId) || null;
  }

  function getWorkspaceByRoot(rootDir) {
    const targetKey = normalizeWorkspaceCompareKey(rootDir);
    if (!targetKey) return null;
    return state.workspaces.find((w) => normalizeWorkspaceCompareKey(w.rootDir) === targetKey) || null;
  }

  function resolveTargetRef(input) {
    if (!input) {
      const primary = getPrimaryWorkspace();
      return {
        key: '',
        wsId: primary?.id || '',
        ws: primary,
        rootDir: primary?.rootDir || state.rootDir || '',
        wsLabel: primary?.label || state.workspaceName || '',
        source: primary?.source || 'host',
        relPath: '',
      };
    }
    if (typeof input === 'string') {
      const { wsId, relPath } = parseNodeKey(input);
      const ws = getWorkspaceById(wsId) || getPrimaryWorkspace();
      const id = ws?.id || wsId || '';
      return {
        key: makeNodeKey(id, relPath),
        wsId: id,
        ws,
        rootDir: ws?.rootDir || state.rootDir || '',
        wsLabel: ws?.label || ws?.name || state.workspaceName || '',
        source: ws?.source || 'host',
        relPath,
      };
    }
    const rawRel = normalizeRelClean(input.relPath || input.path || '');
    const parsedFromKey = input.key ? parseNodeKey(input.key) : null;
    const relPath = rawRel || parsedFromKey?.relPath || '';
    const ws =
      getWorkspaceById(input.wsId || parsedFromKey?.wsId) ||
      getWorkspaceByRoot(input.rootDir) ||
      getPrimaryWorkspace();
    const id = ws?.id || input.wsId || parsedFromKey?.wsId || '';
    const rootDir = ws?.rootDir || input.rootDir || state.rootDir || '';
    const wsLabel = ws?.label || input.wsLabel || input.workspaceName || extractWorkspaceBaseName(rootDir);
    const explicitWsSource =
      input.wsSource === 'host' || input.wsSource === 'pinned'
        ? input.wsSource
        : (input.source === 'host' || input.source === 'pinned' ? input.source : '');
    const source = ws?.source || explicitWsSource || 'host';
    return {
      key: makeNodeKey(id, relPath),
      wsId: id,
      ws,
      rootDir,
      wsLabel,
      source,
      relPath,
    };
  }

  function recomputeAggregatedGitCount() {
    let total = 0;
    let anyGit = false;
    for (const ws of state.workspaces) {
      if (ws.isGitRepo) anyGit = true;
      total += Number(ws.changedCount || 0);
    }
    state.isGitRepo = anyGit;
    state.changedCount = total;
    updateHeaderChangeBadges();
  }

  function getHostWorkspaceHint() {
    const raw =
      urlParams.get('root') ||
      state.hostWorkspacePaths[0] ||
      state.rootDir ||
      state.workspaces[0]?.rootDir ||
      window.sidecar?.workspaceRoot ||
      window.sidecar?.workspacePath ||
      '';
    return decodeFileUriToPath(raw);
  }

  function getHostConvId() {
    return String(
      urlParams.get('conversationId') ||
      window.sidecar?.conversationId ||
      state.conversationId ||
      '',
    ).trim();
  }

  function hasHostArtifactComment() {
    return typeof window.sidecar?.ui?.addArtifactComment === 'function';
  }

  function hasHostTabTitle() {
    return typeof window.sidecar?.ui?.setTabTitle === 'function';
  }

  function syncHostTabTitle() {
    const isMulti = state.workspaces.length > 1;
    const activeWsLabel =
      state.activeFile?.wsLabel ||
      (isMulti ? `${state.workspaces.length} 个工作区` : (state.workspaces[0]?.label || state.workspaceName || extractWorkspaceBaseName(state.rootDir)));
    let title = activeWsLabel ? `文件工作台 · ${activeWsLabel}` : '文件工作台';
    if (state.activeView === 'changes') {
      const diffBase = state.currentDiff?.relPath
        ? (state.currentDiff.relPath.split('/').pop() || state.currentDiff.relPath)
        : '';
      const diffScope = state.currentDiff?.wsLabel || activeWsLabel;
      title = diffBase
        ? `Diff: ${diffBase}${diffScope ? ` · ${diffScope}` : ''}`
        : `本轮产出${activeWsLabel ? ` · ${activeWsLabel}` : ''}`;
    } else if (state.activeFile?.name) {
      title = `${state.activeFile.name}${activeWsLabel ? ` · ${activeWsLabel}` : ''}`;
    }
    document.title = title;
    if (hasHostTabTitle()) {
      try {
        window.sidecar.ui.setTabTitle(title);
      } catch {
        // 忽略宿主版本差异异常
      }
    }
  }

  /* ==================== 路线 T1：宿主亮暗主题探针与实时同步 ==================== */
  function detectHostToneFromCss() {
    try {
      const rootStyle = getComputedStyle(document.documentElement);
      const rawBgVar = rootStyle.getPropertyValue('--background').trim();
      if (rawBgVar) {
        const probe = document.createElement('span');
        probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;color:var(--background)';
        document.documentElement.appendChild(probe);
        const colorStr = getComputedStyle(probe).color;
        probe.remove();
        const nums = (colorStr.match(/[\d.]+/g) || []).map(Number);
        if (nums.length >= 3) {
          const scale = colorStr.startsWith('color(') ? 1 : 255;
          const [r, g, b] = nums.slice(0, 3).map((v) => v / scale);
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          return lum < 0.5 ? 'dark' : 'light';
        }
      }
    } catch {
      // 回退系统媒体查询
    }
    try {
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
        return 'light';
      }
    } catch {
      // 忽略异常
    }
    return 'dark';
  }

  function syncHostTone() {
    const tone = detectHostToneFromCss();
    if (document.documentElement.dataset.hostTone !== tone) {
      document.documentElement.dataset.hostTone = tone;
    }
  }

  function installHostThemeObserver() {
    syncHostTone();
    try {
      const mo = new MutationObserver(() => syncHostTone());
      mo.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['style'],
      });
    } catch {
      // 忽略不支持的环境
    }
    try {
      const mq = window.matchMedia?.('(prefers-color-scheme: light)');
      if (mq && typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', syncHostTone);
      }
    } catch {
      // 忽略旧环境
    }
    window.addEventListener('message', (ev) => {
      if (ev?.data?.type === 'theme-change') {
        window.requestAnimationFrame(syncHostTone);
      }
    });
  }

  /* ==================== 多工作区顶栏概览与常驻目录管理弹层 ==================== */
  function toggleWorkspaceManager(force) {
    const pop = $('workspace-manager-popover');
    if (!pop) return;
    const next = typeof force === 'boolean' ? force : pop.classList.contains('hidden');
    state.wsManagerOpen = next;
    pop.classList.toggle('hidden', !next);
    $('workspace-pill')?.setAttribute('aria-expanded', String(next));
    $('btn-add-workspace')?.setAttribute('aria-expanded', String(next));
    if (next) {
      renderWorkspaceManagerList();
      const pickBtn = $('btn-pick-workspace-folder');
      if (pickBtn) {
        pickBtn.classList.toggle('hidden', state.platform !== 'darwin');
      }
    }
  }

  function renderWorkspaceManagerList() {
    const listEl = $('workspace-manager-list');
    const summaryEl = $('ws-mgr-summary');
    if (!listEl) return;
    if (summaryEl) {
      summaryEl.textContent = `${state.workspaces.length} 个工作区`;
    }
    if (state.workspaces.length === 0) {
      listEl.innerHTML = '<div class="ws-mgr-empty">尚未挂载工作区，可在下方添加常驻目录。</div>';
      return;
    }
    listEl.innerHTML = state.workspaces
      .map((ws) => {
        const isPinned = ws.source === 'pinned' || ws.isPinned;
        const tagHtml =
          ws.source === 'host'
            ? '<span class="ws-source-tag is-host">当前会话</span>'
            : '<span class="ws-source-tag is-pinned">常驻</span>';
        const unpinBtn = isPinned
          ? `<button type="button" class="icon-btn xxs" data-ws-mgr-unpin="${escapeAttr(ws.id)}" title="移除常驻目录">×</button>`
          : '';
        return (
          `<div class="ws-mgr-row" data-ws-mgr-focus="${escapeAttr(ws.id)}" title="${escapeAttr(ws.rootDir)}">` +
            `${renderMaterialFolderIcon(ws.name, state.expandedRoots.has(ws.id), 'mi-folder-sm', { isRoot: true })}` +
            `<div class="ws-mgr-info">` +
              `<div class="ws-mgr-name-line">` +
                `<span class="ws-mgr-label">${escapeHtml(ws.label)}</span>` +
                `${tagHtml}` +
              `</div>` +
              `<span class="ws-mgr-path mono">${escapeHtml(ws.rootDir)}</span>` +
            `</div>` +
            `<div class="ws-mgr-acts">` +
              `<button type="button" class="icon-btn xxs" data-ws-mgr-finder="${escapeAttr(ws.id)}" title="在 Finder 中打开">${ICO.finder}</button>` +
              `${unpinBtn}` +
            `</div>` +
          `</div>`
        );
      })
      .join('');
  }

  function renderWorkspaceHeaderAndManager() {
    const pill = $('workspace-pill');
    const nameEl = $('workspace-name');
    const countPill = $('workspace-count-pill');
    const brandSlot = $('brand-icon-slot');
    const treeMetaLeft = $('tree-meta-left');

    const count = state.workspaces.length;
    const primary = getPrimaryWorkspace();
    const displayName =
      count > 1
        ? (primary?.label || '多工作区')
        : (primary?.label || state.workspaceName || '工作区');

    if (brandSlot) {
      brandSlot.innerHTML = renderMaterialFolderIcon(primary?.name || 'workspace', true, 'mi-folder-brand', { isRoot: true });
    }
    if (nameEl) {
      nameEl.textContent = count === 0 ? '未打开工作区' : displayName;
    }
    if (countPill) {
      countPill.textContent = `${count} 根`;
      countPill.classList.toggle('hidden', count <= 1);
      countPill.title = `当前并列挂载 ${count} 个工作区`;
    }
    if (treeMetaLeft) {
      if (count > 1) {
        treeMetaLeft.innerHTML =
          `${renderMaterialFolderIcon('workspace', true, 'mi-folder-sm', { isRoot: true })}` +
          `<span class="ellipsis">${count} 个工作区并列浏览</span>`;
        treeMetaLeft.title = state.workspaces.map((w) => `${w.label}: ${w.rootDir}`).join('\n');
      } else {
        treeMetaLeft.innerHTML =
          `${renderMaterialFolderIcon(primary?.name || 'workspace', true, 'mi-folder-sm', { isRoot: true })}` +
          `<span class="ellipsis">${escapeHtml(primary?.label || '根目录')}</span>`;
        treeMetaLeft.title = primary?.rootDir || '根目录';
      }
    }
    if (pill) {
      pill.title = count > 0
        ? `已挂载 ${count} 个工作区（点击管理或定位）\n${state.workspaces.map((w) => `• ${w.label} (${w.source === 'host' ? '会话' : '常驻'}): ${w.rootDir}`).join('\n')}`
        : '点击添加常驻工作区目录';
    }
    if (state.wsManagerOpen) {
      renderWorkspaceManagerList();
    }
  }

  function focusWorkspaceRootInTree(wsId) {
    const ws = getWorkspaceById(wsId);
    if (!ws) return;
    if (state.activeView !== 'workspace') switchMainView('workspace');
    if (state.searchQuery) clearSearch();
    if (state.isNarrow || state.sidebarCollapsed) setDrawerOpen(true);

    const rootKey = makeNodeKey(ws.id, '');
    state.expandedRoots.add(ws.id);
    state.focusedTreeKey = rootKey;
    if (!state.dirCache.has(rootKey)) {
      loadDirectory(ws.id, '', { depth: 1 }).then(() => {
        const el = $('tree-list')?.querySelector(`[data-key="${CSS.escape(rootKey)}"]`);
        el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      });
    } else {
      renderTree();
      const el = $('tree-list')?.querySelector(`[data-key="${CSS.escape(rootKey)}"]`);
      el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }

  async function pinWorkspaceByPath(rawPath) {
    const cleaned = String(rawPath || '').trim();
    if (!cleaned) {
      showToast('请输入要添加的本地目录路径', 'info');
      return false;
    }
    try {
      const res = await apiPost('/api/workspaces/pin', { path: cleaned, updatedBy: 'panel' });
      if (!res?.ok) throw new Error(res?.error || '添加常驻工作区失败');
      if (res.settings) {
        applySettings(res.settings, { allowTreeReload: false });
      }
      await applyWorkspaceListFromServer(res.workspaces || [], { loadNewRoots: true });
      const inp = $('pin-workspace-input');
      if (inp) inp.value = '';
      if (res.workspace) {
        state.expandedRoots.add(res.workspace.id);
        await loadDirectory(res.workspace.id, '', { depth: 1, force: true });
        showToast(res.alreadyPinned ? `工作区已在列表：${res.workspace.label}` : `已添加常驻工作区：${res.workspace.label}`);
      }
      renderWorkspaceHeaderAndManager();
      return true;
    } catch (err) {
      showToast(`添加失败：${err.message}`, 'error');
      return false;
    }
  }

  async function unpinWorkspaceById(wsId) {
    const ws = getWorkspaceById(wsId);
    if (!ws) return false;
    try {
      const res = await apiPost('/api/workspaces/unpin', { wsId: ws.id, path: ws.rootDir, updatedBy: 'panel' });
      if (!res?.ok) throw new Error(res?.error || '移除常驻工作区失败');
      if (res.settings) {
        applySettings(res.settings, { allowTreeReload: false });
      }
      await applyWorkspaceListFromServer(res.workspaces || [], { loadNewRoots: false });
      renderWorkspaceHeaderAndManager();
      showToast(`已移除常驻工作区：${ws.label}`, 'info');
      return true;
    } catch (err) {
      showToast(`移除失败：${err.message}`, 'error');
      return false;
    }
  }

  async function pickFolderAndPin() {
    try {
      const res = await apiPost('/api/workspaces/pick-folder', {});
      if (!res?.ok) {
        showToast(res?.error || '当前环境不支持访达选择，请粘贴目录路径添加', 'info');
        $('pin-workspace-input')?.focus();
        return;
      }
      if (res.canceled || !res.path) return;
      await pinWorkspaceByPath(res.path);
    } catch (err) {
      showToast(`选择目录失败：${err.message}`, 'error');
    }
  }

  async function apiGet(endpoint, queryObj = {}) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(queryObj)) {
      if (v !== undefined && v !== null && v !== '') {
        q.set(k, String(v));
      }
    }
    const qs = q.toString();
    const url = qs ? `${endpoint}?${qs}` : endpoint;
    const f = getFetchImpl();
    const res = await f(url, { method: 'GET' });
    if (!res.ok) {
      throw new Error(`请求失败 (${res.status})`);
    }
    return res.json();
  }

  async function apiPost(endpoint, payload = {}) {
    const f = getFetchImpl();
    const res = await f(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      let msg = `请求失败 (${res.status})`;
      try {
        const body = await res.json();
        if (body?.error) msg = body.error;
      } catch {
        // 忽略非 JSON 错误体
      }
      throw new Error(msg);
    }
    return res.json();
  }

  async function sendToAI(message) {
    const text = String(message || '').trim();
    if (!text) return false;
    const sendFn = window.sidecar?.agent?.sendMessage;
    if (typeof sendFn === 'function') {
      const convId = getHostConvId() || undefined;
      try {
        await sendFn.call(window.sidecar.agent, text, convId);
        showToast('已直接发送给当前 AI 对话');
        return true;
      } catch {
        try {
          await sendFn.call(window.sidecar.agent, {
            message: text,
            conversationId: convId || '',
          });
          showToast('已直接发送给当前 AI 对话');
          return true;
        } catch {
          // 降级剪贴板
        }
      }
    }
    const copied = await copyToClipboard(text);
    if (copied) {
      showToast('已复制 AI 提示词到剪贴板，可直贴发送', 'info');
      return true;
    }
    showToast('当前环境无法自动发送或复制', 'error');
    return false;
  }

  /**
   * 调用宿主原生 window.sidecar.ui.addArtifactComment 暂存文档/代码批注（随下一条消息一并带给 AI）
   * 多工作区下严格使用该文件所属 rootDir 拼接 file:// URI，并在 pageTitle 与 comment 前缀带 wsLabel 消歧
   */
  function stageArtifactCommentToHost(item) {
    if (!item || !item.relPath) return { ok: false, mode: 'invalid' };
    if (!hasHostArtifactComment()) {
      return { ok: false, mode: 'standalone' };
    }
    const ref = resolveTargetRef(item);
    const absPath = buildPathString(ref, 'absolute', item.absPath || null);
    const uri = buildFileUri(absPath);
    if (!uri) return { ok: false, mode: 'invalid-uri' };

    const isMulti = state.workspaces.length > 1;
    const start = Math.max(1, Number(item.startLine) || 1);
    const end = Math.max(start, Number(item.endLine) || start);
    const lineTag = end > start ? `#L${start}-L${end}` : `#L${start}`;
    const scopedRel = isMulti && ref.wsLabel ? `${ref.wsLabel}/${ref.relPath}` : ref.relPath;
    const rawComment = String(item.comment || '').trim();
    const comment = rawComment
      ? `[${scopedRel}${lineTag}] ${rawComment}`
      : `请结合 ${scopedRel}${lineTag} 的选中片段进行分析处理`;
    const selection = String(item.snippet || item.text || '').trim().slice(0, 2400);
    const baseName = String(ref.relPath).split('/').pop() || ref.relPath;
    const pageTitle = isMulti && ref.wsLabel ? `${ref.wsLabel}/${baseName}` : baseName;

    try {
      window.sidecar.ui.addArtifactComment({
        uri,
        comment,
        selection,
        pageTitle,
      });
      return { ok: true, mode: 'host', uri };
    } catch (err) {
      return { ok: false, mode: 'host-error', error: String(err?.message || err) };
    }
  }

  /* ==================== 双向设置同步 ==================== */
  function settingsSignature(s) {
    if (!s || typeof s !== 'object') return '';
    return JSON.stringify([
      s.themeVariant,
      s.openInHostTab !== false,
      s.density,
      s.showIgnoredDirs,
      s.collapsedBadgesEnabled,
      s.doubleClickAction,
      s.defaultCopyFormat,
      s.selectionPopoverEnabled,
      s.changesDiffEnabled,
      s.markdownFontSize,
      s.codeWrapLines,
      Array.isArray(s.ignoredDirs) ? s.ignoredDirs.join(',') : '',
      Array.isArray(s.pinnedWorkspaces) ? s.pinnedWorkspaces.join('|') : '',
    ]);
  }

  function applySettings(nextRaw, opts = {}) {
    const prev = state.settings;
    const next = { ...DEFAULT_SETTINGS, ...(nextRaw || {}) };
    const treeNeedsReload =
      prev.showIgnoredDirs !== next.showIgnoredDirs ||
      prev.collapsedBadgesEnabled !== next.collapsedBadgesEnabled ||
      JSON.stringify(prev.ignoredDirs || []) !== JSON.stringify(next.ignoredDirs || []);
    const pinnedChanged =
      JSON.stringify(prev.pinnedWorkspaces || []) !== JSON.stringify(next.pinnedWorkspaces || []);

    state.settings = next;

    // 1. 主题模式（默认 follow-host 跟随宿主原生主题，保留 4 套可选覆写）
    const validTheme = THEME_LIST.some((t) => t.id === next.themeVariant) ? next.themeVariant : 'follow-host';
    document.documentElement.setAttribute('data-theme', validTheme);
    if (validTheme === 'follow-host') {
      syncHostTone();
    }
    document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
      const active = btn.getAttribute('data-theme-choice') === validTheme;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', String(active));
    });

    // 2. 舒适/紧凑双密度
    const density = next.density === 'compact' ? 'compact' : 'comfortable';
    $('app-shell').setAttribute('data-density', density);
    $('btn-density-comfortable').classList.toggle('active', density === 'comfortable');
    $('btn-density-compact').classList.toggle('active', density === 'compact');

    // 3. 忽略目录透视按钮
    const igBtn = $('btn-tree-ignored');
    igBtn.classList.toggle('active', Boolean(next.showIgnoredDirs));
    igBtn.setAttribute('aria-pressed', String(Boolean(next.showIgnoredDirs)));

    // 4. 宿主原生 Tab 偏好与双击行为提示
    if (typeof next.openInHostTab === 'boolean') {
      state.openInHostTab = next.openInHostTab;
      saveOpenInHostTabLocal(state.openInHostTab);
    }
    syncHostTabModeUI();
    updateTreeMetaHint();

    // 5. Markdown 字号
    const mdSize = Math.min(20, Math.max(12, Number(next.markdownFontSize) || 14));
    document.documentElement.style.setProperty('--md-font-size', `${mdSize}px`);
    $('md-font-label').textContent = `${mdSize}px`;

    // 6. 代码自动换行
    const wrap = Boolean(next.codeWrapLines);
    $('code-viewer').classList.toggle('wrap-lines', wrap);
    $('md-source-pane').classList.toggle('wrap-lines', wrap);
    $('btn-code-wrap').classList.toggle('active-soft', wrap);
    $('btn-code-wrap').setAttribute('aria-pressed', String(wrap));

    // 7. 划词浮动条总开关
    if (!next.selectionPopoverEnabled) {
      hideSelectionPopover();
    }

    // 8. 若常驻目录或目录过滤/聚合徽标开关变化，刷新工作区/目录树
    if (pinnedChanged && opts.allowTreeReload !== false && state.bootstrapped) {
      syncWorkspacesWithServer({ force: false });
    } else if (treeNeedsReload && opts.allowTreeReload !== false && state.workspaces.length > 0) {
      refreshTreePreserveExpanded();
    }
  }

  async function updateSettingsPatch(patch) {
    const optimistic = { ...state.settings, ...patch, updatedBy: 'panel', updatedAt: Date.now() };
    applySettings(optimistic);
    state.settingsSaving = true;
    try {
      const res = await apiPost('/api/settings', { ...patch, updatedBy: 'panel' });
      if (res?.ok && res.settings) {
        applySettings(res.settings, { allowTreeReload: false });
      }
    } catch (err) {
      showToast(`设置保存失败：${err.message}`, 'error');
    } finally {
      state.settingsSaving = false;
    }
  }

  async function pollExternalSettings() {
    if (document.hidden || state.settingsSaving) return;
    try {
      const res = await apiGet('/api/settings');
      if (!res?.ok || !res.settings) return;
      const incoming = res.settings;
      if (settingsSignature(incoming) !== settingsSignature(state.settings)) {
        applySettings(incoming, { allowTreeReload: true });
      }
    } catch {
      // 静默忽略瞬时网络抖动
    }
  }

  /* ==================== 100% 离线多语言词法高亮器 ==================== */
  const LANG_KEYWORDS = {
    js: new Set([
      'import', 'export', 'from', 'default', 'const', 'let', 'var', 'function', 'return',
      'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'try',
      'catch', 'finally', 'throw', 'new', 'class', 'extends', 'super', 'this', 'async',
      'await', 'yield', 'typeof', 'instanceof', 'in', 'of', 'delete', 'void', 'as',
      'interface', 'type', 'enum', 'implements', 'private', 'public', 'protected', 'readonly',
      'static', 'get', 'set', 'null', 'undefined', 'true', 'false', 'satisfies', 'declare',
    ]),
    python: new Set([
      'def', 'class', 'import', 'from', 'as', 'return', 'yield', 'if', 'elif', 'else',
      'for', 'while', 'break', 'continue', 'pass', 'try', 'except', 'finally', 'raise',
      'with', 'lambda', 'async', 'await', 'and', 'or', 'not', 'in', 'is', 'None',
      'True', 'False', 'global', 'nonlocal', 'assert', 'del', 'match', 'case',
    ]),
    go: new Set([
      'package', 'import', 'func', 'return', 'var', 'const', 'type', 'struct', 'interface',
      'map', 'chan', 'if', 'else', 'for', 'range', 'switch', 'case', 'default', 'break',
      'continue', 'go', 'defer', 'select', 'fallthrough', 'goto', 'nil', 'true', 'false', 'iota',
    ]),
    rust: new Set([
      'fn', 'let', 'mut', 'const', 'static', 'pub', 'mod', 'use', 'crate', 'struct', 'enum',
      'trait', 'impl', 'for', 'in', 'while', 'loop', 'if', 'else', 'match', 'return', 'break',
      'continue', 'async', 'await', 'move', 'ref', 'where', 'type', 'unsafe', 'extern',
      'self', 'Self', 'super', 'true', 'false', 'Some', 'None', 'Ok', 'Err',
    ]),
    bash: new Set([
      'if', 'then', 'else', 'elif', 'fi', 'for', 'in', 'do', 'done', 'while', 'until',
      'case', 'esac', 'function', 'return', 'local', 'export', 'readonly', 'unset',
      'exit', 'echo', 'printf', 'cd', 'set', 'shift', 'trap', 'source', 'true', 'false',
    ]),
    sql: new Set([
      'select', 'from', 'where', 'join', 'left', 'right', 'inner', 'outer', 'on', 'as',
      'group', 'by', 'order', 'asc', 'desc', 'having', 'limit', 'offset', 'insert', 'into',
      'values', 'update', 'delete', 'create', 'table', 'view', 'index', 'alter', 'drop',
      'and', 'or', 'not', 'in', 'is', 'null', 'distinct', 'case', 'when', 'then', 'else',
      'end', 'union', 'all', 'with', 'primary', 'key', 'default', 'true', 'false',
    ]),
    css: new Set([
      '@media', '@keyframes', '@import', '@supports', '@layer', '@property', 'important',
      'from', 'to', 'and', 'not', 'only',
    ]),
  };

  function normalizeLangGroup(lang) {
    const l = String(lang || '').toLowerCase();
    if (['javascript', 'typescript', 'jsx', 'tsx', 'java'].includes(l)) return 'js';
    if (l === 'python') return 'python';
    if (l === 'go') return 'go';
    if (l === 'rust') return 'rust';
    if (l === 'bash') return 'bash';
    if (l === 'sql') return 'sql';
    if (['css', 'scss', 'less'].includes(l)) return 'css';
    if (l === 'json') return 'json';
    if (l === 'html' || l === 'xml') return 'html';
    if (l === 'yaml' || l === 'toml') return 'yaml';
    if (l === 'markdown') return 'markdown';
    return 'plain';
  }

  /**
   * 单遍离线词法分析器：返回 [{ start, end, cls }]，零正则嵌套破坏
   */
  function tokenizeCodeLine(line, lang, ctx) {
    const tokens = [];
    const len = line.length;
    if (len === 0) return tokens;

    const grp = normalizeLangGroup(lang);
    let i = 0;

    // 延续跨行块注释 /* ... */
    if (ctx && ctx.inBlockComment) {
      const endIdx = line.indexOf('*/');
      if (endIdx < 0) {
        tokens.push({ start: 0, end: len, cls: 'tok-cm' });
        return tokens;
      }
      tokens.push({ start: 0, end: endIdx + 2, cls: 'tok-cm' });
      ctx.inBlockComment = false;
      i = endIdx + 2;
    }

    // Markdown 源码特殊轻量高亮
    if (grp === 'markdown') {
      if (/^\s*#{1,6}\s/.test(line)) {
        tokens.push({ start: 0, end: len, cls: 'tok-fn' });
        return tokens;
      }
      if (/^\s*```/.test(line)) {
        tokens.push({ start: 0, end: len, cls: 'tok-kw' });
        return tokens;
      }
      if (/^\s*>/.test(line)) {
        tokens.push({ start: 0, end: len, cls: 'tok-cm' });
        return tokens;
      }
    }

    // HTML / XML 轻量词法扫描
    if (grp === 'html') {
      while (i < len) {
        if (line.startsWith('<!--', i)) {
          const end = line.indexOf('-->', i + 4);
          const to = end >= 0 ? end + 3 : len;
          tokens.push({ start: i, end: to, cls: 'tok-cm' });
          i = to;
          continue;
        }
        if (line[i] === '<') {
          const tagEnd = line.indexOf('>', i);
          const limit = tagEnd >= 0 ? tagEnd + 1 : len;
          const m = /^<\/?[A-Za-z0-9:_-]+/.exec(line.slice(i, limit));
          if (m) {
            tokens.push({ start: i, end: i + m[0].length, cls: 'tok-kw' });
            let k = i + m[0].length;
            while (k < limit) {
              if (line[k] === '"' || line[k] === '\'') {
                const q = line[k];
                let e = k + 1;
                while (e < limit && line[e] !== q) e += 1;
                tokens.push({ start: k, end: Math.min(limit, e + 1), cls: 'tok-str' });
                k = Math.min(limit, e + 1);
              } else if (/[A-Za-z_:@-]/.test(line[k])) {
                let e = k + 1;
                while (e < limit && /[A-Za-z0-9_:@.-]/.test(line[e])) e += 1;
                tokens.push({ start: k, end: e, cls: 'tok-ty' });
                k = e;
              } else {
                k += 1;
              }
            }
            i = limit;
            continue;
          }
        }
        i += 1;
      }
      return tokens;
    }

    // YAML / TOML 键名与注释高亮
    if (grp === 'yaml') {
      const trimmedStart = line.search(/\S/);
      if (trimmedStart >= 0 && line[trimmedStart] === '#') {
        tokens.push({ start: trimmedStart, end: len, cls: 'tok-cm' });
        return tokens;
      }
      const keyMatch = /^(\s*)([A-Za-z0-9_.-]+)(\s*[:=])/.exec(line);
      if (keyMatch) {
        const kStart = keyMatch[1].length;
        const kEnd = kStart + keyMatch[2].length;
        tokens.push({ start: kStart, end: kEnd, cls: 'tok-fn' });
        i = kEnd + keyMatch[3].length;
      }
    }

    const kwSet = LANG_KEYWORDS[grp] || null;

    while (i < len) {
      const ch = line[i];

      // 单行注释
      if (
        ((grp === 'js' || grp === 'go' || grp === 'rust' || grp === 'css') && ch === '/' && line[i + 1] === '/') ||
        ((grp === 'python' || grp === 'bash' || grp === 'yaml') && ch === '#') ||
        (grp === 'sql' && ch === '-' && line[i + 1] === '-')
      ) {
        tokens.push({ start: i, end: len, cls: 'tok-cm' });
        break;
      }

      // 块注释 /* ... */
      if ((grp === 'js' || grp === 'go' || grp === 'rust' || grp === 'css' || grp === 'sql') && ch === '/' && line[i + 1] === '*') {
        const endIdx = line.indexOf('*/', i + 2);
        if (endIdx < 0) {
          tokens.push({ start: i, end: len, cls: 'tok-cm' });
          if (ctx) ctx.inBlockComment = true;
          break;
        }
        tokens.push({ start: i, end: endIdx + 2, cls: 'tok-cm' });
        i = endIdx + 2;
        continue;
      }

      // 字符串
      if (ch === '"' || ch === '\'' || (ch === '`' && (grp === 'js' || grp === 'go' || grp === 'bash'))) {
        const quote = ch;
        let e = i + 1;
        while (e < len) {
          if (line[e] === '\\' && e + 1 < len) {
            e += 2;
            continue;
          }
          if (line[e] === quote) {
            e += 1;
            break;
          }
          e += 1;
        }
        // JSON key 区分
        let cls = 'tok-str';
        if (grp === 'json' && quote === '"') {
          let p = e;
          while (p < len && /\s/.test(line[p])) p += 1;
          if (line[p] === ':') cls = 'tok-fn';
        }
        tokens.push({ start: i, end: e, cls });
        i = e;
        continue;
      }

      // CSS 变量 / 十六进制色值 / @规则
      if (grp === 'css') {
        if (ch === '#' && /[0-9a-fA-F]{3,8}/.test(line.slice(i + 1))) {
          let e = i + 1;
          while (e < len && /[0-9a-fA-F]/.test(line[e])) e += 1;
          tokens.push({ start: i, end: e, cls: 'tok-str' });
          i = e;
          continue;
        }
        if (ch === '-' && line[i + 1] === '-') {
          let e = i + 2;
          while (e < len && /[A-Za-z0-9_-]/.test(line[e])) e += 1;
          tokens.push({ start: i, end: e, cls: 'tok-fn' });
          i = e;
          continue;
        }
        if (ch === '@' && /[A-Za-z]/.test(line[i + 1] || '')) {
          let e = i + 1;
          while (e < len && /[A-Za-z0-9_-]/.test(line[e])) e += 1;
          tokens.push({ start: i, end: e, cls: 'tok-kw' });
          i = e;
          continue;
        }
      }

      // 数字
      if (/[0-9]/.test(ch) && (i === 0 || !/[A-Za-z0-9_$]/.test(line[i - 1]))) {
        let e = i + 1;
        while (e < len && /[0-9a-fA-FxXoObB._]/.test(line[e])) e += 1;
        if (grp === 'css') {
          while (e < len && /[a-z%]/.test(line[e])) e += 1;
        }
        tokens.push({ start: i, end: e, cls: 'tok-num' });
        i = e;
        continue;
      }

      // 标识符 / 关键字 / 类型 / 函数名
      if (/[A-Za-z_$]/.test(ch)) {
        let e = i + 1;
        while (e < len && /[A-Za-z0-9_$-]/.test(line[e])) {
          if (line[e] === '-' && grp !== 'css') break;
          e += 1;
        }
        const word = line.slice(i, e);
        const wordLower = word.toLowerCase();

        if (grp === 'json' && (word === 'true' || word === 'false' || word === 'null')) {
          tokens.push({ start: i, end: e, cls: 'tok-num' });
        } else if (grp === 'css') {
          let p = e;
          while (p < len && /\s/.test(line[p])) p += 1;
          if (line[p] === ':') {
            tokens.push({ start: i, end: e, cls: 'tok-fn' });
          } else if (line[p] === '(') {
            tokens.push({ start: i, end: e, cls: 'tok-ty' });
          } else if (kwSet && kwSet.has(wordLower)) {
            tokens.push({ start: i, end: e, cls: 'tok-kw' });
          }
        } else if (kwSet && (kwSet.has(word) || (grp === 'sql' && kwSet.has(wordLower)))) {
          tokens.push({ start: i, end: e, cls: 'tok-kw' });
        } else {
          let p = e;
          while (p < len && /\s/.test(line[p])) p += 1;
          if (line[p] === '(') {
            tokens.push({ start: i, end: e, cls: 'tok-fn' });
          } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word) && word.length > 1) {
            tokens.push({ start: i, end: e, cls: 'tok-ty' });
          }
        }
        i = e;
        continue;
      }

      // 运算符
      if (/[=<>!+\-*/%&|^~?:]/.test(ch)) {
        let e = i + 1;
        while (e < len && /[=<>!&|+\-*/:?]/.test(line[e]) && e - i < 3) e += 1;
        tokens.push({ start: i, end: e, cls: 'tok-op' });
        i = e;
        continue;
      }

      i += 1;
    }

    return tokens;
  }

  /**
   * 合并词法 Token 与页内查找命中区间，零 HTML 嵌套冲突安全输出
   */
  function renderHighlightedLine(line, lang, ctx, lineFindHits = []) {
    const tokens = tokenizeCodeLine(line, lang, ctx);
    if (line.length === 0) return '';

    const boundaries = new Set([0, line.length]);
    for (const t of tokens) {
      boundaries.add(t.start);
      boundaries.add(t.end);
    }
    for (const h of lineFindHits) {
      boundaries.add(Math.max(0, h.start));
      boundaries.add(Math.min(line.length, h.end));
    }

    const pts = Array.from(boundaries).sort((a, b) => a - b);
    let out = '';
    for (let idx = 0; idx < pts.length - 1; idx += 1) {
      const s = pts[idx];
      const e = pts[idx + 1];
      if (s >= e) continue;
      const chunk = escapeHtml(line.slice(s, e));
      let hit = null;
      for (const h of lineFindHits) {
        if (s >= h.start && e <= h.end) {
          hit = h;
          break;
        }
      }
      if (hit) {
        const cls = hit.isCurrent ? 'find-hit-current' : 'find-hit';
        out += `<mark class="${cls}">${chunk}</mark>`;
        continue;
      }
      let tokCls = '';
      for (const t of tokens) {
        if (s >= t.start && e <= t.end) {
          tokCls = t.cls;
          break;
        }
      }
      out += tokCls ? `<span class="${tokCls}">${chunk}</span>` : chunk;
    }
    return out;
  }

  function highlightCodeBlock(code, lang) {
    const lines = String(code || '').split('\n');
    const ctx = { inBlockComment: false };
    return lines.map((ln) => renderHighlightedLine(ln, lang, ctx)).join('\n');
  }

  /* ==================== 100% 离线高保真 Markdown 渲染器 ==================== */
  function renderMarkdownInline(rawText) {
    const codeSlots = [];
    let safe = escapeHtml(rawText);

    // 1. 保护行内代码 `...`
    safe = safe.replace(/`([^`]+)`/g, (_, inner) => {
      const key = `@@INLINECODE_${codeSlots.length}@@`;
      codeSlots.push(`<code class="md-inline-code">${inner}</code>`);
      return key;
    });

    // 2. 链接 [label](url)
    safe = safe.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, label, href) => {
      const cleanHref = sanitizeHref(href.replace(/&amp;/g, '&'));
      const externalAttrs = /^https?:\/\//i.test(cleanHref) ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<a href="${escapeAttr(cleanHref)}"${externalAttrs}>${label}</a>`;
    });

    // 3. 加粗 / 斜体 / 删除线
    safe = safe.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    safe = safe.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    safe = safe.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    safe = safe.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');

    // 4. 还原行内代码（使用函数回调避免代码中的 $&/$1 被 replace 误展开）
    for (let idx = 0; idx < codeSlots.length; idx += 1) {
      safe = safe.replace(`@@INLINECODE_${idx}@@`, () => codeSlots[idx]);
    }
    return safe;
  }

  function splitTableRow(line) {
    let trimmed = line.trim();
    if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
    if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
    return trimmed.split('|').map((cell) => cell.trim());
  }

  function isTableSeparator(line) {
    const cells = splitTableRow(line);
    if (cells.length === 0) return false;
    return cells.every((c) => /^:?-{3,}:?$/.test(c));
  }

  function renderMarkdownDocument(sourceText) {
    const lines = String(sourceText || '').replace(/\r\n/g, '\n').split('\n');
    const toc = [];
    const slugCounter = new Map();
    const htmlParts = [];
    let codeBlockSeq = 0;

    function nextSlug(title) {
      const base = String(title || 'section')
        .toLowerCase()
        .replace(/[^\w\u4e00-\u9fa5-]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'section';
      const count = slugCounter.get(base) || 0;
      slugCounter.set(base, count + 1);
      return count === 0 ? `md-h-${base}` : `md-h-${base}-${count}`;
    }

    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      // 空行
      if (!trimmed) {
        i += 1;
        continue;
      }

      // 围栏代码块 ```lang
      const fenceMatch = /^(`{3,}|~{3,})\s*([A-Za-z0-9_+-]*)/.exec(trimmed);
      if (fenceMatch) {
        const fenceChar = fenceMatch[1][0];
        const fenceLen = fenceMatch[1].length;
        const lang = fenceMatch[2] || 'plaintext';
        const startLine = i + 1;
        const bodyLines = [];
        i += 1;
        while (i < lines.length) {
          const closeTrim = lines[i].trim();
          if (closeTrim.startsWith(fenceChar.repeat(fenceLen)) && closeTrim.replaceAll(fenceChar, '').trim() === '') {
            i += 1;
            break;
          }
          bodyLines.push(lines[i]);
          i += 1;
        }
        const endLine = i;
        const codeRaw = bodyLines.join('\n');
        const highlighted = highlightCodeBlock(codeRaw, lang);
        const blockId = `md-code-${codeBlockSeq++}`;
        htmlParts.push(
          `<div class="md-code-block" data-line-start="${startLine}" data-line-end="${endLine}" data-code-id="${blockId}">` +
            `<div class="md-code-head">` +
              `<span class="mono">${escapeHtml(lang)}</span>` +
              `<div class="md-code-actions">` +
                `<button type="button" class="chip-btn xxs" data-md-copy-code="${blockId}">复制代码</button>` +
                `<button type="button" class="chip-btn xxs active-soft" data-md-ai-code="${blockId}">发给 AI</button>` +
              `</div>` +
            `</div>` +
            `<pre class="md-code-pre"><code data-raw-code="${escapeAttr(codeRaw)}">${highlighted}</code></pre>` +
          `</div>`,
        );
        continue;
      }

      // 标题 # ~ ######
      const headMatch = /^(#{1,6})\s+(.+?)\s*#*$/.exec(trimmed);
      if (headMatch) {
        const level = headMatch[1].length;
        const rawTitle = headMatch[2].trim();
        const id = nextSlug(rawTitle);
        const lineNo = i + 1;
        toc.push({ id, level, text: rawTitle.replace(/[`*_~]/g, ''), line: lineNo });
        htmlParts.push(
          `<h${level} id="${escapeAttr(id)}" data-line-start="${lineNo}" data-line-end="${lineNo}">${renderMarkdownInline(rawTitle)}</h${level}>`,
        );
        i += 1;
        continue;
      }

      // 水平分隔线
      if (/^([-*_])\1{2,}\s*$/.test(trimmed)) {
        htmlParts.push(`<hr data-line-start="${i + 1}" data-line-end="${i + 1}" />`);
        i += 1;
        continue;
      }

      // GitHub Alerts & 普通引用块 >
      if (trimmed.startsWith('>')) {
        const startLine = i + 1;
        const quoteLines = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i += 1;
        }
        const endLine = i;
        const alertMatch = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i.exec(quoteLines[0] || '');
        if (alertMatch) {
          const kind = alertMatch[1].toUpperCase();
          const titleMap = {
            NOTE: 'NOTE · 说明',
            TIP: 'TIP · 建议',
            IMPORTANT: 'IMPORTANT · 重要',
            WARNING: 'WARNING · 警告',
            CAUTION: 'CAUTION · 高危注意',
          };
          const bodyLines = [];
          if (alertMatch[2]) bodyLines.push(alertMatch[2]);
          bodyLines.push(...quoteLines.slice(1));
          const bodyHtml = bodyLines
            .filter((l) => l.trim().length > 0)
            .map((l) => `<p>${renderMarkdownInline(l)}</p>`)
            .join('');
          htmlParts.push(
            `<div class="md-alert md-alert-${kind.toLowerCase()}" data-line-start="${startLine}" data-line-end="${endLine}">` +
              `<div class="md-alert-title">${escapeHtml(titleMap[kind] || kind)}</div>` +
              `<div class="md-alert-body">${bodyHtml}</div>` +
            `</div>`,
          );
        } else {
          const bodyHtml = quoteLines.map((l) => renderMarkdownInline(l)).join('<br />');
          htmlParts.push(
            `<blockquote data-line-start="${startLine}" data-line-end="${endLine}">${bodyHtml}</blockquote>`,
          );
        }
        continue;
      }

      // GFM 表格
      if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
        const startLine = i + 1;
        const headers = splitTableRow(line);
        const aligns = splitTableRow(lines[i + 1]).map((sep) => {
          if (sep.startsWith(':') && sep.endsWith(':')) return 'center';
          if (sep.endsWith(':')) return 'right';
          return 'left';
        });
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
          rows.push(splitTableRow(lines[i]));
          i += 1;
        }
        const endLine = i;
        const thead = headers
          .map((h, idx) => `<th style="text-align:${aligns[idx] || 'left'}">${renderMarkdownInline(h)}</th>`)
          .join('');
        const tbody = rows
          .map((r) => {
            const tds = headers
              .map((_, idx) => `<td style="text-align:${aligns[idx] || 'left'}">${renderMarkdownInline(r[idx] || '')}</td>`)
              .join('');
            return `<tr>${tds}</tr>`;
          })
          .join('');
        htmlParts.push(
          `<div class="md-table-wrap" data-line-start="${startLine}" data-line-end="${endLine}">` +
            `<table class="md-table"><thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table>` +
          `</div>`,
        );
        continue;
      }

      // 无序 / 任务列表
      if (/^\s*[-*+]\s+/.test(line)) {
        const startLine = i + 1;
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          const rawItem = lines[i].replace(/^\s*[-*+]\s+/, '');
          const taskMatch = /^\[([ xX])\]\s+(.*)$/.exec(rawItem);
          const ln = i + 1;
          if (taskMatch) {
            const checked = taskMatch[1].toLowerCase() === 'x';
            items.push(
              `<li class="md-task-item" data-line-start="${ln}" data-line-end="${ln}">` +
                `<span class="md-task-box${checked ? ' checked' : ''}" aria-hidden="true">${checked ? '✓' : ''}</span>` +
                `<span>${renderMarkdownInline(taskMatch[2])}</span>` +
              `</li>`,
            );
          } else {
            items.push(`<li data-line-start="${ln}" data-line-end="${ln}">${renderMarkdownInline(rawItem)}</li>`);
          }
          i += 1;
        }
        htmlParts.push(`<ul data-line-start="${startLine}" data-line-end="${i}">${items.join('')}</ul>`);
        continue;
      }

      // 有序列表
      if (/^\s*\d+\.\s+/.test(line)) {
        const startLine = i + 1;
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          const rawItem = lines[i].replace(/^\s*\d+\.\s+/, '');
          const ln = i + 1;
          items.push(`<li data-line-start="${ln}" data-line-end="${ln}">${renderMarkdownInline(rawItem)}</li>`);
          i += 1;
        }
        htmlParts.push(`<ol data-line-start="${startLine}" data-line-end="${i}">${items.join('')}</ol>`);
        continue;
      }

      // 普通段落
      const startLine = i + 1;
      const paraLines = [];
      while (
        i < lines.length &&
        lines[i].trim() !== '' &&
        !/^(#{1,6}\s|```|~~~|>|\s*[-*+]\s+|\s*\d+\.\s+|([-*_])\1{2,}\s*$)/.test(lines[i].trim())
      ) {
        if (lines[i].includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) break;
        paraLines.push(lines[i]);
        i += 1;
      }
      htmlParts.push(
        `<p data-line-start="${startLine}" data-line-end="${i}">${paraLines.map((l) => renderMarkdownInline(l)).join('<br />')}</p>`,
      );
    }

    return {
      html: htmlParts.join('\n'),
      toc,
    };
  }

  /* ==================== 响应式宽度与拖拽分栏 ==================== */
  function updateResponsiveLayout(width) {
    const safeW = Number(width) > 0 ? Number(width) : window.innerWidth;
    const compactTopbar = safeW < COMPACT_TOPBAR_BREAKPOINT;
    const narrow = safeW < NARROW_BREAKPOINT;
    const ultraNarrow = safeW < ULTRA_NARROW_BREAKPOINT;
    const prevNarrow = state.isNarrow;

    state.isCompactTopbar = compactTopbar;
    state.isNarrow = narrow;
    state.isUltraNarrow = ultraNarrow;

    const shell = $('app-shell');
    shell.classList.toggle('is-compact-topbar', compactTopbar);
    shell.classList.toggle('is-narrow', narrow);
    shell.classList.toggle('is-ultra-narrow', ultraNarrow);

    if (!narrow) {
      state.drawerOpen = false;
      shell.classList.remove('drawer-open');
      $('drawer-backdrop').classList.add('hidden');
      $('btn-toggle-sidebar').classList.toggle('active', !state.sidebarCollapsed);
      $('btn-toggle-sidebar').setAttribute('aria-expanded', String(!state.sidebarCollapsed));
    } else if (!prevNarrow) {
      // 刚切到窄屏时收起抽屉避免挡住正文
      setDrawerOpen(false);
    }
    if (state.activeFile?.isMarkdown) {
      syncMarkdownModeUI();
    }
  }

  function setDrawerOpen(open) {
    const shell = $('app-shell');
    if (state.isNarrow) {
      state.drawerOpen = Boolean(open);
      shell.classList.toggle('drawer-open', state.drawerOpen);
      $('drawer-backdrop').classList.toggle('hidden', !state.drawerOpen);
      $('btn-toggle-sidebar').classList.toggle('active', state.drawerOpen);
      $('btn-toggle-sidebar').setAttribute('aria-expanded', String(state.drawerOpen));
    } else {
      state.sidebarCollapsed = !open;
      shell.classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
      $('btn-toggle-sidebar').classList.toggle('active', !state.sidebarCollapsed);
      $('btn-toggle-sidebar').setAttribute('aria-expanded', String(!state.sidebarCollapsed));
    }
  }

  function initSplitResizer() {
    const resizer = $('split-resizer');
    try {
      const saved = Number(window.localStorage.getItem(TREE_WIDTH_KEY) || 0);
      if (saved >= 190 && saved <= 460) {
        document.documentElement.style.setProperty('--tree-width', `${saved}px`);
      }
    } catch {
      // 忽略
    }

    let dragging = false;
    let startX = 0;
    let startWidth = 268;

    resizer.addEventListener('mousedown', (ev) => {
      if (state.isNarrow) return;
      dragging = true;
      startX = ev.clientX;
      startWidth = $('tree-pane').getBoundingClientRect().width;
      resizer.classList.add('dragging');
      document.body.style.userSelect = 'none';
    });

    window.addEventListener('mousemove', (ev) => {
      if (!dragging) return;
      /* 目录树位于右栏：向左拖动增大右栏宽度，向右拖动收窄右栏宽度 */
      const next = Math.min(460, Math.max(190, Math.round(startWidth - (ev.clientX - startX))));
      document.documentElement.style.setProperty('--tree-width', `${next}px`);
    });

    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      resizer.classList.remove('dragging');
      document.body.style.userSelect = '';
      try {
        const cur = Math.round($('tree-pane').getBoundingClientRect().width);
        window.localStorage.setItem(TREE_WIDTH_KEY, String(cur));
      } catch {
        // 忽略
      }
    });
  }

  /* ==================== 多根目录树加载、渲染与键盘导航 ==================== */
  async function loadDirectory(wsIdOrRel, dirRelOrOpts = '', maybeOpts = {}) {
    let wsId = '';
    let dirRel = '';
    let opts = {};
    if (typeof dirRelOrOpts === 'object' && dirRelOrOpts !== null) {
      const parsed = parseNodeKey(wsIdOrRel);
      wsId = parsed.wsId;
      dirRel = parsed.relPath;
      opts = dirRelOrOpts;
    } else {
      wsId = String(wsIdOrRel || '').trim() || (getPrimaryWorkspace()?.id || '');
      dirRel = normalizeRelClean(dirRelOrOpts);
      opts = maybeOpts || {};
    }

    const ws = getWorkspaceById(wsId) || getPrimaryWorkspace();
    if (!ws) return null;
    const cacheKey = makeNodeKey(ws.id, dirRel);
    const depth = Number(opts.depth || 1);
    state.loadingDirs.add(cacheKey);
    try {
      const res = await apiGet('/api/tree', {
        wsId: ws.id,
        root: ws.rootDir,
        path: dirRel,
        depth,
        showIgnored: state.settings.showIgnoredDirs ? '1' : '0',
        force: opts.force ? '1' : '',
      });
      if (!res?.ok) throw new Error(res?.error || '读取目录失败');
      if (typeof res.totalChanged === 'number') {
        ws.changedCount = res.totalChanged;
        ws.isGitRepo = Boolean(res.isGitRepo);
        recomputeAggregatedGitCount();
      }
      storeTreeEntriesRecursive(ws.id, dirRel, res.entries || [], Boolean(opts.autoExpandLoaded));
      if (!opts.silentRender) {
        renderTree();
      }
      return res;
    } catch (err) {
      showToast(`目录读取失败（${ws.label}）：${err.message}`, 'error');
      return null;
    } finally {
      state.loadingDirs.delete(cacheKey);
    }
  }

  function storeTreeEntriesRecursive(wsId, parentRel, entries, autoExpandLoaded) {
    const parentKey = makeNodeKey(wsId, parentRel);
    const tagged = (entries || []).map((item) => ({
      ...item,
      wsId,
      key: makeNodeKey(wsId, item.relPath),
    }));
    state.dirCache.set(parentKey, tagged);
    for (const item of tagged) {
      if (item.kind === 'dir' && Array.isArray(item.children)) {
        if (autoExpandLoaded && !item.ignored) {
          state.expandedDirs.add(item.key);
        }
        storeTreeEntriesRecursive(wsId, item.relPath, item.children, autoExpandLoaded);
      }
    }
  }

  async function refreshTreePreserveExpanded() {
    const expandedDirSnapshot = Array.from(state.expandedDirs);
    const expandedRootSnapshot = Array.from(state.expandedRoots);
    state.dirCache.clear();
    await Promise.allSettled(
      state.workspaces
        .filter((ws) => expandedRootSnapshot.includes(ws.id))
        .map((ws) => loadDirectory(ws.id, '', { depth: 1, force: true, silentRender: true })),
    );
    await Promise.allSettled(
      expandedDirSnapshot.map((k) => {
        const { wsId, relPath } = parseNodeKey(k);
        if (!wsId || !getWorkspaceById(wsId) || !state.expandedRoots.has(wsId)) return Promise.resolve();
        return loadDirectory(wsId, relPath, { depth: 1, silentRender: true });
      }),
    );
    renderTree();
  }

  function renderIndentGuides(level) {
    if (level <= 0) return '';
    let html = '';
    for (let i = 0; i < level; i += 1) {
      html += '<span class="indent-guide"></span>';
    }
    return `<span class="tree-indent">${html}</span>`;
  }

  function renderDirAggregateBadge(agg) {
    if (!agg || !agg.total || state.settings.collapsedBadgesEnabled === false) return '';
    const parts = [];
    if (agg.m > 0) parts.push(`<span class="dir-agg-m">M${agg.m}</span>`);
    if (agg.a > 0) parts.push(`<span class="dir-agg-a">A${agg.a}</span>`);
    if (agg.d > 0) parts.push(`<span class="dir-agg-d">D${agg.d}</span>`);
    if (parts.length === 0) return '';
    return `<span class="dir-agg-badge" title="子目录变更聚合：修改 ${agg.m} / 新增 ${agg.a} / 删除 ${agg.d}">${parts.join('')}</span>`;
  }

  function buildFlatVisibleTree() {
    const flat = [];
    function walkDir(ws, parentRel, depth) {
      const parentKey = makeNodeKey(ws.id, parentRel);
      const items = state.dirCache.get(parentKey) || [];
      for (const entry of items) {
        const nodeKey = entry.key || makeNodeKey(ws.id, entry.relPath);
        flat.push({
          key: nodeKey,
          wsId: ws.id,
          ws,
          entry: { ...entry, wsId: ws.id, key: nodeKey },
          depth,
        });
        if (entry.kind === 'dir' && state.expandedDirs.has(nodeKey)) {
          walkDir(ws, entry.relPath, depth + 1);
        }
      }
    }

    for (const ws of state.workspaces) {
      const rootKey = makeNodeKey(ws.id, '');
      flat.push({
        key: rootKey,
        wsId: ws.id,
        ws,
        entry: {
          kind: 'workspace-root',
          name: ws.label,
          relPath: '',
          wsId: ws.id,
          key: rootKey,
          rootDir: ws.rootDir,
          source: ws.source,
          isPinned: ws.isPinned,
          changedCount: ws.changedCount,
          isGitRepo: ws.isGitRepo,
        },
        depth: 0,
      });
      if (state.expandedRoots.has(ws.id)) {
        walkDir(ws, '', 1);
      }
    }
    return flat;
  }

  function renderTree() {
    const container = $('tree-list');
    if (state.searchQuery.trim()) return; // 搜索激活时保留搜索列表视图

    const flat = buildFlatVisibleTree();
    state.visibleTreeRows = flat;

    let dirCount = 0;
    let fileCount = 0;
    const html = [];

    for (const row of flat) {
      const { entry, depth, ws, key } = row;

      // 1. VS Code 多根工作区分组头
      if (entry.kind === 'workspace-root') {
        const isExpanded = state.expandedRoots.has(ws.id);
        const isFocused = state.focusedTreeKey === key;
        const isPulsing = state.finderPulseKey === key;
        const classes = ['tree-row', 'tree-ws-root'];
        if (isFocused) classes.push('focused');
        if (isPulsing) classes.push('finder-pulse');

        const chevronHtml = `<span class="chevron">${isExpanded ? ICO.chevDown : ICO.chevRight}</span>`;
        const iconHtml = renderMaterialFolderIcon(ws.name, isExpanded, '', { isRoot: true });
        const sourceTag =
          ws.source === 'host'
            ? '<span class="ws-source-tag is-host" title="来自当前 Antigravity 会话">会话</span>'
            : '<span class="ws-source-tag is-pinned" title="用户添加的常驻浏览目录">常驻</span>';
        const gitPill =
          ws.changedCount > 0
            ? `<span class="mini-pill amber" title="${escapeAttr(ws.label)} 未提交变更文件数">${ws.changedCount}</span>`
            : '';
        const unpinAct =
          ws.source === 'pinned' || ws.isPinned
            ? `<button type="button" class="mini-act" data-ws-act="unpin" data-ws-id="${escapeAttr(ws.id)}" title="移除常驻目录">×</button>`
            : '';

        const hoverActs =
          `<span class="row-hover-actions">` +
            `<button type="button" class="mini-act green" data-ws-act="finder" data-ws-id="${escapeAttr(ws.id)}" title="在 Finder 中打开工作区">${ICO.finder}</button>` +
            `<button type="button" class="mini-act" data-ws-act="copy-root" data-ws-id="${escapeAttr(ws.id)}" title="复制工作区绝对路径">${ICO.copy}</button>` +
            `<button type="button" class="mini-act" data-ws-act="refresh" data-ws-id="${escapeAttr(ws.id)}" title="刷新此工作区">${ICO.refresh}</button>` +
            `${unpinAct}` +
          `</span>`;

        html.push(
          `<div class="${classes.join(' ')}" role="treeitem" tabindex="-1"` +
            ` data-key="${escapeAttr(key)}" data-ws-id="${escapeAttr(ws.id)}" data-path="" data-kind="workspace-root"` +
            ` aria-expanded="${isExpanded}">` +
            `${chevronHtml}${iconHtml}` +
            `<span class="tree-name tree-ws-root-name" title="${escapeAttr(ws.rootDir)}">${escapeHtml(ws.label)}</span>` +
            `${sourceTag}${gitPill}${hoverActs}` +
          `</div>`,
        );
        continue;
      }

      // 2. 普通目录与文件节点
      const isDir = entry.kind === 'dir';
      if (isDir) dirCount += 1;
      else fileCount += 1;

      const isExpanded = isDir && state.expandedDirs.has(key);
      const isSelected = state.selectedKey === key;
      const isFocused = state.focusedTreeKey === key;
      const isPulsing = state.finderPulseKey === key;

      const classes = ['tree-row'];
      if (isSelected) classes.push('selected');
      if (isFocused) classes.push('focused');
      if (entry.ignored) classes.push('is-ignored');
      if (isPulsing) classes.push('finder-pulse');

      const indentHtml = renderIndentGuides(depth);
      const chevronHtml = isDir
        ? `<span class="chevron">${isExpanded ? ICO.chevDown : ICO.chevRight}</span>`
        : '<span class="leaf-pad"></span>';

      let iconHtml = '';
      if (isDir) {
        iconHtml = renderMaterialFolderIcon(entry.name || entry.relPath, isExpanded);
      } else {
        const meta = getFileIconMeta(entry.ext, entry.name);
        iconHtml = `<span class="file-ico ${meta.cls}">${escapeHtml(meta.label)}</span>`;
      }

      let badgeHtml = '';
      if (entry.ignored) {
        badgeHtml += '<span class="ignored-tag">忽略</span>';
      } else if (isDir && !isExpanded && entry.gitAggregate) {
        badgeHtml += renderDirAggregateBadge(entry.gitAggregate);
      } else if (!isDir && entry.gitStatus) {
        const gs = entry.gitStatus.toUpperCase();
        const cls = gs === 'A' ? 'git-a' : gs === 'D' ? 'git-d' : 'git-m';
        badgeHtml += `<span class="git-badge ${cls}">${escapeHtml(gs)}</span>`;
      }

      const hoverActs =
        `<span class="row-hover-actions">` +
          `<button type="button" class="mini-act green" data-row-act="finder" data-key="${escapeAttr(key)}" title="在 Finder 中定位">${ICO.finder}</button>` +
          `<button type="button" class="mini-act" data-row-act="copy" data-key="${escapeAttr(key)}" title="复制路径">${ICO.copy}</button>` +
          `<button type="button" class="mini-act blue" data-row-act="mention" data-key="${escapeAttr(key)}" title="发送 @引用 给 AI">@</button>` +
        `</span>`;

      html.push(
        `<div class="${classes.join(' ')}" role="treeitem" tabindex="-1"` +
          ` data-key="${escapeAttr(key)}" data-ws-id="${escapeAttr(ws.id)}" data-path="${escapeAttr(entry.relPath)}" data-kind="${entry.kind}" data-git="${escapeAttr(entry.gitStatus || '')}"` +
          ` aria-selected="${isSelected}"${isDir ? ` aria-expanded="${isExpanded}"` : ''}>` +
          `${indentHtml}${chevronHtml}${iconHtml}` +
          `<span class="tree-name${isDir ? ' tree-dir-name' : ''}" title="${escapeAttr(`${ws.label}/${entry.relPath}`)}">${escapeHtml(entry.name)}</span>` +
          `${badgeHtml}${hoverActs}` +
        `</div>`,
      );
    }

    if (html.length === 0) {
      container.innerHTML = '<div class="tree-empty-hint">暂无已挂载工作区，点击顶部「+」可添加常驻目录</div>';
    } else {
      container.innerHTML = html.join('');
    }

    const wsSummaryPrefix = state.workspaces.length > 1 ? `${state.workspaces.length} 根 · ` : '';
    $('tree-footer-stats').textContent = `${wsSummaryPrefix}${dirCount} 目录 · ${fileCount} 文件`;
    $('tree-footer-git').innerHTML = state.isGitRepo
      ? (state.changedCount > 0
        ? `<span style="color:var(--amber-bright);">变更 ${state.changedCount}</span>`
        : '<span style="color:var(--green-bright);">工作树干净</span>')
      : '<span>非 Git</span>';
  }

  async function toggleWorkspaceRoot(wsId) {
    const ws = getWorkspaceById(wsId);
    if (!ws) return;
    const rootKey = makeNodeKey(ws.id, '');
    if (state.loadingDirs.has(rootKey)) return;
    if (state.expandedRoots.has(ws.id)) {
      state.expandedRoots.delete(ws.id);
      renderTree();
      return;
    }
    state.expandedRoots.add(ws.id);
    if (!state.dirCache.has(rootKey)) {
      await loadDirectory(ws.id, '', { depth: 1 });
    } else {
      renderTree();
    }
  }

  async function toggleDirectory(targetKey) {
    const ref = resolveTargetRef(targetKey);
    if (!ref.ws) return;
    if (!ref.relPath) {
      await toggleWorkspaceRoot(ref.ws.id);
      return;
    }
    const key = ref.key;
    if (state.loadingDirs.has(key)) return;
    if (state.expandedDirs.has(key)) {
      state.expandedDirs.delete(key);
      renderTree();
      return;
    }
    state.expandedRoots.add(ref.ws.id);
    state.expandedDirs.add(key);
    if (!state.dirCache.has(key)) {
      await loadDirectory(ref.ws.id, ref.relPath, { depth: 1 });
    } else {
      renderTree();
    }
  }

  async function expandAllShallow() {
    const targets = state.workspaces.filter((w) => state.expandedRoots.has(w.id));
    const list = targets.length > 0 ? targets : state.workspaces.slice(0, 1);
    for (const ws of list) {
      state.expandedRoots.add(ws.id);
    }
    await Promise.allSettled(
      list.map((ws) => loadDirectory(ws.id, '', { depth: 4, autoExpandLoaded: true, silentRender: true })),
    );
    renderTree();
    showToast('已展开工作区目录（至 4 层）', 'info');
  }

  function collapseAllDirs() {
    state.expandedDirs.clear();
    renderTree();
    showToast('已一键收起全部子目录', 'info');
  }

  async function locateFileInTree(targetInput) {
    const ref = targetInput ? resolveTargetRef(targetInput) : (state.activeFile ? resolveTargetRef(state.activeFile) : null);
    if (!ref || !ref.ws || !ref.relPath) {
      showToast('当前尚未打开文件', 'info');
      return;
    }
    if (state.activeView !== 'workspace') {
      switchMainView('workspace');
    }
    if (state.searchQuery) {
      clearSearch();
    }
    if (state.isNarrow || state.sidebarCollapsed) {
      setDrawerOpen(true);
    }

    state.expandedRoots.add(ref.ws.id);
    const rootKey = makeNodeKey(ref.ws.id, '');
    if (!state.dirCache.has(rootKey)) {
      await loadDirectory(ref.ws.id, '', { depth: 1, silentRender: true });
    }

    const parts = ref.relPath.split('/').filter(Boolean);
    let cur = '';
    for (let idx = 0; idx < parts.length - 1; idx += 1) {
      cur = cur ? `${cur}/${parts[idx]}` : parts[idx];
      const curKey = makeNodeKey(ref.ws.id, cur);
      state.expandedDirs.add(curKey);
      if (!state.dirCache.has(curKey)) {
        await loadDirectory(ref.ws.id, cur, { depth: 1, silentRender: true });
      }
    }
    state.selectedKey = ref.key;
    state.focusedTreeKey = ref.key;
    renderTree();

    const rowEl = $('tree-list').querySelector(`[data-key="${CSS.escape(ref.key)}"]`);
    if (rowEl) {
      rowEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
      triggerFinderPulse(ref.key);
    }
  }

  function triggerFinderPulse(nodeKey) {
    state.finderPulseKey = nodeKey;
    if (state.finderPulseTimer) window.clearTimeout(state.finderPulseTimer);
    renderTree();
    state.finderPulseTimer = window.setTimeout(() => {
      state.finderPulseKey = '';
      const activeEl = $('tree-list').querySelector('.tree-row.finder-pulse');
      if (activeEl) activeEl.classList.remove('finder-pulse');
    }, 1200);
  }

  async function revealInFinder(targetInput, opts = {}) {
    const ref = resolveTargetRef(targetInput);
    if (!ref.ws) return;
    triggerFinderPulse(ref.key);
    try {
      const res = await apiPost('/api/reveal', {
        wsId: ref.ws.id,
        root: ref.rootDir,
        path: ref.relPath,
        openDefault: Boolean(opts.openDefault),
      });
      if (!res?.ok) {
        throw new Error(res?.error || '系统定位失败');
      }
      const name = (ref.relPath ? ref.relPath.split('/').pop() : ref.wsLabel) || ref.rootDir;
      showToast(opts.openDefault ? `已用默认应用打开 ${name}` : `已在 Finder 中定位 ${name}`);
    } catch (err) {
      showToast(`打开失败：${err.message}`, 'error');
    }
  }

  /* ==================== 非连续模糊搜索（⌘P） ==================== */
  function highlightFuzzyName(name, indices) {
    if (!Array.isArray(indices) || indices.length === 0) return escapeHtml(name);
    const set = new Set(indices);
    let html = '';
    for (let i = 0; i < name.length; i += 1) {
      const ch = escapeHtml(name[i]);
      html += set.has(i) ? `<span class="hl">${ch}</span>` : ch;
    }
    return html;
  }

  async function runWorkspaceSearch() {
    const q = state.searchQuery.trim();
    const treeEl = $('tree-list');
    const resEl = $('search-results-list');
    const filtersBar = $('search-filters-bar');
    const clearBtn = $('btn-search-clear');
    const kbdHint = $('search-kbd-hint');

    const active = q.length > 0 || state.searchFilter !== 'all';
    clearBtn.classList.toggle('hidden', !q);
    kbdHint.classList.toggle('hidden', q.length > 0);
    filtersBar.classList.toggle('hidden', !active);

    if (!active) {
      resEl.classList.add('hidden');
      treeEl.classList.remove('hidden');
      renderTree();
      return;
    }

    treeEl.classList.add('hidden');
    resEl.classList.remove('hidden');

    try {
      const res = await apiGet('/api/search', {
        q,
        filter: state.searchFilter,
      });
      if (!res?.ok) throw new Error(res?.error || '搜索失败');
      state.searchResults = (res.items || []).map((item) => ({
        ...item,
        key: makeNodeKey(item.wsId || getPrimaryWorkspace()?.id || '', item.relPath),
      }));
      state.searchCounts = res.counts || { all: 0, code: 0, markdown: 0, changed: 0 };
      state.searchTruncated = Boolean(res.truncated);
      state.searchFocusedIdx = state.searchResults.length > 0 ? 0 : -1;
      renderSearchResults();
    } catch (err) {
      resEl.innerHTML = `<div class="tree-empty-hint">搜索失败：${escapeHtml(err.message)}</div>`;
    }
  }

  function renderSearchResults() {
    const resEl = $('search-results-list');
    const counts = state.searchCounts;
    document.querySelectorAll('#search-filters-bar [data-cnt]').forEach((el) => {
      const k = el.getAttribute('data-cnt');
      el.textContent = String(counts[k] ?? 0);
    });
    document.querySelectorAll('#search-filters-bar .filter-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-filter') === state.searchFilter);
    });

    if (state.searchResults.length === 0) {
      resEl.innerHTML = '<div class="tree-empty-hint">未匹配到符合条件的工作区文件</div>';
      return;
    }

    const isMulti = state.workspaces.length > 1;
    resEl.innerHTML = state.searchResults
      .map((item, idx) => {
        const isDir = item.kind === 'dir';
        const key = item.key || makeNodeKey(item.wsId || '', item.relPath);
        const iconHtml = isDir
          ? renderMaterialFolderIcon(item.name || item.relPath, false)
          : (() => {
              const meta = getFileIconMeta(item.ext, item.name);
              return `<span class="file-ico ${meta.cls}">${escapeHtml(meta.label)}</span>`;
            })();
        const dirIconHtml = renderMaterialFolderIcon(
          item.dirPath || item.wsLabel || state.workspaceName || 'workspace',
          false,
          'mi-folder-xs',
          item.dirPath ? null : { isRoot: true },
        );
        const wsChipHtml = isMulti && item.wsLabel
          ? `<span class="ws-mini-chip${item.source === 'pinned' ? ' is-pinned' : ''}" title="${escapeAttr(item.rootDir || item.wsLabel)}">${escapeHtml(item.wsLabel)}</span>`
          : '';
        const focused = idx === state.searchFocusedIdx;
        const badge = item.gitStatus
          ? `<span class="git-badge ${item.gitStatus === 'A' ? 'git-a' : item.gitStatus === 'D' ? 'git-d' : 'git-m'}">${escapeHtml(item.gitStatus)}</span>`
          : '';
        return (
          `<div class="tree-row search-row${focused ? ' selected' : ''}" role="option" aria-selected="${focused}"` +
            ` data-search-idx="${idx}" data-key="${escapeAttr(key)}" data-ws-id="${escapeAttr(item.wsId || '')}" data-path="${escapeAttr(item.relPath)}" data-kind="${isDir ? 'dir' : 'file'}">` +
            `${iconHtml}` +
            `<div class="search-row-text">` +
              `<span class="search-row-name">${highlightFuzzyName(item.name, item.nameIndices)}</span>` +
              `<span class="search-row-dir mono">${wsChipHtml}${dirIconHtml}<span class="search-row-dir-text">${escapeHtml(item.dirPath || '/')}</span></span>` +
            `</div>` +
            `${badge}` +
            `<span class="row-hover-actions">` +
              `<button type="button" class="mini-act green" data-row-act="finder" data-key="${escapeAttr(key)}" title="Finder 定位">${ICO.finder}</button>` +
              `<button type="button" class="mini-act blue" data-row-act="mention" data-key="${escapeAttr(key)}" title="复制 @引用">@</button>` +
            `</span>` +
          `</div>`
        );
      })
      .join('');

    $('tree-footer-stats').textContent = `命中 ${state.searchResults.length} 项${state.searchTruncated ? ' (部分截断)' : ''}`;
  }

  function clearSearch() {
    state.searchQuery = '';
    state.searchFilter = 'all';
    $('tree-search-input').value = '';
    runWorkspaceSearch();
  }

  function focusSearchInput() {
    if (state.activeView !== 'workspace') {
      switchMainView('workspace');
    }
    if (state.isNarrow || state.sidebarCollapsed) {
      setDrawerOpen(true);
    }
    const input = $('tree-search-input');
    input.focus();
    input.select();
  }

  /* ==================== 多标签与文件读取/预览（跨工作区并存） ==================== */
  function findGitStatusForKey(targetKey) {
    const ref = resolveTargetRef(targetKey);
    for (const entries of state.dirCache.values()) {
      for (const e of entries) {
        if ((e.key || makeNodeKey(e.wsId || '', e.relPath)) === ref.key) return e.gitStatus || '';
      }
    }
    const ch = state.changesReport?.files?.find(
      (f) => makeNodeKey(f.wsId || '', f.relPath) === ref.key,
    );
    return ch?.status || '';
  }

  function renderOpenTabs() {
    const bar = $('open-tabs-bar');
    const list = $('open-tabs-list');
    const count = $('open-tabs-count');

    if (state.activeView !== 'workspace' || state.openTabs.length === 0) {
      bar.classList.add('hidden');
      return;
    }

    const nameFreq = new Map();
    for (const tab of state.openTabs) {
      nameFreq.set(tab.name, (nameFreq.get(tab.name) || 0) + 1);
    }

    bar.classList.remove('hidden');
    count.textContent = `已开 ${state.openTabs.length}`;
    list.innerHTML = state.openTabs
      .map((tab) => {
        const isActive = state.activeFile?.key === tab.key;
        const meta = getFileIconMeta(tab.ext, tab.name);
        const gs = tab.gitStatus || findGitStatusForKey(tab.key);
        const dot = gs
          ? `<span class="doc-tab-dot ${gs === 'A' ? 'git-a' : gs === 'D' ? 'git-d' : 'git-m'}" title="Git 状态: ${escapeAttr(gs)}"></span>`
          : '';
        const showWsBadge = (nameFreq.get(tab.name) || 0) > 1 || state.workspaces.length > 1;
        const wsHint = showWsBadge && tab.wsLabel
          ? `<span class="doc-tab-ws">· ${escapeHtml(tab.wsLabel)}</span>`
          : '';
        const fullTip = tab.wsLabel ? `${tab.wsLabel}/${tab.relPath}` : tab.relPath;
        return (
          `<div class="doc-tab${isActive ? ' active' : ''}" role="tab" aria-selected="${isActive}"` +
            ` data-tab-key="${escapeAttr(tab.key)}" title="${escapeAttr(fullTip)}">` +
            `<span class="file-ico ${meta.cls}">${escapeHtml(meta.label)}</span>` +
            `<span class="doc-tab-name">${escapeHtml(tab.name)}</span>` +
            `${wsHint}` +
            `${dot}` +
            `<button type="button" class="doc-tab-close" data-close-tab="${escapeAttr(tab.key)}" title="关闭标签" aria-label="关闭 ${escapeAttr(tab.name)}">×</button>` +
          `</div>`
        );
      })
      .join('');
  }

  function closeTab(tabKey) {
    const idx = state.openTabs.findIndex((t) => t.key === tabKey || t.relPath === tabKey);
    if (idx < 0) return;
    const removed = state.openTabs[idx];
    state.openTabs.splice(idx, 1);

    if (state.activeFile?.key === removed.key) {
      if (state.openTabs.length > 0) {
        const nextTab = state.openTabs[Math.min(idx, state.openTabs.length - 1)];
        openFilePreview(nextTab.key);
      } else {
        state.activeFile = null;
        state.selectedLineRange = null;
        state.lineAnchor = null;
        hideSelectionPopover();
        closeCodeFindBar();
        $('preview-active').classList.add('hidden');
        $('preview-empty').classList.remove('hidden');
        renderOpenTabs();
        syncHostTabTitle();
      }
    } else {
      renderOpenTabs();
    }
  }

  function hasHostAuxPane() {
    return typeof window.sidecar?.ui?.toggleAuxPane === 'function';
  }

  function findCachedTreeEntry(targetInput) {
    const ref = resolveTargetRef(targetInput);
    if (!ref.key) return null;
    for (const entries of state.dirCache.values()) {
      for (const e of entries) {
        if ((e.key || makeNodeKey(e.wsId || '', e.relPath)) === ref.key) return e;
      }
    }
    return null;
  }

  function getFileExtensionLower(relPath) {
    const base = String(relPath || '').split('/').pop() || '';
    const dot = base.lastIndexOf('.');
    return dot > 0 ? base.slice(dot).toLowerCase() : '';
  }

  function isNonPreviewableBinaryExt(ext) {
    return NON_PREVIEWABLE_BINARY_EXTS.has(String(ext || '').toLowerCase());
  }

  function buildFileUri(absPath) {
    const raw = String(absPath || '').trim();
    if (!raw) return '';
    const decoded = /^file:\/\//i.test(raw) ? decodeFileUriToPath(raw) : raw;
    if (!decoded) return '';
    const norm = decoded.replace(/\\/g, '/');
    const trimmed = norm.length > 1 && !/^[A-Za-z]:\/?$/.test(norm) ? norm.replace(/\/+$/, '') : norm;
    if (!trimmed) return '';
    if (/^[A-Za-z]:(?:\/|$)/.test(trimmed)) {
      const segs = trimmed.split('/').map((s, idx) => (idx === 0 ? s : encodeURIComponent(s)));
      return `file:///${segs.join('/')}`;
    }
    if (trimmed.startsWith('//')) {
      const parts = trimmed.slice(2).split('/');
      const host = parts.shift() || '';
      const rest = parts.map((s) => encodeURIComponent(s)).join('/');
      return `file://${host}/${rest}`;
    }
    const clean = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    return `file://${clean.split('/').map((s) => encodeURIComponent(s)).join('/')}`;
  }

  async function openFileInHostTab(targetInput, absPathOverride, opts = {}) {
    if (!hasHostAuxPane()) return { ok: false, reason: 'NO_HOST_API' };
    const ref = resolveTargetRef(targetInput);
    const cached = findCachedTreeEntry(ref);
    if (opts.kind === 'dir' || opts.kind === 'workspace-root' || cached?.kind === 'dir') {
      if (!opts.silentToast) showToast('目录无法在文件标签栏打开，请直接展开浏览或 Finder 定位', 'info');
      return { ok: false, reason: 'IS_DIRECTORY' };
    }
    const abs = buildPathString(ref, 'absolute', absPathOverride);
    const uri = buildFileUri(abs);
    if (!uri) return { ok: false, reason: 'INVALID_URI' };

    /* 350ms 去重防抖：防止双击触发 Finder 时前置两次 click 重复轰炸宿主 IPC */
    const now = Date.now();
    if (!opts.bypassThrottle && state.lastHostOpenUri === uri && now - state.lastHostOpenAt < 350) {
      return { ok: true, throttled: true, uri };
    }
    state.lastHostOpenUri = uri;
    state.lastHostOpenAt = now;

    try {
      const res = await Promise.resolve(window.sidecar.ui.toggleAuxPane({ tabType: 'fileView', uri }));
      if (res && typeof res === 'object' && res.ok === false) {
        throw new Error(res.error || '宿主拒绝打开该文件');
      }
      if (!opts.silentToast) {
        const baseName = String(ref.relPath || '').split('/').pop() || ref.relPath;
        showToast(`已在 Antigravity 顶部标签栏打开 ${baseName}`);
      }
      return { ok: true, uri };
    } catch (err) {
      const msg = String(err?.message || err || '宿主标签栏不可用');
      if (!opts.silentToast) {
        showToast(`原生标签栏打开失败，已留在工作台预览：${msg}`, 'error');
      }
      return { ok: false, reason: 'HOST_ERROR', error: msg };
    }
  }

  function updateTreeMetaHint() {
    const el = $('tree-meta-right');
    if (!el) return;
    if (state.sidebarOnlyMode && hasHostAuxPane()) {
      el.textContent = '单击 → 原生 Tab';
      el.title = '单击文件直开 Antigravity 原生标签栏，双击文件定位 Finder';
      return;
    }
    el.textContent = state.settings.doubleClickAction === 'preview' ? '双击 → 预览' : '双击 → Finder';
    el.title = '';
  }

  function exitSidebarOnlyMode(silent = false) {
    if (!state.sidebarOnlyMode) return;
    state.sidebarOnlyMode = false;
    $('app-shell').classList.remove('sidebar-only-mode');
    syncHostTabModeUI();
    updateTreeMetaHint();
    if (!silent) {
      showToast('已切换为完整双栏工作台（面板内预览 + 右侧目录树）', 'info');
    }
  }

  function syncHostTabModeUI() {
    const supported = hasHostAuxPane();
    const modeBtn = $('btn-host-tab-mode');
    const modeLabel = $('host-tab-mode-label');
    const previewHostBtn = $('btn-preview-open-host-tab');
    const standaloneBanner = $('sidebar-standalone-banner');

    if (modeBtn) {
      const showToggle = supported && !state.sidebarOnlyMode;
      modeBtn.classList.toggle('hidden', !showToggle);
      modeBtn.classList.toggle('primary', showToggle && state.openInHostTab);
      modeBtn.setAttribute('aria-pressed', String(Boolean(showToggle && state.openInHostTab)));
      if (modeLabel) {
        modeLabel.textContent = state.openInHostTab ? '原生 Tab' : '面板内预览';
      }
      modeBtn.title = state.openInHostTab
        ? '当前：单击文件直开 Antigravity 顶部原生标签栏（点击切为仅面板内预览）'
        : '当前：单击文件仅留在面板内预览（点击切回直开原生标签栏）';
    }
    if (previewHostBtn) {
      previewHostBtn.classList.toggle('hidden', !supported);
    }
    if (standaloneBanner) {
      standaloneBanner.classList.toggle('hidden', !(state.sidebarOnlyMode && !supported));
    }
    updateTreeMetaHint();
    updatePreviewStatusBar();
  }

  async function openFilePreview(targetInput, opts = {}) {
    const ref = resolveTargetRef(targetInput);
    if (!ref.ws || !ref.relPath) return;

    const cachedEntry = findCachedTreeEntry(ref);
    if (cachedEntry?.kind === 'dir') {
      toggleDirectory(ref.key);
      return;
    }

    if (state.activeView !== 'workspace') {
      switchMainView('workspace');
    }

    /* 1. 紧凑单栏目录树模式极速直通：直接触发宿主原生文件 Tab，免去隐藏渲染开销 */
    if (state.sidebarOnlyMode && hasHostAuxPane() && !opts.localOnly && !opts.forceLocalPreview) {
      const ext = cachedEntry?.ext || getFileExtensionLower(ref.relPath);
      const name = cachedEntry?.name || ref.relPath.split('/').pop() || ref.relPath;
      state.selectedKey = ref.key;
      state.focusedTreeKey = ref.key;
      renderTree();

      if (isNonPreviewableBinaryExt(ext)) {
        showToast(`${name} 为二进制文件，请双击在 Finder 定位或右键默认应用打开`, 'info');
        return;
      }

      pushRecentFile({ ...ref, name, ext });
      const hostRes = await openFileInHostTab(ref, null, {
        bypassThrottle: Boolean(opts.forceHostTab),
      });
      if (hostRes.ok) {
        if (hasHostTabTitle()) {
          try {
            window.sidecar.ui.setTabTitle(`${name}${ref.wsLabel ? ` · ${ref.wsLabel}` : ''}`);
          } catch {
            // 忽略宿主版本差异异常
          }
        }
        return;
      }
      /* 宿主返回失败时优雅降级：展开完整双栏并走工作台本地预览 */
      exitSidebarOnlyMode(true);
    }

    /* 2. 非宿主独立浏览器或显式要求在面板内预览时，自动展开双栏预览 */
    if (state.sidebarOnlyMode && (!hasHostAuxPane() || opts.forceLocalPreview) && !opts.keepSidebarOnly) {
      exitSidebarOnlyMode(true);
      if (!hasHostAuxPane()) {
        showToast('已自动展开面板内预览区', 'info');
      }
    }

    try {
      const res = await apiGet('/api/file', {
        wsId: ref.ws.id,
        root: ref.rootDir,
        path: ref.relPath,
      });
      if (!res?.ok || !res.file) throw new Error(res?.error || '文件读取失败');
      const file = {
        ...res.file,
        wsId: res.file.wsId || ref.ws.id,
        wsLabel: res.file.wsLabel || ref.wsLabel,
        rootDir: res.file.rootDir || ref.rootDir,
        source: res.file.source || ref.source,
        key: makeNodeKey(res.file.wsId || ref.ws.id, res.file.relPath),
      };

      state.activeFile = file;
      state.selectedKey = file.key;
      if (!opts.preserveSelection) {
        state.selectedLineRange = null;
        state.lineAnchor = null;
        hideSelectionPopover();
      }
      if (!opts.preserveFind) {
        state.findMatches = [];
        state.findCurrentIdx = -1;
      }

      if (!state.openTabs.some((t) => t.key === file.key)) {
        state.openTabs.push({
          key: file.key,
          wsId: file.wsId,
          wsLabel: file.wsLabel,
          rootDir: file.rootDir,
          source: file.source,
          relPath: file.relPath,
          name: file.name,
          ext: file.ext,
          language: file.language,
          isMarkdown: file.isMarkdown,
          gitStatus: findGitStatusForKey(file.key),
        });
      }
      pushRecentFile(file);

      if (state.isNarrow && !state.sidebarOnlyMode && opts.closeDrawer !== false) {
        setDrawerOpen(false);
      }

      renderOpenTabs();
      renderTree();
      renderActiveFilePreview(opts);
      syncHostTabTitle();

      /* Antigravity 宿主环境下默认直开顶部原生文件 Tab；不可渲染二进制文件留在工作台操作卡不盲目强推 */
      const isNonPreviewableBin = Boolean(file.isBinary) && !HOST_PREVIEWABLE_BINARY_EXTS.has(String(file.ext || '').toLowerCase());
      const shouldTriggerHostTab =
        hasHostAuxPane() &&
        !opts.localOnly &&
        !opts.silentHostTab &&
        !opts.preserveScroll &&
        (state.openInHostTab || opts.forceHostTab === true) &&
        (!isNonPreviewableBin || opts.forceHostTab === true);
      if (shouldTriggerHostTab) {
        await openFileInHostTab(file, file.absPath, {
          bypassThrottle: Boolean(opts.forceHostTab),
        });
      } else if (hasHostAuxPane() && state.openInHostTab && isNonPreviewableBin && !opts.localOnly && !opts.silentHostTab) {
        showToast(`${file.name} 为二进制文件，已在工作台展示操作卡片`, 'info');
      }

      if (opts.highlightLines) {
        const start = Math.max(1, Number(opts.highlightLines.start) || 1);
        const end = Math.max(start, Number(opts.highlightLines.end) || start);
        if (file.isMarkdown && state.mdMode === 'render') {
          state.mdMode = 'split';
          syncMarkdownModeUI();
        }
        state.selectedLineRange = { start, end };
        applyLineSelectionHighlight();
        scrollToLine(start);
      }
    } catch (err) {
      showToast(`打开文件失败：${err.message}`, 'error');
    }
  }

  function renderActiveFilePreview(opts = {}) {
    const file = state.activeFile;
    if (!file) return;

    $('preview-empty').classList.add('hidden');
    $('preview-active').classList.remove('hidden');

    // 文件头面包屑与徽标（多工作区时在面包屑前置工作区短标签）
    const meta = getFileIconMeta(file.ext, file.name);
    const badge = $('preview-file-badge');
    badge.className = `file-ico ${meta.cls}`;
    badge.textContent = meta.label;

    const segs = file.relPath.split('/');
    const fileName = segs.pop() || file.name;
    const prefix = segs.length > 0 ? `${segs.join(' / ')} / ` : '';
    const wsPrefixHtml = state.workspaces.length > 1 && file.wsLabel
      ? `<span class="ws-mini-chip${file.source === 'pinned' ? ' is-pinned' : ''}">${escapeHtml(file.wsLabel)}</span>`
      : '';
    const bc = $('preview-breadcrumb');
    bc.innerHTML = `${wsPrefixHtml}${escapeHtml(prefix)}<strong>${escapeHtml(fileName)}</strong>`;
    bc.title = file.absPath || file.relPath;

    $('preview-truncated-badge').classList.toggle('hidden', !file.truncated);

    // 控制条显隐
    const isBinary = Boolean(file.isBinary);
    const isMd = !isBinary && Boolean(file.isMarkdown);
    $('md-controls').classList.toggle('hidden', !isMd);
    $('code-controls').classList.toggle('hidden', isBinary);

    $('binary-viewer').classList.toggle('hidden', !isBinary);
    $('code-viewer').classList.toggle('hidden', isBinary || isMd);
    $('markdown-viewer-wrap').classList.toggle('hidden', !isMd);

    if (isBinary) {
      closeCodeFindBar();
      const canTryHost = hasHostAuxPane();
      const parentDir = file.relPath.includes('/')
        ? file.relPath.slice(0, file.relPath.lastIndexOf('/'))
        : '';
      const binFolderIcon = renderMaterialFolderIcon(
        parentDir || file.wsLabel || state.workspaceName || 'workspace',
        true,
        'mi-folder-hero',
        parentDir ? null : { isRoot: true },
      );
      $('binary-viewer').innerHTML =
        `<div class="empty-card glass-popover compact">` +
          `<div class="empty-hero-icon">${binFolderIcon}</div>` +
          `<h3>二进制文件（不支持文本预览）</h3>` +
          `<p class="mono">${escapeHtml(file.wsLabel ? `${file.wsLabel}/${file.relPath}` : file.relPath)} · ${escapeHtml(formatBytes(file.size))}</p>` +
          `<div class="empty-actions">` +
            `<button type="button" class="chip-btn green" id="btn-bin-finder">${ICO.finder} 在 Finder 中定位</button>` +
            `<button type="button" class="chip-btn primary" id="btn-bin-open">${ICO.external} 用默认应用打开</button>` +
            (canTryHost
              ? `<button type="button" class="chip-btn" id="btn-bin-host-tab">${ICO.external} 尝试原生 Tab</button>`
              : '') +
          `</div>` +
        `</div>`;
      $('btn-bin-finder')?.addEventListener('click', () => revealInFinder(file));
      $('btn-bin-open')?.addEventListener('click', () => revealInFinder(file, { openDefault: true }));
      $('btn-bin-host-tab')?.addEventListener('click', () => openFileInHostTab(file, file.absPath, { bypassThrottle: true }));
    } else if (isMd) {
      renderMarkdownViews(file, opts);
    } else {
      renderCodeIntoElement($('code-viewer'), file, opts);
    }

    updateCopyRangeHint();
    updatePreviewStatusBar();
  }

  function renderCodeIntoElement(container, file, opts = {}) {
    const prevScrollTop = opts.preserveScroll ? container.scrollTop : 0;
    const prevScrollLeft = opts.preserveScroll ? container.scrollLeft : 0;

    const allLines = String(file.content || '').split('\n');
    const displayLines = allLines.slice(0, MAX_RENDER_CODE_LINES);
    const ctx = { inBlockComment: false };

    // 整理当前页内查找命中（按行索引）
    const hitsByLine = new Map();
    if (state.findOpen && state.findQuery && state.findMatches.length > 0) {
      state.findMatches.forEach((m, idx) => {
        if (!hitsByLine.has(m.lineNo)) hitsByLine.set(m.lineNo, []);
        hitsByLine.get(m.lineNo).push({
          start: m.start,
          end: m.end,
          isCurrent: idx === state.findCurrentIdx,
        });
      });
    }

    const html = [];
    for (let idx = 0; idx < displayLines.length; idx += 1) {
      const lineNo = idx + 1;
      const lineHits = hitsByLine.get(lineNo) || [];
      const hasHit = lineHits.length > 0;
      const hasCurrent = lineHits.some((h) => h.isCurrent);
      const isSelected =
        state.selectedLineRange &&
        lineNo >= state.selectedLineRange.start &&
        lineNo <= state.selectedLineRange.end;

      const rowCls = ['code-line'];
      if (isSelected) rowCls.push('selected-line');
      if (hasHit) rowCls.push('find-match-line');
      if (hasCurrent) rowCls.push('find-current-line');

      const highlighted = renderHighlightedLine(displayLines[idx], file.language, ctx, lineHits);
      html.push(
        `<div class="${rowCls.join(' ')}" data-line="${lineNo}">` +
          `<span class="ln" data-ln="${lineNo}" title="单击选中第 ${lineNo} 行，Shift+单击连选区间">${lineNo}</span>` +
          `<span class="code-text">${highlighted}</span>` +
        `</div>`,
      );
    }

    if (allLines.length > MAX_RENDER_CODE_LINES) {
      html.push(
        `<div class="tree-empty-hint">文件共 ${allLines.length} 行，出于流畅度保护仅渲染前 ${MAX_RENDER_CODE_LINES} 行</div>`,
      );
    }

    container.innerHTML = html.join('');
    if (opts.preserveScroll) {
      container.scrollTop = prevScrollTop;
      container.scrollLeft = prevScrollLeft;
    } else {
      container.scrollTop = 0;
      container.scrollLeft = 0;
    }
  }

  function renderMarkdownViews(file, opts = {}) {
    const renderPane = $('md-render-pane');
    const sourcePane = $('md-source-pane');
    const prevRenderScroll = opts.preserveScroll ? renderPane.scrollTop : 0;

    const { html, toc } = renderMarkdownDocument(file.content || '');
    state.mdTocItems = toc;
    renderPane.innerHTML = html || '<p style="color:var(--text-3);">空文档</p>';

    // 渲染源码栏（供分栏 / 源码态使用）
    renderCodeIntoElement(sourcePane, { ...file, language: 'markdown' }, opts);

    // 渲染悬浮 TOC 大纲
    renderMarkdownToc(file);
    syncMarkdownModeUI();

    if (opts.preserveScroll) {
      renderPane.scrollTop = prevRenderScroll;
    } else {
      renderPane.scrollTop = 0;
    }
  }

  function renderMarkdownToc(file) {
    const tocList = $('md-toc-list');
    const tocCount = $('md-toc-count');
    const metaCard = $('md-meta-card');

    tocCount.textContent = `${state.mdTocItems.length} 节`;
    if (state.mdTocItems.length === 0) {
      tocList.innerHTML = '<div class="tree-empty-hint" style="padding:12px 4px;">文档暂无标题大纲</div>';
    } else {
      tocList.innerHTML = state.mdTocItems
        .map((item, idx) => (
          `<button type="button" class="toc-item lvl-${item.level}${idx === 0 ? ' active' : ''}"` +
            ` data-toc-id="${escapeAttr(item.id)}" title="${escapeAttr(item.text)}">${escapeHtml(item.text)}</button>`
        ))
        .join('');
    }

    const chars = String(file.content || '').replace(/\s+/g, '').length;
    const readMin = Math.max(1, Math.ceil(chars / 420));
    metaCard.innerHTML =
      `<div class="md-meta-row"><span>有效字符</span><strong class="mono">${chars.toLocaleString()}</strong></div>` +
      `<div class="md-meta-row"><span>总行数</span><strong class="mono">${file.lineCount}</strong></div>` +
      `<div class="md-meta-row"><span>预计阅读</span><strong>${readMin} 分钟</strong></div>` +
      `<div class="md-meta-row"><span>热刷新监听</span><strong style="color:var(--green-bright);">2s 就绪</strong></div>`;
  }

  function syncMarkdownModeUI() {
    const wrap = $('markdown-viewer-wrap');
    wrap.setAttribute('data-mode', state.mdMode);
    document.querySelectorAll('#md-controls [data-md-mode]').forEach((btn) => {
      const active = btn.getAttribute('data-md-mode') === state.mdMode;
      btn.classList.toggle('active-blue', active);
    });
    const showToc = state.mdTocOpen && state.mdMode !== 'source' && !state.isNarrow;
    $('md-toc-pane').classList.toggle('hidden', !showToc);
    $('btn-md-toc').classList.toggle('active-soft', state.mdTocOpen);
  }

  function updatePreviewStatusBar() {
    const file = state.activeFile;
    if (!file) return;
    const rangeTxt = state.selectedLineRange
      ? ` · 已选 L${state.selectedLineRange.start}${state.selectedLineRange.end > state.selectedLineRange.start ? `-L${state.selectedLineRange.end}` : ''}`
      : '';
    $('status-left').textContent =
      `${file.language.toUpperCase()} · UTF-8 · ${file.eol} · ${file.lineCount} 行 · ${formatBytes(file.size)}${rangeTxt}`;
    const hasAgent = Boolean(window.sidecar?.agent?.sendMessage);
    const hasAux = hasHostAuxPane();
    if (hasAux) {
      const modeHint = state.openInHostTab ? '原生 Tab 联动' : '面板内预览模式';
      $('status-right').innerHTML = `<span class="status-online">● ${modeHint}${hasAgent ? ' · AI 直连' : ''}</span>`;
    } else if (hasAgent) {
      $('status-right').innerHTML = '<span class="status-online">● Sidecar 直连 AI 就绪</span>';
    } else {
      $('status-right').innerHTML = '<span>独立预览模式 · 划词可复制或发 AI</span>';
    }
  }

  /* ==================== 行号槽选区与滚入视口 ==================== */
  function getActiveCodeContainer() {
    if (!state.activeFile || state.activeFile.isBinary) return null;
    if (state.activeFile.isMarkdown) {
      return state.mdMode === 'render' ? null : $('md-source-pane');
    }
    return $('code-viewer');
  }

  function applyLineSelectionHighlight() {
    const containers = [$('code-viewer'), $('md-source-pane')];
    for (const c of containers) {
      c.querySelectorAll('.code-line.selected-line').forEach((el) => el.classList.remove('selected-line'));
      if (!state.selectedLineRange) continue;
      for (let ln = state.selectedLineRange.start; ln <= state.selectedLineRange.end; ln += 1) {
        const row = c.querySelector(`.code-line[data-line="${ln}"]`);
        if (row) row.classList.add('selected-line');
      }
    }
    updateCopyRangeHint();
    updatePreviewStatusBar();
  }

  function scrollToLine(lineNo) {
    const container = getActiveCodeContainer();
    if (!container) return;
    const row = container.querySelector(`.code-line[data-line="${lineNo}"]`);
    if (row) {
      row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }

  function handleLineNumberClick(lineNo, shiftKey, anchorEl) {
    if (!state.activeFile) return;
    if (shiftKey && state.lineAnchor) {
      const start = Math.min(state.lineAnchor, lineNo);
      const end = Math.max(state.lineAnchor, lineNo);
      state.selectedLineRange = { start, end };
    } else {
      state.lineAnchor = lineNo;
      state.selectedLineRange = { start: lineNo, end: lineNo };
    }
    applyLineSelectionHighlight();

    if (state.settings.selectionPopoverEnabled) {
      const lines = String(state.activeFile.content || '').split('\n');
      const snippet = lines.slice(state.selectedLineRange.start - 1, state.selectedLineRange.end).join('\n');
      const rect = anchorEl ? anchorEl.getBoundingClientRect() : null;
      showSelectionPopover(
        {
          key: state.activeFile.key,
          wsId: state.activeFile.wsId,
          wsLabel: state.activeFile.wsLabel,
          rootDir: state.activeFile.rootDir,
          source: state.activeFile.source,
          relPath: state.activeFile.relPath,
          startLine: state.selectedLineRange.start,
          endLine: state.selectedLineRange.end,
          text: snippet,
        },
        rect,
      );
    }
  }

  /* ==================== ⌘F 页内查找 ==================== */
  function openCodeFindBar() {
    if (!state.activeFile || state.activeFile.isBinary) return;
    if (state.activeFile.isMarkdown && state.mdMode === 'render') {
      state.mdMode = 'source';
      syncMarkdownModeUI();
    }
    state.findOpen = true;
    $('code-find-bar').classList.remove('hidden');
    const inp = $('code-find-input');
    inp.focus();
    inp.select();
    if (state.findQuery) computeAndRenderFindMatches(true);
  }

  function closeCodeFindBar() {
    if (!state.findOpen) return;
    state.findOpen = false;
    state.findMatches = [];
    state.findCurrentIdx = -1;
    $('code-find-bar').classList.add('hidden');
    if (state.activeFile && !state.activeFile.isBinary) {
      const target = getActiveCodeContainer();
      if (target) {
        renderCodeIntoElement(target, state.activeFile, { preserveScroll: true });
      }
    }
  }

  function computeAndRenderFindMatches(jumpToFirst = false) {
    const file = state.activeFile;
    if (!file || file.isBinary) return;
    const query = state.findQuery;
    const matches = [];

    if (query) {
      const needle = state.findCaseSensitive ? query : query.toLowerCase();
      const lines = String(file.content || '').split('\n').slice(0, MAX_RENDER_CODE_LINES);
      for (let i = 0; i < lines.length; i += 1) {
        const hay = state.findCaseSensitive ? lines[i] : lines[i].toLowerCase();
        let pos = 0;
        while (pos <= hay.length - needle.length) {
          const hit = hay.indexOf(needle, pos);
          if (hit < 0) break;
          matches.push({ lineNo: i + 1, start: hit, end: hit + needle.length });
          pos = hit + Math.max(1, needle.length);
        }
      }
    }

    state.findMatches = matches;
    if (matches.length === 0) {
      state.findCurrentIdx = -1;
    } else if (jumpToFirst || state.findCurrentIdx < 0 || state.findCurrentIdx >= matches.length) {
      state.findCurrentIdx = 0;
    }

    $('code-find-counter').textContent =
      matches.length > 0 ? `${state.findCurrentIdx + 1} / ${matches.length}` : '0 / 0';

    const target = getActiveCodeContainer();
    if (target) {
      renderCodeIntoElement(target, file, { preserveScroll: true });
      if (state.findCurrentIdx >= 0 && matches[state.findCurrentIdx]) {
        const curLine = matches[state.findCurrentIdx].lineNo;
        const row = target.querySelector(`.code-line[data-line="${curLine}"]`);
        if (row) row.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
  }

  function stepFindMatch(delta) {
    if (state.findMatches.length === 0) return;
    state.findCurrentIdx = (state.findCurrentIdx + delta + state.findMatches.length) % state.findMatches.length;
    computeAndRenderFindMatches(false);
  }

  /* ==================== 4 种路径复制与多工作区 AI 引用消歧 ==================== */
  function buildPathString(targetInput, kind, absPathOverride, lineRangeOverride) {
    const ref = resolveTargetRef(targetInput);
    const rel = ref.relPath;
    const rootDir = ref.rootDir || state.rootDir || '';
    const abs =
      absPathOverride ||
      (state.activeFile?.key === ref.key && state.activeFile.absPath) ||
      (rootDir ? (rel ? `${rootDir.replace(/[\\/]+$/, '')}/${rel}` : rootDir) : rel);

    if (kind === 'absolute') return abs;
    if (!rel) return kind === 'mention' || kind === 'range' ? `@${abs}` : abs;

    const isMulti = state.workspaces.length > 1;
    const isExternalPinned = ref.source === 'pinned';
    // 多工作区消歧策略：
    // - 外部常驻挂载目录（非当前会话授权工作区）：引用使用绝对路径确保 AI 可直达定位；
    // - 多根宿主工作区：使用 @${wsLabel}/${rel} 消歧同名文件；
    // - 单根宿主工作区：保持原有简洁 @${rel}。
    const mentionBase = isExternalPinned
      ? abs
      : (isMulti && ref.wsLabel ? `${ref.wsLabel}/${rel}` : rel);

    if (kind === 'mention') return `@${mentionBase}`;
    if (kind === 'range') {
      const r =
        lineRangeOverride ||
        (state.activeFile?.key === ref.key ? state.selectedLineRange : null);
      if (r && r.start) {
        return r.end && r.end > r.start ? `@${mentionBase}#L${r.start}-L${r.end}` : `@${mentionBase}#L${r.start}`;
      }
      return `@${mentionBase}#L1`;
    }
    return isMulti && ref.wsLabel ? `${ref.wsLabel}/${rel}` : rel;
  }

  function updateCopyRangeHint() {
    const r = state.selectedLineRange;
    const hint = $('copy-range-hint');
    if (!hint) return;
    if (r && r.start) {
      hint.textContent = r.end > r.start ? `#L${r.start}-L${r.end}` : `#L${r.start}`;
    } else {
      hint.textContent = '#L1';
    }
  }

  async function copyPathAction(targetInput, kind, absPathOverride, lineRangeOverride) {
    const ref = resolveTargetRef(targetInput);
    if (!ref.relPath && !ref.rootDir) {
      showToast('请先选择或打开一个文件', 'info');
      return;
    }
    if (kind === 'send-ai') {
      const refStr = buildPathString(
        ref,
        state.activeFile?.key === ref.key && state.selectedLineRange ? 'range' : 'mention',
        absPathOverride,
        lineRangeOverride,
      );
      await sendToAI(`请查看 ${refStr} `);
      return;
    }
    const text = buildPathString(ref, kind, absPathOverride, lineRangeOverride);
    const ok = await copyToClipboard(text);
    const labelMap = {
      relative: '相对路径',
      absolute: '系统绝对路径',
      mention: 'AI @引用',
      range: '带行号引用',
    };
    if (ok) {
      showToast(`已复制${labelMap[kind] || '路径'}：${text}`);
    } else {
      showToast('复制失败，请检查剪贴板权限', 'error');
    }
  }

  /* ==================== 划词液态玻璃浮动条 & 跨文件待发批注篮 ==================== */
  function formatRangeTag(relPath, startLine, endLine, wsLabel = '') {
    const base = String(relPath || '').split('/').pop() || relPath;
    const prefix = state.workspaces.length > 1 && wsLabel ? `${wsLabel}/` : '';
    if (!startLine) return `@${prefix}${base}`;
    return endLine && endLine > startLine
      ? `@${prefix}${base}#L${startLine}-L${endLine}`
      : `@${prefix}${base}#L${startLine}`;
  }

  function showSelectionPopover(selInfo, anchorRect) {
    if (!state.settings.selectionPopoverEnabled) return;
    state.currentSelection = selInfo;
    const pop = $('selection-popover');
    $('sel-ref-badge').textContent = formatRangeTag(selInfo.relPath, selInfo.startLine, selInfo.endLine, selInfo.wsLabel);
    $('sel-ref-badge').title = `${selInfo.wsLabel ? `${selInfo.wsLabel}/` : ''}${selInfo.relPath}#L${selInfo.startLine}-L${selInfo.endLine}`;
    const lineCount = Math.max(1, (selInfo.endLine || selInfo.startLine || 1) - (selInfo.startLine || 1) + 1);
    $('sel-stats').textContent = `${lineCount} 行 · ${String(selInfo.text || '').length} 字符`;

    pop.classList.remove('hidden');

    // 智能视口防溢出定位
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const popRect = pop.getBoundingClientRect();
    let left = Math.round((vw - popRect.width) / 2);
    let top = vh - popRect.height - 40;

    if (anchorRect) {
      left = Math.min(vw - popRect.width - 12, Math.max(12, Math.round(anchorRect.left)));
      const belowTop = Math.round(anchorRect.bottom + 10);
      const aboveTop = Math.round(anchorRect.top - popRect.height - 10);
      if (belowTop + popRect.height <= vh - 14) {
        top = belowTop;
      } else if (aboveTop >= 48) {
        top = aboveTop;
      } else {
        top = Math.max(48, vh - popRect.height - 16);
      }
    }

    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }

  function hideSelectionPopover() {
    $('selection-popover').classList.add('hidden');
    state.currentSelection = null;
  }

  function detectTextSelectionInPreview(containerEl) {
    if (!state.settings.selectionPopoverEnabled || !state.activeFile) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const text = sel.toString().trim();
    if (!text) return;

    const range = sel.getRangeAt(0);
    if (!containerEl.contains(range.commonAncestorContainer)) return;

    const findLineOfNode = (node, preferEnd) => {
      let cur = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
      while (cur && cur !== containerEl) {
        if (cur.dataset && cur.dataset.line) return Number(cur.dataset.line);
        if (cur.dataset && (cur.dataset.lineStart || cur.dataset.lineEnd)) {
          return Number(preferEnd ? cur.dataset.lineEnd || cur.dataset.lineStart : cur.dataset.lineStart);
        }
        cur = cur.parentElement;
      }
      return 1;
    };

    const s1 = findLineOfNode(range.startContainer, false);
    const s2 = findLineOfNode(range.endContainer, true);
    const startLine = Math.min(s1, s2);
    const endLine = Math.max(s1, s2);
    const rect = range.getBoundingClientRect();

    showSelectionPopover(
      {
        key: state.activeFile.key,
        wsId: state.activeFile.wsId,
        wsLabel: state.activeFile.wsLabel,
        rootDir: state.activeFile.rootDir,
        source: state.activeFile.source,
        relPath: state.activeFile.relPath,
        startLine,
        endLine,
        text: text.slice(0, 2400),
      },
      rect,
    );
  }

  function formatSingleSelectionPrompt(sel, customPrompt) {
    const ref = buildPathString(sel, 'range', null, { start: sel.startLine, end: sel.endLine });
    const lang = state.activeFile?.key === sel.key ? (state.activeFile.language || '') : '';
    const ask = String(customPrompt || '').trim() || '请帮我分析以下选中代码/内容：';
    return `${ask}\n\n引用：${ref}\n\`\`\`${lang}\n${sel.text}\n\`\`\``;
  }

  function renderAnnotationsBasket() {
    const count = state.annotations.length;
    $('annotations-count').textContent = String(count);
    $('ann-drawer-badge').textContent = `${count} 条`;
    $('btn-annotations-toggle')?.classList.toggle('is-empty', count === 0);

    const stageBtn = $('btn-ann-stage-host');
    if (stageBtn) {
      stageBtn.classList.toggle('hidden', count === 0);
      stageBtn.title = hasHostArtifactComment()
        ? '将篮中批注逐条调用宿主原生 addArtifactComment 暂存，随下一条消息一并带给 AI'
        : '当前为独立浏览器环境，点击查看降级说明（宿主内自动调用原生 addArtifactComment 暂存）';
    }

    const listEl = $('ann-list');
    if (count === 0) {
      listEl.innerHTML =
        '<div class="ann-empty">暂存篮为空。<br/>在代码或 Markdown 中划词/选行后，点击「+ 加入批注篮」，可同步暂存到宿主或跨文件汇总后一键发给 AI。</div>';
      return;
    }

    listEl.innerHTML = state.annotations
      .map((item, idx) => {
        const wsLabel = item.wsLabel || item.workspaceName || '';
        const refTag = `#${idx + 1} ${formatRangeTag(item.relPath, item.startLine, item.endLine, wsLabel)}`;
        const synced = state.hostSyncedAnnotationIds.has(item.id);
        const fullPathTip = wsLabel ? `${wsLabel}/${item.relPath}` : item.relPath;
        return (
          `<div class="ann-card" data-ann-id="${escapeAttr(item.id)}">` +
            `<div class="ann-card-head">` +
              `<span class="mention-chip" title="${escapeAttr(fullPathTip)}">${escapeHtml(refTag)}</span>` +
              `<div class="ann-card-actions">` +
                (synced ? '<span class="ann-host-tag" title="已通过宿主原生 addArtifactComment 暂存">已同步宿主</span>' : '') +
                `<button type="button" class="ann-jump-btn" data-ann-jump="${escapeAttr(item.id)}" title="跳回原文件高亮对应行">回跳 ↗</button>` +
                `<button type="button" class="icon-btn xxs" data-ann-del="${escapeAttr(item.id)}" title="删除此条批注">${ICO.trash}</button>` +
              `</div>` +
            `</div>` +
            (item.snippet ? `<div class="ann-snippet">${escapeHtml(item.snippet.slice(0, 240))}</div>` : '') +
            (item.comment ? `<div class="ann-comment">${escapeHtml(item.comment)}</div>` : '') +
          `</div>`
        );
      })
      .join('');
  }

  async function addAnnotationItem(item) {
    try {
      const ref = resolveTargetRef(item);
      const enrichedItem = {
        ...item,
        wsId: ref.wsId,
        wsLabel: ref.wsLabel,
        rootDir: ref.rootDir,
        workspaceName: ref.ws?.name || ref.wsLabel,
        source: ref.source,
      };
      const res = await apiPost('/api/annotations', {
        conversationId: getHostConvId() || 'default',
        action: 'add',
        item: enrichedItem,
      });
      if (!res?.ok) throw new Error(res?.error || '保存批注失败');
      state.annotations = res.items || [];
      const savedItem = state.annotations[state.annotations.length - 1] || enrichedItem;
      const stageRes = stageArtifactCommentToHost({
        ...savedItem,
        absPath: item.absPath || (state.activeFile?.key === ref.key ? state.activeFile.absPath : ''),
      });
      if (stageRes.ok && savedItem?.id) {
        state.hostSyncedAnnotationIds.add(savedItem.id);
      }
      renderAnnotationsBasket();
      if (stageRes.ok) {
        showToast(`已加入批注篮并同步宿主原生暂存（共 ${state.annotations.length} 条）`);
      } else if (stageRes.mode === 'standalone') {
        showToast(`已加入待发批注篮（共 ${state.annotations.length} 条 · 独立浏览器模式已降级为本地暂存）`, 'info');
      } else if (stageRes.mode === 'host-error') {
        showToast(`已加入待发批注篮（宿主原生暂存失败：${stageRes.error}）`, 'info');
      } else {
        showToast(`已加入待发批注篮（共 ${state.annotations.length} 条）`);
      }
    } catch (err) {
      showToast(`加入批注失败：${err.message}`, 'error');
    }
  }

  async function removeAnnotationItem(id) {
    try {
      const res = await apiPost('/api/annotations', {
        conversationId: getHostConvId() || 'default',
        action: 'remove',
        id,
      });
      if (!res?.ok) throw new Error(res?.error || '删除批注失败');
      state.annotations = res.items || [];
      state.hostSyncedAnnotationIds.delete(String(id));
      renderAnnotationsBasket();
    } catch (err) {
      showToast(`删除失败：${err.message}`, 'error');
    }
  }

  async function clearAllAnnotations() {
    try {
      const res = await apiPost('/api/annotations', {
        conversationId: getHostConvId() || 'default',
        action: 'clear',
      });
      if (!res?.ok) throw new Error(res?.error || '清空失败');
      state.annotations = res.items || [];
      state.hostSyncedAnnotationIds.clear();
      renderAnnotationsBasket();
      showToast('已清空待发批注篮', 'info');
    } catch (err) {
      showToast(`清空失败：${err.message}`, 'error');
    }
  }

  function stageAllAnnotationsToHost() {
    if (state.annotations.length === 0) {
      showToast('批注篮为空，请先划词加入批注', 'info');
      return;
    }
    if (!hasHostArtifactComment()) {
      showToast('当前为非宿主浏览器环境，原生 addArtifactComment 暂存不可用，请点击「合并发给 AI」复制发送', 'info');
      return;
    }
    let okCount = 0;
    for (const it of state.annotations) {
      const res = stageArtifactCommentToHost(it);
      if (res.ok) {
        okCount += 1;
        if (it.id) state.hostSyncedAnnotationIds.add(it.id);
      }
    }
    renderAnnotationsBasket();
    if (okCount > 0) {
      showToast(`已将 ${okCount} 条批注同步至 Antigravity 宿主待发队列（随下条消息带给 AI）`);
    } else {
      showToast('同步至宿主待发队列失败，请改用「合并发给 AI」', 'error');
    }
  }

  async function sendAllAnnotationsToAI() {
    if (state.annotations.length === 0) {
      showToast('批注篮为空，请先选中片段加入批注', 'info');
      return;
    }
    const blocks = state.annotations.map((it, idx) => {
      const ref = buildPathString(it, 'range', null, { start: it.startLine, end: it.endLine });
      const note = it.comment ? `批注说明：${it.comment}\n` : '';
      const code = it.snippet ? `\`\`\`\n${it.snippet}\n\`\`\`` : '';
      return `### 批注 ${idx + 1}：${ref}\n${note}${code}`;
    });
    const mergedPrompt = `以下是我跨文件整理的 ${state.annotations.length} 条代码/文档批注，请逐条结合上下文进行处理：\n\n${blocks.join('\n\n')}`;
    const ok = await sendToAI(mergedPrompt);
    if (ok && $('chk-ann-clear-after-send').checked) {
      await clearAllAnnotations();
    }
  }

  /* ==================== 本轮产出轮次时间线 + 多根词级 Diff ==================== */
  async function loadChangesReport(autoOpenTarget = '') {
    try {
      const res = await apiGet('/api/changes', {
        conversationId: getHostConvId(),
      });
      if (!res?.ok) throw new Error(res?.error || '加载变更记录失败');
      state.changesReport = res;
      state.changedCount = res.summary?.totalFiles ?? state.changedCount;
      updateHeaderChangeBadges();
      renderChangesSummaryAndRounds();

      const allFiles = Array.isArray(res.files) ? res.files : [];
      const firstFile = allFiles[0] || null;
      const autoKey = autoOpenTarget ? resolveTargetRef(autoOpenTarget).key : '';
      const hasPrev = state.selectedChangeKey && allFiles.some((f) => makeNodeKey(f.wsId || '', f.relPath) === state.selectedChangeKey);
      const targetKey = autoKey || (hasPrev ? state.selectedChangeKey : '') || (firstFile ? makeNodeKey(firstFile.wsId || '', firstFile.relPath) : '');
      if (targetKey) {
        await loadFileDiff(targetKey);
      } else {
        state.selectedChangeKey = '';
        state.currentDiff = null;
        $('diff-active').classList.add('hidden');
        $('diff-empty').classList.remove('hidden');
        syncHostTabTitle();
      }
    } catch (err) {
      showToast(`加载本轮产出失败：${err.message}`, 'error');
    }
  }

  function renderChangesSummaryAndRounds() {
    const rep = state.changesReport;
    if (!rep) return;

    const sum = rep.summary || { totalFiles: 0, added: 0, modified: 0, deleted: 0, docs: 0 };
    $('stat-total').textContent = String(sum.totalFiles);
    $('stat-added').textContent = `+${sum.added}`;
    $('stat-modified').textContent = `~${sum.modified}`;
    $('stat-deleted').textContent = `-${sum.deleted}`;
    $('stat-docs').textContent = String(sum.docs);
    $('changes-repo-tag').textContent = rep.isGitRepo ? 'Git + 轨迹' : '会话轨迹';

    document.querySelectorAll('[data-change-filter]').forEach((btn) => {
      btn.classList.toggle('active-blue', btn.getAttribute('data-change-filter') === state.changesFilter);
    });

    const listEl = $('changes-rounds-list');
    const rounds = Array.isArray(rep.rounds) ? rep.rounds : [];
    const renderedGroups = [];
    const isMulti = state.workspaces.length > 1;

    for (const round of rounds) {
      const files = (round.files || []).filter((f) => {
        if (state.changesFilter === 'docs') return Boolean(f.isDoc);
        if (state.changesFilter === 'changed') return !f.isDoc;
        return true;
      });
      if (files.length === 0) continue;

      const timeStr = formatShortTime(round.timestamp);
      const isWorkingTree = Number(round.turn) === 0;
      const rowsHtml = files
        .map((f) => {
          const fKey = makeNodeKey(f.wsId || getPrimaryWorkspace()?.id || '', f.relPath);
          const isSel = state.selectedChangeKey === fKey;
          const st = String(f.status || 'M').toUpperCase();
          const stCls = st === 'A' ? 'git-a' : st === 'D' ? 'git-d' : 'git-m';
          const dirIcon = renderMaterialFolderIcon(
            f.dirPath || f.wsLabel || state.workspaceName || 'workspace',
            false,
            'mi-folder-xs',
            f.dirPath ? null : { isRoot: true },
          );
          const wsChipHtml = isMulti && f.wsLabel
            ? `<span class="ws-mini-chip${f.source === 'pinned' ? ' is-pinned' : ''}">${escapeHtml(f.wsLabel)}</span>`
            : '';
          const fullTitle = f.wsLabel ? `${f.wsLabel}/${f.relPath}` : f.relPath;
          return (
            `<div class="change-file-row${isSel ? ' selected' : ''}${st === 'D' ? ' is-deleted' : ''}" data-change-key="${escapeAttr(fKey)}" data-change-path="${escapeAttr(f.relPath)}">` +
              `<span class="git-badge ${stCls}">${escapeHtml(st)}</span>` +
              `<div class="change-file-info">` +
                `<span class="change-file-name" title="${escapeAttr(fullTitle)}">${escapeHtml(f.name)}</span>` +
                `<span class="change-file-sub mono">${wsChipHtml}${dirIcon}<span class="change-file-sub-text">${escapeHtml(f.dirPath || '/')} · ${escapeHtml(f.tool || 'git')}</span></span>` +
              `</div>` +
              `<span class="change-row-acts">` +
                `<button type="button" class="mini-act" data-chg-act="locate" data-key="${escapeAttr(fKey)}" title="在目录树定位">${ICO.locate}</button>` +
                `<button type="button" class="mini-act green" data-chg-act="finder" data-key="${escapeAttr(fKey)}" title="Finder 定位">${ICO.finder}</button>` +
              `</span>` +
            `</div>`
          );
        })
        .join('');

      renderedGroups.push(
        `<div class="round-group${isWorkingTree ? ' is-working-tree' : ''}" data-turn="${escapeAttr(String(round.turn ?? 0))}">` +
          `<div class="round-head">` +
            `<span>${isWorkingTree ? '◆' : '●'} ${escapeHtml(round.label || (isWorkingTree ? '工作区未提交变更' : `第 ${round.turn} 轮`))}${timeStr ? ` · ${escapeHtml(timeStr)}` : ''}</span>` +
            `<span class="round-head-meta">${files.length} 文件</span>` +
          `</div>` +
          `${rowsHtml}` +
        `</div>`,
      );
    }

    if (renderedGroups.length === 0) {
      listEl.innerHTML = '<div class="tree-empty-hint">当前筛选下暂无产出或变更记录</div>';
    } else {
      listEl.innerHTML = renderedGroups.join('');
    }
  }

  async function loadFileDiff(targetInput) {
    const ref = resolveTargetRef(targetInput);
    if (!ref.ws || !ref.relPath) return;
    state.selectedChangeKey = ref.key;
    renderChangesSummaryAndRounds();

    try {
      const res = await apiGet('/api/diff', {
        wsId: ref.ws.id,
        root: ref.rootDir,
        path: ref.relPath,
      });
      if (!res?.ok || !res.diff) throw new Error(res?.error || 'Diff 获取失败');
      state.currentDiff = {
        ...res.diff,
        wsId: res.diff.wsId || ref.ws.id,
        wsLabel: res.diff.wsLabel || ref.wsLabel,
        rootDir: res.diff.rootDir || ref.rootDir,
        wsSource: res.diff.wsSource || ref.source,
        key: ref.key,
      };
      renderDiffViewer();
      syncHostTabTitle();
    } catch (err) {
      showToast(`加载 Diff 失败：${err.message}`, 'error');
    }
  }

  function renderDiffRowHtmlText(row) {
    if (Array.isArray(row.wordSegs) && row.wordSegs.length > 0) {
      const cls = row.type === 'add' ? 'diff-word-add' : 'diff-word-del';
      return row.wordSegs
        .map((seg) => (seg.changed ? `<span class="${cls}">${escapeHtml(seg.text)}</span>` : escapeHtml(seg.text)))
        .join('');
    }
    return escapeHtml(row.text || '');
  }

  function buildSplitRows(rows) {
    const out = [];
    let i = 0;
    while (i < rows.length) {
      if (rows[i].type === 'ctx') {
        out.push({ left: rows[i], right: rows[i] });
        i += 1;
        continue;
      }
      const dels = [];
      const adds = [];
      while (i < rows.length && rows[i].type === 'del') {
        dels.push(rows[i]);
        i += 1;
      }
      while (i < rows.length && rows[i].type === 'add') {
        adds.push(rows[i]);
        i += 1;
      }
      const n = Math.max(dels.length, adds.length);
      for (let k = 0; k < n; k += 1) {
        out.push({ left: dels[k] || null, right: adds[k] || null });
      }
    }
    return out;
  }

  function renderDiffViewer() {
    const diff = state.currentDiff;
    if (!diff) {
      $('diff-active').classList.add('hidden');
      $('diff-empty').classList.remove('hidden');
      return;
    }

    $('diff-empty').classList.add('hidden');
    $('diff-active').classList.remove('hidden');

    const st = String(diff.status || 'M').toUpperCase();
    const stBadge = $('diff-status-badge');
    stBadge.className = `git-badge ${st === 'A' ? 'git-a' : st === 'D' ? 'git-d' : 'git-m'}`;
    stBadge.textContent = st;
    const diffDisplayPath = state.workspaces.length > 1 && diff.wsLabel
      ? `${diff.wsLabel}/${diff.relPath}`
      : diff.relPath;
    $('diff-file-path').textContent = diffDisplayPath;
    $('diff-file-path').title = diff.rootDir ? `${diff.rootDir}/${diff.relPath}` : diffDisplayPath;
    $('diff-counts').innerHTML =
      `<span class="diff-cnt-add">+${diff.additions || 0}</span>` +
      `<span class="diff-cnt-del">-${diff.deletions || 0}</span>`;
    const diffSourceLabels = {
      'git-diff': '工作区 Diff',
      'git-cached': '暂存区 Diff',
      'new-file': '新建文件',
      empty: '无文本差异',
    };
    const srcTag = $('diff-source-tag');
    srcTag.textContent = diffSourceLabels[diff.source] || diff.source || 'diff';
    srcTag.title = diff.source || 'diff';

    document.querySelectorAll('[data-diff-mode]').forEach((btn) => {
      btn.classList.toggle('active-blue', btn.getAttribute('data-diff-mode') === state.diffMode);
    });

    const contentEl = $('diff-content');
    const hunks = Array.isArray(diff.hunks) ? diff.hunks : [];
    if (hunks.length === 0) {
      contentEl.innerHTML =
        '<div class="tree-empty-hint" style="padding:32px 16px;">该文件暂无可展示的文本差异（可能已提交、无内容差异或为二进制文件）</div>';
      return;
    }

    const parts = hunks.map((hunk, hIdx) => {
      const head =
        `<div class="diff-hunk-head">` +
          `<span class="ellipsis">${escapeHtml(hunk.header || `@@ Hunk ${hIdx + 1} @@`)}</span>` +
          `<button type="button" class="chip-btn xxs active-soft" data-diff-hunk-ai="${hIdx}">${ICO.spark} 此块发 AI 审查</button>` +
        `</div>`;

      if (state.diffMode === 'split') {
        const pairs = buildSplitRows(hunk.rows || []);
        const trs = pairs
          .map(({ left, right }) => {
            const lCls = left ? (left.type === 'del' ? 'diff-cell-del' : '') : 'diff-cell-pad';
            const rCls = right ? (right.type === 'add' ? 'diff-cell-add' : '') : 'diff-cell-pad';
            const lLn = left && left.oldLn != null ? left.oldLn : '';
            const rLn = right && right.newLn != null ? right.newLn : '';
            const lHtml = left ? renderDiffRowHtmlText(left) : '';
            const rHtml = right ? renderDiffRowHtmlText(right) : '';
            return (
              `<tr>` +
                `<td class="diff-split-ln ${lCls}">${lLn}</td>` +
                `<td class="diff-split-code ${lCls}">${lHtml}</td>` +
                `<td class="diff-split-ln ${rCls}">${rLn}</td>` +
                `<td class="diff-split-code ${rCls}">${rHtml}</td>` +
              `</tr>`
            );
          })
          .join('');
        return `<div class="diff-hunk">${head}<table class="diff-split-table"><tbody>${trs}</tbody></table></div>`;
      }

      const rowsHtml = (hunk.rows || [])
        .map((row) => {
          const rCls = row.type === 'add' ? 'diff-add' : row.type === 'del' ? 'diff-del' : '';
          const sign = row.type === 'add' ? '+' : row.type === 'del' ? '-' : ' ';
          const lnOld = row.oldLn != null ? row.oldLn : '';
          const lnNew = row.newLn != null ? row.newLn : '';
          return (
            `<div class="diff-row ${rCls}">` +
              `<span class="diff-ln">${lnOld}</span>` +
              `<span class="diff-ln">${lnNew}</span>` +
              `<span class="diff-sign">${sign}</span>` +
              `<span class="diff-code">${renderDiffRowHtmlText(row)}</span>` +
            `</div>`
          );
        })
        .join('');
      return `<div class="diff-hunk">${head}${rowsHtml}</div>`;
    });

    contentEl.innerHTML = parts.join('');
  }

  function formatHunkForAI(diff, hunkIdx) {
    const hunk = diff.hunks[hunkIdx];
    if (!hunk) return '';
    const body = (hunk.rows || [])
      .map((r) => `${r.type === 'add' ? '+' : r.type === 'del' ? '-' : ' '}${r.text}`)
      .join('\n');
    const refStr = buildPathString(diff, 'mention');
    return (
      `请帮我复核以下变更块，确认是否存在逻辑隐患、边界遗漏或可优化之处：\n\n` +
      `文件：${refStr}\n` +
      `区块：${hunk.header}\n` +
      `\`\`\`diff\n${body}\n\`\`\``
    );
  }

  function buildChangesExportMarkdown() {
    const rep = state.changesReport;
    if (!rep) return '# 本轮变更清单\n\n暂无变更记录。\n';
    const s = rep.summary || { totalFiles: 0, added: 0, modified: 0, deleted: 0, docs: 0 };
    const wsNames = state.workspaces.map((w) => w.label).join(' · ') || state.workspaceName || 'workspace';
    const isMulti = state.workspaces.length > 1;
    const lines = [
      `# 本轮工作区产出与变更清单`,
      ``,
      `- 工作区：\`${wsNames}\``,
      `- 汇总：共 **${s.totalFiles}** 文件（新增 \`+${s.added}\` · 修改 \`~${s.modified}\` · 删除 \`-${s.deleted}\` · 文档 \`${s.docs}\`）`,
      ``,
    ];
    for (const r of rep.rounds || []) {
      lines.push(`## ${r.label}${r.timestamp ? ` (${formatShortTime(r.timestamp)})` : ''}`);
      for (const f of r.files || []) {
        const displayRel = isMulti && f.wsLabel ? `${f.wsLabel}/${f.relPath}` : f.relPath;
        lines.push(`- \`[${f.status}]\` \`${displayRel}\` (${f.tool || 'git'})`);
      }
      lines.push('');
    }
    return lines.join('\n');
  }

  async function exportChangesCopy() {
    if (!state.changesReport) await loadChangesReport();
    const md = buildChangesExportMarkdown();
    const ok = await copyToClipboard(md);
    showToast(ok ? '已复制本轮变更清单（Markdown）' : '复制失败', ok ? 'success' : 'error');
  }

  async function exportChangesDownload() {
    if (!state.changesReport) await loadChangesReport();
    const md = buildChangesExportMarkdown();
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${state.workspaceName || 'workspace'}-changes.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('已导出变更清单 Markdown 文件');
  }

  /* ==================== 右键液态玻璃上下文菜单（支持多根分组头与文件） ==================== */
  function openContextMenu(ev, targetInfo) {
    ev.preventDefault();
    ev.stopPropagation();

    const menu = $('context-menu');
    const ref = resolveTargetRef(targetInfo.key || targetInfo);
    const kind = targetInfo.kind || 'file';
    const gitStatus = targetInfo.gitStatus || '';
    const isWsRoot = kind === 'workspace-root';
    const isDir = kind === 'dir';
    const hasDiff = !isDir && !isWsRoot && Boolean(gitStatus || findGitStatusForKey(ref.key));
    const isCurrentWithRange = state.activeFile?.key === ref.key && state.selectedLineRange;
    const rangeLabel = isCurrentWithRange
      ? `#L${state.selectedLineRange.start}${state.selectedLineRange.end > state.selectedLineRange.start ? `-L${state.selectedLineRange.end}` : ''}`
      : '#L1';

    const items = [];
    if (isWsRoot && ref.ws) {
      const expanded = state.expandedRoots.has(ref.ws.id);
      items.push({
        id: 'toggle-root',
        icon: renderMaterialFolderIcon(ref.ws.name, expanded, 'mi-folder-sm', { isRoot: true }),
        label: expanded ? '收起此工作区' : '展开此工作区',
        shortcut: '回车',
      });
      items.push({ id: 'refresh-root', icon: ICO.refresh, label: '刷新此工作区目录', shortcut: '刷新' });
      items.push({ id: 'finder', icon: ICO.finder, label: '在 Finder 中打开工作区', shortcut: '⌘↩', cls: 'accent-green' });
      items.push({ id: 'copy-absolute', icon: ICO.copy, label: '复制工作区绝对路径', shortcut: '⌥⌘C' });
      if (ref.ws.source === 'pinned' || ref.ws.isPinned) {
        items.push({ sep: true });
        items.push({ id: 'unpin-root', icon: ICO.trash, label: '移除此常驻目录', shortcut: '移除' });
      }
    } else {
      if (isDir) {
        const expanded = state.expandedDirs.has(ref.key);
        items.push({
          id: 'toggle-dir',
          icon: renderMaterialFolderIcon(ref.relPath, expanded, 'mi-folder-sm'),
          label: expanded ? '收起此目录' : '展开此目录',
          shortcut: '回车',
        });
      } else {
        if (hasHostAuxPane()) {
          items.push({ id: 'host-tab', icon: ICO.external, label: '在 Antigravity 标签栏打开', shortcut: '原生 Tab', cls: 'accent-blue' });
          items.push({ id: 'preview-local', icon: ICO.sidebar, label: '在面板内预览', shortcut: '面板内' });
        } else {
          items.push({ id: 'preview', icon: ICO.sidebar, label: '在面板内标签中打开预览', shortcut: '单击' });
        }
      }
      items.push({ id: 'finder', icon: ICO.finder, label: '在 Finder 中定位', shortcut: '双击 / ⌘↩', cls: 'accent-green' });
      items.push({ id: 'open-default', icon: ICO.external, label: '用默认应用打开', shortcut: '⌥↩' });
      items.push({ sep: true });
      items.push({ id: 'copy-relative', icon: ICO.copy, label: '复制相对路径', shortcut: '⌘⇧C' });
      items.push({ id: 'copy-absolute', icon: ICO.copy, label: '复制系统绝对路径', shortcut: '⌥⌘C' });
      items.push({ id: 'copy-mention', icon: ICO.spark, label: '复制 AI @引用路径', shortcut: '⌘⇧A', cls: 'accent-blue' });
      if (!isDir) {
        items.push({ id: 'copy-range', icon: ICO.spark, label: `复制带行号引用 (${rangeLabel})`, shortcut: rangeLabel, cls: 'accent-green' });
      }
      items.push({ sep: true });
      items.push({ id: 'send-ai', icon: ICO.spark, label: '发送路径引用给 AI', shortcut: '直达', cls: 'accent-blue' });
      if (hasDiff) {
        items.push({ id: 'view-diff', icon: ICO.diff, label: '查看此文件词级 Diff', shortcut: '变更' });
      }
    }

    menu.innerHTML = items
      .map((it) => {
        if (it.sep) return '<div class="ctx-sep"></div>';
        return (
          `<button type="button" class="ctx-item${it.cls ? ` ${it.cls}` : ''}" role="menuitem" data-ctx-act="${it.id}">` +
            `<span class="ctx-item-left">${it.icon}<span>${escapeHtml(it.label)}</span></span>` +
            `<span class="ctx-shortcut">${escapeHtml(it.shortcut || '')}</span>` +
          `</button>`
        );
      })
      .join('');

    menu.dataset.targetKey = ref.key;
    menu.dataset.targetWsId = ref.wsId;
    menu.dataset.targetPath = ref.relPath;
    menu.dataset.targetKind = kind;
    menu.classList.remove('hidden');

    // 防视口溢出自适应定位
    const rect = menu.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let x = ev.clientX;
    let y = ev.clientY;
    if (x + rect.width > vw - 8) x = Math.max(8, vw - rect.width - 8);
    if (y + rect.height > vh - 8) y = Math.max(8, vh - rect.height - 8);
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
  }

  function closeContextMenu() {
    $('context-menu').classList.add('hidden');
  }

  /* ==================== ⌘K 全局液态玻璃命令面板 ==================== */
  function buildCommandPaletteItems(query) {
    const q = String(query || '').trim().toLowerCase();
    const all = [];

    // 多工作区快速定位与常驻目录管理（非破坏性，绝不切换清空 Tab）
    for (const ws of state.workspaces) {
      all.push({
        group: '工作区定位',
        id: `ws:${ws.id}`,
        label: `定位工作区：${ws.label}`,
        sub: ws.rootDir,
        shortcut: ws.source === 'host' ? '会话' : '常驻',
        keywords: `workspace 工作区 定位 ${ws.label} ${ws.name} ${ws.rootDir}`,
        run: () => focusWorkspaceRootInTree(ws.id),
      });
    }
    all.push({
      group: '工作区定位',
      id: 'ws-add-pinned',
      label: '添加常驻工作区目录…',
      sub: '并列展示于侧栏目录树，无需切换 Antigravity 项目',
      shortcut: '+',
      keywords: 'workspace add pin 常驻 添加 目录 工作区',
      run: () => {
        toggleWorkspaceManager(true);
        $('pin-workspace-input')?.focus();
      },
    });

    // 最近访问文件
    for (const rf of state.recentFiles.slice(0, 5)) {
      const target = rf.key || rf.relPath;
      all.push({
        group: '最近打开文件',
        id: `recent:${target}`,
        label: rf.name,
        sub: rf.wsLabel ? `${rf.wsLabel}/${rf.relPath}` : rf.relPath,
        shortcut: '打开',
        keywords: `${rf.name} ${rf.wsLabel || ''} ${rf.relPath}`,
        run: () => openFilePreview(target),
      });
    }

    // 主题模式（默认跟随宿主原生全局主题，保留 4 套可选覆写）
    for (const t of THEME_LIST) {
      all.push({
        group: '主题模式',
        id: `theme:${t.id}`,
        label: `主题：${t.label}`,
        sub: t.desc,
        shortcut: state.settings.themeVariant === t.id ? '当前' : '应用',
        keywords: `theme 主题 follow host 全局 ${t.id} ${t.label} ${t.desc}`,
        run: () => {
          updateSettingsPatch({ themeVariant: t.id });
          showToast(`已切换主题：${t.label}`);
        },
      });
    }

    // 高频工作台命令
    const commands = [
      {
        group: '工作台命令',
        id: 'cmd-search',
        label: '模糊搜索工作区文件',
        shortcut: '⌘P',
        keywords: 'search 搜索 查找 文件',
        run: () => focusSearchInput(),
      },
      {
        group: '工作台命令',
        id: 'cmd-locate',
        label: '在目录树中定位当前打开文件',
        shortcut: 'Locate',
        keywords: 'locate 定位 目录树 当前文件',
        run: () => locateFileInTree(state.activeFile),
      },
      {
        group: '工作台命令',
        id: 'cmd-finder',
        label: '在 macOS Finder 中定位当前文件',
        shortcut: '⌘↩',
        keywords: 'finder reveal 打开 定位 访达',
        run: () => {
          const t = state.activeFile || state.selectedKey;
          if (t) revealInFinder(t);
          else showToast('请先选中一个文件', 'info');
        },
      },
      {
        group: '工作台命令',
        id: 'cmd-density',
        label: `切换目录树密度（当前：${state.settings.density === 'compact' ? '紧凑' : '舒适'}）`,
        shortcut: '密度',
        keywords: 'density 舒适 紧凑 密度',
        run: () => {
          const next = state.settings.density === 'compact' ? 'comfortable' : 'compact';
          updateSettingsPatch({ density: next });
          showToast(`目录树已切换为${next === 'compact' ? '紧凑' : '舒适'}密度`);
        },
      },
      {
        group: '工作台命令',
        id: 'cmd-ignored',
        label: `${state.settings.showIgnoredDirs ? '隐藏' : '透视显示'}忽略目录 (.git / node_modules)`,
        shortcut: '透视',
        keywords: 'ignored 忽略 透视 git node_modules',
        run: () => updateSettingsPatch({ showIgnoredDirs: !state.settings.showIgnoredDirs }),
      },
      {
        group: '工作台命令',
        id: 'cmd-dblclick',
        label: `切换双击文件默认行为（当前：${state.settings.doubleClickAction === 'preview' ? '预览' : 'Finder 定位'}）`,
        shortcut: '双击',
        keywords: 'double click finder preview 双击',
        run: () => {
          const next = state.settings.doubleClickAction === 'finder' ? 'preview' : 'finder';
          updateSettingsPatch({ doubleClickAction: next });
          showToast(`双击默认行为已切为：${next === 'finder' ? 'Finder 定位' : '打开预览'}`);
        },
      },
      ...(hasHostAuxPane()
        ? [{
            group: '工作台命令',
            id: 'cmd-host-tab-mode',
            label: `切换单击文件打开方式（当前：${state.openInHostTab ? 'Antigravity 原生标签' : '面板内预览'}）`,
            shortcut: 'Tab',
            keywords: 'host tab native 原生 标签 预览',
            run: () => {
              const next = !state.openInHostTab;
              state.openInHostTab = next;
              saveOpenInHostTabLocal(next);
              updateSettingsPatch({ openInHostTab: next });
              showToast(
                next
                  ? '已开启：单击文件直开 Antigravity 顶部原生标签栏（已同步保存）'
                  : '已切换：单击文件仅留在面板内预览（已同步保存）',
                'info',
              );
            },
          }]
        : []),
      {
        group: '工作台命令',
        id: 'cmd-changes',
        label: '打开本轮对话产出与词级 Diff',
        shortcut: 'Diff',
        keywords: 'changes diff 本轮 产出 变更 对比',
        run: () => switchMainView('changes'),
      },
      {
        group: '工作台命令',
        id: 'cmd-export',
        label: '复制本轮变更清单（Markdown 摘要）',
        shortcut: '导出',
        keywords: 'export 导出 清单 markdown',
        run: () => exportChangesCopy(),
      },
      {
        group: '工作台命令',
        id: 'cmd-annotations',
        label: '打开 / 收起跨文件待发批注篮',
        shortcut: `${state.annotations.length} 条`,
        keywords: 'annotations 批注 暂存篮 ai',
        run: () => toggleAnnotationsDrawer(),
      },
      {
        group: '工作台命令',
        id: 'cmd-copy-mention',
        label: '复制当前文件 AI @引用路径',
        shortcut: '⌘⇧A',
        keywords: 'copy mention 复制 引用 ai',
        run: () => copyPathAction(state.activeFile || state.selectedKey, 'mention'),
      },
      {
        group: '工作台命令',
        id: 'cmd-expand',
        label: '展开工作区目录树（至 4 层）',
        shortcut: '展开',
        keywords: 'expand 展开 目录树',
        run: () => expandAllShallow(),
      },
      {
        group: '工作台命令',
        id: 'cmd-collapse',
        label: '一键收起全部子目录',
        shortcut: '收起',
        keywords: 'collapse 收起 目录树',
        run: () => collapseAllDirs(),
      },
      {
        group: '工作台命令',
        id: 'cmd-refresh',
        label: '刷新工作区目录树与 Git 变更',
        shortcut: '刷新',
        keywords: 'refresh reload 刷新',
        run: () => refreshAll(),
      },
    ];
    all.push(...commands);

    if (!q) return all;
    return all.filter((item) => `${item.label} ${item.sub || ''} ${item.keywords || ''}`.toLowerCase().includes(q));
  }

  function openCommandPalette() {
    state.cmdOpen = true;
    state.cmdQuery = '';
    $('cmd-backdrop').classList.remove('hidden');
    const inp = $('cmd-input');
    inp.value = '';
    renderCommandPalette();
    inp.focus();
  }

  function closeCommandPalette() {
    state.cmdOpen = false;
    $('cmd-backdrop').classList.add('hidden');
  }

  function renderCommandPalette() {
    state.cmdItems = buildCommandPaletteItems(state.cmdQuery);
    state.cmdFocusedIdx = state.cmdItems.length > 0 ? Math.min(state.cmdFocusedIdx, state.cmdItems.length - 1) : -1;
    if (state.cmdFocusedIdx < 0 && state.cmdItems.length > 0) state.cmdFocusedIdx = 0;

    const listEl = $('cmd-list');
    if (state.cmdItems.length === 0) {
      listEl.innerHTML = '<div class="tree-empty-hint">未找到匹配的命令</div>';
      return;
    }

    let lastGroup = '';
    const html = [];
    state.cmdItems.forEach((item, idx) => {
      if (item.group !== lastGroup) {
        lastGroup = item.group;
        html.push(`<div class="cmd-group-title">${escapeHtml(item.group)}</div>`);
      }
      const active = idx === state.cmdFocusedIdx;
      html.push(
        `<button type="button" class="ctx-item${active ? ' active' : ''}" role="option" aria-selected="${active}" data-cmd-idx="${idx}">` +
          `<span class="ctx-item-left">` +
            `<span>${escapeHtml(item.label)}${item.sub ? ` <small style="color:var(--text-muted);font-family:var(--font-mono);margin-left:4px;">${escapeHtml(item.sub)}</small>` : ''}</span>` +
          `</span>` +
          `<span class="ctx-shortcut">${escapeHtml(item.shortcut || '')}</span>` +
        `</button>`,
      );
    });
    listEl.innerHTML = html.join('');
    const activeEl = listEl.querySelector('.ctx-item.active');
    if (activeEl) activeEl.scrollIntoView({ block: 'nearest' });
  }

  function executeCommandAt(idx) {
    const item = state.cmdItems[idx];
    if (!item) return;
    closeCommandPalette();
    item.run();
  }

  /* ==================== 主视图切换与状态更新 ==================== */
  function updateHeaderChangeBadges() {
    const gitPill = $('git-changed-pill');
    const tabCnt = $('changes-tab-count');
    const has = state.changedCount > 0;
    gitPill.textContent = String(state.changedCount);
    gitPill.classList.toggle('hidden', !has);
    tabCnt.textContent = String(state.changedCount);
    tabCnt.classList.toggle('hidden', !has);
  }

  function switchMainView(view, opts = {}) {
    const next = view === 'changes' ? 'changes' : 'workspace';
    state.activeView = next;
    $('app-shell').setAttribute('data-view', next);
    $('workspace-view').classList.toggle('hidden', next !== 'workspace');
    $('changes-view').classList.toggle('hidden', next !== 'changes');

    $('tab-view-workspace').classList.toggle('active-blue', next === 'workspace');
    $('tab-view-workspace').setAttribute('aria-selected', String(next === 'workspace'));
    $('tab-view-changes').classList.toggle('active-blue', next === 'changes');
    $('tab-view-changes').setAttribute('aria-selected', String(next === 'changes'));

    renderOpenTabs();
    syncHostTabTitle();
    if (next === 'changes') {
      hideSelectionPopover();
      loadChangesReport(opts.openDiffPath || '');
    }
  }

  function toggleAnnotationsDrawer(force) {
    state.annotationsOpen = typeof force === 'boolean' ? force : !state.annotationsOpen;
    $('annotations-drawer').classList.toggle('hidden', !state.annotationsOpen);
    $('btn-annotations-toggle').setAttribute('aria-expanded', String(state.annotationsOpen));
    if (state.annotationsOpen) renderAnnotationsBasket();
  }

  /* ==================== 2s 文件热刷新检测 ==================== */
  async function checkActiveFileHotReload() {
    if (document.hidden || state.activeView !== 'workspace') return;
    const cur = state.activeFile;
    if (!cur || !cur.relPath || cur.isBinary) return;
    const ref = resolveTargetRef(cur);
    if (!ref.ws) return;

    try {
      const res = await apiGet('/api/file', {
        wsId: ref.ws.id,
        root: ref.rootDir,
        path: ref.relPath,
      });
      if (!res?.ok || !res.file) return;
      if (res.file.mtimeMs !== cur.mtimeMs || res.file.size !== cur.size) {
        state.activeFile = {
          ...res.file,
          wsId: res.file.wsId || ref.ws.id,
          wsLabel: res.file.wsLabel || ref.wsLabel,
          rootDir: res.file.rootDir || ref.rootDir,
          source: res.file.source || ref.source,
          key: ref.key,
        };
        renderActiveFilePreview({ preserveScroll: true, preserveSelection: true, preserveFind: true });
        if (state.findOpen && state.findQuery) {
          computeAndRenderFindMatches(false);
        }
        const badge = $('preview-hot-badge');
        badge.classList.remove('hidden');
        if (state.hotBadgeTimer) window.clearTimeout(state.hotBadgeTimer);
        state.hotBadgeTimer = window.setTimeout(() => badge.classList.add('hidden'), 2800);
      }
    } catch {
      // 静默忽略轮询异常
    }
  }

  /* ==================== 启动初始化、非破坏性多工作区同步与全量刷新 ==================== */
  async function resolveInitialHostWorkspaces(timeoutMs = 1500) {
    const fn = window.sidecar?.getWorkspaceUris;
    if (typeof fn !== 'function') return [];
    let timer = null;
    try {
      const raw = await Promise.race([
        Promise.resolve(fn.call(window.sidecar)),
        new Promise((resolve) => {
          timer = window.setTimeout(() => resolve(null), timeoutMs);
        }),
      ]);
      if (timer) window.clearTimeout(timer);
      const list = extractWorkspacePaths(raw);
      if (list.length > 0) {
        state.hostWorkspacePaths = list.map((w) => w.path);
      }
      return list;
    } catch {
      if (timer) window.clearTimeout(timer);
      return [];
    }
  }

  /**
   * 应用后端返回的规范多工作区列表（完全非破坏性：保留仍存在工作区的 Tab、预览与展开态）
   */
  async function applyWorkspaceListFromServer(nextList = [], opts = {}) {
    const prevIds = new Set(state.workspaces.map((w) => w.id));
    const nextIds = new Set(nextList.map((w) => w.id));

    state.workspaces = Array.isArray(nextList) ? nextList : [];
    const primary = getPrimaryWorkspace();
    state.rootDir = primary ? primary.rootDir : '';
    state.workspaceName = primary ? primary.name : '';

    // 仅清理已从列表中移除的工作区缓存与失效标签，其余全部原样保留
    for (const oldId of prevIds) {
      if (!nextIds.has(oldId)) {
        state.expandedRoots.delete(oldId);
        for (const k of Array.from(state.dirCache.keys())) {
          if (parseNodeKey(k).wsId === oldId) state.dirCache.delete(k);
        }
        for (const k of Array.from(state.expandedDirs)) {
          if (parseNodeKey(k).wsId === oldId) state.expandedDirs.delete(k);
        }
      }
    }

    const removedTabs = state.openTabs.filter((t) => t.wsId && !nextIds.has(t.wsId));
    if (removedTabs.length > 0) {
      state.openTabs = state.openTabs.filter((t) => !t.wsId || nextIds.has(t.wsId));
      if (state.activeFile?.wsId && !nextIds.has(state.activeFile.wsId)) {
        state.activeFile = null;
        $('preview-active').classList.add('hidden');
        $('preview-empty').classList.remove('hidden');
      }
    }

    // 同步现有 Tab / activeFile 的最新消歧 wsLabel（当同名目录加入导致 label 更新时）
    for (const tab of state.openTabs) {
      const ws = getWorkspaceById(tab.wsId);
      if (ws) tab.wsLabel = ws.label;
    }
    if (state.activeFile?.wsId) {
      const ws = getWorkspaceById(state.activeFile.wsId);
      if (ws) state.activeFile.wsLabel = ws.label;
    }

    // 首次或新增工作区自动展开第 1 层（最多默认同时展开前 3 个，其余保持可一键展开）
    const newlyAdded = [];
    for (const ws of state.workspaces) {
      if (!prevIds.has(ws.id)) {
        newlyAdded.push(ws);
        if (state.expandedRoots.size < 3 || state.workspaces.length <= 3) {
          state.expandedRoots.add(ws.id);
        }
      }
    }
    if (state.expandedRoots.size === 0 && primary) {
      state.expandedRoots.add(primary.id);
    }

    recomputeAggregatedGitCount();
    renderWorkspaceHeaderAndManager();
    renderOpenTabs();
    syncHostTabTitle();

    if (opts.loadNewRoots !== false) {
      const toLoad = opts.forceAll
        ? state.workspaces.filter((w) => state.expandedRoots.has(w.id))
        : newlyAdded.filter((w) => state.expandedRoots.has(w.id));
      if (toLoad.length > 0) {
        await Promise.allSettled(
          toLoad.map((ws) => loadDirectory(ws.id, '', { depth: 1, force: Boolean(opts.forceAll), silentRender: true })),
        );
      }
    }
    renderTree();
  }

  async function syncWorkspacesWithServer(opts = {}) {
    const epoch = ++state.workspaceEpoch;
    try {
      const explicitUrlRoot = decodeFileUriToPath(urlParams.get('root') || '');
      const rootsToSend =
        state.hostWorkspacePaths.length > 0
          ? state.hostWorkspacePaths
          : (explicitUrlRoot ? [explicitUrlRoot] : []);
      const res = await apiPost('/api/workspaces/sync', {
        roots: rootsToSend,
        force: Boolean(opts.force),
      });
      if (epoch !== state.workspaceEpoch) return false;
      if (!res?.ok) throw new Error(res?.error || '工作区同步失败');
      await applyWorkspaceListFromServer(res.workspaces || [], {
        loadNewRoots: true,
        forceAll: Boolean(opts.force),
      });
      const hasSearchActive = state.searchQuery.trim().length > 0 || state.searchFilter !== 'all';
      if (hasSearchActive) {
        await runWorkspaceSearch();
      }
      if (state.activeView === 'changes') {
        await loadChangesReport(state.selectedChangeKey);
      }
      return true;
    } catch (err) {
      if (epoch !== state.workspaceEpoch) return false;
      showToast(`同步多工作区失败：${err.message}`, 'error');
      return false;
    }
  }

  function applyIncomingWorkspaceList(rawPayload) {
    const list = extractWorkspacePaths(rawPayload);
    const nextPaths = list.map((w) => w.path);
    const prevSig = state.hostWorkspacePaths.map(normalizeWorkspaceCompareKey).join('|');
    const nextSig = nextPaths.map(normalizeWorkspaceCompareKey).join('|');
    state.hostWorkspacePaths = nextPaths;

    if (!state.bootstrapped) return false;
    if (prevSig === nextSig) return false;

    syncWorkspacesWithServer({ force: false });
    return true;
  }

  async function bootstrapWorkspace(force = false) {
    const epoch = ++state.workspaceEpoch;
    try {
      const explicitUrlRoot = decodeFileUriToPath(urlParams.get('root') || '');
      const hostRoots =
        state.hostWorkspacePaths.length > 0
          ? state.hostWorkspacePaths
          : (explicitUrlRoot ? [explicitUrlRoot] : []);
      const queryObj = {
        conversationId: getHostConvId(),
        force: force ? '1' : '',
      };
      if (hostRoots.length > 1) {
        queryObj.roots = JSON.stringify(hostRoots);
      } else if (hostRoots.length === 1) {
        queryObj.root = hostRoots[0];
      } else {
        const hint = getHostWorkspaceHint();
        if (hint) queryObj.root = hint;
      }

      const res = await apiGet('/api/bootstrap', queryObj);
      if (epoch !== state.workspaceEpoch) return;
      if (!res?.ok) throw new Error(res?.error || '初始化失败');

      state.conversationId = res.conversationId || getHostConvId();
      state.platform = res.platform || 'darwin';
      state.version = res.version || '1.0.0';
      state.annotations = Array.isArray(res.annotations) ? res.annotations : [];

      if (res.settings) {
        applySettings(res.settings, { allowTreeReload: false });
      }
      renderAnnotationsBasket();

      const incomingWorkspaces = Array.isArray(res.workspaces) ? res.workspaces : [];
      await applyWorkspaceListFromServer(incomingWorkspaces, {
        loadNewRoots: true,
        forceAll: Boolean(force),
      });
      if (epoch !== state.workspaceEpoch) return;

      const hasSearchActive = state.searchQuery.trim().length > 0 || state.searchFilter !== 'all';
      if (hasSearchActive) {
        await runWorkspaceSearch();
      }
      if (epoch !== state.workspaceEpoch) return;

      if (state.activeView === 'changes') {
        await loadChangesReport(state.selectedChangeKey);
      }
    } catch (err) {
      if (epoch !== state.workspaceEpoch) return;
      $('workspace-name').textContent = '工作区不可用';
      $('tree-list').innerHTML = `<div class="tree-empty-hint">初始化失败：${escapeHtml(err.message)}</div>`;
      showToast(`初始化失败：${err.message}`, 'error');
    }
  }

  async function refreshAll() {
    await bootstrapWorkspace(true);
    await refreshTreePreserveExpanded();
    if (state.activeView !== 'changes' && state.activeFile?.key) {
      await openFilePreview(state.activeFile.key, { preserveScroll: true, closeDrawer: false });
    }
    showToast('已刷新全部工作区与变更状态', 'info');
  }

  /* ==================== 图标注入与事件绑定 ==================== */
  function hydrateStaticIcons() {
    $('btn-toggle-sidebar').innerHTML = ICO.sidebar;
    $('brand-icon-slot').innerHTML = renderMaterialFolderIcon(
      state.workspaceName || 'workspace',
      true,
      'mi-folder-brand',
      { isRoot: true },
    );
    $('btn-theme-menu').innerHTML = ICO.palette;
    $('btn-refresh-all').innerHTML = ICO.refresh;
    $('btn-tree-expand').innerHTML = ICO.expandAll;
    $('btn-tree-collapse').innerHTML = ICO.collapseAll;
    $('btn-tree-locate').innerHTML = ICO.locate;
    $('btn-tree-ignored').innerHTML = ICO.eye;
    $('btn-changes-refresh').innerHTML = ICO.refresh;
    $('empty-hero-icon').innerHTML = renderMaterialFolderIcon(
      state.workspaceName || 'workspace',
      true,
      'mi-folder-hero',
      { isRoot: true },
    );

    document.querySelectorAll('[data-ico]').forEach((el) => {
      const k = el.getAttribute('data-ico');
      if (ICO[k]) el.innerHTML = ICO[k];
    });
  }

  function bindAllEvents() {
    // 1. 顶栏、多工作区管理弹层与主视图切换
    $('workspace-pill')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      toggleWorkspaceManager();
    });
    $('btn-add-workspace')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      toggleWorkspaceManager(true);
      window.setTimeout(() => $('pin-workspace-input')?.focus(), 30);
    });
    $('btn-pick-workspace-folder')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      pickFolderAndPin();
    });
    $('btn-pin-workspace-submit')?.addEventListener('click', () => {
      pinWorkspaceByPath($('pin-workspace-input')?.value || '');
    });
    $('pin-workspace-input')?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        pinWorkspaceByPath(ev.target.value);
      } else if (ev.key === 'Escape') {
        toggleWorkspaceManager(false);
      }
    });
    $('workspace-manager-list')?.addEventListener('click', (ev) => {
      const unpinBtn = ev.target.closest('[data-ws-mgr-unpin]');
      if (unpinBtn) {
        ev.stopPropagation();
        unpinWorkspaceById(unpinBtn.getAttribute('data-ws-mgr-unpin'));
        return;
      }
      const finderBtn = ev.target.closest('[data-ws-mgr-finder]');
      if (finderBtn) {
        ev.stopPropagation();
        const wsId = finderBtn.getAttribute('data-ws-mgr-finder');
        revealInFinder(makeNodeKey(wsId, ''));
        return;
      }
      const row = ev.target.closest('[data-ws-mgr-focus]');
      if (row) {
        const wsId = row.getAttribute('data-ws-mgr-focus');
        toggleWorkspaceManager(false);
        focusWorkspaceRootInTree(wsId);
      }
    });
    $('btn-toggle-sidebar').addEventListener('click', () => {
      if (state.isNarrow) setDrawerOpen(!state.drawerOpen);
      else setDrawerOpen(state.sidebarCollapsed);
    });
    $('drawer-backdrop').addEventListener('click', () => setDrawerOpen(false));
    $('tab-view-workspace').addEventListener('click', () => switchMainView('workspace'));
    $('tab-view-changes').addEventListener('click', () => switchMainView('changes'));
    $('btn-quick-search').addEventListener('click', focusSearchInput);
    $('btn-command-palette').addEventListener('click', openCommandPalette);
    $('btn-annotations-toggle').addEventListener('click', () => toggleAnnotationsDrawer());
    $('btn-refresh-all').addEventListener('click', refreshAll);
    $('btn-empty-open-search').addEventListener('click', focusSearchInput);
    $('btn-empty-open-changes').addEventListener('click', () => switchMainView('changes'));

    // 2. 主题切换器弹层
    $('btn-theme-menu').addEventListener('click', (ev) => {
      ev.stopPropagation();
      const pop = $('theme-popover');
      const nextHidden = !pop.classList.contains('hidden');
      pop.classList.toggle('hidden', nextHidden);
      $('btn-theme-menu').setAttribute('aria-expanded', String(!nextHidden));
    });
    $('theme-popover').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-theme-choice]');
      if (!btn) return;
      const choice = btn.getAttribute('data-theme-choice');
      $('theme-popover').classList.add('hidden');
      $('btn-theme-menu').setAttribute('aria-expanded', 'false');
      updateSettingsPatch({ themeVariant: choice });
      const info = THEME_LIST.find((t) => t.id === choice);
      showToast(`已切换主题：${info ? info.label : choice}`);
    });

    // 3. 目录树工具栏
    $('btn-tree-expand').addEventListener('click', expandAllShallow);
    $('btn-tree-collapse').addEventListener('click', collapseAllDirs);
    $('btn-tree-locate').addEventListener('click', () => locateFileInTree(state.activeFile));
    $('btn-tree-ignored').addEventListener('click', () => {
      const next = !state.settings.showIgnoredDirs;
      updateSettingsPatch({ showIgnoredDirs: next });
      showToast(next ? '已开启忽略目录透视' : '已隐藏忽略目录', 'info');
    });
    $('btn-density-comfortable').addEventListener('click', () => updateSettingsPatch({ density: 'comfortable' }));
    $('btn-density-compact').addEventListener('click', () => updateSettingsPatch({ density: 'compact' }));

    // 4. 模糊搜索输入框与筛选胶囊
    const searchInput = $('tree-search-input');
    searchInput.addEventListener('input', () => {
      state.searchQuery = searchInput.value;
      if (state.searchDebounceTimer) window.clearTimeout(state.searchDebounceTimer);
      state.searchDebounceTimer = window.setTimeout(runWorkspaceSearch, 110);
    });
    searchInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        clearSearch();
        searchInput.blur();
      } else if (ev.key === 'ArrowDown' && state.searchResults.length > 0) {
        ev.preventDefault();
        state.searchFocusedIdx = (state.searchFocusedIdx + 1) % state.searchResults.length;
        renderSearchResults();
      } else if (ev.key === 'ArrowUp' && state.searchResults.length > 0) {
        ev.preventDefault();
        state.searchFocusedIdx = (state.searchFocusedIdx - 1 + state.searchResults.length) % state.searchResults.length;
        renderSearchResults();
      } else if (ev.key === 'Enter' && state.searchFocusedIdx >= 0 && state.searchResults[state.searchFocusedIdx]) {
        ev.preventDefault();
        const hit = state.searchResults[state.searchFocusedIdx];
        if (ev.metaKey || ev.ctrlKey) {
          revealInFinder(hit);
        } else {
          openFilePreview(hit);
        }
      }
    });
    $('btn-search-clear').addEventListener('click', clearSearch);
    $('search-filters-bar').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-filter]');
      if (!btn) return;
      state.searchFilter = btn.getAttribute('data-filter');
      runWorkspaceSearch();
    });

    // 5. 多根目录树点击 / 双击 / 右键 / 键盘导航
    const treeList = $('tree-list');
    treeList.addEventListener('click', (ev) => {
      const wsActBtn = ev.target.closest('[data-ws-act]');
      if (wsActBtn) {
        ev.stopPropagation();
        const act = wsActBtn.getAttribute('data-ws-act');
        const wsId = wsActBtn.getAttribute('data-ws-id');
        if (act === 'finder') revealInFinder(makeNodeKey(wsId, ''));
        else if (act === 'copy-root') copyPathAction(makeNodeKey(wsId, ''), 'absolute');
        else if (act === 'refresh') {
          state.expandedRoots.add(wsId);
          loadDirectory(wsId, '', { depth: 1, force: true }).then(() => showToast('已刷新该工作区', 'info'));
        } else if (act === 'unpin') unpinWorkspaceById(wsId);
        return;
      }

      const actBtn = ev.target.closest('[data-row-act]');
      if (actBtn) {
        ev.stopPropagation();
        const act = actBtn.getAttribute('data-row-act');
        const k = actBtn.getAttribute('data-key');
        if (act === 'finder') revealInFinder(k);
        else if (act === 'copy') copyPathAction(k, state.settings.defaultCopyFormat || 'relative');
        else if (act === 'mention') copyPathAction(k, 'send-ai');
        return;
      }
      const row = ev.target.closest('.tree-row');
      if (!row) return;
      const key = row.getAttribute('data-key');
      const wsId = row.getAttribute('data-ws-id');
      const kind = row.getAttribute('data-kind');
      state.focusedTreeKey = key;
      if (kind === 'workspace-root') {
        toggleWorkspaceRoot(wsId);
      } else if (kind === 'dir') {
        toggleDirectory(key);
      } else {
        openFilePreview(key);
      }
    });

    treeList.addEventListener('dblclick', (ev) => {
      if (ev.target.closest('[data-row-act], [data-ws-act]')) return;
      const row = ev.target.closest('.tree-row');
      if (!row) return;
      const key = row.getAttribute('data-key');
      const kind = row.getAttribute('data-kind');
      if (kind === 'dir' || kind === 'workspace-root') {
        return;
      }
      if (state.settings.doubleClickAction === 'finder') {
        revealInFinder(key);
      } else {
        openFilePreview(key);
      }
    });

    treeList.addEventListener('contextmenu', (ev) => {
      const row = ev.target.closest('.tree-row');
      if (!row) return;
      openContextMenu(ev, {
        key: row.getAttribute('data-key'),
        wsId: row.getAttribute('data-ws-id'),
        relPath: row.getAttribute('data-path') || '',
        kind: row.getAttribute('data-kind'),
        gitStatus: row.getAttribute('data-git') || '',
      });
    });

    treeList.addEventListener('keydown', (ev) => {
      const flat = state.visibleTreeRows;
      if (!flat.length) return;
      let idx = flat.findIndex((r) => r.key === state.focusedTreeKey);
      if (idx < 0) idx = flat.findIndex((r) => r.key === state.selectedKey);
      if (idx < 0) idx = 0;

      const curRow = flat[idx];
      const cur = curRow?.entry;
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        const next = flat[Math.min(flat.length - 1, idx + 1)];
        state.focusedTreeKey = next.key;
        renderTree();
        treeList.querySelector(`[data-key="${CSS.escape(next.key)}"]`)?.scrollIntoView({ block: 'nearest' });
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        const prev = flat[Math.max(0, idx - 1)];
        state.focusedTreeKey = prev.key;
        renderTree();
        treeList.querySelector(`[data-key="${CSS.escape(prev.key)}"]`)?.scrollIntoView({ block: 'nearest' });
      } else if (ev.key === 'ArrowRight' && cur) {
        ev.preventDefault();
        if (cur.kind === 'workspace-root') {
          if (!state.expandedRoots.has(curRow.wsId)) toggleWorkspaceRoot(curRow.wsId);
        } else if (cur.kind === 'dir') {
          if (!state.expandedDirs.has(curRow.key)) toggleDirectory(curRow.key);
        }
      } else if (ev.key === 'ArrowLeft' && cur) {
        ev.preventDefault();
        if (cur.kind === 'workspace-root') {
          if (state.expandedRoots.has(curRow.wsId)) toggleWorkspaceRoot(curRow.wsId);
        } else if (cur.kind === 'dir' && state.expandedDirs.has(curRow.key)) {
          toggleDirectory(curRow.key);
        } else if (cur.relPath.includes('/')) {
          const parent = cur.relPath.slice(0, cur.relPath.lastIndexOf('/'));
          state.focusedTreeKey = makeNodeKey(curRow.wsId, parent);
          renderTree();
        } else {
          state.focusedTreeKey = makeNodeKey(curRow.wsId, '');
          renderTree();
        }
      } else if (ev.key === 'Enter' && cur) {
        ev.preventDefault();
        if (ev.metaKey || ev.ctrlKey) {
          revealInFinder(curRow.key);
        } else if (cur.kind === 'workspace-root') {
          toggleWorkspaceRoot(curRow.wsId);
        } else if (cur.kind === 'dir') {
          toggleDirectory(curRow.key);
        } else {
          openFilePreview(curRow.key);
        }
      }
    });

    // 搜索结果列表事件
    const searchResEl = $('search-results-list');
    searchResEl.addEventListener('click', (ev) => {
      const actBtn = ev.target.closest('[data-row-act]');
      if (actBtn) {
        ev.stopPropagation();
        const act = actBtn.getAttribute('data-row-act');
        const k = actBtn.getAttribute('data-key');
        if (act === 'finder') revealInFinder(k);
        else if (act === 'mention') copyPathAction(k, 'mention');
        return;
      }
      const row = ev.target.closest('.search-row');
      if (!row) return;
      openFilePreview(row.getAttribute('data-key'));
    });
    searchResEl.addEventListener('dblclick', (ev) => {
      const row = ev.target.closest('.search-row');
      if (!row) return;
      const k = row.getAttribute('data-key');
      if (state.settings.doubleClickAction === 'finder') revealInFinder(k);
      else openFilePreview(k);
    });
    searchResEl.addEventListener('contextmenu', (ev) => {
      const row = ev.target.closest('.search-row');
      if (!row) return;
      openContextMenu(ev, {
        key: row.getAttribute('data-key'),
        wsId: row.getAttribute('data-ws-id'),
        relPath: row.getAttribute('data-path'),
        kind: 'file',
        gitStatus: '',
      });
    });

    // 6. 多标签栏事件
    $('open-tabs-list').addEventListener('click', (ev) => {
      const closeBtn = ev.target.closest('[data-close-tab]');
      if (closeBtn) {
        ev.stopPropagation();
        closeTab(closeBtn.getAttribute('data-close-tab'));
        return;
      }
      const tab = ev.target.closest('[data-tab-key]');
      if (tab) {
        openFilePreview(tab.getAttribute('data-tab-key'));
      }
    });
    $('open-tabs-list').addEventListener('contextmenu', (ev) => {
      const tab = ev.target.closest('[data-tab-key]');
      if (!tab) return;
      openContextMenu(ev, { key: tab.getAttribute('data-tab-key'), kind: 'file', gitStatus: '' });
    });

    // 7. 预览工具栏（Markdown / 代码 / Finder / 4 种路径复制下拉 / 发AI）
    $('md-controls').addEventListener('click', (ev) => {
      const modeBtn = ev.target.closest('[data-md-mode]');
      if (modeBtn) {
        state.mdMode = modeBtn.getAttribute('data-md-mode');
        syncMarkdownModeUI();
      }
    });
    $('btn-md-font-dec').addEventListener('click', () => {
      const next = Math.max(12, (Number(state.settings.markdownFontSize) || 14) - 1);
      updateSettingsPatch({ markdownFontSize: next });
    });
    $('btn-md-font-inc').addEventListener('click', () => {
      const next = Math.min(20, (Number(state.settings.markdownFontSize) || 14) + 1);
      updateSettingsPatch({ markdownFontSize: next });
    });
    $('btn-md-toc').addEventListener('click', () => {
      state.mdTocOpen = !state.mdTocOpen;
      syncMarkdownModeUI();
    });
    $('md-toc-list').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-toc-id]');
      if (!btn) return;
      const id = btn.getAttribute('data-toc-id');
      const heading = $('md-render-pane').querySelector(`#${CSS.escape(id)}`);
      if (heading) {
        heading.scrollIntoView({ behavior: 'smooth', block: 'start' });
        $('md-toc-list').querySelectorAll('.toc-item').forEach((it) => it.classList.remove('active'));
        btn.classList.add('active');
      }
    });

    // Markdown 围栏代码块内的复制与发 AI 按钮
    $('md-render-pane').addEventListener('click', async (ev) => {
      const copyBtn = ev.target.closest('[data-md-copy-code]');
      if (copyBtn) {
        const block = copyBtn.closest('.md-code-block');
        const raw = block?.querySelector('code[data-raw-code]')?.getAttribute('data-raw-code') || '';
        const ok = await copyToClipboard(raw);
        showToast(ok ? '已复制代码块内容' : '复制失败', ok ? 'success' : 'error');
        return;
      }
      const aiBtn = ev.target.closest('[data-md-ai-code]');
      if (aiBtn) {
        const block = aiBtn.closest('.md-code-block');
        const raw = block?.querySelector('code[data-raw-code]')?.getAttribute('data-raw-code') || '';
        const sLine = Number(block?.dataset.lineStart || 1);
        const eLine = Number(block?.dataset.lineEnd || sLine);
        const ref = buildPathString(state.activeFile, 'range', null, { start: sLine, end: eLine });
        await sendToAI(`请结合 ${ref} 帮我分析这段代码：\n\n\`\`\`\n${raw}\n\`\`\``);
      }
    });

    $('btn-code-find').addEventListener('click', openCodeFindBar);
    $('btn-code-wrap').addEventListener('click', () => {
      updateSettingsPatch({ codeWrapLines: !state.settings.codeWrapLines });
    });

    $('btn-preview-open-host-tab').addEventListener('click', () => {
      if (state.activeFile?.relPath) {
        openFileInHostTab(state.activeFile, state.activeFile.absPath, { bypassThrottle: true });
      }
    });
    $('btn-host-tab-mode').addEventListener('click', () => {
      const next = !state.openInHostTab;
      state.openInHostTab = next;
      saveOpenInHostTabLocal(next);
      syncHostTabModeUI();
      updateSettingsPatch({ openInHostTab: next });
      showToast(
        next
          ? '已开启：单击文件直开 Antigravity 顶部原生标签栏（已持久化）'
          : '已切换：单击文件留在面板内预览（已持久化）',
        'info',
      );
    });
    $('btn-exit-sidebar-only')?.addEventListener('click', () => exitSidebarOnlyMode(false));
    $('btn-preview-finder').addEventListener('click', () => {
      if (state.activeFile?.relPath) revealInFinder(state.activeFile);
    });
    $('btn-copy-default').addEventListener('click', () => {
      if (!state.activeFile?.relPath) return;
      const fmt = state.selectedLineRange ? 'range' : (state.settings.defaultCopyFormat || 'relative');
      copyPathAction(state.activeFile, fmt, state.activeFile.absPath);
    });
    $('btn-copy-dropdown').addEventListener('click', (ev) => {
      ev.stopPropagation();
      const menu = $('copy-path-menu');
      const willOpen = menu.classList.contains('hidden');
      menu.classList.toggle('hidden', !willOpen);
      $('btn-copy-dropdown').setAttribute('aria-expanded', String(willOpen));
      updateCopyRangeHint();
    });
    $('copy-path-menu').addEventListener('click', (ev) => {
      const item = ev.target.closest('[data-copy-kind]');
      if (!item || !state.activeFile) return;
      $('copy-path-menu').classList.add('hidden');
      $('btn-copy-dropdown').setAttribute('aria-expanded', 'false');
      copyPathAction(state.activeFile, item.getAttribute('data-copy-kind'), state.activeFile.absPath);
    });
    $('btn-preview-send-ai').addEventListener('click', () => {
      if (!state.activeFile) return;
      if (state.selectedLineRange) {
        const lines = String(state.activeFile.content || '').split('\n');
        const text = lines.slice(state.selectedLineRange.start - 1, state.selectedLineRange.end).join('\n');
        sendToAI(formatSingleSelectionPrompt({
          key: state.activeFile.key,
          wsId: state.activeFile.wsId,
          wsLabel: state.activeFile.wsLabel,
          rootDir: state.activeFile.rootDir,
          source: state.activeFile.source,
          relPath: state.activeFile.relPath,
          startLine: state.selectedLineRange.start,
          endLine: state.selectedLineRange.end,
          text,
        }));
      } else {
        copyPathAction(state.activeFile, 'send-ai', state.activeFile.absPath);
      }
    });

    // 8. 代码行号点击连选 & 划词监测
    const bindCodeInteractions = (el) => {
      el.addEventListener('click', (ev) => {
        const lnEl = ev.target.closest('.ln[data-ln]');
        if (!lnEl) return;
        const ln = Number(lnEl.getAttribute('data-ln'));
        if (ln > 0) handleLineNumberClick(ln, ev.shiftKey, lnEl);
      });
      el.addEventListener('mouseup', () => {
        window.setTimeout(() => detectTextSelectionInPreview(el), 10);
      });
    };
    bindCodeInteractions($('code-viewer'));
    bindCodeInteractions($('md-source-pane'));
    $('md-render-pane').addEventListener('mouseup', () => {
      window.setTimeout(() => detectTextSelectionInPreview($('md-render-pane')), 10);
    });

    // 9. ⌘F 查找条事件
    $('code-find-input').addEventListener('input', (ev) => {
      state.findQuery = ev.target.value;
      computeAndRenderFindMatches(true);
    });
    $('code-find-input').addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closeCodeFindBar();
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        stepFindMatch(ev.shiftKey ? -1 : 1);
      }
    });
    $('btn-find-case').addEventListener('click', () => {
      state.findCaseSensitive = !state.findCaseSensitive;
      $('btn-find-case').classList.toggle('active', state.findCaseSensitive);
      $('btn-find-case').setAttribute('aria-pressed', String(state.findCaseSensitive));
      computeAndRenderFindMatches(true);
    });
    $('btn-find-prev').addEventListener('click', () => stepFindMatch(-1));
    $('btn-find-next').addEventListener('click', () => stepFindMatch(1));
    $('btn-find-close').addEventListener('click', closeCodeFindBar);

    // 10. 划词浮动条事件
    $('btn-sel-close').addEventListener('click', hideSelectionPopover);
    $('btn-sel-copy-ref').addEventListener('click', () => {
      if (!state.currentSelection) return;
      copyPathAction(state.currentSelection, 'range', null, {
        start: state.currentSelection.startLine,
        end: state.currentSelection.endLine,
      });
    });
    $('selection-popover').addEventListener('click', (ev) => {
      const qBtn = ev.target.closest('[data-quick-prompt]');
      if (!qBtn) return;
      $('sel-prompt-input').value = qBtn.getAttribute('data-quick-prompt');
      $('sel-prompt-input').focus();
    });
    $('btn-sel-send-now').addEventListener('click', async () => {
      if (!state.currentSelection) return;
      const ask = $('sel-prompt-input').value.trim();
      const prompt = formatSingleSelectionPrompt(state.currentSelection, ask);
      $('sel-prompt-input').value = '';
      hideSelectionPopover();
      await sendToAI(prompt);
    });
    $('btn-sel-add-basket').addEventListener('click', async () => {
      if (!state.currentSelection) return;
      const comment = $('sel-prompt-input').value.trim();
      const sel = state.currentSelection;
      $('sel-prompt-input').value = '';
      hideSelectionPopover();
      await addAnnotationItem({
        key: sel.key,
        wsId: sel.wsId,
        wsLabel: sel.wsLabel,
        rootDir: sel.rootDir,
        source: sel.source,
        relPath: sel.relPath,
        startLine: sel.startLine,
        endLine: sel.endLine,
        snippet: sel.text,
        comment,
      });
    });
    $('sel-prompt-input').addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        hideSelectionPopover();
      } else if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) {
        ev.preventDefault();
        $('btn-sel-add-basket').click();
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        $('btn-sel-send-now').click();
      }
    });

    // 11. 批注篮抽屉事件
    $('btn-ann-close').addEventListener('click', () => toggleAnnotationsDrawer(false));
    $('btn-ann-clear').addEventListener('click', clearAllAnnotations);
    $('btn-ann-stage-host')?.addEventListener('click', stageAllAnnotationsToHost);
    $('btn-ann-send-all').addEventListener('click', sendAllAnnotationsToAI);
    $('ann-list').addEventListener('click', (ev) => {
      const delBtn = ev.target.closest('[data-ann-del]');
      if (delBtn) {
        removeAnnotationItem(delBtn.getAttribute('data-ann-del'));
        return;
      }
      const jumpBtn = ev.target.closest('[data-ann-jump]');
      if (jumpBtn) {
        const id = jumpBtn.getAttribute('data-ann-jump');
        const item = state.annotations.find((a) => a.id === id);
        if (item) {
          openFilePreview(item, {
            highlightLines: { start: item.startLine, end: item.endLine },
          });
          const label = item.wsLabel ? `${item.wsLabel}/${item.relPath}` : item.relPath;
          showToast(`已回跳至 ${label}#L${item.startLine}`, 'info');
        }
      }
    });

    // 12. 本轮产出与词级 Diff 事件
    $('btn-changes-refresh').addEventListener('click', () => loadChangesReport(state.selectedChangeKey));
    $('btn-export-changes-copy').addEventListener('click', exportChangesCopy);
    $('btn-export-changes-download').addEventListener('click', exportChangesDownload);
    document.querySelectorAll('[data-change-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.changesFilter = btn.getAttribute('data-change-filter');
        renderChangesSummaryAndRounds();
      });
    });
    $('changes-rounds-list').addEventListener('click', (ev) => {
      const actBtn = ev.target.closest('[data-chg-act]');
      if (actBtn) {
        ev.stopPropagation();
        const act = actBtn.getAttribute('data-chg-act');
        const k = actBtn.getAttribute('data-key');
        if (act === 'locate') locateFileInTree(k);
        else if (act === 'finder') revealInFinder(k);
        return;
      }
      const row = ev.target.closest('[data-change-key]');
      if (row) {
        loadFileDiff(row.getAttribute('data-change-key'));
      }
    });
    document.querySelectorAll('[data-diff-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.diffMode = btn.getAttribute('data-diff-mode');
        renderDiffViewer();
      });
    });
    $('btn-diff-open-preview').addEventListener('click', () => {
      if (state.currentDiff?.relPath) openFilePreview(state.currentDiff);
    });
    $('btn-diff-finder').addEventListener('click', () => {
      if (state.currentDiff?.relPath) revealInFinder(state.currentDiff);
    });
    $('btn-diff-send-all').addEventListener('click', () => {
      const d = state.currentDiff;
      if (!d) return;
      const summary = (d.hunks || []).map((_, idx) => formatHunkForAI(d, idx)).join('\n\n---\n\n');
      const refStr = buildPathString(d, 'mention');
      sendToAI(summary || `请帮我审查 ${refStr} 的最新变更。`);
    });
    $('diff-content').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-diff-hunk-ai]');
      if (!btn || !state.currentDiff) return;
      const hIdx = Number(btn.getAttribute('data-diff-hunk-ai'));
      const prompt = formatHunkForAI(state.currentDiff, hIdx);
      if (prompt) sendToAI(prompt);
    });

    // 13. 右键上下文菜单执行
    $('context-menu').addEventListener('click', (ev) => {
      const item = ev.target.closest('[data-ctx-act]');
      if (!item) return;
      const menu = $('context-menu');
      const act = item.getAttribute('data-ctx-act');
      const targetKey = menu.dataset.targetKey || '';
      const wsId = menu.dataset.targetWsId || '';
      closeContextMenu();

      if (act === 'toggle-root') toggleWorkspaceRoot(wsId);
      else if (act === 'refresh-root') {
        state.expandedRoots.add(wsId);
        loadDirectory(wsId, '', { depth: 1, force: true }).then(() => showToast('已刷新该工作区', 'info'));
      } else if (act === 'unpin-root') unpinWorkspaceById(wsId);
      else if (act === 'toggle-dir') toggleDirectory(targetKey);
      else if (act === 'host-tab') openFileInHostTab(targetKey, null, { bypassThrottle: true });
      else if (act === 'preview-local') openFilePreview(targetKey, { localOnly: true, forceLocalPreview: true });
      else if (act === 'preview') openFilePreview(targetKey);
      else if (act === 'finder') revealInFinder(targetKey);
      else if (act === 'open-default') revealInFinder(targetKey, { openDefault: true });
      else if (act === 'copy-relative') copyPathAction(targetKey, 'relative');
      else if (act === 'copy-absolute') copyPathAction(targetKey, 'absolute');
      else if (act === 'copy-mention') copyPathAction(targetKey, 'mention');
      else if (act === 'copy-range') copyPathAction(targetKey, 'range');
      else if (act === 'send-ai') copyPathAction(targetKey, 'send-ai');
      else if (act === 'view-diff') switchMainView('changes', { openDiffPath: targetKey });
    });

    // 14. 命令面板事件
    $('cmd-backdrop').addEventListener('click', (ev) => {
      if (ev.target === $('cmd-backdrop')) closeCommandPalette();
    });
    $('cmd-input').addEventListener('input', (ev) => {
      state.cmdQuery = ev.target.value;
      state.cmdFocusedIdx = 0;
      renderCommandPalette();
    });
    $('cmd-input').addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closeCommandPalette();
      } else if (ev.key === 'ArrowDown' && state.cmdItems.length > 0) {
        ev.preventDefault();
        state.cmdFocusedIdx = (state.cmdFocusedIdx + 1) % state.cmdItems.length;
        renderCommandPalette();
      } else if (ev.key === 'ArrowUp' && state.cmdItems.length > 0) {
        ev.preventDefault();
        state.cmdFocusedIdx = (state.cmdFocusedIdx - 1 + state.cmdItems.length) % state.cmdItems.length;
        renderCommandPalette();
      } else if (ev.key === 'Enter' && state.cmdFocusedIdx >= 0) {
        ev.preventDefault();
        executeCommandAt(state.cmdFocusedIdx);
      }
    });
    $('cmd-list').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-cmd-idx]');
      if (!btn) return;
      executeCommandAt(Number(btn.getAttribute('data-cmd-idx')));
    });

    // 15. 全局点击关闭弹层
    document.addEventListener('click', (ev) => {
      if (!ev.target.closest('#context-menu')) closeContextMenu();
      if (!ev.target.closest('.workspace-pill-wrap')) {
        toggleWorkspaceManager(false);
      }
      if (!ev.target.closest('.theme-switcher-wrap')) {
        $('theme-popover').classList.add('hidden');
        $('btn-theme-menu').setAttribute('aria-expanded', 'false');
      }
      if (!ev.target.closest('.copy-split-wrap')) {
        $('copy-path-menu').classList.add('hidden');
        $('btn-copy-dropdown').setAttribute('aria-expanded', 'false');
      }
      if (
        !ev.target.closest('#selection-popover') &&
        !ev.target.closest('.ln[data-ln]') &&
        !ev.target.closest('#code-viewer') &&
        !ev.target.closest('#md-source-pane') &&
        !ev.target.closest('#md-render-pane')
      ) {
        hideSelectionPopover();
      }
    });

    // 16. 全局快捷键（⌘P / ⌘K / ⌘F / ⌘⇧C / ⌥⌘C / ⌘⇧A / ⌘↩ / Esc）
    document.addEventListener('keydown', (ev) => {
      const mod = ev.metaKey || ev.ctrlKey;
      const key = ev.key.toLowerCase();

      if (mod && !ev.shiftKey && !ev.altKey && key === 'k') {
        ev.preventDefault();
        if (state.cmdOpen) closeCommandPalette();
        else openCommandPalette();
        return;
      }
      if (mod && !ev.shiftKey && !ev.altKey && key === 'p') {
        ev.preventDefault();
        closeCommandPalette();
        focusSearchInput();
        return;
      }
      if (mod && !ev.shiftKey && !ev.altKey && key === 'f') {
        if (state.activeView === 'workspace' && state.activeFile && !state.activeFile.isBinary) {
          ev.preventDefault();
          openCodeFindBar();
          return;
        }
      }
      if (mod && ev.shiftKey && !ev.altKey && key === 'c') {
        const target = state.activeFile || state.selectedKey;
        if (target) {
          ev.preventDefault();
          copyPathAction(target, 'relative');
        }
        return;
      }
      if (mod && ev.altKey && !ev.shiftKey && key === 'c') {
        const target = state.activeFile || state.selectedKey;
        if (target) {
          ev.preventDefault();
          copyPathAction(target, 'absolute');
        }
        return;
      }
      if (mod && ev.shiftKey && !ev.altKey && key === 'a') {
        const target = state.activeFile || state.selectedKey;
        if (target) {
          ev.preventDefault();
          copyPathAction(target, 'mention');
        }
        return;
      }
      if (mod && !ev.shiftKey && !ev.altKey && ev.key === 'Enter') {
        if (!ev.target.closest('input, textarea')) {
          const target = state.activeFile || state.selectedKey;
          if (target) {
            ev.preventDefault();
            revealInFinder(target);
          }
        }
        return;
      }
      if (ev.key === 'Escape') {
        if (state.cmdOpen) closeCommandPalette();
        else if (state.wsManagerOpen) toggleWorkspaceManager(false);
        else if (!$('context-menu').classList.contains('hidden')) closeContextMenu();
        else if (!$('selection-popover').classList.contains('hidden')) hideSelectionPopover();
        else if (state.findOpen) closeCodeFindBar();
        else if (state.isNarrow && state.drawerOpen) setDrawerOpen(false);
      }
    });

    // 17. 页面可见性切换即时同步设置（移除无意义 4s 轮询）& 订阅宿主工作区变化
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        syncHostTone();
        pollExternalSettings();
        checkActiveFileHotReload();
      }
    });

    if (typeof window.sidecar?.onWorkspaceChange === 'function') {
      try {
        window.sidecar.onWorkspaceChange((payload) => {
          applyIncomingWorkspaceList(payload);
        });
      } catch {
        // 忽略不支持订阅的宿主版本
      }
    }
  }

  /* ==================== 入口启动 ==================== */
  async function init() {
    installHostThemeObserver();
    hydrateStaticIcons();
    initSplitResizer();
    bindAllEvents();

    const shell = $('app-shell');
    if (state.sidebarOnlyMode) {
      shell.classList.add('sidebar-only-mode');
    }
    syncHostTabModeUI();
    updateResponsiveLayout(shell.getBoundingClientRect().width || window.innerWidth);
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          updateResponsiveLayout(entry.contentRect.width);
        }
      });
      ro.observe(shell);
    } else {
      window.addEventListener('resize', () => updateResponsiveLayout(window.innerWidth));
    }

    await resolveInitialHostWorkspaces(1500);
    state.bootstrapped = true;
    await bootstrapWorkspace(false);

    state.hotReloadTimer = window.setInterval(checkActiveFileHotReload, HOT_RELOAD_POLL_MS);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

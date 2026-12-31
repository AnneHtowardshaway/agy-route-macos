import { execFile } from 'node:child_process';
import http from 'node:http';
import { existsSync, readFileSync, realpathSync, statSync, watch } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_EXPLORER_SETTINGS,
  MAX_PINNED_WORKSPACES,
  isDisallowedWorkspaceRoot,
  normalizeWorkspacePathInput,
  readExplorerSettings,
  resolveExplorerSettingsPath,
  statExplorerSettings,
  writeExplorerSettings,
} from '../../lib/settings.mjs';
import {
  buildMultiWorkspaceChangesReport,
  collectGitStatusMaps,
  getFileWordDiff,
  listDirectoryChildren,
  readAnnotations,
  readWorkspaceFile,
  resolveWorkspaceDescriptors,
  revealInFileManager,
  searchMultiWorkspaceFiles,
  writeAnnotations,
} from '../../lib/workspace_service.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const HOT_RELOAD_POLL_MS = 15_000;
const STATIC_ASSETS = {
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/material-icons.js': ['material-icons.js', 'application/javascript; charset=utf-8'],
  '/app.js': ['app.js', 'application/javascript; charset=utf-8'],
};

const staticCache = new Map();
function readStaticCached(filePath) {
  try {
    const st = statSync(filePath);
    const key = `${st.mtimeMs}:${st.size}`;
    const hit = staticCache.get(filePath);
    if (hit && hit.key === key) return hit.content;
    const content = readFileSync(filePath, 'utf8');
    staticCache.set(filePath, { key, content });
    return content;
  } catch {
    return readFileSync(filePath, 'utf8');
  }
}

function readPluginVersion() {
  try {
    const meta = JSON.parse(readFileSync(join(__dirname, '..', '..', 'plugin.json'), 'utf8'));
    return String(meta?.version || '1.0.0');
  } catch {
    return '1.0.0';
  }
}

export function createHandlers(options = {}) {
  const getDefaultWorkspace =
    typeof options.getDefaultWorkspace === 'function'
      ? options.getDefaultWorkspace
      : () => process.env.AGY_WORKSPACE_ROOT || process.cwd();
  const getDefaultConvId =
    typeof options.getDefaultConvId === 'function' ? options.getDefaultConvId : () => '';
  const getSettingsPath =
    typeof options.getSettingsPath === 'function'
      ? options.getSettingsPath
      : () => resolveExplorerSettingsPath(options);

  let cachedSettings = { path: '', key: '', result: null };
  const gitCache = new Map(); // rootDir -> { at, data }
  let hostRoots = [];
  let hostSyncedExplicitly = false;
  let workspaceList = [];
  let allowedByRealRoot = new Map();
  let allowedById = new Map();

  function loadSettings() {
    const fp = getSettingsPath();
    const st = statExplorerSettings(fp);
    const key = st.exists ? `${st.mtimeMs}:${st.size}` : 'missing';
    if (cachedSettings.path === fp && cachedSettings.key === key && cachedSettings.result) {
      return cachedSettings.result;
    }
    const res = readExplorerSettings({ ...options, settingsPath: fp });
    cachedSettings = { path: fp, key, result: res };
    return res;
  }

  function normalizeCompareKey(realPath) {
    const p = String(realPath || '').replace(/\\/g, '/').replace(/\/+$/, '') || '/';
    return process.platform === 'win32' ? p.toLowerCase() : p;
  }

  function parseRootsParam(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw.filter((x) => typeof x === 'string' && x.trim());
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) return [];
      if (trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) return parsed.filter((x) => typeof x === 'string' && x.trim());
        } catch {
          // 回退单路径
        }
      }
      return [trimmed];
    }
    return [];
  }

  function rebuildWorkspaces(settingsOverride = null) {
    const settings = settingsOverride || loadSettings().settings;
    const pinned = Array.isArray(settings.pinnedWorkspaces) ? settings.pinnedWorkspaces : [];
    const effectiveHostRoots = [...hostRoots];
    if (!hostSyncedExplicitly && effectiveHostRoots.length === 0) {
      const defRoot = getDefaultWorkspace();
      if (defRoot && !isDisallowedWorkspaceRoot(defRoot, options) && existsSync(defRoot)) {
        try {
          if (statSync(defRoot).isDirectory()) {
            effectiveHostRoots.push(defRoot);
          }
        } catch {
          // 忽略不可访问默认目录
        }
      }
    }

    const { workspaces, rejected } = resolveWorkspaceDescriptors(effectiveHostRoots, pinned, options);
    workspaceList = workspaces;
    allowedByRealRoot = new Map();
    allowedById = new Map();
    for (const ws of workspaces) {
      allowedByRealRoot.set(normalizeCompareKey(ws.rootDir), ws);
      allowedById.set(ws.id, ws);
    }
    return { workspaces, rejected };
  }

  function resolveAuthorizedWorkspace(data = {}) {
    rebuildWorkspaces();

    const wsId = typeof data?.wsId === 'string' ? data.wsId.trim() : '';
    const rawRoot = data?.root || data?.workspace || '';

    if (wsId) {
      const hit = allowedById.get(wsId);
      if (!hit) {
        const err = new Error(`工作区标识未在当前会话白名单中，已拦截: ${wsId}`);
        err.code = 'ROOT_NOT_ALLOWED';
        throw err;
      }
      if (rawRoot) {
        const normInput = normalizeWorkspacePathInput(rawRoot, options);
        if (!normInput || isDisallowedWorkspaceRoot(normInput, options) || !existsSync(normInput)) {
          const err = new Error('请求的工作区路径非法或不存在，已拦截');
          err.code = 'ROOT_NOT_ALLOWED';
          throw err;
        }
        const realInput = realpathSync(normInput);
        if (normalizeCompareKey(realInput) !== normalizeCompareKey(hit.rootDir)) {
          const err = new Error('工作区路径与标识不匹配，已拦截');
          err.code = 'ROOT_NOT_ALLOWED';
          throw err;
        }
      }
      return hit;
    }

    if (rawRoot) {
      const normInput = normalizeWorkspacePathInput(rawRoot, options);
      if (!normInput) {
        const err = new Error(`无效的工作区目录路径: ${rawRoot}`);
        err.code = 'INVALID_ROOT';
        throw err;
      }
      if (isDisallowedWorkspaceRoot(normInput, options)) {
        const err = new Error(`安全拦截：受保护系统目录禁止作为工作区访问 (${normInput})`);
        err.code = 'DISALLOWED_ROOT';
        throw err;
      }
      if (!existsSync(normInput)) {
        const err = new Error(`工作区目录不存在: ${normInput}`);
        err.code = 'ROOT_NOT_FOUND';
        throw err;
      }
      const realInput = realpathSync(normInput);
      const hit = allowedByRealRoot.get(normalizeCompareKey(realInput));
      if (!hit) {
        const err = new Error(`工作区路径未在当前会话白名单中，已拦截: ${realInput}`);
        err.code = 'ROOT_NOT_ALLOWED';
        throw err;
      }
      return hit;
    }

    if (workspaceList.length === 0) {
      const err = new Error('当前会话尚未关联任何可用工作区，请先打开项目或添加常驻目录');
      err.code = 'NO_WORKSPACE';
      throw err;
    }
    return workspaceList[0];
  }

  function resolveAuthorizedWorkspaceSubset(data = {}) {
    rebuildWorkspaces();
    const explicitRoots = parseRootsParam(data?.roots);
    if (explicitRoots.length > 0) {
      const subset = [];
      const seen = new Set();
      for (const r of explicitRoots) {
        const ws = resolveAuthorizedWorkspace({ root: r });
        if (!seen.has(ws.id)) {
          seen.add(ws.id);
          subset.push(ws);
        }
      }
      return subset;
    }
    if (data?.wsId || data?.root || data?.workspace) {
      return [resolveAuthorizedWorkspace(data)];
    }
    return [...workspaceList];
  }

  async function getGitCached(rootDir, force = false) {
    const hit = gitCache.get(rootDir);
    if (!force && hit && Date.now() - hit.at < 2500) {
      return hit.data;
    }
    const data = await collectGitStatusMaps(rootDir);
    gitCache.set(rootDir, { at: Date.now(), data });
    return data;
  }

  async function enrichWorkspacesWithGit(list, force = false) {
    const settled = await Promise.allSettled(list.map((ws) => getGitCached(ws.rootDir, force)));
    let totalChanged = 0;
    let anyGitRepo = false;
    const enriched = list.map((ws, idx) => {
      const res = settled[idx];
      const git =
        res && res.status === 'fulfilled' && res.value
          ? res.value
          : { isGitRepo: false, totalChanged: 0 };
      if (git.isGitRepo) anyGitRepo = true;
      totalChanged += Number(git.totalChanged || 0);
      return {
        ...ws,
        isGitRepo: Boolean(git.isGitRepo),
        changedCount: Number(git.totalChanged || 0),
      };
    });
    return { workspaces: enriched, totalChanged, anyGitRepo };
  }

  async function handleWorkspacesSync(data = {}) {
    try {
      const incoming = Array.isArray(data?.roots)
        ? data.roots
        : parseRootsParam(data?.roots || data?.root || data?.workspace);
      hostRoots = incoming;
      hostSyncedExplicitly = true;
      const { workspaces, rejected } = rebuildWorkspaces();
      const { workspaces: enriched, totalChanged, anyGitRepo } = await enrichWorkspacesWithGit(workspaces, Boolean(data?.force));
      return {
        ok: true,
        workspaces: enriched,
        rejected,
        isGitRepo: anyGitRepo,
        changedCount: totalChanged,
      };
    } catch (err) {
      return { ok: false, code: err?.code || 'SYNC_FAILED', error: String(err?.message || err) };
    }
  }

  async function handleWorkspacesPin(data = {}) {
    try {
      const rawPath = data?.path || data?.root || '';
      const norm = normalizeWorkspacePathInput(rawPath, options);
      if (!norm) {
        return { ok: false, code: 'INVALID_PATH', error: '请输入有效的本地绝对目录路径（支持 ~ 开头）' };
      }
      if (isDisallowedWorkspaceRoot(norm, options)) {
        return {
          ok: false,
          code: 'DISALLOWED_ROOT',
          error: '安全拦截：不允许将系统根目录、用户主目录或 ~/.gemini 设为常驻工作区',
        };
      }
      if (!existsSync(norm)) {
        return { ok: false, code: 'NOT_FOUND', error: `目录不存在：${norm}` };
      }
      const st = statSync(norm);
      if (!st.isDirectory()) {
        return { ok: false, code: 'NOT_DIRECTORY', error: `目标不是文件夹：${norm}` };
      }
      const realAbs = realpathSync(norm);
      if (isDisallowedWorkspaceRoot(realAbs, options)) {
        return {
          ok: false,
          code: 'DISALLOWED_ROOT',
          error: '安全拦截：符号链接指向受保护系统目录，已拒绝添加',
        };
      }

      const curSettings = loadSettings().settings;
      const curPinned = Array.isArray(curSettings.pinnedWorkspaces) ? curSettings.pinnedWorkspaces : [];
      const targetKey = normalizeCompareKey(realAbs);
      const alreadyPinned = curPinned.some((p) => {
        try {
          return normalizeCompareKey(existsSync(p) ? realpathSync(p) : p) === targetKey;
        } catch {
          return normalizeCompareKey(p) === targetKey;
        }
      });

      if (!alreadyPinned && curPinned.length >= MAX_PINNED_WORKSPACES) {
        return {
          ok: false,
          code: 'PIN_LIMIT_REACHED',
          error: `常驻工作区最多支持 ${MAX_PINNED_WORKSPACES} 个，请先移除不再使用的目录`,
        };
      }

      const nextPinned = alreadyPinned ? curPinned : [...curPinned, realAbs];
      const saved = writeExplorerSettings(
        { pinnedWorkspaces: nextPinned },
        { ...options, settingsPath: getSettingsPath(), updatedBy: String(data?.updatedBy || 'panel') },
      );
      cachedSettings = { path: '', key: '', result: null };
      const { workspaces } = rebuildWorkspaces(saved.settings);
      const { workspaces: enriched, totalChanged, anyGitRepo } = await enrichWorkspacesWithGit(workspaces, false);
      const matchedWs = enriched.find((w) => normalizeCompareKey(w.rootDir) === targetKey) || null;
      return {
        ok: true,
        alreadyPinned,
        workspace: matchedWs,
        workspaces: enriched,
        settings: saved.settings,
        isGitRepo: anyGitRepo,
        changedCount: totalChanged,
      };
    } catch (err) {
      return { ok: false, code: err?.code || 'PIN_FAILED', error: String(err?.message || err) };
    }
  }

  async function handleWorkspacesUnpin(data = {}) {
    try {
      rebuildWorkspaces();
      const wsId = typeof data?.wsId === 'string' ? data.wsId.trim() : '';
      const rawPath = data?.path || data?.root || '';
      let targetKey = '';
      if (wsId && allowedById.has(wsId)) {
        targetKey = normalizeCompareKey(allowedById.get(wsId).rootDir);
      } else if (rawPath) {
        const norm = normalizeWorkspacePathInput(rawPath, options);
        if (norm) {
          targetKey = normalizeCompareKey(existsSync(norm) ? realpathSync(norm) : norm);
        }
      }
      if (!targetKey) {
        return { ok: false, code: 'INVALID_TARGET', error: '未指定需要移除的常驻工作区' };
      }

      const curSettings = loadSettings().settings;
      const curPinned = Array.isArray(curSettings.pinnedWorkspaces) ? curSettings.pinnedWorkspaces : [];
      const nextPinned = curPinned.filter((p) => {
        try {
          const k = normalizeCompareKey(existsSync(p) ? realpathSync(p) : p);
          return k !== targetKey;
        } catch {
          return normalizeCompareKey(p) !== targetKey;
        }
      });
      const removed = nextPinned.length !== curPinned.length;
      const saved = writeExplorerSettings(
        { pinnedWorkspaces: nextPinned },
        { ...options, settingsPath: getSettingsPath(), updatedBy: String(data?.updatedBy || 'panel') },
      );
      cachedSettings = { path: '', key: '', result: null };
      const { workspaces } = rebuildWorkspaces(saved.settings);
      const { workspaces: enriched, totalChanged, anyGitRepo } = await enrichWorkspacesWithGit(workspaces, false);
      return {
        ok: true,
        removed,
        workspaces: enriched,
        settings: saved.settings,
        isGitRepo: anyGitRepo,
        changedCount: totalChanged,
      };
    } catch (err) {
      return { ok: false, code: err?.code || 'UNPIN_FAILED', error: String(err?.message || err) };
    }
  }

  async function handleWorkspacesPickFolder() {
    const platform = options.platform || process.platform;
    if (typeof options.pickFolderImpl === 'function') {
      try {
        return await options.pickFolderImpl();
      } catch (err) {
        return { ok: false, supported: true, error: String(err?.message || err) };
      }
    }
    if (platform !== 'darwin') {
      return {
        ok: false,
        supported: false,
        error: '当前操作系统不支持原生目录选择器，请手动粘贴目录路径添加',
      };
    }
    return new Promise((resolvePromise) => {
      execFile(
        'osascript',
        ['-e', 'POSIX path of (choose folder with prompt "选择要常驻添加到文件工作台的目录")'],
        { encoding: 'utf8', timeout: 120_000 },
        (err, stdout, stderr) => {
          if (err) {
            const detail = `${err.message || ''} ${stderr || ''}`;
            if (/user canceled|-128|cancelled/i.test(detail)) {
              resolvePromise({ ok: true, supported: true, canceled: true, path: '' });
              return;
            }
            resolvePromise({
              ok: false,
              supported: true,
              error: `无法打开访达目录选择器：${String(stderr || err.message || err).trim()}`,
            });
            return;
          }
          const picked = String(stdout || '').trim().replace(/\/+$/, '') || '/';
          if (isDisallowedWorkspaceRoot(picked, options)) {
            resolvePromise({
              ok: false,
              supported: true,
              code: 'DISALLOWED_ROOT',
              error: '安全拦截：不允许选择系统根目录、用户主目录或 ~/.gemini',
            });
            return;
          }
          resolvePromise({ ok: true, supported: true, canceled: false, path: picked });
        },
      );
    });
  }

  async function handleBootstrap(data = {}) {
    try {
      const explicitRoots = parseRootsParam(data?.roots);
      if (explicitRoots.length > 0) {
        hostRoots = explicitRoots;
        hostSyncedExplicitly = true;
      } else if (!hostSyncedExplicitly && hostRoots.length === 0) {
        const single = data?.root || data?.workspace || '';
        if (single) {
          const norm = normalizeWorkspacePathInput(single, options);
          if (!norm || isDisallowedWorkspaceRoot(norm, options)) {
            return {
              ok: false,
              code: 'DISALLOWED_ROOT',
              error: `安全拦截：受保护系统目录禁止作为工作区初始化 (${single})`,
            };
          }
          if (!existsSync(norm) || !statSync(norm).isDirectory()) {
            return { ok: false, code: 'ROOT_NOT_FOUND', error: `工作区目录不存在: ${single}` };
          }
          hostRoots = [norm];
        }
      }

      const settingsRes = loadSettings();
      const { workspaces, rejected } = rebuildWorkspaces(settingsRes.settings);
      const { workspaces: enriched, totalChanged, anyGitRepo } = await enrichWorkspacesWithGit(
        workspaces,
        Boolean(data?.force),
      );
      const primary = enriched[0] || null;
      const convId = String(data?.conversationId || getDefaultConvId() || '').trim();
      const ann = readAnnotations(convId, options);
      return {
        ok: true,
        version: readPluginVersion(),
        platform: options.platform || process.platform,
        rootDir: primary ? primary.rootDir : '',
        workspaceName: primary ? primary.name : '',
        workspaces: enriched,
        rejectedRoots: rejected,
        conversationId: convId,
        settings: settingsRes.settings,
        settingsPath: settingsRes.settingsPath,
        isGitRepo: anyGitRepo,
        changedCount: totalChanged,
        annotations: ann.items,
      };
    } catch (err) {
      return { ok: false, code: err?.code || 'BOOTSTRAP_FAILED', error: String(err?.message || err) };
    }
  }

  async function handleTree(data = {}) {
    try {
      const ws = resolveAuthorizedWorkspace(data);
      const settings = loadSettings().settings;
      const git = await getGitCached(ws.rootDir, Boolean(data?.force));
      const showIgnored =
        data?.showIgnored !== undefined
          ? (data.showIgnored === true || data.showIgnored === '1' || data.showIgnored === 'true')
          : settings.showIgnoredDirs;
      const depth = Number(data?.depth || 1);
      const res = listDirectoryChildren(ws.rootDir, String(data?.path || ''), {
        ignoredDirs: settings.ignoredDirs,
        showIgnored,
        depth,
        fileStatusMap: git.fileStatusMap,
        dirAggregateMap: settings.collapsedBadgesEnabled ? git.dirAggregateMap : Object.create(null),
      });
      return {
        ok: true,
        wsId: ws.id,
        wsLabel: ws.label,
        source: ws.source,
        ...res,
        isGitRepo: git.isGitRepo,
        totalChanged: git.totalChanged,
      };
    } catch (err) {
      return { ok: false, code: err?.code || 'TREE_FAILED', error: String(err?.message || err) };
    }
  }

  async function handleSearch(data = {}) {
    try {
      const targetWorkspaces = resolveAuthorizedWorkspaceSubset(data);
      const settings = loadSettings().settings;
      const gitSettled = await Promise.allSettled(
        targetWorkspaces.map((ws) => getGitCached(ws.rootDir, false)),
      );
      const gitStatusByRoot = new Map();
      targetWorkspaces.forEach((ws, idx) => {
        const s = gitSettled[idx];
        if (s && s.status === 'fulfilled' && s.value) {
          gitStatusByRoot.set(ws.rootDir, s.value);
        }
      });
      const res = searchMultiWorkspaceFiles(targetWorkspaces, String(data?.q || data?.query || ''), {
        ignoredDirs: settings.ignoredDirs,
        showIgnored: settings.showIgnoredDirs,
        filter: String(data?.filter || 'all'),
        gitStatusByRoot,
      });
      return { ok: true, ...res };
    } catch (err) {
      return { ok: false, code: err?.code || 'SEARCH_FAILED', error: String(err?.message || err) };
    }
  }

  async function handleFileRead(data = {}) {
    try {
      const ws = resolveAuthorizedWorkspace(data);
      const info = readWorkspaceFile(ws.rootDir, String(data?.path || ''));
      return {
        ok: true,
        file: {
          ...info,
          wsId: ws.id,
          wsLabel: ws.label,
          rootDir: ws.rootDir,
          source: ws.source,
        },
      };
    } catch (err) {
      return { ok: false, code: err?.code || 'FILE_READ_FAILED', error: String(err?.message || err) };
    }
  }

  async function handleReveal(data = {}) {
    try {
      const ws = resolveAuthorizedWorkspace(data);
      const res = await revealInFileManager(ws.rootDir, String(data?.path || ''), {
        openDefault: Boolean(data?.openDefault),
        dryRun: Boolean(data?.dryRun),
      });
      return {
        ...res,
        wsId: ws.id,
        wsLabel: ws.label,
        rootDir: ws.rootDir,
      };
    } catch (err) {
      return { ok: false, code: err?.code || 'REVEAL_FAILED', error: String(err?.message || err) };
    }
  }

  async function handleChanges(data = {}) {
    try {
      const targetWorkspaces = resolveAuthorizedWorkspaceSubset(data);
      const convId = String(data?.conversationId || getDefaultConvId() || '').trim();
      const report = await buildMultiWorkspaceChangesReport(targetWorkspaces, convId, {
        ...options,
        collectGitStatus: (dir) => getGitCached(dir, Boolean(data?.force)),
      });
      return { ok: true, ...report };
    } catch (err) {
      return { ok: false, code: err?.code || 'CHANGES_FAILED', error: String(err?.message || err) };
    }
  }

  async function handleDiff(data = {}) {
    try {
      const ws = resolveAuthorizedWorkspace(data);
      const diff = await getFileWordDiff(ws.rootDir, String(data?.path || ''));
      return {
        ok: true,
        diff: {
          ...diff,
          wsId: ws.id,
          wsLabel: ws.label,
          rootDir: ws.rootDir,
          wsSource: ws.source,
        },
      };
    } catch (err) {
      return { ok: false, code: err?.code || 'DIFF_FAILED', error: String(err?.message || err) };
    }
  }

  function handleSettingsGet() {
    const res = loadSettings();
    return { ok: true, ...res, defaults: DEFAULT_EXPLORER_SETTINGS };
  }

  function handleSettingsPost(data = {}) {
    try {
      const res = writeExplorerSettings(data, {
        ...options,
        settingsPath: getSettingsPath(),
        updatedBy: String(data?.updatedBy || 'panel'),
      });
      cachedSettings = { path: '', key: '', result: null };
      rebuildWorkspaces(res.settings);
      return res;
    } catch (err) {
      return { ok: false, error: String(err?.message || err) };
    }
  }

  function handleAnnotationsGet(data = {}) {
    try {
      if (data?.root || data?.workspace || data?.wsId) {
        resolveAuthorizedWorkspace(data);
      }
      const convId = String(data?.conversationId || getDefaultConvId() || 'default').trim();
      return { ok: true, ...readAnnotations(convId, options) };
    } catch (err) {
      return { ok: false, code: err?.code || 'ANNOTATIONS_FAILED', error: String(err?.message || err) };
    }
  }

  function handleAnnotationsPost(data = {}) {
    try {
      const convId = String(data?.conversationId || getDefaultConvId() || 'default').trim();
      const action = String(data?.action || 'replace').trim();
      if (data?.root || data?.workspace || data?.wsId) {
        resolveAuthorizedWorkspace(data);
      }
      const cur = readAnnotations(convId, options);
      let nextItems = cur.items;
      if (action === 'add' && data?.item) {
        const incoming = { ...data.item };
        if (incoming.rootDir || incoming.wsId) {
          const ws = resolveAuthorizedWorkspace({ root: incoming.rootDir, wsId: incoming.wsId });
          incoming.rootDir = ws.rootDir;
          incoming.wsId = ws.id;
          incoming.wsLabel = ws.label;
          incoming.workspaceName = ws.name;
          incoming.source = ws.source;
        }
        nextItems = [...cur.items, incoming];
      } else if (action === 'remove' && data?.id) {
        nextItems = cur.items.filter((it) => it.id !== String(data.id));
      } else if (action === 'clear') {
        nextItems = [];
      } else if (Array.isArray(data?.items)) {
        nextItems = data.items.map((rawItem) => {
          if (rawItem?.rootDir || rawItem?.wsId) {
            const ws = resolveAuthorizedWorkspace({ root: rawItem.rootDir, wsId: rawItem.wsId });
            return {
              ...rawItem,
              rootDir: ws.rootDir,
              wsId: ws.id,
              wsLabel: ws.label,
              workspaceName: ws.name,
              source: ws.source,
            };
          }
          return rawItem;
        });
      }
      const saved = writeAnnotations(convId, nextItems, options);
      return { ok: true, ...saved };
    } catch (err) {
      return { ok: false, code: err?.code || 'ANNOTATIONS_FAILED', error: String(err?.message || err) };
    }
  }

  return {
    handleBootstrap,
    handleWorkspacesSync,
    handleWorkspacesPin,
    handleWorkspacesUnpin,
    handleWorkspacesPickFolder,
    handleTree,
    handleSearch,
    handleFileRead,
    handleReveal,
    handleChanges,
    handleDiff,
    handleSettingsGet,
    handleSettingsPost,
    handleAnnotationsGet,
    handleAnnotationsPost,
  };
}

function installHotReloadWatcher() {
  const watched = [
    fileURLToPath(import.meta.url),
    join(__dirname, '..', '..', 'lib', 'settings.mjs'),
    join(__dirname, '..', '..', 'lib', 'workspace_service.mjs'),
  ];
  const mtimes = new Map(watched.map((p) => [p, (() => { try { return statSync(p).mtimeMs; } catch { return 0; } })()]));
  let triggered = false;
  const check = (fp) => {
    if (triggered) return;
    let cur = 0;
    try { cur = statSync(fp).mtimeMs; } catch { return; }
    if (cur && mtimes.get(fp) && cur !== mtimes.get(fp)) {
      triggered = true;
      process.exit(0);
    }
  };
  let allOk = true;
  for (const fp of watched) {
    try {
      const w = watch(fp, { persistent: false }, () => check(fp));
      w.on('error', () => { try { w.close(); } catch {} });
    } catch {
      allOk = false;
    }
  }
  if (!allOk) {
    const t = setInterval(() => watched.forEach(check), HOT_RELOAD_POLL_MS);
    t.unref();
  }
}

async function startSidecar() {
  const { SidecarApp, Response } = await import('sidecar_sdk');
  const app = new SidecarApp();
  const handlers = createHandlers({
    getDefaultWorkspace: () =>
      app.config?.workspaceRoot ||
      app.config?.workspacePath ||
      process.env.AGY_WORKSPACE_ROOT ||
      process.cwd(),
    getDefaultConvId: () => app.config?.conversationId || '',
  });

  installHotReloadWatcher();
  const indexHtmlPath = join(__dirname, 'index.html');
  const renderIndex = () => readStaticCached(indexHtmlPath);
  app.page('/', renderIndex);
  app.page('/sidebar', renderIndex);

  for (const [route, [fileName, contentType]] of Object.entries(STATIC_ASSETS)) {
    const fp = join(__dirname, fileName);
    app.api(route, () => new Response(readStaticCached(fp), { contentType }), 'GET');
  }

  app.api('/api/bootstrap', (d) => handlers.handleBootstrap(d), 'GET');
  app.api('/api/workspaces/sync', (d) => handlers.handleWorkspacesSync(d), 'POST');
  app.api('/api/workspaces/pin', (d) => handlers.handleWorkspacesPin(d), 'POST');
  app.api('/api/workspaces/unpin', (d) => handlers.handleWorkspacesUnpin(d), 'POST');
  app.api('/api/workspaces/pick-folder', () => handlers.handleWorkspacesPickFolder(), 'POST');
  app.api('/api/tree', (d) => handlers.handleTree(d), 'GET');
  app.api('/api/search', (d) => handlers.handleSearch(d), 'GET');
  app.api('/api/file', (d) => handlers.handleFileRead(d), 'GET');
  app.api('/api/reveal', (d) => handlers.handleReveal(d), 'POST');
  app.api('/api/changes', (d) => handlers.handleChanges(d), 'GET');
  app.api('/api/diff', (d) => handlers.handleDiff(d), 'GET');
  app.api('/api/settings', () => handlers.handleSettingsGet(), 'GET');
  app.api('/api/settings', (d) => handlers.handleSettingsPost(d), 'POST');
  app.api('/api/annotations', (d) => handlers.handleAnnotationsGet(d), 'GET');
  app.api('/api/annotations', (d) => handlers.handleAnnotationsPost(d), 'POST');

  app.run();
}

/**
 * 独立本地 HTTP 预览模式（用于非 Sidecar 宿主的浏览器实测与 UI 质检）
 */
export function startStandalonePreviewServer({ port = 0, host = '127.0.0.1', workspaceRoot = process.cwd() } = {}) {
  const handlers = createHandlers({
    getDefaultWorkspace: () => workspaceRoot,
  });
  const indexHtmlPath = join(__dirname, 'index.html');

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${host}`);
    const pathname = reqUrl.pathname;

    const sendJson = (obj, code = 200) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(obj));
    };

    if (req.method === 'GET' && (pathname === '/' || pathname === '/sidebar')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(readStaticCached(indexHtmlPath));
      return;
    }

    if (req.method === 'GET' && pathname === '/preload.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('/* Workspace Explorer standalone preview stub (no host sidecar preload) */\n');
      return;
    }

    if (req.method === 'GET' && pathname === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === 'GET' && STATIC_ASSETS[pathname]) {
      const [fileName, contentType] = STATIC_ASSETS[pathname];
      res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-store' });
      res.end(readStaticCached(join(__dirname, fileName)));
      return;
    }

    let body = {};
    if (req.method === 'POST') {
      const chunks = [];
      for await (const ch of req) chunks.push(ch);
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      } catch {
        body = {};
      }
    }
    const params = Object.fromEntries(reqUrl.searchParams.entries());
    const data = req.method === 'POST' ? { ...params, ...body } : params;

    if (pathname === '/api/bootstrap' && req.method === 'GET') return sendJson(await handlers.handleBootstrap(data));
    if (pathname === '/api/workspaces/sync' && req.method === 'POST') return sendJson(await handlers.handleWorkspacesSync(data));
    if (pathname === '/api/workspaces/pin' && req.method === 'POST') return sendJson(await handlers.handleWorkspacesPin(data));
    if (pathname === '/api/workspaces/unpin' && req.method === 'POST') return sendJson(await handlers.handleWorkspacesUnpin(data));
    if (pathname === '/api/workspaces/pick-folder' && req.method === 'POST') return sendJson(await handlers.handleWorkspacesPickFolder());
    if (pathname === '/api/tree' && req.method === 'GET') return sendJson(await handlers.handleTree(data));
    if (pathname === '/api/search' && req.method === 'GET') return sendJson(await handlers.handleSearch(data));
    if (pathname === '/api/file' && req.method === 'GET') return sendJson(await handlers.handleFileRead(data));
    if (pathname === '/api/reveal' && req.method === 'POST') return sendJson(await handlers.handleReveal(data));
    if (pathname === '/api/changes' && req.method === 'GET') return sendJson(await handlers.handleChanges(data));
    if (pathname === '/api/diff' && req.method === 'GET') return sendJson(await handlers.handleDiff(data));
    if (pathname === '/api/settings' && req.method === 'GET') return sendJson(handlers.handleSettingsGet());
    if (pathname === '/api/settings' && req.method === 'POST') return sendJson(handlers.handleSettingsPost(data));
    if (pathname === '/api/annotations' && req.method === 'GET') return sendJson(handlers.handleAnnotationsGet(data));
    if (pathname === '/api/annotations' && req.method === 'POST') return sendJson(handlers.handleAnnotationsPost(data));

    sendJson({ ok: false, error: 'Not Found' }, 404);
  });

  return new Promise((resolvePromise, rejectPromise) => {
    server.on('error', rejectPromise);
    server.listen(port, host, () => {
      const addr = server.address();
      resolvePromise({
        server,
        port: addr.port,
        url: `http://${host}:${addr.port}`,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

const isEntry =
  process.env.WORKSPACE_EXPLORER_TEST_NO_START !== '1' &&
  process.argv[1] &&
  resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();

if (isEntry) {
  if (process.argv.includes('--standalone')) {
    const portArgIdx = process.argv.indexOf('--port');
    const wsArgIdx = process.argv.indexOf('--workspace');
    const port = portArgIdx >= 0 ? Number(process.argv[portArgIdx + 1] || 0) : 0;
    const workspaceRoot = wsArgIdx >= 0 ? process.argv[wsArgIdx + 1] : process.cwd();
    startStandalonePreviewServer({ port, workspaceRoot }).then((srv) => {
      process.stdout.write(`[workspace-explorer] standalone preview listening on ${srv.url}\n`);
    });
  } else {
    startSidecar().catch((err) => {
      process.stderr.write(`[workspace-explorer] 启动失败: ${err?.stack || err}\n`);
      process.exit(1);
    });
  }
}

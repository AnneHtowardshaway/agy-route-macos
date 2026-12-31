/**
 * Workspace Explorer（文件工作台）双向持久化设置模块
 *
 * 与 AGY Studio 管理台共用同一份 JSON 设置文件：
 *   <USER_HOME>/.gemini/antigravity/plugin_data/workspace-explorer/settings.json
 * 支持实时双向同步、严格字段归一化与跨版本自动继承。
 */

import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SETTINGS_SCHEMA_VERSION = 1;
export const MAX_PINNED_WORKSPACES = 12;

export const THEME_VARIANTS = Object.freeze([
  'follow-host',
  'onyx-dark',
  'smoked-glass',
  'midnight-sapphire',
  'clean-light',
]);

export const DOUBLE_CLICK_ACTIONS = Object.freeze(['finder', 'preview']);
export const COPY_FORMATS = Object.freeze(['relative', 'absolute', 'mention']);
export const TREE_DENSITIES = Object.freeze(['comfortable', 'compact']);

export const DEFAULT_IGNORED_DIRS = Object.freeze([
  '.git',
  'node_modules',
  'dist',
  '.DS_Store',
  '__pycache__',
  '.next',
  '.nuxt',
  'target',
  'build',
]);

export const DEFAULT_EXPLORER_SETTINGS = Object.freeze({
  schemaVersion: SETTINGS_SCHEMA_VERSION,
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
  ignoredDirs: [...DEFAULT_IGNORED_DIRS],
  density: 'comfortable',
  markdownFontSize: 14,
  codeWrapLines: false,
  updatedAt: 0,
  updatedBy: 'default',
});

export function normalizeThemeVariant(raw, fallback = 'follow-host') {
  const s = String(raw || '').trim().toLowerCase();
  if (THEME_VARIANTS.includes(s)) return s;
  if (s === 'follow' || s === 'host' || s === 'system' || s === 'auto' || s === 'native' || s === 'antigravity') {
    return 'follow-host';
  }
  if (s === 'dark' || s === 'onyx' || s === 'obsidian') return 'onyx-dark';
  if (s === 'smoked' || s === 'glass' || s === 'hud') return 'smoked-glass';
  if (s === 'sapphire' || s === 'midnight' || s === 't2') return 'midnight-sapphire';
  if (s === 'light' || s === 'clean' || s === 'pewter' || s === 'porcelain') return 'clean-light';
  return THEME_VARIANTS.includes(fallback) ? fallback : 'follow-host';
}

export function normalizeWorkspacePathInput(rawPath, options = {}) {
  let str = String(rawPath || '').trim();
  if (!str) return '';
  if (/^file:\/\//i.test(str)) {
    if (/^file:\/\/(?:localhost)?\/*$/i.test(str)) return '';
    try {
      str = fileURLToPath(str);
    } catch {
      try {
        str = decodeURIComponent(str.replace(/^file:\/\/(?:localhost)?/i, ''));
      } catch {
        str = str.replace(/^file:\/\/(?:localhost)?/i, '');
      }
    }
  }
  const homeDir = path.resolve(String(options.homeDir || options.userHome || os.homedir()));
  if (str === '~') {
    str = homeDir;
  } else if (str.startsWith('~/') || str.startsWith('~\\')) {
    str = path.join(homeDir, str.slice(2));
  }
  if (!path.isAbsolute(str)) return '';
  const resolved = path.resolve(str);
  return resolved;
}

function isSameOrInsideDir(parentDir, targetPath) {
  const rel = path.relative(parentDir, targetPath);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function isFilesystemRootPath(absPath) {
  if (!absPath) return true;
  const parsed = path.parse(absPath);
  if (parsed.root === absPath) return true;
  if (/^[\\/]+$/.test(absPath)) return true;
  if (/^[A-Za-z]:[\\/]?$/.test(absPath)) return true;
  return false;
}

/**
 * 判定路径是否属于高危系统根目录：
 * - 文件系统根目录（/ 或盘符根）
 * - 用户主目录（$HOME）本身
 * - ~/.gemini 及其任意子目录（防止内部状态与配置越权挂载）
 */
export function isDisallowedWorkspaceRoot(rawPath, options = {}) {
  const abs = normalizeWorkspacePathInput(rawPath, options);
  if (!abs) return true;

  const homeDir = path.resolve(String(options.homeDir || options.userHome || os.homedir()));
  const geminiDir = path.join(homeDir, '.gemini');

  const checkSingle = (candidate) => {
    if (!candidate || isFilesystemRootPath(candidate)) return true;
    const normCand = path.resolve(candidate);
    if (normCand === homeDir) return true;
    if (isSameOrInsideDir(geminiDir, normCand)) return true;
    return false;
  };

  if (checkSingle(abs)) return true;

  // 若目录已存在，继续检查 realpath 防止通过符号链接绕过高危根限制
  try {
    if (existsSync(abs)) {
      const realAbs = realpathSync(abs);
      const realHome = existsSync(homeDir) ? realpathSync(homeDir) : homeDir;
      const realGemini = existsSync(geminiDir) ? realpathSync(geminiDir) : path.join(realHome, '.gemini');
      if (isFilesystemRootPath(realAbs)) return true;
      if (realAbs === realHome) return true;
      if (isSameOrInsideDir(realGemini, realAbs)) return true;
    }
  } catch {
    return true;
  }

  return false;
}

export function normalizePinnedWorkspaces(raw, options = {}) {
  let list = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string') {
    list = raw.split(/[\r\n]+/);
  } else {
    return [];
  }

  const out = [];
  const seen = new Set();
  for (const item of list) {
    const abs = normalizeWorkspacePathInput(item, options);
    if (!abs) continue;
    if (isDisallowedWorkspaceRoot(abs, options)) continue;
    let key = abs.replace(/\\/g, '/');
    try {
      if (existsSync(abs)) {
        key = realpathSync(abs).replace(/\\/g, '/');
      }
    } catch {
      // 保留规范化路径作为去重键
    }
    const compareKey = process.platform === 'win32' ? key.toLowerCase() : key;
    if (seen.has(compareKey)) continue;
    seen.add(compareKey);
    out.push(abs);
    if (out.length >= MAX_PINNED_WORKSPACES) break;
  }
  return out;
}

export function normalizeIgnoredDirs(raw) {
  if (typeof raw === 'string') {
    const items = raw
      .split(/[\n,;]+/)
      .map((x) => x.trim())
      .filter((x) => x.length > 0 && !x.includes('/') && !x.includes('\\') && x !== '..');
    return items.length > 0 ? Array.from(new Set(items)).slice(0, 64) : [...DEFAULT_IGNORED_DIRS];
  }
  if (Array.isArray(raw)) {
    const items = raw
      .map((x) => String(x || '').trim())
      .filter((x) => x.length > 0 && !x.includes('/') && !x.includes('\\') && x !== '..');
    return items.length > 0 ? Array.from(new Set(items)).slice(0, 64) : [...DEFAULT_IGNORED_DIRS];
  }
  return [...DEFAULT_IGNORED_DIRS];
}

function toBool(val, fallback) {
  if (typeof val === 'boolean') return val;
  if (val === 'true' || val === 1 || val === '1') return true;
  if (val === 'false' || val === 0 || val === '0') return false;
  return Boolean(fallback);
}

export function normalizeExplorerSettings(raw = {}, base = DEFAULT_EXPLORER_SETTINGS, options = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const prev = base && typeof base === 'object' ? base : DEFAULT_EXPLORER_SETTINGS;
  const rawFont = Number(src.markdownFontSize ?? prev.markdownFontSize ?? 14);
  const safeFont = Number.isFinite(rawFont) ? Math.min(20, Math.max(12, Math.round(rawFont))) : 14;
  const dbl = String(src.doubleClickAction ?? prev.doubleClickAction ?? 'finder').trim().toLowerCase();
  const fmt = String(src.defaultCopyFormat ?? prev.defaultCopyFormat ?? 'relative').trim().toLowerCase();
  const den = String(src.density ?? prev.density ?? 'comfortable').trim().toLowerCase();

  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    enabled: toBool(src.enabled, prev.enabled ?? true),
    themeVariant: normalizeThemeVariant(src.themeVariant ?? prev.themeVariant, 'follow-host'),
    pinnedWorkspaces:
      src.pinnedWorkspaces !== undefined
        ? normalizePinnedWorkspaces(src.pinnedWorkspaces, options)
        : normalizePinnedWorkspaces(prev.pinnedWorkspaces, options),
    openInHostTab: toBool(src.openInHostTab, prev.openInHostTab ?? true),
    doubleClickAction: DOUBLE_CLICK_ACTIONS.includes(dbl) ? dbl : 'finder',
    defaultCopyFormat: COPY_FORMATS.includes(fmt) ? fmt : 'relative',
    selectionPopoverEnabled: toBool(src.selectionPopoverEnabled, prev.selectionPopoverEnabled ?? true),
    changesDiffEnabled: toBool(src.changesDiffEnabled, prev.changesDiffEnabled ?? true),
    collapsedBadgesEnabled: toBool(src.collapsedBadgesEnabled, prev.collapsedBadgesEnabled ?? true),
    showIgnoredDirs: toBool(src.showIgnoredDirs, prev.showIgnoredDirs ?? false),
    ignoredDirs:
      src.ignoredDirs !== undefined
        ? normalizeIgnoredDirs(src.ignoredDirs)
        : normalizeIgnoredDirs(prev.ignoredDirs),
    density: TREE_DENSITIES.includes(den) ? den : 'comfortable',
    markdownFontSize: safeFont,
    codeWrapLines: toBool(src.codeWrapLines, prev.codeWrapLines ?? false),
    updatedAt: Number.isFinite(Number(src.updatedAt))
      ? Number(src.updatedAt)
      : Number(prev.updatedAt || 0),
    updatedBy: typeof src.updatedBy === 'string' && src.updatedBy.trim()
      ? src.updatedBy.trim()
      : String(prev.updatedBy || 'default'),
  };
}

export function resolveExplorerDataDir(options = {}) {
  const env = options.env || process.env;
  if (options.dataDir && String(options.dataDir).trim()) {
    return path.resolve(String(options.dataDir).trim());
  }
  if (env && env.AGY_WORKSPACE_EXPLORER_DATA_DIR && String(env.AGY_WORKSPACE_EXPLORER_DATA_DIR).trim()) {
    return path.resolve(String(env.AGY_WORKSPACE_EXPLORER_DATA_DIR).trim());
  }
  const explicitHome =
    (options.userHome && String(options.userHome).trim()) ||
    (options.homeDir && String(options.homeDir).trim()) ||
    '';
  const appDataDir =
    (options.appDataDir && String(options.appDataDir).trim()) ||
    (explicitHome ? path.join(explicitHome, '.gemini', 'antigravity') : '') ||
    (env && env.ANTIGRAVITY_APP_DATA_DIR && String(env.ANTIGRAVITY_APP_DATA_DIR).trim()) ||
    path.join(os.homedir(), '.gemini', 'antigravity');
  return path.join(path.resolve(String(appDataDir)), 'plugin_data', 'workspace-explorer');
}

export function resolveExplorerSettingsPath(options = {}) {
  if (options.settingsPath && String(options.settingsPath).trim()) {
    return path.resolve(String(options.settingsPath).trim());
  }
  if (options.settingsFile && String(options.settingsFile).trim()) {
    return path.resolve(String(options.settingsFile).trim());
  }
  return path.join(resolveExplorerDataDir(options), 'settings.json');
}

export function statExplorerSettings(filePath) {
  try {
    const st = statSync(filePath);
    return { exists: true, mtimeMs: st.mtimeMs, size: st.size };
  } catch {
    return { exists: false, mtimeMs: 0, size: 0 };
  }
}

export function readExplorerSettings(filePathOrOptions = {}) {
  const opts = typeof filePathOrOptions === 'object' && filePathOrOptions ? filePathOrOptions : {};
  const filePath =
    typeof filePathOrOptions === 'string'
      ? filePathOrOptions
      : resolveExplorerSettingsPath(filePathOrOptions);
  if (!existsSync(filePath)) {
    return {
      exists: false,
      settingsPath: filePath,
      settings: normalizeExplorerSettings(DEFAULT_EXPLORER_SETTINGS, DEFAULT_EXPLORER_SETTINGS, opts),
    };
  }
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    return {
      exists: true,
      settingsPath: filePath,
      settings: normalizeExplorerSettings(parsed, DEFAULT_EXPLORER_SETTINGS, opts),
    };
  } catch {
    return {
      exists: false,
      settingsPath: filePath,
      settings: normalizeExplorerSettings(DEFAULT_EXPLORER_SETTINGS, DEFAULT_EXPLORER_SETTINGS, opts),
    };
  }
}

export function writeExplorerSettings(patch = {}, options = {}) {
  const opts = typeof options === 'object' && options ? options : {};
  const filePath =
    typeof options === 'string'
      ? options
      : resolveExplorerSettingsPath(options);
  const mode = opts.mode || 'merge';
  const current = readExplorerSettings({ ...opts, settingsPath: filePath });
  const incomingUpdatedAt = Number(patch?.updatedAt || 0);
  if (
    mode === 'if-newer' &&
    current.exists &&
    current.settings.updatedAt > 0 &&
    incomingUpdatedAt > 0 &&
    incomingUpdatedAt <= current.settings.updatedAt
  ) {
    return {
      ok: true,
      skipped: true,
      settingsPath: filePath,
      settings: current.settings,
    };
  }

  const base = mode === 'replace' ? DEFAULT_EXPLORER_SETTINGS : current.settings;
  const merged = normalizeExplorerSettings(
    {
      ...patch,
      updatedAt: incomingUpdatedAt > 0 ? incomingUpdatedAt : Date.now(),
      updatedBy:
        (typeof patch?.updatedBy === 'string' && patch.updatedBy.trim()) ||
        opts.updatedBy ||
        'studio',
    },
    base,
    opts,
  );

  mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmpPath, `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
  renameSync(tmpPath, filePath);

  return {
    ok: true,
    skipped: false,
    settingsPath: filePath,
    settings: merged,
  };
}

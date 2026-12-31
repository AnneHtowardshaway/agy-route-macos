/**
 * Workspace Explorer 核心工作区服务引擎 (lib/workspace_service.mjs)
 *
 * 能力边界与安全护栏：
 * 1. 所有路径操作均执行工作区根目录边界校验 + realpath 符号链接越界拦截 + 系统受保护状态文件拒访；
 * 2. Finder 定位与默认应用打开均通过 execFile 参数数组调用，绝不拼接 shell 命令；
 * 3. 对话产出与变更溯源 100% 只读解析 transcript.jsonl 与本地 Git 状态，内置离线行级/词级 Diff 算法；
 * 4. 待发批注篮按 conversationId 隔离持久化于 plugin_data/workspace-explorer/annotations/。
 */

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  DEFAULT_IGNORED_DIRS,
  isDisallowedWorkspaceRoot,
  normalizeWorkspacePathInput,
  resolveExplorerDataDir,
} from './settings.mjs';

const MAX_READ_BYTES = 512 * 1024;
const MAX_DIFF_LINES = 600;
const MAX_SEARCH_FILES = 6000;
const MAX_SEARCH_RESULTS = 120;
const MAX_TREE_DEPTH_ALL = 6;
const MAX_ANNOTATIONS = 64;
const VALID_CONV_RE = /^[0-9a-z_-]{6,80}$/i;

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.icns', '.bmp', '.pdf',
  '.zip', '.tar', '.gz', '.bz2', '.xz', '.7z', '.rar', '.asar', '.dmg', '.pkg',
  '.woff', '.woff2', '.ttf', '.otf', '.eot', '.mp3', '.mp4', '.mov', '.avi',
  '.wav', '.flac', '.exe', '.dll', '.dylib', '.so', '.node', '.o', '.a',
  '.db', '.sqlite', '.sqlite3', '.pb', '.pbtxt',
]);

const LANGUAGE_BY_EXT = Object.freeze({
  '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript', '.jsx': 'jsx',
  '.ts': 'typescript', '.mts': 'typescript', '.cts': 'typescript', '.tsx': 'tsx',
  '.css': 'css', '.scss': 'scss', '.less': 'less',
  '.html': 'html', '.htm': 'html', '.svg': 'xml', '.xml': 'xml',
  '.json': 'json', '.jsonc': 'json',
  '.md': 'markdown', '.markdown': 'markdown', '.mdx': 'markdown',
  '.sh': 'bash', '.bash': 'bash', '.zsh': 'bash', '.command': 'bash',
  '.py': 'python', '.rs': 'rust', '.go': 'go', '.java': 'java',
  '.yaml': 'yaml', '.yml': 'yaml', '.toml': 'toml', '.sql': 'sql',
  '.txt': 'plaintext', '.log': 'plaintext', '.env': 'plaintext',
});

export function isForbiddenSystemFile(targetPath) {
  const norm = String(targetPath || '').replace(/\\/g, '/').toLowerCase();
  const segments = norm.split('/').filter(Boolean);
  for (const seg of segments) {
    if (
      seg === 'config.json' ||
      /\.(db|pb|pbtxt|sqlite|sqlite3)(-wal|-shm)?$/i.test(seg)
    ) {
      return true;
    }
  }
  return false;
}

export function normalizePosixRel(relPath) {
  return String(relPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
}

export function detectFileLanguage(filePath) {
  const base = path.basename(String(filePath || '')).toLowerCase();
  if (base === 'dockerfile') return 'bash';
  if (base === 'makefile') return 'bash';
  const ext = path.extname(base).toLowerCase();
  return LANGUAGE_BY_EXT[ext] || 'plaintext';
}

export function isMarkdownFile(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  return ext === '.md' || ext === '.markdown' || ext === '.mdx';
}

function normalizeFsRoot(rawRoot) {
  const s = String(rawRoot || '').trim();
  if (!s) return '';
  if (/^file:\/\//i.test(s)) {
    try {
      return fileURLToPath(s);
    } catch {
      return s.replace(/^file:\/\//i, '');
    }
  }
  return s;
}

/**
 * 为规范化后的工作区真实根目录生成确定性短 ID（跨会话/刷新保持稳定）
 */
export function createWorkspaceId(realRoot) {
  const norm = String(realRoot || '').replace(/\\/g, '/').replace(/\/+$/, '') || '/';
  const key = process.platform === 'win32' ? norm.toLowerCase() : norm;
  const hash = createHash('sha1').update(key).digest('hex').slice(0, 10);
  return `ws_${hash}`;
}

/**
 * 为多个工作区生成消歧后的短显示名：
 * - 基目录名唯一时直接使用 basename（如 "repoA"）；
 * - 基目录名重复时自动向上逐级补全父目录段（如 "team-a/app" vs "team-b/app"）。
 */
export function assignUniqueWorkspaceLabels(descriptors = []) {
  const items = descriptors.map((d) => {
    const segs = String(d.rootDir || '').replace(/\\/g, '/').split('/').filter(Boolean);
    const name = segs[segs.length - 1] || d.rootDir || 'workspace';
    return { ...d, name, _segs: segs, _depth: 1 };
  });

  const maxDepth = Math.max(1, ...items.map((it) => it._segs.length));
  for (let round = 0; round < maxDepth; round += 1) {
    const counts = new Map();
    for (const it of items) {
      const label = it._segs.slice(-it._depth).join('/') || it.name;
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    let hasDup = false;
    for (const it of items) {
      const label = it._segs.slice(-it._depth).join('/') || it.name;
      if ((counts.get(label) || 0) > 1 && it._depth < it._segs.length) {
        it._depth += 1;
        hasDup = true;
      }
    }
    if (!hasDup) break;
  }

  return items.map((it) => {
    const label = it._segs.slice(-it._depth).join('/') || it.name;
    const { _segs, _depth, ...clean } = it;
    return { ...clean, label };
  });
}

/**
 * 合并宿主工作区与常驻工作区，校验存在性、目录类型与高危根目录拦截，去重并生成消歧标签
 */
export function resolveWorkspaceDescriptors(hostRoots = [], pinnedRoots = [], options = {}) {
  const rejected = [];
  const byRealRoot = new Map();
  const ordered = [];

  const registerOne = (raw, source) => {
    const normalized = normalizeWorkspacePathInput(raw, options);
    if (!normalized) {
      if (raw !== undefined && raw !== null && String(raw).trim()) {
        rejected.push({ raw: String(raw), reason: 'invalid-path' });
      }
      return;
    }
    if (isDisallowedWorkspaceRoot(normalized, options)) {
      rejected.push({ raw: String(raw), reason: 'disallowed-system-root' });
      return;
    }
    if (!existsSync(normalized)) {
      rejected.push({ raw: String(raw), reason: 'not-found' });
      return;
    }
    let realRoot = '';
    try {
      const st = statSync(normalized);
      if (!st.isDirectory()) {
        rejected.push({ raw: String(raw), reason: 'not-directory' });
        return;
      }
      realRoot = realpathSync(normalized);
    } catch {
      rejected.push({ raw: String(raw), reason: 'inaccessible' });
      return;
    }
    if (isDisallowedWorkspaceRoot(realRoot, options)) {
      rejected.push({ raw: String(raw), reason: 'disallowed-system-root' });
      return;
    }

    const dedupKey = process.platform === 'win32' ? realRoot.toLowerCase() : realRoot;
    const existing = byRealRoot.get(dedupKey);
    if (existing) {
      if (source === 'pinned') existing.isPinned = true;
      if (source === 'host') existing.source = 'host';
      return;
    }

    let uri = '';
    try {
      uri = pathToFileURL(realRoot).href;
    } catch {
      uri = `file://${realRoot.replace(/\\/g, '/')}`;
    }

    const desc = {
      id: createWorkspaceId(realRoot),
      rootDir: realRoot,
      uri,
      name: path.basename(realRoot) || realRoot,
      label: path.basename(realRoot) || realRoot,
      source,
      isPinned: source === 'pinned',
    };
    byRealRoot.set(dedupKey, desc);
    ordered.push(desc);
  };

  for (const r of Array.isArray(hostRoots) ? hostRoots : []) {
    registerOne(r, 'host');
  }
  for (const r of Array.isArray(pinnedRoots) ? pinnedRoots : []) {
    registerOne(r, 'pinned');
  }

  return {
    workspaces: assignUniqueWorkspaceLabels(ordered),
    rejected,
  };
}

export function resolveSafeWorkspacePath(rootDir, relOrAbsPath = '') {
  const cleanRoot = normalizeFsRoot(rootDir);
  if (!cleanRoot || !existsSync(cleanRoot)) {
    throw new Error('工作区根目录不存在或不可访问');
  }
  const realRoot = realpathSync(path.resolve(cleanRoot));
  const rawInput = String(relOrAbsPath || '').trim();
  const candidate = rawInput
    ? (path.isAbsolute(rawInput) ? path.resolve(rawInput) : path.resolve(realRoot, rawInput))
    : realRoot;

  const relCheck = path.relative(realRoot, candidate);
  if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
    throw new Error('路径越出当前工作区边界，已拦截');
  }

  let resolved = candidate;
  if (existsSync(candidate)) {
    resolved = realpathSync(candidate);
    const realRel = path.relative(realRoot, resolved);
    if (realRel.startsWith('..') || path.isAbsolute(realRel)) {
      throw new Error('符号链接目标越出当前工作区边界，已拦截');
    }
  }

  if (isForbiddenSystemFile(resolved)) {
    throw new Error('系统受保护内部状态文件禁止访问');
  }

  return {
    realRoot,
    absPath: resolved,
    relPath: normalizePosixRel(path.relative(realRoot, resolved)),
  };
}

function execFileAsync(bin, args, opts = {}) {
  return new Promise((resolvePromise) => {
    execFile(bin, args, { encoding: 'utf8', timeout: 5000, maxBuffer: 4 * 1024 * 1024, ...opts }, (err, stdout, stderr) => {
      resolvePromise({
        ok: !err,
        code: err ? (err.code ?? 1) : 0,
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
        error: err ? String(err.message || err) : '',
      });
    });
  });
}

/**
 * 采集工作区 Git 变更状态，生成：
 * - fileStatusMap: { relPath -> 'M' | 'A' | 'D' | '?' }
 * - dirAggregateMap: { dirRelPath -> { m, a, d, total } }
 */
export async function collectGitStatusMaps(rootDir) {
  const fileStatusMap = Object.create(null);
  const dirAggregateMap = Object.create(null);
  if (!rootDir || !existsSync(rootDir)) {
    return { isGitRepo: false, fileStatusMap, dirAggregateMap, totalChanged: 0 };
  }

  const res = await execFileAsync('git', ['status', '--porcelain=v1', '-uall'], {
    cwd: rootDir,
    timeout: 4000,
  });
  if (!res.ok) {
    return { isGitRepo: false, fileStatusMap, dirAggregateMap, totalChanged: 0 };
  }

  let totalChanged = 0;
  const lines = res.stdout.split(/\r?\n/).filter(Boolean);
  for (const line of lines) {
    if (line.length < 4) continue;
    const xy = line.slice(0, 2);
    let rawFile = line.slice(3).trim();
    if (rawFile.includes(' -> ')) {
      rawFile = rawFile.split(' -> ').pop().trim();
    }
    if (rawFile.startsWith('"') && rawFile.endsWith('"')) {
      rawFile = rawFile.slice(1, -1);
    }
    const rel = normalizePosixRel(rawFile);
    if (!rel) continue;

    let badge = 'M';
    if (xy === '??' || xy.includes('A')) badge = 'A';
    else if (xy.includes('D')) badge = 'D';
    else badge = 'M';

    fileStatusMap[rel] = badge;
    totalChanged += 1;

    const parts = rel.split('/');
    for (let i = 1; i < parts.length; i += 1) {
      const dirKey = parts.slice(0, i).join('/');
      if (!dirAggregateMap[dirKey]) {
        dirAggregateMap[dirKey] = { m: 0, a: 0, d: 0, total: 0 };
      }
      if (badge === 'A') dirAggregateMap[dirKey].a += 1;
      else if (badge === 'D') dirAggregateMap[dirKey].d += 1;
      else dirAggregateMap[dirKey].m += 1;
      dirAggregateMap[dirKey].total += 1;
    }
  }

  return { isGitRepo: true, fileStatusMap, dirAggregateMap, totalChanged };
}

/**
 * 列出单个目录的直接子节点（懒加载模式）或浅层展开树
 */
export function listDirectoryChildren(rootDir, relDir = '', options = {}) {
  const { realRoot, absPath, relPath: normDir } = resolveSafeWorkspacePath(rootDir, relDir);
  const ignoredSet = new Set(Array.isArray(options.ignoredDirs) ? options.ignoredDirs : DEFAULT_IGNORED_DIRS);
  const showIgnored = Boolean(options.showIgnored);
  const fileStatusMap = options.fileStatusMap || Object.create(null);
  const dirAggregateMap = options.dirAggregateMap || Object.create(null);
  const maxDepth = Math.max(1, Math.min(MAX_TREE_DEPTH_ALL, Number(options.depth || 1)));
  const visitedRealDirs = new Set();

  function isWithinRootAndAllowed(realTarget) {
    if (!realTarget) return false;
    const relCheck = path.relative(realRoot, realTarget);
    if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) return false;
    if (isForbiddenSystemFile(realTarget)) return false;
    return true;
  }

  function walk(curAbs, curRel, curDepth) {
    let realCur = curAbs;
    try {
      realCur = realpathSync(curAbs);
    } catch {
      return [];
    }
    if (!isWithinRootAndAllowed(realCur)) return [];
    if (visitedRealDirs.has(realCur)) return [];
    visitedRealDirs.add(realCur);

    let entries = [];
    try {
      entries = readdirSync(curAbs, { withFileTypes: true });
    } catch {
      return [];
    }

    const dirs = [];
    const files = [];

    for (const entry of entries) {
      const name = entry.name;
      const isIgnored = ignoredSet.has(name);
      if (isIgnored && !showIgnored) continue;
      if (isForbiddenSystemFile(name)) continue;

      const childAbs = path.join(curAbs, name);
      const childRel = curRel ? `${curRel}/${name}` : name;
      let isDir = entry.isDirectory();
      let isSymlink = entry.isSymbolicLink();
      let size = 0;
      let mtimeMs = 0;
      let realChild = '';

      try {
        // 先校验真实路径仍在当前工作区边界内且非受保护内部状态文件，严防符号链接越界枚举外部目录
        realChild = realpathSync(childAbs);
        if (!isWithinRootAndAllowed(realChild)) continue;
        const st = statSync(realChild);
        isDir = st.isDirectory();
        size = st.size;
        mtimeMs = Math.floor(st.mtimeMs);
      } catch {
        continue;
      }

      if (isDir) {
        const agg = dirAggregateMap[childRel] || null;
        let childCount = 0;
        let children = null;
        if (!isIgnored) {
          try {
            childCount = readdirSync(realChild).length;
          } catch {
            childCount = 0;
          }
          if (curDepth < maxDepth) {
            children = walk(realChild, childRel, curDepth + 1);
          }
        }
        dirs.push({
          name,
          relPath: childRel,
          kind: 'dir',
          ignored: isIgnored,
          isSymlink,
          childCount,
          gitAggregate: agg,
          children,
        });
      } else {
        const ext = path.extname(name).toLowerCase();
        files.push({
          name,
          relPath: childRel,
          kind: 'file',
          ext,
          language: detectFileLanguage(name),
          ignored: isIgnored,
          isSymlink,
          size,
          mtimeMs,
          gitStatus: fileStatusMap[childRel] || '',
        });
      }
    }

    const byName = (a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' });
    dirs.sort(byName);
    files.sort(byName);
    return [...dirs, ...files];
  }

  return {
    rootDir: path.resolve(rootDir),
    dirRelPath: normDir,
    entries: walk(absPath, normDir, 1),
  };
}

/**
 * 子序列模糊评分算法（支持多词空格分词如 "onyx css" 与首字母缩写如 "ods"）
 */
export function fuzzyScoreText(query, target) {
  const qRaw = String(query || '').trim().toLowerCase();
  if (!qRaw) return { matched: true, score: 0, indices: [] };
  const text = String(target || '');
  const lower = text.toLowerCase();
  const tokens = qRaw.split(/\s+/).filter(Boolean);

  let totalScore = 0;
  const allIndices = new Set();

  for (const tok of tokens) {
    // 1. 优先连续子串命中
    const directIdx = lower.indexOf(tok);
    if (directIdx >= 0) {
      totalScore += 100 - Math.min(40, directIdx);
      if (directIdx === 0 || lower[directIdx - 1] === '/' || lower[directIdx - 1] === '-' || lower[directIdx - 1] === '_') {
        totalScore += 35;
      }
      for (let k = directIdx; k < directIdx + tok.length; k += 1) {
        allIndices.add(k);
      }
      continue;
    }

    // 2. 非连续子序列匹配（对边界字符/连续字符加分）
    let ti = 0;
    let prevMatch = -2;
    let tokScore = 0;
    const tokIndices = [];
    for (let qi = 0; qi < tok.length; qi += 1) {
      const ch = tok[qi];
      let found = -1;
      while (ti < lower.length) {
        if (lower[ti] === ch) {
          found = ti;
          ti += 1;
          break;
        }
        ti += 1;
      }
      if (found < 0) {
        return { matched: false, score: 0, indices: [] };
      }
      tokIndices.push(found);
      tokScore += 12;
      if (found === prevMatch + 1) tokScore += 16;
      if (
        found === 0 ||
        lower[found - 1] === '/' ||
        lower[found - 1] === '-' ||
        lower[found - 1] === '_' ||
        lower[found - 1] === '.'
      ) {
        tokScore += 22;
      }
      prevMatch = found;
    }
    totalScore += tokScore;
    for (const idx of tokIndices) allIndices.add(idx);
  }

  return {
    matched: true,
    score: totalScore,
    indices: Array.from(allIndices).sort((a, b) => a - b),
  };
}

/**
 * 工作区全量文件模糊搜索（支持类型过滤 & 仅本轮变更过滤）
 */
export function searchWorkspaceFiles(rootDir, query = '', options = {}) {
  const { realRoot } = resolveSafeWorkspacePath(rootDir, '');
  const ignoredSet = new Set(Array.isArray(options.ignoredDirs) ? options.ignoredDirs : DEFAULT_IGNORED_DIRS);
  const showIgnored = Boolean(options.showIgnored);
  const filterKind = String(options.filter || 'all').trim().toLowerCase(); // all | code | markdown | changed
  const fileStatusMap = options.fileStatusMap || Object.create(null);
  const changedSet = options.changedSet instanceof Set ? options.changedSet : new Set(Object.keys(fileStatusMap));
  const maxScanFiles = Math.max(100, Number(options.maxScanFiles) || MAX_SEARCH_FILES);
  const maxResults = Math.max(1, Number(options.maxResults) || MAX_SEARCH_RESULTS);
  const wsMeta = options.wsMeta || null;
  const wsId = wsMeta?.id || createWorkspaceId(realRoot);
  const wsLabel = wsMeta?.label || path.basename(realRoot) || realRoot;
  const wsSource = wsMeta?.source || 'host';
  const visitedRealDirs = new Set();

  const matches = [];
  let scannedCount = 0;
  let truncated = false;

  const isCodeExt = (ext) =>
    ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.css', '.scss', '.less', '.html', '.json', '.py', '.rs', '.go', '.java', '.sh', '.command', '.yaml', '.yml', '.toml', '.sql'].includes(ext);

  function walk(curAbs, curRel, depth) {
    if (depth > 14 || scannedCount >= maxScanFiles) {
      truncated = true;
      return;
    }
    let realCur = curAbs;
    try {
      realCur = realpathSync(curAbs);
    } catch {
      return;
    }
    const curRelCheck = path.relative(realRoot, realCur);
    if (curRelCheck.startsWith('..') || path.isAbsolute(curRelCheck) || isForbiddenSystemFile(realCur)) {
      return;
    }
    if (visitedRealDirs.has(realCur)) return;
    visitedRealDirs.add(realCur);

    let entries = [];
    try {
      entries = readdirSync(curAbs, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (scannedCount >= maxScanFiles) {
        truncated = true;
        return;
      }
      const name = entry.name;
      const isIgnored = ignoredSet.has(name);
      if (isIgnored && !showIgnored) continue;
      if (isForbiddenSystemFile(name)) continue;

      const childAbs = path.join(curAbs, name);
      const childRel = curRel ? `${curRel}/${name}` : name;

      let realChildAbs = '';
      let st = null;
      try {
        // 目录与文件均在进入前先执行 realpath 越界与禁访校验，杜绝越界软链目录递归
        realChildAbs = realpathSync(childAbs);
        const relCheck = path.relative(realRoot, realChildAbs);
        if (relCheck.startsWith('..') || path.isAbsolute(relCheck) || isForbiddenSystemFile(realChildAbs)) {
          continue;
        }
        st = statSync(realChildAbs);
      } catch {
        continue;
      }

      if (st.isDirectory()) {
        if (!isIgnored) walk(realChildAbs, childRel, depth + 1);
        continue;
      }

      const realFileAbs = realChildAbs;

      scannedCount += 1;
      const ext = path.extname(name).toLowerCase();
      const gitStatus = fileStatusMap[childRel] || '';
      const isChanged = Boolean(gitStatus || changedSet.has(childRel));

      if (filterKind === 'markdown' && !isMarkdownFile(name)) continue;
      if (filterKind === 'code' && !isCodeExt(ext)) continue;
      if (filterKind === 'changed' && !isChanged) continue;

      const nameHit = fuzzyScoreText(query, name);
      const pathHit = fuzzyScoreText(query, childRel);
      const scopedTarget = wsLabel ? `${wsLabel}/${childRel}` : childRel;
      const wsPathHit = wsLabel ? fuzzyScoreText(query, scopedTarget) : { matched: false, score: 0, indices: [] };
      if (!nameHit.matched && !pathHit.matched && !wsPathHit.matched) continue;

      const bestPathScore = Math.max(
        pathHit.matched ? pathHit.score : 0,
        wsPathHit.matched ? wsPathHit.score : 0,
      );
      const score = (nameHit.matched ? nameHit.score * 1.45 + 60 : 0) + bestPathScore + (isChanged ? 15 : 0);
      matches.push({
        wsId,
        wsLabel,
        rootDir: realRoot,
        source: wsSource,
        absPath: realFileAbs,
        name,
        relPath: childRel,
        dirPath: curRel,
        ext,
        language: detectFileLanguage(name),
        gitStatus,
        isChanged,
        size: st.size,
        mtimeMs: Math.floor(st.mtimeMs),
        score,
        nameIndices: nameHit.matched ? nameHit.indices : [],
      });
    }
  }

  walk(realRoot, '', 0);
  matches.sort((a, b) => b.score - a.score || a.relPath.localeCompare(b.relPath));

  const counts = {
    all: matches.length,
    code: matches.filter((m) => isCodeExt(m.ext)).length,
    markdown: matches.filter((m) => isMarkdownFile(m.name)).length,
    changed: matches.filter((m) => m.isChanged).length,
  };

  return {
    query: String(query || ''),
    filter: filterKind,
    totalMatched: matches.length,
    scannedCount,
    truncated,
    counts,
    items: matches.slice(0, maxResults),
  };
}

/**
 * 跨多工作区全量模糊搜索：
 * - 按工作区数量公平分摊扫描配额，防止单一大仓饿死其余小仓；
 * - 将 wsLabel 纳入模糊匹配打分，支持 "repoA index.ts" 跨库定位；
 * - 按 realAbsPath 去重并按最长前缀工作区归属，防止嵌套工作区重复命中。
 */
export function searchMultiWorkspaceFiles(workspaces = [], query = '', options = {}) {
  const normalizedList = (Array.isArray(workspaces) ? workspaces : [])
    .map((item) => {
      if (typeof item === 'string') {
        const { realRoot } = resolveSafeWorkspacePath(item, '');
        return {
          id: createWorkspaceId(realRoot),
          rootDir: realRoot,
          label: path.basename(realRoot) || realRoot,
          source: 'host',
        };
      }
      return item;
    })
    .filter((ws) => ws && ws.rootDir && existsSync(ws.rootDir));

  const filterKind = String(options.filter || 'all').trim().toLowerCase();
  if (normalizedList.length === 0) {
    return {
      query: String(query || ''),
      filter: filterKind,
      totalMatched: 0,
      scannedCount: 0,
      truncated: false,
      counts: { all: 0, code: 0, markdown: 0, changed: 0 },
      items: [],
    };
  }

  const perRootLimit =
    Number(options.maxFilesPerRoot) > 0
      ? Number(options.maxFilesPerRoot)
      : normalizedList.length === 1
        ? MAX_SEARCH_FILES
        : Math.max(1500, Math.floor(8000 / normalizedList.length));

  const gitStatusByRoot = options.gitStatusByRoot instanceof Map ? options.gitStatusByRoot : new Map();
  // 最长前缀工作区优先，确保嵌套目录的文件归属到最内层工作区并去重
  const bySpecificity = [...normalizedList].sort((a, b) => b.rootDir.length - a.rootDir.length);
  const seenRealPaths = new Set();
  const mergedMatches = [];
  let scannedCount = 0;
  let truncated = false;

  const isCodeExt = (ext) =>
    ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.css', '.scss', '.less', '.html', '.json', '.py', '.rs', '.go', '.java', '.sh', '.command', '.yaml', '.yml', '.toml', '.sql'].includes(ext);

  for (const ws of bySpecificity) {
    const gitData = gitStatusByRoot.get(ws.rootDir) || gitStatusByRoot.get(ws.id) || null;
    const singleRes = searchWorkspaceFiles(ws.rootDir, query, {
      ignoredDirs: options.ignoredDirs,
      showIgnored: options.showIgnored,
      filter: filterKind,
      fileStatusMap: gitData?.fileStatusMap || Object.create(null),
      maxScanFiles: perRootLimit,
      maxResults: MAX_SEARCH_RESULTS * 2,
      wsMeta: ws,
    });
    scannedCount += singleRes.scannedCount;
    if (singleRes.truncated) truncated = true;

    for (const item of singleRes.items) {
      const dedupKey = process.platform === 'win32'
        ? String(item.absPath || '').toLowerCase()
        : String(item.absPath || '');
      if (dedupKey && seenRealPaths.has(dedupKey)) continue;
      if (dedupKey) seenRealPaths.add(dedupKey);
      mergedMatches.push(item);
    }
  }

  mergedMatches.sort(
    (a, b) =>
      b.score - a.score ||
      String(a.wsLabel || '').localeCompare(String(b.wsLabel || '')) ||
      a.relPath.localeCompare(b.relPath),
  );

  const counts = {
    all: mergedMatches.length,
    code: mergedMatches.filter((m) => isCodeExt(m.ext)).length,
    markdown: mergedMatches.filter((m) => isMarkdownFile(m.name)).length,
    changed: mergedMatches.filter((m) => m.isChanged).length,
  };

  return {
    query: String(query || ''),
    filter: filterKind,
    totalMatched: mergedMatches.length,
    scannedCount,
    truncated,
    counts,
    items: mergedMatches.slice(0, MAX_SEARCH_RESULTS),
  };
}

/**
 * 读取文件内容（带大文件截断保护、二进制识别、行统计与热更新签名）
 */
export function readWorkspaceFile(rootDir, relPath) {
  const { absPath, relPath: normRel } = resolveSafeWorkspacePath(rootDir, relPath);
  if (!existsSync(absPath)) {
    throw new Error(`文件不存在: ${normRel}`);
  }
  const st = statSync(absPath);
  if (!st.isFile()) {
    throw new Error('目标不是普通文件');
  }
  const ext = path.extname(absPath).toLowerCase();
  const language = detectFileLanguage(absPath);
  const mtimeMs = Math.floor(st.mtimeMs);

  if (BINARY_EXTS.has(ext)) {
    return {
      relPath: normRel,
      absPath,
      name: path.basename(absPath),
      ext,
      language,
      isMarkdown: false,
      isBinary: true,
      truncated: false,
      size: st.size,
      mtimeMs,
      lineCount: 0,
      content: '',
      eol: 'LF',
    };
  }

  const rawBuf = readFileSync(absPath);
  const sampleLen = Math.min(rawBuf.length, 4096);
  let hasNullByte = false;
  for (let i = 0; i < sampleLen; i += 1) {
    if (rawBuf[i] === 0) {
      hasNullByte = true;
      break;
    }
  }
  if (hasNullByte) {
    return {
      relPath: normRel,
      absPath,
      name: path.basename(absPath),
      ext,
      language,
      isMarkdown: false,
      isBinary: true,
      truncated: false,
      size: st.size,
      mtimeMs,
      lineCount: 0,
      content: '',
      eol: 'LF',
    };
  }

  const truncated = rawBuf.length > MAX_READ_BYTES;
  const sliceBuf = truncated ? rawBuf.subarray(0, MAX_READ_BYTES) : rawBuf;
  const rawText = sliceBuf.toString('utf8');
  const eol = rawText.includes('\r\n') ? 'CRLF' : 'LF';
  const normalizedText = rawText.replace(/\r\n/g, '\n');
  const lineCount = normalizedText.length === 0 ? 0 : normalizedText.split('\n').length;

  return {
    relPath: normRel,
    absPath,
    name: path.basename(absPath),
    ext,
    language,
    isMarkdown: isMarkdownFile(absPath),
    isBinary: false,
    truncated,
    size: st.size,
    mtimeMs,
    lineCount,
    content: normalizedText,
    eol,
  };
}

/**
 * macOS 原生 Finder 定位（open -R）或默认应用打开，零 shell 注入
 */
export async function revealInFileManager(rootDir, relPath, options = {}) {
  const { absPath, relPath: normRel } = resolveSafeWorkspacePath(rootDir, relPath);
  if (!existsSync(absPath)) {
    throw new Error(`目标不存在: ${normRel}`);
  }
  const platform = options.platform || process.platform;
  const openDefault = Boolean(options.openDefault);

  if (options.dryRun) {
    return {
      ok: true,
      dryRun: true,
      platform,
      relPath: normRel,
      absPath,
      command: platform === 'darwin' ? (openDefault ? ['open', absPath] : ['open', '-R', absPath]) : [],
    };
  }

  if (platform === 'darwin') {
    const args = openDefault ? [absPath] : ['-R', absPath];
    const res = await execFileAsync('open', args, { timeout: 5000 });
    return { ok: res.ok, platform, relPath: normRel, absPath, error: res.error || '' };
  }
  if (platform === 'win32') {
    const args = openDefault ? ['/c', 'start', '', absPath] : [`/select,${absPath}`];
    const bin = openDefault ? 'cmd.exe' : 'explorer.exe';
    const res = await execFileAsync(bin, args, { timeout: 5000 });
    return { ok: res.ok, platform, relPath: normRel, absPath, error: res.error || '' };
  }
  const dirToOpen = statSync(absPath).isDirectory() ? absPath : path.dirname(absPath);
  const res = await execFileAsync('xdg-open', [openDefault ? absPath : dirToOpen], { timeout: 5000 });
  return { ok: res.ok, platform, relPath: normRel, absPath, error: res.error || '' };
}

/**
 * 纯 JS 离线词级 Diff（用于单行删改的精细字符/词标高亮）
 */
export function computeWordDiff(oldLine, newLine) {
  const aTokens = String(oldLine || '').split(/(\s+|[()[\]{}.,;:'"`=<>+-/*]+)/).filter((t) => t.length > 0);
  const bTokens = String(newLine || '').split(/(\s+|[()[\]{}.,;:'"`=<>+-/*]+)/).filter((t) => t.length > 0);

  if (aTokens.length * bTokens.length > 12000) {
    return {
      oldSegs: [{ text: String(oldLine || ''), changed: true }],
      newSegs: [{ text: String(newLine || ''), changed: true }],
    };
  }

  const m = aTokens.length;
  const n = bTokens.length;
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (aTokens[i] === bTokens[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const oldSegs = [];
  const newSegs = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (aTokens[i] === bTokens[j]) {
      oldSegs.push({ text: aTokens[i], changed: false });
      newSegs.push({ text: bTokens[j], changed: false });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      oldSegs.push({ text: aTokens[i], changed: true });
      i += 1;
    } else {
      newSegs.push({ text: bTokens[j], changed: true });
      j += 1;
    }
  }
  while (i < m) {
    oldSegs.push({ text: aTokens[i], changed: true });
    i += 1;
  }
  while (j < n) {
    newSegs.push({ text: bTokens[j], changed: true });
    j += 1;
  }

  return { oldSegs, newSegs };
}

/**
 * 解析 unified git diff 为结构化 hunk + 词级差异段
 */
export function parseUnifiedDiffWithWordHighlights(rawDiff) {
  const lines = String(rawDiff || '').replace(/\r\n/g, '\n').split('\n');
  const hunks = [];
  let curHunk = null;
  let oldLn = 0;
  let newLn = 0;
  let additions = 0;
  let deletions = 0;

  for (const line of lines) {
    const hdr = /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@(.*)$/.exec(line);
    if (hdr) {
      curHunk = {
        header: line,
        oldStart: Number(hdr[1]),
        newStart: Number(hdr[3]),
        section: String(hdr[5] || '').trim(),
        rows: [],
      };
      oldLn = curHunk.oldStart;
      newLn = curHunk.newStart;
      hunks.push(curHunk);
      continue;
    }
    if (!curHunk) continue;
    if (line.startsWith('\\ No newline')) continue;
    if (line.startsWith('+')) {
      additions += 1;
      curHunk.rows.push({ type: 'add', oldLn: null, newLn: newLn++, text: line.slice(1) });
    } else if (line.startsWith('-')) {
      deletions += 1;
      curHunk.rows.push({ type: 'del', oldLn: oldLn++, newLn: null, text: line.slice(1) });
    } else if (line.startsWith(' ')) {
      curHunk.rows.push({ type: 'ctx', oldLn: oldLn++, newLn: newLn++, text: line.slice(1) });
    }
    if (additions + deletions > MAX_DIFF_LINES) break;
  }

  // 对相邻的 del/add 块补齐词级 diff 标注
  for (const hunk of hunks) {
    let idx = 0;
    while (idx < hunk.rows.length) {
      if (hunk.rows[idx].type !== 'del') {
        idx += 1;
        continue;
      }
      const delStart = idx;
      while (idx < hunk.rows.length && hunk.rows[idx].type === 'del') idx += 1;
      const addStart = idx;
      while (idx < hunk.rows.length && hunk.rows[idx].type === 'add') idx += 1;
      const pairCount = Math.min(addStart - delStart, idx - addStart);
      for (let p = 0; p < pairCount; p += 1) {
        const dRow = hunk.rows[delStart + p];
        const aRow = hunk.rows[addStart + p];
        const wd = computeWordDiff(dRow.text, aRow.text);
        dRow.wordSegs = wd.oldSegs;
        aRow.wordSegs = wd.newSegs;
      }
    }
  }

  return { hunks, additions, deletions };
}

/**
 * 获取单文件的结构化词级 Diff（支持已跟踪变更与未跟踪新建文件）
 */
export async function getFileWordDiff(rootDir, relPath) {
  const { absPath, relPath: normRel } = resolveSafeWorkspacePath(rootDir, relPath);
  const diffRes = await execFileAsync('git', ['diff', '--unified=3', '--no-color', '--', normRel], {
    cwd: rootDir,
    timeout: 5000,
  });

  if (diffRes.ok && diffRes.stdout.trim()) {
    const parsed = parseUnifiedDiffWithWordHighlights(diffRes.stdout);
    return {
      relPath: normRel,
      status: 'M',
      source: 'git-diff',
      ...parsed,
    };
  }

  // 若为暂存区变更，读取 git diff --cached
  const cachedRes = await execFileAsync('git', ['diff', '--cached', '--unified=3', '--no-color', '--', normRel], {
    cwd: rootDir,
    timeout: 5000,
  });
  if (cachedRes.ok && cachedRes.stdout.trim()) {
    const parsed = parseUnifiedDiffWithWordHighlights(cachedRes.stdout);
    return {
      relPath: normRel,
      status: 'M',
      source: 'git-cached',
      ...parsed,
    };
  }

  // 未跟踪的新文件：全行作为新增 hunk 展示
  if (existsSync(absPath)) {
    const fileInfo = readWorkspaceFile(rootDir, normRel);
    if (!fileInfo.isBinary) {
      const fileLines = fileInfo.content.split('\n').slice(0, MAX_DIFF_LINES);
      return {
        relPath: normRel,
        status: 'A',
        source: 'new-file',
        additions: fileLines.length,
        deletions: 0,
        hunks: [
          {
            header: `@@ -0,0 +1,${fileLines.length} @@ 新建文件`,
            oldStart: 0,
            newStart: 1,
            section: '新建文件',
            rows: fileLines.map((text, idx) => ({
              type: 'add',
              oldLn: null,
              newLn: idx + 1,
              text,
            })),
          },
        ],
      };
    }
  }

  return {
    relPath: normRel,
    status: 'M',
    source: 'empty',
    additions: 0,
    deletions: 0,
    hunks: [],
  };
}

const WRITE_TOOL_NAME_RE =
  /(?:^|[:./_-])(?:write_file|edit_file|apply_edits|replace_file_content|multi_replace_file_content|create_file|write_to_file|delete_file|remove_file)(?:$|\b)/i;
const READ_ONLY_TOOL_NAME_RE =
  /(?:^|[:./_-])(?:read_file|view_file|view_file_outline|view_code_item|read_slices|list_dir|find_by_name|grep_search|batch_search)(?:$|\b)/i;

function unquoteArgString(val) {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === 'string') return parsed.trim();
    } catch {
      return trimmed.slice(1, -1).trim();
    }
  }
  return trimmed;
}

function extractWriteToolOperationsFromRecord(rec) {
  const ops = [];
  if (!rec || typeof rec !== 'object') return ops;

  // 1. Antigravity 官方 transcript.jsonl 结构化 tool_calls（精准区分写工具与只读工具）
  if (Array.isArray(rec.tool_calls) && rec.tool_calls.length > 0) {
    for (const tc of rec.tool_calls) {
      if (!tc || typeof tc !== 'object') continue;
      const tName = String(tc.name || tc.toolName || tc.tool || '').trim();
      if (!tName || READ_ONLY_TOOL_NAME_RE.test(tName) || !WRITE_TOOL_NAME_RE.test(tName)) {
        continue;
      }
      let args = tc.arguments ?? tc.args ?? {};
      if (typeof args === 'string') {
        try {
          args = JSON.parse(args);
        } catch {
          args = {};
        }
      }
      if (!args || typeof args !== 'object') continue;

      const directKeys = ['Path', 'path', 'TargetFile', 'filePath', 'target_file'];
      for (const k of directKeys) {
        const p = unquoteArgString(args[k]);
        if (p) {
          ops.push({
            path: p,
            tool: tName,
            isCreate: /write_file|create_file|write_to_file/i.test(tName),
            isDelete: /delete_file|remove_file/i.test(tName),
          });
        }
      }

      // 兼容 apply_edits({ cwd?, edits: [{ path, create? }] })
      if (args.edits !== undefined) {
        let editList = args.edits;
        if (typeof editList === 'string') {
          try {
            editList = JSON.parse(editList);
          } catch {
            editList = [];
          }
        }
        const cwdVal = unquoteArgString(args.cwd);
        if (Array.isArray(editList)) {
          for (const ed of editList) {
            const ep = unquoteArgString(ed?.path || ed?.Path);
            if (!ep) continue;
            const resolvedEp = cwdVal && !path.isAbsolute(ep) ? path.resolve(cwdVal, ep) : ep;
            ops.push({
              path: resolvedEp,
              tool: tName,
              isCreate: typeof ed?.create === 'string',
              isDelete: false,
            });
          }
        }
      }
    }
    return ops;
  }

  // 2. 向后兼容扁平工具事件格式（明确排除只读工具，杜绝 read_file 误报）
  const toolName = String(rec.toolName || rec.tool_name || rec.name || rec.tool || '').trim();
  if (toolName && READ_ONLY_TOOL_NAME_RE.test(toolName)) return ops;
  if (!WRITE_TOOL_NAME_RE.test(toolName)) return ops;

  const textBlob = JSON.stringify(rec);
  const pathMatches = textBlob.matchAll(/"(?:Path|path|TargetFile|filePath)"\s*:\s*"([^"]+)"/g);
  for (const m of pathMatches) {
    const rawCandidate = unquoteArgString(m[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
    if (rawCandidate) {
      ops.push({
        path: rawCandidate,
        tool: toolName || 'edit_file',
        isCreate: /write_file|create_file|write_to_file/i.test(toolName),
        isDelete: /delete_file|remove_file/i.test(toolName),
      });
    }
  }
  return ops;
}

/**
 * 跨多工作区只读解析当前会话 transcript.jsonl 并并发聚合 Git 变更状态：
 * - 单次只读扫描 transcript.jsonl，按 realRoot.length 降序（最长前缀优先）归属工作区；
 * - Promise.allSettled 并发采集各根 Git 状态，单个非 Git 或超时仓库不阻塞其余工作区；
 * - 所有文件项附带 wsId / wsLabel / rootDir / source，彻底消歧同名文件。
 */
export async function buildMultiWorkspaceChangesReport(workspaces = [], conversationId = '', options = {}) {
  const normalizedList = (Array.isArray(workspaces) ? workspaces : [])
    .map((ws) => {
      if (typeof ws === 'string') {
        const { realRoot } = resolveSafeWorkspacePath(ws, '');
        return {
          id: createWorkspaceId(realRoot),
          rootDir: realRoot,
          name: path.basename(realRoot) || realRoot,
          label: path.basename(realRoot) || realRoot,
          source: 'host',
        };
      }
      if (!ws || !ws.rootDir || !existsSync(ws.rootDir)) return null;
      const realRoot = realpathSync(path.resolve(ws.rootDir));
      return {
        id: ws.id || createWorkspaceId(realRoot),
        rootDir: realRoot,
        name: ws.name || path.basename(realRoot) || realRoot,
        label: ws.label || ws.name || path.basename(realRoot) || realRoot,
        source: ws.source || 'host',
      };
    })
    .filter(Boolean);

  if (normalizedList.length === 0) {
    return {
      rootDir: '',
      conversationId: String(conversationId || ''),
      isGitRepo: false,
      workspaces: [],
      summary: { totalFiles: 0, added: 0, modified: 0, deleted: 0, docs: 0 },
      rounds: [],
      files: [],
    };
  }

  const gitCollector = typeof options.collectGitStatus === 'function'
    ? options.collectGitStatus
    : collectGitStatusMaps;

  const gitResults = await Promise.allSettled(
    normalizedList.map((ws) => gitCollector(ws.rootDir)),
  );
  const gitByWsId = new Map();
  let anyGitRepo = false;
  const wsSummaryList = normalizedList.map((ws, idx) => {
    const settled = gitResults[idx];
    const gitInfo =
      settled && settled.status === 'fulfilled' && settled.value
        ? settled.value
        : { isGitRepo: false, fileStatusMap: Object.create(null), dirAggregateMap: Object.create(null), totalChanged: 0 };
    if (gitInfo.isGitRepo) anyGitRepo = true;
    gitByWsId.set(ws.id, gitInfo);
    return {
      id: ws.id,
      rootDir: ws.rootDir,
      name: ws.name,
      label: ws.label,
      source: ws.source,
      isGitRepo: Boolean(gitInfo.isGitRepo),
      totalChanged: Number(gitInfo.totalChanged || 0),
    };
  });

  // 按 realRoot 长度降序（最长前缀优先），确保嵌套工作区的写操作归属到最具体子根
  const byLongestRoot = [...normalizedList].sort((a, b) => b.rootDir.length - a.rootDir.length);
  const fallbackPrimary = normalizedList.find((w) => w.source === 'host') || normalizedList[0];

  function resolveOpToWorkspace(rawCandidate) {
    const candidate = String(rawCandidate || '').replace(/\\\\/g, '\\').trim();
    if (!candidate) return null;

    if (path.isAbsolute(candidate)) {
      const absCandidate = path.resolve(candidate);
      let realCandidate = absCandidate;
      try {
        if (existsSync(absCandidate)) realCandidate = realpathSync(absCandidate);
      } catch {
        // 已删除或尚未落盘文件保留规范化路径
      }
      for (const ws of byLongestRoot) {
        const rel = normalizePosixRel(path.relative(ws.rootDir, realCandidate));
        if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
          return { ws, rel };
        }
      }
      return null;
    }

    // 相对路径：优先匹配实际存在的工作区，否则回退主宿主工作区
    for (const ws of byLongestRoot) {
      const abs = path.resolve(ws.rootDir, candidate);
      const rel = normalizePosixRel(path.relative(ws.rootDir, abs));
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) continue;
      if (existsSync(abs)) {
        return { ws, rel };
      }
    }
    if (fallbackPrimary) {
      const abs = path.resolve(fallbackPrimary.rootDir, candidate);
      const rel = normalizePosixRel(path.relative(fallbackPrimary.rootDir, abs));
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
        return { ws: fallbackPrimary, rel };
      }
    }
    return null;
  }

  const appDataDir =
    options.appDataDir ||
    process.env.ANTIGRAVITY_APP_DATA_DIR ||
    path.join(os.homedir(), '.gemini', 'antigravity');

  const turnsMap = new Map();
  const fileLatestTurn = new Map();

  if (conversationId && VALID_CONV_RE.test(conversationId)) {
    const transcriptPath = path.join(appDataDir, 'brain', conversationId, '.system_generated', 'logs', 'transcript.jsonl');
    if (existsSync(transcriptPath)) {
      try {
        const raw = readFileSync(transcriptPath, 'utf8');
        const lines = raw.split(/\r?\n/).filter(Boolean);
        let turnNum = 0;
        for (const line of lines) {
          let rec = null;
          try {
            rec = JSON.parse(line);
          } catch {
            continue;
          }
          const recType = String(rec.type || '').toUpperCase();
          const role = String(rec.role || '').toLowerCase();
          if (recType === 'USER_INPUT' || role === 'user' || rec.userMessage) {
            turnNum += 1;
          }
          const curTurn = Math.max(1, turnNum);
          const ops = extractWriteToolOperationsFromRecord(rec);
          if (ops.length === 0) continue;

          const recTs = rec.created_at || rec.timestamp || rec.createdAt || '';
          for (const op of ops) {
            try {
              const matched = resolveOpToWorkspace(op.path);
              if (!matched) continue;
              const { ws, rel } = matched;
              if (isForbiddenSystemFile(rel)) continue;
              const gitInfo = gitByWsId.get(ws.id);
              const fileKey = `${ws.id}::${rel}`;
              if (!turnsMap.has(curTurn)) {
                turnsMap.set(curTurn, {
                  turn: curTurn,
                  timestamp: recTs,
                  files: new Map(),
                });
              }
              const tEntry = turnsMap.get(curTurn);
              if (recTs && !tEntry.timestamp) tEntry.timestamp = recTs;
              if (!tEntry.files.has(fileKey)) {
                tEntry.files.set(fileKey, {
                  wsId: ws.id,
                  wsLabel: ws.label,
                  rootDir: ws.rootDir,
                  source: ws.source,
                  relPath: rel,
                  name: path.basename(rel),
                  dirPath: path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel),
                  status: gitInfo?.fileStatusMap?.[rel] || (op.isDelete ? 'D' : op.isCreate ? 'A' : 'M'),
                  tool: op.tool || 'edit_file',
                  turn: curTurn,
                  isDoc: isMarkdownFile(rel),
                });
              }
              fileLatestTurn.set(fileKey, curTurn);
            } catch {
              // 跳过异常路径
            }
          }
        }
      } catch {
        // 忽略读取异常
      }
    }
  }

  const rounds = Array.from(turnsMap.values())
    .sort((a, b) => b.turn - a.turn)
    .map((r) => ({
      turn: r.turn,
      label: `第 ${r.turn} 轮`,
      timestamp: r.timestamp,
      files: Array.from(r.files.values()),
    }));

  const isMulti = normalizedList.length > 1;
  for (const ws of normalizedList) {
    const gitInfo = gitByWsId.get(ws.id);
    const unassigned = [];
    for (const [rel, status] of Object.entries(gitInfo?.fileStatusMap || {})) {
      const fileKey = `${ws.id}::${rel}`;
      if (!fileLatestTurn.has(fileKey)) {
        unassigned.push({
          wsId: ws.id,
          wsLabel: ws.label,
          rootDir: ws.rootDir,
          source: ws.source,
          relPath: rel,
          name: path.basename(rel),
          dirPath: path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel),
          status,
          tool: 'git-working-tree',
          turn: 0,
          isDoc: isMarkdownFile(rel),
        });
      }
    }
    if (unassigned.length > 0) {
      rounds.push({
        turn: 0,
        wsId: ws.id,
        wsLabel: ws.label,
        rootDir: ws.rootDir,
        label: isMulti ? `${ws.label} · 未提交变更` : '工作区未提交变更',
        timestamp: '',
        files: unassigned.sort((a, b) => a.relPath.localeCompare(b.relPath)),
      });
    }
  }

  const allFilesMap = new Map();
  for (const r of rounds) {
    for (const f of r.files) {
      const k = `${f.wsId}::${f.relPath}`;
      if (!allFilesMap.has(k)) {
        allFilesMap.set(k, f);
      }
    }
  }
  const allFiles = Array.from(allFilesMap.values());
  const summary = {
    totalFiles: allFiles.length,
    added: allFiles.filter((f) => f.status === 'A').length,
    modified: allFiles.filter((f) => f.status === 'M').length,
    deleted: allFiles.filter((f) => f.status === 'D').length,
    docs: allFiles.filter((f) => f.isDoc).length,
  };

  return {
    rootDir: normalizedList[0].rootDir,
    conversationId: String(conversationId || ''),
    isGitRepo: anyGitRepo,
    workspaces: wsSummaryList,
    summary,
    rounds,
    files: allFiles,
  };
}

/**
 * 只读解析当前会话 transcript.jsonl 提取按轮次归组的文件变更轨迹，并与 Git 状态融合（单根兼容包装）
 */
export async function buildConversationChangesReport(rootDir, conversationId = '', options = {}) {
  const { realRoot } = resolveSafeWorkspacePath(rootDir, '');
  return buildMultiWorkspaceChangesReport(
    [
      {
        id: createWorkspaceId(realRoot),
        rootDir: realRoot,
        name: path.basename(realRoot) || realRoot,
        label: path.basename(realRoot) || realRoot,
        source: 'host',
      },
    ],
    conversationId,
    options,
  );
}

/**
 * 跨文件待发批注暂存篮（按 conversationId 持久化）
 */
function resolveAnnotationFile(conversationId, options = {}) {
  const safeConv = VALID_CONV_RE.test(String(conversationId || '')) ? String(conversationId).trim() : 'default';
  const dir = path.join(resolveExplorerDataDir(options), 'annotations');
  return { dir, filePath: path.join(dir, `${safeConv}.json`), conversationId: safeConv };
}

export function readAnnotations(conversationId = 'default', options = {}) {
  const { filePath, conversationId: cid } = resolveAnnotationFile(conversationId, options);
  if (!existsSync(filePath)) {
    return { conversationId: cid, items: [] };
  }
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    const items = Array.isArray(parsed?.items) ? parsed.items : [];
    return { conversationId: cid, items };
  } catch {
    return { conversationId: cid, items: [] };
  }
}

export function writeAnnotations(conversationId = 'default', items = [], options = {}) {
  const { dir, filePath, conversationId: cid } = resolveAnnotationFile(conversationId, options);
  const safeItems = Array.isArray(items)
    ? items.slice(0, MAX_ANNOTATIONS).map((it) => {
        const rootDir = typeof it.rootDir === 'string' && it.rootDir.trim()
          ? path.resolve(it.rootDir.trim())
          : '';
        const workspaceName = typeof it.workspaceName === 'string' && it.workspaceName.trim()
          ? it.workspaceName.trim().slice(0, 120)
          : (rootDir ? path.basename(rootDir) : '');
        const wsId = typeof it.wsId === 'string' && it.wsId.trim()
          ? it.wsId.trim().slice(0, 64)
          : (rootDir ? createWorkspaceId(rootDir) : '');
        const wsLabel = typeof it.wsLabel === 'string' && it.wsLabel.trim()
          ? it.wsLabel.trim().slice(0, 160)
          : workspaceName;
        const source = it.source === 'pinned' ? 'pinned' : (it.source === 'host' ? 'host' : '');
        return {
          id: String(it.id || `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
          relPath: normalizePosixRel(it.relPath || ''),
          ...(rootDir ? { rootDir } : {}),
          ...(workspaceName ? { workspaceName } : {}),
          ...(wsId ? { wsId } : {}),
          ...(wsLabel ? { wsLabel } : {}),
          ...(source ? { source } : {}),
          startLine: Math.max(1, Number(it.startLine) || 1),
          endLine: Math.max(1, Number(it.endLine) || Number(it.startLine) || 1),
          snippet: String(it.snippet || '').slice(0, 2400),
          comment: String(it.comment || '').slice(0, 1200),
          createdAt: Number(it.createdAt) || Date.now(),
        };
      })
    : [];
  mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, `${JSON.stringify({ conversationId: cid, updatedAt: Date.now(), items: safeItems }, null, 2)}\n`, 'utf8');
  renameSync(tmp, filePath);
  return { conversationId: cid, items: safeItems };
}

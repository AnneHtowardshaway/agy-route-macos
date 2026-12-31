import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_EXPLORER_SETTINGS,
  MAX_PINNED_WORKSPACES,
  THEME_VARIANTS,
  isDisallowedWorkspaceRoot,
  normalizeExplorerSettings,
  normalizePinnedWorkspaces,
  normalizeThemeVariant,
  resolveExplorerDataDir,
} from '../lib/settings.mjs';
import {
  buildMultiWorkspaceChangesReport,
  listDirectoryChildren,
  readAnnotations,
  resolveWorkspaceDescriptors,
  searchMultiWorkspaceFiles,
  searchWorkspaceFiles,
  writeAnnotations,
} from '../lib/workspace_service.mjs';
import { createHandlers, startStandalonePreviewServer } from '../sidecars/explorer_ui/main.mjs';

function makeTempSandbox() {
  const raw = mkdtempSync(path.join(os.tmpdir(), 'agy-we-test-'));
  return realpathSync(raw);
}

test('settings: follow-host 默认主题、旧主题兼容与高危常驻目录拦截', () => {
  const sandbox = makeTempSandbox();
  try {
    const fakeHome = path.join(sandbox, 'fake-home');
    const fakeGemini = path.join(fakeHome, '.gemini');
    const fakeGeminiPlugins = path.join(fakeGemini, 'config', 'plugins');
    mkdirSync(fakeGeminiPlugins, { recursive: true });

    assert.equal(DEFAULT_EXPLORER_SETTINGS.themeVariant, 'follow-host');
    assert.ok(THEME_VARIANTS.includes('follow-host'));
    assert.equal(normalizeThemeVariant(''), 'follow-host');
    assert.equal(normalizeThemeVariant('host'), 'follow-host');
    assert.equal(normalizeThemeVariant('system'), 'follow-host');
    assert.equal(normalizeThemeVariant('onyx-dark'), 'onyx-dark');
    assert.equal(normalizeThemeVariant('smoked-glass'), 'smoked-glass');
    assert.equal(normalizeThemeVariant('midnight-sapphire'), 'midnight-sapphire');
    assert.equal(normalizeThemeVariant('clean-light'), 'clean-light');

    // 高危目录必须全部拦截
    assert.equal(isDisallowedWorkspaceRoot('/', { homeDir: fakeHome }), true);
    assert.equal(isDisallowedWorkspaceRoot(fakeHome, { homeDir: fakeHome }), true);
    assert.equal(isDisallowedWorkspaceRoot('~', { homeDir: fakeHome }), true);
    assert.equal(isDisallowedWorkspaceRoot(fakeGemini, { homeDir: fakeHome }), true);
    assert.equal(isDisallowedWorkspaceRoot('~/.gemini/config/plugins', { homeDir: fakeHome }), true);

    // 创建 15 个合法目录 + 高危目录 + 重复项
    const validDirs = [];
    for (let i = 1; i <= 15; i += 1) {
      const d = path.join(sandbox, `proj-${i}`);
      mkdirSync(d, { recursive: true });
      validDirs.push(d);
    }

    const normalized = normalizePinnedWorkspaces(
      ['/', fakeHome, '~/.gemini', fakeGeminiPlugins, validDirs[0], validDirs[0], ...validDirs],
      { homeDir: fakeHome },
    );
    assert.equal(normalized.length, MAX_PINNED_WORKSPACES);
    assert.equal(normalized[0], validDirs[0]);
    assert.ok(!normalized.includes('/'));
    assert.ok(!normalized.includes(fakeHome));
    assert.ok(!normalized.includes(fakeGeminiPlugins));

    const settings = normalizeExplorerSettings(
      { pinnedWorkspaces: ['/', fakeHome, fakeGemini, validDirs[0], validDirs[1]] },
      DEFAULT_EXPLORER_SETTINGS,
      { homeDir: fakeHome },
    );
    assert.equal(settings.themeVariant, 'follow-host');
    assert.deepEqual(settings.pinnedWorkspaces, [validDirs[0], validDirs[1]]);
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test('workspace descriptors: 同名基目录自动向上补全父目录消歧与符号链接越权拦截', () => {
  const sandbox = makeTempSandbox();
  try {
    const fakeHome = path.join(sandbox, 'home');
    const fakeGemini = path.join(fakeHome, '.gemini');
    const appA = path.join(sandbox, 'team-a', 'app');
    const appB = path.join(sandbox, 'team-b', 'app');
    const singleRepo = path.join(sandbox, 'docs-hub');
    const linkToGemini = path.join(sandbox, 'sneaky-link');
    mkdirSync(fakeGemini, { recursive: true });
    mkdirSync(appA, { recursive: true });
    mkdirSync(appB, { recursive: true });
    mkdirSync(singleRepo, { recursive: true });
    symlinkSync(fakeGemini, linkToGemini);

    const { workspaces, rejected } = resolveWorkspaceDescriptors(
      [appA, singleRepo],
      [appA, appB, linkToGemini, '/'],
      { homeDir: fakeHome },
    );

    assert.equal(workspaces.length, 3);
    const byRoot = new Map(workspaces.map((w) => [w.rootDir, w]));
    assert.equal(byRoot.get(appA).label, 'team-a/app');
    assert.equal(byRoot.get(appA).source, 'host');
    assert.equal(byRoot.get(appA).isPinned, true);
    assert.equal(byRoot.get(appB).label, 'team-b/app');
    assert.equal(byRoot.get(appB).source, 'pinned');
    assert.equal(byRoot.get(singleRepo).label, 'docs-hub');

    const rejectedReasons = rejected.map((r) => r.reason);
    assert.ok(rejectedReasons.includes('disallowed-system-root'));
    assert.ok(!byRoot.has(fakeGemini));
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test('server allowedRoots 白名单门禁、pin/unpin 与 pick-folder 处理', async () => {
  const sandbox = makeTempSandbox();
  try {
    const fakeHome = path.join(sandbox, 'home');
    const fakeGemini = path.join(fakeHome, '.gemini');
    const dataDir = path.join(sandbox, 'plugin-data');
    const wsA = path.join(sandbox, 'repo-a');
    const wsB = path.join(sandbox, 'repo-b');
    const secretDir = path.join(sandbox, 'secret-outside');
    mkdirSync(fakeGemini, { recursive: true });
    mkdirSync(wsA, { recursive: true });
    mkdirSync(wsB, { recursive: true });
    mkdirSync(secretDir, { recursive: true });
    writeFileSync(path.join(wsA, 'a.txt'), 'hello A\n');
    writeFileSync(path.join(wsB, 'b.txt'), 'hello B\n');
    writeFileSync(path.join(secretDir, 's.txt'), 'top secret\n');

    const handlers = createHandlers({
      homeDir: fakeHome,
      dataDir,
      platform: 'linux',
      getDefaultWorkspace: () => wsA,
    });

    // 1. 同步仅授权 wsA
    const syncRes = await handlers.handleWorkspacesSync({ roots: [wsA, fakeGemini, '/'] });
    assert.equal(syncRes.ok, true);
    assert.equal(syncRes.workspaces.length, 1);
    assert.equal(syncRes.workspaces[0].rootDir, wsA);
    assert.equal(syncRes.rejected.length, 2);

    // 2. 访问 wsA 放行，访问未授权目录 secretDir / wsB 全部拦截
    const okRead = await handlers.handleFileRead({ root: wsA, path: 'a.txt' });
    assert.equal(okRead.ok, true);
    assert.equal(okRead.file.content, 'hello A\n');

    const denyTree = await handlers.handleTree({ root: secretDir });
    assert.equal(denyTree.ok, false);
    assert.equal(denyTree.code, 'ROOT_NOT_ALLOWED');

    const denyRead = await handlers.handleFileRead({ root: wsB, path: 'b.txt' });
    assert.equal(denyRead.ok, false);
    assert.equal(denyRead.code, 'ROOT_NOT_ALLOWED');

    const denySearch = await handlers.handleSearch({ roots: [wsA, secretDir], q: 's' });
    assert.equal(denySearch.ok, false);
    assert.equal(denySearch.code, 'ROOT_NOT_ALLOWED');

    const denyDiff = await handlers.handleDiff({ root: secretDir, path: 's.txt' });
    assert.equal(denyDiff.ok, false);
    assert.equal(denyDiff.code, 'ROOT_NOT_ALLOWED');

    const denyAnn = handlers.handleAnnotationsPost({
      conversationId: 'conv_test_1',
      action: 'add',
      item: { rootDir: secretDir, relPath: 's.txt', startLine: 1, endLine: 1, comment: 'bad' },
    });
    assert.equal(denyAnn.ok, false);
    assert.equal(denyAnn.code, 'ROOT_NOT_ALLOWED');

    // 3. pin 高危目录被拒，pin wsB 成功并进入白名单
    const badPin = await handlers.handleWorkspacesPin({ path: fakeGemini });
    assert.equal(badPin.ok, false);
    assert.equal(badPin.code, 'DISALLOWED_ROOT');

    const pinRes = await handlers.handleWorkspacesPin({ path: wsB });
    assert.equal(pinRes.ok, true);
    assert.equal(pinRes.workspaces.length, 2);
    assert.equal(pinRes.workspace.source, 'pinned');

    const okReadB = await handlers.handleFileRead({ root: wsB, path: 'b.txt' });
    assert.equal(okReadB.ok, true);
    assert.equal(okReadB.file.wsLabel, 'repo-b');

    // 4. unpin wsB 后立即恢复拦截
    const unpinRes = await handlers.handleWorkspacesUnpin({ wsId: pinRes.workspace.id });
    assert.equal(unpinRes.ok, true);
    assert.equal(unpinRes.removed, true);
    assert.equal(unpinRes.workspaces.length, 1);

    const denyAfterUnpin = await handlers.handleFileRead({ root: wsB, path: 'b.txt' });
    assert.equal(denyAfterUnpin.ok, false);
    assert.equal(denyAfterUnpin.code, 'ROOT_NOT_ALLOWED');

    // 5. 非 macOS pick-folder 返回明确不支持提示
    const pickLinux = await handlers.handleWorkspacesPickFolder();
    assert.equal(pickLinux.ok, false);
    assert.equal(pickLinux.supported, false);
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test('searchMultiWorkspaceFiles: 跨根模糊搜索、前缀命中与嵌套工作区去重', () => {
  const sandbox = makeTempSandbox();
  try {
    const parentWs = path.join(sandbox, 'monorepo');
    const childWs = path.join(parentWs, 'packages', 'subapp');
    const siblingWs = path.join(sandbox, 'team-b', 'subapp');
    mkdirSync(path.join(childWs, 'src'), { recursive: true });
    mkdirSync(path.join(siblingWs, 'src'), { recursive: true });
    writeFileSync(path.join(parentWs, 'root-only.md'), '# root\n');
    writeFileSync(path.join(childWs, 'src', 'shared.js'), 'export const from = "child";\n');
    writeFileSync(path.join(siblingWs, 'src', 'shared.js'), 'export const from = "sibling";\n');

    const { workspaces } = resolveWorkspaceDescriptors([parentWs, childWs, siblingWs], []);
    // 1. 嵌套目录文件 shared.js 在 monorepo 与 packages/subapp 下只能命中一次且归属内层 subapp
    const res = searchMultiWorkspaceFiles(workspaces, 'shared.js');
    assert.equal(res.items.length, 2);
    const labels = res.items.map((it) => it.wsLabel).sort();
    assert.deepEqual(labels, ['packages/subapp', 'team-b/subapp']);
    assert.ok(!res.items.some((it) => it.wsLabel === 'monorepo'));

    // 2. 带工作区标签前缀检索精准命中 team-b
    const scoped = searchMultiWorkspaceFiles(workspaces, 'team-b shared');
    assert.equal(scoped.items.length, 1);
    assert.equal(scoped.items[0].wsLabel, 'team-b/subapp');
    assert.equal(scoped.items[0].relPath, 'src/shared.js');
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test('buildMultiWorkspaceChangesReport: 最长前缀 transcript 归属与单根 Git 异常隔离', async () => {
  const sandbox = makeTempSandbox();
  try {
    const appDataDir = path.join(sandbox, 'app-data');
    const convId = 'conv-multi-001';
    const logDir = path.join(appDataDir, 'brain', convId, '.system_generated', 'logs');
    mkdirSync(logDir, { recursive: true });

    const parentWs = path.join(sandbox, 'workspace');
    const nestedWs = path.join(parentWs, 'sub-pkg');
    const otherWs = path.join(sandbox, 'other-repo');
    mkdirSync(nestedWs, { recursive: true });
    mkdirSync(otherWs, { recursive: true });

    const nestedReadme = path.join(nestedWs, 'README.md');
    const otherReadme = path.join(otherWs, 'README.md');
    const parentNote = path.join(parentWs, 'NOTES.md');
    writeFileSync(nestedReadme, '# nested\n');
    writeFileSync(otherReadme, '# other\n');
    writeFileSync(parentNote, '# parent\n');

    const transcriptLines = [
      JSON.stringify({ role: 'user', text: 'update readmes' }),
      JSON.stringify({
        role: 'assistant',
        created_at: '2026-12-07T10:00:00Z',
        tool_calls: [
          { name: 'edit_file', arguments: { Path: nestedReadme } },
          { name: 'write_file', arguments: { Path: otherReadme } },
          { name: 'write_file', arguments: { Path: parentNote } },
        ],
      }),
    ];
    writeFileSync(path.join(logDir, 'transcript.jsonl'), `${transcriptLines.join('\n')}\n`, 'utf8');

    const { workspaces } = resolveWorkspaceDescriptors([parentWs, nestedWs, otherWs], []);
    const report = await buildMultiWorkspaceChangesReport(workspaces, convId, {
      appDataDir,
      collectGitStatus: async (dir) => {
        if (dir === parentWs) throw new Error('simulated git timeout');
        if (dir === otherWs) {
          return {
            isGitRepo: true,
            fileStatusMap: { 'extra.ts': 'M' },
            dirAggregateMap: Object.create(null),
            totalChanged: 1,
          };
        }
        return { isGitRepo: false, fileStatusMap: Object.create(null), dirAggregateMap: Object.create(null), totalChanged: 0 };
      },
    });

    assert.equal(report.isGitRepo, true);
    const turn1 = report.rounds.find((r) => r.turn === 1);
    assert.ok(turn1);
    assert.equal(turn1.files.length, 3);
    // nestedReadme 必须归属最长前缀 sub-pkg 而非 parent workspace
    const nestedEntry = turn1.files.find((f) => f.rootDir === nestedWs);
    assert.ok(nestedEntry);
    assert.equal(nestedEntry.relPath, 'README.md');
    assert.equal(nestedEntry.wsLabel, 'sub-pkg');

    const otherEntry = turn1.files.find((f) => f.rootDir === otherWs);
    assert.ok(otherEntry);
    assert.equal(otherEntry.relPath, 'README.md');
    assert.equal(otherEntry.wsLabel, 'other-repo');

    // 未归入轮次的 git 变更独立保留
    const workingTreeRound = report.rounds.find((r) => r.turn === 0);
    assert.ok(workingTreeRound);
    assert.equal(workingTreeRound.files[0].relPath, 'extra.ts');
    assert.equal(workingTreeRound.files[0].wsLabel, 'other-repo');
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test('annotations: 多工作区字段持久化与旧格式向后兼容读取', () => {
  const sandbox = makeTempSandbox();
  try {
    const dataDir = path.join(sandbox, 'ann-data');
    const wsRoot = path.join(sandbox, 'repo-x');
    mkdirSync(wsRoot, { recursive: true });

    const saved = writeAnnotations(
      'conv_ann_01',
      [
        {
          relPath: 'src/index.js',
          rootDir: wsRoot,
          workspaceName: 'repo-x',
          wsLabel: 'team/repo-x',
          source: 'pinned',
          startLine: 10,
          endLine: 20,
          snippet: 'console.log(1);',
          comment: 'check this',
        },
        {
          // 旧版仅含 relPath 的兼容结构
          relPath: 'legacy.md',
          startLine: 1,
          endLine: 2,
          snippet: '# hi',
          comment: '',
        },
      ],
      { dataDir },
    );
    assert.equal(saved.items.length, 2);
    assert.equal(saved.items[0].rootDir, wsRoot);
    assert.equal(saved.items[0].wsLabel, 'team/repo-x');
    assert.equal(saved.items[0].source, 'pinned');
    assert.ok(saved.items[0].wsId);

    const loaded = readAnnotations('conv_ann_01', { dataDir });
    assert.equal(loaded.items.length, 2);
    assert.equal(loaded.items[0].rootDir, wsRoot);
    assert.equal(loaded.items[1].relPath, 'legacy.md');
    assert.equal(loaded.items[1].rootDir, undefined);
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test('standalone HTTP server: 多工作区端点与前端静态页面契约冒烟', async () => {
  const sandbox = makeTempSandbox();
  let srv = null;
  try {
    const ws1 = path.join(sandbox, 'ws-one');
    const ws2 = path.join(sandbox, 'ws-two');
    const outside = path.join(sandbox, 'outside');
    mkdirSync(ws1, { recursive: true });
    mkdirSync(ws2, { recursive: true });
    mkdirSync(outside, { recursive: true });
    writeFileSync(path.join(ws1, 'one.txt'), 'one');
    writeFileSync(path.join(ws2, 'two.txt'), 'two');
    writeFileSync(path.join(outside, 'secret.txt'), 'nope');

    // 隔离 plugin_data，避免污染真实用户目录
    const prevEnv = process.env.AGY_WORKSPACE_EXPLORER_DATA_DIR;
    process.env.AGY_WORKSPACE_EXPLORER_DATA_DIR = path.join(sandbox, 'data');
    try {
      srv = await startStandalonePreviewServer({ port: 0, workspaceRoot: ws1 });

      const htmlRes = await fetch(`${srv.url}/`);
      const html = await htmlRes.text();
      assert.ok(html.includes('data-theme="follow-host"'));
      assert.ok(!html.includes('id="workspace-select"'));
      assert.ok(html.includes('id="workspace-manager-popover"'));

      const cssRes = await fetch(`${srv.url}/styles.css`);
      const css = await cssRes.text();
      assert.ok(css.includes('html[data-theme="follow-host"]'));
      assert.ok(css.includes('html[data-theme="follow-host"][data-host-tone="light"]'));

      const syncRes = await (await fetch(`${srv.url}/api/workspaces/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roots: [ws1] }),
      })).json();
      assert.equal(syncRes.ok, true);
      assert.equal(syncRes.workspaces.length, 1);

      const pinRes = await (await fetch(`${srv.url}/api/workspaces/pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: ws2 }),
      })).json();
      assert.equal(pinRes.ok, true);
      assert.equal(pinRes.workspaces.length, 2);

      const searchRes = await (await fetch(`${srv.url}/api/search?q=.txt`)).json();
      assert.equal(searchRes.ok, true);
      assert.equal(searchRes.items.length, 2);

      const blockedRes = await (await fetch(`${srv.url}/api/file?root=${encodeURIComponent(outside)}&path=secret.txt`)).json();
      assert.equal(blockedRes.ok, false);
      assert.equal(blockedRes.code, 'ROOT_NOT_ALLOWED');
    } finally {
      if (prevEnv === undefined) delete process.env.AGY_WORKSPACE_EXPLORER_DATA_DIR;
      else process.env.AGY_WORKSPACE_EXPLORER_DATA_DIR = prevEnv;
    }
  } finally {
    if (srv) await srv.close();
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test('security regression: listDirectoryChildren(depth=2) 与 searchWorkspaceFiles 严防越界符号链接枚举外部目录', () => {
  const sandbox = makeTempSandbox();
  try {
    const wsA = path.join(sandbox, 'ws-a');
    const outsideDir = path.join(sandbox, 'outside-secret');
    mkdirSync(path.join(wsA, 'safe-sub'), { recursive: true });
    mkdirSync(outsideDir, { recursive: true });
    writeFileSync(path.join(wsA, 'safe-sub', 'ok.txt'), 'ok\n');
    writeFileSync(path.join(outsideDir, 'top-secret.txt'), 'secret\n');
    symlinkSync(outsideDir, path.join(wsA, 'escape-dir-link'));
    symlinkSync(path.join(outsideDir, 'top-secret.txt'), path.join(wsA, 'escape-file-link.txt'));

    const tree = listDirectoryChildren(wsA, '', { depth: 2 });
    const names = tree.entries.map((e) => e.name);
    assert.ok(names.includes('safe-sub'));
    assert.ok(!names.includes('escape-dir-link'));
    assert.ok(!names.includes('escape-file-link.txt'));
    assert.ok(!JSON.stringify(tree).includes('top-secret.txt'));

    const search = searchWorkspaceFiles(wsA, 'secret');
    assert.equal(search.items.length, 0);
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test('diff regression: handleDiff 保留 diff.source 并通过 wsSource 传递工作区来源', async () => {
  const sandbox = makeTempSandbox();
  try {
    const dataDir = path.join(sandbox, 'data');
    const wsA = path.join(sandbox, 'ws-a');
    const wsB = path.join(sandbox, 'ws-b');
    mkdirSync(wsA, { recursive: true });
    mkdirSync(wsB, { recursive: true });
    writeFileSync(path.join(wsA, 'brand-new.js'), 'export const x = 1;\n');
    writeFileSync(path.join(wsB, 'pinned-new.js'), 'export const y = 2;\n');

    const handlers = createHandlers({ dataDir, getDefaultWorkspace: () => wsA });
    await handlers.handleWorkspacesSync({ roots: [wsA] });
    await handlers.handleWorkspacesPin({ path: wsB });

    const diffA = await handlers.handleDiff({ root: wsA, path: 'brand-new.js' });
    assert.equal(diffA.ok, true);
    assert.equal(diffA.diff.source, 'new-file');
    assert.equal(diffA.diff.wsSource, 'host');

    const diffB = await handlers.handleDiff({ root: wsB, path: 'pinned-new.js' });
    assert.equal(diffB.ok, true);
    assert.equal(diffB.diff.source, 'new-file');
    assert.equal(diffB.diff.wsSource, 'pinned');
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test('settings & CSS regression: resolveExplorerDataDir 尊重显式 userHome 且 styles.css 零自环自定义属性', async () => {
  const sandbox = makeTempSandbox();
  try {
    const tmpHome = path.join(sandbox, 'isolated-home');
    const envWithHost = { ANTIGRAVITY_APP_DATA_DIR: path.join(sandbox, 'host-appdata') };

    const withUserHome = resolveExplorerDataDir({ userHome: tmpHome, env: envWithHost });
    assert.equal(withUserHome, path.join(tmpHome, '.gemini', 'antigravity', 'plugin_data', 'workspace-explorer'));

    const withoutUserHome = resolveExplorerDataDir({ env: envWithHost });
    assert.equal(withoutUserHome, path.join(sandbox, 'host-appdata', 'plugin_data', 'workspace-explorer'));

    const cssPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../sidecars/explorer_ui/styles.css');
    const { readFileSync } = await import('node:fs');
    const lines = readFileSync(cssPath, 'utf8').split('\n');
    const selfRefs = [];
    for (let i = 0; i < lines.length; i += 1) {
      const m = lines[i].match(/^\s*(--[a-zA-Z0-9_-]+)\s*:\s*(.+)$/);
      if (m && new RegExp(`var\\(\\s*${m[1]}\\b`).test(m[2])) {
        selfRefs.push(`${i + 1}: ${lines[i].trim()}`);
      }
    }
    assert.deepEqual(selfRefs, []);
    assert.ok(lines.some((l) => l.includes('--we-border: var(--border,')));
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});


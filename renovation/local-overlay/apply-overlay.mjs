#!/usr/bin/env node
/**
 * AGY Studio 跨版本 Local Overlay 自动重放引擎
 *
 * 职责：
 * 当上游发布新版 AGY-Studio-vX.Y.Z-发行版-Mac.zip 并由 agy-studio-manager.sh 自动解压接入时，
 * 自动、幂等、带语法门禁与原厂备份地将本地定制能力叠加到新版本目录中：
 *   1. 左栏运行中对话底部 2px 谷歌四色渐变光条与四套光学主题（Tier 1 原生深度融合 + Tier 2 独立尾挂兜底）；
 *   2. L3 光条/主题开关透传与 shared-user-data 外置插件配置防清洗保护；
 *   3. L2 上游新包（ContextViewer v1.0.12+）冗余脚本裁剪白名单对齐；
 *   4. macOS 重签名 .swap-old 包外暂存保护（确保 codesign --verify --deep --strict 严格通过）。
 *
 * 安全铁律：
 *   - 首次修改任意目标文件前，先无损保存官方原版备份至 <releaseDir>/.local-overlay-backup/<relPath>；
 *   - 每个修改后的 JS/MJS/JSON 均经过真实语法编译门禁（vm.Script / node --check / JSON.parse）通过后才原子落盘；
 *   - 零 rm -rf：--revert 还原原厂文件并将状态文件安全移入废纸篓。
 */

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

import {
  transformAtomicInstallerMacCodesign,
  transformBuildSinglefileShortUserCompat,
  transformPreflightGate,
  transformProcessGuardSidecarCompat,
  transformStudioServerPrefsCompat,
  transformUnifiedPatchLoader,
} from './patches/core-compat-transforms.mjs';
import {
  L2_MODEL_TOOLTIP_SENTINEL,
  transformL2TelemetryRenderer,
} from './patches/l2-model-tooltip.mjs';
import {
  L3_AGY_243_COMPAT_SENTINEL,
  L3_IPC_AGY_243_COMPAT_SENTINEL,
  transformL3Antigravity243Compat,
  transformL3IpcAntigravity243Compat,
} from './patches/l3-antigravity-243-compat.mjs';
import { L3_GLOW_OVERLAY_SENTINEL, transformL3SidebarSource } from './patches/l3-glow-shared.mjs';
import {
  L3_PROJECT_CONVO_PAGINATION_SENTINEL,
  transformL3ProjectConvoPagination,
  transformStateI18nConvoPagingCopy,
  transformViewWorkshopConvoPagingCopy,
} from './patches/l3-project-convo-pagination.mjs';
import {
  L3_VIRTUALIZER_FIX_SENTINEL,
  transformL3VirtualizerExpandFix,
} from './patches/l3-virtualizer-expand-fix.mjs';

export const OVERLAY_ENGINE_VERSION = '1.6.0';
const BACKUP_DIR_NAME = '.local-overlay-backup';
const STATE_FILE_NAME = '.local-overlay-state.json';

function sha256Text(txt) {
  return crypto.createHash('sha256').update(txt, 'utf8').digest('hex');
}

function moveToTrashSafe(targetPath, trashDir = process.env.AGY_TRASH_DIR || path.join(os.homedir(), '.Trash')) {
  if (!fs.existsSync(targetPath)) return;
  fs.mkdirSync(trashDir, { recursive: true });
  const base = path.basename(targetPath);
  const dest = path.join(trashDir, `${base}.overlay-trash-${Date.now()}-${process.pid}`);
  fs.renameSync(targetPath, dest);
}

function resolveL3SidebarMainScript(releaseDir) {
  const l3Dir = path.join(releaseDir, 'packages', 'patch-layers', 'l3-sidebar');
  if (!fs.existsSync(l3Dir)) return null;
  const preferred = path.join(l3Dir, 'sidebar-sections-v220.js');
  if (fs.existsSync(preferred)) {
    return 'packages/patch-layers/l3-sidebar/sidebar-sections-v220.js';
  }
  const candidates = fs
    .readdirSync(l3Dir)
    .filter((n) => /^sidebar-sections.*\.js$/i.test(n))
    .sort()
    .reverse();
  return candidates.length ? `packages/patch-layers/l3-sidebar/${candidates[0]}` : null;
}

function resolveL3SidebarIpcScript(releaseDir) {
  const l3Dir = path.join(releaseDir, 'packages', 'patch-layers', 'l3-sidebar');
  if (!fs.existsSync(l3Dir)) return null;
  const preferred = path.join(l3Dir, 'ipc-sidebar-v220.js');
  if (fs.existsSync(preferred)) {
    return 'packages/patch-layers/l3-sidebar/ipc-sidebar-v220.js';
  }
  const candidates = fs
    .readdirSync(l3Dir)
    .filter((n) => /^ipc-sidebar.*\.js$/i.test(n))
    .sort()
    .reverse();
  return candidates.length ? `packages/patch-layers/l3-sidebar/${candidates[0]}` : null;
}

function verifySyntaxBeforeWrite(relPath, nextContent) {
  if (relPath.endsWith('.json')) {
    JSON.parse(nextContent);
    return;
  }
  if (relPath.endsWith('.js')) {
    // IIFE / CommonJS 预加载层语法门禁
    new vm.Script(nextContent, { filename: relPath });
    return;
  }
  if (relPath.endsWith('.mjs')) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-overlay-syntax-'));
    const tmpFile = path.join(tmpDir, path.basename(relPath));
    try {
      fs.writeFileSync(tmpFile, nextContent, 'utf8');
      const env = { ...process.env };
      if (process.versions && process.versions.electron) {
        env.ELECTRON_RUN_AS_NODE = '1';
        env.ELECTRON_NO_ASAR = '1';
      }
      execFileSync(process.execPath, ['--check', tmpFile], {
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } finally {
      try {
        moveToTrashSafe(tmpDir);
      } catch {}
    }
  }
}

function ensureOriginalBackup(releaseDir, relPath, originalContent) {
  const backupPath = path.join(releaseDir, BACKUP_DIR_NAME, relPath);
  if (fs.existsSync(backupPath)) return backupPath;
  fs.mkdirSync(path.dirname(backupPath), { recursive: true });
  fs.writeFileSync(backupPath, originalContent, 'utf8');
  return backupPath;
}

function writeAtomicUtf8(absPath, content) {
  const tmpPath = `${absPath}.overlay-tmp-${process.pid}`;
  const mode = fs.existsSync(absPath) ? fs.statSync(absPath).mode : 0o644;
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode });
  fs.renameSync(tmpPath, absPath);
}

export function inspectReleaseOverlayStatus(releaseDir) {
  const absRel = path.resolve(releaseDir);
  const pkgPath = path.join(absRel, 'package.json');
  let releaseVersion = 'unknown';
  if (fs.existsSync(pkgPath)) {
    try {
      releaseVersion = String(JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version || 'unknown');
    } catch {}
  }

  const l2RendererPath = path.join(absRel, 'packages/patch-layers/l2-telemetry/telemetry-renderer.js');
  const hasL2Telemetry = fs.existsSync(l2RendererPath);
  const l2ModelTooltipPresent =
    hasL2Telemetry && fs.readFileSync(l2RendererPath, 'utf8').includes(L2_MODEL_TOOLTIP_SENTINEL);

  const l3Rel = resolveL3SidebarMainScript(absRel);
  const l3Raw = Boolean(l3Rel) && fs.existsSync(path.join(absRel, l3Rel))
    ? fs.readFileSync(path.join(absRel, l3Rel), 'utf8')
    : '';
  const l3Present = Boolean(l3Raw) && l3Raw.includes(L3_GLOW_OVERLAY_SENTINEL);
  const l3VirtualizerFixPresent = Boolean(l3Raw) && l3Raw.includes(L3_VIRTUALIZER_FIX_SENTINEL);
  const l3ProjectConvoPaginationPresent = Boolean(l3Raw) && l3Raw.includes(L3_PROJECT_CONVO_PAGINATION_SENTINEL);
  const l3Antigravity243CompatPresent =
    Boolean(l3Raw) &&
    (l3Raw.includes(L3_AGY_243_COMPAT_SENTINEL) || !transformL3Antigravity243Compat(l3Raw).changed);

  const l3IpcRel = resolveL3SidebarIpcScript(absRel);
  const hasL3Ipc = Boolean(l3IpcRel) && fs.existsSync(path.join(absRel, l3IpcRel));
  const l3IpcRaw = hasL3Ipc ? fs.readFileSync(path.join(absRel, l3IpcRel), 'utf8') : '';
  const l3IpcAntigravity243CompatPresent =
    hasL3Ipc &&
    (l3IpcRaw.includes(L3_IPC_AGY_243_COMPAT_SENTINEL) || !transformL3IpcAntigravity243Compat(l3IpcRaw).changed);

  const loaderPath = path.join(absRel, 'packages/core-engine/src/unified-patch-loader.mjs');
  const loaderPresent = fs.existsSync(loaderPath) && fs.readFileSync(loaderPath, 'utf8').includes('sessionStatusGlow');

  const installerPath = path.join(absRel, 'packages/core-engine/src/atomic-installer.mjs');
  const macSignGuardPresent =
    fs.existsSync(installerPath) && fs.readFileSync(installerPath, 'utf8').includes('macExternalSwapDir');

  const procGuardPath = path.join(absRel, 'packages/core-engine/src/process-guard.mjs');
  const externalSidecarGuardPresent =
    fs.existsSync(procGuardPath) && fs.readFileSync(procGuardPath, 'utf8').includes("'workspace-explorer'");

  const statePath = path.join(absRel, STATE_FILE_NAME);
  let stateMeta = null;
  if (fs.existsSync(statePath)) {
    try {
      stateMeta = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    } catch {}
  }

  return {
    releaseDir: absRel,
    releaseVersion,
    hasL2Telemetry,
    l2ModelTooltipReady: l2ModelTooltipPresent,
    l3GlowReady: l3Present,
    l3VirtualizerFixReady: l3VirtualizerFixPresent,
    l3ProjectConvoPaginationReady: l3ProjectConvoPaginationPresent,
    l3Antigravity243CompatReady: l3Antigravity243CompatPresent,
    l3IpcAntigravity243CompatReady: !hasL3Ipc || l3IpcAntigravity243CompatPresent,
    l3PrefsPassthroughReady: loaderPresent,
    macCodesignGuardReady: macSignGuardPresent,
    externalSidecarGuardReady: externalSidecarGuardPresent,
    fullyReady: Boolean(
      (!hasL2Telemetry || l2ModelTooltipPresent) &&
        l3Present &&
        l3VirtualizerFixPresent &&
        l3ProjectConvoPaginationPresent &&
        l3Antigravity243CompatPresent &&
        (!hasL3Ipc || l3IpcAntigravity243CompatPresent) &&
        loaderPresent &&
        externalSidecarGuardPresent
    ),
    stateMeta,
  };
}

export function runOverlayOnRelease(releaseDir, options = {}) {
  const absRel = path.resolve(releaseDir);
  const dryRun = options.dryRun === true;

  if (!fs.existsSync(path.join(absRel, 'package.json'))) {
    throw new Error(`目标目录不是有效的 AGY Studio 发行版根目录: ${absRel}`);
  }

  const plan = [];
  const l2RendererRel = 'packages/patch-layers/l2-telemetry/telemetry-renderer.js';
  if (fs.existsSync(path.join(absRel, l2RendererRel))) {
    plan.push({
      id: 'l2-model-tooltip-overlay',
      relPath: l2RendererRel,
      transform: (raw) => {
        const res = transformL2TelemetryRenderer(raw);
        return { changed: res.changed, tags: res.tags || [], note: res.note || '', code: res.code };
      },
    });
  }

  const l3Rel = resolveL3SidebarMainScript(absRel);
  if (l3Rel) {
    plan.push({
      id: 'l3-sidebar-overlay',
      relPath: l3Rel,
      transform: (raw) => {
        const glowRes = transformL3SidebarSource(raw, { forceTier2: options.forceTier2 === true });
        const virtRes = transformL3VirtualizerExpandFix(glowRes.code);
        const pageRes = transformL3ProjectConvoPagination(virtRes.code);
        const compat243Res = transformL3Antigravity243Compat(pageRes.code);
        const tags = [];
        if (glowRes.changed) tags.push(`glow:${glowRes.mode}`);
        if (virtRes.changed) tags.push(...virtRes.tags);
        if (pageRes.changed) tags.push(...pageRes.tags);
        if (compat243Res.changed) tags.push(...compat243Res.tags);
        if (!tags.length) tags.push('already-present');
        return {
          changed: Boolean(glowRes.changed || virtRes.changed || pageRes.changed || compat243Res.changed),
          tags,
          note: glowRes.fallbackReason || '',
          code: compat243Res.code,
        };
      },
    });
  }

  const l3IpcRel = resolveL3SidebarIpcScript(absRel);
  if (l3IpcRel) {
    plan.push({
      id: 'l3-sidebar-ipc-overlay',
      relPath: l3IpcRel,
      transform: (raw) => {
        const res = transformL3IpcAntigravity243Compat(raw);
        return { changed: res.changed, tags: res.tags || [], code: res.code };
      },
    });
  }

  // L3 manifest 标题友好标注（幂等可选）
  const l3ManifestRel = 'packages/patch-layers/l3-sidebar/manifest.json';
  if (fs.existsSync(path.join(absRel, l3ManifestRel))) {
    plan.push({
      id: 'l3-manifest-meta',
      relPath: l3ManifestRel,
      transform: (raw) => {
        const obj = JSON.parse(raw);
        if (String(obj.title || '').includes('渐变光条') || String(obj.title || '').includes('进度光条')) {
          return { changed: false, tags: ['already-present'], code: raw };
        }
        obj.title = `${obj.title || 'L3 侧边栏增强'}（含运行中对话底部四色渐变光条 Overlay）`;
        return {
          changed: true,
          tags: ['updated-title'],
          code: `${JSON.stringify(obj, null, 2)}\n`,
        };
      },
    });
  }

  const loaderRel = 'packages/core-engine/src/unified-patch-loader.mjs';
  if (fs.existsSync(path.join(absRel, loaderRel))) {
    plan.push({
      id: 'unified-patch-loader-compat',
      relPath: loaderRel,
      transform: (raw) => {
        const res = transformUnifiedPatchLoader(raw);
        return { changed: res.changed, tags: res.applied, code: res.code };
      },
    });
  }

  const gateRel = 'packages/core-engine/src/preflight-gate.mjs';
  if (fs.existsSync(path.join(absRel, gateRel))) {
    plan.push({
      id: 'preflight-gate-compat',
      relPath: gateRel,
      transform: (raw) => {
        const res = transformPreflightGate(raw);
        return { changed: res.changed, tags: res.applied, code: res.code };
      },
    });
  }

  const serverRel = 'apps/desktop/src/studio-server.mjs';
  if (fs.existsSync(path.join(absRel, serverRel))) {
    plan.push({
      id: 'studio-server-prefs-compat',
      relPath: serverRel,
      transform: (raw) => {
        const res = transformStudioServerPrefsCompat(raw);
        return { changed: res.changed, tags: res.applied, code: res.code };
      },
    });
  }

  const procGuardRel = 'packages/core-engine/src/process-guard.mjs';
  if (fs.existsSync(path.join(absRel, procGuardRel))) {
    plan.push({
      id: 'process-guard-sidecar-compat',
      relPath: procGuardRel,
      transform: (raw) => {
        const res = transformProcessGuardSidecarCompat(raw);
        return { changed: res.changed, tags: res.applied, code: res.code };
      },
    });
  }

  const buildSingleRel = 'apps/desktop/ui/build_singlefile.mjs';
  if (fs.existsSync(path.join(absRel, buildSingleRel))) {
    plan.push({
      id: 'build-singlefile-short-user-compat',
      relPath: buildSingleRel,
      transform: (raw) => {
        const res = transformBuildSinglefileShortUserCompat(raw);
        return { changed: res.changed, tags: res.applied, code: res.code };
      },
    });
  }

  const installerRel = 'packages/core-engine/src/atomic-installer.mjs';
  if (fs.existsSync(path.join(absRel, installerRel))) {
    plan.push({
      id: 'macos-codesign-swap-guard',
      relPath: installerRel,
      transform: (raw) => {
        const res = transformAtomicInstallerMacCodesign(raw);
        return { changed: res.changed, tags: res.applied, note: res.skippedReason || '', code: res.code };
      },
    });
  }

  const workshopUiRel = 'apps/desktop/ui/js/view-workshop.js';
  if (fs.existsSync(path.join(absRel, workshopUiRel))) {
    plan.push({
      id: 'view-workshop-convo-paging-copy',
      relPath: workshopUiRel,
      transform: (raw) => {
        const res = transformViewWorkshopConvoPagingCopy(raw);
        return { changed: res.changed, tags: res.applied, code: res.code };
      },
    });
  }

  const stateI18nRel = 'apps/desktop/ui/js/state-and-i18n.js';
  if (fs.existsSync(path.join(absRel, stateI18nRel))) {
    plan.push({
      id: 'state-i18n-convo-paging-copy',
      relPath: stateI18nRel,
      transform: (raw) => {
        const res = transformStateI18nConvoPagingCopy(raw);
        return { changed: res.changed, tags: res.applied, code: res.code };
      },
    });
  }

  // 阶段 1：全内存变换 + 真实语法编译门禁（任何一步语法不过则整体中止，零磁盘写入）
  const stagedWrites = [];
  const results = [];

  for (const item of plan) {
    const absFile = path.join(absRel, item.relPath);
    const orig = fs.readFileSync(absFile, 'utf8');
    const out = item.transform(orig);
    if (out.changed) {
      verifySyntaxBeforeWrite(item.relPath, out.code);
      stagedWrites.push({
        id: item.id,
        relPath: item.relPath,
        absFile,
        orig,
        next: out.code,
        tags: out.tags || [],
        note: out.note || '',
      });
    }
    results.push({
      id: item.id,
      relPath: item.relPath,
      changed: out.changed,
      tags: out.tags || [],
      ...(out.note ? { note: out.note } : {}),
      afterSha256: sha256Text(out.changed ? out.code : orig),
    });
  }

  // 阶段 2：落盘原厂备份 + 原子写入 + 更新重放状态文件
  if (!dryRun && stagedWrites.length > 0) {
    for (const w of stagedWrites) {
      ensureOriginalBackup(absRel, w.relPath, w.orig);
      writeAtomicUtf8(w.absFile, w.next);
    }
    const statusAfter = inspectReleaseOverlayStatus(absRel);
    const statePayload = {
      overlayEngineVersion: OVERLAY_ENGINE_VERSION,
      releaseVersion: statusAfter.releaseVersion,
      appliedAt: new Date().toISOString(),
      modifiedCount: stagedWrites.length,
      items: results,
    };
    writeAtomicUtf8(path.join(absRel, STATE_FILE_NAME), `${JSON.stringify(statePayload, null, 2)}\n`);
  }

  return {
    ok: true,
    dryRun,
    modifiedCount: stagedWrites.length,
    results,
    status: inspectReleaseOverlayStatus(absRel),
  };
}

export function revertOverlayOnRelease(releaseDir) {
  const absRel = path.resolve(releaseDir);
  const backupRoot = path.join(absRel, BACKUP_DIR_NAME);
  if (!fs.existsSync(backupRoot)) {
    return { ok: true, revertedCount: 0, message: '未发现 local-overlay 备份记录，当前已是原厂态。' };
  }

  const restored = [];
  const walk = (dir, rel = '') => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full, r);
      } else if (ent.isFile()) {
        const dest = path.join(absRel, r);
        const orig = fs.readFileSync(full, 'utf8');
        writeAtomicUtf8(dest, orig);
        restored.push(r);
      }
    }
  };
  walk(backupRoot);

  moveToTrashSafe(backupRoot);
  moveToTrashSafe(path.join(absRel, STATE_FILE_NAME));

  return {
    ok: true,
    revertedCount: restored.length,
    restoredFiles: restored,
  };
}

// CLI 直接调用入口
const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMainModule) {
  const args = process.argv.slice(2);
  let targetDir = '';
  let mode = 'apply';
  let quiet = false;
  let jsonOut = false;

  for (const a of args) {
    if (a === '--apply') mode = 'apply';
    else if (a === '--dry-run') mode = 'dry-run';
    else if (a === '--status') mode = 'status';
    else if (a === '--revert') mode = 'revert';
    else if (a === '--quiet') quiet = true;
    else if (a === '--json') jsonOut = true;
    else if (!a.startsWith('-') && !targetDir) targetDir = a;
  }

  if (!targetDir) {
    console.error('用法: node local-overlay/apply-overlay.mjs <发行版目录> [--apply|--dry-run|--status|--revert] [--quiet] [--json]');
    process.exit(1);
  }

  try {
    if (mode === 'status') {
      const st = inspectReleaseOverlayStatus(targetDir);
      if (jsonOut) {
        process.stdout.write(`${JSON.stringify(st)}\n`);
      } else {
        console.log(`  • 发行版本     : v${st.releaseVersion} (${path.basename(st.releaseDir)})`);
        if (st.hasL2Telemetry) {
          console.log(`  • L2 路由浮层  : ${st.l2ModelTooltipReady ? '✅ 已就绪' : '未叠加'}`);
        }
        console.log(`  • 左栏四色光条 : ${st.l3GlowReady ? '✅ 已就绪' : '未叠加'}`);
        console.log(`  • 超大列表展开 : ${st.l3VirtualizerFixReady ? '✅ 已就绪' : '未叠加'}`);
        console.log(`  • 默认20条分页 : ${st.l3ProjectConvoPaginationReady ? '✅ 已就绪' : '未叠加'}`);
        console.log(`  • 2.43+ 侧栏兼容: ${st.l3Antigravity243CompatReady && st.l3IpcAntigravity243CompatReady ? '✅ 已就绪' : '未叠加'}`);
        console.log(`  • 配置防洗透传 : ${st.l3PrefsPassthroughReady ? '✅ 已就绪' : '未叠加'}`);
        console.log(`  • 外置进程守卫 : ${st.externalSidecarGuardReady ? '✅ 已就绪' : '未叠加'}`);
        console.log(`  • macOS验签保护: ${st.macCodesignGuardReady ? '✅ 已就绪' : '未叠加'}`);
      }
      process.exit(0);
    }

    if (mode === 'revert') {
      const rev = revertOverlayOnRelease(targetDir);
      if (jsonOut) {
        process.stdout.write(`${JSON.stringify(rev)}\n`);
      } else if (!quiet) {
        console.log(`  ✓ 已无损还原 ${rev.revertedCount} 个文件为官方原厂态（备份记录已移入废纸篓）`);
      }
      process.exit(0);
    }

    const res = runOverlayOnRelease(targetDir, { dryRun: mode === 'dry-run' });
    if (jsonOut) {
      process.stdout.write(`${JSON.stringify(res)}\n`);
    } else if (!quiet) {
      if (res.modifiedCount === 0) {
        console.log(`  ✓ Local Overlay 幂等校验通过（v${res.status.releaseVersion} 左栏四色光条与兼容补丁已就绪）`);
      } else {
        const tagSummary = res.results
          .filter((r) => r.changed)
          .map((r) => `${r.id}[${r.tags.join(',') || 'applied'}]`)
          .join(', ');
        console.log(
          `  ✓ Local Overlay ${res.dryRun ? '干跑预检' : '自动重放'}完成（${res.modifiedCount} 个文件：${tagSummary}）`
        );
      }
    }
    process.exit(0);
  } catch (err) {
    console.error('[Local-Overlay ERROR]', err && err.message ? err.message : String(err));
    process.exit(1);
  }
}

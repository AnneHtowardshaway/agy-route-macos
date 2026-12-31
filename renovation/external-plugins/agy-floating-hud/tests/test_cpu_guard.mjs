#!/usr/bin/env node
/**
 * H4 低 CPU 优化防回归守护测试
 *
 * 目的：确保每次通过 agy-studio.command / safe-deploy.sh 重新编译、安装或同步上游源码后，
 * 关键的 CPU 热点修复（POSIX stat 分层扫描、后台队列、原生 CALayer 动画、Sidecar 轮询降频）
 * 均完整存在，防止合并上游或误替换回退到 20%~35% 高 CPU 旧实现。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');
const SWIFT_SRC = readFileSync(join(REPO_ROOT, 'macos', 'AgyFloatingHud.swift'), 'utf8');
const SIDECAR_SRC = readFileSync(join(REPO_ROOT, 'sidecars', 'floating_hud', 'main.mjs'), 'utf8');
const DEPLOY_SRC = readFileSync(join(REPO_ROOT, 'scripts', 'safe-deploy.sh'), 'utf8');

function extractBlock(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `缺少源码标记: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, `缺少结束标记: ${endMarker}`);
  return source.slice(start, end);
}

test('H4-1: listRecentConversationDBs 必须使用 POSIX opendir/stat 且严禁回退 attributesOfItem 全量扫描', () => {
  const fnBlock = extractBlock(
    SWIFT_SRC,
    'nonisolated private func listRecentConversationDBs(',
    'nonisolated private func openSQLiteReadOnly('
  );
  assert.match(fnBlock, /posixEffectiveSQLiteMtime\(/, '必须使用 POSIX stat() 读取 SQLite/WAL mtime');
  assert.match(fnBlock, /opendir\(/, '全目录扫描必须使用低开销 POSIX opendir/readdir');
  assert.match(fnBlock, /knownRecentDBIds/, '必须启用候选集快速路径避免每次全扫 conversations/');
  assert.doesNotMatch(
    fnBlock,
    /attributesOfItem\(/,
    '禁止在 listRecentConversationDBs 中调用 FileManager.attributesOfItem（会触发数千次 getxattr/listxattr 导致 CPU 飙升）'
  );
});

test('H4-2: 刷新引擎必须在后台 utility 队列执行且使用纯 ASCII ISO-8601 解析', () => {
  assert.match(
    SWIFT_SRC,
    /DispatchQueue\(label:\s*"com\.biTQm\.agy-floating-hud\.refresh",\s*qos:\s*\.utility\)/,
    '必须保留独立后台 utility 刷新队列'
  );
  assert.match(SWIFT_SRC, /private func parseFastISO8601\(/, '必须保留无 ICU 的纯 ASCII ISO-8601 解析器');
  assert.match(SWIFT_SRC, /decodeGenericToolNameOnly\(/, '遍历历史步骤时必须跳过非活跃工具 JSON 反序列化');
  assert.match(SWIFT_SRC, /annotationTitleCache/, 'readAnnotationTitle 必须保留 mtime 缓存');
  assert.match(SWIFT_SRC, /hookSessionsCacheMtime/, 'readHookSessions 必须保留 mtime 缓存');
});

test('H4-3: 极光与星芒动画必须走原生 CALayer Core Animation，且禁止回退 25Hz hoverPollTimer', () => {
  assert.match(SWIFT_SRC, /import QuartzCore/, '必须导入 QuartzCore');
  assert.match(SWIFT_SRC, /final class AuroraMeshNSView:\s*NSView/, 'LivingAuroraMeshView 必须由原生 CALayer 驱动');
  assert.match(SWIFT_SRC, /final class BreathingStarNSView:\s*NSView/, '星芒脉动必须由原生 CAShapeLayer 驱动');
  assert.doesNotMatch(
    SWIFT_SRC,
    /hoverPollTimer\s*=\s*Timer\.scheduledTimer\(withTimeInterval:\s*0\.04\b/,
    '禁止回退 0.04s (25Hz) 鼠标高频空转定时器'
  );
  assert.doesNotMatch(
    SWIFT_SRC,
    /Timer\.scheduledTimer\(withTimeInterval:\s*0\.5,\s*repeats:\s*true\)/,
    '禁止回退无条件 0.5s 全量主线程刷新定时器'
  );
});

test('H4-4: Sidecar 轮询必须具备 mtime 门控且禁止 250ms 裸轮询', () => {
  assert.match(SIDECAR_SRC, /lastNavFileMtimeMs/, 'checkNavFileAndWake 必须先比对 mtimeMs 再读盘');
  assert.match(SIDECAR_SRC, /lastBridgeStatusPayload/, 'writeBridgeStatus 必须具备变更去重');
  assert.doesNotMatch(
    SIDECAR_SRC,
    /setInterval\(checkNavFileAndWake,\s*250\)/,
    '禁止回退 250ms 裸轮询 nav_request.json'
  );
});

test('H4-5: 编译部署脚本必须链接 QuartzCore 并内置低 CPU 守护校验', () => {
  assert.match(DEPLOY_SRC, /-framework QuartzCore/, 'safe-deploy.sh 编译命令必须链接 QuartzCore');
});

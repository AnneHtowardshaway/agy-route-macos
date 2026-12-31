/**
 * AGY Floating HUD — H3 宿主机明暗主题联动与设置规范化模块
 *
 * 与 Antigravity 宿主原生明暗主题（路线 T1）双向解耦同步：
 * - followHostTheme = true（默认）：宿主切浅色 -> theme = lightTheme（默认 pewter），
 *   宿主切深色 -> theme = darkTheme（默认保留原暗色主题或 cosmos），经 Swift DispatchSource <5ms 热生效；
 * - followHostTheme = false：完全尊重用户手动选定的 theme，绝不覆写。
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const VALID_STYLE_MODES = Object.freeze(['classic', 'aurora', 'frameless']);
export const VALID_THEMES = Object.freeze(['smoked', 'cosmos', 'bamboo', 'sapphire', 'pewter']);
export const VALID_DARK_THEMES = Object.freeze(['smoked', 'cosmos', 'bamboo', 'sapphire']);
export const VALID_COLLAPSED_STYLES = Object.freeze([
  'e05',
  'island',
  'e01',
  'e02',
  'e03',
  'e04',
  'e06',
  'e07',
  'e08',
  'e09',
  'e10',
  'capsule',
]);
export const VALID_HOVER_MORPHS = Object.freeze(['m1', 'm2', 'm3', 'm4']);
export const VALID_HOST_TONES = Object.freeze(['dark', 'light']);

export const DEFAULT_SETTINGS = Object.freeze({
  visible: true,
  pinnedExpanded: false,
  soundEnabled: true,
  autoDimIdle: true,
  opacity: 0.94,
  positionPreset: 'top_right',
  maxSessionsShown: 5,
  styleMode: 'classic',
  theme: 'cosmos',
  collapsedStyle: 'e05',
  hoverMorph: 'm1',
  hoverDelay: 0.18,
  followHostTheme: true,
  darkTheme: 'cosmos',
  lightTheme: 'pewter',
  lastHostTone: null,
});

export function normalizeThemeId(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'pine') return 'bamboo';
  return VALID_THEMES.includes(s) ? s : '';
}

export function normalizeHostTone(raw) {
  const s = String(raw || '').trim().toLowerCase();
  return VALID_HOST_TONES.includes(s) ? s : '';
}

export function readJsonSafe(filePath, fallback) {
  try {
    if (!existsSync(filePath)) return fallback;
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJsonAtomic(filePath, data) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  renameSync(tmp, filePath);
}

export function normalizeHudSettings(savedRaw = {}) {
  const saved = savedRaw && typeof savedRaw === 'object' ? savedRaw : {};
  const merged = { ...DEFAULT_SETTINGS, ...saved };

  const normTheme = normalizeThemeId(merged.theme);
  merged.theme = normTheme || 'cosmos';

  if (!VALID_STYLE_MODES.includes(merged.styleMode)) {
    merged.styleMode = 'classic';
  }
  if (!VALID_COLLAPSED_STYLES.includes(merged.collapsedStyle)) {
    merged.collapsedStyle = 'e05';
  }
  if (!VALID_HOVER_MORPHS.includes(merged.hoverMorph)) {
    merged.hoverMorph = 'm1';
  }
  if (typeof merged.hoverDelay !== 'number' || !Number.isFinite(merged.hoverDelay)) {
    merged.hoverDelay = 0.18;
  } else {
    merged.hoverDelay = Math.min(1.2, Math.max(0.05, Number(merged.hoverDelay.toFixed(2))));
  }

  merged.followHostTheme =
    typeof saved.followHostTheme === 'boolean' ? saved.followHostTheme : DEFAULT_SETTINGS.followHostTheme;

  // 若旧配置未声明 darkTheme，但原 theme 属于暗色主题，则自动继承为 darkTheme
  const rawDark = normalizeThemeId(saved.darkTheme);
  if (rawDark && VALID_DARK_THEMES.includes(rawDark)) {
    merged.darkTheme = rawDark;
  } else if (VALID_DARK_THEMES.includes(merged.theme)) {
    merged.darkTheme = merged.theme;
  } else {
    merged.darkTheme = DEFAULT_SETTINGS.darkTheme;
  }

  const rawLight = normalizeThemeId(saved.lightTheme);
  merged.lightTheme = rawLight || DEFAULT_SETTINGS.lightTheme;

  const normTone = normalizeHostTone(saved.lastHostTone);
  merged.lastHostTone = normTone || null;

  return merged;
}

export function readHudSettings(settingsFile) {
  return normalizeHudSettings(readJsonSafe(settingsFile, {}));
}

export function computePatchedSettings(currRaw, patchRaw = {}) {
  const curr = normalizeHudSettings(currRaw);
  const patch = patchRaw && typeof patchRaw === 'object' ? patchRaw : {};
  const next = { ...curr };

  if (typeof patch.visible === 'boolean') next.visible = patch.visible;
  if (typeof patch.pinnedExpanded === 'boolean') next.pinnedExpanded = patch.pinnedExpanded;
  if (typeof patch.soundEnabled === 'boolean') next.soundEnabled = patch.soundEnabled;
  if (typeof patch.autoDimIdle === 'boolean') next.autoDimIdle = patch.autoDimIdle;
  if (typeof patch.opacity === 'number' && Number.isFinite(patch.opacity)) {
    next.opacity = Math.min(1, Math.max(0.2, Number(patch.opacity.toFixed(2))));
  }
  if (
    typeof patch.positionPreset === 'string' &&
    ['top_right', 'top_center', 'bottom_right', 'bottom_left', 'custom'].includes(patch.positionPreset)
  ) {
    next.positionPreset = patch.positionPreset;
    if (patch.positionPreset !== 'custom') {
      delete next.customTopCenterX;
      delete next.customTopY;
      delete next.customBottomY;
      delete next.customVerticalMode;
      delete next.customAnchorMode;
      delete next.customAnchorX;
    }
  }
  if (typeof patch.maxSessionsShown === 'number') {
    next.maxSessionsShown = Math.min(8, Math.max(1, Math.round(patch.maxSessionsShown)));
  }
  if (typeof patch.styleMode === 'string' && VALID_STYLE_MODES.includes(patch.styleMode)) {
    next.styleMode = patch.styleMode;
  }
  if (typeof patch.collapsedStyle === 'string' && VALID_COLLAPSED_STYLES.includes(patch.collapsedStyle)) {
    next.collapsedStyle = patch.collapsedStyle;
  }
  if (typeof patch.hoverMorph === 'string' && VALID_HOVER_MORPHS.includes(patch.hoverMorph)) {
    next.hoverMorph = patch.hoverMorph;
  }
  if (typeof patch.hoverDelay === 'number' && Number.isFinite(patch.hoverDelay)) {
    next.hoverDelay = Math.min(1.2, Math.max(0.05, Number(patch.hoverDelay.toFixed(2))));
  }
  if (typeof patch.clearedCompletedBefore === 'number') {
    next.clearedCompletedBefore = patch.clearedCompletedBefore;
    delete next.dismissedSessions;
  }
  if (patch.dismissedSessions && typeof patch.dismissedSessions === 'object') {
    next.dismissedSessions = patch.dismissedSessions;
  }

  // H3 宿主主题联动字段
  if (typeof patch.followHostTheme === 'boolean') {
    next.followHostTheme = patch.followHostTheme;
  }
  const patchedDark = normalizeThemeId(patch.darkTheme);
  if (patchedDark && VALID_DARK_THEMES.includes(patchedDark)) {
    next.darkTheme = patchedDark;
  }
  const patchedLight = normalizeThemeId(patch.lightTheme);
  if (patchedLight) {
    next.lightTheme = patchedLight;
  }
  const patchedTone = normalizeHostTone(patch.hostTone ?? patch.lastHostTone);
  if (patchedTone) {
    next.lastHostTone = patchedTone;
  }

  const patchedTheme = normalizeThemeId(patch.theme);
  if (patchedTheme) {
    next.theme = patchedTheme;
    if (!patchedDark && VALID_DARK_THEMES.includes(patchedTheme)) {
      next.darkTheme = patchedTheme;
    }
  }

  // 当开启宿主明暗跟随时，若刚刚启用跟随 / 更新暗亮色偏好 / 传入宿主色调，立即对齐当前 theme
  if (next.followHostTheme) {
    const triggerAlign =
      patch.followHostTheme === true ||
      Boolean(patchedDark) ||
      Boolean(patchedLight) ||
      Boolean(patchedTone);
    if (triggerAlign) {
      if (next.lastHostTone === 'light') {
        next.theme = next.lightTheme;
      } else if (next.lastHostTone === 'dark') {
        next.theme = next.darkTheme;
      } else if (patchedDark && next.theme !== next.lightTheme) {
        next.theme = next.darkTheme;
      }
    }
  }

  return next;
}

export function updateHudSettingsFile(settingsFile, patchRaw = {}) {
  const curr = readHudSettings(settingsFile);
  const next = computePatchedSettings(curr, patchRaw);
  writeJsonAtomic(settingsFile, next);
  return next;
}

/**
 * 响应宿主明暗态上报（POST /api/host-theme）
 * 仅在发生实质变更或配置文件尚未落盘时执行原子写入，避免触发无谓 DispatchSource 抖动。
 */
export function applyHostThemeToneToFile(settingsFile, rawTone) {
  const tone = normalizeHostTone(rawTone);
  if (!tone) {
    return { ok: false, changed: false, applied: false, error: 'invalid tone (expected "dark" or "light")' };
  }

  const fileExisted = existsSync(settingsFile);
  const savedRaw = readJsonSafe(settingsFile, {});
  const curr = normalizeHudSettings(savedRaw);
  const next = { ...curr, lastHostTone: tone };

  let applied = false;
  if (next.followHostTheme) {
    const targetTheme = tone === 'light' ? next.lightTheme : next.darkTheme;
    if (next.theme !== targetTheme) {
      next.theme = targetTheme;
    }
    applied = true;
  }

  const changed =
    !fileExisted ||
    savedRaw.theme !== next.theme ||
    savedRaw.followHostTheme !== next.followHostTheme ||
    savedRaw.darkTheme !== next.darkTheme ||
    savedRaw.lightTheme !== next.lightTheme ||
    savedRaw.lastHostTone !== next.lastHostTone;

  if (changed) {
    writeJsonAtomic(settingsFile, next);
  }

  return {
    ok: true,
    changed,
    applied,
    tone,
    settings: next,
  };
}

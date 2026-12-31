import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  applyHostThemeToneToFile,
  normalizeHudSettings,
  readHudSettings,
  updateHudSettingsFile,
} from '../sidecars/floating_hud/theme_sync.mjs';

function withTempSettingsFile(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'agy-hud-theme-test-'));
  const file = join(dir, 'settings.json');
  try {
    return fn(file, dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('默认配置与旧配置迁移：followHostTheme 默认 true，并自动继承原有暗色主题', () => {
  const defaults = normalizeHudSettings({});
  assert.equal(defaults.followHostTheme, true);
  assert.equal(defaults.darkTheme, 'cosmos');
  assert.equal(defaults.lightTheme, 'pewter');
  assert.equal(defaults.theme, 'cosmos');

  const legacySapphire = normalizeHudSettings({ theme: 'sapphire' });
  assert.equal(legacySapphire.followHostTheme, true);
  assert.equal(legacySapphire.darkTheme, 'sapphire');

  const legacyPine = normalizeHudSettings({ theme: 'pine' });
  assert.equal(legacyPine.theme, 'bamboo');
  assert.equal(legacyPine.darkTheme, 'bamboo');
});

test('H3 宿主明暗切换全循环：dark -> light -> dark 原子写盘且无冗余写入', () => {
  withTempSettingsFile((settingsFile) => {
    // 1. 用户原暗色偏好设为 sapphire
    updateHudSettingsFile(settingsFile, { darkTheme: 'sapphire', followHostTheme: true });
    assert.equal(existsSync(settingsFile), true);

    // 2. 宿主上报 light -> 自动切换至 pewter
    const r1 = applyHostThemeToneToFile(settingsFile, 'light');
    assert.equal(r1.ok, true);
    assert.equal(r1.changed, true);
    assert.equal(r1.applied, true);
    assert.equal(r1.settings.theme, 'pewter');
    assert.equal(r1.settings.darkTheme, 'sapphire');
    assert.equal(r1.settings.lastHostTone, 'light');

    const disk1 = JSON.parse(readFileSync(settingsFile, 'utf8'));
    assert.equal(disk1.theme, 'pewter');
    assert.equal(disk1.lastHostTone, 'light');

    // 3. 重复上报相同 light -> 零变更不重刷磁盘
    const r2 = applyHostThemeToneToFile(settingsFile, 'light');
    assert.equal(r2.ok, true);
    assert.equal(r2.changed, false);
    assert.equal(r2.settings.theme, 'pewter');

    // 4. 宿主切回 dark -> 自动恢复至 darkTheme (sapphire)
    const r3 = applyHostThemeToneToFile(settingsFile, 'dark');
    assert.equal(r3.ok, true);
    assert.equal(r3.changed, true);
    assert.equal(r3.applied, true);
    assert.equal(r3.settings.theme, 'sapphire');
    assert.equal(r3.settings.lastHostTone, 'dark');

    const disk3 = readHudSettings(settingsFile);
    assert.equal(disk3.theme, 'sapphire');
    assert.equal(disk3.darkTheme, 'sapphire');
  });
});

test('关闭 followHostTheme 后：宿主明暗切换绝不覆写用户手动选定主题', () => {
  withTempSettingsFile((settingsFile) => {
    updateHudSettingsFile(settingsFile, {
      followHostTheme: false,
      theme: 'bamboo',
      darkTheme: 'bamboo',
    });

    const rLight = applyHostThemeToneToFile(settingsFile, 'light');
    assert.equal(rLight.ok, true);
    assert.equal(rLight.applied, false);
    assert.equal(rLight.settings.theme, 'bamboo');
    assert.equal(rLight.settings.lastHostTone, 'light');

    const rDark = applyHostThemeToneToFile(settingsFile, 'dark');
    assert.equal(rDark.ok, true);
    assert.equal(rDark.applied, false);
    assert.equal(rDark.settings.theme, 'bamboo');

    // 重新打开跟随并处于 light 态 -> 立刻对齐 lightTheme (pewter)
    updateHudSettingsFile(settingsFile, { followHostTheme: true, hostTone: 'light' });
    const afterReEnable = readHudSettings(settingsFile);
    assert.equal(afterReEnable.followHostTheme, true);
    assert.equal(afterReEnable.theme, 'pewter');
    assert.equal(afterReEnable.darkTheme, 'bamboo');
  });
});

test('保留既有字段且拒收非法 hostTone', () => {
  withTempSettingsFile((settingsFile) => {
    writeFileSync(
      settingsFile,
      JSON.stringify({
        visible: true,
        opacity: 0.85,
        theme: 'smoked',
        collapsedStyle: 'island',
      }),
      'utf8',
    );

    const bad = applyHostThemeToneToFile(settingsFile, 'purple');
    assert.equal(bad.ok, false);
    assert.equal(bad.changed, false);

    const okLight = applyHostThemeToneToFile(settingsFile, 'light');
    assert.equal(okLight.ok, true);
    assert.equal(okLight.settings.opacity, 0.85);
    assert.equal(okLight.settings.collapsedStyle, 'island');
    assert.equal(okLight.settings.darkTheme, 'smoked');
    assert.equal(okLight.settings.theme, 'pewter');
  });
});

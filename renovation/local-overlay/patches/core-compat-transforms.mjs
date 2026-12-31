/**
 * 核心引擎与服务层跨版本兼容 Overlay 变换集：
 * 1. L3 配置透传与共享偏好防清洗（unified-patch-loader.mjs + studio-server.mjs）
 *    确保 shared-user-data/state/ui-preferences.json 中的 l3.sessionStatusGlow、l3.themeVariant、
 *    顶层 themeVariant 以及 plugins.workspaceExplorer / plugins.agyFloatingHud 在新版官方管理台中不被白名单洗掉，并完整注入 app.asar。
 * 2. L2 上游新包（ContextViewer v1.0.12+）运行期冗余脚本裁剪列表对齐（v2.4.0+ 已原生内置 DEFAULT_PRUNED_L2_ASAR_FILES 时自动跳过）。
 * 3. 外置插件 Sidecar 进程识别对齐（process-guard.mjs），确保强关/自愈时精准识别 workspace-explorer 与 agy-floating-hud 子进程。
 * 4. macOS 重签名交换目录隔离保护（atomic-installer.mjs），杜绝签后回收 .swap-old 导致 codesign --strict 报错。
 */

export function transformUnifiedPatchLoader(rawSrc) {
  let src = rawSrc;
  const applied = [];

  // A. L3 sessionStatusGlow + themeVariant 配置透传至 __AGY_STUDIO_LAYER_PREFS__.l3
  if (!src.includes('sessionStatusGlow')) {
    const l4TopbarAnchor =
      "  const l4TopbarThemeSwitcher =\n    r4 && typeof r4.topbarThemeSwitcher === 'boolean' ? r4.topbarThemeSwitcher : true;";
    const l3BlockAnchor = `      hasCustomOptions: Boolean(
        r3 &&
          ['keepNativeCollapse', 'taskbarBadge', 'expandAllProjectConvos', 'sectionQuickCreate'].some(
            (k) => typeof r3[k] === 'boolean'
          )
      ),
      keepNativeCollapse: r3 && typeof r3.keepNativeCollapse === 'boolean' ? r3.keepNativeCollapse : true,
      taskbarBadge: r3 && typeof r3.taskbarBadge === 'boolean' ? r3.taskbarBadge : true,
      expandAllProjectConvos: r3 && typeof r3.expandAllProjectConvos === 'boolean' ? r3.expandAllProjectConvos : false,
      sectionQuickCreate: r3 && typeof r3.sectionQuickCreate === 'boolean' ? r3.sectionQuickCreate : true,`;

    if (src.includes(l4TopbarAnchor) && src.includes(l3BlockAnchor)) {
      src = src.replace(
        l4TopbarAnchor,
        `${l4TopbarAnchor}

  const l3SessionStatusGlow =
    r3 && typeof r3.sessionStatusGlow === 'boolean' ? r3.sessionStatusGlow : true;
  const l3ThemeVariant =
    r3 &&
    typeof r3.themeVariant === 'string' &&
    ['auto', 'onyx-dark', 'smoked-glass', 'midnight-sapphire', 'clean-light'].includes(
      r3.themeVariant.trim().toLowerCase()
    )
      ? r3.themeVariant.trim().toLowerCase()
      : 'auto';`
      );
      src = src.replace(
        l3BlockAnchor,
        `      hasCustomOptions: Boolean(
        r3 &&
          ([
            'keepNativeCollapse',
            'taskbarBadge',
            'expandAllProjectConvos',
            'sectionQuickCreate',
            'sessionStatusGlow',
          ].some((k) => typeof r3[k] === 'boolean') ||
            (typeof r3.themeVariant === 'string' && r3.themeVariant.trim().length > 0))
      ),
      keepNativeCollapse: r3 && typeof r3.keepNativeCollapse === 'boolean' ? r3.keepNativeCollapse : true,
      taskbarBadge: r3 && typeof r3.taskbarBadge === 'boolean' ? r3.taskbarBadge : true,
      expandAllProjectConvos: r3 && typeof r3.expandAllProjectConvos === 'boolean' ? r3.expandAllProjectConvos : false,
      sectionQuickCreate: r3 && typeof r3.sectionQuickCreate === 'boolean' ? r3.sectionQuickCreate : true,
      sessionStatusGlow: l3SessionStatusGlow,
      themeVariant: l3ThemeVariant,`
      );
      applied.push('l3-prefs-passthrough');
    }
  }

  // B. L2 ContextViewer v1.0.12+ 冗余脚本裁剪白名单对齐（v2.4.0+ 已通过 DEFAULT_PRUNED_L2_ASAR_FILES 原生收口 9 项，自动跳过）
  if (!src.includes("'dist/launcher-config.js'") && !src.includes('DEFAULT_PRUNED_L2_ASAR_FILES')) {
    let l2Count = 0;
    const companionLine = "  'dist/meter-cli-companion.js',";
    if (src.includes(companionLine)) {
      src = src.replace(
        companionLine,
        `${companionLine}\n  'dist/launcher-config.js',\n  'dist/native-plugin-installer.js',\n  'dist/cloudcode-proxy.js',`
      );
      l2Count += 1;
    }
    const hasAutostartLine = "    archive.hasFile('dist/autostart.js') ||";
    if (src.includes(hasAutostartLine)) {
      src = src.replace(
        hasAutostartLine,
        `${hasAutostartLine}\n    archive.hasFile('dist/launcher-config.js') ||\n    archive.hasFile('dist/native-plugin-installer.js') ||\n    archive.hasFile('dist/cloudcode-proxy.js') ||`
      );
      l2Count += 1;
    }
    const cleanAutostartLine = "    'dist/autostart.js',\n    'dist/meter-cli-ui.js',";
    if (src.includes(cleanAutostartLine)) {
      src = src.replace(
        cleanAutostartLine,
        `    'dist/autostart.js',\n    'dist/launcher-config.js',\n    'dist/native-plugin-installer.js',\n    'dist/cloudcode-proxy.js',\n    'dist/meter-cli-ui.js',`
      );
      l2Count += 1;
    }
    if (l2Count > 0) {
      applied.push('l2-upstream-prune-compat');
    }
  }

  return { changed: src !== rawSrc, applied, code: src };
}

export function transformPreflightGate(rawSrc) {
  let src = rawSrc;
  const applied = [];

  if (!src.includes("'dist/launcher-config.js'")) {
    const anchor = "      'dist/meter-cli-companion.js',";
    if (src.includes(anchor)) {
      src = src.replace(
        anchor,
        `${anchor}\n      'dist/launcher-config.js',\n      'dist/native-plugin-installer.js',\n      'dist/cloudcode-proxy.js',`
      );
      applied.push('l2-upstream-prune-gate');
    }
  }

  return { changed: src !== rawSrc, applied, code: src };
}

export function transformStudioServerPrefsCompat(rawSrc) {
  let src = rawSrc;
  const applied = [];

  // 1. 保留 normalizeLayersForPrefs 中的 l3.sessionStatusGlow 与 l3.themeVariant
  if (!src.includes('sessionStatusGlow')) {
    const l3NormAnchor = "      expandAllProjectConvos: toStrictBool(r3.expandAllProjectConvos, false),\n      sectionQuickCreate: toStrictBool(r3.sectionQuickCreate, true)";
    if (src.includes(l3NormAnchor)) {
      src = src.replace(
        l3NormAnchor,
        `${l3NormAnchor},
      sessionStatusGlow: toStrictBool(r3.sessionStatusGlow, true),
      themeVariant:
        typeof r3.themeVariant === 'string' &&
        ['auto', 'onyx-dark', 'smoked-glass', 'midnight-sapphire', 'clean-light'].includes(r3.themeVariant.trim().toLowerCase())
          ? r3.themeVariant.trim().toLowerCase()
          : 'auto'`
      );
      applied.push('studio-server-l3-prefs');
    }
  }

  // 2. 保留 normalizePluginsForPrefs 中的外置 workspaceExplorer / agyFloatingHud 配置快照（防止切新版点保存时冲掉共享配置）
  if (!src.includes('workspaceExplorer')) {
    const pluginsReturnAnchor = `  return {
    planTracker,
    codexBridge,
    agyMemory
  };`;
    if (src.includes(pluginsReturnAnchor)) {
      src = src.replace(
        pluginsReturnAnchor,
        `  const preservedWorkspaceExplorer =
    (r.workspaceExplorer && typeof r.workspaceExplorer === 'object' ? r.workspaceExplorer : null) ||
    (p.workspaceExplorer && typeof p.workspaceExplorer === 'object' ? p.workspaceExplorer : null);
  const preservedAgyFloatingHud =
    r.agyFloatingHud !== undefined
      ? r.agyFloatingHud
      : p.agyFloatingHud !== undefined
        ? p.agyFloatingHud
        : undefined;
  return {
    planTracker,
    codexBridge,
    agyMemory,
    ...(preservedWorkspaceExplorer ? { workspaceExplorer: preservedWorkspaceExplorer } : {}),
    ...(preservedAgyFloatingHud !== undefined ? { agyFloatingHud: preservedAgyFloatingHud } : {})
  };`
      );
      applied.push('studio-server-preserve-explorer-prefs');
    }
  }

  return { changed: src !== rawSrc, applied, code: src };
}

export function transformProcessGuardSidecarCompat(rawSrc) {
  if (rawSrc.includes("'workspace-explorer'")) {
    return { changed: false, applied: [], code: rawSrc };
  }

  let src = rawSrc;
  const applied = [];
  const sidecarAnchor = `            item._cmdLower.includes('agy-memory') ||
            item._cmdLower.includes('memory_ui') ||
            item._cmdLower.includes('mcp_server'))));`;

  if (src.includes(sidecarAnchor)) {
    src = src.replace(
      sidecarAnchor,
      `            item._cmdLower.includes('agy-memory') ||
            item._cmdLower.includes('memory_ui') ||
            item._cmdLower.includes('workspace-explorer') ||
            item._cmdLower.includes('explorer_ui') ||
            item._cmdLower.includes('agy-floating-hud') ||
            item._cmdLower.includes('hud_mcp') ||
            item._cmdLower.includes('mcp_server'))));`
    );
    applied.push('process-guard-external-sidecars');
  }

  return { changed: src !== rawSrc, applied, code: src };
}

export function transformBuildSinglefileShortUserCompat(rawSrc) {
  if (rawSrc.includes('host-user-path')) {
    return { changed: false, applied: [], code: rawSrc };
  }

  let src = rawSrc;
  const applied = [];
  const rawUserAnchor = `if (hostUser.length >= 3) {
  const escUser = hostUser.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
  forbiddenPatterns.push({ name: 'host-username', re: new RegExp(escUser, 'i') });
}`;

  if (src.includes(rawUserAnchor)) {
    const replacement = `const hostHome = (os.homedir() || '').trim();
if (hostHome.length >= 5) {
  const escHome = hostHome.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
  const escHomePosix = hostHome.replace(/\\\\/g, '/').replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
  forbiddenPatterns.push({ name: 'host-homedir', re: new RegExp(escHome, 'i') });
  if (escHomePosix !== escHome) {
    forbiddenPatterns.push({ name: 'host-homedir-posix', re: new RegExp(escHomePosix, 'i') });
  }
}
if (hostUser.length >= 2) {
  const escUser = hostUser.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
  /* 精确拦截用户目录路径及完整词边界，避免 3 字母短用户名误杀 dark/markdown 等普通英文词 */
  forbiddenPatterns.push({
    name: 'host-user-path',
    re: new RegExp(\`(?:\\\\/Users\\\\/|\\\\/home\\\\/|[A-Za-z]:\\\\\\\\+Users\\\\\\\\+)\${escUser}(?=[\\\\\\\\/"'\\\\s]|$)\`, 'i')
  });
  forbiddenPatterns.push({
    name: 'host-username',
    re: new RegExp(\`(?:^|[^A-Za-z0-9_-])\${escUser}(?:$|[^A-Za-z0-9_-])\`, 'i')
  });
}`;
    src = src.replace(rawUserAnchor, () => replacement);
    applied.push('build-singlefile-short-username-boundary');
  }

  return { changed: src !== rawSrc, applied, code: src };
}

export function transformAtomicInstallerMacCodesign(rawSrc) {
  if (rawSrc.includes('macExternalSwapDir')) {
    return { changed: false, applied: [], code: rawSrc };
  }

  let src = rawSrc;

  const helperAnchor = 'function isPermissionDeniedError(err) {';
  const installDeclAnchor = '  let macCodesignResult = null;';
  const installSignBlockAnchor = `    // darwin 平台本地重签名与严格校验
    if (shouldRunMacCodesign(paths, options)) {
      recordState('MAC_CODESIGN_START');
      macCodesignResult = resignMacAppBundle(paths.installDir, options);
      recordState('MAC_CODESIGN_VERIFIED', {
        usedNestedFallback: Boolean(macCodesignResult.usedNestedFallback),
      });
    }`;
  const installRollbackAnchor = `        if (plistSwapOldPath && fs.existsSync(plistSwapOldPath)) {
          fs.renameSync(plistSwapOldPath, paths.infoPlistPath);
        }
      }
      if (plistStagingPath && fs.existsSync(plistStagingPath)) {
        moveToRecycleBin(plistStagingPath, recycleOpts);
      }
      if (fs.existsSync(paths.appAsarPath) && movedOrigToSwap) {
        moveToRecycleBin(paths.appAsarPath, recycleOpts);
      }
      if (movedOrigToSwap && fs.existsSync(swapOldPath)) {
        fs.renameSync(swapOldPath, paths.appAsarPath);
      }
      if (fs.existsSync(stagingPath)) {
        moveToRecycleBin(stagingPath, recycleOpts);
      }`;
  const installCleanupAnchor = `  const swapOldTargets = [swapOldPath, ...(movedPlistToSwap && plistSwapOldPath ? [plistSwapOldPath] : [])];
  const { recycleOld, recycledCodeCache } = recycleSwapOldAndCodeCacheTogether(swapOldTargets, cacheOpts);

  // 若本次安装明确关闭了 L1，同步将 resources/.antigravity_chinese_meta.json 残余移入回收站
  let recycledLegacyChineseMeta = null;
  if (!assembled.effectiveLayers.l1) {
    const legacyZhMetaPath = path.join(paths.resourcesDir, '.antigravity_chinese_meta.json');
    if (fs.existsSync(legacyZhMetaPath)) {
      recycledLegacyChineseMeta = moveToRecycleBin(legacyZhMetaPath, recycleOpts);
    }
  }`;

  if (
    !src.includes(helperAnchor) ||
    !src.includes(installDeclAnchor) ||
    !src.includes(installSignBlockAnchor) ||
    !src.includes(installRollbackAnchor) ||
    !src.includes(installCleanupAnchor)
  ) {
    return { changed: false, applied: [], skippedReason: 'upstream-structure-changed', code: rawSrc };
  }

  src = src.replace(
    helperAnchor,
    `function moveSwapFileAcrossVolumesSafe(srcPath, destPath) {
  if (!srcPath || !destPath || srcPath === destPath) return;
  try {
    fs.renameSync(srcPath, destPath);
  } catch (err) {
    if (err && err.code === 'EXDEV') {
      fs.copyFileSync(srcPath, destPath);
      fs.unlinkSync(srcPath);
      return;
    }
    throw err;
  }
}

function cleanupEmptyTempSwapDir(dirPath) {
  if (!dirPath) return;
  try {
    if (fs.existsSync(dirPath) && fs.readdirSync(dirPath).length === 0) {
      fs.rmdirSync(dirPath);
    }
  } catch {}
}

${helperAnchor}`
  );

  src = src.replace(
    installDeclAnchor,
    `${installDeclAnchor}
  let recycledLegacyChineseMeta = null;
  let activeSwapOldPath = swapOldPath;
  let activePlistSwapOldPath = plistSwapOldPath;
  let macExternalSwapDir = null;`
  );

  src = src.replace(
    installSignBlockAnchor,
    `    // 关闭 L1 时在 macOS 重签名前先将 .antigravity_chinese_meta.json 移入回收站，防止签后删文件破坏 CodeResources
    if (!assembled.effectiveLayers.l1) {
      const legacyZhMetaPath = path.join(paths.resourcesDir, '.antigravity_chinese_meta.json');
      if (fs.existsSync(legacyZhMetaPath)) {
        recycledLegacyChineseMeta = moveToRecycleBin(legacyZhMetaPath, recycleOpts);
      }
    }

    // darwin 平台本地重签名与严格校验：重签前将 .swap-old 暂存至包外临时目录，避免被封入 CodeResources
    if (shouldRunMacCodesign(paths, options)) {
      macExternalSwapDir = path.join(os.tmpdir(), \`agy-mac-swap-\${txId}\`);
      fs.mkdirSync(macExternalSwapDir, { recursive: true, mode: 0o700 });
      if (movedOrigToSwap && fs.existsSync(activeSwapOldPath)) {
        const extAsarSwap = path.join(macExternalSwapDir, 'app.asar.swap-old');
        moveSwapFileAcrossVolumesSafe(activeSwapOldPath, extAsarSwap);
        activeSwapOldPath = extAsarSwap;
      }
      if (movedPlistToSwap && activePlistSwapOldPath && fs.existsSync(activePlistSwapOldPath)) {
        const extPlistSwap = path.join(macExternalSwapDir, 'Info.plist.swap-old');
        moveSwapFileAcrossVolumesSafe(activePlistSwapOldPath, extPlistSwap);
        activePlistSwapOldPath = extPlistSwap;
      }
      recordState('MAC_CODESIGN_START');
      macCodesignResult = resignMacAppBundle(paths.installDir, options);
      recordState('MAC_CODESIGN_VERIFIED', {
        usedNestedFallback: Boolean(macCodesignResult.usedNestedFallback),
      });
    }`
  );

  src = src.replace(
    installRollbackAnchor,
    `        if (activePlistSwapOldPath && fs.existsSync(activePlistSwapOldPath)) {
          moveSwapFileAcrossVolumesSafe(activePlistSwapOldPath, paths.infoPlistPath);
        } else if (plistSwapOldPath && fs.existsSync(plistSwapOldPath)) {
          fs.renameSync(plistSwapOldPath, paths.infoPlistPath);
        }
      }
      if (plistStagingPath && fs.existsSync(plistStagingPath)) {
        moveToRecycleBin(plistStagingPath, recycleOpts);
      }
      if (fs.existsSync(paths.appAsarPath) && movedOrigToSwap) {
        moveToRecycleBin(paths.appAsarPath, recycleOpts);
      }
      if (movedOrigToSwap && activeSwapOldPath && fs.existsSync(activeSwapOldPath)) {
        moveSwapFileAcrossVolumesSafe(activeSwapOldPath, paths.appAsarPath);
      } else if (movedOrigToSwap && fs.existsSync(swapOldPath)) {
        fs.renameSync(swapOldPath, paths.appAsarPath);
      }
      if (fs.existsSync(stagingPath)) {
        moveToRecycleBin(stagingPath, recycleOpts);
      }
      cleanupEmptyTempSwapDir(macExternalSwapDir);`
  );

  src = src.replace(
    installCleanupAnchor,
    `  const swapOldTargets = [
    activeSwapOldPath,
    ...(movedPlistToSwap && activePlistSwapOldPath ? [activePlistSwapOldPath] : []),
  ];
  const { recycleOld, recycledCodeCache } = recycleSwapOldAndCodeCacheTogether(swapOldTargets, cacheOpts);
  cleanupEmptyTempSwapDir(macExternalSwapDir);`
  );

  // 同时加固 restore 分支中的 shouldRunMacCodesign（若同样存在原版结构则同步保护）
  const restoreDeclAnchor = '    let macCodesignResult = null;\n    let readbackSha = null;';
  const restoreSignAnchor = `      if (shouldRunMacCodesign(paths, options)) {
        macCodesignResult = resignMacAppBundle(paths.installDir, options);
      }`;
  const restoreCleanupAnchor = `    const swapOldTargets = [swapOldPath, ...(movedPlistToSwap && plistSwapOldPath ? [plistSwapOldPath] : [])];
    const { recycleOld: recycledOld, recycledCodeCache } = recycleSwapOldAndCodeCacheTogether(swapOldTargets, cacheOpts);`;

  if (src.includes(restoreDeclAnchor) && src.includes(restoreSignAnchor) && src.includes(restoreCleanupAnchor)) {
    src = src.replace(
      restoreDeclAnchor,
      `${restoreDeclAnchor}\n    let activeSwapOldPath = swapOldPath;\n    let activePlistSwapOldPath = plistSwapOldPath;\n    let macExternalSwapDir = null;`
    );
    src = src.replace(
      restoreSignAnchor,
      `      if (shouldRunMacCodesign(paths, options)) {
        macExternalSwapDir = path.join(os.tmpdir(), \`agy-mac-swap-\${txId}\`);
        fs.mkdirSync(macExternalSwapDir, { recursive: true, mode: 0o700 });
        if (movedOrigToSwap && fs.existsSync(activeSwapOldPath)) {
          const extAsarSwap = path.join(macExternalSwapDir, 'app.asar.swap-old');
          moveSwapFileAcrossVolumesSafe(activeSwapOldPath, extAsarSwap);
          activeSwapOldPath = extAsarSwap;
        }
        if (movedPlistToSwap && activePlistSwapOldPath && fs.existsSync(activePlistSwapOldPath)) {
          const extPlistSwap = path.join(macExternalSwapDir, 'Info.plist.swap-old');
          moveSwapFileAcrossVolumesSafe(activePlistSwapOldPath, extPlistSwap);
          activePlistSwapOldPath = extPlistSwap;
        }
        macCodesignResult = resignMacAppBundle(paths.installDir, options);
      }`
    );
    src = src.replace(
      restoreCleanupAnchor,
      `    const swapOldTargets = [
      activeSwapOldPath,
      ...(movedPlistToSwap && activePlistSwapOldPath ? [activePlistSwapOldPath] : []),
    ];
    const { recycleOld: recycledOld, recycledCodeCache } = recycleSwapOldAndCodeCacheTogether(swapOldTargets, cacheOpts);
    cleanupEmptyTempSwapDir(macExternalSwapDir);`
    );
  }

  return { changed: src !== rawSrc, applied: ['macos-codesign-swap-guard'], code: src };
}

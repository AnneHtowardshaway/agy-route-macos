#!/usr/bin/env bash
# ==============================================================================
# Workspace Explorer（文件工作台）— 独立外置插件安全部署脚本（macOS / POSIX）
# ==============================================================================
# 约束：
#   1. 100% 移入 ~/.Trash，严禁使用 rm -rf 永久删除任何用户/插件目录；
#   2. 写入 .agy-external-managed 哨兵，脱离官方发行版源码树独立生命周期演进；
#   3. 若检测到旧版 AGY Studio 内置托管的同名 workspace-explorer（.agy-studio-managed），
#      校验 pluginName 一致后自动移入废纸篓平滑迁转为外置托管，绝不误伤其他插件；
#   4. 自动烘焙稳定系统 Node 路径至 agy-node-shim.sh，渲染 sidecar.json 占位符，
#      并以「新者胜、保留面板最新修改」原则无损继承/同步 settings.json。
# ==============================================================================

set -euo pipefail

PLUGIN_NAME="workspace-explorer"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
TARGET_PLUGINS_ROOT="${AGY_PLUGINS_ROOT:-${HOME}/.gemini/config/plugins}"
TARGET_DIR="${TARGET_PLUGINS_ROOT}/${PLUGIN_NAME}"
APP_DATA_DIR="${AGY_APP_DATA_DIR:-${HOME}/.gemini/antigravity}"
DATA_DIR="${APP_DATA_DIR}/plugin_data/${PLUGIN_NAME}"
SETTINGS_FILE="${DATA_DIR}/settings.json"
TRASH_DIR="${AGY_TRASH_DIR:-${HOME}/.Trash}"
EXTERNAL_SENTINEL_NAME=".agy-external-managed"
STUDIO_SENTINEL_NAME=".agy-studio-managed"
SHIM_TEMPLATE="${REPO_DIR}/runtime/agy-node-shim.sh"

ACTION=""
SHARED_PREFS_PATH=""
QUIET="0"

log_info() {
  [ "$QUIET" = "1" ] || printf '[Explorer-Deploy] %s\n' "$1"
}

log_ok() {
  [ "$QUIET" = "1" ] || printf '  ✓ %s\n' "$1"
}

log_warn() {
  printf '  ! %s\n' "$1" >&2
}

log_err() {
  printf '[ERROR] %s\n' "$1" >&2
}

usage() {
  cat <<'EOF'
Workspace Explorer（文件工作台）外置插件安全部署脚本

用法：
  ./scripts/safe-deploy.sh [命令] [选项]

命令：
  --status         查看外置仓库、运行时环境、全局安装态、Sidecar 渲染态与持久化配置
  --install        安全 copy 部署至 ~/.gemini/config/plugins/workspace-explorer 并渲染 Sidecar
  --sync-settings  仅幂等同步/初始化 plugin_data/workspace-explorer/settings.json
  --test           运行外置插件自检单元测试（multi-workspace-and-theme.test.mjs）
  --uninstall      将 ~/.gemini/config/plugins/workspace-explorer 安全移入废纸篓（保留配置与源码）
  -h, --help       显示本帮助信息

选项：
  --shared-prefs <path>  指定 shared-user-data/state/ui-preferences.json，按「新者胜」同步设置
  --quiet                静默模式（仅在告警或报错时输出，供管理器钩子自动调用）
EOF
}

move_to_trash() {
  local src_path="$1"
  [ -e "$src_path" ] || [ -L "$src_path" ] || return 0
  mkdir -p "$TRASH_DIR" 2>/dev/null || true
  local base_name ts dest fallback_dir
  base_name="$(basename "$src_path")"
  ts="$(date +%Y%m%d-%H%M%S)"
  dest="${TRASH_DIR}/${base_name}.agy-explorer-trash-${ts}-$$"
  if mv "$src_path" "$dest" 2>/dev/null; then
    log_ok "已安全移入废纸篓：${dest}（可随时从废纸篓恢复）"
    return 0
  fi
  fallback_dir="$(cd "${REPO_DIR}/../.." 2>/dev/null && pwd || true)/shared-user-data/backups-archive/trash-fallback"
  if [ -n "$fallback_dir" ] && mkdir -p "$fallback_dir" 2>/dev/null && mv "$src_path" "${fallback_dir}/${base_name}.${ts}-$$" 2>/dev/null; then
    log_ok "已安全归档至备份回收区：${fallback_dir}/${base_name}.${ts}-$$"
    return 0
  fi
  log_err "无法将 ${src_path} 移入废纸篓（当前环境可能无全局插件目录写权限，请在终端直接运行 ./agy-studio.command explorer-install）"
  return 1
}

RUNTIME_BIN=""
RUNTIME_USE_ELECTRON_NODE="0"
STABLE_SYSTEM_NODE=""

is_ephemeral_node_path() {
  case "$1" in
    *fnm_multishells*|*/tmp/*|*/var/folders/*) return 0 ;;
    *) return 1 ;;
  esac
}

probe_node_ge20() {
  local cand="$1"
  [ -n "$cand" ] && [ -f "$cand" ] && [ -x "$cand" ] || return 1
  "$cand" -e "const m=parseInt(process.versions.node,10);process.exit(m>=20?0:1);" </dev/null >/dev/null 2>&1
}

probe_node_sqlite() {
  local cand="$1"
  [ -n "$cand" ] && [ -f "$cand" ] && [ -x "$cand" ] || return 1
  "$cand" -e "const m=parseInt(process.versions.node,10);if(!(m>=20))process.exit(1);require('node:sqlite');" </dev/null >/dev/null 2>&1
}

discover_runtime() {
  local cand=""
  for cand in \
    "/opt/homebrew/bin/node" \
    "/usr/local/bin/node" \
    "${HOME:-}/.volta/bin/node" \
    "${HOME:-}/.asdf/shims/node" \
    "${HOME:-}/.mise/shims/node"
  do
    if probe_node_ge20 "$cand"; then
      RUNTIME_BIN="$cand"
      RUNTIME_USE_ELECTRON_NODE="0"
      if ! is_ephemeral_node_path "$cand" && probe_node_sqlite "$cand"; then
        STABLE_SYSTEM_NODE="$cand"
      fi
      return 0
    fi
  done

  local best_vm="" best_major=0 vm_cand="" vm_major=""
  if [ -n "${HOME:-}" ]; then
    for vm_cand in \
      "$HOME/.local/share/fnm/node-versions"/*/installation/bin/node \
      "$HOME/.nvm/versions/node"/*/bin/node
    do
      [ -f "$vm_cand" ] && [ -x "$vm_cand" ] || continue
      vm_major="$("$vm_cand" -p "process.versions.node.split('.')[0]" 2>/dev/null | tr -d '\r\n' || true)"
      case "$vm_major" in
        ''|*[!0-9]*) continue ;;
      esac
      if [ "$vm_major" -ge 20 ] 2>/dev/null && [ "$vm_major" -ge "$best_major" ] 2>/dev/null; then
        best_major="$vm_major"
        best_vm="$vm_cand"
      fi
    done
  fi
  if [ -n "$best_vm" ]; then
    RUNTIME_BIN="$best_vm"
    RUNTIME_USE_ELECTRON_NODE="0"
    if probe_node_sqlite "$best_vm"; then
      STABLE_SYSTEM_NODE="$best_vm"
    fi
    return 0
  fi

  local path_node=""
  path_node="$(command -v node 2>/dev/null || true)"
  if [ -n "$path_node" ] && probe_node_ge20 "$path_node"; then
    RUNTIME_BIN="$path_node"
    RUNTIME_USE_ELECTRON_NODE="0"
    if ! is_ephemeral_node_path "$path_node" && probe_node_sqlite "$path_node"; then
      STABLE_SYSTEM_NODE="$path_node"
    fi
    return 0
  fi

  local app_cand="" helper_cand=""
  for app_cand in \
    "${AGY_CLIENT_APP:-}" \
    "/Applications/Antigravity.app" \
    "${HOME:-}/Applications/Antigravity.app" \
    "/Applications/Google Antigravity.app"
  do
    [ -n "$app_cand" ] && [ -d "$app_cand/Contents" ] || continue
    for helper_cand in \
      "$app_cand/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper" \
      "$app_cand/Contents/MacOS/Antigravity"
    do
      if [ -f "$helper_cand" ] && [ -x "$helper_cand" ]; then
        RUNTIME_BIN="$helper_cand"
        RUNTIME_USE_ELECTRON_NODE="1"
        return 0
      fi
    done
  done
  return 1
}

run_node() {
  if [ "$RUNTIME_USE_ELECTRON_NODE" = "1" ]; then
    env \
      ELECTRON_RUN_AS_NODE="1" \
      ELECTRON_NO_ASAR="1" \
      ELECTRON_NO_ATTACH_CONSOLE="1" \
      "$RUNTIME_BIN" "$@"
  else
    "$RUNTIME_BIN" "$@"
  fi
}

get_file_stamp() {
  local target_file="$1"
  [ -f "$target_file" ] || return 1
  stat -f "%z:%m" "$target_file" 2>/dev/null || stat -c "%s:%Y" "$target_file" 2>/dev/null || return 1
}

read_repo_version() {
  run_node - "${REPO_DIR}/plugin.json" <<'NODE_EOF'
const fs = require('node:fs');
try {
  const pkg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  process.stdout.write(String(pkg.version || '1.1.0'));
} catch {
  process.stdout.write('1.1.0');
}
NODE_EOF
}

verify_existing_target_ownership() {
  local dir_path="$1"
  if [ ! -e "$dir_path" ] && [ ! -L "$dir_path" ]; then
    printf 'not-installed'
    return 0
  fi
  if [ -L "$dir_path" ]; then
    printf 'symlink'
    return 0
  fi
  run_node - "$dir_path" "$PLUGIN_NAME" "$EXTERNAL_SENTINEL_NAME" "$STUDIO_SENTINEL_NAME" <<'NODE_EOF'
const fs = require('node:fs');
const path = require('node:path');
const [dir, pluginName, extSentinel, studioSentinel] = process.argv.slice(2);

function checkJsonSentinel(file) {
  const p = path.join(dir, file);
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return { invalid: true };
  }
}

const ext = checkJsonSentinel(extSentinel);
if (ext && ext.pluginName === pluginName) {
  process.stdout.write('external-owned');
  process.exit(0);
}
const stu = checkJsonSentinel(studioSentinel);
if (stu && stu.pluginName === pluginName) {
  process.stdout.write('studio-owned-migrate');
  process.exit(0);
}
const pkgPath = path.join(dir, 'plugin.json');
const shimPath = path.join(dir, 'agy-node-shim.sh');
if (fs.existsSync(pkgPath) && fs.existsSync(shimPath)) {
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (pkg && pkg.name === pluginName) {
      process.stdout.write('legacy-owned');
      process.exit(0);
    }
  } catch {}
}
process.stdout.write('unmanaged-conflict');
NODE_EOF
}

sync_explorer_settings() {
  mkdir -p "$DATA_DIR"
  run_node --input-type=module - "$REPO_DIR" "$SETTINGS_FILE" "$SHARED_PREFS_PATH" <<'NODE_EOF'
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const [repoDir, settingsFile, sharedPrefsPath] = process.argv.slice(2);
const settingsModUrl = pathToFileURL(path.join(repoDir, 'lib', 'settings.mjs')).href;
const {
  readExplorerSettings,
  writeExplorerSettings,
  normalizeThemeVariant,
} = await import(settingsModUrl);

const current = readExplorerSettings({ settingsPath: settingsFile });
let sharedCandidate = null;
let sharedThemeFallback = '';

if (sharedPrefsPath && fs.existsSync(sharedPrefsPath)) {
  try {
    const raw = JSON.parse(fs.readFileSync(sharedPrefsPath, 'utf8'));
    const root = raw && raw.payload && typeof raw.payload === 'object' ? raw.payload : raw;
    if (root && typeof root.themeVariant === 'string') {
      sharedThemeFallback = root.themeVariant;
    }
    const we = root?.plugins?.workspaceExplorer || root?.customPreset?.plugins?.workspaceExplorer;
    if (we && we.settings && typeof we.settings === 'object' && !Array.isArray(we.settings)) {
      sharedCandidate = we.settings;
    }
  } catch {}
}

if (!current.exists) {
  const seed = sharedCandidate
    ? { ...sharedCandidate }
    : (sharedThemeFallback ? { themeVariant: normalizeThemeVariant(sharedThemeFallback, 'follow-host') } : {});
  writeExplorerSettings(seed, { settingsPath: settingsFile, updatedBy: 'external-deploy' });
  process.stdout.write('initialized');
} else if (sharedCandidate) {
  const curTs = Number(current.settings?.updatedAt || 0);
  const candTs = Number(sharedCandidate.updatedAt || 0);
  if (candTs > curTs) {
    writeExplorerSettings(sharedCandidate, {
      settingsPath: settingsFile,
      mergeExisting: true,
      updatedBy: sharedCandidate.updatedBy || 'shared-prefs-sync',
    });
    process.stdout.write('synced-from-newer-shared-prefs');
  } else {
    process.stdout.write('kept-existing');
  }
} else {
  process.stdout.write('kept-existing');
}
NODE_EOF
}

write_baked_shim_and_render_sidecar() {
  local target_dir="$1"
  local baked_node="" baked_stamp=""
  if [ -n "$STABLE_SYSTEM_NODE" ]; then
    baked_node="$STABLE_SYSTEM_NODE"
    baked_stamp="$(get_file_stamp "$STABLE_SYSTEM_NODE" || true)"
  fi

  run_node - "$SHIM_TEMPLATE" "$target_dir" "$baked_node" "$baked_stamp" <<'NODE_EOF'
const fs = require('node:fs');
const path = require('node:path');
const [shimTplPath, targetDir, bakedNode, bakedStamp] = process.argv.slice(2);

let shimRaw = fs.readFileSync(shimTplPath, 'utf8').replace(/\r\n/g, '\n');
if (bakedNode && bakedStamp && !/["`$\\\r\n\0]/.test(bakedNode)) {
  shimRaw = shimRaw
    .replace(/^AGY_BAKED_NODE=""\s*$/m, `AGY_BAKED_NODE="${bakedNode}"`)
    .replace(/^AGY_BAKED_STAMP=""\s*$/m, `AGY_BAKED_STAMP="${bakedStamp}"`);
}
const shimDest = path.join(targetDir, 'agy-node-shim.sh');
fs.writeFileSync(shimDest, shimRaw, { encoding: 'utf8', mode: 0o755 });

const sidecarJsonPath = path.join(targetDir, 'sidecars', 'explorer_ui', 'sidecar.json');
const rawSidecar = fs.readFileSync(sidecarJsonPath, 'utf8');
const rendered = rawSidecar.split('{{NODE_COMMAND}}').join(shimDest);
const parsed = JSON.parse(rendered);
if (!parsed.command || String(parsed.command).includes('{{')) {
  throw new Error('sidecar.json 占位符渲染未闭合');
}
const entryPath = path.join(path.dirname(sidecarJsonPath), parsed.args?.[0] || 'main.mjs');
if (!fs.existsSync(entryPath)) {
  throw new Error(`Sidecar 入口脚本缺失: ${entryPath}`);
}
fs.writeFileSync(sidecarJsonPath, JSON.stringify(parsed, null, 2) + '\n', 'utf8');
NODE_EOF
  chmod +x "${target_dir}/agy-node-shim.sh"
}

write_external_sentinel() {
  local dest_dir="$1"
  local ver="$2"
  local now_iso
  now_iso="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  cat > "${dest_dir}/${EXTERNAL_SENTINEL_NAME}" <<EOF
{
  "managedBy": "agy-external-plugin",
  "schemaVersion": 1,
  "pluginName": "${PLUGIN_NAME}",
  "version": "${ver}",
  "mode": "copy",
  "sourceRepo": "${REPO_DIR}",
  "deployedAt": "${now_iso}"
}
EOF
}

run_status() {
  local ver
  ver="$(read_repo_version)"
  printf '  • 外置源码仓库 : %s (v%s)\n' "$REPO_DIR" "$ver"
  if [ -n "$STABLE_SYSTEM_NODE" ]; then
    printf '  • Node 运行时  : ✅ 稳定系统 Node (%s)\n' "$STABLE_SYSTEM_NODE"
  else
    printf '  • Node 运行时  : ✅ 宿主零锁回退 (%s)\n' "$RUNTIME_BIN"
  fi

  if [ -e "$TARGET_DIR" ] || [ -L "$TARGET_DIR" ]; then
    local mode_label="copy"
    [ -L "$TARGET_DIR" ] && mode_label="symlink -> $(readlink "$TARGET_DIR" 2>/dev/null || true)"
    local sentinel_label="无哨兵"
    if [ -f "${TARGET_DIR}/${EXTERNAL_SENTINEL_NAME}" ]; then
      sentinel_label="已写入 ${EXTERNAL_SENTINEL_NAME}（独立外置托管）"
    elif [ -f "${TARGET_DIR}/${STUDIO_SENTINEL_NAME}" ]; then
      sentinel_label="旧版 ${STUDIO_SENTINEL_NAME}（运行 explorer-install 可一键转为外置托管）"
    fi
    local sidecar_ok="需检查"
    if [ -f "${TARGET_DIR}/sidecars/explorer_ui/sidecar.json" ] && [ -x "${TARGET_DIR}/agy-node-shim.sh" ]; then
      if ! grep -q '{{' "${TARGET_DIR}/sidecars/explorer_ui/sidecar.json" 2>/dev/null; then
        sidecar_ok="✅ Shim 与 Sidecar 就绪"
      fi
    fi
    printf '  • 全局插件状态 : ✅ 已安装于 %s [%s | %s]\n' "$TARGET_DIR" "$mode_label" "$sentinel_label"
    printf '  • Sidecar 入口 : %s\n' "$sidecar_ok"
  else
    printf '  • 全局插件状态 : 未安装（目标路径：%s）\n' "$TARGET_DIR"
  fi

  if [ -f "$SETTINGS_FILE" ]; then
    local theme_info
    theme_info="$(run_node - "$SETTINGS_FILE" <<'NODE_EOF'
const fs = require('node:fs');
try {
  const s = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  process.stdout.write(`theme=${s.themeVariant || 'follow-host'}, openInHostTab=${s.openInHostTab !== false}`);
} catch {
  process.stdout.write('解析异常');
}
NODE_EOF
)"
    printf '  • 持久化配置档 : ✅ %s (%s)\n' "$SETTINGS_FILE" "$theme_info"
  else
    printf '  • 持久化配置档 : 尚未生成（部署时自动初始化至 %s）\n' "$SETTINGS_FILE"
  fi
}

run_install() {
  local ver ownership
  ver="$(read_repo_version)"
  ownership="$(verify_existing_target_ownership "$TARGET_DIR")"

  if [ "$ownership" = "unmanaged-conflict" ]; then
    log_err "目标目录 ${TARGET_DIR} 缺少已知托管哨兵，疑似手工自建目录，已拒绝自动覆盖（请先手动移至废纸篓）。"
    return 1
  fi

  if [ "$ownership" = "studio-owned-migrate" ]; then
    log_info "检测到旧版 Studio 内置托管副本，正将其安全移入废纸篓并迁转为独立外置插件仓托管..."
  fi

  mkdir -p "$TARGET_PLUGINS_ROOT" "$DATA_DIR"

  if [ -e "$TARGET_DIR" ] || [ -L "$TARGET_DIR" ]; then
    move_to_trash "$TARGET_DIR"
  fi

  mkdir -p "$TARGET_DIR"
  rsync -a \
    --exclude '.git' \
    --exclude '.DS_Store' \
    --exclude '__pycache__' \
    --exclude 'tests' \
    --exclude 'scripts' \
    --exclude 'runtime' \
    --exclude 'install.sh' \
    --exclude 'README.md' \
    "${REPO_DIR}/" "${TARGET_DIR}/"

  write_baked_shim_and_render_sidecar "$TARGET_DIR"
  write_external_sentinel "$TARGET_DIR" "$ver"

  local sync_state
  sync_state="$(sync_explorer_settings)"

  log_ok "已部署 Workspace Explorer v${ver} 至：${TARGET_DIR}（${EXTERNAL_SENTINEL_NAME}）"
  log_ok "配置状态：${sync_state}（${SETTINGS_FILE}）"
}

run_uninstall() {
  log_info "正在卸载外置插件 ${PLUGIN_NAME}（所有清理均移入废纸篓）..."
  if [ ! -e "$TARGET_DIR" ] && [ ! -L "$TARGET_DIR" ]; then
    log_ok "全局插件目录不存在，无需清理：${TARGET_DIR}"
    return 0
  fi
  local ownership
  ownership="$(verify_existing_target_ownership "$TARGET_DIR")"
  if [ "$ownership" = "unmanaged-conflict" ]; then
    log_err "目标目录缺少受管哨兵，已拒绝移除：${TARGET_DIR}"
    return 1
  fi
  move_to_trash "$TARGET_DIR"
  log_ok "卸载完成（持久化配置保留于 ${SETTINGS_FILE}，源码保留于 ${REPO_DIR}）"
}

run_tests() {
  local test_file="${REPO_DIR}/tests/multi-workspace-and-theme.test.mjs"
  if [ ! -f "$test_file" ]; then
    log_err "未找到测试文件：${test_file}"
    return 1
  fi
  log_info "正在运行 Workspace Explorer 外置仓单元测试..."
  run_node --test "$test_file"
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --status|--install|--sync-settings|--test|--uninstall)
      ACTION="$1"
      shift
      ;;
    --shared-prefs)
      if [ "$#" -ge 2 ]; then
        SHARED_PREFS_PATH="$2"
        shift 2
      else
        shift
      fi
      ;;
    --shared-prefs=*)
      SHARED_PREFS_PATH="${1#--shared-prefs=}"
      shift
      ;;
    --quiet)
      QUIET="1"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      log_err "未知参数：$1"
      usage >&2
      exit 1
      ;;
  esac
done

if ! discover_runtime; then
  log_err "未检测到 Node.js (>=20) 或 Antigravity.app 运行时，无法执行。"
  exit 1
fi

case "${ACTION:-}" in
  --status)
    run_status
    ;;
  --install)
    run_install
    ;;
  --sync-settings)
    state="$(sync_explorer_settings)"
    log_ok "设置同步完成：${state} (${SETTINGS_FILE})"
    ;;
  --test)
    run_tests
    ;;
  --uninstall)
    run_uninstall
    ;;
  *)
    usage >&2
    exit 1
    ;;
esac

#!/bin/zsh
# ==============================================================================
# AGY Studio macOS 跨版本一次性配置 & 权限继承升级管理器 (Universal Kit v2.1.0)
# ==============================================================================
# 设计原则：
#   1. 程序与数据物理分离：所有持久化配置、纯净母本(baselines)、私密规则、
#      侧栏分组镜像与升级前快照统一收口在 <WORKSPACE>/shared-user-data/。
#   2. 零修改发行版源码：通过相对符号链接 <发行版>/user-data -> ../shared-user-data
#      与 <WORKSPACE>/current -> <最新发行版目录>，透明兼容官方全部脚本与未来任意版本。
#   3. 零硬编码路径：全部基于脚本自身目录动态解析，移动或重命名工作区永不断链。
#   4. macOS 权限友好：自动清除 Keka/浏览器 quarantine 隔离属性；终端同进程树托管
#      studio-server（不 nohup 断链），一次授予终端「App 管理」权限即可终身复用。
#   5. 零永久删除：所有替换/清理动作一律备份至 backups-archive 或移入 ~/.Trash。
# ==============================================================================

if [ -n "${ZSH_VERSION:-}" ]; then
  emulate -L sh
  setopt NO_NOMATCH 2>/dev/null || true
fi
set -u

KIT_ENGINE_VERSION="2.1.0"

# ---------- 通用工具函数 ----------

resolve_self_dir() {
  target="$1"
  hops=0
  while [ -L "$target" ] && [ "$hops" -lt 16 ]; do
    dir="$(cd -P "$(dirname "$target")" >/dev/null 2>&1 && pwd)" || break
    link="$(readlink "$target" 2>/dev/null || true)"
    [ -n "$link" ] || break
    case "$link" in
      /*) target="$link" ;;
      *) target="$dir/$link" ;;
    esac
    hops=$((hops + 1))
  done
  cd -P "$(dirname "$target")" >/dev/null 2>&1 && pwd
}

WORKSPACE_DIR="$(resolve_self_dir "$0")"
if [ -z "${WORKSPACE_DIR:-}" ]; then
  printf '[ERROR] 无法定位 AGY Studio 管理脚本所在目录。\n' >&2
  exit 1
fi

SHARED_DATA_DIR="$WORKSPACE_DIR/shared-user-data"
CURRENT_LINK="$WORKSPACE_DIR/current"
TRASH_DIR="${AGY_TRASH_DIR:-${HOME:-}/.Trash}"
EXTERNAL_HUD_DIR="$WORKSPACE_DIR/external-plugins/agy-floating-hud"
EXTERNAL_HUD_DEPLOY="$EXTERNAL_HUD_DIR/scripts/safe-deploy.sh"
EXTERNAL_EXPLORER_DIR="$WORKSPACE_DIR/external-plugins/workspace-explorer"
EXTERNAL_EXPLORER_DEPLOY="$EXTERNAL_EXPLORER_DIR/scripts/safe-deploy.sh"
LOCAL_OVERLAY_DIR="$WORKSPACE_DIR/local-overlay"
LOCAL_OVERLAY_SCRIPT="$LOCAL_OVERLAY_DIR/apply-overlay.mjs"
PLUGIN_DATA_ROOT="${AGY_APP_DATA_DIR:-${HOME:-}/.gemini/antigravity}/plugin_data"

log_info() {
  printf '[AGY-Manager] %s\n' "$1"
}

log_ok() {
  printf '  ✓ %s\n' "$1"
}

log_warn() {
  printf '  ! %s\n' "$1" >&2
}

log_err() {
  printf '[ERROR] %s\n' "$1" >&2
}

move_to_trash() {
  src_path="$1"
  [ -e "$src_path" ] || [ -L "$src_path" ] || return 0
  mkdir -p "$TRASH_DIR" 2>/dev/null || true
  base_name="$(basename "$src_path")"
  ts="$(date +%Y%m%d-%H%M%S)"
  dest="$TRASH_DIR/${base_name}.agy-trash-${ts}-$$"
  mv "$src_path" "$dest" 2>/dev/null || {
    fallback_dir="$SHARED_DATA_DIR/backups-archive/trash-fallback"
    mkdir -p "$fallback_dir" 2>/dev/null || true
    mv "$src_path" "$fallback_dir/${base_name}.${ts}-$$" 2>/dev/null || true
  }
}

print_usage() {
  cat <<'EOF'
AGY Studio macOS 跨版本一键继承与升级管理器

用法：
  ./agy-studio.command [命令] [选项]
  ./agy-studio-manager.sh [命令] [选项]

常用命令（不传命令时默认执行 up）：
  up | launch          自动识别/解压最高版本 → 去隔离 → 自动重放 local-overlay → 挂接共享配置 → 打开新版管理台
  sync                 仅完成自动识别/解压、去隔离、自动重放 local-overlay、挂接共享数据与切 current，不启动服务
  apply                全自动 CLI 继承升级：调用新版完整安装链路应用 L1–L6、受管/外置插件、实验特性与规则，并验签
  heal                 客户端升级自愈：按共享偏好防降级原位自愈补丁并拉起 Antigravity（同进程树复用终端权限）
  status               全景只读体检：查看所有发行版、当前指针、共享仓资产、Overlay、外置插件与签名状态
  use <版本号>         切换/回滚到指定版本（如 use v2.3.0 或 use v2.3.1），共享配置无缝保留
  restore              使用共享纯净母本一键还原 Antigravity.app 为官方纯净原版
  overlay-status       查看目标发行版的 Local Overlay（左栏四色光条与兼容补丁）叠加状态
  overlay-apply        手动对目标发行版执行 Local Overlay 幂等重放（支持配合 --dry-run 预检）
  overlay-revert       一键将目标发行版还原为官方原版解压态（原备份自动移入废纸篓）
  explorer-status      外置插件 Workspace Explorer（文件工作台）状态体检
  explorer-install     安全部署/升级外置插件 Workspace Explorer 至全局目录并无损同步设置
  explorer-test        运行外置插件 Workspace Explorer 单元测试
  explorer-uninstall   将全局 Workspace Explorer 目录移入废纸篓（保留持久化设置与外置源码）
  hud-status           外置插件 AGY Floating HUD 状态体检（仓库、Xcode 许可、构建指纹与安装态）
  hud-install          编译并安全部署外置插件 AGY Floating HUD（部署前自动跑低 CPU 守护测试并保存配置快照）
  hud-rebuild          强制重新编译 AgyFloatingHud.app 并重新部署（部署前自动跑低 CPU 守护测试并保存配置快照）
  hud-test             运行外置插件 AGY Floating HUD 低 CPU 守护与功能单元测试
  hud-uninstall        停止悬浮窗并将外置插件目录移入废纸篓（保留配置与外置源码）
  help                 显示本帮助信息

常用选项：
  --version <vX.Y.Z>   指定目标版本（可与 up / sync / apply / use / overlay-* 搭配）
  --sync-only          等价于 sync 命令
  --apply              等价于 apply 命令
  --dry-run            配合 apply / heal / overlay-apply 使用：仅执行纯内存门禁或干跑预检
  --no-overlay         跳过 prepare_release 阶段的 local-overlay 自动重放钩子
  --force-close        配合 apply 使用：若 Antigravity 正在运行则先内存预检通过后再安全关闭
  --relaunch           配合 apply 使用：安装验签完成后自动重新打开 Antigravity
  --restart            强制重启当前版本的管理台服务（不复用已有同版后台进程）
  --no-open            启动管理台后不自动弹出浏览器
  --no-launch          配合 heal / hud-install / hud-rebuild 使用：执行后不自动启动客户端或悬浮窗
  --port <端口>        指定本地管理台端口（默认 0 自动分配随机空闲端口）
  --launch             配合 use <版本号> 使用：切完版本后直接启动该版本管理台

示例：
  双击 agy-studio.command                      # 平时日常打开 / 新版放入后一键继承并打开管理台
  ./agy-studio.command sync                    # 仅接入最新版并继承配置，暂不启动网页
  ./agy-studio.command apply --dry-run         # 用继承配置干跑新版四道门禁（只读）
  ./agy-studio.command apply                   # 全自动一键应用新版补丁、插件、实验特性与规则（需先退出 Antigravity）
  ./agy-studio.command heal                    # Antigravity 官方自动更新后，一键原位自愈恢复补丁并拉起客户端
  ./agy-studio.command use v1.9.6 --launch     # 一键回滚切回指定旧版并打开管理台
  ./agy-studio.command status                  # 查看当前版本、母本、外置 HUD 与签名体检报告
  ./agy-studio.command hud-status              # 检查外置 AGY Floating HUD 环境与安装状态
  ./agy-studio.command hud-install             # 编译并安全安装外置 AGY Floating HUD
EOF
}

# ---------- 参数解析 ----------

COMMAND=""
TARGET_VERSION_ARG=""
DRY_RUN="0"
FORCE_CLOSE="0"
RELAUNCH="0"
FORCE_RESTART="0"
NO_OPEN_BROWSER="${AGY_NO_OPEN_BROWSER:-0}"
PORT_ARG="0"
LAUNCH_AFTER_USE="0"
HUD_NO_LAUNCH="0"
SKIP_LOCAL_OVERLAY="${AGY_SKIP_LOCAL_OVERLAY:-0}"
EXTRA_ARGS=""

while [ "$#" -gt 0 ]; do
  case "$1" in
    up|launch|sync|apply|heal|status|use|restore|overlay-status|overlay-apply|overlay-revert|explorer-status|explorer-install|explorer-test|explorer-uninstall|hud-status|hud-install|hud-rebuild|hud-test|hud-uninstall|help)
      if [ -z "$COMMAND" ]; then
        COMMAND="$1"
        shift
        if [ "$COMMAND" = "use" ] && [ "$#" -gt 0 ]; then
          case "$1" in
            -*) ;;
            *)
              TARGET_VERSION_ARG="$1"
              shift
              ;;
          esac
        fi
      else
        shift
      fi
      ;;
    --help|-h)
      print_usage
      exit 0
      ;;
    --sync-only)
      COMMAND="sync"
      shift
      ;;
    --apply)
      COMMAND="apply"
      shift
      ;;
    --version)
      if [ "$#" -ge 2 ]; then
        TARGET_VERSION_ARG="$2"
        shift 2
      else
        shift
      fi
      ;;
    --version=*)
      TARGET_VERSION_ARG="${1#--version=}"
      shift
      ;;
    --dry-run)
      DRY_RUN="1"
      shift
      ;;
    --no-overlay)
      SKIP_LOCAL_OVERLAY="1"
      shift
      ;;
    --force-close)
      FORCE_CLOSE="1"
      shift
      ;;
    --relaunch)
      RELAUNCH="1"
      shift
      ;;
    --restart)
      FORCE_RESTART="1"
      shift
      ;;
    --no-open)
      NO_OPEN_BROWSER="1"
      shift
      ;;
    --no-launch)
      HUD_NO_LAUNCH="1"
      shift
      ;;
    --launch)
      LAUNCH_AFTER_USE="1"
      shift
      ;;
    --port)
      if [ "$#" -ge 2 ]; then
        PORT_ARG="$2"
        shift 2
      else
        shift
      fi
      ;;
    --port=*)
      PORT_ARG="${1#--port=}"
      shift
      ;;
    *)
      if [ -z "$EXTRA_ARGS" ]; then
        EXTRA_ARGS="$1"
      else
        EXTRA_ARGS="$EXTRA_ARGS $1"
      fi
      shift
      ;;
  esac
done

[ -n "$COMMAND" ] || COMMAND="up"

if [ "$COMMAND" = "help" ]; then
  print_usage
  exit 0
fi

# ---------- 三级 Node 运行时探测（与官方 mac 启动器同源） ----------

RUNTIME_KIND=""
RUNTIME_BIN=""
RUNTIME_USE_ELECTRON_NODE="0"

probe_node_ge20() {
  cand="$1"
  [ -n "$cand" ] && [ -f "$cand" ] && [ -x "$cand" ] || return 1
  major="$("$cand" -p "process.versions.node.split('.')[0]" 2>/dev/null | tr -d '\r\n' || true)"
  case "$major" in
    ''|*[!0-9]*) return 1 ;;
  esac
  [ "$major" -ge 20 ] 2>/dev/null
}

discover_node_runtime() {
  if [ "${AGY_FORCE_NO_SYSTEM_NODE:-0}" != "1" ]; then
    path_node="$(command -v node 2>/dev/null || true)"
    for fixed_cand in \
      "$path_node" \
      "/opt/homebrew/bin/node" \
      "/usr/local/bin/node" \
      "${HOME:-}/.volta/bin/node" \
      "${HOME:-}/.asdf/shims/node" \
      "${HOME:-}/.mise/shims/node"
    do
      if probe_node_ge20 "$fixed_cand"; then
        RUNTIME_BIN="$fixed_cand"
        RUNTIME_KIND="system-node"
        RUNTIME_USE_ELECTRON_NODE="0"
        return 0
      fi
    done

    best_vm_node=""
    best_vm_major=0
    if [ -n "${HOME:-}" ]; then
      for vm_cand in \
        "$HOME/.nvm/versions/node"/*/bin/node \
        "$HOME/.local/share/fnm/node-versions"/*/installation/bin/node
      do
        [ -f "$vm_cand" ] && [ -x "$vm_cand" ] || continue
        vm_major="$("$vm_cand" -p "process.versions.node.split('.')[0]" 2>/dev/null | tr -d '\r\n' || true)"
        case "$vm_major" in
          ''|*[!0-9]*) continue ;;
        esac
        if [ "$vm_major" -ge 20 ] 2>/dev/null && [ "$vm_major" -ge "$best_vm_major" ] 2>/dev/null; then
          best_vm_major="$vm_major"
          best_vm_node="$vm_cand"
        fi
      done
    fi

    if [ -n "$best_vm_node" ]; then
      RUNTIME_BIN="$best_vm_node"
      RUNTIME_KIND="system-node"
      RUNTIME_USE_ELECTRON_NODE="0"
      return 0
    fi
  fi

  for app_cand in \
    "${AGY_CLIENT_APP:-}" \
    "/Applications/Antigravity.app" \
    "${HOME:-}/Applications/Antigravity.app" \
    "/Applications/Google Antigravity.app"
  do
    [ -n "$app_cand" ] && [ -d "$app_cand/Contents" ] || continue
    info_plist="$app_cand/Contents/Info.plist"
    src_stamp="unknown"
    if [ -f "$info_plist" ]; then
      src_stamp="$(stat -f '%z:%m' "$info_plist" 2>/dev/null || wc -c < "$info_plist" 2>/dev/null | tr -d ' \r\n' || printf 'present')"
    fi

    runtime_base="${TMPDIR:-/tmp}/agy-studio-runtime"
    runtime_app="$runtime_base/Antigravity.app"
    stamp_file="$runtime_base/antigravity-app.stamp"
    mkdir -p "$runtime_base" 2>/dev/null || true

    need_clone="0"
    if [ ! -d "$runtime_app/Contents" ]; then
      need_clone="1"
    else
      cached_stamp="$(cat "$stamp_file" 2>/dev/null || true)"
      if [ "$cached_stamp" != "$src_stamp" ]; then
        need_clone="1"
      fi
    fi

    if [ "$need_clone" = "1" ]; then
      if [ -e "$runtime_app" ]; then
        move_to_trash "$runtime_app"
      fi
      if cp -cR "$app_cand" "$runtime_app" 2>/dev/null || cp -R "$app_cand" "$runtime_app" 2>/dev/null; then
        xattr -cr "$runtime_app" >/dev/null 2>&1 || true
        printf '%s\n' "$src_stamp" > "$stamp_file" 2>/dev/null || true
      fi
    fi

    probe_root="$runtime_app"
    [ -d "$probe_root/Contents" ] || probe_root="$app_cand"

    for helper_cand in \
      "$probe_root/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper" \
      "$probe_root/Contents/Frameworks/Antigravity Helper (Plugin).app/Contents/MacOS/Antigravity Helper (Plugin)" \
      "$probe_root/Contents/MacOS/Antigravity"
    do
      if [ -f "$helper_cand" ] && [ -x "$helper_cand" ]; then
        RUNTIME_BIN="$helper_cand"
        RUNTIME_KIND="antigravity-helper-electron-node"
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
      AGY_STUDIO_EDITION="portable" \
      ELECTRON_RUN_AS_NODE="1" \
      ELECTRON_NO_ASAR="1" \
      ELECTRON_NO_ATTACH_CONSOLE="1" \
      "$RUNTIME_BIN" "$@"
  else
    env \
      AGY_STUDIO_EDITION="portable" \
      "$RUNTIME_BIN" --disallow-code-generation-from-strings "$@"
  fi
}

if ! discover_node_runtime; then
  log_err "未检测到 Node.js (>=20) 或 Antigravity.app 运行时，无法继续。"
  exit 1
fi

# ---------- 版本发现与 SemVer 排序（使用 Node 精确比较，避免字典序误判 1.9.10 < 1.9.9） ----------

resolve_releases_json() {
  want_ver="$1"
  run_node - "$WORKSPACE_DIR" "$want_ver" <<'NODE_EOF'
const fs = require('node:fs');
const path = require('node:path');

const ws = process.argv[2];
const wantRaw = (process.argv[3] || '').trim().replace(/^v/i, '');

function parseVer(str) {
  const m = String(str || '').match(/v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
  if (!m) return null;
  return {
    raw: `${m[1]}.${m[2]}.${m[3]}${m[4] ? '-' + m[4] : ''}`,
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] || '',
  };
}

function cmpVerDesc(a, b) {
  if (a.major !== b.major) return b.major - a.major;
  if (a.minor !== b.minor) return b.minor - a.minor;
  if (a.patch !== b.patch) return b.patch - a.patch;
  if (a.pre === b.pre) return 0;
  if (!a.pre) return -1;
  if (!b.pre) return 1;
  return b.pre.localeCompare(a.pre);
}

const entries = fs.readdirSync(ws, { withFileTypes: true });
const byVer = new Map();

for (const ent of entries) {
  const name = ent.name;
  if (name === 'current' || name === 'shared-user-data' || name.startsWith('.')) continue;
  const full = path.join(ws, name);

  if (ent.isDirectory() && /^AGY-Studio-v\d+\.\d+\.\d+/i.test(name)) {
    const pkgPath = path.join(full, 'package.json');
    const srvPath = path.join(full, 'apps', 'desktop', 'src', 'studio-server.mjs');
    if (!fs.existsSync(pkgPath) || !fs.existsSync(srvPath)) continue;
    let verStr = '';
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg && pkg.version) verStr = String(pkg.version).trim();
    } catch {}
    const parsed = parseVer(verStr) || parseVer(name);
    if (!parsed) continue;
    const prev = byVer.get(parsed.raw) || { version: parsed.raw, parsed, dirName: null, zipName: null };
    prev.dirName = name;
    byVer.set(parsed.raw, prev);
  } else if (ent.isFile() && /^AGY-Studio-v\d+\.\d+\.\d+.*\.zip$/i.test(name)) {
    const parsed = parseVer(name);
    if (!parsed) continue;
    const prev = byVer.get(parsed.raw) || { version: parsed.raw, parsed, dirName: null, zipName: null };
    prev.zipName = name;
    byVer.set(parsed.raw, prev);
  }
}

const list = Array.from(byVer.values()).sort((a, b) => cmpVerDesc(a.parsed, b.parsed));
let selected = null;
if (wantRaw) {
  selected = list.find((item) => item.version === wantRaw) || null;
} else {
  selected = list[0] || null;
}

const out = {
  selected: selected
    ? { version: selected.version, dirName: selected.dirName, zipName: selected.zipName }
    : null,
  all: list.map((item) => ({
    version: item.version,
    dirName: item.dirName,
    zipName: item.zipName,
  })),
};
process.stdout.write(JSON.stringify(out));
NODE_EOF
}

extract_release_zip_if_needed() {
  ver="$1"
  dir_name="$2"
  zip_name="$3"

  if [ -n "$dir_name" ] && [ -d "$WORKSPACE_DIR/$dir_name" ]; then
    printf '%s' "$dir_name"
    return 0
  fi

  if [ -z "$zip_name" ] || [ ! -f "$WORKSPACE_DIR/$zip_name" ]; then
    return 1
  fi

  expected_dir="${zip_name%.zip}"
  tmp_extract="$WORKSPACE_DIR/.agy-extract-tmp-$$"
  mkdir -p "$tmp_extract"

  log_info "发现未解压的新版本压缩包：$zip_name，正在自动解压..." >&2
  if command -v ditto >/dev/null 2>&1; then
    ditto -x -k "$WORKSPACE_DIR/$zip_name" "$tmp_extract" >&2
  else
    unzip -q "$WORKSPACE_DIR/$zip_name" -d "$tmp_extract" >&2
  fi

  found_dir=""
  if [ -f "$tmp_extract/$expected_dir/package.json" ] && [ -f "$tmp_extract/$expected_dir/apps/desktop/src/studio-server.mjs" ]; then
    found_dir="$tmp_extract/$expected_dir"
  elif [ -f "$tmp_extract/package.json" ] && [ -f "$tmp_extract/apps/desktop/src/studio-server.mjs" ]; then
    found_dir="$tmp_extract"
  else
    for cand in "$tmp_extract"/AGY-Studio-v*; do
      if [ -d "$cand" ] && [ -f "$cand/package.json" ] && [ -f "$cand/apps/desktop/src/studio-server.mjs" ]; then
        found_dir="$cand"
        expected_dir="$(basename "$cand")"
        break
      fi
    done
  fi

  if [ -z "$found_dir" ]; then
    move_to_trash "$tmp_extract"
    log_err "压缩包 $zip_name 解压后未找到有效的 AGY Studio 目录结构（缺少 package.json 或 studio-server.mjs）。"
    return 1
  fi

  target_path="$WORKSPACE_DIR/$expected_dir"
  if [ -e "$target_path" ]; then
    move_to_trash "$tmp_extract"
    printf '%s' "$expected_dir"
    return 0
  fi

  if [ "$found_dir" = "$tmp_extract" ]; then
    mv "$tmp_extract" "$target_path"
  else
    mv "$found_dir" "$target_path"
    move_to_trash "$tmp_extract"
  fi

  log_ok "已解压新版本至：$expected_dir" >&2
  printf '%s' "$expected_dir"
  return 0
}

# ---------- 共享数据仓初始化、备份与相对符号链接挂接 ----------

ensure_shared_user_data() {
  fallback_rel_dir="${1:-}"
  is_fresh_empty="0"
  if [ ! -d "$SHARED_DATA_DIR" ]; then
    seed_src=""
    seed_ver=""
    seed_info="$(run_node - "$WORKSPACE_DIR" <<'NODE_EOF'
const fs = require('node:fs');
const path = require('node:path');
const ws = process.argv[2];
function parseVer(s) {
  const m = String(s || '').match(/v?(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
}
const dirs = fs.readdirSync(ws, { withFileTypes: true })
  .filter((e) => e.isDirectory() && /^AGY-Studio-v\d+\.\d+\.\d+/i.test(e.name))
  .map((e) => ({ name: e.name, v: parseVer(e.name) }))
  .sort((a, b) => (b.v[0] - a.v[0]) || (b.v[1] - a.v[1]) || (b.v[2] - a.v[2]));

for (const d of dirs) {
  const ud = path.join(ws, d.name, 'user-data');
  try {
    const st = fs.lstatSync(ud);
    if (!st.isDirectory() || st.isSymbolicLink()) continue;
    const hasBaselines = fs.existsSync(path.join(ud, 'baselines')) && fs.readdirSync(path.join(ud, 'baselines')).length > 0;
    const hasPrefs = fs.existsSync(path.join(ud, 'state', 'ui-preferences.json'));
    if (hasBaselines || hasPrefs) {
      process.stdout.write(`${d.name}\n${ud}`);
      break;
    }
  } catch {}
}
NODE_EOF
)"
    seed_ver="$(printf '%s\n' "$seed_info" | sed -n '1p')"
    seed_src="$(printf '%s\n' "$seed_info" | sed -n '2p')"

    mkdir -p "$SHARED_DATA_DIR"
    if [ -n "$seed_src" ] && [ -d "$seed_src" ]; then
      log_info "首次初始化共享配置仓，正从 $seed_ver/user-data 无损复制（保留原目录不动）..."
      cp -R "$seed_src/." "$SHARED_DATA_DIR/"
      printf '{}\n' > "$SHARED_DATA_DIR/state/runtime-session.json" 2>/dev/null || true
      if [ -e "$SHARED_DATA_DIR/state/mac-boot.lock" ]; then
        move_to_trash "$SHARED_DATA_DIR/state/mac-boot.lock"
      fi
      log_ok "已从 $seed_ver 完整迁移纯净母本、UI 偏好、私密规则与侧栏分组至 shared-user-data/"
    else
      log_info "首次初始化空白共享配置仓 shared-user-data/..."
      is_fresh_empty="1"
    fi
  fi

  mkdir -p \
    "$SHARED_DATA_DIR/baselines" \
    "$SHARED_DATA_DIR/state" \
    "$SHARED_DATA_DIR/rules-overlay" \
    "$SHARED_DATA_DIR/private" \
    "$SHARED_DATA_DIR/backups-archive" \
    "$SHARED_DATA_DIR/snapshots" \
    "$SHARED_DATA_DIR/logs"

  if [ "$is_fresh_empty" = "1" ] && [ -n "$fallback_rel_dir" ] && [ -d "$fallback_rel_dir" ]; then
    if [ ! -f "$SHARED_DATA_DIR/state/ui-preferences.json" ]; then
      for preset_cand in "$fallback_rel_dir"/*.agypack.json; do
        if [ -f "$preset_cand" ]; then
          cp -p "$preset_cand" "$SHARED_DATA_DIR/state/default-recommended.agypack.json" 2>/dev/null || true
          log_ok "已自动种入官方零隐私推荐预设：$(basename "$preset_cand")"
          break
        fi
      done
    fi
  fi
}

backup_shared_config_snapshot() {
  tag="$1"
  ts="$(date +%Y%m%d-%H%M%S)"
  snap_dir="$SHARED_DATA_DIR/backups-archive/${tag}-${ts}"
  ws_settings_src="$PLUGIN_DATA_ROOT/workspace-explorer/settings.json"
  hud_settings_src="$PLUGIN_DATA_ROOT/agy-floating-hud/settings.json"
  has_any="0"
  for rel in \
    "state/ui-preferences.json" \
    "state/upstream-sync-state.json" \
    "private/sidebar-sections.local.json" \
    "rules-overlay/private.local.md"
  do
    if [ -f "$SHARED_DATA_DIR/$rel" ]; then
      has_any="1"
      break
    fi
  done
  if [ "$has_any" != "1" ]; then
    if [ -f "$ws_settings_src" ] || [ -f "$hud_settings_src" ]; then
      has_any="1"
    fi
  fi
  [ "$has_any" = "1" ] || return 0

  mkdir -p "$snap_dir/state" "$snap_dir/private" "$snap_dir/rules-overlay" "$snap_dir/plugin-data"
  for rel in \
    "state/ui-preferences.json" \
    "state/upstream-sync-state.json" \
    "private/sidebar-sections.local.json" \
    "rules-overlay/private.local.md"
  do
    if [ -f "$SHARED_DATA_DIR/$rel" ]; then
      cp -p "$SHARED_DATA_DIR/$rel" "$snap_dir/$rel" 2>/dev/null || true
    fi
  done
  if [ -f "$ws_settings_src" ]; then
    cp -p "$ws_settings_src" "$snap_dir/plugin-data/workspace-explorer-settings.json" 2>/dev/null || true
  fi
  if [ -f "$hud_settings_src" ]; then
    cp -p "$hud_settings_src" "$snap_dir/plugin-data/agy-floating-hud-settings.json" 2>/dev/null || true
  fi
  log_ok "已自动保存切换前配置快照：shared-user-data/backups-archive/$(basename "$snap_dir")"
}

link_release_to_shared_data() {
  rel_dir="$1"
  rel_ver="$2"
  ud_path="$rel_dir/user-data"

  if [ -L "$ud_path" ]; then
    resolved_ud="$(cd -P "$ud_path" 2>/dev/null && pwd || true)"
    resolved_shared="$(cd -P "$SHARED_DATA_DIR" 2>/dev/null && pwd || true)"
    if [ -n "$resolved_ud" ] && [ "$resolved_ud" = "$resolved_shared" ]; then
      log_ok "版本 v$rel_ver 的 user-data 已挂接至共享配置仓（幂等校验通过）"
      return 0
    fi
    move_to_trash "$ud_path"
  elif [ -d "$ud_path" ]; then
    # 增量合并新版实体目录里可能存在的新纯净母本
    if [ -d "$ud_path/baselines" ]; then
      for bdir in "$ud_path/baselines"/*; do
        [ -d "$bdir" ] || continue
        bname="$(basename "$bdir")"
        if [ ! -d "$SHARED_DATA_DIR/baselines/$bname" ]; then
          cp -R "$bdir" "$SHARED_DATA_DIR/baselines/$bname"
          log_ok "已增量合入新基线母本：$bname"
        fi
      done
    fi
    ts="$(date +%Y%m%d-%H%M%S)"
    archived_ud="$SHARED_DATA_DIR/backups-archive/migrated-user-data-v${rel_ver}-${ts}"
    mv "$ud_path" "$archived_ud"
    log_ok "原实体 user-data 已安全归档至：shared-user-data/backups-archive/$(basename "$archived_ud")"
  fi

  ln -s "../shared-user-data" "$ud_path"
  log_ok "已为 v$rel_ver 建立共享配置相对软链：user-data -> ../shared-user-data"
}

prepare_release() {
  target_dir="$1"
  target_ver="$2"
  target_base="$(basename "$target_dir")"

  # 1. 自动清除 macOS 隔离标记并保证官方入口具备可执行权限
  if [ "$(uname -s 2>/dev/null || true)" = "Darwin" ]; then
    xattr -cr "$target_dir" >/dev/null 2>&1 || true
    xattr -cr "$WORKSPACE_DIR/agy-studio-manager.sh" "$WORKSPACE_DIR/agy-studio.command" "$WORKSPACE_DIR/agy-heal.command" >/dev/null 2>&1 || true
  fi
  chmod +x "$WORKSPACE_DIR/agy-studio-manager.sh" "$WORKSPACE_DIR/agy-studio.command" "$WORKSPACE_DIR/agy-heal.command" 2>/dev/null || true
  chmod +x "$target_dir/双击启动-AGY-Studio.command" "$target_dir/一键修复与还原纯净原版.command" "$target_dir/一键自愈并启动-Antigravity.command" 2>/dev/null || true
  for app_bin in "$target_dir"/AGY-Studio-*.app/Contents/MacOS/AGY-Studio; do
    [ -f "$app_bin" ] && chmod +x "$app_bin" 2>/dev/null || true
  done
  log_ok "已清除 macOS Gatekeeper 隔离属性（com.apple.quarantine）并校准脚本权限"

  # 2. 初始化并挂接共享配置仓
  ensure_shared_user_data "$target_dir"

  prev_current=""
  if [ -L "$CURRENT_LINK" ]; then
    prev_current="$(readlink "$CURRENT_LINK" 2>/dev/null || true)"
  fi

  need_snapshot="0"
  if [ "$prev_current" != "$target_base" ] || [ ! -L "$target_dir/user-data" ]; then
    need_snapshot="1"
  fi
  if [ "$need_snapshot" = "1" ]; then
    from_label="${prev_current:-none}"
    backup_shared_config_snapshot "pre-switch-to-v${target_ver}"
  fi

  link_release_to_shared_data "$target_dir" "$target_ver"

  # 3. 自动重放 Local Overlay（左栏四色光条、配置防洗透传与 macOS 严格重签名保护）
  run_local_overlay_hook "$target_dir" "$target_ver"

  # 4. 原子更新相对 current 指针（使用 BSD ln -shf 防止目录软链嵌套）
  ln -shf "$target_base" "$CURRENT_LINK"
  log_ok "已更新当前活跃版本指针：current -> $target_base"

  # 5. 按共享偏好自动桥接/同步独立外置插件 Workspace Explorer（文件工作台）与 AGY Floating HUD（悬浮胶囊）
  sync_external_explorer_hook
  sync_external_hud_hook
}

# ---------- Local Overlay 自动重放钩子与外置插件同步 ----------

run_local_overlay_hook() {
  ov_target_dir="$1"
  ov_target_ver="$2"
  if [ "$SKIP_LOCAL_OVERLAY" = "1" ]; then
    log_info "已按 --no-overlay 跳过 Local Overlay 自动重放"
    return 0
  fi
  if [ ! -f "$LOCAL_OVERLAY_SCRIPT" ]; then
    return 0
  fi
  if ! run_node "$LOCAL_OVERLAY_SCRIPT" "$ov_target_dir" --apply; then
    log_warn "Local Overlay 在 v$ov_target_ver 上重放返回非零状态（原厂文件未被破坏），可运行 ./agy-studio.command overlay-status 排查"
  fi
}

is_workspace_explorer_enabled_in_prefs() {
  prefs_file="$SHARED_DATA_DIR/state/ui-preferences.json"
  if [ ! -f "$prefs_file" ]; then
    printf '1'
    return 0
  fi
  run_node - "$prefs_file" <<'NODE_EOF'
const fs = require('node:fs');
try {
  const raw = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const root = raw && raw.payload && typeof raw.payload === 'object' ? raw.payload : raw;
  const we = root && root.plugins ? (root.plugins.workspaceExplorer ?? root.plugins['workspace-explorer']) : undefined;
  if (we === false || (we && typeof we === 'object' && we.installed === false)) {
    process.stdout.write('0');
    process.exit(0);
  }
} catch {}
process.stdout.write('1');
NODE_EOF
}

sync_external_explorer_hook() {
  [ -f "$EXTERNAL_EXPLORER_DEPLOY" ] || return 0
  we_want="$(is_workspace_explorer_enabled_in_prefs)"
  [ "$we_want" = "1" ] || return 0

  we_target_dir="${AGY_PLUGINS_ROOT:-${HOME:-}/.gemini/config/plugins}/workspace-explorer"
  we_prefs_arg="$SHARED_DATA_DIR/state/ui-preferences.json"
  need_full_deploy="0"

  if [ ! -d "$we_target_dir" ] || [ ! -f "$we_target_dir/.agy-external-managed" ] || [ ! -x "$we_target_dir/agy-node-shim.sh" ]; then
    need_full_deploy="1"
  else
    ver_cmp="$(run_node - "$EXTERNAL_EXPLORER_DIR/plugin.json" "$we_target_dir/plugin.json" <<'NODE_EOF'
const fs = require('node:fs');
try {
  const a = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).version || '';
  const b = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')).version || '';
  process.stdout.write(a === b ? 'same' : 'diff');
} catch {
  process.stdout.write('diff');
}
NODE_EOF
)"
    [ "$ver_cmp" = "same" ] || need_full_deploy="1"
  fi

  if [ "$need_full_deploy" = "1" ]; then
    log_info "正在从独立外置仓 external-plugins/workspace-explorer 同步部署文件工作台..."
    if ! bash "$EXTERNAL_EXPLORER_DEPLOY" --install --shared-prefs "$we_prefs_arg" 2>/dev/null; then
      log_warn "当前会话环境无全局插件目录写权限，稍后在终端运行一次 ./agy-studio.command explorer-install 即可完成外置接管"
    fi
  else
    bash "$EXTERNAL_EXPLORER_DEPLOY" --sync-settings --quiet --shared-prefs "$we_prefs_arg" >/dev/null 2>&1 || true
  fi
}

is_floating_hud_enabled_in_prefs() {
  prefs_file="$SHARED_DATA_DIR/state/ui-preferences.json"
  if [ ! -f "$prefs_file" ]; then
    printf '1'
    return 0
  fi
  run_node - "$prefs_file" <<'NODE_EOF'
const fs = require('node:fs');
try {
  const raw = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const root = raw && raw.payload && typeof raw.payload === 'object' ? raw.payload : raw;
  const hud = root && root.plugins ? (root.plugins.agyFloatingHud ?? root.plugins['agy-floating-hud']) : undefined;
  if (hud === false || (hud && typeof hud === 'object' && hud.installed === false)) {
    process.stdout.write('0');
    process.exit(0);
  }
} catch {}
process.stdout.write('1');
NODE_EOF
}

probe_hud_compiler_state() {
  if [ "$(uname -s 2>/dev/null || true)" != "Darwin" ]; then
    printf '⚠ 非 macOS'
    return 1
  fi
  saw_lic="0"
  if command -v swiftc >/dev/null 2>&1; then
    sw_out="$(swiftc --version </dev/null 2>&1 || true)"
    if printf '%s' "$sw_out" | grep -qiE 'xcode license|xcodebuild -license'; then
      saw_lic="1"
    elif printf '%s' "$sw_out" | grep -qi 'swift'; then
      printf '✅ swiftc 就绪'
      return 0
    fi
  fi
  clt_dir="/Library/Developer/CommandLineTools"
  clt_swiftc="$clt_dir/usr/bin/swiftc"
  clt_sdk="$clt_dir/SDKs/MacOSX.sdk"
  if [ -x "$clt_swiftc" ]; then
    if [ -d "$clt_sdk" ]; then
      clt_out="$(DEVELOPER_DIR="$clt_dir" "$clt_swiftc" -sdk "$clt_sdk" --version </dev/null 2>&1 || true)"
    else
      clt_out="$(DEVELOPER_DIR="$clt_dir" "$clt_swiftc" --version </dev/null 2>&1 || true)"
    fi
    if ! printf '%s' "$clt_out" | grep -qiE 'xcode license|xcodebuild -license' && printf '%s' "$clt_out" | grep -qi 'swift'; then
      printf '✅ swiftc 就绪(CLT)'
      return 0
    fi
    if printf '%s' "$clt_out" | grep -qiE 'xcode license|xcodebuild -license'; then
      saw_lic="1"
    fi
  fi
  if [ "$saw_lic" = "1" ]; then
    printf '⛔ Xcode 许可未同意'
    return 2
  fi
  if command -v swiftc >/dev/null 2>&1 || [ -x "$clt_swiftc" ]; then
    printf '⚠ swiftc 异常'
    return 3
  fi
  printf '⚠ 未找到 swiftc'
  return 3
}

compute_external_hud_fingerprint() {
  hud_fp_files=""
  for f in \
    "$EXTERNAL_HUD_DIR/plugin.json" \
    "$EXTERNAL_HUD_DIR/hooks.json" \
    "$EXTERNAL_HUD_DIR/macos/AgyFloatingHud.swift" \
    "$EXTERNAL_HUD_DIR/sidecars/floating_hud/main.mjs" \
    "$EXTERNAL_HUD_DIR/sidecars/floating_hud/theme_sync.mjs" \
    "$EXTERNAL_HUD_DIR/sidecars/floating_hud/web/index.html" \
    "$EXTERNAL_HUD_DIR/hooks/hud_tracker.py"
  do
    [ -f "$f" ] && hud_fp_files="$hud_fp_files $f"
  done
  [ -n "$hud_fp_files" ] || { printf 'none'; return 0; }
  if command -v shasum >/dev/null 2>&1; then
    # shellcheck disable=SC2086
    shasum -a 256 $hud_fp_files | awk '{print $1}' | shasum -a 256 | awk '{print substr($1, 1, 16)}'
  else
    # shellcheck disable=SC2086
    cksum $hud_fp_files | awk '{s=s $1} END {print s}'
  fi
}

sync_external_hud_hook() {
  [ -f "$EXTERNAL_HUD_DEPLOY" ] || return 0
  [ "$(uname -s 2>/dev/null || true)" = "Darwin" ] || return 0
  hud_want="$(is_floating_hud_enabled_in_prefs)"
  [ "$hud_want" = "1" ] || return 0

  hud_target_dir="${AGY_PLUGINS_ROOT:-${HOME:-}/.gemini/config/plugins}/agy-floating-hud"
  hud_installed_bin="$hud_target_dir/macos/AgyFloatingHud.app/Contents/MacOS/AgyFloatingHud"
  hud_repo_src="$EXTERNAL_HUD_DIR/macos/AgyFloatingHud.swift"
  need_hud_deploy="0"
  hud_deploy_reason=""

  if [ ! -d "$hud_target_dir" ] || [ ! -f "$hud_target_dir/.agy-external-managed" ] || [ ! -x "$hud_installed_bin" ]; then
    need_hud_deploy="1"
    hud_deploy_reason="未安装或非外置托管"
  elif [ -f "$hud_repo_src" ] && [ "$hud_repo_src" -nt "$hud_installed_bin" ]; then
    need_hud_deploy="1"
    hud_deploy_reason="Swift 源码已更新"
  else
    hud_repo_fp="$(compute_external_hud_fingerprint)"
    hud_deployed_fp="$(sed -n 's/.*"sourceFingerprint"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$hud_target_dir/.agy-external-managed" 2>/dev/null | head -n 1 || true)"
    if [ -z "$hud_deployed_fp" ] || [ "$hud_deployed_fp" != "$hud_repo_fp" ]; then
      need_hud_deploy="1"
      hud_deploy_reason="构建指纹变更(${hud_deployed_fp:-none} -> ${hud_repo_fp})"
    elif [ -f "$EXTERNAL_HUD_DIR/plugin.json" ] && [ -f "$hud_target_dir/plugin.json" ]; then
      hud_ver_cmp="$(run_node - "$EXTERNAL_HUD_DIR/plugin.json" "$hud_target_dir/plugin.json" <<'NODE_EOF'
const fs = require('node:fs');
try {
  const a = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).version || '';
  const b = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')).version || '';
  process.stdout.write(a === b ? 'same' : 'diff');
} catch {
  process.stdout.write('diff');
}
NODE_EOF
)"
      if [ "$hud_ver_cmp" != "same" ]; then
        need_hud_deploy="1"
        hud_deploy_reason="版本号变更"
      fi
    fi
  fi

  if [ "$need_hud_deploy" = "1" ]; then
    if probe_hud_compiler_state >/dev/null 2>&1; then
      log_info "正在从独立外置仓 external-plugins/agy-floating-hud 编译并同步部署悬浮 HUD（原因：${hud_deploy_reason}）..."
      if [ "$HUD_NO_LAUNCH" = "1" ]; then
        bash "$EXTERNAL_HUD_DEPLOY" --install --no-launch 2>/dev/null || log_warn "外置悬浮 HUD 自动同步未完成，可运行 ./agy-studio.command hud-install 查看详情"
      else
        bash "$EXTERNAL_HUD_DEPLOY" --install 2>/dev/null || log_warn "外置悬浮 HUD 自动同步未完成，可运行 ./agy-studio.command hud-install 查看详情"
      fi
    fi
  fi
}

# ---------- 后台旧版 studio-server 检测与清理 ----------

query_health_json() {
  p="$1"
  [ -n "$p" ] || return 1
  case "$p" in
    ''|*[!0-9]*) return 1 ;;
  esac
  curl -fsS --max-time 1 "http://127.0.0.1:$p/api/health" 2>/dev/null || return 1
}

parse_json_field() {
  raw_json="$1"
  field_name="$2"
  run_node - "$raw_json" "$field_name" <<'NODE_EOF'
try {
  const obj = JSON.parse(process.argv[2]);
  const key = process.argv[3];
  const val = obj && obj[key] !== undefined && obj[key] !== null ? String(obj[key]) : '';
  process.stdout.write(val);
} catch {}
NODE_EOF
}

stop_pid_gracefully() {
  pid="$1"
  label="$2"
  case "$pid" in
    ''|*[!0-9]*) return 0 ;;
  esac
  [ "$pid" -gt 1 ] 2>/dev/null || return 0
  if ! kill -0 "$pid" 2>/dev/null; then
    return 0
  fi
  log_info "正在优雅停止旧版服务进程（$label, PID $pid）以防端口串版..."
  kill -TERM "$pid" 2>/dev/null || true
  wait_i=0
  while [ "$wait_i" -lt 25 ]; do
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.15
    wait_i=$((wait_i + 1))
  done
  if kill -0 "$pid" 2>/dev/null; then
    kill -KILL "$pid" 2>/dev/null || true
  fi
  log_ok "已清理旧版服务进程（PID $pid）"
}

# 返回 0 表示目标版本已有健康运行实例且已复用（结果写入 REUSED_PORT）；返回 1 表示需要新启动
check_or_clean_existing_servers() {
  want_ver="$1"
  allow_reuse="$2"
  REUSED_PORT=""

  # 1. 先检查共享仓 runtime-session.json
  shared_session="$SHARED_DATA_DIR/state/runtime-session.json"
  if [ -f "$shared_session" ]; then
    sess_raw="$(cat "$shared_session" 2>/dev/null || true)"
    sess_port="$(parse_json_field "$sess_raw" "port")"
    sess_pid="$(parse_json_field "$sess_raw" "pid")"
    if [ -n "$sess_port" ]; then
      health_raw="$(query_health_json "$sess_port" || true)"
      if [ -n "$health_raw" ]; then
        h_ok="$(parse_json_field "$health_raw" "ok")"
        h_ver="$(parse_json_field "$health_raw" "studioVersion")"
        h_pid="$(parse_json_field "$health_raw" "pid")"
        [ -n "$h_pid" ] || h_pid="$sess_pid"
        if [ "$h_ok" = "true" ] && [ "$h_ver" = "$want_ver" ] && [ "$allow_reuse" = "1" ]; then
          REUSED_PORT="$sess_port"
          return 0
        fi
        stop_pid_gracefully "$h_pid" "v${h_ver:-unknown}@:${sess_port}"
        printf '{}\n' > "$shared_session" 2>/dev/null || true
      fi
    fi
  fi

  # 2. 扫描历史发行版独立 user-data 残留的旧 session（如 v1.9.6 未软链前的旧服务）
  for old_sess in "$WORKSPACE_DIR"/AGY-Studio-v*/user-data/state/runtime-session.json; do
    [ -f "$old_sess" ] || continue
    old_real="$(cd -P "$(dirname "$old_sess")" 2>/dev/null && pwd || true)"
    shared_state_real="$(cd -P "$SHARED_DATA_DIR/state" 2>/dev/null && pwd || true)"
    [ "$old_real" != "$shared_state_real" ] || continue
    old_raw="$(cat "$old_sess" 2>/dev/null || true)"
    old_port="$(parse_json_field "$old_raw" "port")"
    old_pid="$(parse_json_field "$old_raw" "pid")"
    [ -n "$old_port" ] || continue
    old_health="$(query_health_json "$old_port" || true)"
    if [ -n "$old_health" ]; then
      oh_ver="$(parse_json_field "$old_health" "studioVersion")"
      oh_pid="$(parse_json_field "$old_health" "pid")"
      [ -n "$oh_pid" ] || oh_pid="$old_pid"
      stop_pid_gracefully "$oh_pid" "历史目录 v${oh_ver:-unknown}@:${old_port}"
      printf '{}\n' > "$old_sess" 2>/dev/null || true
    fi
  done

  # 3. 进程表兜底扫描（若系统允许 ps/pgrep，清理仍占用资源的非目标版本 studio-server 进程）
  if command -v pgrep >/dev/null 2>&1; then
    pgrep_pids="$(pgrep -f "apps/desktop/src/studio-server\\.mjs" 2>/dev/null || true)"
    for cand_pid in $pgrep_pids; do
      case "$cand_pid" in
        ''|*[!0-9]*) continue ;;
      esac
      [ "$cand_pid" != "$$" ] || continue
      cmd_line="$(ps -p "$cand_pid" -o command= 2>/dev/null || true)"
      [ -n "$cmd_line" ] || continue
      case "$cmd_line" in
        *"$WORKSPACE_DIR/AGY-Studio-v"*"/apps/desktop/src/studio-server.mjs"*)
          case "$cmd_line" in
            *"AGY-Studio-v${want_ver}"*)
              if [ "$allow_reuse" = "1" ]; then
                continue
              fi
              ;;
          esac
          stop_pid_gracefully "$cand_pid" "进程表残留 studio-server"
          ;;
      esac
    done
  fi

  return 1
}

# ---------- 汇总打印共享仓继承详情 ----------

print_shared_inventory() {
  run_node - "$SHARED_DATA_DIR" <<'NODE_EOF'
const fs = require('node:fs');
const path = require('node:path');
const dir = process.argv[2];

const baselinesDir = path.join(dir, 'baselines');
let baselines = [];
if (fs.existsSync(baselinesDir)) {
  baselines = fs.readdirSync(baselinesDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(baselinesDir, e.name, 'app.clean.asar')))
    .map((e) => e.name);
}

const stateDir = path.join(dir, 'state');
const prefsPath = path.join(stateDir, 'ui-preferences.json');
let prefsSummary = '尚未保存（将使用推荐默认方案）';
let sourceFile = fs.existsSync(prefsPath) ? prefsPath : null;
let isAgypack = false;
if (!sourceFile && fs.existsSync(stateDir)) {
  const packs = fs.readdirSync(stateDir).filter((n) => /\.agypack(\.json)?$/i.test(n));
  if (packs.length) {
    sourceFile = path.join(stateDir, packs[0]);
    isAgypack = true;
  }
}
if (sourceFile) {
  try {
    const raw = JSON.parse(fs.readFileSync(sourceFile, 'utf8'));
    const p = (raw && raw.payload && typeof raw.payload === 'object') ? raw.payload : raw;
    const enabledLayers = p.layers
      ? Object.entries(p.layers).filter(([, v]) => v && (v === true || v.enabled)).map(([k]) => k.toUpperCase()).join('/')
      : '默认';
    const enabledPlugins = p.plugins
      ? Object.entries(p.plugins).filter(([, v]) => v && (v === true || v.installed !== false)).map(([k]) => k).join(', ')
      : '默认套件';
    const expCount = p.advanced && p.advanced.nativeFlags && typeof p.advanced.nativeFlags === 'object'
      ? Object.values(p.advanced.nativeFlags).filter((v) => v === true).length
      : 0;
    const vaults = p.plugins?.agyMemory?.settings?.externalVaults?.length || 0;
    const tag = isAgypack ? ' [预设包]' : '';
    prefsSummary = `预设=${p.activeProfile || 'codex-full'}${tag} | 层=${enabledLayers} | 插件=${enabledPlugins} | 实验特性=${expCount}项 | 规则=${p.rulesSyncMode || 'modular'} | 记忆库=${vaults}个`;
  } catch {
    prefsSummary = '已存在（解析异常）';
  }
}

const sidebarPath = path.join(dir, 'private', 'sidebar-sections.local.json');
let sidebarSummary = '无';
if (fs.existsSync(sidebarPath)) {
  try {
    const sb = JSON.parse(fs.readFileSync(sidebarPath, 'utf8'));
    const secs = Array.isArray(sb.sections) ? sb.sections.map((s) => s.title).filter(Boolean) : [];
    sidebarSummary = `${secs.length} 个分区${secs.length ? '（' + secs.join('、') + '）' : ''}`;
  } catch {
    sidebarSummary = '已存在';
  }
}

const privRulePath = path.join(dir, 'rules-overlay', 'private.local.md');
const privSummary = fs.existsSync(privRulePath) ? `已保留 (${fs.statSync(privRulePath).size} B)` : '无';

console.log(`  • 纯净原厂母本 : ${baselines.length ? baselines.join(', ') : '暂无（首次对原版安装时自动归档）'}`);
console.log(`  • UI与插件偏好 : ${prefsSummary}`);
console.log(`  • 侧栏私有分组 : ${sidebarSummary}`);
console.log(`  • 个人私密规则 : ${privSummary}`);
NODE_EOF
  print_local_overlay_summary
  print_external_explorer_summary
  print_external_hud_summary
}

print_local_overlay_summary() {
  if [ ! -f "$LOCAL_OVERLAY_SCRIPT" ]; then
    printf '  • 本地叠加补丁 : 未配置 local-overlay/apply-overlay.mjs\n'
    return 0
  fi
  if [ -d "$CURRENT_LINK" ]; then
    ov_json="$(run_node "$LOCAL_OVERLAY_SCRIPT" "$CURRENT_LINK" --status --json 2>/dev/null || true)"
    if [ -n "$ov_json" ]; then
      ov_line="$(run_node - "$ov_json" <<'NODE_EOF'
try {
  const s = JSON.parse(process.argv[2]);
  const glow = s.l3GlowReady ? '✅ 四色光条就绪' : '⚠ 未叠加';
  const prefs = s.l3PrefsPassthroughReady ? '✅ 配置透传就绪' : '⚠ 未叠加';
  const sign = s.macCodesignGuardReady ? '✅ 验签保护就绪' : '默认';
  process.stdout.write(`v${s.releaseVersion} [${glow} | ${prefs} | ${sign}]`);
} catch {
  process.stdout.write('已就绪');
}
NODE_EOF
)"
      printf '  • 本地叠加补丁 : %s（详查：./agy-studio.command overlay-status）\n' "$ov_line"
      return 0
    fi
  fi
  printf '  • 本地叠加补丁 : 引擎已就绪（新包解压时自动叠加左栏四色光条）\n'
}

print_external_explorer_summary() {
  if [ ! -d "$EXTERNAL_EXPLORER_DIR" ]; then
    printf '  • 外置文件工作台: 未部署外置源码仓（external-plugins/workspace-explorer）\n'
    return 0
  fi
  if [ -f "$EXTERNAL_EXPLORER_DEPLOY" ]; then
    we_ver="$(run_node - "$EXTERNAL_EXPLORER_DIR/plugin.json" <<'NODE_EOF'
const fs = require('node:fs');
try {
  process.stdout.write(String(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).version || '1.1.0'));
} catch {
  process.stdout.write('1.1.0');
}
NODE_EOF
)"
    we_install_state="未安装"
    we_target_dir="${AGY_PLUGINS_ROOT:-${HOME:-}/.gemini/config/plugins}/workspace-explorer"
    if [ -e "$we_target_dir" ] || [ -L "$we_target_dir" ]; then
      if [ -f "$we_target_dir/.agy-external-managed" ]; then
        we_install_state="✅ 已安装(外置独立托管)"
      elif [ -f "$we_target_dir/.agy-studio-managed" ]; then
        we_install_state="✅ 已安装(待迁转外置托管)"
      else
        we_install_state="已安装"
      fi
    fi
    printf '  • 外置文件工作台: 仓库=v%s | 全局安装=%s（详查：./agy-studio.command explorer-status）\n' \
      "$we_ver" "$we_install_state"
  else
    printf '  • 外置文件工作台: 仓库存在但缺少 scripts/safe-deploy.sh\n'
  fi
}

run_external_explorer_command() {
  exp_cmd="$1"
  if [ ! -f "$EXTERNAL_EXPLORER_DEPLOY" ]; then
    log_err "未找到外置文件工作台部署脚本：$EXTERNAL_EXPLORER_DEPLOY"
    return 1
  fi
  case "$exp_cmd" in
    explorer-status)
      printf '\n============================================================\n'
      printf '  外置插件 Workspace Explorer（文件工作台）状态体检\n'
      printf '============================================================\n'
      bash "$EXTERNAL_EXPLORER_DEPLOY" --status
      printf '\n'
      return $?
      ;;
    explorer-install)
      mkdir -p "$SHARED_DATA_DIR/backups-archive" 2>/dev/null || true
      backup_shared_config_snapshot "pre-explorer-install"
      bash "$EXTERNAL_EXPLORER_DEPLOY" --install --shared-prefs "$SHARED_DATA_DIR/state/ui-preferences.json"
      return $?
      ;;
    explorer-test)
      bash "$EXTERNAL_EXPLORER_DEPLOY" --test
      return $?
      ;;
    explorer-uninstall)
      mkdir -p "$SHARED_DATA_DIR/backups-archive" 2>/dev/null || true
      backup_shared_config_snapshot "pre-explorer-uninstall"
      bash "$EXTERNAL_EXPLORER_DEPLOY" --uninstall
      return $?
      ;;
    *)
      log_err "未知的外置文件工作台命令：$exp_cmd"
      return 1
      ;;
  esac
}

print_external_hud_summary() {
  if [ ! -d "$EXTERNAL_HUD_DIR" ]; then
    printf '  • 外置悬浮HUD  : 未部署外置源码仓（external-plugins/agy-floating-hud）\n'
    return 0
  fi
  if [ -f "$EXTERNAL_HUD_DEPLOY" ]; then
    hud_repo_state="已就绪"
    hud_install_state="未安装"
    hud_target_dir="${AGY_PLUGINS_ROOT:-${HOME:-}/.gemini/config/plugins}/agy-floating-hud"
    if [ -e "$hud_target_dir" ] || [ -L "$hud_target_dir" ]; then
      hud_run_tag=""
      if command -v pgrep >/dev/null 2>&1 && pgrep -x AgyFloatingHud >/dev/null 2>&1; then
        hud_run_tag=" | 进程运行中"
      fi
      if [ -f "$hud_target_dir/.agy-external-managed" ]; then
        hud_repo_fp="$(compute_external_hud_fingerprint)"
        hud_dep_fp="$(sed -n 's/.*"sourceFingerprint"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$hud_target_dir/.agy-external-managed" 2>/dev/null | head -n 1 || true)"
        if [ -n "$hud_dep_fp" ] && [ "$hud_dep_fp" = "$hud_repo_fp" ]; then
          hud_install_state="✅ 已安装(外置H4低CPU版${hud_run_tag})"
        else
          hud_install_state="⚠ 已安装(待同步最新低CPU版${hud_run_tag})"
        fi
      else
        hud_install_state="✅ 已安装${hud_run_tag}"
      fi
    fi
    hud_xcode_state="$(probe_hud_compiler_state || true)"
    printf '  • 外置悬浮HUD  : 仓库=%s | 编译环境=%s | 全局安装=%s（详查：./agy-studio-manager.sh hud-status）\n' \
      "$hud_repo_state" "$hud_xcode_state" "$hud_install_state"
  else
    printf '  • 外置悬浮HUD  : 仓库存在但缺少 scripts/safe-deploy.sh\n'
  fi
}

run_external_hud_command() {
  hud_cmd="$1"
  if [ ! -f "$EXTERNAL_HUD_DEPLOY" ]; then
    log_err "未找到外置插件安全部署脚本：$EXTERNAL_HUD_DEPLOY"
    return 1
  fi
  case "$hud_cmd" in
    hud-status)
      printf '\n============================================================\n'
      printf '  外置插件 AGY Floating HUD 状态体检\n'
      printf '============================================================\n'
      bash "$EXTERNAL_HUD_DEPLOY" --status
      printf '\n'
      return $?
      ;;
    hud-install)
      mkdir -p "$SHARED_DATA_DIR/backups-archive" 2>/dev/null || true
      backup_shared_config_snapshot "pre-hud-install"
      if [ "$HUD_NO_LAUNCH" = "1" ]; then
        bash "$EXTERNAL_HUD_DEPLOY" --install --no-launch
      else
        bash "$EXTERNAL_HUD_DEPLOY" --install
      fi
      return $?
      ;;
    hud-rebuild)
      mkdir -p "$SHARED_DATA_DIR/backups-archive" 2>/dev/null || true
      backup_shared_config_snapshot "pre-hud-rebuild"
      if [ "$HUD_NO_LAUNCH" = "1" ]; then
        bash "$EXTERNAL_HUD_DEPLOY" --rebuild --no-launch
      else
        bash "$EXTERNAL_HUD_DEPLOY" --rebuild
      fi
      return $?
      ;;
    hud-test)
      bash "$EXTERNAL_HUD_DEPLOY" --test
      return $?
      ;;
    hud-uninstall)
      mkdir -p "$SHARED_DATA_DIR/backups-archive" 2>/dev/null || true
      backup_shared_config_snapshot "pre-hud-uninstall"
      bash "$EXTERNAL_HUD_DEPLOY" --uninstall
      return $?
      ;;
    *)
      log_err "未知的外置 HUD 命令：$hud_cmd"
      return 1
      ;;
  esac
}

# ---------- 启动管理台（前台同进程树，保留 Terminal TCC App Management 授权） ----------

start_studio_server_interactive() {
  target_dir="$1"
  target_ver="$2"

  if [ "$FORCE_RESTART" != "1" ]; then
    if check_or_clean_existing_servers "$target_ver" "1"; then
      reuse_url="http://127.0.0.1:$REUSED_PORT"
      printf '\n✓ AGY Studio v%s 已在本地健康运行，直接复用并打开管理台：\n  %s\n\n' "$target_ver" "$reuse_url"
      if [ "$NO_OPEN_BROWSER" != "1" ] && command -v open >/dev/null 2>&1; then
        open "$reuse_url" >/dev/null 2>&1 || true
      fi
      return 0
    fi
  else
    check_or_clean_existing_servers "$target_ver" "0" || true
  fi

  umask 022
  session_file="$SHARED_DATA_DIR/state/runtime-session.json"
  log_file="$SHARED_DATA_DIR/logs/mac-studio-server.log"
  : > "$log_file"
  printf '{}\n' > "$session_file"

  server_script="$target_dir/apps/desktop/src/studio-server.mjs"
  log_info "正在当前终端进程树下启动 AGY Studio v$target_ver（保留 macOS App 管理授权）..."

  if [ "$RUNTIME_USE_ELECTRON_NODE" = "1" ]; then
    env \
      AGY_STUDIO_EDITION="portable" \
      ELECTRON_RUN_AS_NODE="1" \
      ELECTRON_NO_ASAR="1" \
      ELECTRON_NO_ATTACH_CONSOLE="1" \
      "$RUNTIME_BIN" "$server_script" --port "$PORT_ARG" \
      >>"$log_file" 2>&1 &
  else
    env \
      AGY_STUDIO_EDITION="portable" \
      "$RUNTIME_BIN" --disallow-code-generation-from-strings "$server_script" --port "$PORT_ARG" \
      >>"$log_file" 2>&1 &
  fi
  SERVER_PID=$!

  cleanup_server() {
    printf '\n正在停止 AGY Studio v%s 本地服务 (PID %s)...\n' "$target_ver" "$SERVER_PID"
    kill -TERM "$SERVER_PID" 2>/dev/null || true
    printf '{}\n' > "$session_file" 2>/dev/null || true
    exit 0
  }
  trap cleanup_server INT TERM HUP

  active_port=""
  active_token=""
  attempt=0
  while [ "$attempt" -lt 75 ]; do
    if ! kill -0 "$SERVER_PID" 2>/dev/null; then
      break
    fi
    cand_port="$(sed -n 's/.*AGY_STUDIO_SERVER_READY.*"port"[[:space:]]*:[[:space:]]*\([0-9][0-9]*\).*/\1/p' "$log_file" 2>/dev/null | tail -n 1 | tr -d '\r\n')"
    if [ -n "$cand_port" ]; then
      if query_health_json "$cand_port" >/dev/null 2>&1; then
        active_port="$cand_port"
        active_token="$(sed -n 's/.*AGY_STUDIO_SERVER_READY.*"token"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$log_file" 2>/dev/null | tail -n 1 | tr -d '\r\n')"
        break
      fi
    fi
    sleep 0.2
    attempt=$((attempt + 1))
  done

  if [ -z "$active_port" ]; then
    kill -TERM "$SERVER_PID" 2>/dev/null || true
    log_err "AGY Studio v$target_ver 启动超时或异常退出，最近日志："
    tail -n 15 "$log_file" >&2 || true
    exit 1
  fi

  studio_url="http://127.0.0.1:$active_port"
  cat > "$session_file" <<EOF
{
  "ok": true,
  "edition": "portable",
  "platform": "darwin",
  "studioVersion": "$target_ver",
  "runtimeKind": "$RUNTIME_KIND",
  "port": $active_port,
  "token": "$active_token",
  "url": "$studio_url",
  "pid": $SERVER_PID
}
EOF

  printf '\n============================================================\n'
  printf '  AGY Studio v%s · 一键继承持久化版 已就绪\n' "$target_ver"
  printf '------------------------------------------------------------\n'
  printf '  活跃版本目录 : %s\n' "$(basename "$target_dir")"
  printf '  共享数据目录 : shared-user-data/\n'
  printf '  管理台地址   : %s\n' "$studio_url"
  printf '  服务进程 PID : %s (%s)\n' "$SERVER_PID" "$RUNTIME_KIND"
  printf '------------------------------------------------------------\n'
  printf '  已自动继承的历史配置：\n'
  print_shared_inventory
  printf '------------------------------------------------------------\n'
  printf '  • 网页确认后点击「立即安装生效」即可把新版补丁写入 Antigravity。\n'
  printf '  • 若首次写入提示 macOS 权限，只需在「系统设置 → 隐私与安全性 → App 管理」\n'
  printf '    勾选一次当前终端，以后所有升级版本终身免重授。\n'
  printf '  • 按 Ctrl + C 可停止服务并安全退出。\n'
  printf '============================================================\n\n'

  if [ "$NO_OPEN_BROWSER" != "1" ] && command -v open >/dev/null 2>&1; then
    open "$studio_url" >/dev/null 2>&1 || true
  fi

  wait "$SERVER_PID" 2>/dev/null || true
  printf '{}\n' > "$session_file" 2>/dev/null || true
}

# ---------- 全自动 CLI 继承升级模式（--apply） ----------

run_auto_apply_upgrade() {
  target_dir="$1"
  target_ver="$2"

  if [ "$DRY_RUN" = "1" ]; then
    inherited_layers="$(run_node - "$SHARED_DATA_DIR/state" <<'NODE_EOF'
const fs = require('node:fs');
const path = require('node:path');
const stateDir = process.argv[2];
try {
  let target = path.join(stateDir, 'ui-preferences.json');
  if (!fs.existsSync(target) && fs.existsSync(stateDir)) {
    const packs = fs.readdirSync(stateDir).filter((n) => /\.agypack(\.json)?$/i.test(n));
    if (packs.length) target = path.join(stateDir, packs[0]);
  }
  if (fs.existsSync(target)) {
    const raw = JSON.parse(fs.readFileSync(target, 'utf8'));
    const obj = (raw && raw.payload && typeof raw.payload === 'object') ? raw.payload : raw;
    if (obj && obj.layers && typeof obj.layers === 'object') {
      const enabled = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6']
        .filter((k) => obj.layers[k] && (obj.layers[k] === true || obj.layers[k].enabled === true));
      process.stdout.write(enabled.length ? enabled.join(',') : 'none');
      process.exit(0);
    }
  }
} catch {}
process.stdout.write('all');
NODE_EOF
)"
    log_info "正在以继承层配置（--layers $inherited_layers）执行 AGY Studio v$target_ver 纯内存四道门禁干跑（只读，不改客户端）..."
    run_node "$target_dir/scripts/agy-studio-cli.mjs" dry-run --layers "$inherited_layers"
    return $?
  fi

  check_or_clean_existing_servers "$target_ver" "0" || true

  umask 022
  log_file="$SHARED_DATA_DIR/logs/mac-apply-temp-server.log"
  : > "$log_file"
  server_script="$target_dir/apps/desktop/src/studio-server.mjs"

  log_info "拉起临时本地服务（仅 127.0.0.1），按共享仓继承配置执行完整升级..."
  if [ "$RUNTIME_USE_ELECTRON_NODE" = "1" ]; then
    env \
      AGY_STUDIO_EDITION="portable" \
      ELECTRON_RUN_AS_NODE="1" \
      ELECTRON_NO_ASAR="1" \
      ELECTRON_NO_ATTACH_CONSOLE="1" \
      "$RUNTIME_BIN" "$server_script" --port 0 \
      >>"$log_file" 2>&1 &
  else
    env \
      AGY_STUDIO_EDITION="portable" \
      "$RUNTIME_BIN" --disallow-code-generation-from-strings "$server_script" --port 0 \
      >>"$log_file" 2>&1 &
  fi
  TEMP_PID=$!

  stop_temp_server() {
    kill -TERM "$TEMP_PID" 2>/dev/null || true
    wait "$TEMP_PID" 2>/dev/null || true
  }
  trap stop_temp_server EXIT INT TERM

  active_port=""
  active_token=""
  attempt=0
  while [ "$attempt" -lt 75 ]; do
    kill -0 "$TEMP_PID" 2>/dev/null || break
    cand_port="$(sed -n 's/.*AGY_STUDIO_SERVER_READY.*"port"[[:space:]]*:[[:space:]]*\([0-9][0-9]*\).*/\1/p' "$log_file" 2>/dev/null | tail -n 1 | tr -d '\r\n')"
    if [ -n "$cand_port" ] && query_health_json "$cand_port" >/dev/null 2>&1; then
      active_port="$cand_port"
      active_token="$(sed -n 's/.*AGY_STUDIO_SERVER_READY.*"token"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$log_file" 2>/dev/null | tail -n 1 | tr -d '\r\n')"
      break
    fi
    sleep 0.2
    attempt=$((attempt + 1))
  done

  if [ -z "$active_port" ] || [ -z "$active_token" ]; then
    log_err "临时本地服务启动失败，请检查 shared-user-data/logs/mac-apply-temp-server.log"
    tail -n 12 "$log_file" >&2 || true
    return 1
  fi

  apply_rc=0
  run_node - "$active_port" "$active_token" "$FORCE_CLOSE" "$RELAUNCH" <<'NODE_EOF' || apply_rc=$?
const port = process.argv[2];
const token = process.argv[3];
const forceClose = process.argv[4] === '1';
const relaunch = process.argv[5] === '1';
const baseUrl = `http://127.0.0.1:${port}`;
const headers = {
  'Content-Type': 'application/json',
  'X-AGY-Studio-Token': token,
};

async function main() {
  const prefsRes = await fetch(`${baseUrl}/api/prefs`, { headers });
  const rawPayload = await prefsRes.json();
  if (!prefsRes.ok || !rawPayload || rawPayload.ok === false) {
    throw new Error(`读取继承配置失败 (HTTP ${prefsRes.status})`);
  }
  const prefs = (rawPayload.prefs && typeof rawPayload.prefs === 'object')
    ? rawPayload.prefs
    : rawPayload;
  const rulesSwitches = prefs.rulesSwitches || prefs.rulesOverlay || undefined;

  const installBody = {
    activeProfile: prefs.activeProfile || 'codex-full',
    layers: prefs.layers || undefined,
    plugins: prefs.plugins || undefined,
    pluginMode: prefs.pluginMode || 'copy',
    advanced: prefs.advanced || undefined,
    rulesSwitches,
    rulesSyncMode: prefs.rulesSyncMode || 'modular',
    syncRules: Boolean(rulesSwitches),
    confirmLiveInstall: true,
    confirmLiveWrite: true,
    forceCloseRunning: forceClose,
    relaunchAfter: relaunch,
  };

  const instRes = await fetch(`${baseUrl}/api/install`, {
    method: 'POST',
    headers,
    body: JSON.stringify(installBody),
  });
  const data = await instRes.json();

  if (!data || data.ok !== true) {
    if (data && data.code === 'CLIENT_RUNNING_GUARD') {
      console.error('\n[提示] 检测到 Antigravity 正在运行，已安全暂停，未强杀窗口。');
      console.error('请按 Cmd + Q 退出 Antigravity 后重跑：./agy-studio.command apply');
      console.error('或者加自动关闭并重启参数：./agy-studio.command apply --force-close --relaunch\n');
    } else {
      console.error('\n[FAIL] 一键升级安装未完成：', data && (data.message || data.error || data.code || JSON.stringify(data)));
    }
    process.exit(1);
  }

  console.log('\n============================================================');
  console.log('  ✅ AGY Studio 全自动继承升级完成');
  console.log('------------------------------------------------------------');
  console.log('  结果摘要 :', data.message || '安装完成');
  if (data.rulesSyncResult) {
    console.log('  规则同步 :', data.rulesSyncResult.ok ? '已同步' : (data.rulesSyncResult.error || '未同步'));
  }
  console.log('============================================================\n');
}

main().catch((err) => {
  console.error('[ERROR]', err && err.message ? err.message : String(err));
  process.exit(1);
});
NODE_EOF

  stop_temp_server
  trap - EXIT INT TERM

  if [ "$apply_rc" -ne 0 ]; then
    return "$apply_rc"
  fi

  # 确保独立外置插件 Workspace Explorer 与 AGY Floating HUD 在全自动升级后同样保持最新同步
  sync_external_explorer_hook
  sync_external_hud_hook

  # 安装成功后对 Antigravity.app 执行真实严格验签
  for app_path in "/Applications/Antigravity.app" "${HOME:-}/Applications/Antigravity.app"; do
    if [ -d "$app_path" ] && command -v codesign >/dev/null 2>&1; then
      log_info "正在校验本地签名：codesign --verify --deep --strict $app_path"
      if codesign --verify --deep --strict "$app_path" 2>&1; then
        log_ok "签名校验通过：$app_path"
      else
        log_warn "签名校验返回非零状态，请手动检查 $app_path"
      fi
      break
    fi
  done
  return 0
}

# ---------- 客户端自动升级后一键原位自愈并启动（heal） ----------

run_silent_heal_and_launch() {
  target_dir="$1"
  target_ver="$2"

  heal_rc=0
  heal_cmd_script="$target_dir/一键自愈并启动-Antigravity.command"
  if [ -f "$heal_cmd_script" ]; then
    chmod +x "$heal_cmd_script" 2>/dev/null || true
    log_info "正在当前终端进程树下执行 v$target_ver 原位自愈（复用共享仓与终端 App 管理授权）..."
    set --
    [ "$DRY_RUN" = "1" ] && set -- "$@" "--dry-run"
    [ "$HUD_NO_LAUNCH" = "1" ] && set -- "$@" "--no-launch"
    /bin/zsh "$heal_cmd_script" "$@" || heal_rc=$?
  else
    log_info "当前版本未附带独立自愈脚本，回退至 CLI silent-heal..."
    set -- "silent-heal" "--auto-apply" "--confirm" "--confirm-live"
    [ "$DRY_RUN" = "1" ] && set -- "$@" "--dry-run"
    [ "$HUD_NO_LAUNCH" != "1" ] && set -- "$@" "--launch-client"
    run_node "$target_dir/scripts/agy-studio-cli.mjs" "$@" || heal_rc=$?
  fi

  if [ "$heal_rc" -eq 0 ] && [ "$DRY_RUN" != "1" ]; then
    sync_external_explorer_hook
    sync_external_hud_hook
  fi
  return "$heal_rc"
}

# ---------- 主流程路由 ----------

case "$COMMAND" in
  hud-status|hud-install|hud-rebuild|hud-test|hud-uninstall)
    run_external_hud_command "$COMMAND"
    exit $?
    ;;
  explorer-status|explorer-install|explorer-test|explorer-uninstall)
    run_external_explorer_command "$COMMAND"
    exit $?
    ;;
esac

RELEASES_JSON="$(resolve_releases_json "$TARGET_VERSION_ARG")"
SELECTED_VER="$(run_node - "$RELEASES_JSON" <<'NODE_EOF'
const d = JSON.parse(process.argv[2]);
process.stdout.write(d.selected ? d.selected.version : '');
NODE_EOF
)"
SELECTED_DIR_NAME="$(run_node - "$RELEASES_JSON" <<'NODE_EOF'
const d = JSON.parse(process.argv[2]);
process.stdout.write(d.selected && d.selected.dirName ? d.selected.dirName : '');
NODE_EOF
)"
SELECTED_ZIP_NAME="$(run_node - "$RELEASES_JSON" <<'NODE_EOF'
const d = JSON.parse(process.argv[2]);
process.stdout.write(d.selected && d.selected.zipName ? d.selected.zipName : '');
NODE_EOF
)"

if [ "$COMMAND" = "status" ]; then
  printf '\n============================================================\n'
  printf '  AGY Studio macOS 持久化架构全景状态\n'
  printf '============================================================\n'
  printf '工作区根目录 : %s\n' "$WORKSPACE_DIR"
  if [ -L "$CURRENT_LINK" ]; then
    printf '当前版本指针 : current -> %s\n' "$(readlink "$CURRENT_LINK")"
  else
    printf '当前版本指针 : 未建立\n'
  fi
  printf '运行引擎环境 : %s (%s)\n' "$RUNTIME_KIND" "$RUNTIME_BIN"
  printf '\n[1] 已发现的发行版（按 SemVer 降序）：\n'
  run_node - "$RELEASES_JSON" <<'NODE_EOF'
const d = JSON.parse(process.argv[2]);
if (!d.all.length) {
  console.log('  （未发现任何 AGY-Studio-v* 发行版或压缩包）');
} else {
  for (const item of d.all) {
    const status = item.dirName ? `已解压: ${item.dirName}` : `待解压压缩包: ${item.zipName}`;
    console.log(`  - v${item.version}  [${status}]`);
  }
}
NODE_EOF
  printf '\n[2] 共享持久化数据仓（shared-user-data/）：\n'
  if [ -d "$SHARED_DATA_DIR" ]; then
    print_shared_inventory
  else
    printf '  尚未初始化（首次执行 ./agy-studio.command 会自动迁移初始化）\n'
  fi
  if [ -d "$CURRENT_LINK" ] && [ -f "$CURRENT_LINK/scripts/agy-studio-cli.mjs" ]; then
    printf '\n[3] 当前客户端与补丁挂载实测体检（经 current）：\n'
    run_node "$CURRENT_LINK/scripts/agy-studio-cli.mjs" status || true
  fi
  printf '\n'
  exit 0
fi

if [ "$COMMAND" = "restore" ]; then
  if [ ! -d "$CURRENT_LINK" ] || [ ! -f "$CURRENT_LINK/scripts/agy-studio-cli.mjs" ]; then
    log_err "尚未建立 current 指针，请先运行 ./agy-studio.command sync。"
    exit 1
  fi
  log_info "正在通过共享纯净母本一键还原官方原版 Antigravity.app..."
  # shellcheck disable=SC2086
  run_node "$CURRENT_LINK/scripts/agy-studio-cli.mjs" restore --confirm --confirm-live $EXTRA_ARGS
  exit $?
fi

if [ "$COMMAND" = "use" ] && [ -z "$TARGET_VERSION_ARG" ]; then
  log_err "请指定要切换的版本号，例如：./agy-studio.command use v1.9.6"
  exit 1
fi

if [ -z "$SELECTED_VER" ]; then
  if [ -n "$TARGET_VERSION_ARG" ]; then
    log_err "在 $WORKSPACE_DIR 中未找到指定版本：$TARGET_VERSION_ARG"
  else
    log_err "在 $WORKSPACE_DIR 中未发现任何 AGY-Studio-v* 发行版目录或 .zip 压缩包。"
  fi
  exit 1
fi

log_info "目标版本已锁定：AGY Studio v$SELECTED_VER"
FINAL_DIR_NAME="$(extract_release_zip_if_needed "$SELECTED_VER" "$SELECTED_DIR_NAME" "$SELECTED_ZIP_NAME")" || exit 1
TARGET_DIR="$WORKSPACE_DIR/$FINAL_DIR_NAME"

case "$COMMAND" in
  overlay-status)
    if [ ! -f "$LOCAL_OVERLAY_SCRIPT" ]; then
      log_err "未找到 Local Overlay 脚本：$LOCAL_OVERLAY_SCRIPT"
      exit 1
    fi
    printf '\n============================================================\n'
    printf '  Local Overlay 定制叠加状态（v%s）\n' "$SELECTED_VER"
    printf '============================================================\n'
    run_node "$LOCAL_OVERLAY_SCRIPT" "$TARGET_DIR" --status
    printf '\n'
    exit $?
    ;;
  overlay-apply)
    if [ ! -f "$LOCAL_OVERLAY_SCRIPT" ]; then
      log_err "未找到 Local Overlay 脚本：$LOCAL_OVERLAY_SCRIPT"
      exit 1
    fi
    if [ "$DRY_RUN" = "1" ]; then
      run_node "$LOCAL_OVERLAY_SCRIPT" "$TARGET_DIR" --dry-run
    else
      run_node "$LOCAL_OVERLAY_SCRIPT" "$TARGET_DIR" --apply
    fi
    exit $?
    ;;
  overlay-revert)
    if [ ! -f "$LOCAL_OVERLAY_SCRIPT" ]; then
      log_err "未找到 Local Overlay 脚本：$LOCAL_OVERLAY_SCRIPT"
      exit 1
    fi
    run_node "$LOCAL_OVERLAY_SCRIPT" "$TARGET_DIR" --revert
    exit $?
    ;;
esac

prepare_release "$TARGET_DIR" "$SELECTED_VER"

case "$COMMAND" in
  sync)
    printf '\n✅ 已完成 v%s 一键配置继承与环境就绪（未启动服务）：\n' "$SELECTED_VER"
    print_shared_inventory
    printf '\n下一步：双击 agy-studio.command 启动管理台，或执行 ./agy-studio.command apply 全自动应用。\n\n'
    exit 0
    ;;
  use)
    printf '\n✅ 已成功切换当前版本指针至 v%s（共享配置仓 100% 保留）\n\n' "$SELECTED_VER"
    if [ "$LAUNCH_AFTER_USE" = "1" ]; then
      start_studio_server_interactive "$TARGET_DIR" "$SELECTED_VER"
    fi
    exit 0
    ;;
  apply)
    run_auto_apply_upgrade "$TARGET_DIR" "$SELECTED_VER"
    exit $?
    ;;
  heal)
    run_silent_heal_and_launch "$TARGET_DIR" "$SELECTED_VER"
    exit $?
    ;;
  up|launch)
    start_studio_server_interactive "$TARGET_DIR" "$SELECTED_VER"
    exit $?
    ;;
  *)
    log_err "未知命令：$COMMAND"
    print_usage
    exit 1
    ;;
esac

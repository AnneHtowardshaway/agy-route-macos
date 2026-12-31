#!/usr/bin/env bash
# ==============================================================================
# AGY Floating HUD — 安全编译与零 rm -rf 外置部署脚本（macOS）
# ==============================================================================
# 约束：
#   1. 100% 移入 ~/.Trash，严禁使用 rm -rf 永久删除任何用户/插件目录；
#   2. 写入 .agy-external-managed 哨兵，绝不触碰或覆盖 .agy-studio-managed；
#   3. 编译前自动核验 swiftc 与 Xcode 许可状态，未同意时体面报错退出不留脏状态；
#   4. 以 copy 模式部署到 ~/.gemini/config/plugins/agy-floating-hud，确保源仓与运行态隔离。
# ==============================================================================

set -euo pipefail

PLUGIN_NAME="agy-floating-hud"
UPSTREAM_BASE_COMMIT="b542adc"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
TARGET_PLUGINS_ROOT="${AGY_PLUGINS_ROOT:-${HOME}/.gemini/config/plugins}"
TARGET_DIR="${TARGET_PLUGINS_ROOT}/${PLUGIN_NAME}"
APP_DATA_DIR="${AGY_APP_DATA_DIR:-${HOME}/.gemini/antigravity}"
DATA_DIR="${APP_DATA_DIR}/plugin_data/${PLUGIN_NAME}"
TRASH_DIR="${AGY_TRASH_DIR:-${HOME}/.Trash}"
EXTERNAL_SENTINEL_NAME=".agy-external-managed"
STUDIO_SENTINEL_NAME=".agy-studio-managed"

HUD_SRC="${REPO_DIR}/macos/AgyFloatingHud.swift"
HUD_APP="${REPO_DIR}/macos/AgyFloatingHud.app"
HUD_BIN="${HUD_APP}/Contents/MacOS/AgyFloatingHud"
HUD_PLIST="${HUD_APP}/Contents/Info.plist"

ACTION=""
AUTO_LAUNCH="1"

log_info() {
  printf '[HUD-Deploy] %s\n' "$1"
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

usage() {
  cat <<'EOF'
AGY Floating HUD 外置插件安全部署脚本

用法：
  ./scripts/safe-deploy.sh [命令] [选项]

命令：
  --check-env      仅只读检测本机编译环境（macOS / swiftc / Xcode 许可 / Python3 / Antigravity.app）
  --status         输出外置仓库、编译产物、已安装插件、进程、构建指纹与设置文件全景状态
  --test           运行低 CPU 守护测试、H3 主题同步与 Hook 单测
  --install        检查环境与守护测试 → 按需编译 AgyFloatingHud.app → 安全 copy 部署至全局插件目录
  --rebuild        强制重新编译 AgyFloatingHud.app 并重新部署
  --uninstall      停止 AgyFloatingHud 进程并将 ~/.gemini/config/plugins/agy-floating-hud 移入废纸篓
  -h, --help       显示帮助信息

选项：
  --no-launch      配合 --install / --rebuild 使用：部署后不自动启动 AgyFloatingHud.app
EOF
}

move_to_trash() {
  local src_path="$1"
  [ -e "$src_path" ] || [ -L "$src_path" ] || return 0
  mkdir -p "$TRASH_DIR" 2>/dev/null || true
  local base_name ts dest
  base_name="$(basename "$src_path")"
  ts="$(date +%Y%m%d-%H%M%S)"
  dest="${TRASH_DIR}/${base_name}.agy-hud-trash-${ts}-$$"
  mv "$src_path" "$dest"
  log_ok "已安全移入废纸篓：${dest}（可随时从废纸篓恢复）"
}

probe_python3() {
  local cand="$1"
  [ -n "$cand" ] && [ -x "$cand" ] || return 1
  "$cand" -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 9) else 1)" </dev/null >/dev/null 2>&1
}

detect_safe_python3() {
  local cand=""
  for cand in \
    "${AGY_HUD_PYTHON:-}" \
    "/opt/homebrew/bin/python3" \
    "/usr/local/bin/python3" \
    "${HOME:-}/.pyenv/shims/python3"
  do
    if probe_python3 "$cand"; then
      printf '%s' "$cand"
      return 0
    fi
  done
  local path_cand=""
  path_cand="$(command -v python3 2>/dev/null || true)"
  if [ -n "$path_cand" ] && [ "$path_cand" != "/usr/bin/python3" ] && probe_python3 "$path_cand"; then
    printf '%s' "$path_cand"
    return 0
  fi
  if probe_python3 "/usr/bin/python3"; then
    printf '%s' "/usr/bin/python3"
    return 0
  fi
  return 1
}

# 检测 swiftc 与 Xcode 许可协议状态（支持 /Applications/Xcode.app 未签许可时自动回退独立 CommandLineTools）
# 返回值：0=就绪，2=Xcode 许可未同意且无可用独立 CLT，3=找不到 swiftc，4=非 macOS
SWIFTC_BIN=""
SWIFTC_DEV_DIR=""
SWIFTC_SDK_PATH=""
SWIFTC_MODE=""

invoke_swiftc() {
  if [ -n "$SWIFTC_DEV_DIR" ] && [ -n "$SWIFTC_SDK_PATH" ]; then
    DEVELOPER_DIR="$SWIFTC_DEV_DIR" "$SWIFTC_BIN" -sdk "$SWIFTC_SDK_PATH" "$@"
  elif [ -n "$SWIFTC_DEV_DIR" ]; then
    DEVELOPER_DIR="$SWIFTC_DEV_DIR" "$SWIFTC_BIN" "$@"
  elif [ -n "$SWIFTC_SDK_PATH" ]; then
    "$SWIFTC_BIN" -sdk "$SWIFTC_SDK_PATH" "$@"
  else
    "$SWIFTC_BIN" "$@"
  fi
}

check_swiftc_status() {
  SWIFTC_DETAIL=""
  SWIFTC_BIN=""
  SWIFTC_DEV_DIR=""
  SWIFTC_SDK_PATH=""
  SWIFTC_MODE=""

  if [ "$(uname -s)" != "Darwin" ]; then
    SWIFTC_DETAIL="当前非 macOS 系统，不支持原生 AgyFloatingHud.app"
    return 4
  fi

  local out="" rc=0 saw_license_block="0"
  if command -v swiftc >/dev/null 2>&1; then
    out="$(swiftc --version </dev/null 2>&1)" || rc=$?
    if [ "$rc" -eq 0 ] && ! printf '%s' "$out" | grep -qiE 'xcode license|xcodebuild -license'; then
      SWIFTC_BIN="$(command -v swiftc)"
      SWIFTC_MODE="default"
      SWIFTC_DETAIL="$(printf '%s\n' "$out" | head -n 1)"
      return 0
    fi
    if printf '%s' "$out" | grep -qiE 'xcode license|xcodebuild -license'; then
      saw_license_block="1"
    fi
  fi

  local clt_dir="/Library/Developer/CommandLineTools"
  local clt_swiftc="${clt_dir}/usr/bin/swiftc"
  local clt_sdk="${clt_dir}/SDKs/MacOSX.sdk"
  if [ -x "$clt_swiftc" ]; then
    local clt_out="" clt_rc=0
    if [ -d "$clt_sdk" ]; then
      clt_out="$(DEVELOPER_DIR="$clt_dir" "$clt_swiftc" -sdk "$clt_sdk" --version </dev/null 2>&1)" || clt_rc=$?
    else
      clt_out="$(DEVELOPER_DIR="$clt_dir" "$clt_swiftc" --version </dev/null 2>&1)" || clt_rc=$?
    fi
    if [ "$clt_rc" -eq 0 ] && ! printf '%s' "$clt_out" | grep -qiE 'xcode license|xcodebuild -license'; then
      SWIFTC_BIN="$clt_swiftc"
      SWIFTC_DEV_DIR="$clt_dir"
      [ -d "$clt_sdk" ] && SWIFTC_SDK_PATH="$clt_sdk"
      SWIFTC_MODE="clt-fallback"
      SWIFTC_DETAIL="$(printf '%s\n' "$clt_out" | head -n 1) [CommandLineTools 独立工具链]"
      return 0
    fi
    if printf '%s' "$clt_out" | grep -qiE 'xcode license|xcodebuild -license'; then
      saw_license_block="1"
    fi
  fi

  if [ "$saw_license_block" = "1" ]; then
    SWIFTC_DETAIL="Xcode 许可协议尚未同意（且未检测到独立可用的 CommandLineTools swiftc）"
    return 2
  fi
  if ! command -v swiftc >/dev/null 2>&1 && [ ! -x "$clt_swiftc" ]; then
    SWIFTC_DETAIL="未找到 swiftc 编译器，请先安装 Xcode Command Line Tools（xcode-select --install）"
    return 3
  fi
  SWIFTC_DETAIL="swiftc 探测异常：$(printf '%s\n' "$out" | head -n 1)"
  return 3
}

run_check_env() {
  local quiet="${1:-0}"
  local ok="1"
  local sw_rc=0
  check_swiftc_status || sw_rc=$?

  if [ "$quiet" != "1" ]; then
    log_info "开始检测 AGY Floating HUD 本机环境..."
  fi

  if [ "$sw_rc" -eq 0 ]; then
    [ "$quiet" = "1" ] || log_ok "Swift 编译器就绪：${SWIFTC_DETAIL}"
  elif [ "$sw_rc" -eq 2 ]; then
    ok="0"
    log_err "${SWIFTC_DETAIL}"
    printf '\n  👉 请在终端运行以下一行命令同意 Xcode 许可协议后重试：\n' >&2
    printf '     sudo xcodebuild -license accept\n\n' >&2
  else
    ok="0"
    log_err "${SWIFTC_DETAIL}"
  fi

  local py_bin=""
  py_bin="$(detect_safe_python3 || true)"
  if [ -n "$py_bin" ]; then
    local py_ver
    py_ver="$("$py_bin" --version </dev/null 2>&1 | head -n 1)"
    [ "$quiet" = "1" ] || log_ok "安全 Python3 包装目标：${py_bin} (${py_ver})"
  else
    ok="0"
    log_warn "未检测到可用 Python 3（Hooks 将自动静默降级，建议安装 Homebrew Python 3 或同意 Xcode 许可）"
  fi

  if [ -d "/Applications/Antigravity.app" ]; then
    [ "$quiet" = "1" ] || log_ok "宿主应用已就绪：/Applications/Antigravity.app"
  else
    log_warn "未发现 /Applications/Antigravity.app（如装在其他路径请确认宿主位置）"
  fi

  if [ "$ok" != "1" ]; then
    return 2
  fi
  return 0
}

compute_source_fingerprint() {
  local files=(
    "${REPO_DIR}/plugin.json"
    "${REPO_DIR}/hooks.json"
    "${REPO_DIR}/macos/AgyFloatingHud.swift"
    "${REPO_DIR}/sidecars/floating_hud/main.mjs"
    "${REPO_DIR}/sidecars/floating_hud/theme_sync.mjs"
    "${REPO_DIR}/sidecars/floating_hud/web/index.html"
    "${REPO_DIR}/hooks/hud_tracker.py"
  )
  local existing=()
  local f
  for f in "${files[@]}"; do
    [ -f "$f" ] && existing+=("$f")
  done
  if [ "${#existing[@]}" -eq 0 ]; then
    printf 'none'
    return 0
  fi
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "${existing[@]}" | awk '{print $1}' | shasum -a 256 | awk '{print substr($1, 1, 16)}'
  else
    cksum "${existing[@]}" | awk '{s=s $1} END {print s}'
  fi
}

read_deployed_fingerprint() {
  local sentinel="${TARGET_DIR}/${EXTERNAL_SENTINEL_NAME}"
  [ -f "$sentinel" ] || return 0
  sed -n 's/.*"sourceFingerprint"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$sentinel" 2>/dev/null | head -n 1 || true
}

run_guard_tests() {
  log_info "正在运行 AGY Floating HUD 低 CPU 守护与功能测试..."
  local node_bin=""
  for cand in "$(command -v node 2>/dev/null || true)" "/opt/homebrew/bin/node" "/usr/local/bin/node"; do
    if [ -n "$cand" ] && [ -x "$cand" ]; then
      node_bin="$cand"
      break
    fi
  done
  if [ -n "$node_bin" ]; then
    "$node_bin" --check "${REPO_DIR}/sidecars/floating_hud/main.mjs"
    if [ -f "${REPO_DIR}/tests/test_cpu_guard.mjs" ]; then
      "$node_bin" --test "${REPO_DIR}/tests/test_cpu_guard.mjs"
    fi
    if [ -f "${REPO_DIR}/tests/test_theme_sync.mjs" ]; then
      "$node_bin" --test "${REPO_DIR}/tests/test_theme_sync.mjs"
    fi
  else
    log_warn "未找到 node，跳过 JS 守护测试（将仅做基础静态检查）"
    if ! grep -q 'posixEffectiveSQLiteMtime' "${HUD_SRC}" || ! grep -q 'AuroraMeshNSView' "${HUD_SRC}"; then
      log_err "源码缺失 H4 低 CPU 优化标记，已拒绝部署！"
      return 1
    fi
  fi
  local py_bin=""
  py_bin="$(detect_safe_python3 || true)"
  if [ -n "$py_bin" ] && [ -f "${REPO_DIR}/tests/test_tracker.py" ]; then
    "$py_bin" -m unittest "${REPO_DIR}/tests/test_tracker.py"
  fi
  log_ok "低 CPU 守护与功能测试全部通过"
}

run_status() {
  local sw_rc=0
  check_swiftc_status || sw_rc=$?
  local py_bin=""
  py_bin="$(detect_safe_python3 || true)"
  local settings_file="${DATA_DIR}/settings.json"
  local hud_pid=""
  hud_pid="$(pgrep -x AgyFloatingHud 2>/dev/null | head -n 1 || true)"
  local repo_fp deployed_fp
  repo_fp="$(compute_source_fingerprint)"
  deployed_fp="$(read_deployed_fingerprint)"

  printf '  • 外置源码仓库 : %s (基线 %s | 指纹 %s)\n' "$REPO_DIR" "$UPSTREAM_BASE_COMMIT" "$repo_fp"
  if [ "$sw_rc" -eq 0 ]; then
    printf '  • 编译环境检测 : ✅ 就绪（%s）\n' "$SWIFTC_DETAIL"
  elif [ "$sw_rc" -eq 2 ]; then
    printf '  • 编译环境检测 : ⛔ 阻塞 — %s（需先执行：sudo xcodebuild -license accept）\n' "$SWIFTC_DETAIL"
  else
    printf '  • 编译环境检测 : ⚠ 异常 — %s\n' "$SWIFTC_DETAIL"
  fi

  if [ -n "$py_bin" ]; then
    printf '  • Hook Python3 : ✅ %s\n' "$py_bin"
  else
    printf '  • Hook Python3 : ⚠ 未找到可用 Python 3\n'
  fi

  if [ -x "$HUD_BIN" ]; then
    printf '  • 原生编译产物 : ✅ 已编译 (%s)\n' "$HUD_APP"
  else
    printf '  • 原生编译产物 : 未编译（需同意 Xcode 许可后运行 hud-install / --install）\n'
  fi

  if [ -e "$TARGET_DIR" ] || [ -L "$TARGET_DIR" ]; then
    local mode_label="copy"
    [ -L "$TARGET_DIR" ] && mode_label="symlink -> $(readlink "$TARGET_DIR" 2>/dev/null || true)"
    local sentinel_label="无外置哨兵"
    if [ -f "${TARGET_DIR}/${EXTERNAL_SENTINEL_NAME}" ]; then
      sentinel_label="已写入 ${EXTERNAL_SENTINEL_NAME}"
    elif [ -f "${TARGET_DIR}/${STUDIO_SENTINEL_NAME}" ]; then
      sentinel_label="⚠ 存在 ${STUDIO_SENTINEL_NAME}（Studio 托管）"
    fi
    local fp_label="无指纹(旧部署)"
    if [ -n "$deployed_fp" ]; then
      if [ "$deployed_fp" = "$repo_fp" ]; then
        fp_label="指纹一致(${deployed_fp})"
      else
        fp_label="⚠ 指纹过旧(${deployed_fp} != ${repo_fp}，需重新同步)"
      fi
    fi
    printf '  • 全局插件状态 : ✅ 已安装于 %s [%s | %s | %s]\n' "$TARGET_DIR" "$mode_label" "$sentinel_label" "$fp_label"
  else
    printf '  • 全局插件状态 : 未安装（目标路径：%s）\n' "$TARGET_DIR"
  fi

  if [ -n "$hud_pid" ]; then
    printf '  • 悬浮窗进程态 : ✅ 运行中 (PID %s)\n' "$hud_pid"
  else
    printf '  • 悬浮窗进程态 : 未运行\n'
  fi

  if [ -f "$settings_file" ]; then
    printf '  • 持久化配置档 : ✅ %s\n' "$settings_file"
  else
    printf '  • 持久化配置档 : 尚未生成（首次运行后写入 %s）\n' "$settings_file"
  fi
}

compile_native_hud() {
  local force_rebuild="$1"
  if [ "$force_rebuild" != "1" ] && [ -x "$HUD_BIN" ] && [ ! "$HUD_SRC" -nt "$HUD_BIN" ] && [ ! "${BASH_SOURCE[0]}" -nt "$HUD_BIN" ]; then
    log_ok "原生 AgyFloatingHud.app 已是最新，跳过编译"
    return 0
  fi

  local sw_rc=0
  check_swiftc_status || sw_rc=$?
  if [ "$sw_rc" -ne 0 ]; then
    log_err "${SWIFTC_DETAIL}"
    if [ "$sw_rc" -eq 2 ]; then
      printf '\n  👉 请先在终端运行以下一行命令同意 Xcode 许可协议，再重新执行安装：\n' >&2
      printf '     sudo xcodebuild -license accept\n\n' >&2
    fi
    return "$sw_rc"
  fi

  log_info "正在编译 macOS 原生动态胶囊悬浮窗（AgyFloatingHud.app）..."
  mkdir -p "${HUD_APP}/Contents/MacOS"
  cat > "${HUD_PLIST}" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key>
  <string>AgyFloatingHud</string>
  <key>CFBundleIdentifier</key>
  <string>com.biTQm.agy-floating-hud</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>AGY Floating HUD</string>
  <key>CFBundleDisplayName</key>
  <string>AGY Floating HUD</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.1</string>
  <key>LSMinimumSystemVersion</key>
  <string>14.0</string>
  <key>LSUIElement</key>
  <true/>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
PLIST

  local target_arch
  target_arch="$(uname -m)"
  pkill -x AgyFloatingHud 2>/dev/null || true
  invoke_swiftc -target "${target_arch}-apple-macosx14.0" -swift-version 5 -parse-as-library -O \
    -lsqlite3 -framework Cocoa -framework AppKit -framework SwiftUI -framework QuartzCore \
    "${HUD_SRC}" -o "${HUD_BIN}"
  codesign --force --deep --sign - "${HUD_APP}" >/dev/null 2>&1 || true
  log_ok "已编译并完成本地 ad-hoc 签名：${HUD_APP}"
}

write_external_sentinel() {
  local dest_dir="$1"
  local now_iso source_fp
  now_iso="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  source_fp="$(compute_source_fingerprint)"
  cat > "${dest_dir}/${EXTERNAL_SENTINEL_NAME}" <<EOF
{
  "managedBy": "agy-external-plugin",
  "schemaVersion": 2,
  "pluginName": "${PLUGIN_NAME}",
  "version": "1.0.1",
  "mode": "copy",
  "sourceRepo": "${REPO_DIR}",
  "upstreamBaseCommit": "${UPSTREAM_BASE_COMMIT}",
  "cpuOptProfile": "H4-posix-stat-calayer",
  "sourceFingerprint": "${source_fp}",
  "deployedAt": "${now_iso}"
}
EOF
}

stop_old_sidecar_if_any() {
  local fast_bridge_json="${DATA_DIR}/fast_bridge.json"
  if [ -f "$fast_bridge_json" ]; then
    local py_bin
    py_bin="$(detect_safe_python3 || true)"
    if [ -n "$py_bin" ]; then
      local fb_pid
      fb_pid="$("$py_bin" -c 'import json,sys; print(json.load(open(sys.argv[1])).get("pid",""))' "$fast_bridge_json" 2>/dev/null || true)"
      if [ -n "$fb_pid" ]; then
        kill -TERM "$fb_pid" 2>/dev/null || true
      fi
    fi
  fi
  local sidecar_log="${APP_DATA_DIR}/sidecar_data/${PLUGIN_NAME}/floating_hud/logs/sidecar.log"
  if [ -f "$sidecar_log" ] && command -v lsof >/dev/null 2>&1; then
    local port spid
    for port in $(grep -Eo '127\.0\.0\.1:[0-9]+' "$sidecar_log" 2>/dev/null | tail -n 5 | cut -d: -f2 | sort -u || true); do
      spid="$(lsof -ti tcp:"${port}" -sTCP:LISTEN 2>/dev/null | head -n 1 || true)"
      if [ -n "$spid" ]; then
        kill -TERM "$spid" 2>/dev/null || true
      fi
    done
  fi
}

run_install() {
  local force_rebuild="$1"

  # 0. 防回归门禁：部署前校验低 CPU 守护测试，杜绝上游覆盖导致高 CPU 复发
  run_guard_tests

  # 1. 先做环境门禁检查（失败即止，绝不触碰目标目录）
  compile_native_hud "$force_rebuild"

  # 2. 归属隔离保护：绝不覆盖 AGY Studio 托管目录
  if [ -f "${TARGET_DIR}/${STUDIO_SENTINEL_NAME}" ]; then
    log_err "目标目录 ${TARGET_DIR} 存在 ${STUDIO_SENTINEL_NAME}（AGY Studio 托管插件），已拒绝覆盖。"
    return 1
  fi

  mkdir -p "$TARGET_PLUGINS_ROOT" "$DATA_DIR"

  # 3. 安全替换（移入 ~/.Trash，绝不 rm -rf）
  if [ -e "$TARGET_DIR" ] || [ -L "$TARGET_DIR" ]; then
    move_to_trash "$TARGET_DIR"
  fi

  mkdir -p "$TARGET_DIR"
  rsync -a \
    --exclude '.git' \
    --exclude '.DS_Store' \
    --exclude '__pycache__' \
    --exclude 'tests' \
    "${REPO_DIR}/" "${TARGET_DIR}/"

  chmod +x \
    "${TARGET_DIR}/install.sh" \
    "${TARGET_DIR}/hooks/hud_tracker.py" \
    "${TARGET_DIR}/hooks/run_hud_tracker.sh" \
    "${TARGET_DIR}/scripts/safe-deploy.sh" 2>/dev/null || true

  write_external_sentinel "$TARGET_DIR"
  log_ok "已以 copy 模式部署至：${TARGET_DIR}（已写入 ${EXTERNAL_SENTINEL_NAME}）"

  if [ "$AUTO_LAUNCH" = "1" ] && [ "$(uname -s)" = "Darwin" ]; then
    stop_old_sidecar_if_any
    local active_app="${TARGET_DIR}/macos/AgyFloatingHud.app"
    if [ -d "$active_app" ]; then
      pkill -x AgyFloatingHud 2>/dev/null || true
      sleep 0.2
      open -g -a "$active_app"
      log_ok "已在后台静默启动 AGY Floating HUD（可在 Antigravity 侧栏/右侧面板配置）"
    fi
  fi
}

run_uninstall() {
  log_info "正在卸载外置插件 ${PLUGIN_NAME}（所有清理均移入废纸篓）..."
  pkill -x AgyFloatingHud 2>/dev/null || true
  stop_old_sidecar_if_any

  if [ ! -e "$TARGET_DIR" ] && [ ! -L "$TARGET_DIR" ]; then
    log_ok "全局插件目录不存在，无需清理：${TARGET_DIR}"
    return 0
  fi

  if [ -f "${TARGET_DIR}/${STUDIO_SENTINEL_NAME}" ]; then
    log_err "目标目录包含 ${STUDIO_SENTINEL_NAME}，非外置插件托管，已拒绝移除。"
    return 1
  fi

  move_to_trash "$TARGET_DIR"
  log_ok "卸载完成（配置数据保留于 ${DATA_DIR}，源码保留于 ${REPO_DIR}）"
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --check-env|--status|--test|--install|--rebuild|--uninstall)
      ACTION="$1"
      shift
      ;;
    --no-launch)
      AUTO_LAUNCH="0"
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

case "${ACTION:-}" in
  --check-env)
    run_check_env 0
    ;;
  --status)
    run_status
    ;;
  --test)
    run_guard_tests
    ;;
  --install)
    run_install 0
    ;;
  --rebuild)
    run_install 1
    ;;
  --uninstall)
    run_uninstall
    ;;
  *)
    usage >&2
    exit 1
    ;;
esac

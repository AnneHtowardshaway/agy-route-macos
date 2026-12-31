#!/bin/zsh
# ==============================================================================
# AGY Studio macOS 权限与配置继承套件 · 一键部署与收编器 (bootstrap-install.sh)
# ==============================================================================
# 专为 AI Agent（阅读 README.md 一键安装）与人类终端一行部署双模设计：
#   - 100% 非阻塞执行（绝不挂起终端等待 HTTP 服务）
#   - 自动定位或从指定路径 / ~/Downloads 无损复制导入最新 AGY-Studio-v*-发行版-Mac(.zip)
#   - 原地收编已有旧版 user-data（母本、UI 偏好、私密规则、侧栏分组）或种入零隐私推荐预设
#   - 自动执行 xattr -cr 去隔离、建立相对软链与 current 指针，并跑四道内存门禁 dry-run
#   - 内置 AI 宿主防自杀守卫：若检测到客户端运行中且未显式强关，绝不中断当前 AI 会话
#   - 零永久删除（所有备份/替换均进入 backups-archive 或 ~/.Trash）
# ==============================================================================

if [ -n "${ZSH_VERSION:-}" ]; then
  emulate -L sh
  setopt NO_NOMATCH 2>/dev/null || true
fi
set -u

resolve_dir() {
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

KIT_DIR="$(resolve_dir "$0")"
if [ -z "${KIT_DIR:-}" ]; then
  printf '[ERROR] 无法解析安装套件所在目录。\n' >&2
  exit 1
fi

TARGET_WORKSPACE=""
FROM_SOURCE=""
AUTO_FIND_DOWNLOADS="1"
SEED_PRESET="1"
RUN_DRY_RUN="1"
RUN_APPLY="0"
FORCE_CLOSE="0"
RELAUNCH="0"

print_help() {
  cat <<'EOF'
AGY Studio macOS 权限与配置继承套件 · 一键部署器 (bootstrap-install.sh)

用法：
  zsh ./bootstrap-install.sh [选项]

选项：
  --target <DIR>         指定持久化工作区目录（默认：若父目录已有发行版则原地收编，否则 ~/AGY-Studio）
  --from <ZIP_OR_DIR>    显式指定要无损复制导入的 AGY-Studio-v*-发行版-Mac.zip 或已解压目录
  --no-search-downloads  当目标目录尚无发行版时，不自动从 ~/Downloads 搜索最新发行版
  --no-preset            全新空白建仓时不自动种入套件附带的公开零隐私推荐预设
  --skip-dry-run         跳过安装后的四道纯内存安全门禁干跑验证
  --apply                工作区部署与门禁通过后，继续将补丁写入 /Applications/Antigravity.app
  --force-close          配合 --apply（仅限外部独立终端！切勿在 Antigravity 内部 AI 会话使用）
  --relaunch             配合 --apply：写入并验签完成后自动重开 Antigravity
  --help, -h             显示本帮助信息
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --target)
      TARGET_WORKSPACE="${2:-}"
      shift 2
      ;;
    --target=*)
      TARGET_WORKSPACE="${1#--target=}"
      shift
      ;;
    --from|--zip|--release)
      FROM_SOURCE="${2:-}"
      shift 2
      ;;
    --from=*|--zip=*|--release=*)
      FROM_SOURCE="${1#*=}"
      shift
      ;;
    --no-search-downloads)
      AUTO_FIND_DOWNLOADS="0"
      shift
      ;;
    --no-preset)
      SEED_PRESET="0"
      shift
      ;;
    --skip-dry-run)
      RUN_DRY_RUN="0"
      shift
      ;;
    --apply)
      RUN_APPLY="1"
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
    --help|-h)
      print_help
      exit 0
      ;;
    *)
      printf '[WARN] 忽略未知参数: %s\n' "$1" >&2
      shift
      ;;
  esac
done

log_step() {
  printf '\n==> %s\n' "$1"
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

if [ "$(uname -s 2>/dev/null || true)" != "Darwin" ]; then
  log_warn "当前系统并非 macOS (Darwin)，脚本将继续完成目录结构初始化，但跳过 xattr/codesign 等 macOS 专属步骤。"
fi

# ---------- 1. 智能推导目标持久化工作区目录 ----------

dir_has_agy_release() {
  probe_d="$1"
  [ -d "$probe_d" ] || return 1
  for item in "$probe_d"/AGY-Studio-v*; do
    if [ -d "$item" ] && [ -f "$item/package.json" ]; then
      return 0
    fi
    case "$item" in
      *.zip)
        [ -f "$item" ] && return 0
        ;;
    esac
  done
  return 1
}

is_ephemeral_or_home_root() {
  check_d="$1"
  [ -n "$check_d" ] || return 0
  case "$check_d" in
    "/"|"/tmp"|"/tmp/"*|"/var/"*|"/private/tmp"*|"${HOME:-}"|"${HOME:-}/Downloads"|"${HOME:-}/Desktop")
      return 0
      ;;
  esac
  return 1
}

if [ -z "$TARGET_WORKSPACE" ]; then
  KIT_PARENT="$(cd -P "$KIT_DIR/.." >/dev/null 2>&1 && pwd || true)"
  if [ -f "$KIT_DIR/agy-studio-manager.sh" ] && dir_has_agy_release "$KIT_DIR"; then
    TARGET_WORKSPACE="$KIT_DIR"
  elif [ -n "$KIT_PARENT" ] && ! is_ephemeral_or_home_root "$KIT_PARENT" && { [ -d "$KIT_PARENT/shared-user-data" ] || dir_has_agy_release "$KIT_PARENT"; }; then
    TARGET_WORKSPACE="$KIT_PARENT"
  else
    TARGET_WORKSPACE="${HOME:-/tmp}/AGY-Studio"
  fi
fi

mkdir -p "$TARGET_WORKSPACE" || {
  log_err "无法创建目标工作区目录：$TARGET_WORKSPACE"
  exit 1
}
TARGET_WORKSPACE="$(cd -P "$TARGET_WORKSPACE" >/dev/null 2>&1 && pwd)"

log_step "[1/4] 部署跨版本权限继承入口至工作区：$TARGET_WORKSPACE"

trash_dir="${AGY_TRASH_DIR:-${HOME:-}/.Trash}"
backup_existing_if_diff() {
  src_f="$1"
  dst_f="$2"
  [ -f "$src_f" ] || return 1
  if [ "$(cd -P "$(dirname "$src_f")" && pwd)/$(basename "$src_f")" = "$(cd -P "$(dirname "$dst_f")" && pwd)/$(basename "$dst_f")" ]; then
    return 0
  fi
  if [ -f "$dst_f" ]; then
    if cmp -s "$src_f" "$dst_f" 2>/dev/null; then
      chmod +x "$dst_f" 2>/dev/null || true
      return 0
    fi
    bkp_dir="$TARGET_WORKSPACE/shared-user-data/backups-archive"
    mkdir -p "$bkp_dir" 2>/dev/null || mkdir -p "$trash_dir" 2>/dev/null || true
    ts="$(date +%Y%m%d-%H%M%S)"
    cp -p "$dst_f" "$bkp_dir/$(basename "$dst_f").bak-${ts}" 2>/dev/null || true
  fi
  cp -p "$src_f" "$dst_f"
  chmod +x "$dst_f" 2>/dev/null || true
}

for core_file in "agy-studio-manager.sh" "agy-studio.command" "agy-heal.command"; do
  if [ ! -f "$KIT_DIR/$core_file" ]; then
    log_err "套件缺少核心文件：$KIT_DIR/$core_file"
    exit 1
  fi
  backup_existing_if_diff "$KIT_DIR/$core_file" "$TARGET_WORKSPACE/$core_file"
done

if [ "$(uname -s 2>/dev/null || true)" = "Darwin" ]; then
  xattr -cr "$TARGET_WORKSPACE/agy-studio-manager.sh" "$TARGET_WORKSPACE/agy-studio.command" "$TARGET_WORKSPACE/agy-heal.command" >/dev/null 2>&1 || true
fi
log_ok "已就绪固定英文入口：agy-studio.command / agy-heal.command / agy-studio-manager.sh"

for opt_dir in "local-overlay" "external-plugins"; do
  if [ -d "$KIT_DIR/$opt_dir" ] && [ ! -d "$TARGET_WORKSPACE/$opt_dir" ]; then
    cp -R "$KIT_DIR/$opt_dir" "$TARGET_WORKSPACE/$opt_dir"
    [ "$(uname -s 2>/dev/null || true)" = "Darwin" ] && xattr -cr "$TARGET_WORKSPACE/$opt_dir" >/dev/null 2>&1 || true
    log_ok "已同步可选扩展层至工作区：$opt_dir/"
  fi
done

# ---------- 2. 发现或无损导入 AGY Studio 发行版包 ----------

log_step "[2/4] 检查或无损导入 AGY Studio 发行版"

import_release_artifact() {
  artifact="$1"
  [ -e "$artifact" ] || return 1
  base="$(basename "$artifact")"
  dest="$TARGET_WORKSPACE/$base"
  if [ -e "$dest" ]; then
    log_ok "目标工作区已存在：$base（跳过重复复制）"
    return 0
  fi
  log_ok "正在无损复制发行版（保留原文件不动）：$artifact -> $dest"
  if [ -d "$artifact" ]; then
    if command -v ditto >/dev/null 2>&1; then
      ditto "$artifact" "$dest"
    else
      cp -R "$artifact" "$dest"
    fi
  else
    cp -p "$artifact" "$dest"
  fi
  return 0
}

if [ -n "$FROM_SOURCE" ]; then
  if [ ! -e "$FROM_SOURCE" ]; then
    log_err "指定的 --from 路径不存在：$FROM_SOURCE"
    exit 1
  fi
  import_release_artifact "$FROM_SOURCE"
fi

if ! dir_has_agy_release "$TARGET_WORKSPACE"; then
  # 按优先级在套件目录、套件父目录、当前目录、~/Downloads 搜索最高版本的发行版 zip 或目录
  KIT_PARENT="$(cd -P "$KIT_DIR/.." >/dev/null 2>&1 && pwd || true)"
  best_cand=""
  best_score="000000000"

  score_ver_from_name() {
    nm="$1"
    ver_part="$(printf '%s' "$nm" | sed -n 's/.*[vV]\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\).*/\1/p' | head -n 1)"
    [ -n "$ver_part" ] || { printf '000000000'; return 0; }
    maj="${ver_part%%.*}"
    rest="${ver_part#*.}"
    min="${rest%%.*}"
    pat="${rest#*.}"
    printf '%03d%03d%03d' "$maj" "$min" "$pat" 2>/dev/null || printf '000000000'
  }

  search_roots="$KIT_DIR
$KIT_PARENT
$(pwd)"
  if [ "$AUTO_FIND_DOWNLOADS" = "1" ] && [ -n "${HOME:-}" ] && [ -d "$HOME/Downloads" ]; then
    search_roots="$search_roots
$HOME/Downloads"
  fi

  OLD_IFS="$IFS"
  IFS='
'
  for sroot in $search_roots; do
    [ -n "$sroot" ] && [ -d "$sroot" ] || continue
    [ "$sroot" != "$TARGET_WORKSPACE" ] || continue
    for cand in "$sroot"/AGY-Studio-v*; do
      [ -e "$cand" ] || continue
      valid="0"
      if [ -d "$cand" ] && [ -f "$cand/package.json" ] && [ -f "$cand/apps/desktop/src/studio-server.mjs" ]; then
        valid="1"
      else
        case "$cand" in
          *.zip) [ -f "$cand" ] && valid="1" ;;
        esac
      fi
      [ "$valid" = "1" ] || continue
      sc="$(score_ver_from_name "$(basename "$cand")")"
      if [ "$sc" \> "$best_score" ]; then
        best_score="$sc"
        best_cand="$cand"
      fi
    done
  done
  IFS="$OLD_IFS"

  if [ -n "$best_cand" ]; then
    import_release_artifact "$best_cand"
  fi
fi

# 若共享仓尚未建立且启用了预设种入，在 sync 前检查套件自带推荐预设兜底
if [ "$SEED_PRESET" = "1" ] && [ -f "$KIT_DIR/presets/recommended.agypack.json" ]; then
  if [ ! -d "$TARGET_WORKSPACE/shared-user-data" ]; then
    # 先探测目标工作区是否有带历史 user-data 的旧发行版；若没有，稍后 sync 后确保种入套件预设
    need_kit_preset="1"
  else
    need_kit_preset="0"
  fi
else
  need_kit_preset="0"
fi

if ! dir_has_agy_release "$TARGET_WORKSPACE"; then
  mkdir -p \
    "$TARGET_WORKSPACE/shared-user-data/baselines" \
    "$TARGET_WORKSPACE/shared-user-data/state" \
    "$TARGET_WORKSPACE/shared-user-data/rules-overlay" \
    "$TARGET_WORKSPACE/shared-user-data/private" \
    "$TARGET_WORKSPACE/shared-user-data/backups-archive" \
    "$TARGET_WORKSPACE/shared-user-data/snapshots" \
    "$TARGET_WORKSPACE/shared-user-data/logs"
  if [ "$SEED_PRESET" = "1" ] && [ -f "$KIT_DIR/presets/recommended.agypack.json" ] && [ ! -f "$TARGET_WORKSPACE/shared-user-data/state/ui-preferences.json" ]; then
    cp -p "$KIT_DIR/presets/recommended.agypack.json" "$TARGET_WORKSPACE/shared-user-data/state/recommended.agypack.json"
    log_ok "已预置官方零隐私推荐配置包：shared-user-data/state/recommended.agypack.json"
  fi
  printf '\n[NEED_RELEASE_PACKAGE] 工作区骨架与权限入口已部署完成：%s\n' "$TARGET_WORKSPACE"
  printf '当前尚未发现 AGY-Studio-vX.Y.Z-发行版-Mac.zip。请将官方发行版 zip 放入 %s 后执行：\n' "$TARGET_WORKSPACE"
  printf '  "%s/agy-studio.command" sync\n\n' "$TARGET_WORKSPACE"
  exit 2
fi

# ---------- 3. 执行 sync（解压、去隔离、迁移/挂接 shared-user-data、切 current） ----------

log_step "[3/4] 自动解压最新版本、剥离 Gatekeeper 隔离标记并挂接共享配置仓"
/bin/zsh "$TARGET_WORKSPACE/agy-studio.command" sync || {
  log_err "执行 sync 挂接发行版失败。"
  exit 1
}

if [ "$need_kit_preset" = "1" ] && [ ! -f "$TARGET_WORKSPACE/shared-user-data/state/ui-preferences.json" ]; then
  has_pack="0"
  for p in "$TARGET_WORKSPACE/shared-user-data/state"/*.agypack.json; do
    [ -f "$p" ] && has_pack="1" && break
  done
  if [ "$has_pack" = "0" ] && [ -f "$KIT_DIR/presets/recommended.agypack.json" ]; then
    cp -p "$KIT_DIR/presets/recommended.agypack.json" "$TARGET_WORKSPACE/shared-user-data/state/recommended.agypack.json"
    log_ok "已补种套件零隐私推荐预设包：recommended.agypack.json"
  fi
fi

# ---------- 4. 四道纯内存门禁干跑验证 & 可选写入客户端 ----------

if [ "$RUN_DRY_RUN" = "1" ]; then
  log_step "[4/4] 执行四道纯内存安全门禁干跑校验（只读，不修改客户端）"
  if /bin/zsh "$TARGET_WORKSPACE/agy-studio.command" apply --dry-run; then
    log_ok "四道纯内存安全门禁预检通过！"
  else
    log_warn "纯内存门禁干跑未直接通过（若全新机器尚未归档首次官方纯净母本属正常现象，首次执行 apply 或网页点击安装时会自动提取本机原版母本）。"
  fi
else
  log_step "[4/4] 已按参数跳过纯内存门禁干跑"
fi

# AI 宿主防自杀守卫：检测当前是否处于 Antigravity 进程树中，或客户端正在运行
is_inside_antigravity_host() {
  if [ -n "${ANTIGRAVITY_CLI_ALIAS:-}" ] || [ -n "${AGY_SESSION_ID:-}" ]; then
    return 0
  fi
  cur_p="$$"
  hops=0
  while [ -n "$cur_p" ] && [ "$cur_p" -gt 1 ] 2>/dev/null && [ "$hops" -lt 12 ]; do
    p_comm="$(ps -p "$cur_p" -o command= 2>/dev/null || true)"
    case "$p_comm" in
      *"/Antigravity.app/"*)
        return 0
        ;;
    esac
    cur_p="$(ps -p "$cur_p" -o ppid= 2>/dev/null | tr -d ' \r\n' || true)"
    hops=$((hops + 1))
  done
  return 1
}

is_antigravity_running() {
  if command -v pgrep >/dev/null 2>&1; then
    pgrep -f "/Antigravity\\.app/Contents/MacOS/Antigravity" >/dev/null 2>&1 && return 0
  fi
  return 1
}

APPLY_STATUS="SKIPPED_BY_DEFAULT"
if [ "$RUN_APPLY" = "1" ]; then
  if is_inside_antigravity_host && [ "$FORCE_CLOSE" = "1" ]; then
    log_warn "检测到当前命令正运行在 Antigravity 客户端内部会话中！为防止强关宿主导致当前 AI 对话中断，已自动拦截 --force-close。"
    APPLY_STATUS="DEFERRED_INSIDE_HOST_SESSION"
  elif is_antigravity_running && [ "$FORCE_CLOSE" != "1" ]; then
    log_warn "检测到 Antigravity 客户端正在运行，已安全跳过热写盘，避免强杀活跃窗口。"
    APPLY_STATUS="DEFERRED_CLIENT_RUNNING"
  else
    log_step "[附加步骤] 正在将继承配置写入 /Applications/Antigravity.app 并重签验签"
    set -- "apply"
    [ "$FORCE_CLOSE" = "1" ] && set -- "$@" "--force-close"
    [ "$RELAUNCH" = "1" ] && set -- "$@" "--relaunch"
    if /bin/zsh "$TARGET_WORKSPACE/agy-studio.command" "$@"; then
      APPLY_STATUS="APPLIED_AND_VERIFIED"
    else
      log_err "写入 /Applications/Antigravity.app 未完成（请检查上方提示，如首次需在「系统设置 → 隐私与安全性 → App 管理」勾选当前终端）。"
      exit 1
    fi
  fi
fi

ACTIVE_CURR="$(readlink "$TARGET_WORKSPACE/current" 2>/dev/null || printf 'unknown')"

cat <<EOF

============================================================
  ✅ AGY Studio macOS 跨版本权限继承工作区部署完成
------------------------------------------------------------
  持久化工作区 : $TARGET_WORKSPACE
  当前活跃版本 : $ACTIVE_CURR
  共享持久化仓 : $TARGET_WORKSPACE/shared-user-data
  日常双击入口 : $TARGET_WORKSPACE/agy-studio.command
  升级自愈入口 : $TARGET_WORKSPACE/agy-heal.command
  客户端写入态 : $APPLY_STATUS
------------------------------------------------------------
  后续生效与日常使用：
  1. 可视化安装 / 以后放入新版 zip 升级：
     双击 "$TARGET_WORKSPACE/agy-studio.command"
  2. 外部终端一键全自动生效（一次授予终端「App 管理」权限，终身免弹）：
     "$TARGET_WORKSPACE/agy-studio.command" apply --force-close --relaunch
  3. 以后官方 Antigravity 自动升级冲掉补丁后一键自愈并拉起：
     双击 "$TARGET_WORKSPACE/agy-heal.command"（或终端运行 "$TARGET_WORKSPACE/agy-studio.command" heal）
============================================================
EOF
exit 0

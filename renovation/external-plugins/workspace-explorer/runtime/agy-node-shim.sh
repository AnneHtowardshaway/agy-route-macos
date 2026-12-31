#!/bin/sh
# ============================================================================
# AGY External Plugin Zero-Lock Node Runtime Shim (POSIX/macOS)
# Fast Path A: Deploy-baked system node verified by file size + mtime stamp
# Fast Path B: Cached system node in ${TMPDIR:-/tmp}/agy-studio-runtime
# Priority 1 : System / version-manager node (>= 20 with node:sqlite)
# Priority 2 : Portable runtime node
# Priority 3 : macOS Antigravity.app APFS CoW clone + LSUIElement Helper
#              (zero file lock, zero CS_KILL on codesign, zero Dock bounce)
# ============================================================================

AGY_BAKED_NODE=""
AGY_BAKED_STAMP=""

TMP_BASE="${TMPDIR:-/tmp}"
TMP_BASE="${TMP_BASE%/}"
[ -z "$TMP_BASE" ] && TMP_BASE="/tmp"
RUNTIME_ROOT="$TMP_BASE/agy-studio-runtime"

get_file_stamp() {
  target_file="$1"
  [ -f "$target_file" ] || return 1
  s_out="$(stat -f "%z:%m" "$target_file" 2>/dev/null)"
  if [ -n "$s_out" ] && [ "${s_out#*:}" != "$s_out" ]; then
    printf '%s' "$s_out"
    return 0
  fi
  s_out="$(stat -c "%s:%Y" "$target_file" 2>/dev/null)"
  if [ -n "$s_out" ] && [ "${s_out#*:}" != "$s_out" ]; then
    printf '%s' "$s_out"
    return 0
  fi
  return 1
}

stamp_matches() {
  cur_st="$1"
  exp_st="$2"
  [ -n "$cur_st" ] && [ -n "$exp_st" ] || return 1
  if [ "$cur_st" = "$exp_st" ]; then
    return 0
  fi
  exp_size="${exp_st%%:*}"
  exp_time="${exp_st#*:}"
  if [ "${#exp_time}" -ge 12 ]; then
    exp_sec="${exp_time%???}"
    if [ "$cur_st" = "${exp_size}:${exp_sec}" ]; then
      return 0
    fi
  fi
  return 1
}

is_ephemeral_node_path() {
  case "$1" in
    *fnm_multishells*|*/tmp/*|*/var/folders/*) return 0 ;;
    *) return 1 ;;
  esac
}

probe_node_sqlite() {
  cand_bin="$1"
  [ -n "$cand_bin" ] && [ -f "$cand_bin" ] && [ -x "$cand_bin" ] || return 1
  "$cand_bin" -e "const m=parseInt(process.versions.node,10);if(!(m>=20))process.exit(1);require('node:sqlite');" >/dev/null 2>&1
}

write_node_cache() {
  c_stamp="$1"
  c_path="$2"
  [ -n "$c_stamp" ] && [ -n "$c_path" ] || return 0
  is_ephemeral_node_path "$c_path" && return 0
  mkdir -p "$RUNTIME_ROOT" 2>/dev/null || return 0
  tmp_cache="$RUNTIME_ROOT/node-path-posix.cache.tmp.$$"
  if printf '%s|%s\n' "$c_stamp" "$c_path" > "$tmp_cache" 2>/dev/null; then
    mv -f "$tmp_cache" "$RUNTIME_ROOT/node-path-posix.cache" 2>/dev/null || true
  fi
}

if [ "${AGY_SHIM_FORCE_CLIENT_NODE:-}" != "1" ]; then
  # Fast Path A: Deploy-time baked system node
  if [ -n "$AGY_BAKED_NODE" ] && [ -n "$AGY_BAKED_STAMP" ] && [ -f "$AGY_BAKED_NODE" ] && [ -x "$AGY_BAKED_NODE" ]; then
    BAKED_CUR_STAMP="$(get_file_stamp "$AGY_BAKED_NODE" 2>/dev/null || true)"
    if stamp_matches "$BAKED_CUR_STAMP" "$AGY_BAKED_STAMP"; then
      exec "$AGY_BAKED_NODE" "$@"
    fi
  fi

  # Fast Path B: Cached verified system node
  NODE_CACHE_FILE="$RUNTIME_ROOT/node-path-posix.cache"
  if [ -f "$NODE_CACHE_FILE" ]; then
    CACHED_STAMP=""
    CACHED_NODE=""
    IFS='|' read -r CACHED_STAMP CACHED_NODE < "$NODE_CACHE_FILE" 2>/dev/null || true
    if [ -n "$CACHED_NODE" ] && [ -n "$CACHED_STAMP" ] && [ -f "$CACHED_NODE" ] && [ -x "$CACHED_NODE" ]; then
      CACHED_CUR_STAMP="$(get_file_stamp "$CACHED_NODE" 2>/dev/null || true)"
      if stamp_matches "$CACHED_CUR_STAMP" "$CACHED_STAMP"; then
        exec "$CACHED_NODE" "$@"
      fi
    fi
  fi

  # Priority 1: Prefer stable install paths first, then PATH fallback
  FOUND_SYS_NODE=""

  for fixed_cand in \
    "/opt/homebrew/bin/node" \
    "/usr/local/bin/node" \
    "${HOME:-}/.volta/bin/node" \
    "${HOME:-}/.asdf/shims/node" \
    "${HOME:-}/.mise/shims/node"
  do
    if probe_node_sqlite "$fixed_cand"; then
      FOUND_SYS_NODE="$fixed_cand"
      break
    fi
  done

  if [ -z "$FOUND_SYS_NODE" ] && [ -n "${HOME:-}" ] && [ -d "$HOME/.local/share/fnm/node-versions" ]; then
    FNM_REV_LIST=""
    for fnm_cand in "$HOME/.local/share/fnm/node-versions/"*/installation/bin/node; do
      [ -f "$fnm_cand" ] || continue
      FNM_REV_LIST="$fnm_cand
$FNM_REV_LIST"
    done
    OLD_IFS="$IFS"
    IFS='
'
    for fnm_cand in $FNM_REV_LIST; do
      [ -n "$fnm_cand" ] || continue
      if probe_node_sqlite "$fnm_cand"; then
        FOUND_SYS_NODE="$fnm_cand"
        break
      fi
    done
    IFS="$OLD_IFS"
  fi

  if [ -z "$FOUND_SYS_NODE" ] && [ -n "${HOME:-}" ] && [ -d "$HOME/.nvm/versions/node" ]; then
    NVM_REV_LIST=""
    for nvm_cand in "$HOME/.nvm/versions/node/"*/bin/node; do
      [ -f "$nvm_cand" ] || continue
      NVM_REV_LIST="$nvm_cand
$NVM_REV_LIST"
    done
    OLD_IFS="$IFS"
    IFS='
'
    for nvm_cand in $NVM_REV_LIST; do
      [ -n "$nvm_cand" ] || continue
      if probe_node_sqlite "$nvm_cand"; then
        FOUND_SYS_NODE="$nvm_cand"
        break
      fi
    done
    IFS="$OLD_IFS"
  fi

  if [ -z "$FOUND_SYS_NODE" ]; then
    FIRST_PATH_NODE="$(command -v node 2>/dev/null || true)"
    if [ -n "$FIRST_PATH_NODE" ] && probe_node_sqlite "$FIRST_PATH_NODE"; then
      FOUND_SYS_NODE="$FIRST_PATH_NODE"
    fi
  fi

  if [ -n "$FOUND_SYS_NODE" ]; then
    SYS_STAMP="$(get_file_stamp "$FOUND_SYS_NODE" 2>/dev/null || true)"
    write_node_cache "$SYS_STAMP" "$FOUND_SYS_NODE"
    exec "$FOUND_SYS_NODE" "$@"
  fi

  # Priority 2: Portable runtime node
  SHIM_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" 2>/dev/null && pwd)"
  for port_cand in \
    "${AGY_STUDIO_PORTABLE_NODE:-}" \
    "${SHIM_DIR:+$SHIM_DIR/runtime/bin/node}" \
    "${SHIM_DIR:+$SHIM_DIR/runtime/node}" \
    "${SHIM_DIR:+$SHIM_DIR/../../runtime/bin/node}" \
    "${SHIM_DIR:+$SHIM_DIR/../../runtime/node}"
  do
    if [ -n "$port_cand" ] && [ -f "$port_cand" ] && [ -x "$port_cand" ]; then
      exec "$port_cand" "$@"
    fi
  done
fi

# Priority 3: Zero-Lock, Zero-Dock-Bounce macOS Antigravity.app APFS CoW Fallback
resolve_app_helper_bin() {
  bundle_dir="$1"
  [ -n "$bundle_dir" ] && [ -d "$bundle_dir" ] || return 1
  helper_primary="$bundle_dir/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper"
  if [ -f "$helper_primary" ] && [ -x "$helper_primary" ]; then
    printf '%s' "$helper_primary"
    return 0
  fi
  main_fallback="$bundle_dir/Contents/MacOS/Antigravity"
  if [ -f "$main_fallback" ] && [ -x "$main_fallback" ]; then
    printf '%s' "$main_fallback"
    return 0
  fi
  return 1
}

SRC_APP=""
for app_cand in \
  "${AGY_CLIENT_APP:-}" \
  "${AGY_CLIENT_ROOT:-}" \
  "/Applications/Antigravity.app" \
  "${HOME:-}/Applications/Antigravity.app" \
  "/Applications/Google Antigravity.app" \
  "${HOME:-}/Applications/Google Antigravity.app"
do
  [ -n "$app_cand" ] || continue
  if [ -d "$app_cand" ] && [ -f "$app_cand/Contents/Info.plist" ]; then
    if resolve_app_helper_bin "$app_cand" >/dev/null 2>&1; then
      SRC_APP="$app_cand"
      break
    fi
  fi
done

if [ -z "$SRC_APP" ]; then
  echo "[AGY-Node-Shim] Error: Neither system node (>=20 with node:sqlite) nor Antigravity.app found." >&2
  exit 127
fi

SRC_PLIST="$SRC_APP/Contents/Info.plist"
SRC_APP_STAMP="$(get_file_stamp "$SRC_PLIST" 2>/dev/null || printf 'plist-fallback')"

mkdir -p "$RUNTIME_ROOT" 2>/dev/null || {
  echo "[AGY-Node-Shim] Error: Unable to create runtime directory $RUNTIME_ROOT." >&2
  exit 126
}

RUNTIME_APP="$RUNTIME_ROOT/Antigravity.app"
APP_STAMP_FILE="$RUNTIME_ROOT/agy-app.stamp"
OLD_APP_STAMP=""
if [ -f "$APP_STAMP_FILE" ]; then
  IFS= read -r OLD_APP_STAMP < "$APP_STAMP_FILE" 2>/dev/null || true
fi

HELPER_BIN=""
if [ "$OLD_APP_STAMP" = "$SRC_APP_STAMP" ] && [ -d "$RUNTIME_APP" ]; then
  HELPER_BIN="$(resolve_app_helper_bin "$RUNTIME_APP" 2>/dev/null || true)"
fi

prune_stale_runtime_to_trash() {
  stale_dir="$RUNTIME_ROOT/.stale"
  [ -d "$stale_dir" ] || return 0
  trash_dir=""
  if [ -n "${HOME:-}" ]; then
    if [ "$(uname -s 2>/dev/null || true)" = "Darwin" ] || [ -d "$HOME/.Trash" ]; then
      trash_dir="$HOME/.Trash"
    else
      trash_dir="${XDG_DATA_HOME:-$HOME/.local/share}/Trash/files"
    fi
    mkdir -p "$trash_dir" 2>/dev/null || trash_dir=""
  fi
  [ -n "$trash_dir" ] || return 0

  old_items="$(ls -1t "$stale_dir" 2>/dev/null | sed -n '3,$p' || true)"
  [ -n "$old_items" ] || return 0
  printf '%s\n' "$old_items" | while IFS= read -r item_name; do
    [ -n "$item_name" ] || continue
    src_item="$stale_dir/$item_name"
    [ -e "$src_item" ] || continue
    mv -f "$src_item" "$trash_dir/agy-runtime-stale-$item_name.$$" 2>/dev/null || true
  done
}

get_dir_mtime() {
  target_dir="$1"
  [ -e "$target_dir" ] || return 1
  m_out="$(stat -f "%m" "$target_dir" 2>/dev/null)"
  if [ -n "$m_out" ]; then
    printf '%s' "$m_out"
    return 0
  fi
  m_out="$(stat -c "%Y" "$target_dir" 2>/dev/null)"
  if [ -n "$m_out" ]; then
    printf '%s' "$m_out"
    return 0
  fi
  return 1
}

evict_to_stale() {
  evict_src="$1"
  evict_tag="$2"
  [ -e "$evict_src" ] || return 0
  mkdir -p "$RUNTIME_ROOT/.stale" 2>/dev/null || return 1
  evict_ts="$(date +%s 2>/dev/null || echo 0)"
  mv -f "$evict_src" "$RUNTIME_ROOT/.stale/${evict_tag}.$$.${evict_ts}" 2>/dev/null
}

if [ -z "$HELPER_BIN" ]; then
  SWAP_LOCK="$RUNTIME_ROOT/.swap.lock"
  GOT_SWAP_LOCK=0
  LOCK_WAIT=0
  while [ "$LOCK_WAIT" -lt 60 ]; do
    if mkdir "$SWAP_LOCK" 2>/dev/null; then
      GOT_SWAP_LOCK=1
      break
    fi
    CUR_STAMP=""
    if [ -f "$APP_STAMP_FILE" ]; then
      IFS= read -r CUR_STAMP < "$APP_STAMP_FILE" 2>/dev/null || true
    fi
    if [ "$CUR_STAMP" = "$SRC_APP_STAMP" ] && [ -d "$RUNTIME_APP" ]; then
      HELPER_BIN="$(resolve_app_helper_bin "$RUNTIME_APP" 2>/dev/null || true)"
      if [ -n "$HELPER_BIN" ]; then
        break
      fi
    fi
    LOCK_MTIME="$(get_dir_mtime "$SWAP_LOCK" 2>/dev/null || echo 0)"
    NOW_SEC="$(date +%s 2>/dev/null || echo 0)"
    if [ "$LOCK_MTIME" -gt 0 ] 2>/dev/null && [ "$NOW_SEC" -gt 0 ] 2>/dev/null; then
      if [ $((NOW_SEC - LOCK_MTIME)) -ge 45 ]; then
        evict_to_stale "$SWAP_LOCK" "lock" || true
        continue
      fi
    fi
    sleep 0.2 2>/dev/null || sleep 1
    LOCK_WAIT=$((LOCK_WAIT + 1))
  done

  if [ "$GOT_SWAP_LOCK" = "1" ]; then
    trap 'rmdir "$SWAP_LOCK" 2>/dev/null || true' EXIT INT TERM HUP
    CUR_STAMP=""
    if [ -f "$APP_STAMP_FILE" ]; then
      IFS= read -r CUR_STAMP < "$APP_STAMP_FILE" 2>/dev/null || true
    fi
    if [ "$CUR_STAMP" = "$SRC_APP_STAMP" ] && [ -d "$RUNTIME_APP" ]; then
      HELPER_BIN="$(resolve_app_helper_bin "$RUNTIME_APP" 2>/dev/null || true)"
    fi

    if [ -z "$HELPER_BIN" ]; then
      STAGE_APP="$RUNTIME_ROOT/Antigravity.app.stage.$$"
      if [ -e "$STAGE_APP" ]; then
        evict_to_stale "$STAGE_APP" "stage" || true
      fi
      if cp -cR "$SRC_APP" "$STAGE_APP" 2>/dev/null || cp -R "$SRC_APP" "$STAGE_APP" 2>/dev/null; then
        if [ -e "$RUNTIME_APP" ]; then
          evict_to_stale "$RUNTIME_APP" "app" || true
        fi
        if [ ! -e "$RUNTIME_APP" ] && mv "$STAGE_APP" "$RUNTIME_APP" 2>/dev/null; then
          TMP_APP_STAMP="$APP_STAMP_FILE.tmp.$$"
          if printf '%s\n' "$SRC_APP_STAMP" > "$TMP_APP_STAMP" 2>/dev/null; then
            mv -f "$TMP_APP_STAMP" "$APP_STAMP_FILE" 2>/dev/null || true
          fi
          prune_stale_runtime_to_trash
          HELPER_BIN="$(resolve_app_helper_bin "$RUNTIME_APP" 2>/dev/null || true)"
        else
          HELPER_BIN="$(resolve_app_helper_bin "$RUNTIME_APP" 2>/dev/null || true)"
          if [ -n "$HELPER_BIN" ]; then
            evict_to_stale "$STAGE_APP" "stage-discard" || true
          else
            HELPER_BIN="$(resolve_app_helper_bin "$STAGE_APP" 2>/dev/null || true)"
          fi
        fi
      fi
    fi
    rmdir "$SWAP_LOCK" 2>/dev/null || true
    trap - EXIT INT TERM HUP
  elif [ -z "$HELPER_BIN" ]; then
    HELPER_BIN="$(resolve_app_helper_bin "$RUNTIME_APP" 2>/dev/null || true)"
    if [ -z "$HELPER_BIN" ]; then
      STAGE_APP="$RUNTIME_ROOT/Antigravity.app.stage.$$"
      if [ -e "$STAGE_APP" ]; then
        evict_to_stale "$STAGE_APP" "stage" || true
      fi
      if cp -cR "$SRC_APP" "$STAGE_APP" 2>/dev/null || cp -R "$SRC_APP" "$STAGE_APP" 2>/dev/null; then
        HELPER_BIN="$(resolve_app_helper_bin "$STAGE_APP" 2>/dev/null || true)"
      fi
    fi
  fi
fi

if [ -z "$HELPER_BIN" ]; then
  echo "[AGY-Node-Shim] Error: Failed to stage zero-lock runtime from $SRC_APP." >&2
  exit 126
fi

ELECTRON_RUN_AS_NODE=1
ELECTRON_NO_ASAR=1
export ELECTRON_RUN_AS_NODE ELECTRON_NO_ASAR
exec "$HELPER_BIN" "$@"

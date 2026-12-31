#!/usr/bin/env bash
# AGY Floating HUD — 安全 Python3 Hook 包装器
# 优先选择可用的 Homebrew / 用户态 Python 3，显式跳过未同意 Xcode 许可时会阻塞的 /usr/bin/python3 shim；
# 无论运行环境如何，始终保证不阻塞 Agent 生命周期。

set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TRACKER="${SCRIPT_DIR}/hud_tracker.py"

probe_python3() {
  local cand="$1"
  [ -n "$cand" ] && [ -x "$cand" ] || return 1
  "$cand" -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 9) else 1)" </dev/null >/dev/null 2>&1
}

resolve_python3() {
  local cand=""
  # 1. 显式覆盖与常见非 Xcode-shim 路径优先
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

  # 2. 遍历 PATH，优先跳过 /usr/bin/python3（未同意 Xcode 许可时为阻塞 shim）
  local path_cand=""
  path_cand="$(command -v python3 2>/dev/null || true)"
  if [ -n "$path_cand" ] && [ "$path_cand" != "/usr/bin/python3" ]; then
    if probe_python3 "$path_cand"; then
      printf '%s' "$path_cand"
      return 0
    fi
  fi

  # 3. 兜底非交互探测 /usr/bin/python3（仅在已同意 Xcode 许可且正常返回时启用）
  if probe_python3 "/usr/bin/python3"; then
    printf '%s' "/usr/bin/python3"
    return 0
  fi

  return 1
}

PY_BIN="$(resolve_python3 || true)"
if [ -n "$PY_BIN" ] && [ -f "$TRACKER" ]; then
  exec "$PY_BIN" "$TRACKER" "$@"
fi

# 兜底：找不到可用 Python 3 时绝不阻塞或失败 Agent，按事件类型返回合法放行 JSON
RAW_PAYLOAD="$(cat 2>/dev/null || true)"
case "$RAW_PAYLOAD" in
  *'"hookEventName"'*'"Stop"'*)
    printf '{"decision":"allow"}\n'
    ;;
  *)
    printf '{}\n'
    ;;
esac
exit 0

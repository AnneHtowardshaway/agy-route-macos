#!/usr/bin/env bash
# ==============================================================================
# sync-agy-renovation.sh
# Repeatable, idempotent ingestion & zero-PII gate for agy_Renovation modules
# into <repo_root>/renovation/.
#
# Usage:
#   ./scripts/sync-agy-renovation.sh [--source <dir>] [--dry-run]
#   ./scripts/sync-agy-renovation.sh --check
#   ./scripts/sync-agy-renovation.sh --help
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd -P "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -P "${SCRIPT_DIR}/.." && pwd)"
DEST_DIR="${REPO_ROOT}/renovation"

DEFAULT_SOURCE="${AGY_RENOVATION_DIR:-$(cd -P "${REPO_ROOT}/.." && pwd)/agy_Renovation}"
SOURCE_DIR="${DEFAULT_SOURCE}"
DRY_RUN="0"
CHECK_ONLY="0"

usage() {
  cat <<'EOF'
sync-agy-renovation.sh — Sanitize & ingest public agy_Renovation modules into renovation/

Usage:
  ./scripts/sync-agy-renovation.sh [OPTIONS]

Options:
  --source <dir>   Source agy_Renovation directory (read-only).
                   Default: $AGY_RENOVATION_DIR if set, else <repo_root>/../agy_Renovation
  --dry-run        Stage, sanitize, and preview exact changes without writing to renovation/
  --check          Read-only zero-PII, forbidden-file, binary, and hygiene audit of renovation/
                   (works even if the source directory does not exist, e.g. in CI)
  -h, --help       Show this help message
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --source)
      if [ "$#" -lt 2 ] || [ -z "${2:-}" ]; then
        echo "[ERROR] --source requires a directory path" >&2
        exit 1
      fi
      SOURCE_DIR="$2"
      shift 2
      ;;
    --source=*)
      SOURCE_DIR="${1#--source=}"
      if [ -z "${SOURCE_DIR}" ]; then
        echo "[ERROR] --source requires a non-empty directory path" >&2
        exit 1
      fi
      shift
      ;;
    --dry-run)
      DRY_RUN="1"
      shift
      ;;
    --check)
      CHECK_ONLY="1"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "[ERROR] Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [ "${CHECK_ONLY}" = "1" ] && [ "${DRY_RUN}" = "1" ]; then
  echo "[ERROR] --check and --dry-run cannot be combined" >&2
  exit 1
fi

probe_python3() {
  local cand="$1"
  [ -n "$cand" ] && [ -x "$cand" ] || return 1
  "$cand" -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 8) else 1)" </dev/null >/dev/null 2>&1
}

resolve_python3() {
  local cand=""
  for cand in \
    "${PYTHON3_BIN:-}" \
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

PYTHON_BIN="$(resolve_python3 || true)"
if [ -z "${PYTHON_BIN}" ]; then
  echo "[ERROR] Python 3 (>= 3.8) is required for deterministic sanitization and zero-PII checks." >&2
  exit 1
fi

# ------------------------------------------------------------------------------
# Zero-PII, Forbidden-File, Binary, and Hygiene Audit (--check)
# ------------------------------------------------------------------------------
run_audit() {
  local target_dir="$1"
  local audit_mode="$2" # "full" or "stage"

  "${PYTHON_BIN}" - "$target_dir" "$audit_mode" <<'PY'
import fnmatch
import getpass
import os
import pathlib
import re
import sys

root = pathlib.Path(sys.argv[1]).resolve()
mode = sys.argv[2]

if not root.is_dir():
    print(f"[CHECK FAIL] Target directory does not exist: {root}", file=sys.stderr)
    sys.exit(1)

FORBIDDEN_DIR_EXACT = {
    "shared-user-data",
    "design-proposals",
    ".git",
    "node_modules",
    ".build",
    "dist",
    "backups-archive",
    "snapshots",
    "__pycache__",
    ".local-overlay-backup",
}

FORBIDDEN_DIR_GLOBS = (
    "AGY-Studio-v*",
    "*.app",
    "*.dSYM",
)

FORBIDDEN_FILE_EXACT = {
    ".DS_Store",
    ".env",
    ".local-overlay-state.json",
    "current",
}

FORBIDDEN_FILE_GLOBS = (
    "._*",
    "*.zip",
    "*.tar",
    "*.tar.gz",
    "*.tgz",
    "*.dmg",
    "*.pkg",
    "*.dylib",
    "*.so",
    "*.o",
    "*.a",
    "*.pyc",
    "*.pyo",
    "*.log",
    "*.db",
    "*.db-*",
    "*.sqlite",
    "*.sqlite3",
    ".env.*",
    "*.local.*",
    "private.*",
)

MACH_O_MAGICS = (
    b"\xcf\xfa\xed\xfe",  # MH_MAGIC_64
    b"\xfe\xed\xfa\xcf",  # MH_CIGAM_64
    b"\xce\xfa\xed\xfe",  # MH_MAGIC
    b"\xfe\xed\xfa\xce",  # MH_CIGAM
    b"\xca\xfe\xba\xbe",  # FAT_MAGIC (note: Java .class uses same 4 bytes; check suffix)
    b"\xbe\xba\xfe\xca",  # FAT_CIGAM
    b"\xca\xfe\xba\xbf",  # FAT_MAGIC_64
    b"\xbf\xba\xfe\xca",  # FAT_CIGAM_64
)

BINARY_ASSET_EXTS = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".icns",
}

GENERIC_USERNAMES = {
    "root", "runner", "ci", "github", "user", "users", "dev", "admin",
    "ubuntu", "macos", "vscode", "nobody", "guest", "test", "amy",
    "default", "owner", "build", "builder", "actions",
}

ALLOWED_UUIDS = {
    # RFC 6455 WebSocket handshake magic GUID
    "258EAFA5-E914-47DA-95CA-C5AB0DC85B11",
}

ALLOWED_EMAIL_DOMAINS = (
    "example.com",
    "example.org",
    "example.net",
    "example.invalid",
    "users.noreply.github.com",
)

# Regex rules for text content audit
RE_UNIX_HOME_PATH = re.compile(
    r'(?<![\\A-Za-z0-9_])/(?:Users|home)/(?!(?:<username>|<user>|username|yourname|Shared|Public)(?![A-Za-z0-9._-]))[A-Za-z0-9._-]+'
)
RE_WIN_HOME_PATH = re.compile(
    r'(?<![A-Za-z0-9_\[\]])[A-Za-z]:\\+Users\\+(?!(?:<username>|<user>|username|yourname|Public)(?![A-Za-z0-9._-]))'
)
RE_LEGACY_CN_WORKSPACE = re.compile(r'agy改造')
RE_PRIVATE_KEY = re.compile(r'-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----')
RE_API_SECRET = re.compile(
    r'\b(?:ghp_[A-Za-z0-9]{10,}|gho_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{20,}|'
    r'sk-[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{25,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,})\b'
)
RE_JWT = re.compile(r'\beyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\b')
RE_EMAIL = re.compile(r'\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b')
RE_IPV4 = re.compile(r'(?<![0-9.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?![0-9.])')
RE_UUID = re.compile(r'\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b')

local_user = (os.environ.get("USER") or "").strip()
if not local_user:
    try:
        local_user = getpass.getuser().strip()
    except Exception:
        local_user = ""

re_local_user = None
if len(local_user) >= 3 and local_user.lower() not in GENERIC_USERNAMES and re.fullmatch(r'[A-Za-z0-9._-]+', local_user):
    re_local_user = re.compile(r'(?<![A-Za-z0-9_-])' + re.escape(local_user) + r'(?![A-Za-z0-9_-])', re.IGNORECASE)

violations = []
scanned_files = 0
total_bytes = 0

def is_private_ipv4(a: int, b: int, c: int, d: int) -> bool:
    if any(x > 255 for x in (a, b, c, d)):
        return False
    if a == 192 and b == 168:
        return True
    if a == 10:
        return True
    if a == 172 and 16 <= b <= 31:
        return True
    if a == 100 and 64 <= b <= 127:
        return True
    return False

def check_binary_executable(path: pathlib.Path, rel: str):
    try:
        with path.open("rb") as f:
            head = f.read(64)
    except OSError as exc:
        violations.append(f"{rel}: unable to read file ({exc})")
        return

    if len(head) >= 4:
        magic4 = head[:4]
        if magic4 in MACH_O_MAGICS and path.suffix.lower() != ".class":
            violations.append(f"{rel}: compiled Mach-O executable/binary is forbidden")
        elif magic4 == b"\x7fELF":
            violations.append(f"{rel}: compiled ELF binary is forbidden")
        elif head[:2] == b"MZ" and path.suffix.lower() in {".exe", ".dll", ".sys"}:
            violations.append(f"{rel}: compiled PE binary is forbidden")

for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
    cur_dir = pathlib.Path(dirpath)
    # Check subdirectories (including symlinked dirs)
    keep_dirs = []
    for d in sorted(dirnames):
        full_d = cur_dir / d
        rel_d = str(full_d.relative_to(root))
        if full_d.is_symlink():
            violations.append(f"{rel_d}: symlink directory is forbidden")
            continue
        if d in FORBIDDEN_DIR_EXACT or any(fnmatch.fnmatch(d, pat) for pat in FORBIDDEN_DIR_GLOBS):
            violations.append(f"{rel_d}/: forbidden directory")
            continue
        keep_dirs.append(d)
    dirnames[:] = keep_dirs

    for fn in sorted(filenames):
        full_f = cur_dir / fn
        rel_f = str(full_f.relative_to(root))
        if full_f.is_symlink():
            violations.append(f"{rel_f}: symlink file is forbidden")
            continue
        if fn in FORBIDDEN_FILE_EXACT or any(fnmatch.fnmatch(fn, pat) for pat in FORBIDDEN_FILE_GLOBS):
            violations.append(f"{rel_f}: forbidden file")
            continue

        scanned_files += 1
        try:
            total_bytes += full_f.stat().st_size
        except OSError:
            pass

        check_binary_executable(full_f, rel_f)

        if full_f.suffix.lower() in BINARY_ASSET_EXTS:
            continue

        try:
            raw_bytes = full_f.read_bytes()
        except OSError as exc:
            violations.append(f"{rel_f}: failed to read bytes ({exc})")
            continue

        if b"\x00" in raw_bytes[:8192]:
            violations.append(f"{rel_f}: unexpected non-asset binary file")
            continue

        try:
            text = raw_bytes.decode("utf-8")
        except UnicodeDecodeError:
            violations.append(f"{rel_f}: non-UTF-8 text/binary file")
            continue

        for lineno, line in enumerate(text.splitlines(), 1):
            if RE_UNIX_HOME_PATH.search(line):
                m = RE_UNIX_HOME_PATH.search(line)
                violations.append(f"{rel_f}:{lineno}: personal Unix home path detected ({m.group(0)!r})")
            if RE_WIN_HOME_PATH.search(line):
                m = RE_WIN_HOME_PATH.search(line)
                violations.append(f"{rel_f}:{lineno}: personal Windows Users path detected ({m.group(0)!r})")
            if RE_LEGACY_CN_WORKSPACE.search(line):
                violations.append(f"{rel_f}:{lineno}: legacy personal workspace name detected")
            if RE_PRIVATE_KEY.search(line):
                violations.append(f"{rel_f}:{lineno}: private key material detected")
            if RE_API_SECRET.search(line):
                violations.append(f"{rel_f}:{lineno}: API token/secret pattern detected")
            if RE_JWT.search(line):
                violations.append(f"{rel_f}:{lineno}: JWT token detected")
            if re_local_user is not None and re_local_user.search(line):
                violations.append(f"{rel_f}:{lineno}: local OS username leaked as standalone token")

            for em in RE_EMAIL.finditer(line):
                addr = em.group(0)
                dom = addr.split("@", 1)[1].lower()
                if dom.endswith(".png") or dom.endswith(".svg") or dom.endswith(".jpg") or dom.endswith(".webp"):
                    continue
                if any(dom == d or dom.endswith("." + d) for d in ALLOWED_EMAIL_DOMAINS):
                    continue
                violations.append(f"{rel_f}:{lineno}: email address detected ({addr!r})")

            for ipm in RE_IPV4.finditer(line):
                octets = tuple(int(ipm.group(i)) for i in range(1, 5))
                if is_private_ipv4(*octets):
                    violations.append(f"{rel_f}:{lineno}: private IPv4 address detected ({ipm.group(0)})")

            for um in RE_UUID.finditer(line):
                uval = um.group(0).upper()
                if uval in ALLOWED_UUIDS or uval.startswith("00000000-0000-"):
                    continue
                violations.append(f"{rel_f}:{lineno}: unexpected UUID detected ({um.group(0)})")

required_files = [
    "local-overlay/apply-overlay.mjs",
    "agy-mac-inherit-kit/agy-studio-manager.sh",
    "agy-mac-inherit-kit/bootstrap-install.sh",
    "external-plugins/workspace-explorer/plugin.json",
    "external-plugins/agy-floating-hud/plugin.json",
    "external-plugins/agy-floating-hud/LICENSE",
    "external-plugins/agy-floating-hud/UPSTREAM_BASE.md",
    "AGY-Studio-Mac一键继承使用说明.md",
]
if mode == "full":
    required_files.extend(["README.md", ".gitignore"])

for req in required_files:
    if not (root / req).is_file():
        violations.append(f"{req}: required file is missing")

if violations:
    print(f"[CHECK FAIL] {len(violations)} violation(s) found in {root}:", file=sys.stderr)
    for v in violations:
        print(f"  - {v}", file=sys.stderr)
    sys.exit(1)

mb = total_bytes / (1024 * 1024)
print(f"[CHECK PASS] {root} ({mode}): {scanned_files} files ({mb:.2f} MiB), 0 PII/hygiene violations.")
PY
}

# ------------------------------------------------------------------------------
# --check mode: standalone read-only audit (does NOT require SOURCE_DIR)
# ------------------------------------------------------------------------------
if [ "${CHECK_ONLY}" = "1" ]; then
  run_audit "${DEST_DIR}" "full"
  exit 0
fi

# ------------------------------------------------------------------------------
# Validate SOURCE_DIR (strictly read-only)
# ------------------------------------------------------------------------------
if [ ! -d "${SOURCE_DIR}" ]; then
  echo "[ERROR] Source directory not found: ${SOURCE_DIR}" >&2
  echo "        Pass --source <dir> or set AGY_RENOVATION_DIR." >&2
  exit 1
fi
SOURCE_DIR="$(cd -P "${SOURCE_DIR}" && pwd)"

REQUIRED_SRC_DIRS=(
  "local-overlay"
  "agy-mac-inherit-kit"
  "external-plugins/workspace-explorer"
  "external-plugins/agy-floating-hud"
)
TOP_DOC="AGY-Studio-Mac一键继承使用说明.md"

for rel_dir in "${REQUIRED_SRC_DIRS[@]}"; do
  if [ ! -d "${SOURCE_DIR}/${rel_dir}" ]; then
    echo "[ERROR] Required source module directory missing: ${SOURCE_DIR}/${rel_dir}" >&2
    exit 1
  fi
done
if [ ! -f "${SOURCE_DIR}/${TOP_DOC}" ]; then
  echo "[ERROR] Required top-level guide missing: ${SOURCE_DIR}/${TOP_DOC}" >&2
  exit 1
fi

if ! command -v rsync >/dev/null 2>&1; then
  echo "[ERROR] rsync is required to sync agy_Renovation modules." >&2
  exit 1
fi

# ------------------------------------------------------------------------------
# Stage into isolated temp directory -> sanitize -> preflight audit -> sync
# ------------------------------------------------------------------------------
STAGE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/agy-renovation-sync.XXXXXX")"
cleanup_stage() {
  if [ -n "${STAGE_DIR:-}" ] && [ -d "${STAGE_DIR}" ]; then
    rm -rf "${STAGE_DIR}"
  fi
}
trap cleanup_stage EXIT

RSYNC_EXCLUDES=(
  "--exclude=.DS_Store"
  "--exclude=._*"
  "--exclude=.git/"
  "--exclude=.git"
  "--exclude=node_modules/"
  "--exclude=.build/"
  "--exclude=dist/"
  "--exclude=__pycache__/"
  "--exclude=*.pyc"
  "--exclude=*.pyo"
  "--exclude=*.app/"
  "--exclude=*.dSYM/"
  "--exclude=*.dylib"
  "--exclude=*.so"
  "--exclude=*.o"
  "--exclude=*.a"
  "--exclude=*.zip"
  "--exclude=*.tar"
  "--exclude=*.tar.gz"
  "--exclude=*.tgz"
  "--exclude=*.dmg"
  "--exclude=*.pkg"
  "--exclude=*.log"
  "--exclude=*.db"
  "--exclude=*.db-*"
  "--exclude=*.sqlite"
  "--exclude=*.sqlite3"
  "--exclude=.env"
  "--exclude=.env.*"
  "--exclude=*.local.*"
  "--exclude=private.*"
  "--exclude=shared-user-data/"
  "--exclude=AGY-Studio-v*/"
  "--exclude=design-proposals/"
  "--exclude=backups-archive/"
  "--exclude=snapshots/"
  "--exclude=.local-overlay-backup/"
  "--exclude=.local-overlay-state.json"
  "--exclude=/current"
)

echo "==> Staging approved modules from: ${SOURCE_DIR}"
for rel_dir in "${REQUIRED_SRC_DIRS[@]}"; do
  mkdir -p "${STAGE_DIR}/${rel_dir}"
  rsync -rlpt "${RSYNC_EXCLUDES[@]}" "${SOURCE_DIR}/${rel_dir}/" "${STAGE_DIR}/${rel_dir}/"
done
cp -p "${SOURCE_DIR}/${TOP_DOC}" "${STAGE_DIR}/${TOP_DOC}"

# ------------------------------------------------------------------------------
# Deterministic Sanitization on staged files
# ------------------------------------------------------------------------------
echo "==> Applying deterministic sanitization rules..."
"${PYTHON_BIN}" - "${STAGE_DIR}" <<'PY'
import getpass
import os
import pathlib
import re
import sys

stage_root = pathlib.Path(sys.argv[1]).resolve()

BINARY_EXTS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".icns"}
GENERIC_USERNAMES = {
    "root", "runner", "ci", "github", "user", "users", "dev", "admin",
    "ubuntu", "macos", "vscode", "nobody", "guest", "test", "amy",
    "default", "owner", "build", "builder", "actions",
}

local_user = (os.environ.get("USER") or "").strip()
if not local_user:
    try:
        local_user = getpass.getuser().strip()
    except Exception:
        local_user = ""
if len(local_user) < 3 or local_user.lower() in GENERIC_USERNAMES or not re.fullmatch(r'[A-Za-z0-9._-]+', local_user):
    local_user = ""

RE_WORKSPACE_ABS = re.compile(r'(?<![\\A-Za-z0-9_])/(?:Users|home)/[^/\s"\'`<>)]+/Code/agy_Renovation')
RE_UNIX_USER_HOME = re.compile(
    r'(?<![\\A-Za-z0-9_])(/(?:Users|home)/)(?!(?:<username>|<user>|username|yourname|Shared|Public)(?![A-Za-z0-9._-]))[A-Za-z0-9._-]+'
)
RE_WIN_USER_HOME = re.compile(
    r'(?<![A-Za-z0-9_\[\]])([A-Za-z]:\\+Users\\+)(?!(?:<username>|<user>|username|yourname|Public)(?![A-Za-z0-9._-]))[A-Za-z0-9._-]+'
)
RE_LEGACY_CASE_BRANCH = re.compile(
    r'\|\*"/agy改造/AGY-Studio-v"\*"/apps/desktop/src/studio-server\.mjs"\*'
)
RE_LEGACY_CN_DIR = re.compile(r'/agy改造/')
RE_SHORT_USER_DOC = re.compile(r'（如\s*`[A-Za-z0-9_-]{2,8}`）误命中\s*`dark`\s*/\s*`markdown`')

re_quoted_local_user = None
if local_user:
    re_quoted_local_user = re.compile(
        r'([`"\'])' + re.escape(local_user) + r'(\1)',
        re.IGNORECASE,
    )

sanitized_files = 0
for dirpath, _, filenames in os.walk(stage_root):
    for fn in sorted(filenames):
        p = pathlib.Path(dirpath) / fn
        if p.is_symlink() or p.suffix.lower() in BINARY_EXTS:
            continue
        raw = p.read_bytes()
        if b"\x00" in raw[:8192]:
            continue
        try:
            orig = raw.decode("utf-8")
        except UnicodeDecodeError:
            continue

        rel = str(p.relative_to(stage_root))
        text = orig
        applied = []

        text_next, n = RE_WORKSPACE_ABS.subn("~/AGY-Studio", text)
        if n:
            text = text_next
            applied.append(f"workspace-abs-path({n})")

        text_next, n = RE_UNIX_USER_HOME.subn(r"\1<username>", text)
        if n:
            text = text_next
            applied.append(f"unix-home-path({n})")

        text_next, n = RE_WIN_USER_HOME.subn(r"\1<username>", text)
        if n:
            text = text_next
            applied.append(f"win-home-path({n})")

        text_next, n = RE_LEGACY_CASE_BRANCH.subn("", text)
        if n:
            text = text_next
            applied.append(f"legacy-workspace-case-branch({n})")

        text_next, n = RE_LEGACY_CN_DIR.subn("/AGY-Studio/", text)
        if n:
            text = text_next
            applied.append(f"legacy-workspace-dir({n})")

        text_next, n = RE_SHORT_USER_DOC.subn("（如 `dev`）误命中 `device` / `devtools`", text)
        if n:
            text = text_next
            applied.append(f"short-user-example({n})")

        if re_quoted_local_user is not None and (rel.endswith(".md") or rel.startswith("local-overlay/")):
            text_next, n = re_quoted_local_user.subn(r"\1dev\2", text)
            if n:
                text = text_next
                applied.append(f"local-user-literal({n})")

        if text != orig:
            st = p.stat()
            p.write_text(text, encoding="utf-8")
            os.chmod(p, st.st_mode & 0o7777)
            os.utime(p, (st.st_atime, st.st_mtime))
            sanitized_files += 1
            print(f"  [SANITIZE] {rel}: {', '.join(applied)}")

if sanitized_files == 0:
    print("  (no sanitization replacements needed)")
PY

# Pre-flight zero-PII gate on staged output (fail-closed before touching renovation/)
echo "==> Running pre-flight zero-PII & hygiene gate on staged output..."
run_audit "${STAGE_DIR}" "stage"

# ------------------------------------------------------------------------------
# Dry-run diff preview OR checksum-idempotent apply to renovation/
# ------------------------------------------------------------------------------
if [ "${DRY_RUN}" = "1" ]; then
  echo "==> [DRY-RUN] Previewing changes against ${DEST_DIR} (no files written):"
  "${PYTHON_BIN}" - "${STAGE_DIR}" "${DEST_DIR}" "${TOP_DOC}" "${REQUIRED_SRC_DIRS[@]}" <<'PY'
import os
import pathlib
import sys

stage_root = pathlib.Path(sys.argv[1]).resolve()
dest_root = pathlib.Path(sys.argv[2]).resolve()
top_doc = sys.argv[3]
sync_dirs = sys.argv[4:]

def collect_files(base: pathlib.Path) -> dict:
    out = {}
    if not base.is_dir():
        return out
    for dp, _, fns in os.walk(base):
        for fn in fns:
            p = pathlib.Path(dp) / fn
            out[str(p.relative_to(base))] = p
    return out

changes = []

for rel_dir in sync_dirs:
    s_map = collect_files(stage_root / rel_dir)
    d_map = collect_files(dest_root / rel_dir)
    dir_changes = []
    for rel in sorted(set(s_map) | set(d_map)):
        full_rel = f"{rel_dir}/{rel}"
        sp = s_map.get(rel)
        dp = d_map.get(rel)
        if sp and not dp:
            dir_changes.append(f"  [ADD]    {full_rel}")
        elif dp and not sp:
            dir_changes.append(f"  [DELETE] {full_rel}")
        else:
            s_bytes = sp.read_bytes()
            d_bytes = dp.read_bytes()
            s_exec = bool(sp.stat().st_mode & 0o111)
            d_exec = bool(dp.stat().st_mode & 0o111)
            if s_bytes != d_bytes:
                dir_changes.append(f"  [UPDATE] {full_rel}")
            elif s_exec != d_exec:
                dir_changes.append(f"  [CHMOD]  {full_rel}")
    if dir_changes:
        changes.append((f"{rel_dir}/", dir_changes))

s_doc = stage_root / top_doc
d_doc = dest_root / top_doc
if not d_doc.is_file():
    changes.append((top_doc, [f"  [ADD]    {top_doc}"]))
elif s_doc.read_bytes() != d_doc.read_bytes():
    changes.append((top_doc, [f"  [UPDATE] {top_doc}"]))

if not changes:
    print("  ✓ Already up-to-date (0 pending changes).")
else:
    for header, lines in changes:
        print(f"  --- {header} ---")
        for ln in lines:
            print(ln)
PY
  echo "==> [DRY-RUN] Complete. Zero files modified in ${DEST_DIR}."
  exit 0
fi

echo "==> Syncing sanitized modules into ${DEST_DIR}..."
mkdir -p "${DEST_DIR}"
for rel_dir in "${REQUIRED_SRC_DIRS[@]}"; do
  mkdir -p "${DEST_DIR}/${rel_dir}"
  rsync -rlpc --delete "${STAGE_DIR}/${rel_dir}/" "${DEST_DIR}/${rel_dir}/"
done

if [ ! -f "${DEST_DIR}/${TOP_DOC}" ] || ! cmp -s "${STAGE_DIR}/${TOP_DOC}" "${DEST_DIR}/${TOP_DOC}"; then
  cp -p "${STAGE_DIR}/${TOP_DOC}" "${DEST_DIR}/${TOP_DOC}"
fi

echo "==> Running final zero-PII & hygiene gate on ${DEST_DIR}..."
run_audit "${DEST_DIR}" "full"
echo "==> Sync completed cleanly."

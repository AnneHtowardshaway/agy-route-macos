#!/usr/bin/env bash
# Workspace Explorer 外置插件快速安装入口（100% 委托 safe-deploy.sh，严禁 rm -rf）
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ "$#" -eq 0 ]; then
  exec bash "${SCRIPT_DIR}/scripts/safe-deploy.sh" --install
fi

exec bash "${SCRIPT_DIR}/scripts/safe-deploy.sh" "$@"

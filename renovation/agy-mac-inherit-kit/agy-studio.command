#!/bin/zsh
# ==============================================================================
# AGY Studio macOS 永久固定英文快捷入口（可双击或终端直接调用）
# 自动定位同目录下的 agy-studio-manager.sh：
#   - 放入任何新版本 zip/文件夹后，双击本文件即可一键继承全部配置并打开新版管理台
#   - 也支持透传任意子命令：sync / apply / apply --dry-run / heal / status / use / restore
# ==============================================================================

SELF_DIR="$(cd -P "$(dirname "$0")" >/dev/null 2>&1 && pwd)"
exec /bin/zsh "$SELF_DIR/agy-studio-manager.sh" "$@"

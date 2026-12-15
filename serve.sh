#!/usr/bin/env bash
# Serve NodeCode Studio over HTTP so the Origin Private File System (OPFS) is available.
# Usage: bash serve.sh [port]     (default 8000)
set -e
PORT="${1:-8000}"
cd "$(dirname "$0")"
echo "NodeCode Studio → http://127.0.0.1:${PORT}/"
exec python3 -m http.server "$PORT" --bind 127.0.0.1

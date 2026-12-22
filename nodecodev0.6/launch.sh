#!/usr/bin/env bash
# Launch NodeCode Studio v0.6 locally and open it in the default browser.
# Usage: ./launch.sh [port]
set -euo pipefail

PORT="${1:-8000}"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
URL="http://localhost:${PORT}"

cd "$APP_DIR"

if command -v python3 >/dev/null 2>&1; then
  SERVER=(python3 -m http.server "$PORT")
elif command -v python >/dev/null 2>&1; then
  SERVER=(python -m http.server "$PORT")
elif command -v node >/dev/null 2>&1; then
  SERVER=(node -e "const http=require('http'),fs=require('fs'),p=require('path');const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json'};const root=process.cwd();http.createServer((q,r)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=p.join(root,u==='/'?'index.html':u);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end('not found');return;}r.writeHead(200,{'Content-Type':types[p.extname(f)]||'application/octet-stream'});r.end(d);});}).listen(${PORT},()=>console.log('http://localhost:${PORT}'));")
else
  echo "NodeCode: need python3, python or node to serve the app." >&2
  exit 1
fi

echo "NodeCode Studio v0.6 -> ${URL}"
"${SERVER[@]}" >/dev/null 2>&1 &
SERVER_PID=$!
cleanup() {
  kill "$SERVER_PID" >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

# Wait briefly for the server to start, then open the browser.
for _ in $(seq 1 30); do
  if command -v curl >/dev/null 2>&1; then
    curl -fsS "$URL" >/dev/null 2>&1 && break
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O /dev/null "$URL" >/dev/null 2>&1 && break
  else
    sleep 0.2
    break
  fi
  sleep 0.1
done

if command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$URL" >/dev/null 2>&1 &
elif command -v gio >/dev/null 2>&1; then
  gio open "$URL" >/dev/null 2>&1 &
elif command -v sensible-browser >/dev/null 2>&1; then
  sensible-browser "$URL" >/dev/null 2>&1 &
fi
echo "Press Ctrl+C to stop."

wait "$SERVER_PID"

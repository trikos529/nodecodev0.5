#!/usr/bin/env bash
# Serve NodeCode Studio locally. OPFS storage needs http(s), not file://.
set -e
PORT="${1:-8000}"
cd "$(dirname "$0")"
echo "NodeCode Studio v0.6 -> http://localhost:${PORT}"
if command -v python3 >/dev/null 2>&1; then
  exec python3 -m http.server "${PORT}"
elif command -v python >/dev/null 2>&1; then
  exec python -m http.server "${PORT}"
elif command -v node >/dev/null 2>&1; then
  exec node -e "const http=require('http'),fs=require('fs'),p=require('path');const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json'};http.createServer((q,r)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=p.join(process.cwd(),u==='/'?'index.html':u);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end('not found');return;}r.writeHead(200,{'Content-Type':types[p.extname(f)]||'application/octet-stream'});r.end(d);});}).listen(${PORT},()=>console.log('http://localhost:${PORT}'));"
else
  echo "Need python3, python or node to serve." >&2
  exit 1
fi

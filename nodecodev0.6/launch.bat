@echo off
rem Launch NodeCode Studio v0.6 locally and open it in the default browser.
rem Usage: launch.bat [port]
setlocal EnableExtensions
chcp 65001 >nul

set "PORT=%~1"
if "%PORT%"=="" set "PORT=8000"
set "APP_DIR=%~dp0"
set "URL=http://localhost:%PORT%"

cd /d "%APP_DIR%"

where py >nul 2>nul
if not errorlevel 1 (
  echo NodeCode Studio v0.6 -^> %URL%
  start "" /b cmd /c "timeout /t 1 /nobreak >nul & start "" "%URL%""
  py -3 -m http.server %PORT%
  goto :eof
)

where python >nul 2>nul
if not errorlevel 1 (
  echo NodeCode Studio v0.6 -^> %URL%
  start "" /b cmd /c "timeout /t 1 /nobreak >nul & start "" "%URL%""
  python -m http.server %PORT%
  goto :eof
)

where node >nul 2>nul
if not errorlevel 1 (
  echo NodeCode Studio v0.6 -^> %URL%
  start "" /b cmd /c "timeout /t 1 /nobreak >nul & start "" "%URL%""
  node -e "const http=require('http'),fs=require('fs'),p=require('path');const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json'};const root=process.cwd();http.createServer((q,r)=>{const u=decodeURIComponent(q.url.split('?')[0]);const f=p.join(root,u==='/'?'index.html':u);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end('not found');return;}r.writeHead(200,{'Content-Type':types[p.extname(f)]||'application/octet-stream'});r.end(d);});}).listen(Number(process.argv[1]),()=>console.log('http://localhost:'+process.argv[1]));" %PORT%
  goto :eof
)

echo NodeCode: need Python 3 (py/python) or Node.js to serve the app.
echo Install one of them, or open index.html directly in your browser (storage falls back to IndexedDB).
pause
endlocal

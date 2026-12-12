@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
set "RUNTIME=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies"
where.exe node.exe >nul 2>nul
if errorlevel 1 if exist "%RUNTIME%\node\bin\node.exe" set "PATH=%RUNTIME%\node\bin;%PATH%"
where.exe pnpm.cmd >nul 2>nul
if errorlevel 1 if exist "%RUNTIME%\bin\fallback\pnpm.cmd" set "PATH=%RUNTIME%\bin\fallback;%PATH%"
node scripts\start.mjs --open
if errorlevel 1 pause
popd
endlocal

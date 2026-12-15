@echo off
setlocal
set "NODE_OPTIONS="
set "NODE_PATH="
set "NODE_USE_ENV_PROXY=0"
node.exe "%~dp0scripts\engineering.mjs" release %*
exit /b %ERRORLEVEL%

@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "NODE_OPTIONS="
set "NODE_PATH="
set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not exist "%NODE_EXE%" goto manual
"%NODE_EXE%" -e "process.exit(Number(process.versions.node.split('.')[0])>=24?0:1)" >nul 2>nul
if errorlevel 1 goto manual
pushd "%~dp0" || exit /b 1
"%NODE_EXE%" "%~dp0script\install.mjs" %*
set "SETUP_RESULT=%ERRORLEVEL%"
popd
if /I "%~1"=="--doctor" exit /b %SETUP_RESULT%
echo.
pause
exit /b %SETUP_RESULT%
:manual
echo Install the official Node.js LTS 24+ MSI from https://nodejs.org/en/download
echo Then reopen setup.cmd. The bootstrap never executes node.exe from the checkout.
echo For an existing nonstandard trusted Node install, use its full path to run script\install.mjs.
if /I "%~1"=="--doctor" exit /b 1
pause
exit /b 1

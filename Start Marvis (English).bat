@echo off
chcp 65001 >nul
title Marvis Translator (English / Roman Urdu)
cd /d "%~dp0"

rem Use installed Node.js if present, otherwise the Node.js that ships inside Marvis.
set "NODE=node"
where node >nul 2>nul
if errorlevel 1 (
  set "NODE="
  for /d %%D in ("C:\Program Files\Tencent\Marvis\MarvisHost\*") do (
    if exist "%%D\binaries\node\current\node.exe" set "NODE=%%D\binaries\node\current\node.exe"
  )
)
if not defined NODE (
  echo Node.js nahi mila. Marvis install hai? Ya Node.js install karein: https://nodejs.org
  pause
  exit /b 1
)

echo Marvis English / Roman Urdu mein khul raha hai...
echo Windows ka UAC prompt aaye to YES dabayein. Yeh window band na karein (minimize kar dein).
echo.
"%NODE%" launcher.js %*
pause

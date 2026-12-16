@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
title 猫言猫语 · 打包并安装测试 APK

set SDK=C:\Users\Administrator\AppData\Local\Android\Sdk
set ADB=%SDK%\platform-tools\adb.exe
set HERE=%~dp0
cd /d "%HERE%"

REM 双击运行时 PATH 里不一定有 bash，先找一遍
set BASH=
where bash >nul 2>nul && set BASH=bash
if not defined BASH if exist "C:\Program Files\Git\bin\bash.exe" set BASH=C:\Program Files\Git\bin\bash.exe
if not defined BASH if exist "C:\Program Files (x86)\Git\bin\bash.exe" set BASH=C:\Program Files (x86)\Git\bin\bash.exe
if not defined BASH (
  echo [失败] 没找到 bash。请用 Git Bash 打开这个目录，手动执行：bash build-apk.sh
  pause
  exit /b 1
)

echo ================================================
echo   1 / 4  构建 APK
echo ================================================
"%BASH%" build-apk.sh
if errorlevel 1 (
  echo.
  echo [失败] 构建没通过，看上面的报错。
  pause
  exit /b 1
)

echo.
echo ================================================
echo   2 / 4  检查模拟器
echo ================================================
"%ADB%" devices | findstr /C:"emulator-5554" >nul
if errorlevel 1 (
  echo 没检测到模拟器。先双击 D:\shoujimoniqi\启动模拟器.bat
  pause
  exit /b 1
)

echo.
echo ================================================
echo   3 / 4  安装
echo ================================================
"%ADB%" -s emulator-5554 install -r "%HERE%out\mao-app-test.apk"
if errorlevel 1 (
  echo 覆盖安装失败，多半是签名变了。卸载后重装：
  "%ADB%" -s emulator-5554 uninstall com.maoyan.maoyu
  "%ADB%" -s emulator-5554 install "%HERE%out\mao-app-test.apk"
)

echo.
echo ================================================
echo   4 / 4  映射端口并启动
echo ================================================
REM 模型 8788 / 声音 8789：模拟器里的 localhost 指向它自己，
REM 必须 reverse 才会打到电脑上跑的服务
"%ADB%" -s emulator-5554 reverse tcp:8788 tcp:8788
"%ADB%" -s emulator-5554 reverse tcp:8789 tcp:8789
"%ADB%" -s emulator-5554 shell am start -n com.maoyan.maoyu/.MainActivity

echo.
echo 装好了。想让猫真的会聊、会说话，另开两个窗口跑：
echo    node local-llm-server.js
echo    node tts-server.js
echo.
pause

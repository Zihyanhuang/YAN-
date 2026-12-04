@echo off
chcp 65001 >nul
title 設定每週自動爬蟲更新排程（Windows 工作排程器）

echo ==============================================================
echo   🤖 設定每週一 09:00 自動爬蟲更新排程
echo ==============================================================
echo.
set "SCRIPT_PATH=%~dp0scraper\weekly_scrape.ps1"

schtasks /create /tn "WarmSunExpoWeeklyCrawler" /tr "powershell.exe -NoProfile -ExecutionPolicy Bypass -File \"%SCRIPT_PATH%\"" /sc weekly /d MON /st 09:00 /f

if %errorlevel% equ 0 (
    echo.
    echo [成功] 已建立 Windows 每週自動更新排程！
    echo  - 排程名稱：WarmSunExpoWeeklyCrawler
    echo  - 執行時間：每週一 09:00（自動爬取更新展覽資訊）
    echo.
) else (
    echo.
    echo [提醒] 建立系統排程可能需要系統管理員權限，或您可上傳至 GitHub 啟用 Actions 自動排程。
    echo.
)
pause

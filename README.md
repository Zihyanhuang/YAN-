# ☀️ YAN 會展情報站｜輔具・長照・遠距醫療・智慧醫療展覽公告網

本專案為期末作業建置之**國內外展覽資訊自動公告網站**，採用 **自動化爬蟲排程架構（每週自動更新一次）**，整合台北世貿中心（TWTC）、南港展覽館（TaiNEX）及歐美亞指標醫療輔具展會資訊，並提供多維度即時篩選功能。

---

## ✨ 核心特色與設計規格

1. **視覺風格（暖黃色調 × 圓體字型）**
   - **色彩配置**：以奶油暖白（`#FFFDF5`）搭配琥珀暖黃（`#F59E0B` / `#FEF3C7`）及溫潤可可棕文字（`#422006`），呈現友善、無壓迫感的高齡長照與醫療科技視覺氛圍。
   - **圓體字型**：採用 Google Fonts **Zen Maru Gothic（繁體圓體）** 搭配 **Nunito** 與系統圓體退讓鏈，從標題、篩選膠囊按鈕到卡片內文皆為溫潤圓體。

2. **純淨展覽公告與多維度篩選**
   - **區域篩選**：`全部地區` / `🇹🇼 國內展覽` / `🌏 國外展覽`
   - **四大核心主題複選**：`🦽 輔具`、`🏡 長照`、`📡 遠距醫療`、`🤖 智慧醫療`（支援 `符合任一主題 OR` 與 `同時符合全部 AND` 切換）
   - **檔期狀態篩選**：自動依系統日期判斷 `🟢 展出中`、`🔥 即將開展（含倒數天數）`、`📁 已結束（歷屆參考）` 與 `⭐ 我的關注`
   - **實用功能**：關鍵字即時搜尋、年份與排序切換、一鍵匯出 `.ics` 行事曆檔、爬蟲監控儀表板彈窗。

3. **自動化爬蟲模式（每週更新一次・免手動維護）**
   - **線上自動化（GitHub Actions）**：`.github/workflows/weekly-scrape.yml` 設定每週一台灣時間 `09:00`（`cron: '0 1 * * 1'`）自動執行 `scraper/scrape_exhibitions.py`，比對關鍵字後同步更新 `data/exhibitions.json`、`data/exhibitions_data.js` 與 `data/scrape_log.json`，並自動提交部署。
   - **本機自動化（Windows 工作排程器）**：可雙擊 `設定每週自動更新排程.bat`，透過原生 PowerShell 爬蟲 `scraper/weekly_scrape.ps1` 每週一自動更新資料（免安裝 Python 亦可運作）。

---

## 📂 專案目錄結構

```text
輔具長照智慧醫療展覽公告網/
├── index.html                        # 網站主頁
├── .nojekyll                         # GitHub Pages 靜態部署設定
├── assets/
│   ├── css/style.css                 # 暖黃色調與圓體字型樣式
│   └── js/app.js                     # 篩選引擎、爬蟲狀態呈現與 ICS 行事曆匯出
├── data/
│   ├── exhibitions.json              # 爬蟲輸出之國內外展覽資料庫
│   ├── exhibitions_data.js           # 離線雙擊相容資料層
│   └── scrape_log.json               # 爬蟲同步記錄與下次更新排程資訊
├── scraper/
│   ├── scrape_exhibitions.py         # Python 自動爬蟲程式（零外部套件依賴）
│   ├── sources.json                  # 國內外監測展館與四大主題關鍵字規則
│   └── weekly_scrape.ps1             # Windows 原生 PowerShell 備援爬蟲
├── .github/workflows/weekly-scrape.yml # 每週一自動爬蟲 GitHub Actions
├── 開啟展覽公告網站.bat               # Windows 一鍵開啟預覽網頁
├── 設定每週自動更新排程.bat           # Windows 一鍵註冊每週自動更新排程
└── README.md                         # 專案說明文件
```

---

## 🚀 快速使用與部署方式

### 方式一：本機直接預覽
- 直接雙擊 `開啟展覽公告網站.bat`（或雙擊 `index.html`），無需架設伺服器即可立即體驗所有篩選與行事曆匯出功能。

### 方式二：上傳 GitHub Pages 實現「完全免手動・每週自動更新」
1. 將整個資料夾上傳至您的 GitHub Repository。
2. 至 Repository 的 **Settings → Pages**，將 Source 設為 `Deploy from a branch`（`main` / `root`）。
3. 至 **Settings → Actions → General**，在 **Workflow permissions** 勾選 **Read and write permissions**（允許爬蟲機器人自動寫回更新後的 JSON 資料）。
4. 之後每週一早上 09:00 系統將自動爬取最新展覽資訊並更新網站，也可隨時至 **Actions** 頁籤手動點選 `Run workflow` 立即測試一次！

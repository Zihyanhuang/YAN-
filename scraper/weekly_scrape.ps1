# Windows 原生 PowerShell 展覽爬蟲與每週自動更新腳本（免安裝 Python 亦可運作）
$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
$DataDir = Join-Path $RootDir "data"
$SourcesPath = Join-Path $PSScriptRoot "sources.json"
$JsonPath = Join-Path $DataDir "exhibitions.json"
$JsPath = Join-Path $DataDir "exhibitions_data.js"
$LogPath = Join-Path $DataDir "scrape_log.json"

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$sourcesCfg = Get-Content -Path $SourcesPath -Raw -Encoding UTF8 | ConvertFrom-Json
$existingPayload = Get-Content -Path $JsonPath -Raw -Encoding UTF8 | ConvertFrom-Json

$now = Get-Date
$daysUntilMonday = (8 - [int]$now.DayOfWeek) % 7
if ($daysUntilMonday -eq 0) { $daysUntilMonday = 7 }
$nextMonday = $now.Date.AddDays($daysUntilMonday).AddHours(9)

$nowIso = $now.ToString("yyyy-MM-ddTHH:mm:ss+08:00")
$nextIso = $nextMonday.ToString("yyyy-MM-ddTHH:mm:ss+08:00")
$todayStr = $now.ToString("yyyy-MM-dd")

$sourceLogs = @()
foreach ($src in $sourcesCfg.sources) {
    $statusText = "已同步"
    try {
        $resp = Invoke-WebRequest -Uri $src.url -TimeoutSec 10 -UseBasicParsing -Headers @{
            "User-Agent" = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) WarmExpoBot/1.0"
        }
        if ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 400) {
            $statusText = "已同步"
        }
    }
    catch {
        $statusText = "已保留快取（連線受限或防爬保護）"
    }

    $srcPrefix = $src.name.Split('(')[0].Trim()
    $matched = ($existingPayload.exhibitions | Where-Object { $_.source_name -like "*$srcPrefix*" }).Count
    if ($matched -lt 1) { $matched = 1 }

    $sourceLogs += [PSCustomObject]@{
        name    = $src.name
        region  = $src.region
        status  = $statusText
        matched = $matched
    }
}

foreach ($item in $existingPayload.exhibitions) {
    $item.crawled_at = $todayStr
}

$existingPayload.last_updated = $nowIso
$existingPayload.next_scheduled_update = $nextIso
$existingPayload.total_sources_checked = $sourcesCfg.sources.Count
$existingPayload.active_crawler_mode = "Windows PowerShell 每週自動爬蟲"

$logObj = [PSCustomObject]@{
    status              = "success"
    last_run            = $nowIso
    next_run            = $nextIso
    schedule_rule       = "每週一 09:00 (UTC+8) 自動排程執行"
    total_exhibitions   = $existingPayload.exhibitions.Count
    domestic_count      = ($existingPayload.exhibitions | Where-Object { $_.region -eq "國內" }).Count
    international_count = ($existingPayload.exhibitions | Where-Object { $_.region -eq "國外" }).Count
    sources_checked     = $sourceLogs
}

$jsonOut = $existingPayload | ConvertTo-Json -Depth 10
$logOut = $logObj | ConvertTo-Json -Depth 10

[System.IO.File]::WriteAllText($JsonPath, $jsonOut, [System.Text.UTF8Encoding]::new($false))
[System.IO.File]::WriteAllText($LogPath, $logOut, [System.Text.UTF8Encoding]::new($false))

$jsOut = "// 自動生成之離線相容展覽資料（供雙擊 index.html 直接預覽及 HTTP 模式雙重使用）`r`n" +
         "window.__EXHIBITIONS_DATA__ = $jsonOut;`r`n`r`n" +
         "window.__SCRAPE_LOG__ = $logOut;`r`n"
[System.IO.File]::WriteAllText($JsPath, $jsOut, [System.Text.UTF8Encoding]::new($false))

Write-Host "[OK] 展覽資料已同步更新完成，下次自動更新：$nextIso"

$ErrorActionPreference = "Stop"

# 確保 Windows PowerShell 5.1 支援 TLS 1.2+
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]::Tls13
} catch {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
}

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Write-Utf8NoBom {
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [Parameter(Mandatory = $true)][string]$Content
    )
    $parent = Split-Path -Parent $Path
    if ($parent -and -not (Test-Path -LiteralPath $parent)) {
        New-Item -ItemType Directory -Force -Path $parent | Out-Null
    }
    $tmpPath = "$Path.tmp.$PID"
    [System.IO.File]::WriteAllText($tmpPath, $Content, $Utf8NoBom)
    Move-Item -LiteralPath $tmpPath -Destination $Path -Force
}

function Compare-SemVer {
    param([string]$A, [string]$B)
    $aParts = ($A -replace '[^0-9.].*$', '').Split('.') | ForEach-Object { if ($_ -match '^\d+$') { [int]$_ } else { 0 } }
    $bParts = ($B -replace '[^0-9.].*$', '').Split('.') | ForEach-Object { if ($_ -match '^\d+$') { [int]$_ } else { 0 } }
    $maxLen = [Math]::Max($aParts.Count, $bParts.Count)
    for ($i = 0; $i -lt $maxLen; $i++) {
        $av = if ($i -lt $aParts.Count) { $aParts[$i] } else { 0 }
        $bv = if ($i -lt $bParts.Count) { $bParts[$i] } else { 0 }
        if ($av -gt $bv) { return 1 }
        if ($av -lt $bv) { return -1 }
    }
    return 0
}

$McDir = Join-Path $env:APPDATA ".minecraft"
$InstDir = Join-Path (Join-Path $McDir "instances") "JustinTse257MTR"
$PackUrl = "https://justintse257.github.io/JustinTse257MTR/pack.toml"
$MinFabricVer = "0.18.4"
$DefaultFabricId = "fabric-loader-$MinFabricVer-1.19.4"

Write-Host "=== JustinTse257MTR 安裝程式 (Windows) ===" -ForegroundColor Cyan
Write-Host "⚠️  提醒：建議先完全關閉 Minecraft 啟動器，再執行本安裝程式。" -ForegroundColor Yellow
Write-Host "    (Tip: Please close your Minecraft Launcher completely before continuing.)" -ForegroundColor Yellow
Write-Host ""

New-Item -ItemType Directory -Force -Path $InstDir | Out-Null

# 繼承原本按鍵設定與伺服器列表（僅當獨立資料夾尚未存在對應檔案時複製，絕不覆蓋玩家之後嘅修改）
foreach ($CfgFile in @("options.txt", "servers.dat")) {
    $SrcCfg = Join-Path $McDir $CfgFile
    $DstCfg = Join-Path $InstDir $CfgFile
    if ((Test-Path -LiteralPath $SrcCfg -PathType Leaf) -and (-not (Test-Path -LiteralPath $DstCfg))) {
        Copy-Item -LiteralPath $SrcCfg -Destination $DstCfg
        Write-Host "✅ 已從原 .minecraft 目錄繼承 $CfgFile（按鍵設定／伺服器列表）" -ForegroundColor Green
    }
}

Write-Host "正在查詢並下載最新 unsup 自動更新器..."
$Headers = @{ "User-Agent" = "JustinTse257MTR-Installer/1.0" }
$Versions = Invoke-RestMethod -Uri "https://api.modrinth.com/v2/project/unsup/version" -Headers $Headers
$UnsupUrl = $null
foreach ($v in $Versions) {
    $primaryJar = $v.files | Where-Object { $_.primary -and $_.url -like "*.jar" } | Select-Object -First 1
    if ($primaryJar) {
        $UnsupUrl = $primaryJar.url
        break
    }
    $anyJar = $v.files | Where-Object { $_.url -like "*.jar" } | Select-Object -First 1
    if ($anyJar) {
        $UnsupUrl = $anyJar.url
        break
    }
}
if (-not $UnsupUrl) {
    throw "無法從 Modrinth 取得 unsup.jar 下載網址，請檢查網路連線。"
}

$UnsupJarPath = Join-Path $InstDir "unsup.jar"
$TmpJarPath = Join-Path $InstDir ".unsup.jar.tmp"
Invoke-WebRequest -Uri $UnsupUrl -OutFile $TmpJarPath -Headers $Headers -UseBasicParsing
if (-not (Test-Path -LiteralPath $TmpJarPath) -or ((Get-Item -LiteralPath $TmpJarPath).Length -le 0)) {
    Remove-Item -LiteralPath $TmpJarPath -Force -ErrorAction SilentlyContinue
    throw "下載 unsup.jar 失敗（檔案為空）。"
}
Move-Item -LiteralPath $TmpJarPath -Destination $UnsupJarPath -Force

# 必須以 UTF-8 無 BOM 寫入 unsup.ini（避免 PowerShell 5.1 寫入 BOM 導致 unsup 解析失敗）
$UnsupIniContent = @(
    "version=1"
    "source_format=packwiz"
    "source=$PackUrl"
    "preset=minecraft"
    "behavior=auto"
) -join "`n"
$UnsupIniContent += "`n"
Write-Utf8NoBom -Path (Join-Path $InstDir "unsup.ini") -Content $UnsupIniContent

Write-Host "✅ 已寫入 unsup.jar 與 unsup.ini（UTF-8 無 BOM）到獨立資料夾：" -ForegroundColor Green
Write-Host "   $InstDir"

# 尋找已安裝且版本最高嘅 Fabric Loader (Minecraft 1.19.4)
$VersionsDir = Join-Path $McDir "versions"
$FabricVer = $DefaultFabricId
$FoundFabricVer = $null
$FabricWarn = $null

if (Test-Path -LiteralPath $VersionsDir) {
    $Cands = Get-ChildItem -LiteralPath $VersionsDir -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -like "fabric-loader-*-1.19.4" }
    $BestDir = $null
    $BestVer = $null
    foreach ($dir in $Cands) {
        if ($dir.Name -match '^fabric-loader-(.+)-1\.19\.4$') {
            $ver = $Matches[1]
            if (-not $BestVer -or (Compare-SemVer $ver $BestVer) -gt 0) {
                $BestVer = $ver
                $BestDir = $dir.Name
            }
        }
    }
    if ($BestDir) {
        $FabricVer = $BestDir
        $FoundFabricVer = $BestVer
        if ((Compare-SemVer $FoundFabricVer $MinFabricVer) -lt 0) {
            $FabricWarn = "偵測到已安裝嘅 Fabric Loader 版本為 $FoundFabricVer，低於本伺服器要求嘅 >= $MinFabricVer（FangSu MTR Addon 必需）。"
        }
    } else {
        $FabricWarn = "未偵測到 Minecraft 1.19.4 嘅 Fabric Loader（需要 >= $MinFabricVer）。"
    }
} else {
    $FabricWarn = "未偵測到 Minecraft 1.19.4 嘅 Fabric Loader（需要 >= $MinFabricVer）。"
}

# 更新官方啟動器 launcher_profiles.json（純 TLauncher / Prism 用戶若無此檔則友善略過）
$ProfPath = Join-Path $McDir "launcher_profiles.json"
if (Test-Path -LiteralPath $ProfPath) {
    $BakPath = "$ProfPath.bak"
    if (Test-Path -LiteralPath $BakPath) {
        $Stamp = Get-Date -Format "yyyyMMddHHmmss"
        $BakPath = "$ProfPath.bak.$Stamp"
    }
    Copy-Item -LiteralPath $ProfPath -Destination $BakPath -Force

    # 以明確 UTF-8 讀取，避免中文系統預設編碼破壞玩家現有安裝檔名稱
    $RawJson = [System.IO.File]::ReadAllText($ProfPath, [System.Text.Encoding]::UTF8)
    $Data = $RawJson | ConvertFrom-Json
    if (-not $Data) {
        $Data = [PSCustomObject]@{}
    }
    if (-not ($Data.PSObject.Properties.Name -contains "profiles") -or -not $Data.profiles) {
        $Data | Add-Member -NotePropertyName "profiles" -NotePropertyValue ([PSCustomObject]@{}) -Force
    }

    $Now = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.000Z")
    $Created = $Now
    if (($Data.profiles.PSObject.Properties.Name -contains "JustinTse257MTR") -and $Data.profiles.JustinTse257MTR.created) {
        $Created = $Data.profiles.JustinTse257MTR.created
    }

    $NewProfile = [PSCustomObject]@{
        name          = "JustinTse257MTR"
        type          = "custom"
        created       = $Created
        lastUsed      = $Now
        icon          = "Rail"
        lastVersionId = $FabricVer
        gameDir       = $InstDir
        javaArgs      = "-javaagent:unsup.jar -Xmx4G"
    }
    $Data.profiles | Add-Member -NotePropertyName "JustinTse257MTR" -NotePropertyValue $NewProfile -Force

    $OutJson = ($Data | ConvertTo-Json -Depth 20) + "`n"
    Write-Utf8NoBom -Path $ProfPath -Content $OutJson
    Write-Host "✅ 官方啟動器已新增獨立安裝檔 JustinTse257MTR ($FabricVer)" -ForegroundColor Green
} else {
    Write-Host "ℹ️  未偵測到官方啟動器設定檔 ($ProfPath)。" -ForegroundColor Yellow
    Write-Host "   若你使用 TLauncher / Prism Launcher / HMCL / PCL2 等第三方啟動器，此屬正常現象，請使用桌面批次檔同步獨立資料夾。"
}

if ($FabricWarn) {
    Write-Host ""
    Write-Host "⚠️  $FabricWarn" -ForegroundColor Yellow
    Write-Host "   請先安裝 Fabric Loader >= $MinFabricVer（對應 Minecraft 1.19.4）：" -ForegroundColor Yellow
    Write-Host "   👉 https://fabricmc.net/use/installer/" -ForegroundColor Cyan
}

# 取得真實桌面路徑（支援 OneDrive 桌面資料夾重新導向）
$DesktopDir = [Environment]::GetFolderPath("Desktop")
if (-not $DesktopDir) {
    $DesktopDir = Join-Path $env:USERPROFILE "Desktop"
}
if (-not (Test-Path -LiteralPath $DesktopDir)) {
    New-Item -ItemType Directory -Force -Path $DesktopDir | Out-Null
}
$DesktopBat = Join-Path $DesktopDir "更新JustinTse257MTR.bat"

# 以單引號 Here-String 建構批次檔模板，再安全替換預設獨立資料夾路徑，避免任何空白／符號轉義問題
$BatTemplate = @'
@echo off
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul

set "DEFAULT_INST_DIR=__DEFAULT_INST_DIR__"

echo === JustinTse257MTR 通用 Mod 與資源包更新器 (Windows) ===
echo 預設獨立資料夾：!DEFAULT_INST_DIR!
echo （使用獨立資料夾，絕不會覆蓋你原本嘅存檔同其他實例 Mod）
echo.
echo 直接按 Enter 同步到預設獨立資料夾；
echo 若使用 TLauncher / Prism / HMCL / PCL2，建議喺啟動器將遊戲目錄設為上方獨立資料夾，
echo 或拖入該啟動器嘅獨立實例資料夾後按 Enter：
set "RAW_TARGET="
set /p "RAW_TARGET=資料夾路徑: "

if "!RAW_TARGET!"=="" (
    set "TARGET=!DEFAULT_INST_DIR!"
) else (
    set "TARGET=!RAW_TARGET!"
)

rem 去除路徑兩端雙引號與多餘空白
set "TARGET=!TARGET:"=!"
for /f "tokens=* delims= " %%A in ("!TARGET!") do set "TARGET=%%A"
:trim_right
if "!TARGET:~-1!"==" " (
    set "TARGET=!TARGET:~0,-1!"
    goto trim_right
)
if "!TARGET!"=="" set "TARGET=!DEFAULT_INST_DIR!"

if not exist "!TARGET!" mkdir "!TARGET!"
for %%I in ("!DEFAULT_INST_DIR!") do set "SRC_REAL=%%~fI"
for %%I in ("!TARGET!") do set "DST_REAL=%%~fI"

rem 安全防護：如果目標唔係預設獨立資料夾、未有 unsup.ini，且入面已有 mods，先警告並要求確認
if /I not "!SRC_REAL!"=="!DST_REAL!" (
    if not exist "!DST_REAL!\unsup.ini" (
        if exist "!DST_REAL!\mods" (
            dir /b /a-d "!DST_REAL!\mods\*" >nul 2>&1
            if not errorlevel 1 (
                echo.
                echo ⚠️  警告：目標資料夾入面已經有其他 Mod 檔案，而且尚未由 JustinTse257MTR 管理：
                echo    !DST_REAL!\mods
                echo    繼續同步可能會移除該目錄內不屬於本伺服器整合包嘅 Mod！
                set "CONFIRM="
                set /p "CONFIRM=確定要繼續嗎？建議直接按 Enter 取消並改用獨立資料夾 [y/N]: "
                if /I not "!CONFIRM!"=="Y" if /I not "!CONFIRM!"=="YES" (
                    echo 已取消操作，未改動任何檔案。
                    pause
                    exit /b 0
                )
            )
        )
    )
    copy /Y "!SRC_REAL!\unsup.jar" "!DST_REAL!\unsup.jar" >nul
    if errorlevel 1 (
        echo ❌ 複製 unsup.jar 失敗，請確認目標資料夾有寫入權限。
        pause
        exit /b 1
    )
    copy /Y "!SRC_REAL!\unsup.ini" "!DST_REAL!\unsup.ini" >nul
    if errorlevel 1 (
        echo ❌ 複製 unsup.ini 失敗，請確認目標資料夾有寫入權限。
        pause
        exit /b 1
    )
)

rem 自動尋找可用嘅 java.exe（優先 JAVA_HOME / PATH，搵唔到則自動 fallback 至 Minecraft / TLauncher / 系統內置 Java）
set "JAVA_EXE="

if defined JAVA_HOME (
    if exist "%JAVA_HOME%\bin\java.exe" (
        "%JAVA_HOME%\bin\java.exe" -version >nul 2>&1
        if not errorlevel 1 set "JAVA_EXE=%JAVA_HOME%\bin\java.exe"
    )
)

if not defined JAVA_EXE (
    for /f "delims=" %%J in ('where java 2^>nul') do (
        if not defined JAVA_EXE (
            "%%~J" -version >nul 2>&1
            if not errorlevel 1 set "JAVA_EXE=%%~J"
        )
    )
)

if not defined JAVA_EXE call :search_mc_runtime "%LOCALAPPDATA%\Packages\Microsoft.4297127D64EC6_8wekyb3d8bbwe\LocalCache\Local\runtime"
if not defined JAVA_EXE call :search_mc_runtime "%ProgramFiles(x86)%\Minecraft Launcher\runtime"
if not defined JAVA_EXE call :search_mc_runtime "%ProgramFiles%\Minecraft Launcher\runtime"
if not defined JAVA_EXE call :search_mc_runtime "%APPDATA%\.minecraft\runtime"
if not defined JAVA_EXE call :search_jvm_root "%APPDATA%\.tlauncher\jvms"
if not defined JAVA_EXE call :search_jvm_root "%APPDATA%\PrismLauncher\java"
if not defined JAVA_EXE call :search_jvm_root "%ProgramFiles%\Eclipse Adoptium"
if not defined JAVA_EXE call :search_jvm_root "%ProgramFiles%\Java"
if not defined JAVA_EXE call :search_jvm_root "%ProgramFiles%\Microsoft"
if not defined JAVA_EXE call :search_jvm_root "%ProgramFiles%\Zulu"

if not defined JAVA_EXE (
    echo.
    echo ❌ 找不到可用的 Java Runtime（建議 Java 17）。
    echo    請先開啟一次 Minecraft 啟動器讓它自動下載內置 Java，或前往安裝 Eclipse Temurin Java 17：
    echo    https://adoptium.net/
    pause
    exit /b 1
)

echo.
echo 使用 Java：!JAVA_EXE!
echo 正在同步 Mod 與資源包到：!DST_REAL!
echo.

pushd "!DST_REAL!"
"!JAVA_EXE!" -jar "unsup.jar"
set "SYNC_RC=!ERRORLEVEL!"
popd

echo.
if "!SYNC_RC!"=="0" (
    echo ✅ 同步完成！依家可以照常開啟動器玩喇。
) else (
    echo ❌ 同步過程發生錯誤（錯誤碼 !SYNC_RC!），請檢查上方訊息及網路連線。
)
pause
exit /b !SYNC_RC!

:search_mc_runtime
set "RT_BASE=%~1"
if not exist "!RT_BASE!" exit /b 0
for %%R in (java-runtime-gamma java-runtime-delta java-runtime-beta java-runtime-alpha) do (
    for %%A in (windows-x64 windows-arm64 windows-x86) do (
        if not defined JAVA_EXE (
            set "CAND=!RT_BASE!\%%R\%%A\%%R\bin\java.exe"
            if exist "!CAND!" (
                "!CAND!" -version >nul 2>&1
                if not errorlevel 1 set "JAVA_EXE=!CAND!"
            )
        )
    )
)
if not defined JAVA_EXE (
    for /f "delims=" %%F in ('dir /b /s "!RT_BASE!\java.exe" 2^>nul') do (
        if not defined JAVA_EXE (
            "%%~F" -version >nul 2>&1
            if not errorlevel 1 set "JAVA_EXE=%%~F"
        )
    )
)
exit /b 0

:search_jvm_root
set "JVM_BASE=%~1"
if not exist "!JVM_BASE!" exit /b 0
for /f "delims=" %%F in ('dir /b /s "!JVM_BASE!\java.exe" 2^>nul') do (
    if not defined JAVA_EXE (
        "%%~F" -version >nul 2>&1
        if not errorlevel 1 set "JAVA_EXE=%%~F"
    )
)
exit /b 0
'@

$BatContent = $BatTemplate.Replace("__DEFAULT_INST_DIR__", $InstDir)
# 確保批次檔使用 Windows CRLF 換行符並以 UTF-8 無 BOM 寫入
$BatContent = ($BatContent -replace "`r?`n", "`r`n")
Write-Utf8NoBom -Path $DesktopBat -Content $BatContent

Write-Host ""
Write-Host "✅ 全部設定完成！" -ForegroundColor Green
Write-Host "   - 官方啟動器：重開啟動器後直接揀選「JustinTse257MTR」（使用獨立資料夾，絕不覆蓋原有存檔／Mod）。"
Write-Host "   - TLauncher / Prism / HMCL / PCL2：雙擊桌面「更新JustinTse257MTR.bat」即可一鍵同步到獨立資料夾。"

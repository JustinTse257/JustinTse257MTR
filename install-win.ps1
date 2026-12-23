$ErrorActionPreference = "Stop"
$McDir = "$env:APPDATA\.minecraft"
$InstDir = "$McDir\instances\JustinTse257MTR"
New-Item -ItemType Directory -Force -Path $InstDir | Out-Null

Write-Host "正在下載最新 unsup 自動更新器..."
$Versions = Invoke-RestMethod "https://api.modrinth.com/v2/project/unsup/version"
$UnsupUrl = $Versions[0].files[0].url
Invoke-WebRequest -Uri $UnsupUrl -OutFile "$InstDir\unsup.jar"

@"
version=1
source_format=packwiz
source=https://justintse257.github.io/JustinTse257MTR/pack.toml
preset=minecraft
behavior=auto
"@ | Set-Content -Path "$InstDir\unsup.ini" -Encoding UTF8

$ProfPath = "$McDir\launcher_profiles.json"
if (Test-Path $ProfPath) {
    Copy-Item $ProfPath "$ProfPath.bak" -Force
    $FabricVer = "fabric-loader-0.18.4-1.19.4"
    if (Test-Path "$McDir\versions") {
        $Found = Get-ChildItem "$McDir\versions" -Directory | Where-Object { $_.Name -like "fabric-loader-*-1.19.4" } | Sort-Object Name -Descending | Select-Object -First 1
        if ($Found) { $FabricVer = $Found.Name }
    }
    $Data = Get-Content $ProfPath -Raw | ConvertFrom-Json
    $Now = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.000Z")
    $NewProfile = [PSCustomObject]@{
        name = "JustinTse257MTR"
        type = "custom"
        created = $Now
        lastUsed = $Now
        icon = "Rail"
        lastVersionId = $FabricVer
        gameDir = $InstDir
        javaArgs = "-javaagent:unsup.jar -Xmx4G"
    }
    $Data.profiles | Add-Member -NotePropertyName "JustinTse257MTR" -NotePropertyValue $NewProfile -Force
    $Data | ConvertTo-Json -Depth 10 | Set-Content $ProfPath -Encoding UTF8
    Write-Host "✅ 官方啟動器已新增獨立安裝檔 JustinTse257MTR ($FabricVer)"
}

$DesktopBat = "$env:USERPROFILE\Desktop\更新JustinTse257MTR.bat"
@"
@echo off
chcp 65001 >nul
echo === JustinTse257MTR 通用 Mod 與資源包更新器 ===
echo 直接按 Enter 會同步到預設 .minecraft（適合 TLauncher）；或拖入任何啟動器實例資料夾：
set /p TARGET=資料夾路徑: 
if "%TARGET%"=="" set TARGET=$McDir
set TARGET=%TARGET:"=%
if not exist "%TARGET%" mkdir "%TARGET%"
copy /Y "$InstDir\unsup.jar" "%TARGET%\" >nul
copy /Y "$InstDir\unsup.ini" "%TARGET%\" >nul
cd /d "%TARGET%"
java -jar unsup.jar
echo.
echo ✅ 同步完成！依家可以照常開啟動器玩喇。
pause
"@ | Set-Content -Path $DesktopBat -Encoding UTF8

Write-Host "✅ 全部設定完成！官方啟動器直接揀 JustinTse257MTR；TL/HMCL/PCL2 朋友雙擊桌面「更新JustinTse257MTR.bat」即可一鍵同步。"

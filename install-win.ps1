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
    Write-Host "✅ 官方啟動器設定完成！重開啟動器揀 JustinTse257MTR 即可自動更新。"
} else {
    Write-Host "✅ 已準備好獨立資料夾：$InstDir"
    Write-Host "如果你用 TLauncher，將遊戲目錄指向呢個資料夾並在設定加上 -javaagent:unsup.jar 即可。"
}

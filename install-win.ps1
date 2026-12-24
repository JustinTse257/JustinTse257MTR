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

function Copy-InheritedConfigs {
    param(
        [Parameter(Mandatory = $true)][string]$SourceMcDir,
        [Parameter(Mandatory = $true)][string]$TargetDir
    )
    foreach ($CfgFile in @("options.txt", "servers.dat")) {
        $SrcCfg = Join-Path $SourceMcDir $CfgFile
        $DstCfg = Join-Path $TargetDir $CfgFile
        if ((Test-Path -LiteralPath $SrcCfg -PathType Leaf) -and (-not (Test-Path -LiteralPath $DstCfg))) {
            Copy-Item -LiteralPath $SrcCfg -Destination $DstCfg
            Write-Host "✅ 已從原 .minecraft 目錄繼承 $CfgFile（按鍵設定／伺服器列表）" -ForegroundColor Green
        }
    }
}

function Get-WmiOrCim {
    param([Parameter(Mandatory = $true)][string]$ClassName)
    try {
        if (Get-Command Get-CimInstance -ErrorAction SilentlyContinue) {
            return Get-CimInstance -ClassName $ClassName -ErrorAction Stop
        }
    } catch { }
    try {
        return Get-WmiObject -Class $ClassName -ErrorAction Stop
    } catch {
        return $null
    }
}

function Get-HardwareSpecs {
    $cpuName = "未知 CPU"
    $gpuNames = @()
    $gpuType = "integrated"
    $gpuLabel = "核顯"
    $ramGb = 0
    $recRam = "4G"
    $lowRamWarn = $false

    $procs = @(Get-WmiOrCim -ClassName "Win32_Processor")
    if ($procs.Count -gt 0 -and $procs[0].Name) {
        $cpuName = ([string]$procs[0].Name).Trim()
    }

    $gpus = @(Get-WmiOrCim -ClassName "Win32_VideoController")
    foreach ($g in $gpus) {
        if ($g -and $g.Name) {
            $n = ([string]$g.Name).Trim()
            if ($n -and ($n -notmatch 'Microsoft Basic Display|Parsec|Virtual Display|Remote Desktop|Citrix')) {
                $gpuNames += $n
            }
        }
    }
    if ($gpuNames.Count -eq 0 -and $gpus.Count -gt 0 -and $gpus[0].Name) {
        $gpuNames += ([string]$gpus[0].Name).Trim()
    }
    $gpuDisplay = if ($gpuNames.Count -gt 0) { ($gpuNames | Select-Object -Unique) -join " + " } else { "未知顯示卡" }

    # 區分 NVIDIA / AMD 獨顯 vs Intel / AMD 核顯
    foreach ($gn in $gpuNames) {
        if ($gn -match '(?i)NVIDIA|GeForce|RTX|GTX|Quadro|Tesla|Radeon\s*(RX|Pro|VII|R9|R7|HD)|FirePro|Intel\(R\)\s*Arc') {
            $gpuType = "dedicated"
            $gpuLabel = "獨立顯卡"
            break
        }
    }

    $cs = Get-WmiOrCim -ClassName "Win32_ComputerSystem" | Select-Object -First 1
    if ($cs -and $cs.TotalPhysicalMemory) {
        $ramGb = [int][Math]::Round(([double]$cs.TotalPhysicalMemory) / 1GB)
    }

    if ($ramGb -gt 0) {
        if ($ramGb -lt 8) {
            $recRam = "3G"
            $lowRamWarn = $true
        } elseif ($ramGb -lt 16) {
            if ($gpuType -eq "dedicated") { $recRam = "4G" } else { $recRam = "3G" }
        } elseif ($ramGb -lt 32) {
            $recRam = "6G"
        } else {
            $recRam = "8G"
        }
    } else {
        $recRam = "4G"
    }

    return [PSCustomObject]@{
        CpuName        = $cpuName
        GpuDisplay     = $gpuDisplay
        GpuType        = $gpuType
        GpuLabel       = $gpuLabel
        RamGb          = $ramGb
        RecommendedRam = $recRam
        LowRamWarn     = $lowRamWarn
    }
}

function Merge-JavaArgs {
    param(
        [string]$CurrentArgs,
        [Parameter(Mandatory = $true)][string]$TargetRam
    )
    $tokens = @()
    if (-not [string]::IsNullOrWhiteSpace($CurrentArgs)) {
        $tokens = @($CurrentArgs.Trim() -split '\s+' | Where-Object { $_ -ne "" })
    }
    $out = New-Object System.Collections.Generic.List[string]
    $hasAgent = $false
    $xmxDone = $false
    foreach ($tok in $tokens) {
        if ($tok -match '^-javaagent:(?:"unsup\.jar"|unsup\.jar)$') {
            if (-not $hasAgent) {
                $out.Add($tok)
                $hasAgent = $true
            }
        } elseif ($tok -match '^-Xmx[0-9]+[mMgG]$') {
            if (-not $xmxDone) {
                $out.Add("-Xmx$TargetRam")
                $xmxDone = $true
            }
        } else {
            $out.Add($tok)
        }
    }
    if (-not $hasAgent) {
        $out.Insert(0, "-javaagent:unsup.jar")
    }
    if (-not $xmxDone) {
        $out.Add("-Xmx$TargetRam")
    }
    return ($out -join " ")
}

function Select-RamAllocation {
    param(
        [Parameter(Mandatory = $true)]$Specs,
        [bool]$IsInteractive
    )
    $rec = $Specs.RecommendedRam
    $maxRamGb = if ($Specs.RamGb -gt 0) { $Specs.RamGb } else { 64 }

    $ramOpts = @()
    foreach ($cand in @("3G", "4G", "6G", "8G")) {
        $num = [int]($cand -replace 'G$', '')
        if ($cand -ne $rec -and $num -le $maxRamGb) {
            $ramOpts += $cand
        }
    }

    Write-Host ""
    Write-Host "請選擇 Minecraft 記憶體分配 (-Xmx)：" -ForegroundColor Cyan
    Write-Host "  [0] $rec（系統依你嘅硬體建議，直接按 Enter 預設）" -ForegroundColor Green
    for ($i = 0; $i -lt $ramOpts.Count; $i++) {
        Write-Host ("  [{0}] {1}" -f ($i + 1), $ramOpts[$i])
    }
    $customIdx = $ramOpts.Count + 1
    Write-Host ("  [{0}] 自訂輸入（例如 5G、10G；須 >= 2G 且 <= {1}G）" -f $customIdx, $maxRamGb)
    Write-Host ""

    if (-not $IsInteractive) {
        Write-Host "ℹ️  非互動環境，自動套用系統建議記憶體 $rec。" -ForegroundColor Yellow
        return $rec
    }

    $attempt = 0
    while ($attempt -lt 3) {
        $raw = Read-Host "請輸入記憶體選項 [0-$customIdx，直接按 Enter 預設 $rec]"
        if ($null -eq $raw) { return $rec }
        $trimmed = $raw.Trim()
        if ($trimmed -eq "" -or $trimmed -eq "0") {
            return $rec
        } elseif ($trimmed -match '^\d+$') {
            $num = [int]$trimmed
            if ($num -ge 1 -and $num -lt $customIdx) {
                return $ramOpts[$num - 1]
            } elseif ($num -eq $customIdx) {
                $cAttempt = 0
                while ($cAttempt -lt 3) {
                    $cRaw = Read-Host "請輸入自訂記憶體大小（例如 5G 或 5，範圍 2G-${maxRamGb}G）"
                    if ($null -eq $cRaw) { return $rec }
                    $cTrim = $cRaw.Trim().ToUpperInvariant()
                    if ($cTrim -match '^(\d+)G?$') {
                        $cNum = [int]$Matches[1]
                        if ($cNum -ge 2 -and $cNum -le $maxRamGb) {
                            return "${cNum}G"
                        }
                        Write-Host "⚠️  記憶體數值「${cNum}G」超出安全範圍（須 >= 2G 且 <= ${maxRamGb}G）。" -ForegroundColor Yellow
                    } else {
                        Write-Host "⚠️  格式無效「$cRaw」，請輸入如 5G 或 6G。" -ForegroundColor Yellow
                    }
                    $cAttempt++
                }
                Write-Host "ℹ️  自訂輸入次數已達上限，自動採用系統建議 $rec。" -ForegroundColor Yellow
                return $rec
            }
        }
        Write-Host "⚠️  輸入無效「$trimmed」，請輸入 0 至 $customIdx 之間嘅數字。" -ForegroundColor Yellow
        $attempt++
    }
    Write-Host "ℹ️  多次輸入無效，自動採用系統建議 $rec。" -ForegroundColor Yellow
    return $rec
}

$McDir = Join-Path $env:APPDATA ".minecraft"
$InstDir = Join-Path (Join-Path $McDir "instances") "JustinTse257MTR"
$StateFile = Join-Path $InstDir "last_target.txt"
$PackUrl = "https://justintse257.github.io/JustinTse257MTR/pack.toml"
$MinFabricVer = "0.18.4"
$DefaultFabricId = "fabric-loader-$MinFabricVer-1.19.4"

$Specs = Get-HardwareSpecs
Write-Host "=== JustinTse257MTR 安裝程式 (Windows) ===" -ForegroundColor Cyan
Write-Host ("  CPU: {0}" -f $Specs.CpuName)
Write-Host ("  GPU: {0} ({1})" -f $Specs.GpuDisplay, $Specs.GpuLabel)
if ($Specs.RamGb -gt 0) {
    Write-Host ("  RAM: {0} GB (建議分配: {1})" -f $Specs.RamGb, $Specs.RecommendedRam)
} else {
    Write-Host ("  RAM: 未能偵測 (建議分配: {0})" -f $Specs.RecommendedRam)
}
if ($Specs.LowRamWarn) {
    Write-Host "⚠️  提示：偵測到系統記憶體低於 8 GB，遊玩 MTR 大型地圖時可能較易疾機（已建議 3G）。" -ForegroundColor Yellow
}
Write-Host ""
Write-Host "⚠️  提醒：建議先完全關閉 Minecraft 啟動器，再執行本安裝程式。" -ForegroundColor Yellow
Write-Host "    (Tip: Please close your Minecraft Launcher completely before continuing.)" -ForegroundColor Yellow
Write-Host ""

New-Item -ItemType Directory -Force -Path $InstDir | Out-Null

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

Write-Host "✅ 已準備最新 unsup.jar 與 unsup.ini（UTF-8 無 BOM）到：" -ForegroundColor Green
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
            $FabricWarn = "偵測到已安裝嘅 Fabric Loader 版本為 $FoundFabricVer，低於本伺服器要求嘅 ≥ $MinFabricVer（FangSu MTR Addon 必需）。"
        }
    } else {
        $FabricWarn = "未偵測到 Minecraft 1.19.4 嘅 Fabric Loader（需要 ≥ $MinFabricVer）。"
    }
} else {
    $FabricWarn = "未偵測到 Minecraft 1.19.4 嘅 Fabric Loader（需要 ≥ $MinFabricVer）。"
}

# 更新官方啟動器 launcher_profiles.json（提供互動選單，預設 0 建立全新獨立安裝檔）
$SelectedMode = "standalone"
$SelectedProfileName = "JustinTse257MTR"
$SelectedTargetDir = $InstDir
$SelectedRam = $Specs.RecommendedRam
$ProfPath = Join-Path $McDir "launcher_profiles.json"

if (Test-Path -LiteralPath $ProfPath) {
    # 以明確 UTF-8 讀取，避免中文系統預設編碼破壞玩家現有安裝檔名稱
    $RawJson = [System.IO.File]::ReadAllText($ProfPath, [System.Text.Encoding]::UTF8)
    $Data = $RawJson | ConvertFrom-Json
    if (-not $Data) {
        $Data = [PSCustomObject]@{}
    }
    if (-not ($Data.PSObject.Properties.Name -contains "profiles") -or -not $Data.profiles) {
        $Data | Add-Member -NotePropertyName "profiles" -NotePropertyValue ([PSCustomObject]@{}) -Force
    }

    $ProfileEntries = @()
    foreach ($prop in $Data.profiles.PSObject.Properties) {
        if ($prop.Value -and ($prop.Value -is [PSCustomObject])) {
            $pName = if ($prop.Value.name) { [string]$prop.Value.name } else { [string]$prop.Name }
            $pVer = if ($prop.Value.lastVersionId) { [string]$prop.Value.lastVersionId } else { "未設定" }
            $pDir = if ($prop.Value.gameDir) { [string]$prop.Value.gameDir } else { "" }
            $ProfileEntries += [PSCustomObject]@{
                Key           = [string]$prop.Name
                Name          = $pName
                LastVersionId = $pVer
                GameDir       = $pDir
                SortKey       = $pName.ToLowerInvariant()
            }
        }
    }
    $ProfileEntries = @($ProfileEntries | Sort-Object SortKey, Key)

    Write-Host ""
    Write-Host "偵測到官方 Minecraft 啟動器安裝檔（profiles），請揀選要配置嘅目標：" -ForegroundColor Cyan
    Write-Host "  [0] 建立全新獨立安裝檔 JustinTse257MTR（推薦，直接按 Enter 預設）" -ForegroundColor Green
    for ($i = 0; $i -lt $ProfileEntries.Count; $i++) {
        $entry = $ProfileEntries[$i]
        $dirLabel = if ($entry.GameDir) { $entry.GameDir } else { "預設根目錄 (.minecraft)" }
        Write-Host ("  [{0}] {1} (版本: {2} | 目錄: {3})" -f ($i + 1), $entry.Name, $entry.LastVersionId, $dirLabel)
    }
    Write-Host ""

    $IsInteractive = $true
    try {
        if ([Console]::IsInputRedirected) { $IsInteractive = $false }
    } catch {
        $IsInteractive = $false
    }

    $ChosenIdx = 0
    if ($ProfileEntries.Count -gt 0) {
        if (-not $IsInteractive) {
            Write-Host "ℹ️  偵測到非互動環境，自動採用預設選項 [0]。" -ForegroundColor Yellow
        } else {
            $MaxIdx = $ProfileEntries.Count
            $Attempt = 0
            while ($Attempt -lt 3) {
                $RawChoice = Read-Host "請輸入編號 [0-$MaxIdx，直接按 Enter 預設 0]"
                if ($null -eq $RawChoice) {
                    $ChosenIdx = 0
                    break
                }
                $Trimmed = $RawChoice.Trim()
                if ($Trimmed -eq "" -or $Trimmed -eq "0") {
                    $ChosenIdx = 0
                    break
                } elseif ($Trimmed -match '^\d+$') {
                    $Num = [int]$Trimmed
                    if ($Num -ge 1 -and $Num -le $MaxIdx) {
                        $ChosenIdx = $Num
                        break
                    }
                }
                Write-Host "⚠️  輸入無效「$Trimmed」，請輸入 0 至 $MaxIdx 之間嘅數字。" -ForegroundColor Yellow
                $Attempt++
            }
            if ($Attempt -ge 3) {
                Write-Host "ℹ️  多次輸入無效，自動採用安全預設選項 [0]。" -ForegroundColor Yellow
                $ChosenIdx = 0
            }
        }
    }

    # 互動選擇 RAM 檔位（支援自訂）
    $SelectedRam = Select-RamAllocation -Specs $Specs -IsInteractive $IsInteractive

    # 保留 launcher_profiles.json.bak 備份（不覆蓋初次 .bak）
    $BakPath = "$ProfPath.bak"
    if (Test-Path -LiteralPath $BakPath) {
        $Stamp = Get-Date -Format "yyyyMMddHHmmss"
        $BakPath = "$ProfPath.bak.$Stamp"
    }
    Copy-Item -LiteralPath $ProfPath -Destination $BakPath -Force

    if ($ChosenIdx -eq 0) {
        $SelectedMode = "standalone"
        $SelectedProfileName = "JustinTse257MTR"
        $SelectedTargetDir = $InstDir
        Copy-InheritedConfigs -SourceMcDir $McDir -TargetDir $InstDir

        $Now = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.000Z")
        $Created = $Now
        $PrevArgs = ""
        if (($Data.profiles.PSObject.Properties.Name -contains "JustinTse257MTR") -and $Data.profiles.JustinTse257MTR) {
            if ($Data.profiles.JustinTse257MTR.created) {
                $Created = $Data.profiles.JustinTse257MTR.created
            }
            if ($Data.profiles.JustinTse257MTR.javaArgs) {
                $PrevArgs = [string]$Data.profiles.JustinTse257MTR.javaArgs
            }
        }

        $NewProfile = [PSCustomObject]@{
            name          = "JustinTse257MTR"
            type          = "custom"
            created       = $Created
            lastUsed      = $Now
            icon          = "Rail"
            lastVersionId = $FabricVer
            gameDir       = $InstDir
            javaArgs      = (Merge-JavaArgs -CurrentArgs $PrevArgs -TargetRam $SelectedRam)
        }
        $Data.profiles | Add-Member -NotePropertyName "JustinTse257MTR" -NotePropertyValue $NewProfile -Force

        $OutJson = ($Data | ConvertTo-Json -Depth 20) + "`n"
        Write-Utf8NoBom -Path $ProfPath -Content $OutJson
        Write-Host "✅ 官方啟動器已新增／更新獨立安裝檔 JustinTse257MTR ($FabricVer，記憶體 -Xmx$SelectedRam)" -ForegroundColor Green
    } else {
        $SelEntry = $ProfileEntries[$ChosenIdx - 1]
        $SelectedMode = "existing"
        $SelectedProfileName = $SelEntry.Name
        $IsRootMc = [string]::IsNullOrWhiteSpace($SelEntry.GameDir)
        $SelectedTargetDir = if ($IsRootMc) { $McDir } else { $SelEntry.GameDir }

        New-Item -ItemType Directory -Force -Path $SelectedTargetDir | Out-Null
        $SrcFull = [System.IO.Path]::GetFullPath($InstDir).TrimEnd('\')
        $DstFull = [System.IO.Path]::GetFullPath($SelectedTargetDir).TrimEnd('\')
        if (-not $SrcFull.Equals($DstFull, [System.StringComparison]::OrdinalIgnoreCase)) {
            Copy-Item -LiteralPath (Join-Path $InstDir "unsup.jar") -Destination (Join-Path $SelectedTargetDir "unsup.jar") -Force
            Copy-Item -LiteralPath (Join-Path $InstDir "unsup.ini") -Destination (Join-Path $SelectedTargetDir "unsup.ini") -Force
        }

        # 僅更新所選 profile 的 -Xmx 並冪等保留 -javaagent:unsup.jar 與既有參數，不動其他 profiles
        $TargetProfile = $Data.profiles.PSObject.Properties[$SelEntry.Key].Value
        $CurArgs = ""
        if (($TargetProfile.PSObject.Properties.Name -contains "javaArgs") -and $TargetProfile.javaArgs) {
            $CurArgs = ([string]$TargetProfile.javaArgs).Trim()
        }
        $NewArgs = Merge-JavaArgs -CurrentArgs $CurArgs -TargetRam $SelectedRam
        $TargetProfile | Add-Member -NotePropertyName "javaArgs" -NotePropertyValue $NewArgs -Force

        $OutJson = ($Data | ConvertTo-Json -Depth 20) + "`n"
        Write-Utf8NoBom -Path $ProfPath -Content $OutJson
        Write-Host "✅ 已為現有安裝檔「$SelectedProfileName」設定自動更新（保留原有參數，設定 -Xmx$SelectedRam 與 -javaagent:unsup.jar）" -ForegroundColor Green
        Write-Host "   目標目錄：$DstFull"

        if ($IsRootMc) {
            Write-Host ""
            Write-Host "⚠️  注意：此安裝檔未設定獨立 gameDir，已使用預設根目錄 ($DstFull)。" -ForegroundColor Yellow
            Write-Host "   👉 若你嘅 mods\ 內之前裝過舊版 NTE（MTR-NTE-*.jar），請先手動清走舊版 NTE，" -ForegroundColor Yellow
            Write-Host "      以免與本伺服器使用嘅 ANTE 撞 Mod ID（mtrsteamloco）導致啟動失敗！" -ForegroundColor Yellow
        } elseif (Test-Path -LiteralPath (Join-Path $DstFull "mods")) {
            $OldNte = Get-ChildItem -LiteralPath (Join-Path $DstFull "mods") -Filter "*NTE*" -ErrorAction SilentlyContinue
            if ($OldNte) {
                Write-Host ""
                Write-Host "⚠️  提醒：偵測到目標目錄 mods\ 內可能有舊版 NTE，請先清走舊版 NTE 免與 ANTE 撞 Mod ID（mtrsteamloco）！" -ForegroundColor Yellow
            }
        }
        if ($SelEntry.LastVersionId -notlike "fabric-loader-*-1.19.4") {
            Write-Host "⚠️  提醒：此安裝檔目前綁定版本為「$($SelEntry.LastVersionId)」，請確認已切換為 Minecraft 1.19.4 + Fabric Loader ≥ $MinFabricVer。" -ForegroundColor Yellow
        }
    }

    # 記錄本次選擇目錄作為桌面更新器記憶路徑（UTF-8 無 BOM）
    $SavedFull = [System.IO.Path]::GetFullPath($SelectedTargetDir).TrimEnd('\')
    Write-Utf8NoBom -Path $StateFile -Content ($SavedFull + "`r`n")
} else {
    Copy-InheritedConfigs -SourceMcDir $McDir -TargetDir $InstDir
    Write-Host "ℹ️  未偵測到官方啟動器設定檔 ($ProfPath)。" -ForegroundColor Yellow
    Write-Host "   若你使用 TLauncher / Prism Launcher / HMCL / PCL2 等第三方啟動器，此屬正常現象，請使用桌面批次檔同步獨立資料夾。"
    Write-Host ("   👉 建議於第三方啟動器將記憶體上限 (-Xmx) 設為 {0}。" -f $Specs.RecommendedRam) -ForegroundColor Cyan
}

if ($FabricWarn) {
    Write-Host ""
    Write-Host "⚠️  $FabricWarn" -ForegroundColor Yellow
    Write-Host "   請先安裝 Fabric Loader ≥ $MinFabricVer（對應 Minecraft 1.19.4）：" -ForegroundColor Yellow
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

# 以單引號 Here-String 建構批次檔模板（記憶上次同步路徑、安全替換預設獨立資料夾路徑、UTF-8 無 BOM）
$BatTemplate = @'
@echo off
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul

set "DEFAULT_INST_DIR=__DEFAULT_INST_DIR__"
set "STATE_FILE=!DEFAULT_INST_DIR!\last_target.txt"
set "LAST_TARGET="

if exist "!STATE_FILE!" (
    for /f "usebackq delims=" %%L in ("!STATE_FILE!") do (
        if not defined LAST_TARGET set "LAST_TARGET=%%L"
    )
)

set "FALLBACK_DIR=!DEFAULT_INST_DIR!"
echo === JustinTse257MTR 通用 Mod 與資源包更新器 (Windows) ===
if defined LAST_TARGET (
    set "FALLBACK_DIR=!LAST_TARGET!"
    echo 上次同步資料夾：!LAST_TARGET!
    echo （直接按 Enter 沿用上次資料夾，或拖入新嘅遊戲資料夾覆蓋）
) else (
    echo 預設獨立資料夾：!DEFAULT_INST_DIR!
    echo （使用獨立資料夾，絕不會覆蓋你原本嘅存檔同其他實例 Mod）
    echo 若使用 TLauncher / Prism / HMCL / PCL2，建議喺啟動器將遊戲目錄設為上方獨立資料夾，
    echo 或拖入該啟動器嘅獨立實例資料夾後按 Enter：
)
echo.
set "RAW_TARGET="
set /p "RAW_TARGET=資料夾路徑（直接按 Enter 沿用預設／上次路徑）: "

if "!RAW_TARGET!"=="" (
    set "TARGET=!FALLBACK_DIR!"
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
if "!TARGET!"=="" set "TARGET=!FALLBACK_DIR!"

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
    if not exist "!DEFAULT_INST_DIR!" mkdir "!DEFAULT_INST_DIR!"
    (echo(!DST_REAL!) > "!STATE_FILE!"
    echo ✅ 同步完成！已記憶此次資料夾路徑，下次直接按 Enter 即可快速更新。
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
if ($SelectedMode -eq "existing") {
    Write-Host "   - 官方啟動器：重開啟動器後直接啟動「$SelectedProfileName」即可自動同步（記憶體 -Xmx$SelectedRam）。"
} else {
    Write-Host "   - 官方啟動器：重開啟動器後直接揀選「JustinTse257MTR」（獨立資料夾，記憶體 -Xmx$SelectedRam，絕不覆蓋原有存檔／Mod）。"
}
Write-Host "   - TLauncher / Prism / HMCL / PCL2：雙擊桌面「更新JustinTse257MTR.bat」即可一鍵同步（自動記憶上次路徑）。"

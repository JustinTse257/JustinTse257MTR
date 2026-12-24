$ErrorActionPreference = "Stop"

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

function Test-IsInteractive {
    if ($env:JTMTR_HEADLESS -eq "1" -or $env:CI) { return $false }
    try {
        return (-not [Console]::IsInputRedirected)
    } catch {
        return $false
    }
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

function Get-HardwareSpecs {
    $cpuName = "未知 CPU"
    $gpuNames = @()
    $gpuType = "integrated"
    $gpuLabel = "核顯"
    $ramGb = 0

    if ($env:JTMTR_TEST_CPU) {
        $cpuName = $env:JTMTR_TEST_CPU
    } else {
        try {
            $cpu = Get-CimInstance Win32_Processor -ErrorAction Stop | Select-Object -First 1
            if ($cpu -and $cpu.Name) { $cpuName = $cpu.Name.Trim() }
        } catch {}
    }

    if ($env:JTMTR_TEST_GPU) {
        $gpuNames = @($env:JTMTR_TEST_GPU)
    } else {
        try {
            $gpus = Get-CimInstance Win32_VideoController -ErrorAction Stop
            foreach ($g in $gpus) {
                if ($g.Name) { $gpuNames += $g.Name.Trim() }
            }
        } catch {}
    }
    $gpuDisplay = if ($gpuNames.Count -gt 0) { $gpuNames -join " + " } else { "未知顯示卡" }
    $gpuLc = $gpuDisplay.ToLowerInvariant()
    if ($gpuLc -match 'nvidia|geforce|quadro|rtx|gtx|radeon rx|radeon pro|amd radeon.*xt|arc a\d|arc b\d') {
        $gpuType = "dedicated"
        $gpuLabel = "獨立顯卡"
    }

    if ($env:JTMTR_TEST_RAM_BYTES -and ($env:JTMTR_TEST_RAM_BYTES -match '^\d+$')) {
        $ramGb = [int][Math]::Round([double]$env:JTMTR_TEST_RAM_BYTES / 1GB)
    } else {
        try {
            $cs = Get-CimInstance Win32_ComputerSystem -ErrorAction Stop | Select-Object -First 1
            if ($cs -and $cs.TotalPhysicalMemory) {
                $ramGb = [int][Math]::Round([double]$cs.TotalPhysicalMemory / 1GB)
            }
        } catch {}
    }

    $maxSafe = 8
    $recGb = 4
    $lowWarn = $false
    if ($ramGb -gt 0) {
        $rawSafe = if ($gpuType -eq "dedicated") { [Math]::Floor($ramGb - 2) } else { [Math]::Floor($ramGb - 3) }
        $maxSafe = [int][Math]::Min(16, [Math]::Max(2, $rawSafe))
        if ($ramGb -eq 8 -and $gpuType -ne "dedicated") {
            $recGb = 3
        } else {
            $rawRec = [int][Math]::Round($ramGb * 0.4)
            $clamped = [int][Math]::Min(8, [Math]::Max(3, $rawRec))
            $recGb = [int][Math]::Min($maxSafe, $clamped)
        }
        if ($ramGb -lt 8) { $lowWarn = $true }
    }

    return [PSCustomObject]@{
        CpuName   = $cpuName
        GpuName   = $gpuDisplay
        GpuType   = $gpuType
        GpuLabel  = $gpuLabel
        RamGb     = $ramGb
        MaxSafeGb = $maxSafe
        RecGb     = $recGb
        RecRam    = "${recGb}G"
        LowWarn   = $lowWarn
    }
}

function Get-RamOptions {
    param([int]$RecGb, [int]$MaxSafeGb)
    $pool = @(3, 4, 5, 6, 8, 10, 12) | Where-Object { $_ -le $MaxSafeGb -and $_ -ne $RecGb }
    if ($pool.Count -le 3) { return @($pool) }
    $closest = $pool | Sort-Object { [Math]::Abs($_ - $RecGb) }, { $_ } | Select-Object -First 3
    return @($closest | Sort-Object)
}

function Convert-CustomRamInput {
    param([string]$RawInput, [int]$MaxSafeGb)
    $u = ($RawInput -replace '\s+', '').ToUpperInvariant()
    if ($u -match '^(\d+)M$') {
        $mb = [int]$Matches[1]
        if ($mb -ge 2048 -and $mb -le ($MaxSafeGb * 1024)) { return "${mb}M" }
        return $null
    }
    if ($u -match '^(\d+)G?$') {
        $num = [int]$Matches[1]
        if ($num -gt 64) {
            if ($num -ge 2048 -and $num -le ($MaxSafeGb * 1024)) { return "${num}M" }
            return $null
        }
        if ($num -ge 2 -and $num -le $MaxSafeGb) { return "${num}G" }
        return $null
    }
    return $null
}

function Select-RamInteractive {
    param($Specs)
    $opts = Get-RamOptions -RecGb $Specs.RecGb -MaxSafeGb $Specs.MaxSafeGb
    Write-Host ""
    Write-Host "請選擇 Minecraft 記憶體分配 (-Xmx)（安全上限: $($Specs.MaxSafeGb)G）：" -ForegroundColor Cyan
    Write-Host "  [0] $($Specs.RecRam)（系統依硬體建議，直接按 Enter 預設）" -ForegroundColor Green
    for ($i = 0; $i -lt $opts.Count; $i++) {
        Write-Host ("  [{0}] {1}G" -f ($i + 1), $opts[$i])
    }
    $customIdx = $opts.Count + 1
    Write-Host "  [$customIdx] 自訂輸入（支援如 5、5G、4096；範圍 2G–$($Specs.MaxSafeGb)G）"
    Write-Host "  [q] 不儲存並離開"
    Write-Host ""

    if (-not (Test-IsInteractive)) {
        Write-Host "ℹ️  偵測到非互動環境，自動採用建議值 $($Specs.RecRam)。" -ForegroundColor Yellow
        return $Specs.RecRam
    }

    while ($true) {
        $raw = Read-Host "請輸入記憶體選項 [0-$customIdx，Enter 預設 $($Specs.RecRam)，q 離開]"
        if ($null -eq $raw) { return $Specs.RecRam }
        $tr = $raw.Trim()
        if ($tr -eq "q" -or $tr -eq "Q") { return $null }
        if ($tr -eq "" -or $tr -eq "0") { return $Specs.RecRam }
        if ($tr -match '^\d+$') {
            $n = [int]$tr
            if ($n -ge 1 -and $n -lt $customIdx) { return "$($opts[$n - 1])G" }
            if ($n -eq $customIdx) {
                while ($true) {
                    $cRaw = Read-Host "請輸入記憶體大小（例如 5、5G、4096；Enter 建議 $($Specs.RecRam)，q 離開）"
                    if ($null -eq $cRaw) { return $Specs.RecRam }
                    $cTr = $cRaw.Trim()
                    if ($cTr -eq "q" -or $cTr -eq "Q") { return $null }
                    if ($cTr -eq "") { return $Specs.RecRam }
                    $parsed = Convert-CustomRamInput -RawInput $cTr -MaxSafeGb $Specs.MaxSafeGb
                    if ($parsed) { return $parsed }
                    Write-Host "⚠️  數值「$cTr」無效或超出安全範圍（須介乎 2G–$($Specs.MaxSafeGb)G 或 2048–$($Specs.MaxSafeGb * 1024) MB），請重新輸入。" -ForegroundColor Yellow
                }
            }
        }
        Write-Host "⚠️  輸入無效「$tr」，請輸入 0–$customIdx 或 q 離開。" -ForegroundColor Yellow
    }
}

function Select-FolderInteractive {
    if (Test-IsInteractive) {
        try {
            Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
            $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
            $dlg.Description = "選擇 Minecraft 遊戲資料夾"
            $dlg.ShowNewFolderButton = $true
            if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK -and $dlg.SelectedPath) {
                return $dlg.SelectedPath
            }
        } catch {}
    }
    while ($true) {
        $p = Read-Host "請輸入或貼上目標遊戲資料夾路徑（輸入 q 不儲存並離開）"
        if ($null -eq $p) { return $null }
        $p = $p.Trim().Trim('"')
        if ($p -eq "q" -or $p -eq "Q") { return $null }
        if ($p -ne "") { return $p }
        Write-Host "⚠️  路徑不可為空，請重新輸入或輸入 q 離開。" -ForegroundColor Yellow
    }
}

function Get-RelevanceScore {
    param([string]$Text)
    $t = $Text.ToLowerInvariant()
    $score = 0
    if ($t -like "*justintse257mtr*") { $score += 100 }
    if ($t -like "*mtr*") { $score += 40 }
    if ($t -like "*1.19.4*") { $score += 30 }
    if ($t -like "*fabric*") { $score += 20 }
    return $score
}

function Get-AllLauncherProfiles {
    param([string]$ProfPath, [string]$PrismRoot)
    $list = @()

    if (Test-Path -LiteralPath $ProfPath) {
        try {
            $data = [System.IO.File]::ReadAllText($ProfPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
            if ($data -and $data.profiles) {
                foreach ($prop in $data.profiles.PSObject.Properties) {
                    if ($prop.Value -and ($prop.Value -is [PSCustomObject])) {
                        $pName = if ($prop.Value.name) { [string]$prop.Value.name } else { [string]$prop.Name }
                        $pVer = if ($prop.Value.lastVersionId) { [string]$prop.Value.lastVersionId } else { "未設定" }
                        $pDir = if ($prop.Value.gameDir) { [string]$prop.Value.gameDir } else { "" }
                        $list += [PSCustomObject]@{
                            Kind    = "official"
                            Key     = [string]$prop.Name
                            Name    = $pName
                            Version = $pVer
                            GameDir = $pDir
                            Group   = ""
                            Score   = (Get-RelevanceScore "$($prop.Name) $pName $pVer $pDir")
                        }
                    }
                }
            }
        } catch {}
    }

    if ($PrismRoot -and (Test-Path -LiteralPath $PrismRoot)) {
        $groupMap = @{}
        $groupsFile = Join-Path $PrismRoot "instgroups.json"
        if (Test-Path -LiteralPath $groupsFile) {
            try {
                $gdata = [System.IO.File]::ReadAllText($groupsFile, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
                if ($gdata -and $gdata.groups) {
                    foreach ($gp in $gdata.groups.PSObject.Properties) {
                        if ($gp.Value -and $gp.Value.instances) {
                            foreach ($instId in $gp.Value.instances) {
                                $groupMap[[string]$instId] = [string]$gp.Name
                            }
                        }
                    }
                }
            } catch {}
        }

        foreach ($dir in (Get-ChildItem -LiteralPath $PrismRoot -Directory -ErrorAction SilentlyContinue)) {
            $cfgPath = Join-Path $dir.FullName "instance.cfg"
            if (-not (Test-Path -LiteralPath $cfgPath)) { continue }
            $name = $dir.Name
            foreach ($line in (Get-Content -LiteralPath $cfgPath -Encoding UTF8 -ErrorAction SilentlyContinue)) {
                if ($line -like "name=*") { $name = $line.Substring(5).Trim(); break }
            }
            $mcVer = ""; $fabVer = ""
            $mmcPath = Join-Path $dir.FullName "mmc-pack.json"
            if (Test-Path -LiteralPath $mmcPath) {
                try {
                    $mdata = [System.IO.File]::ReadAllText($mmcPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
                    foreach ($c in $mdata.components) {
                        if ($c.uid -eq "net.minecraft") { $mcVer = [string]$c.version }
                        elseif ($c.uid -eq "net.fabricmc.fabric-loader") { $fabVer = [string]$c.version }
                    }
                } catch {}
            }
            $verLabel = if ($mcVer) { "MC $mcVer" } else { "未知版本" }
            if ($fabVer) { $verLabel += " / Fabric $fabVer" }
            $grp = if ($groupMap.ContainsKey($dir.Name)) { $groupMap[$dir.Name] } else { "" }
            $dotMc = Join-Path $dir.FullName ".minecraft"
            $plainMc = Join-Path $dir.FullName "minecraft"
            $gdir = if ((Test-Path -LiteralPath $plainMc) -and (-not (Test-Path -LiteralPath $dotMc))) { $plainMc } else { $dotMc }
            $list += [PSCustomObject]@{
                Kind    = "prism"
                Key     = $dir.FullName
                Name    = $name
                Version = $verLabel
                GameDir = $gdir
                Group   = $grp
                Score   = (Get-RelevanceScore "$($dir.Name) $name $grp $verLabel")
            }
        }
    }

    return @($list | Sort-Object @{ Expression = { -$_.Score } }, Name, Key)
}

function Copy-InheritedConfigs {
    param([string]$SourceMcDir, [string]$TargetDir)
    foreach ($CfgFile in @("options.txt", "servers.dat")) {
        $SrcCfg = Join-Path $SourceMcDir $CfgFile
        $DstCfg = Join-Path $TargetDir $CfgFile
        if ((Test-Path -LiteralPath $SrcCfg -PathType Leaf) -and (-not (Test-Path -LiteralPath $DstCfg))) {
            Copy-Item -LiteralPath $SrcCfg -Destination $DstCfg
            Write-Host "✅ 已從原 .minecraft 目錄繼承 $CfgFile（按鍵設定／伺服器列表）" -ForegroundColor Green
        }
    }
}

function Set-JavaArgsRamAndAgent {
    param([string]$CurrentArgs, [string]$RamVal)
    $cur = if ($CurrentArgs) { $CurrentArgs.Trim() } else { "" }
    if ($cur -match '(?:^|\s)-Xmx\S+') {
        $cur = ($cur -replace '(?:^|\s)-Xmx\S+', " -Xmx$RamVal").Trim()
    } else {
        $cur = "$cur -Xmx$RamVal".Trim()
    }
    if ($cur -notmatch '(?:^|\s)-javaagent:(?:"unsup\.jar"|unsup\.jar)(?:\s|$)') {
        $cur = "-javaagent:unsup.jar $cur".Trim()
    }
    return $cur
}

$McDir = Join-Path $env:APPDATA ".minecraft"
$InstDir = Join-Path (Join-Path $McDir "instances") "JustinTse257MTR"
$StateFile = Join-Path $InstDir "last_target.txt"
$MetaFile = Join-Path $InstDir "last_target_meta.json"
$ManagerPs1 = Join-Path $InstDir "manager.ps1"
$PackUrl = "https://justintse257.github.io/JustinTse257MTR/pack.toml"
$MinFabricVer = "0.18.4"
$DefaultFabricId = "fabric-loader-$MinFabricVer-1.19.4"
$ProfPath = Join-Path $McDir "launcher_profiles.json"
$PrismRoot = if ($env:JTMTR_TEST_PRISM_DIR) { $env:JTMTR_TEST_PRISM_DIR } else { Join-Path $env:APPDATA "PrismLauncher\instances" }

$Specs = Get-HardwareSpecs
Write-Host "=== JustinTse257MTR 安裝程式 (Windows) ===" -ForegroundColor Cyan
Write-Host "  CPU: $($Specs.CpuName)"
Write-Host "  GPU: $($Specs.GpuName) ($($Specs.GpuLabel))"
if ($Specs.RamGb -gt 0) {
    Write-Host "  RAM: $($Specs.RamGb) GB (建議分配: $($Specs.RecRam)，安全上限: $($Specs.MaxSafeGb)G)"
} else {
    Write-Host "  RAM: 未能偵測 (建議分配: $($Specs.RecRam))"
}
if ($Specs.LowWarn) {
    Write-Host "⚠️  提示：偵測到系統記憶體低於 8 GB，遊玩 MTR 大型地圖時可能較易疾機（已建議 $($Specs.RecRam)）。" -ForegroundColor Yellow
}
Write-Host ""
Write-Host "⚠️  提醒：建議先完全關閉 Minecraft 啟動器，再執行本安裝程式。" -ForegroundColor Yellow
Write-Host ""

# 偵測 Fabric Loader
$VersionsDir = Join-Path $McDir "versions"
$FabricVer = $DefaultFabricId
$FabricWarn = $null
if (Test-Path -LiteralPath $VersionsDir) {
    $BestDir = $null; $BestVer = $null
    foreach ($dir in (Get-ChildItem -LiteralPath $VersionsDir -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -like "fabric-loader-*-1.19.4" })) {
        if ($dir.Name -match '^fabric-loader-(.+)-1\.19\.4$') {
            $ver = $Matches[1]
            if (-not $BestVer -or (Compare-SemVer $ver $BestVer) -gt 0) { $BestVer = $ver; $BestDir = $dir.Name }
        }
    }
    if ($BestDir) {
        $FabricVer = $BestDir
        if ((Compare-SemVer $BestVer $MinFabricVer) -lt 0) {
            $FabricWarn = "偵測到已安裝嘅 Fabric Loader 版本為 $BestVer，低於本伺服器要求嘅 ≥ $MinFabricVer。"
        }
    } else {
        $FabricWarn = "未偵測到 Minecraft 1.19.4 嘅 Fabric Loader（需要 ≥ $MinFabricVer）。"
    }
} else {
    $FabricWarn = "未偵測到 Minecraft 1.19.4 嘅 Fabric Loader（需要 ≥ $MinFabricVer）。"
}

# 步驟 1：互動選擇設定檔（官方 + Prism 連分類 + 防洗版 + q 退出）
$AllProfiles = Get-AllLauncherProfiles -ProfPath $ProfPath -PrismRoot $PrismRoot
$SelKind = "standalone"
$SelKey = "JustinTse257MTR"
$SelName = "JustinTse257MTR"
$SelDir = $InstDir

if ($AllProfiles.Count -gt 0) {
    $showAll = $false
    $filterKw = ""
    while ($true) {
        $visible = @($AllProfiles | Where-Object {
            if (-not $filterKw) { return $true }
            $hay = "$($_.Name) $($_.Group) $($_.Version) $($_.Kind)".ToLowerInvariant()
            return $hay.Contains($filterKw.ToLowerInvariant())
        })
        $limit = if ((-not $showAll) -and $visible.Count -gt 8) { 8 } else { $visible.Count }

        Write-Host ""
        if ($filterKw) {
            Write-Host "已篩選關鍵字「$filterKw」（符合 $($visible.Count) / $($AllProfiles.Count) 個設定檔）：" -ForegroundColor Cyan
        } else {
            Write-Host "偵測到 $($AllProfiles.Count) 個啟動器設定檔（已將 1.19.4 / Fabric / MTR 相關置頂）：" -ForegroundColor Cyan
        }
        Write-Host "  [0] 建立全新獨立安裝檔 JustinTse257MTR（推薦，直接按 Enter 預設）" -ForegroundColor Green
        for ($i = 0; $i -lt $limit; $i++) {
            $e = $visible[$i]
            $tag = if ($e.Kind -eq "prism") { if ($e.Group) { "[Prism / $($e.Group)]" } else { "[Prism]" } } else { "[官方]" }
            Write-Host ("  [{0}] {1} {2} ({3})" -f ($i + 1), $tag, $e.Name, $e.Version)
        }
        if ($limit -lt $visible.Count) {
            Write-Host "  --- 其餘 $($visible.Count - $limit) 個設定檔已折疊 ---" -ForegroundColor DarkGray
            Write-Host "  [a] 顯示全部 $($visible.Count) 個設定檔"
        }
        Write-Host "  [s] 輸入關鍵字篩選設定檔"
        Write-Host "  [m] 手動選擇其他遊戲資料夾"
        Write-Host "  [q] 不儲存並離開"
        Write-Host ""

        if (-not (Test-IsInteractive)) {
            Write-Host "ℹ️  偵測到非互動環境，自動採用預設選項 [0]。" -ForegroundColor Yellow
            break
        }

        $raw = Read-Host "請輸入編號 [0-$limit，Enter 預設 0，a/s/m/q]"
        if ($null -eq $raw) { break }
        $tr = $raw.Trim()
        if ($tr -eq "q" -or $tr -eq "Q") {
            Write-Host "ℹ️  已取消安裝，未改動或寫入任何檔案。" -ForegroundColor Yellow
            exit 0
        }
        if ($tr -eq "" -or $tr -eq "0") { break }
        if ($tr -eq "a" -or $tr -eq "A") { $showAll = $true; continue }
        if ($tr -eq "s" -or $tr -eq "S") {
            $kw = Read-Host "請輸入篩選關鍵字（留空清除篩選，q 離開）"
            if ($kw -eq "q" -or $kw -eq "Q") {
                Write-Host "ℹ️  已取消安裝，未改動或寫入任何檔案。" -ForegroundColor Yellow
                exit 0
            }
            $filterKw = if ($kw) { $kw.Trim() } else { "" }
            $showAll = $false
            continue
        }
        if ($tr -eq "m" -or $tr -eq "M") {
            $picked = Select-FolderInteractive
            if (-not $picked) {
                Write-Host "ℹ️  已取消安裝，未改動或寫入任何檔案。" -ForegroundColor Yellow
                exit 0
            }
            $SelKind = "manual"; $SelKey = "manual"; $SelName = Split-Path -Leaf $picked; $SelDir = $picked
            break
        }
        if ($tr -match '^\d+$') {
            $num = [int]$tr
            if ($num -ge 1 -and $num -le $limit) {
                $e = $visible[$num - 1]
                $SelKind = $e.Kind; $SelKey = $e.Key; $SelName = $e.Name
                $SelDir = if ($e.Kind -eq "official" -and [string]::IsNullOrWhiteSpace($e.GameDir)) { $McDir } else { $e.GameDir }
                break
            }
        }
        Write-Host "⚠️  輸入無效「$tr」，請輸入 0–$limit、a、s、m 或 q 離開。" -ForegroundColor Yellow
    }
}

# 步驟 2：互動選擇記憶體 (RAM)
$SelectedRam = Select-RamInteractive -Specs $Specs
if (-not $SelectedRam) {
    Write-Host "ℹ️  已取消安裝，未改動或寫入任何檔案。" -ForegroundColor Yellow
    exit 0
}

# === 全部確認完成，開始下載與寫入 ===
New-Item -ItemType Directory -Force -Path $InstDir | Out-Null

Write-Host ""
Write-Host "正在查詢並下載最新 unsup 自動更新器..."
$Headers = @{ "User-Agent" = "JustinTse257MTR-Installer/1.0" }
$Versions = Invoke-RestMethod -Uri "https://api.modrinth.com/v2/project/unsup/version" -Headers $Headers
$UnsupUrl = $null
foreach ($v in $Versions) {
    $primaryJar = $v.files | Where-Object { $_.primary -and $_.url -like "*.jar" } | Select-Object -First 1
    if ($primaryJar) { $UnsupUrl = $primaryJar.url; break }
    $anyJar = $v.files | Where-Object { $_.url -like "*.jar" } | Select-Object -First 1
    if ($anyJar) { $UnsupUrl = $anyJar.url; break }
}
if (-not $UnsupUrl) { throw "無法從 Modrinth 取得 unsup.jar 下載網址。" }

$UnsupJarPath = Join-Path $InstDir "unsup.jar"
$TmpJarPath = Join-Path $InstDir ".unsup.jar.tmp"
Invoke-WebRequest -Uri $UnsupUrl -OutFile $TmpJarPath -Headers $Headers -UseBasicParsing
if (-not (Test-Path -LiteralPath $TmpJarPath) -or ((Get-Item -LiteralPath $TmpJarPath).Length -le 0)) {
    Remove-Item -LiteralPath $TmpJarPath -Force -ErrorAction SilentlyContinue
    throw "下載 unsup.jar 失敗（檔案為空）。"
}
Move-Item -LiteralPath $TmpJarPath -Destination $UnsupJarPath -Force

$UnsupIniContent = (@(
    "version=1"
    "source_format=packwiz"
    "source=$PackUrl"
    "preset=minecraft"
    "behavior=auto"
) -join "`n") + "`n"
Write-Utf8NoBom -Path (Join-Path $InstDir "unsup.ini") -Content $UnsupIniContent

New-Item -ItemType Directory -Force -Path $SelDir | Out-Null
$SrcFull = [System.IO.Path]::GetFullPath($InstDir).TrimEnd('\')
$DstFull = [System.IO.Path]::GetFullPath($SelDir).TrimEnd('\')
if (-not $SrcFull.Equals($DstFull, [System.StringComparison]::OrdinalIgnoreCase)) {
    Copy-Item -LiteralPath (Join-Path $InstDir "unsup.jar") -Destination (Join-Path $SelDir "unsup.jar") -Force
    Copy-Item -LiteralPath (Join-Path $InstDir "unsup.ini") -Destination (Join-Path $SelDir "unsup.ini") -Force
}

if ($SelKind -eq "standalone") {
    Copy-InheritedConfigs -SourceMcDir $McDir -TargetDir $InstDir
    if (Test-Path -LiteralPath $ProfPath) {
        $BakPath = if (Test-Path -LiteralPath "$ProfPath.bak") { "$ProfPath.bak.$(Get-Date -Format 'yyyyMMddHHmmss')" } else { "$ProfPath.bak" }
        Copy-Item -LiteralPath $ProfPath -Destination $BakPath -Force
        $Data = [System.IO.File]::ReadAllText($ProfPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
        if (-not ($Data.PSObject.Properties.Name -contains "profiles") -or -not $Data.profiles) {
            $Data | Add-Member -NotePropertyName "profiles" -NotePropertyValue ([PSCustomObject]@{}) -Force
        }
        $Now = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.000Z")
        $Created = if (($Data.profiles.PSObject.Properties.Name -contains "JustinTse257MTR") -and $Data.profiles.JustinTse257MTR.created) { $Data.profiles.JustinTse257MTR.created } else { $Now }
        $NewProfile = [PSCustomObject]@{
            name          = "JustinTse257MTR"
            type          = "custom"
            created       = $Created
            lastUsed      = $Now
            icon          = "Rail"
            lastVersionId = $FabricVer
            gameDir       = $InstDir
            javaArgs      = "-javaagent:unsup.jar -Xmx$SelectedRam"
        }
        $Data.profiles | Add-Member -NotePropertyName "JustinTse257MTR" -NotePropertyValue $NewProfile -Force
        Write-Utf8NoBom -Path $ProfPath -Content (($Data | ConvertTo-Json -Depth 20) + "`n")
        Write-Host "✅ 官方啟動器已新增／更新獨立安裝檔 JustinTse257MTR ($FabricVer，-Xmx$SelectedRam)" -ForegroundColor Green
    }
} elseif ($SelKind -eq "official") {
    $BakPath = if (Test-Path -LiteralPath "$ProfPath.bak") { "$ProfPath.bak.$(Get-Date -Format 'yyyyMMddHHmmss')" } else { "$ProfPath.bak" }
    Copy-Item -LiteralPath $ProfPath -Destination $BakPath -Force
    $Data = [System.IO.File]::ReadAllText($ProfPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
    $TargetProf = $Data.profiles.PSObject.Properties[$SelKey].Value
    $NewArgs = Set-JavaArgsRamAndAgent -CurrentArgs ([string]$TargetProf.javaArgs) -RamVal $SelectedRam
    $TargetProf | Add-Member -NotePropertyName "javaArgs" -NotePropertyValue $NewArgs -Force
    Write-Utf8NoBom -Path $ProfPath -Content (($Data | ConvertTo-Json -Depth 20) + "`n")
    Write-Host "✅ 已更新官方啟動器安裝檔「$SelName」（$NewArgs）" -ForegroundColor Green
} elseif ($SelKind -eq "prism") {
    $CfgPath = Join-Path $SelKey "instance.cfg"
    if (-not (Test-Path -LiteralPath "$CfgPath.bak")) { Copy-Item -LiteralPath $CfgPath -Destination "$CfgPath.bak" -Force }
    $lines = Get-Content -LiteralPath $CfgPath -Encoding UTF8
    $out = @(); $hasOv = $false; $hasJvm = $false
    foreach ($ln in $lines) {
        if ($ln -like "OverrideJavaArgs=*") { $out += "OverrideJavaArgs=true"; $hasOv = $true }
        elseif ($ln -like "JvmArgs=*") {
            $newJvm = Set-JavaArgsRamAndAgent -CurrentArgs $ln.Substring(8) -RamVal $SelectedRam
            $out += "JvmArgs=$newJvm"; $hasJvm = $true
        } else { $out += $ln }
    }
    if (-not $hasOv) { $out += "OverrideJavaArgs=true" }
    if (-not $hasJvm) { $out += "JvmArgs=-javaagent:unsup.jar -Xmx$SelectedRam" }
    Write-Utf8NoBom -Path $CfgPath -Content (($out -join "`n") + "`n")
    Write-Host "✅ 已更新 Prism Launcher 實例「$SelName」（-javaagent:unsup.jar -Xmx$SelectedRam）" -ForegroundColor Green
}

Write-Utf8NoBom -Path $StateFile -Content ($DstFull + "`r`n")
$MetaObj = [PSCustomObject]@{ kind = $SelKind; key = $SelKey; name = $SelName; targetDir = $DstFull; ram = $SelectedRam }
Write-Utf8NoBom -Path $MetaFile -Content (($MetaObj | ConvertTo-Json -Depth 5) + "`n")

if ($FabricWarn) {
    Write-Host ""
    Write-Host "⚠️  $FabricWarn" -ForegroundColor Yellow
    Write-Host "   👉 https://fabricmc.net/use/installer/" -ForegroundColor Cyan
}

# 安裝管理器核心腳本至 $InstDir\manager.ps1
$ManagerTemplate = @'
$ErrorActionPreference = "Stop"
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$McDir = Join-Path $env:APPDATA ".minecraft"
$DefaultInstDir = Join-Path (Join-Path $McDir "instances") "JustinTse257MTR"
$StateFile = Join-Path $DefaultInstDir "last_target.txt"
$MetaFile = Join-Path $DefaultInstDir "last_target_meta.json"
$ProfPath = Join-Path $McDir "launcher_profiles.json"

function Find-JavaExe {
    if ($env:JAVA_HOME) {
        $cand = Join-Path $env:JAVA_HOME "bin\java.exe"
        if (Test-Path -LiteralPath $cand) { return $cand }
    }
    $cmd = Get-Command java -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $roots = @(
        "$env:LOCALAPPDATA\Packages\Microsoft.4297127D64EC6_8wekyb3d8bbwe\LocalCache\Local\runtime",
        "${env:ProgramFiles(x86)}\Minecraft Launcher\runtime",
        "$env:ProgramFiles\Minecraft Launcher\runtime",
        "$env:APPDATA\.minecraft\runtime",
        "$env:APPDATA\.tlauncher\jvms",
        "$env:APPDATA\PrismLauncher\java",
        "$env:ProgramFiles\Eclipse Adoptium",
        "$env:ProgramFiles\Java"
    )
    foreach ($r in $roots) {
        if ($r -and (Test-Path -LiteralPath $r)) {
            $found = Get-ChildItem -LiteralPath $r -Recurse -Filter "java.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($found) { return $found.FullName }
        }
    }
    return $null
}

function Get-CurrentTarget {
    if (Test-Path -LiteralPath $StateFile) {
        $t = (Get-Content -LiteralPath $StateFile -Encoding UTF8 -ErrorAction SilentlyContinue | Select-Object -First 1)
        if ($t -and $t.Trim()) { return $t.Trim() }
    }
    return $DefaultInstDir
}

function Invoke-PackSync {
    param([string]$TargetDir, [bool]$ResetOptional = $false)
    New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null
    $srcFull = [System.IO.Path]::GetFullPath($DefaultInstDir).TrimEnd('\')
    $dstFull = [System.IO.Path]::GetFullPath($TargetDir).TrimEnd('\')
    if (-not $srcFull.Equals($dstFull, [System.StringComparison]::OrdinalIgnoreCase)) {
        Copy-Item -LiteralPath (Join-Path $DefaultInstDir "unsup.jar") -Destination (Join-Path $TargetDir "unsup.jar") -Force
        Copy-Item -LiteralPath (Join-Path $DefaultInstDir "unsup.ini") -Destination (Join-Path $TargetDir "unsup.ini") -Force
    }
    if ($ResetOptional) {
        $stateJson = Join-Path $TargetDir ".unsup-state.json"
        if (Test-Path -LiteralPath $stateJson) {
            Copy-Item -LiteralPath $stateJson -Destination "$stateJson.bak" -Force
            Remove-Item -LiteralPath $stateJson -Force
            Write-Host "✅ 已安全重設可選模組勾選紀錄（.unsup-state.json），完整保留存檔與按鍵設定。" -ForegroundColor Green
        } else {
            Write-Host "ℹ️  尚未有可選模組紀錄，將直接啟動 unsup 選擇視窗。" -ForegroundColor Cyan
        }
    }
    $javaExe = Find-JavaExe
    if (-not $javaExe) {
        Write-Host "❌ 找不到可用的 Java Runtime（建議 Java 17）：https://adoptium.net/" -ForegroundColor Red
        return
    }
    Write-Host "使用 Java：$javaExe"
    Write-Host "目標目錄：$dstFull"
    Push-Location $dstFull
    try {
        & $javaExe -jar "unsup.jar" client
        if ($LASTEXITCODE -eq 0) {
            [System.IO.File]::WriteAllText($StateFile, $dstFull + "`r`n", $Utf8NoBom)
            Write-Host "✅ 同步完成！" -ForegroundColor Green
        } else {
            Write-Host "❌ 同步發生錯誤（錯誤碼 $LASTEXITCODE）。" -ForegroundColor Red
        }
    } finally {
        Pop-Location
    }
}

function Invoke-AdjustRam {
    $ramGb = 16; $maxSafe = 13; $recGb = 6
    try {
        $cs = Get-CimInstance Win32_ComputerSystem | Select-Object -First 1
        if ($cs.TotalPhysicalMemory) { $ramGb = [int][Math]::Round([double]$cs.TotalPhysicalMemory / 1GB) }
        $gpus = (Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name }) -join " "
        $isDed = $gpus.ToLowerInvariant() -match 'nvidia|geforce|rtx|gtx|radeon rx|radeon pro'
        $maxSafe = [int][Math]::Min(16, [Math]::Max(2, (if ($isDed) { $ramGb - 2 } else { $ramGb - 3 })))
        $recGb = if ($ramGb -eq 8 -and -not $isDed) { 3 } else { [int][Math]::Min($maxSafe, [Math]::Min(8, [Math]::Max(3, [Math]::Round($ramGb * 0.4)))) }
    } catch {}

    Write-Host ""
    Write-Host "請輸入新的遊戲記憶體大小（Enter 採用建議 ${recGb}G；支援如 5、5G、4096；範圍 2G–${maxSafe}G；輸入 q 不儲存離開）：" -ForegroundColor Cyan
    $ramVal = $null
    while ($true) {
        $ans = Read-Host ">"
        if ($null -eq $ans) { return }
        $tr = $ans.Trim()
        if ($tr -eq "q" -or $tr -eq "Q") { Write-Host "ℹ️  已取消，未修改任何設定。"; return }
        if ($tr -eq "") { $ramVal = "${recGb}G"; break }
        $u = ($tr -replace '\s+', '').ToUpperInvariant()
        if ($u -match '^(\d+)M$' -and [int]$Matches[1] -ge 2048 -and [int]$Matches[1] -le ($maxSafe * 1024)) { $ramVal = "$($Matches[1])M"; break }
        if ($u -match '^(\d+)G?$') {
            $n = [int]$Matches[1]
            if ($n -gt 64 -and $n -ge 2048 -and $n -le ($maxSafe * 1024)) { $ramVal = "${n}M"; break }
            if ($n -ge 2 -and $n -le $maxSafe) { $ramVal = "${n}G"; break }
        }
        Write-Host "⚠️  數值無效或超出安全範圍（2G–${maxSafe}G），請重試或輸入 q 離開。" -ForegroundColor Yellow
    }

    $meta = if (Test-Path -LiteralPath $MetaFile) { [System.IO.File]::ReadAllText($MetaFile, [System.Text.Encoding]::UTF8) | ConvertFrom-Json } else { [PSCustomObject]@{ kind = "standalone"; key = "JustinTse257MTR" } }
    if (($meta.kind -eq "standalone" -or $meta.kind -eq "official") -and (Test-Path -LiteralPath $ProfPath)) {
        $data = [System.IO.File]::ReadAllText($ProfPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
        $prof = $data.profiles.PSObject.Properties[$meta.key].Value
        if ($prof) {
            $cur = ([string]$prof.javaArgs).Trim()
            $cur = if ($cur -match '(?:^|\s)-Xmx\S+') { ($cur -replace '(?:^|\s)-Xmx\S+', " -Xmx$ramVal").Trim() } else { "$cur -Xmx$ramVal".Trim() }
            if ($cur -notmatch '-javaagent:') { $cur = "-javaagent:unsup.jar $cur".Trim() }
            $prof | Add-Member -NotePropertyName "javaArgs" -NotePropertyValue $cur -Force
            [System.IO.File]::WriteAllText($ProfPath, ($data | ConvertTo-Json -Depth 20) + "`n", $Utf8NoBom)
            Write-Host "✅ 已更新官方啟動器記憶體為 -Xmx$ramVal" -ForegroundColor Green
        }
    } elseif ($meta.kind -eq "prism") {
        $cfg = Join-Path $meta.key "instance.cfg"
        if (Test-Path -LiteralPath $cfg) {
            $lines = Get-Content -LiteralPath $cfg -Encoding UTF8
            $out = @(); $hasJvm = $false
            foreach ($ln in $lines) {
                if ($ln -like "JvmArgs=*") {
                    $cur = $ln.Substring(8).Trim()
                    $cur = if ($cur -match '(?:^|\s)-Xmx\S+') { ($cur -replace '(?:^|\s)-Xmx\S+', " -Xmx$ramVal").Trim() } else { "$cur -Xmx$ramVal".Trim() }
                    $out += "JvmArgs=$cur"; $hasJvm = $true
                } else { $out += $ln }
            }
            if (-not $hasJvm) { $out += "JvmArgs=-javaagent:unsup.jar -Xmx$ramVal" }
            [System.IO.File]::WriteAllText($cfg, ($out -join "`n") + "`n", $Utf8NoBom)
            Write-Host "✅ 已更新 Prism 實例記憶體為 -Xmx$ramVal" -ForegroundColor Green
        }
    } else {
        Write-Host "ℹ️  目前為手動資料夾模式，請於你的啟動器設定 -Xmx$ramVal。"
    }
}

$curTarget = Get-CurrentTarget
Write-Host "=== JustinTse257MTR 管理器 (Windows) ===" -ForegroundColor Cyan
Write-Host "目前目標資料夾：$curTarget"
Write-Host ""
Write-Host "  [1] 立即同步更新模組與資源包（預設，直接按 Enter）" -ForegroundColor Green
Write-Host "  [2] 重新選擇可選模組（安全重設勾選紀錄，保留存檔與按鍵）"
Write-Host "  [3] 調整遊戲記憶體 (RAM)"
Write-Host "  [4] 切換或新增啟動器設定檔"
Write-Host "  [q] 不儲存並離開"
Write-Host ""

while ($true) {
    $ch = Read-Host "請選擇操作 [1-4，Enter 預設 1，q 離開]"
    if ($null -eq $ch) { break }
    $tr = $ch.Trim()
    if ($tr -eq "q" -or $tr -eq "Q") { Write-Host "ℹ️  已安全離開。"; break }
    if ($tr -eq "" -or $tr -eq "1") { Invoke-PackSync -TargetDir $curTarget -ResetOptional $false; break }
    if ($tr -eq "2") { Invoke-PackSync -TargetDir $curTarget -ResetOptional $true; break }
    if ($tr -eq "3") { Invoke-AdjustRam; break }
    if ($tr -eq "4") { irm https://justintse257.github.io/JustinTse257MTR/install-win.ps1 | iex; break }
    Write-Host "⚠️  無效選項「$tr」，請輸入 1、2、3、4 或 q 離開。" -ForegroundColor Yellow
}
'@
Write-Utf8NoBom -Path $ManagerPs1 -Content (($ManagerTemplate -replace "`r?`n", "`r`n") + "`r`n")

# 建立桌面捷徑：JustinTse257MTR 管理器.bat
$DesktopDir = [Environment]::GetFolderPath("Desktop")
if (-not $DesktopDir) { $DesktopDir = Join-Path $env:USERPROFILE "Desktop" }
if (-not (Test-Path -LiteralPath $DesktopDir)) { New-Item -ItemType Directory -Force -Path $DesktopDir | Out-Null }
$DesktopBat = Join-Path $DesktopDir "JustinTse257MTR 管理器.bat"

$BatContent = @"
@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "$ManagerPs1"
pause
"@
$BatContent = ($BatContent -replace "`r?`n", "`r`n") + "`r`n"
Write-Utf8NoBom -Path $DesktopBat -Content $BatContent

Write-Host ""
Write-Host "✅ 全部設定完成！" -ForegroundColor Green
Write-Host "   - 目標遊戲目錄：$DstFull"
Write-Host "   - 記憶體配置：-Xmx$SelectedRam"
Write-Host "   - 桌面管理器：雙擊桌面「JustinTse257MTR 管理器.bat」即可同步更新、重選可選模組、調整 RAM 或切換設定檔。"

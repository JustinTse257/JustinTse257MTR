#Requires -Version 5.1

$ErrorActionPreference = "Stop"

# Ensure UTF-8 I/O on Windows PowerShell 5.1 without mojibake
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$Utf8Bom = New-Object System.Text.UTF8Encoding($true)
try {
    [Console]::InputEncoding = $Utf8NoBom
    [Console]::OutputEncoding = $Utf8NoBom
    $OutputEncoding = $Utf8NoBom
} catch {
    $null = $_
}

try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]::Tls13
} catch {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
}

$ScriptVersion = "2027.01.02-1"
$MANAGER_VERSION = "2027.01.02-1"
$UpdateManagerOnly = ($env:JTMTR_UPDATE_MANAGER_ONLY -eq "1")
$SkipUpdatePrompt = ($env:JTMTR_SKIP_UPDATE_PROMPT -eq "1")
$MirrorPrimary = if ($env:JTMTR_MIRROR_PRIMARY) { $env:JTMTR_MIRROR_PRIMARY } else { "https://justintse257mtr-server-web.jt257.is-a.dev/mirror/raw" }
$MirrorBackup = if ($env:JTMTR_MIRROR_BACKUP) { $env:JTMTR_MIRROR_BACKUP } else { "https://justintse257mtr-server-web.pages.dev/mirror/raw" }
$ReportPrimary = if ($env:JTMTR_REPORT_PRIMARY) { $env:JTMTR_REPORT_PRIMARY } else { "https://justintse257mtr-server-web.jt257.is-a.dev/api/installer-report" }
$ReportBackup = if ($env:JTMTR_REPORT_BACKUP) { $env:JTMTR_REPORT_BACKUP } else { "https://justintse257mtr-server-web.pages.dev/api/installer-report" }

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

function Write-Utf8Bom {
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [Parameter(Mandatory = $true)][string]$Content
    )
    $parent = Split-Path -Parent $Path
    if ($parent -and -not (Test-Path -LiteralPath $parent)) {
        New-Item -ItemType Directory -Force -Path $parent | Out-Null
    }
    $tmpPath = "$Path.tmp.$PID"
    [System.IO.File]::WriteAllText($tmpPath, $Content, $Utf8Bom)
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

# === Dedicated Dual-Verification & Metadata Helpers ===
function Test-UnsupIniSourceValid {
    param([string]$IniPath)
    if (-not $IniPath -or -not (Test-Path -LiteralPath $IniPath -PathType Leaf)) { return $false }
    try {
        $lines = [System.IO.File]::ReadAllLines($IniPath, [System.Text.Encoding]::UTF8)
        $lastSource = ""
        foreach ($rawLine in $lines) {
            if ($null -eq $rawLine) { continue }
            $ln = $rawLine.TrimStart([char]0xFEFF).Replace("`r", "").Trim()
            if (-not $ln -or $ln.StartsWith("#") -or $ln.StartsWith(";")) { continue }
            if ($ln -match '^(?i)source\s*=\s*(.+)$') {
                $lastSource = $Matches[1].Trim().ToLowerInvariant()
            }
        }
        if (-not $lastSource) { return $false }
        if ($lastSource.Contains("justintse257/justintse257mtr")) { return $true }
        if ($lastSource.Contains("justintse257mtr-server-web.jt257.is-a.dev")) { return $true }
        if ($lastSource.Contains("justintse257mtr-server-web.pages.dev")) { return $true }
        return $false
    } catch {
        $null = $_
        return $false
    }
}

function Test-JtmtrInstallDir {
    param([string]$TargetDir)
    if (-not $TargetDir) { return $false }
    try {
        $jarPath = Join-Path $TargetDir "unsup.jar"
        $iniPath = Join-Path $TargetDir "unsup.ini"
        if (-not (Test-Path -LiteralPath $jarPath -PathType Leaf)) { return $false }
        return (Test-UnsupIniSourceValid -IniPath $iniPath)
    } catch {
        $null = $_
        return $false
    }
}

function Get-VerifiedExistingInstallMeta {
    param([string]$MetaPath)
    if (-not $MetaPath -or -not (Test-Path -LiteralPath $MetaPath -PathType Leaf)) { return $null }
    try {
        $metaObj = ([System.IO.File]::ReadAllText($MetaPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json)
        if (-not $metaObj) { return $null }
        $tDir = if ($metaObj.PSObject.Properties.Name -contains "targetDir") { [string]$metaObj.targetDir } else { "" }
        if (-not $tDir -or -not $tDir.Trim()) { return $null }
        $tDir = $tDir.Trim()
        if (-not (Test-JtmtrInstallDir -TargetDir $tDir)) { return $null }
        return $metaObj
    } catch {
        $null = $_
        return $null
    }
}

function Resolve-LauncherDisplayName {
    param(
        [string]$LauncherId,
        [string]$Kind,
        [string]$SavedName
    )
    $id = if ($LauncherId) { $LauncherId.Trim().ToLowerInvariant() } else { "" }
    $k = if ($Kind) { $Kind.Trim().ToLowerInvariant() } else { "" }
    $saved = if ($SavedName) { $SavedName.Trim() } else { "" }
    if ($saved) {
        if ($id -eq "official") {
            if ($saved -match 'MS Store') {
                return (Get-Text "官方 Minecraft 啟動器（標準 / MS Store）" "Official Minecraft Launcher (Standard / MS Store)")
            }
            return (Get-Text "官方 Minecraft 啟動器" "Official Minecraft Launcher")
        }
        return $saved
    }
    $lookup = if ($id) { $id } else { $k }
    switch ($lookup) {
        "official"   { return (Get-Text "官方 Minecraft 啟動器" "Official Minecraft Launcher") }
        "prism"      { return "Prism Launcher" }
        "multimc"    { return "MultiMC" }
        "polymc"     { return "PolyMC" }
        "freesm"     { return "Freesm Launcher" }
        "elyprism"   { return "ElyPrismLauncher" }
        "ultimmc"    { return "UltimMC" }
        "sklauncher" { return "SKlauncher" }
        "tlauncher"  { return "TLauncher" }
        "modrinth"   { return "Modrinth App" }
        "curseforge" { return "CurseForge App" }
        "atlauncher" { return "ATLauncher" }
        "gdlauncher" { return "GDLauncher" }
        "xmcl"       { return "XMCL" }
        "pollymc"    { return "PollyMC" }
        "fjord"      { return "Fjord Launcher" }
        "standalone" { return (Get-Text "獨立資料夾" "Standalone folder") }
        "manual"     { return (Get-Text "自選資料夾" "Custom folder") }
        default      { return $lookup }
    }
}

function Format-InstallLocation {
    param(
        [string]$Kind,
        [string]$Name,
        [string]$TargetDir,
        [string]$LauncherId,
        [string]$LauncherName,
        [string]$ConfigPath
    )
    $k = if ($Kind) { $Kind.Trim().ToLowerInvariant() } else { "" }
    $id = if ($LauncherId) { $LauncherId.Trim().ToLowerInvariant() } else { "" }
    $cfg = if ($ConfigPath) { $ConfigPath.Trim() } else { "" }
    $folderName = if ($TargetDir) { Split-Path -Leaf ($TargetDir.TrimEnd('\', '/')) } else { "" }
    if (-not $folderName) { $folderName = $TargetDir }
    $dispName = if ($Name -and $Name.Trim()) { $Name.Trim() } elseif ($k -eq "standalone") { "JustinTse257MTR" } else { $folderName }

    if ($k -eq "manual") {
        $fLabel = if ($folderName) { $folderName } else { $dispName }
        return (Get-Text "自選資料夾（未綁定啟動器）— $fLabel" "Custom folder (no launcher bound) — $fLabel")
    }
    if ($k -eq "standalone") {
        if ($id -eq "standalone" -or (-not $cfg)) {
            return (Get-Text "獨立資料夾 $dispName" "Standalone folder $dispName")
        }
        $lName = Resolve-LauncherDisplayName -LauncherId $id -Kind $k -SavedName $LauncherName
        if (-not $lName) {
            return (Get-Text "獨立資料夾 $dispName" "Standalone folder $dispName")
        }
        if ($dispName -eq "JustinTse257MTR") {
            return (Get-Text "獨立設定檔 JustinTse257MTR（$lName）" "Standalone profile JustinTse257MTR ($lName)")
        }
        return (Get-Text "獨立設定檔「$dispName」（$lName）" "Standalone profile `"$dispName`" ($lName)")
    }
    $lDisp = Resolve-LauncherDisplayName -LauncherId $id -Kind $k -SavedName $LauncherName
    if ($lDisp) {
        return "$lDisp — $dispName"
    }
    return $dispName
}

function Get-LiveLauncherProfileName {
    param(
        [string]$Kind,
        [string]$Key,
        [string]$ConfigPath
    )
    $k = if ($Kind) { $Kind.Trim().ToLowerInvariant() } else { "" }
    try {
        if ($k -in @("standalone", "official", "sklauncher", "tlauncher")) {
            if (-not $ConfigPath -or -not (Test-Path -LiteralPath $ConfigPath -PathType Leaf)) { return $null }
            $profKey = if ($Key) { $Key } elseif ($k -eq "standalone") { "JustinTse257MTR" } else { "" }
            if (-not $profKey) { return $null }
            $data = [System.IO.File]::ReadAllText($ConfigPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
            if ($data -and $data.profiles) {
                $prop = $data.profiles.PSObject.Properties[$profKey]
                if ($prop -and $prop.Value -and ($prop.Value.PSObject.Properties.Name -contains "name")) {
                    $nm = [string]$prop.Value.name
                    if ($nm -and $nm.Trim()) { return $nm.Trim() }
                }
            }
            return $null
        }
        if ($k -in @("prism", "multimc", "polymc", "freesm", "elyprism", "ultimmc")) {
            if (-not $Key) { return $null }
            $cfgFile = Join-Path $Key "instance.cfg"
            if (-not (Test-Path -LiteralPath $cfgFile -PathType Leaf)) { return $null }
            foreach ($ln in (Get-Content -LiteralPath $cfgFile -Encoding UTF8 -ErrorAction SilentlyContinue)) {
                if ($ln -like "name=*") {
                    $nm = $ln.Substring(5).Trim()
                    if ($nm) { return $nm }
                }
            }
        }
    } catch {
        $null = $_
    }
    return $null
}

function Format-ProfileDisplayName {
    param([string]$RawInput)
    if ($null -eq $RawInput) {
        return [PSCustomObject]@{ Value = "JustinTse257MTR"; Truncated = $false }
    }
    $cleaned = ([regex]::Replace($RawInput, '[\u0000-\u001F\u007F-\u009F]', '')).Trim()
    if (-not $cleaned) {
        return [PSCustomObject]@{ Value = "JustinTse257MTR"; Truncated = $false }
    }
    $truncated = $false
    if ($cleaned.Length -gt 40) {
        $cleaned = $cleaned.Substring(0, 40).TrimEnd()
        $truncated = $true
    }
    if (-not $cleaned) {
        return [PSCustomObject]@{ Value = "JustinTse257MTR"; Truncated = $false }
    }
    return [PSCustomObject]@{ Value = $cleaned; Truncated = $truncated }
}

# === Step 0: Minimal 4-line Language Selection ===
$Script:LangCode = "zh"
$Script:VerifiedExistingMeta = $null
function Select-LanguageStep0 {
    $existingMetaPath = ""
    if ($env:APPDATA) {
        $existingMetaPath = Join-Path (Join-Path (Join-Path (Join-Path $env:APPDATA ".minecraft") "instances") "JustinTse257MTR") "last_target_meta.json"
    }
    if ((-not $UpdateManagerOnly) -and (-not $SkipUpdatePrompt) -and (Test-IsInteractive)) {
        $Script:VerifiedExistingMeta = Get-VerifiedExistingInstallMeta -MetaPath $existingMetaPath
    }
    if ($env:JTMTR_LANG -eq "en" -or $env:JTMTR_LANG -eq "zh") {
        $Script:LangCode = $env:JTMTR_LANG
        return
    }
    if ($Script:VerifiedExistingMeta) {
        $savedLang = if ($Script:VerifiedExistingMeta.PSObject.Properties.Name -contains "lang") { [string]$Script:VerifiedExistingMeta.lang } else { "" }
        $Script:LangCode = if ($savedLang -eq "en") { "en" } else { "zh" }
        return
    }
    if ($UpdateManagerOnly -or $SkipUpdatePrompt) {
        try {
            if ($existingMetaPath -and (Test-Path -LiteralPath $existingMetaPath -PathType Leaf)) {
                $metaData = ([System.IO.File]::ReadAllText($existingMetaPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json)
                if ($metaData -and $metaData.lang -eq "en") {
                    $Script:LangCode = "en"
                    return
                }
            }
        } catch {
            $null = $_
        }
        $Script:LangCode = "zh"
        return
    }
    if (-not (Test-IsInteractive)) {
        $Script:LangCode = "zh"
        return
    }
    Write-Host "JustinTse257MTR Installer"
    Write-Host "[1] 繁體中文"
    Write-Host "[2] English"
    while ($true) {
        $raw = Read-Host "> [1/2, Enter=1]"
        if ($null -eq $raw) { $Script:LangCode = "zh"; return }
        $tr = $raw.Trim()
        if ($tr -eq "" -or $tr -eq "1") { $Script:LangCode = "zh"; return }
        if ($tr -eq "2") { $Script:LangCode = "en"; return }
    }
}

function Get-Text {
    param(
        [Parameter(Mandatory = $true)][string]$Zh,
        [Parameter(Mandatory = $true)][string]$En
    )
    if ($Script:LangCode -eq "en") { return $En }
    return $Zh
}

Select-LanguageStep0

# === Single-Instance Lock (Local\ .NET Mutex with AbandonedMutexException handling) ===
$Script:InstallerMutex = $null
$Script:MutexOwned = $false

function Lock-InstallerInstance {
    if ($env:JTMTR_SKIP_LOCK -eq "1") { return $true }
    try {
        $Script:InstallerMutex = New-Object System.Threading.Mutex($false, "Local\JustinTse257MTR_Installer_Mutex")
        try {
            $Script:MutexOwned = $Script:InstallerMutex.WaitOne(0, $false)
        } catch [System.Threading.AbandonedMutexException] {
            $Script:MutexOwned = $true
        }
        if (-not $Script:MutexOwned) {
            Write-Host (Get-Text "⚠️  偵測到另一個 JustinTse257MTR 安裝或管理視窗正在執行，請先關閉該視窗後再試。" "⚠️  Another JustinTse257MTR installer or manager window is already running. Please close it first.") -ForegroundColor Yellow
            return $false
        }
        return $true
    } catch {
        $null = $_
        return $true
    }
}

function Unlock-InstallerInstance {
    if ($Script:InstallerMutex) {
        if ($Script:MutexOwned) {
            try { $Script:InstallerMutex.ReleaseMutex() } catch { $null = $_ }
            $Script:MutexOwned = $false
        }
        try { $Script:InstallerMutex.Dispose() } catch { $null = $_ }
        $Script:InstallerMutex = $null
    }
}

if (-not (Lock-InstallerInstance)) {
    exit 1
}

try {

# === Sanitized Anonymous Diagnostic Reporter ===
function ConvertTo-SanitizedText {
    param([string]$InputText)
    if (-not $InputText) { return "" }
    $s = $InputText
    if ($env:USERPROFILE) { $s = $s.Replace($env:USERPROFILE, "<USERPROFILE>") }
    if ($env:APPDATA) { $s = $s.Replace($env:APPDATA, "<APPDATA>") }
    if ($env:LOCALAPPDATA) { $s = $s.Replace($env:LOCALAPPDATA, "<LOCALAPPDATA>") }
    if ($env:USERNAME) { $s = $s.Replace($env:USERNAME, "<USER>") }
    return $s
}

function Send-AnonymousReport {
    param(
        [Parameter(Mandatory = $true)][string]$Step,
        [Parameter(Mandatory = $true)][string]$ErrorCode,
        [Parameter(Mandatory = $true)][string]$Message,
        [string]$Launcher = "unknown",
        [string]$LogSnippet = ""
    )
    if (-not (Test-IsInteractive) -and $env:JTMTR_FORCE_REPORT -ne "1") { return }

    $cleanMsg = ConvertTo-SanitizedText -InputText $Message
    $cleanLog = ConvertTo-SanitizedText -InputText $LogSnippet
    if ($cleanMsg.Length -gt 500) { $cleanMsg = $cleanMsg.Substring(0, 500) }
    if ($cleanLog.Length -gt 600) { $cleanLog = $cleanLog.Substring(0, 600) }

    if (Test-IsInteractive) {
        Write-Host ""
        $prompt = Get-Text `
            "是否傳送匿名診斷回報協助改善安裝程式？只會包含：作業系統、失敗步驟、啟動器類型與精簡錯誤摘要（不含帳號、路徑或個人檔案）[Y/n]" `
            "Send an anonymous diagnostic report to help improve the installer? Includes only: OS, step, launcher type, and sanitized error summary (no account, paths, or personal files) [Y/n]"
        $ans = Read-Host $prompt
        if ($null -ne $ans -and $ans.Trim() -match '^(n|no)$') { return }
    }

    $payloadObj = [PSCustomObject]@{
        os            = "Windows"
        step          = $Step.Substring(0, [Math]::Min(80, $Step.Length))
        errorCode     = $ErrorCode.Substring(0, [Math]::Min(40, $ErrorCode.Length))
        message       = $cleanMsg
        scriptVersion = $ScriptVersion
        launcher      = $Launcher.Substring(0, [Math]::Min(60, $Launcher.Length))
        logSnippet    = $cleanLog
    }
    $jsonBody = $payloadObj | ConvertTo-Json -Compress
    $bodyBytes = $Utf8NoBom.GetBytes($jsonBody)

    foreach ($endpoint in @($ReportPrimary, $ReportBackup)) {
        try {
            Invoke-RestMethod -Uri $endpoint -Method Post -ContentType "application/json; charset=utf-8" -Body $bodyBytes -TimeoutSec 8 | Out-Null
            Write-Host (Get-Text "✅ 已傳送匿名診斷回報，感謝協助改善。" "✅ Anonymous diagnostic report sent. Thank you for helping improve the installer.") -ForegroundColor Green
            return
        } catch {
            $null = $_
        }
    }
    Write-Host (Get-Text "ℹ️  目前無法傳送診斷回報，已略過。" "ℹ️  Could not reach the diagnostic endpoint; skipped.") -ForegroundColor DarkGray
}

# === 28-Launcher Running Process Detection ===
function Get-RunningLauncher {
    if ($env:JTMTR_TEST_RUNNING_LAUNCHERS) {
        return @($env:JTMTR_TEST_RUNNING_LAUNCHERS -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    }
    $procText = ""
    try {
        $names = Get-Process -ErrorAction SilentlyContinue | ForEach-Object { $_.ProcessName }
        $procText = ($names -join "`n").ToLowerInvariant()
    } catch {
        $null = $_
    }
    try {
        $javaProcs = Get-CimInstance -ClassName Win32_Process -Filter "Name='java.exe' OR Name='javaw.exe'" -ErrorAction SilentlyContinue
        if ($javaProcs) {
            $cmdLines = ($javaProcs | ForEach-Object { $_.CommandLine }) -join "`n"
            $procText += "`n" + $cmdLines.ToLowerInvariant()
        }
    } catch {
        $null = $_
    }
    if (-not $procText) { return @() }

    $rules = @(
        @("Official Minecraft Launcher", '(^|\n)(minecraftlauncher|minecraft\.windows|minecraft)(\n|$)'),
        @("Prism Launcher", 'prismlauncher'),
        @("Freesm Launcher", 'freesmlauncher'),
        @("SKlauncher", 'sklauncher'),
        @("MultiMC", '(^|\n)multimc(\n|$)|multimc\.exe'),
        @("PolyMC", 'polymc'),
        @("ElyPrismLauncher", 'elyprismlauncher'),
        @("UltimMC", 'ultimmc'),
        @("TLauncher", 'tlauncher'),
        @("Modrinth App", 'modrinth app|theseus_gui|modrinthapp'),
        @("HMCL", 'hmcl'),
        @("PCL2-CE", 'pcl2[-_ ]?ce'),
        @("PCL2", 'plain craft launcher|(^|\n|\\)pcl2'),
        @("BakaXL", 'bakaxl'),
        @("ATLauncher", 'atlauncher'),
        @("CurseForge App", 'curseforge|overwolf'),
        @("GDLauncher", 'gdlauncher'),
        @("XMCL", 'x minecraft launcher|(^|\n|\\)xmcl'),
        @("Legacy Launcher", 'legacy-launcher|tlegacy|llaunch'),
        @("Fluent Launcher", 'fluentlauncher|fluent-launcher'),
        @("ColorMC", 'colormc'),
        @("PollyMC", 'pollymc'),
        @("Fjord Launcher", 'fjordlauncher'),
        @("FTB App", 'ftbapp|ftb-app'),
        @("Technic Launcher", 'techniclauncher|technic-launcher'),
        @("Crystal Launcher", 'crystal-launcher|crystallauncher'),
        @("CMCL", '(^|\n|\\)cmcl(\.exe|\.jar|\n|$)'),
        @("Shiginima Launcher", 'shiginima')
    )
    $found = @()
    foreach ($r in $rules) {
        if ($procText -match $r[1]) {
            $found += $r[0]
        }
    }
    return @($found)
}

function Wait-LaunchersClosed {
    while ($true) {
        $running = @(Get-RunningLauncher)
        if ($running.Count -eq 0) { return }
        $joined = $running -join ", "
        Write-Host ""
        Write-Host (Get-Text "⚠️  偵測到以下啟動器正在執行：$joined" "⚠️  Running launcher detected: $joined") -ForegroundColor Yellow
        if (-not (Test-IsInteractive)) {
            Write-Host (Get-Text "ℹ️  非互動環境，已略過運行中啟動器檢查。" "ℹ️  Non-interactive environment detected; skipping running launcher check.") -ForegroundColor DarkGray
            return
        }
        $ans = Read-Host (Get-Text "請先完全關閉上述啟動器，完成後按 Enter 重新檢查，或輸入 s 略過繼續" "Please close the launcher completely and press Enter to re-check, or type s to skip")
        if ($null -eq $ans) { return }
        $tr = $ans.Trim()
        if ($tr -eq "s" -or $tr -eq "S") { return }
        if ($tr -eq "q" -or $tr -eq "Q") {
            Write-Host (Get-Text "ℹ️  已取消安裝，未改動或寫入任何檔案。" "ℹ️  Installation cancelled. No files were changed.") -ForegroundColor Yellow
            exit 0
        }
    }
}

# === Hardware Specs & Primary Logical Screen Resolution ===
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

function Get-FlavorDialogGeom {
    $w = 0; $h = 0
    if ($env:JTMTR_TEST_SCREEN_GEOM -and ($env:JTMTR_TEST_SCREEN_GEOM -match '^(\d+)x(\d+)$')) {
        $w = [int]$Matches[1]
        $h = [int]$Matches[2]
    } else {
        try {
            Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
            Add-Type -AssemblyName System.Drawing -ErrorAction Stop
            $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
            if ($bounds -and $bounds.Width -gt 0 -and $bounds.Height -gt 0) {
                $scale = 1.0
                try {
                    $g = [System.Drawing.Graphics]::FromHwnd([IntPtr]::Zero)
                    if ($g -and $g.DpiX -gt 0) { $scale = [double]$g.DpiX / 96.0 }
                    if ($g) { $g.Dispose() }
                } catch {
                    $null = $_
                }
                if ($scale -lt 1.0) { $scale = 1.0 }
                $w = [int][Math]::Round($bounds.Width / $scale)
                $h = [int][Math]::Round($bounds.Height / $scale)
            }
        } catch {
            $null = $_
        }
        if ($w -le 0 -or $h -le 0) {
            try {
                $vc = Get-CimInstance -ClassName Win32_VideoController -ErrorAction Stop | Where-Object { $_.CurrentHorizontalResolution -gt 0 -and $_.CurrentVerticalResolution -gt 0 } | Select-Object -First 1
                if ($vc) {
                    $w = [int]$vc.CurrentHorizontalResolution
                    $h = [int]$vc.CurrentVerticalResolution
                }
            } catch {
                $null = $_
            }
        }
    }

    if ($w -gt 0 -and $h -gt 0) {
        $dw = [int][Math]::Min(880, [Math]::Max(680, [Math]::Floor($w * 0.55)))
        $dh = [int][Math]::Min(620, [Math]::Max(460, [Math]::Floor($h * 0.55)))
        return "${dw}x${dh}"
    }
    return "760x520"
}

function Get-HardwareSpec {
    $cpuName = Get-Text "未知 CPU" "Unknown CPU"
    $gpuNames = @()
    $gpuType = "integrated"
    $gpuLabel = Get-Text "核顯" "Integrated GPU"
    $ramGb = 0

    if ($env:JTMTR_TEST_CPU) {
        $cpuName = $env:JTMTR_TEST_CPU
    } else {
        try {
            $cpu = Get-CimInstance -ClassName Win32_Processor -ErrorAction Stop | Select-Object -First 1
            if ($cpu -and $cpu.Name) { $cpuName = $cpu.Name.Trim() }
        } catch { $null = $_ }
    }

    if ($env:JTMTR_TEST_GPU) {
        $gpuNames = @($env:JTMTR_TEST_GPU)
    } else {
        try {
            $gpus = Get-CimInstance -ClassName Win32_VideoController -ErrorAction Stop
            foreach ($g in $gpus) {
                if ($g.Name) { $gpuNames += $g.Name.Trim() }
            }
        } catch { $null = $_ }
    }
    $gpuDisplay = if ($gpuNames.Count -gt 0) { $gpuNames -join " + " } else { Get-Text "未知顯示卡" "Unknown GPU" }
    $gpuLc = $gpuDisplay.ToLowerInvariant()
    if ($gpuLc -match 'nvidia|geforce|quadro|rtx|gtx|radeon rx|radeon pro|amd radeon.*xt|arc a\d|arc b\d') {
        $gpuType = "dedicated"
        $gpuLabel = Get-Text "獨立顯卡" "Dedicated GPU"
    }

    if ($env:JTMTR_TEST_RAM_BYTES -and ($env:JTMTR_TEST_RAM_BYTES -match '^\d+$')) {
        $ramGb = [int][Math]::Round([double]$env:JTMTR_TEST_RAM_BYTES / 1GB)
    } else {
        try {
            $cs = Get-CimInstance -ClassName Win32_ComputerSystem -ErrorAction Stop | Select-Object -First 1
            if ($cs -and $cs.TotalPhysicalMemory) {
                $ramGb = [int][Math]::Round([double]$cs.TotalPhysicalMemory / 1GB)
            }
        } catch { $null = $_ }
    }

    $maxSafe = 8; $recGb = 4; $lowWarn = $false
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

function Get-RamOption {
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
    $opts = @(Get-RamOption -RecGb $Specs.RecGb -MaxSafeGb $Specs.MaxSafeGb)
    Write-Host ""
    Write-Host (Get-Text "請選擇 Minecraft 記憶體分配 (-Xmx)（安全上限：$($Specs.MaxSafeGb)G）：" "Select Minecraft memory allocation (-Xmx) (safe max: $($Specs.MaxSafeGb)G):") -ForegroundColor Cyan
    Write-Host (Get-Text "  [0] $($Specs.RecRam)（系統依硬體建議，直接按 Enter 預設）" "  [0] $($Specs.RecRam) (recommended for your hardware, press Enter)") -ForegroundColor Green
    for ($i = 0; $i -lt $opts.Count; $i++) {
        Write-Host ("  [{0}] {1}G" -f ($i + 1), $opts[$i])
    }
    $customIdx = $opts.Count + 1
    Write-Host (Get-Text "  [$customIdx] 自訂輸入（支援如 5、5G、4096；範圍 2G–$($Specs.MaxSafeGb)G）" "  [$customIdx] Custom (e.g. 5, 5G, 4096; range 2G-$($Specs.MaxSafeGb)G)")
    Write-Host (Get-Text "  [q] 不儲存並離開" "  [q] Quit without saving")
    Write-Host ""

    if (-not (Test-IsInteractive)) {
        Write-Host (Get-Text "ℹ️  非互動環境，自動採用建議值 $($Specs.RecRam)。" "ℹ️  Non-interactive mode: using recommended $($Specs.RecRam).") -ForegroundColor Yellow
        return $Specs.RecRam
    }

    while ($true) {
        $prompt = Get-Text "請輸入記憶體選項 [0-$customIdx，Enter 預設 $($Specs.RecRam)，q 離開]" "Memory choice [0-$customIdx, Enter=$($Specs.RecRam), q=quit]"
        $raw = Read-Host $prompt
        if ($null -eq $raw) { return $Specs.RecRam }
        $tr = $raw.Trim()
        if ($tr -eq "q" -or $tr -eq "Q") { return $null }
        if ($tr -eq "" -or $tr -eq "0") { return $Specs.RecRam }
        if ($tr -match '^\d+$') {
            $n = [int]$tr
            if ($n -ge 1 -and $n -lt $customIdx) { return "$($opts[$n - 1])G" }
            if ($n -eq $customIdx) {
                while ($true) {
                    $cPrompt = Get-Text "請輸入記憶體大小（例如 5、5G、4096；Enter 建議 $($Specs.RecRam)，q 離開）" "Enter memory size (e.g. 5, 5G, 4096; Enter=$($Specs.RecRam), q=quit)"
                    $cRaw = Read-Host $cPrompt
                    if ($null -eq $cRaw) { return $Specs.RecRam }
                    $cTr = $cRaw.Trim()
                    if ($cTr -eq "q" -or $cTr -eq "Q") { return $null }
                    if ($cTr -eq "") { return $Specs.RecRam }
                    $parsed = Convert-CustomRamInput -RawInput $cTr -MaxSafeGb $Specs.MaxSafeGb
                    if ($parsed) { return $parsed }
                    Write-Host (Get-Text "⚠️  數值「$cTr」無效或超出安全範圍（須介乎 2G–$($Specs.MaxSafeGb)G），請重新輸入。" "⚠️  Invalid value '$cTr' (must be within 2G-$($Specs.MaxSafeGb)G). Try again.") -ForegroundColor Yellow
                }
            }
        }
        Write-Host (Get-Text "⚠️  輸入無效「$tr」，請輸入 0–$customIdx 或 q 離開。" "⚠️  Invalid choice '$tr'. Enter 0-$customIdx or q.") -ForegroundColor Yellow
    }
}

function ConvertFrom-DraggedPath {
    param([AllowEmptyString()][string]$RawPath)
    if ($null -eq $RawPath) { return "" }
    $p = $RawPath.Trim()
    while ($p.Length -gt 0) {
        $prev = $p
        if ($p -match '^&\s+(.+)$') {
            $p = $Matches[1].Trim()
        }
        if ($p.Length -ge 2) {
            if (($p.StartsWith('"') -and $p.EndsWith('"')) -or ($p.StartsWith("'") -and $p.EndsWith("'"))) {
                $p = $p.Substring(1, $p.Length - 2).Trim()
            }
        }
        if ($p -eq $prev) { break }
    }
    return $p
}

function Invoke-NativeFolderDialog {
    if (-not (Test-IsInteractive)) {
        return [PSCustomObject]@{ Status = "Unavailable"; Path = "" }
    }
    if (-not [Environment]::UserInteractive) {
        return [PSCustomObject]@{ Status = "Unavailable"; Path = "" }
    }
    if ([System.Threading.Thread]::CurrentThread.ApartmentState -ne [System.Threading.ApartmentState]::STA) {
        return [PSCustomObject]@{ Status = "Unavailable"; Path = "" }
    }
    $owner = $null
    $dlg = $null
    try {
        Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
        $owner = New-Object System.Windows.Forms.Form
        $owner.TopMost = $true
        $owner.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen
        $owner.ShowInTaskbar = $false
        $owner.WindowState = [System.Windows.Forms.FormWindowState]::Minimized
        $owner.Opacity = 0
        $owner.Show()
        $owner.Activate()

        $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
        $dlg.Description = Get-Text "選擇 Minecraft 遊戲資料夾" "Select Minecraft Game Directory"
        $dlg.ShowNewFolderButton = $true
        $res = $dlg.ShowDialog($owner)
        if ($res -eq [System.Windows.Forms.DialogResult]::OK -and $dlg.SelectedPath) {
            return [PSCustomObject]@{ Status = "Selected"; Path = $dlg.SelectedPath }
        }
        return [PSCustomObject]@{ Status = "Cancelled"; Path = "" }
    } catch {
        $null = $_
        return [PSCustomObject]@{ Status = "Unavailable"; Path = "" }
    } finally {
        if ($dlg) { try { $dlg.Dispose() } catch { $null = $_ } }
        if ($owner) { try { $owner.Close(); $owner.Dispose() } catch { $null = $_ } }
    }
}

function Get-NormalizedFolderKey {
    param([string]$Path)
    if (-not $Path) { return "" }
    try {
        return [System.IO.Path]::GetFullPath($Path).TrimEnd('\', '/').ToLowerInvariant()
    } catch {
        $null = $_
        return $Path.Trim().TrimEnd('\', '/').ToLowerInvariant()
    }
}

function Test-MinecraftInstanceFolder {
    param([string]$Path)
    if (-not $Path -or -not (Test-Path -LiteralPath $Path -PathType Container)) { return $false }
    if ($Path -match '(?i)(minecraft|prismlauncher|modrinthapp|hmcl|pcl)') { return $true }
    if (Test-Path -LiteralPath (Join-Path $Path "mods") -PathType Container) { return $true }
    if (Test-Path -LiteralPath (Join-Path $Path "config") -PathType Container) { return $true }
    if (Test-Path -LiteralPath (Join-Path $Path "options.txt") -PathType Leaf) { return $true }
    if (Test-Path -LiteralPath (Join-Path $Path "instance.cfg") -PathType Leaf) { return $true }
    if (Test-Path -LiteralPath (Join-Path $Path "mmc-pack.json") -PathType Leaf) { return $true }
    return $false
}

function Get-OpenExplorerFolder {
    $rawPaths = @()
    if ($env:JTMTR_TEST_OPEN_FOLDERS) {
        foreach ($cand in ($env:JTMTR_TEST_OPEN_FOLDERS -split ';')) {
            $t = $cand.Trim()
            if ($t -and (Test-Path -LiteralPath $t -PathType Container)) {
                $rawPaths += $t
            }
        }
    } else {
        try {
            $shell = New-Object -ComObject Shell.Application -ErrorAction Stop
            $wins = $shell.Windows()
            if ($wins) {
                $count = 0
                try { $count = [int]$wins.Count } catch { $count = 0 }
                for ($i = $count - 1; $i -ge 0; $i--) {
                    try {
                        $w = $wins.Item($i)
                        if (-not $w) { continue }
                        $doc = $w.Document
                        if (-not $doc) { continue }
                        $folder = $doc.Folder
                        if (-not $folder -or -not $folder.Self) { continue }
                        $p = [string]$folder.Self.Path
                        if (-not $p) { continue }
                        $p = $p.Trim()
                        if ($p -match '^(::\{|shell:|http://|https://|ftp://)') { continue }
                        if (Test-Path -LiteralPath $p -PathType Container) {
                            $rawPaths += $p
                        }
                    } catch {
                        $null = $_
                    }
                }
            }
        } catch {
            $null = $_
        }
    }

    $result = @()
    $seen = @{}
    foreach ($p in $rawPaths) {
        $key = Get-NormalizedFolderKey -Path $p
        if (-not $key -or $seen.ContainsKey($key)) { continue }
        $seen[$key] = $true
        if (Test-MinecraftInstanceFolder -Path $p) {
            $result += $p
        }
    }
    return @($result)
}

function Select-FolderInteractive {
    if (-not (Test-IsInteractive)) { return $null }
    Write-Host ""
    Write-Host (Get-Text "提示：可直接貼上路徑，或將資料夾拖入此終端機視窗後按 Enter（亦可輸入 f 開啟視窗選擇，b 返回，q 離開）。" "Tip: Paste a path or drag a folder into this terminal window and press Enter (or type f to browse, b to go back, q to quit).") -ForegroundColor Cyan
    while ($true) {
        $raw = Read-Host (Get-Text "請輸入或拖入遊戲資料夾路徑（f 視窗選擇，b 返回，q 離開）" "Enter or drag game folder path (f=browse, b=back, q=quit)")
        if ($null -eq $raw) { return $null }
        $tr = $raw.Trim()
        if ($tr -eq "q" -or $tr -eq "Q") { return "__QUIT__" }
        if ($tr -eq "b" -or $tr -eq "B") { return "__BACK__" }
        if ($tr -eq "f" -or $tr -eq "F") {
            $dlgRes = Invoke-NativeFolderDialog
            if ($dlgRes.Status -eq "Selected" -and $dlgRes.Path) {
                return $dlgRes.Path
            }
            if ($dlgRes.Status -eq "Unavailable") {
                Write-Host (Get-Text "ℹ️  目前終端機環境無法開啟系統視窗，請直接貼上路徑或拖入資料夾後按 Enter。" "ℹ️  Native folder dialog is unavailable in this terminal environment; please paste a path or drag a folder and press Enter.") -ForegroundColor Yellow
            }
            continue
        }
        $cleaned = ConvertFrom-DraggedPath -RawPath $raw
        if (-not $cleaned) {
            Write-Host (Get-Text "⚠️  路徑不可為空，請重新輸入。" "⚠️  Path cannot be empty. Please try again.") -ForegroundColor Yellow
            continue
        }
        if (Test-Path -LiteralPath $cleaned -PathType Leaf) {
            Write-Host (Get-Text "⚠️  路徑「$cleaned」為檔案而非資料夾，請重新輸入資料夾路徑。" "⚠️  '$cleaned' is a file, not a folder. Please enter a folder path.") -ForegroundColor Yellow
            continue
        }
        if (Test-Path -LiteralPath $cleaned -PathType Container) {
            return $cleaned
        }
        Write-Host (Get-Text "⚠️  資料夾不存在：$cleaned" "⚠️  Folder does not exist: $cleaned") -ForegroundColor Yellow
        $mkAns = Read-Host (Get-Text "是否立即建立此資料夾？[y/N]" "Create this folder now? [y/N]")
        if ($null -eq $mkAns) { return $null }
        $mkTr = $mkAns.Trim()
        if ($mkTr -eq "y" -or $mkTr -eq "Y") {
            try {
                New-Item -ItemType Directory -Path $cleaned -Force -ErrorAction Stop | Out-Null
                Write-Host (Get-Text "✅ 已建立資料夾：$cleaned" "✅ Created folder: $cleaned") -ForegroundColor Green
                return $cleaned
            } catch {
                Write-Host (Get-Text "⚠️  無法建立資料夾「$cleaned」：$($_.Exception.Message)" "⚠️  Failed to create folder '$cleaned': $($_.Exception.Message)") -ForegroundColor Yellow
                continue
            }
        }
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

function Get-JsonProfileCount {
    param([string]$Path)
    if (-not $Path -or -not (Test-Path -LiteralPath $Path -PathType Leaf)) { return 0 }
    try {
        $d = [System.IO.File]::ReadAllText($Path, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
        if ($d -and $d.profiles) {
            return @($d.profiles.PSObject.Properties | Where-Object { $_.Value -is [PSCustomObject] }).Count
        }
    } catch { $null = $_ }
    return 0
}

function Get-PrismFamilyCount {
    param([string[]]$Roots)
    $total = 0; $active = @()
    foreach ($r in $Roots) {
        if (-not $r -or -not (Test-Path -LiteralPath $r -PathType Container)) { continue }
        $here = 0
        foreach ($d in (Get-ChildItem -LiteralPath $r -Directory -ErrorAction SilentlyContinue)) {
            if (Test-Path -LiteralPath (Join-Path $d.FullName "instance.cfg") -PathType Leaf) { $here++ }
        }
        if ($here -gt 0 -or (Test-Path -LiteralPath (Join-Path $r "instgroups.json") -PathType Leaf)) {
            $active += $r
            $total += $here
        }
    }
    return [PSCustomObject]@{ Count = $total; ActiveDirs = $active }
}

# === 9 Auto-Configured Launchers + Universal Launcher Discovery ===
function Get-DetectedLauncher {
    param([string]$McDir)
    $list = @()
    $offProf = Join-Path $McDir "launcher_profiles.json"
    $msStoreRuntime = Join-Path $env:LOCALAPPDATA "Packages\Microsoft.4297127D64EC6_8wekyb3d8bbwe"
    $hasMsStore = Test-Path -LiteralPath $msStoreRuntime -PathType Container

    # 1. Official Minecraft Launcher (Standard + MS Store merged)
    if ((Test-Path -LiteralPath $offProf -PathType Leaf) -or (Test-Path -LiteralPath (Join-Path $McDir "versions") -PathType Container) -or $hasMsStore) {
        $offLabel = if ($hasMsStore) {
            Get-Text "官方 Minecraft 啟動器（標準 / MS Store）" "Official Minecraft Launcher (Standard / MS Store)"
        } else {
            Get-Text "官方 Minecraft 啟動器" "Official Minecraft Launcher"
        }
        $list += [PSCustomObject]@{
            Id         = "official"
            Name       = $offLabel
            Mode       = "auto"
            CanCreate  = $true
            ConfigPath = $offProf
            Roots      = @($offProf)
            Count      = (Get-JsonProfileCount -Path $offProf)
        }
    }

    # 2-7. Prism family (6 launchers)
    $prismFamilies = @(
        @{ Id = "prism"; Name = "Prism Launcher"; Roots = @(if ($env:JTMTR_TEST_PRISM_DIR) { $env:JTMTR_TEST_PRISM_DIR } else { Join-Path $env:APPDATA "PrismLauncher\instances" }) },
        @{ Id = "multimc"; Name = "MultiMC"; Roots = @(if ($env:JTMTR_TEST_MULTIMC_DIR) { $env:JTMTR_TEST_MULTIMC_DIR } else { (Join-Path $env:APPDATA "MultiMC\instances"), (Join-Path $env:USERPROFILE "MultiMC\instances") }) },
        @{ Id = "polymc"; Name = "PolyMC"; Roots = @(if ($env:JTMTR_TEST_POLYMC_DIR) { $env:JTMTR_TEST_POLYMC_DIR } else { Join-Path $env:APPDATA "PolyMC\instances" }) },
        @{ Id = "freesm"; Name = "Freesm Launcher"; Roots = @(if ($env:JTMTR_TEST_FREESM_DIR) { $env:JTMTR_TEST_FREESM_DIR } else { Join-Path $env:APPDATA "FreesmLauncher\instances" }) },
        @{ Id = "elyprism"; Name = "ElyPrismLauncher"; Roots = @(if ($env:JTMTR_TEST_ELYPRISM_DIR) { $env:JTMTR_TEST_ELYPRISM_DIR } else { Join-Path $env:APPDATA "ElyPrismLauncher\instances" }) },
        @{ Id = "ultimmc"; Name = "UltimMC"; Roots = @(if ($env:JTMTR_TEST_ULTIMMC_DIR) { $env:JTMTR_TEST_ULTIMMC_DIR } else { Join-Path $env:APPDATA "UltimMC\instances" }) }
    )
    foreach ($pf in $prismFamilies) {
        $res = Get-PrismFamilyCount -Roots $pf.Roots
        if ($res.ActiveDirs.Count -gt 0) {
            $list += [PSCustomObject]@{
                Id         = $pf.Id
                Name       = $pf.Name
                Mode       = "auto"
                CanCreate  = $false
                ConfigPath = ($res.ActiveDirs -join ";")
                Roots      = $res.ActiveDirs
                Count      = $res.Count
            }
        }
    }

    # 8. SKlauncher
    $skProf = $null
    $skMarkers = if ($env:JTMTR_TEST_SKLAUNCHER_DIR) { @($env:JTMTR_TEST_SKLAUNCHER_DIR) } else { @((Join-Path $McDir "sklauncher"), (Join-Path $env:APPDATA "sklauncher")) }
    foreach ($mk in $skMarkers) {
        if ($mk -and (Test-Path -LiteralPath $mk)) {
            $cand = if (Test-Path -LiteralPath $mk -PathType Container) { Join-Path $mk "launcher_profiles.json" } else { $mk }
            if (Test-Path -LiteralPath $cand -PathType Leaf) { $skProf = $cand }
            else { $skProf = $offProf }
            break
        }
    }
    if ($skProf) {
        $sharedNote = ""
        if ([System.IO.Path]::GetFullPath($skProf).Equals([System.IO.Path]::GetFullPath($offProf), [StringComparison]::OrdinalIgnoreCase)) {
            $sharedNote = Get-Text "（共用 .minecraft）" " (shared .minecraft)"
        }
        $list += [PSCustomObject]@{
            Id         = "sklauncher"
            Name       = "SKlauncher$sharedNote"
            Mode       = "auto"
            CanCreate  = $true
            ConfigPath = $skProf
            Roots      = @($skProf)
            Count      = (Get-JsonProfileCount -Path $skProf)
        }
    }

    # 9. TLauncher
    $tlProf = $null
    if ($env:JTMTR_TEST_TLAUNCHER_DIR) {
        $cand = if (Test-Path -LiteralPath $env:JTMTR_TEST_TLAUNCHER_DIR -PathType Container) { Join-Path $env:JTMTR_TEST_TLAUNCHER_DIR "TlauncherProfiles.json" } else { $env:JTMTR_TEST_TLAUNCHER_DIR }
        if (Test-Path -LiteralPath $cand -PathType Leaf) { $tlProf = $cand }
    } elseif (Test-Path -LiteralPath (Join-Path $McDir "TlauncherProfiles.json") -PathType Leaf) {
        $tlProf = Join-Path $McDir "TlauncherProfiles.json"
    }
    if ($tlProf) {
        $list += [PSCustomObject]@{
            Id         = "tlauncher"
            Name       = "TLauncher"
            Mode       = "auto"
            CanCreate  = $false
            ConfigPath = $tlProf
            Roots      = @($tlProf)
            Count      = (Get-JsonProfileCount -Path $tlProf)
        }
    }

    # Universal Launchers (detected instance directories -> Universal Safe Mode)
    $uniDefs = @(
        @{ Id = "modrinth"; Name = "Modrinth App"; Roots = @((Join-Path $env:APPDATA "ModrinthApp\profiles"), (Join-Path $env:APPDATA "com.modrinth.theseus\profiles")) },
        @{ Id = "curseforge"; Name = "CurseForge App"; Roots = @((Join-Path $env:USERPROFILE "curseforge\minecraft\Instances")) },
        @{ Id = "atlauncher"; Name = "ATLauncher"; Roots = @((Join-Path $env:APPDATA "ATLauncher\instances")) },
        @{ Id = "gdlauncher"; Name = "GDLauncher"; Roots = @((Join-Path $env:APPDATA "gdlauncher_next\instances")) },
        @{ Id = "xmcl"; Name = "XMCL"; Roots = @((Join-Path $env:APPDATA "xmcl\instances")) },
        @{ Id = "pollymc"; Name = "PollyMC"; Roots = @((Join-Path $env:APPDATA "PollyMC\instances")) },
        @{ Id = "fjord"; Name = "Fjord Launcher"; Roots = @((Join-Path $env:APPDATA "FjordLauncher\instances")) }
    )
    foreach ($u in $uniDefs) {
        $active = @(); $cnt = 0
        foreach ($r in $u.Roots) {
            if ($r -and (Test-Path -LiteralPath $r -PathType Container)) {
                $subs = @(Get-ChildItem -LiteralPath $r -Directory -ErrorAction SilentlyContinue)
                if ($subs.Count -gt 0) { $active += $r; $cnt += $subs.Count }
            }
        }
        if ($active.Count -gt 0) {
            $list += [PSCustomObject]@{
                Id         = $u.Id
                Name       = $u.Name
                Mode       = "universal"
                CanCreate  = $false
                ConfigPath = ($active -join ";")
                Roots      = $active
                Count      = $cnt
            }
        }
    }

    return @($list)
}

function Get-LauncherProfile {
    param($LauncherEntry)
    $list = @()
    $lid = $LauncherEntry.Id
    $unsetVer = Get-Text "未設定" "Unset"

    if ($lid -in @("official", "sklauncher", "tlauncher")) {
        $profPath = $LauncherEntry.ConfigPath
        if ($profPath -and (Test-Path -LiteralPath $profPath -PathType Leaf)) {
            try {
                $data = [System.IO.File]::ReadAllText($profPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
                if ($data -and $data.profiles) {
                    $defDir = Split-Path -Parent $profPath
                    foreach ($prop in $data.profiles.PSObject.Properties) {
                        if ($prop.Value -and ($prop.Value -is [PSCustomObject])) {
                            $pName = if ($prop.Value.name) { [string]$prop.Value.name } else { [string]$prop.Name }
                            $pVer = if ($prop.Value.lastVersionId) { [string]$prop.Value.lastVersionId } else { $unsetVer }
                            $pDir = if ($prop.Value.gameDir) { [string]$prop.Value.gameDir } else { $defDir }
                            $list += [PSCustomObject]@{
                                Kind    = $lid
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
            } catch { $null = $_ }
        }
    } elseif ($lid -in @("prism", "multimc", "polymc", "freesm", "elyprism", "ultimmc")) {
        foreach ($root in $LauncherEntry.Roots) {
            if (-not (Test-Path -LiteralPath $root -PathType Container)) { continue }
            $groupMap = @{}
            $gf = Join-Path $root "instgroups.json"
            if (Test-Path -LiteralPath $gf -PathType Leaf) {
                try {
                    $gd = [System.IO.File]::ReadAllText($gf, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
                    if ($gd -and $gd.groups) {
                        foreach ($gp in $gd.groups.PSObject.Properties) {
                            if ($gp.Value -and $gp.Value.instances) {
                                foreach ($iid in $gp.Value.instances) { $groupMap[[string]$iid] = [string]$gp.Name }
                            }
                        }
                    }
                } catch { $null = $_ }
            }
            foreach ($dir in (Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue)) {
                $cfgPath = Join-Path $dir.FullName "instance.cfg"
                if (-not (Test-Path -LiteralPath $cfgPath -PathType Leaf)) { continue }
                $name = $dir.Name
                foreach ($line in (Get-Content -LiteralPath $cfgPath -Encoding UTF8 -ErrorAction SilentlyContinue)) {
                    if ($line -like "name=*") { $name = $line.Substring(5).Trim(); break }
                }
                $mcVer = ""; $fabVer = ""
                $mmcPath = Join-Path $dir.FullName "mmc-pack.json"
                if (Test-Path -LiteralPath $mmcPath -PathType Leaf) {
                    try {
                        $mdata = [System.IO.File]::ReadAllText($mmcPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
                        foreach ($c in $mdata.components) {
                            if ($c.uid -eq "net.minecraft") { $mcVer = [string]$c.version }
                            elseif ($c.uid -eq "net.fabricmc.fabric-loader") { $fabVer = [string]$c.version }
                        }
                    } catch { $null = $_ }
                }
                $verLabel = if ($mcVer) { "MC $mcVer" } else { Get-Text "未知版本" "Unknown version" }
                if ($fabVer) { $verLabel += " / Fabric $fabVer" }
                $grp = if ($groupMap.ContainsKey($dir.Name)) { $groupMap[$dir.Name] } else { "" }
                $dotMc = Join-Path $dir.FullName ".minecraft"
                $plainMc = Join-Path $dir.FullName "minecraft"
                $gdir = if ((Test-Path -LiteralPath $plainMc -PathType Container) -and (-not (Test-Path -LiteralPath $dotMc -PathType Container))) { $plainMc } else { $dotMc }
                $list += [PSCustomObject]@{
                    Kind    = $lid
                    Key     = $dir.FullName
                    Name    = $name
                    Version = $verLabel
                    GameDir = $gdir
                    Group   = $grp
                    Score   = (Get-RelevanceScore "$($dir.Name) $name $grp $verLabel")
                }
            }
        }
    } else {
        foreach ($root in $LauncherEntry.Roots) {
            if (-not (Test-Path -LiteralPath $root -PathType Container)) { continue }
            foreach ($dir in (Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue)) {
                $dotMc = Join-Path $dir.FullName ".minecraft"
                $plainMc = Join-Path $dir.FullName "minecraft"
                $gdir = if (Test-Path -LiteralPath $dotMc -PathType Container) { $dotMc } elseif (Test-Path -LiteralPath $plainMc -PathType Container) { $plainMc } else { $dir.FullName }
                $list += [PSCustomObject]@{
                    Kind    = "universal"
                    Key     = $dir.FullName
                    Name    = $dir.Name
                    Version = $lid
                    GameDir = $gdir
                    Group   = ""
                    Score   = (Get-RelevanceScore "$($dir.Name) $gdir")
                }
            }
        }
    }

    return @($list | Sort-Object @{ Expression = { -$_.Score } }, Name, Key)
}

function Select-TwoPageTarget {
    param([string]$McDir, [string]$InstDir)
    $launchers = @(Get-DetectedLauncher -McDir $McDir)
    $profileCache = @{}
    $openRankMap = @{}
    $quickOpenFolders = @()

    if (Test-IsInteractive) {
        $openFolders = @(Get-OpenExplorerFolder)
        if ($openFolders.Count -gt 0) {
            $knownDirSet = @{}
            foreach ($l in $launchers) {
                $lProfs = @(Get-LauncherProfile -LauncherEntry $l)
                $profileCache[$l.Id] = $lProfs
                foreach ($lp in $lProfs) {
                    $gk = Get-NormalizedFolderKey -Path $lp.GameDir
                    if ($gk) { $knownDirSet[$gk] = $true }
                    if ($lp.Key -and (Test-Path -LiteralPath $lp.Key -PathType Container)) {
                        $kk = Get-NormalizedFolderKey -Path $lp.Key
                        if ($kk) { $knownDirSet[$kk] = $true }
                    }
                }
            }

            $rank = 0
            foreach ($of in $openFolders) {
                $ok = Get-NormalizedFolderKey -Path $of
                if ($ok -and (-not $openRankMap.ContainsKey($ok))) {
                    $openRankMap[$ok] = $rank
                }
                $resolvedTarget = $of
                $subMatched = $false
                if (Test-Path -LiteralPath (Join-Path $of "instance.cfg") -PathType Leaf) {
                    $dotMc = Join-Path $of ".minecraft"
                    $plainMc = Join-Path $of "minecraft"
                    if (Test-Path -LiteralPath $dotMc -PathType Container) {
                        $resolvedTarget = $dotMc
                    } elseif (Test-Path -LiteralPath $plainMc -PathType Container) {
                        $resolvedTarget = $plainMc
                    }
                    $rk = Get-NormalizedFolderKey -Path $resolvedTarget
                    if ($rk -and (-not $openRankMap.ContainsKey($rk))) {
                        $openRankMap[$rk] = $rank
                    }
                    if ($rk -and $knownDirSet.ContainsKey($rk)) {
                        $subMatched = $true
                    }
                }
                $isKnown = ($ok -and $knownDirSet.ContainsKey($ok)) -or $subMatched
                if ((-not $isKnown) -and $quickOpenFolders.Count -lt 2) {
                    $leafName = Split-Path -Leaf $of
                    if (-not $leafName) { $leafName = $of }
                    $quickOpenFolders += [PSCustomObject]@{
                        Name        = $leafName
                        DisplayPath = $of
                        TargetDir   = $resolvedTarget
                    }
                }
                $rank++
            }
        }
    }

    $quickCount = $quickOpenFolders.Count
    $totalP1 = $quickCount + $launchers.Count

    while ($true) {
        Write-Host ""
        if ($totalP1 -gt 0) {
            Write-Host (Get-Text "=== 第 1 頁：選擇目標啟動器 ===" "=== Page 1: Select Launcher ===") -ForegroundColor Cyan
            for ($q = 0; $q -lt $quickCount; $q++) {
                $qo = $quickOpenFolders[$q]
                $openTag = Get-Text "[目前開啟]" "[Open]"
                Write-Host ("  [{0}] {1} {2} ({3})" -f ($q + 1), $openTag, $qo.Name, $qo.DisplayPath) -ForegroundColor Green
            }
            for ($i = 0; $i -lt $launchers.Count; $i++) {
                $l = $launchers[$i]
                $tag = if ($l.Mode -eq "auto") { Get-Text "[自動設定]" "[Auto]" } else { Get-Text "[通用安全模式]" "[Universal Safe Mode]" }
                $cntTxt = if ($Script:LangCode -eq "en") { "($($l.Count) profiles)" } else { "（$($l.Count) 個設定檔）" }
                Write-Host ("  [{0}] {1} {2} {3}" -f ($quickCount + $i + 1), $l.Name, $tag, $cntTxt)
            }
        } else {
            Write-Host (Get-Text "=== 第 1 頁：未偵測到已知啟動器 ===" "=== Page 1: No Known Launchers Detected ===") -ForegroundColor Cyan
            Write-Host (Get-Text "  [0] 建立獨立整合包資料夾 (JustinTse257MTR)" "  [0] Create standalone modpack folder (JustinTse257MTR)") -ForegroundColor Green
        }
        Write-Host (Get-Text "  [m] 手動輸入或拖入遊戲資料夾（支援所有其他啟動器）" "  [m] Manually enter or drag a game folder (all other launchers)")
        Write-Host (Get-Text "  [f] 開啟系統視窗選擇遊戲資料夾" "  [f] Browse for a game folder (native dialog)")
        Write-Host (Get-Text "  [q] 不儲存並離開" "  [q] Quit without saving")
        Write-Host ""

        $chosenLauncher = $null
        if (-not (Test-IsInteractive)) {
            if ($launchers.Count -gt 0) {
                $chosenLauncher = $launchers[0]
                Write-Host (Get-Text "ℹ️  非互動環境，自動選擇 [$($chosenLauncher.Name)]。" "ℹ️  Non-interactive mode: auto-selected [$($chosenLauncher.Name)].") -ForegroundColor Yellow
            } else {
                return [PSCustomObject]@{ LauncherId = "standalone"; LauncherName = "Standalone"; Mode = "universal"; ConfigPath = ""; Kind = "standalone"; Key = "JustinTse257MTR"; Name = "JustinTse257MTR"; TargetDir = $InstDir }
            }
        } else {
            $p1Prompt = if ($totalP1 -gt 0) {
                Get-Text "請選擇啟動器 [1-$totalP1，Enter 預設 1，m 手動，f 視窗，q 離開]" "Select launcher [1-$totalP1, Enter=1, m=manual, f=browse, q=quit]"
            } else {
                Get-Text "請輸入選項 [0 獨立資料夾，Enter 預設 0，m 手動，f 視窗，q 離開]" "Choice [0=standalone, Enter=0, m=manual, f=browse, q=quit]"
            }
            $raw1 = Read-Host $p1Prompt
            if ($null -eq $raw1) { return $null }
            $tr1 = $raw1.Trim()
            if ($tr1 -eq "q" -or $tr1 -eq "Q") { return $null }
            if ($tr1 -eq "f" -or $tr1 -eq "F") {
                $dlgRes = Invoke-NativeFolderDialog
                if ($dlgRes.Status -eq "Selected" -and $dlgRes.Path) {
                    return [PSCustomObject]@{
                        LauncherId   = "manual"
                        LauncherName = (Get-Text "手動資料夾" "Manual Folder")
                        Mode         = "universal"
                        ConfigPath   = ""
                        Kind         = "manual"
                        Key          = "manual"
                        Name         = (Split-Path -Leaf $dlgRes.Path)
                        TargetDir    = $dlgRes.Path
                    }
                }
                if ($dlgRes.Status -eq "Unavailable") {
                    Write-Host (Get-Text "ℹ️  目前終端機環境無法開啟系統視窗，請改用 [m] 貼上路徑或拖入資料夾。" "ℹ️  Native folder dialog is unavailable in this terminal environment; please use [m] to paste or drag a folder.") -ForegroundColor Yellow
                }
                continue
            }
            if ($tr1 -eq "m" -or $tr1 -eq "M") {
                $picked = Select-FolderInteractive
                if ($picked -eq "__QUIT__" -or -not $picked) { return $null }
                if ($picked -eq "__BACK__") { continue }
                return [PSCustomObject]@{
                    LauncherId   = "manual"
                    LauncherName = (Get-Text "手動資料夾" "Manual Folder")
                    Mode         = "universal"
                    ConfigPath   = ""
                    Kind         = "manual"
                    Key          = "manual"
                    Name         = (Split-Path -Leaf $picked)
                    TargetDir    = $picked
                }
            }
            if ($totalP1 -eq 0 -and ($tr1 -eq "" -or $tr1 -eq "0")) {
                return [PSCustomObject]@{ LauncherId = "standalone"; LauncherName = "Standalone"; Mode = "universal"; ConfigPath = ""; Kind = "standalone"; Key = "JustinTse257MTR"; Name = "JustinTse257MTR"; TargetDir = $InstDir }
            }
            if ($totalP1 -gt 0 -and $tr1 -eq "") {
                if ($quickCount -gt 0) {
                    $qo0 = $quickOpenFolders[0]
                    return [PSCustomObject]@{
                        LauncherId   = "manual"
                        LauncherName = (Get-Text "目前開啟資料夾" "Open Explorer Folder")
                        Mode         = "universal"
                        ConfigPath   = ""
                        Kind         = "manual"
                        Key          = "manual"
                        Name         = $qo0.Name
                        TargetDir    = $qo0.TargetDir
                    }
                }
                $chosenLauncher = $launchers[0]
            } elseif ($tr1 -match '^\d+$' -and [int]$tr1 -ge 1 -and [int]$tr1 -le $totalP1) {
                $pickIdx = [int]$tr1
                if ($pickIdx -le $quickCount) {
                    $qoSel = $quickOpenFolders[$pickIdx - 1]
                    return [PSCustomObject]@{
                        LauncherId   = "manual"
                        LauncherName = (Get-Text "目前開啟資料夾" "Open Explorer Folder")
                        Mode         = "universal"
                        ConfigPath   = ""
                        Kind         = "manual"
                        Key          = "manual"
                        Name         = $qoSel.Name
                        TargetDir    = $qoSel.TargetDir
                    }
                }
                $chosenLauncher = $launchers[$pickIdx - $quickCount - 1]
            } else {
                Write-Host (Get-Text "⚠️  輸入無效「$tr1」。" "⚠️  Invalid choice '$tr1'.") -ForegroundColor Yellow
                continue
            }
        }

        # --- Page 2: Profiles / Instances ---
        $rawProfs = if ($profileCache.ContainsKey($chosenLauncher.Id)) {
            @($profileCache[$chosenLauncher.Id])
        } else {
            @(Get-LauncherProfile -LauncherEntry $chosenLauncher)
        }
        $profs = @()
        foreach ($rp in $rawProfs) {
            $openRank = [int]::MaxValue
            $gk = Get-NormalizedFolderKey -Path $rp.GameDir
            if ($gk -and $openRankMap.ContainsKey($gk)) {
                $openRank = [Math]::Min($openRank, [int]$openRankMap[$gk])
            }
            if ($rp.Key -and $openRankMap.Count -gt 0) {
                $kk = Get-NormalizedFolderKey -Path $rp.Key
                if ($kk -and $openRankMap.ContainsKey($kk)) {
                    $openRank = [Math]::Min($openRank, [int]$openRankMap[$kk])
                }
            }
            $profs += [PSCustomObject]@{
                Kind     = $rp.Kind
                Key      = $rp.Key
                Name     = $rp.Name
                Version  = $rp.Version
                GameDir  = $rp.GameDir
                Group    = $rp.Group
                Score    = $rp.Score
                IsOpen   = ($openRank -lt [int]::MaxValue)
                OpenRank = $openRank
            }
        }
        if ($openRankMap.Count -gt 0 -and $profs.Count -gt 1) {
            $profs = @($profs | Sort-Object @{ Expression = { if ($_.IsOpen) { 0 } else { 1 } } }, OpenRank, @{ Expression = { -$_.Score } }, Name, Key)
        }

        $showAll = $false; $filterKw = ""; $goBack = $false

        while ($true) {
            $visible = @($profs | Where-Object {
                if (-not $filterKw) { return $true }
                $hay = "$($_.Name) $($_.Group) $($_.Version)".ToLowerInvariant()
                return $hay.Contains($filterKw.ToLowerInvariant())
            })
            $limit = if ((-not $showAll) -and $visible.Count -gt 8) { 8 } else { $visible.Count }

            Write-Host ""
            Write-Host (Get-Text "=== 第 2 頁：$($chosenLauncher.Name) 設定檔 ===" "=== Page 2: $($chosenLauncher.Name) Profiles ===") -ForegroundColor Cyan
            if ($filterKw) {
                Write-Host (Get-Text "已篩選「$filterKw」（符合 $($visible.Count) / $($profs.Count)）" "Filtered by '$filterKw' ($($visible.Count) / $($profs.Count))")
            }
            if ($chosenLauncher.CanCreate) {
                Write-Host (Get-Text "  [0] 建立全新獨立設定檔 JustinTse257MTR（推薦，直接按 Enter 預設）" "  [0] Create new isolated profile JustinTse257MTR (recommended, press Enter)") -ForegroundColor Green
            }
            for ($i = 0; $i -lt $limit; $i++) {
                $e = $visible[$i]
                $oTag = if ($e.IsOpen) { (Get-Text "[目前開啟] " "[Open] ") } else { "" }
                $gTag = if ($e.Group) { "[$($e.Group)] " } else { "" }
                if ($e.IsOpen) {
                    Write-Host ("  [{0}] {1}{2}{3} ({4})" -f ($i + 1), $oTag, $gTag, $e.Name, $e.Version) -ForegroundColor Green
                } else {
                    Write-Host ("  [{0}] {1}{2} ({3})" -f ($i + 1), $gTag, $e.Name, $e.Version)
                }
            }
            if ($profs.Count -eq 0 -and -not $chosenLauncher.CanCreate) {
                Write-Host (Get-Text "  （此啟動器尚未有現成實例，請先建立 MC 1.19.4 + Fabric 實例，或按 b 返回）" "  (No existing instances found. Create an MC 1.19.4 + Fabric instance first, or press b to go back.)") -ForegroundColor Yellow
            }
            if ($limit -lt $visible.Count) {
                Write-Host (Get-Text "  --- 其餘 $($visible.Count - $limit) 個已折疊 ---" "  --- $($visible.Count - $limit) more collapsed ---") -ForegroundColor DarkGray
                Write-Host (Get-Text "  [a] 顯示全部 $($visible.Count) 個" "  [a] Show all $($visible.Count)")
            }
            if ($profs.Count -gt 1) {
                Write-Host (Get-Text "  [s] 輸入關鍵字篩選" "  [s] Filter by keyword")
            }
            Write-Host (Get-Text "  [b] 返回上一頁（重選啟動器）" "  [b] Back to Page 1 (choose another launcher)")
            Write-Host (Get-Text "  [q] 不儲存並離開" "  [q] Quit without saving")
            Write-Host ""

            if (-not (Test-IsInteractive)) {
                if ($chosenLauncher.CanCreate) {
                    return [PSCustomObject]@{ LauncherId = $chosenLauncher.Id; LauncherName = $chosenLauncher.Name; Mode = $chosenLauncher.Mode; ConfigPath = $chosenLauncher.ConfigPath; Kind = "standalone"; Key = "JustinTse257MTR"; Name = "JustinTse257MTR"; TargetDir = $InstDir }
                } elseif ($visible.Count -gt 0) {
                    $first = $visible[0]
                    return [PSCustomObject]@{ LauncherId = $chosenLauncher.Id; LauncherName = $chosenLauncher.Name; Mode = $chosenLauncher.Mode; ConfigPath = $chosenLauncher.ConfigPath; Kind = $first.Kind; Key = $first.Key; Name = $first.Name; TargetDir = $first.GameDir }
                } else {
                    return [PSCustomObject]@{ LauncherId = $chosenLauncher.Id; LauncherName = $chosenLauncher.Name; Mode = "universal"; ConfigPath = ""; Kind = "standalone"; Key = "JustinTse257MTR"; Name = "JustinTse257MTR"; TargetDir = $InstDir }
                }
            }

            $p2Prompt = if ($chosenLauncher.CanCreate) {
                Get-Text "請選擇設定檔 [0-$limit，Enter 預設 0，b 返回，q 離開]" "Select profile [0-$limit, Enter=0, b=back, q=quit]"
            } elseif ($limit -gt 0) {
                Get-Text "請選擇設定檔 [1-$limit，b 返回，q 離開]" "Select profile [1-$limit, b=back, q=quit]"
            } else {
                Get-Text "請輸入 [b 返回，q 離開]" "Enter [b=back, q=quit]"
            }
            $raw2 = Read-Host $p2Prompt
            if ($null -eq $raw2) { return $null }
            $tr2 = $raw2.Trim()
            if ($tr2 -eq "q" -or $tr2 -eq "Q") { return $null }
            if ($tr2 -eq "b" -or $tr2 -eq "B") { $goBack = $true; break }
            if ($tr2 -eq "a" -or $tr2 -eq "A") { $showAll = $true; continue }
            if ($tr2 -eq "s" -or $tr2 -eq "S") {
                $kw = Read-Host (Get-Text "請輸入篩選關鍵字（留空清除，q 離開）" "Filter keyword (empty to clear, q to quit)")
                if ($kw -eq "q" -or $kw -eq "Q") { return $null }
                $filterKw = if ($kw) { $kw.Trim() } else { "" }
                $showAll = $false
                continue
            }
            if ($chosenLauncher.CanCreate -and ($tr2 -eq "" -or $tr2 -eq "0")) {
                Write-Host (Get-Text "  ℹ️  僅更改啟動器顯示名稱，檔案仍存放於 instances/JustinTse257MTR（啟動器內按資料夾圖示即可直達）" "  ℹ️  Only changes the display name in your launcher; files stay in instances/JustinTse257MTR (click the folder icon in your launcher to open it).") -ForegroundColor DarkGray
                $rawName = Read-Host (Get-Text "自訂設定檔顯示名稱（選填，直接按 Enter 預設 JustinTse257MTR，上限 40 字）" "Custom profile display name (optional, press Enter for JustinTse257MTR, max 40 chars)")
                $sanitized = Format-ProfileDisplayName -RawInput $rawName
                if ($sanitized.Truncated) {
                    Write-Host (Get-Text "ℹ️  顯示名稱超過 40 字，已自動截斷為：$($sanitized.Value)" "ℹ️  Display name exceeded 40 characters and was truncated to: $($sanitized.Value)") -ForegroundColor Yellow
                }
                return [PSCustomObject]@{ LauncherId = $chosenLauncher.Id; LauncherName = $chosenLauncher.Name; Mode = $chosenLauncher.Mode; ConfigPath = $chosenLauncher.ConfigPath; Kind = "standalone"; Key = "JustinTse257MTR"; Name = $sanitized.Value; TargetDir = $InstDir }
            }
            if ($tr2 -match '^\d+$' -and [int]$tr2 -ge 1 -and [int]$tr2 -le $limit) {
                $sel = $visible[[int]$tr2 - 1]
                return [PSCustomObject]@{ LauncherId = $chosenLauncher.Id; LauncherName = $chosenLauncher.Name; Mode = $chosenLauncher.Mode; ConfigPath = $chosenLauncher.ConfigPath; Kind = $sel.Kind; Key = $sel.Key; Name = $sel.Name; TargetDir = $sel.GameDir }
            }
            Write-Host (Get-Text "⚠️  輸入無效「$tr2」，請重試。" "⚠️  Invalid choice '$tr2'. Please try again.") -ForegroundColor Yellow
        }
        if ($goBack) { continue }
    }
}

# === Mirror Resolution (Primary -> Backup Fallback) ===
function Resolve-PackUrl {
    if ($env:JTMTR_PACK_URL) { return $env:JTMTR_PACK_URL }
    try {
        $r1 = Invoke-WebRequest -Uri "$MirrorPrimary/pack.toml" -Method Head -UseBasicParsing -TimeoutSec 6 -ErrorAction Stop
        if ($r1.StatusCode -ge 200 -and $r1.StatusCode -lt 400) { return "$MirrorPrimary/pack.toml" }
    } catch { $null = $_ }
    try {
        $r2 = Invoke-WebRequest -Uri "$MirrorBackup/pack.toml" -Method Head -UseBasicParsing -TimeoutSec 8 -ErrorAction Stop
        if ($r2.StatusCode -ge 200 -and $r2.StatusCode -lt 400) {
            Write-Host (Get-Text "ℹ️  主網址暫時未能連線，已自動切換至備用網址。" "ℹ️  Primary URL unreachable; automatically switched to backup URL.") -ForegroundColor Yellow
            return "$MirrorBackup/pack.toml"
        }
    } catch { $null = $_ }
    return "$MirrorPrimary/pack.toml"
}

function Copy-InheritedConfig {
    param([string]$SourceMcDir, [string]$TargetDir)
    foreach ($CfgFile in @("options.txt", "servers.dat")) {
        $SrcCfg = Join-Path $SourceMcDir $CfgFile
        $DstCfg = Join-Path $TargetDir $CfgFile
        if ((Test-Path -LiteralPath $SrcCfg -PathType Leaf) -and (-not (Test-Path -LiteralPath $DstCfg))) {
            Copy-Item -LiteralPath $SrcCfg -Destination $DstCfg
            Write-Host (Get-Text "✅ 已從原 .minecraft 目錄繼承 $CfgFile（按鍵設定／伺服器列表）" "✅ Carried over $CfgFile from existing .minecraft directory") -ForegroundColor Green
        }
    }
}

function Format-JavaArg {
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

# === Auto-Write with .bak + Structure Verification + Auto-Fallback ===
function Write-AutoLauncherConfig {
    param(
        [string]$Kind,
        [string]$ConfigPath,
        [string]$Key,
        [string]$InstDir,
        [string]$FabricVer,
        [string]$RamVal,
        [string]$ProfileName = "JustinTse257MTR"
    )
    if ($Kind -in @("standalone", "official", "sklauncher", "tlauncher")) {
        if (-not $ConfigPath -or -not (Test-Path -LiteralPath $ConfigPath -PathType Leaf)) { return $false }
        $bakPath = if (Test-Path -LiteralPath "$ConfigPath.bak") { "$ConfigPath.bak.$(Get-Date -Format 'yyyyMMddHHmmss')" } else { "$ConfigPath.bak" }
        Copy-Item -LiteralPath $ConfigPath -Destination $bakPath -Force
        $tmpPath = "$ConfigPath.tmp.$PID"
        try {
            $data = [System.IO.File]::ReadAllText($ConfigPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
            if (-not $data) { throw "Empty JSON" }
            if (-not ($data.PSObject.Properties.Name -contains "profiles") -or -not $data.profiles) {
                if ($Kind -eq "standalone") {
                    $data | Add-Member -NotePropertyName "profiles" -NotePropertyValue ([PSCustomObject]@{}) -Force
                } else {
                    throw "Missing profiles object"
                }
            }
            $verifyKey = $Key
            if ($Kind -eq "standalone") {
                $now = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.000Z")
                $created = if (($data.profiles.PSObject.Properties.Name -contains "JustinTse257MTR") -and $data.profiles.JustinTse257MTR.created) { $data.profiles.JustinTse257MTR.created } else { $now }
                $displayName = if ($ProfileName -and $ProfileName.Trim()) { $ProfileName.Trim() } else { "JustinTse257MTR" }
                $newProf = [PSCustomObject]@{
                    name          = $displayName
                    type          = "custom"
                    created       = $created
                    lastUsed      = $now
                    icon          = "Rail"
                    lastVersionId = $FabricVer
                    gameDir       = $InstDir
                    javaArgs      = "-javaagent:unsup.jar -Xmx$RamVal"
                }
                $data.profiles | Add-Member -NotePropertyName "JustinTse257MTR" -NotePropertyValue $newProf -Force
                $verifyKey = "JustinTse257MTR"
            } else {
                $prop = $data.profiles.PSObject.Properties[$Key]
                if (-not $prop -or -not $prop.Value) { throw "Profile not found" }
                $newArgs = Format-JavaArg -CurrentArgs ([string]$prop.Value.javaArgs) -RamVal $RamVal
                $prop.Value | Add-Member -NotePropertyName "javaArgs" -NotePropertyValue $newArgs -Force
            }
            $serialized = ($data | ConvertTo-Json -Depth 20) + "`n"
            [System.IO.File]::WriteAllText($tmpPath, $serialized, $Utf8NoBom)

            # Post-write structural verification
            $check = [System.IO.File]::ReadAllText($tmpPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
            $vp = $check.profiles.PSObject.Properties[$verifyKey].Value
            if (-not $vp -or ([string]$vp.javaArgs -notlike "*-javaagent:unsup.jar*")) {
                throw "Post-write verification failed"
            }
            Move-Item -LiteralPath $tmpPath -Destination $ConfigPath -Force
            return $true
        } catch {
            $null = $_
            if (Test-Path -LiteralPath $tmpPath) { Remove-Item -LiteralPath $tmpPath -Force -ErrorAction SilentlyContinue }
            Copy-Item -LiteralPath $bakPath -Destination $ConfigPath -Force -ErrorAction SilentlyContinue
            return $false
        }
    }

    if ($Kind -in @("prism", "multimc", "polymc", "freesm", "elyprism", "ultimmc")) {
        $cfgPath = Join-Path $Key "instance.cfg"
        if (-not (Test-Path -LiteralPath $cfgPath -PathType Leaf)) { return $false }
        $bakPath = if (Test-Path -LiteralPath "$cfgPath.bak") { "$cfgPath.bak.$(Get-Date -Format 'yyyyMMddHHmmss')" } else { "$cfgPath.bak" }
        Copy-Item -LiteralPath $cfgPath -Destination $bakPath -Force
        $tmpPath = "$cfgPath.tmp.$PID"
        try {
            $lines = Get-Content -LiteralPath $cfgPath -Encoding UTF8
            $out = @(); $hasOv = $false; $hasJvm = $false
            foreach ($ln in $lines) {
                if ($ln -like "OverrideJavaArgs=*") { $out += "OverrideJavaArgs=true"; $hasOv = $true }
                elseif ($ln -like "JvmArgs=*") {
                    $newJvm = Format-JavaArg -CurrentArgs $ln.Substring(8) -RamVal $RamVal
                    $out += "JvmArgs=$newJvm"; $hasJvm = $true
                } else { $out += $ln }
            }
            if (-not $hasOv) { $out += "OverrideJavaArgs=true" }
            if (-not $hasJvm) { $out += "JvmArgs=-javaagent:unsup.jar -Xmx$RamVal" }
            $content = ($out -join "`n") + "`n"
            [System.IO.File]::WriteAllText($tmpPath, $content, $Utf8NoBom)

            $vText = [System.IO.File]::ReadAllText($tmpPath, [System.Text.Encoding]::UTF8)
            if (($vText -notlike "*OverrideJavaArgs=true*") -or ($vText -notlike "*-javaagent:unsup.jar*")) {
                throw "instance.cfg verification failed"
            }
            Move-Item -LiteralPath $tmpPath -Destination $cfgPath -Force
            return $true
        } catch {
            $null = $_
            if (Test-Path -LiteralPath $tmpPath) { Remove-Item -LiteralPath $tmpPath -Force -ErrorAction SilentlyContinue }
            Copy-Item -LiteralPath $bakPath -Destination $cfgPath -Force -ErrorAction SilentlyContinue
            return $false
        }
    }
    return $false
}

function Find-JavaExe {
    if ($env:JAVA_HOME) {
        $cand = Join-Path $env:JAVA_HOME "bin\java.exe"
        if (Test-Path -LiteralPath $cand -PathType Leaf) { return $cand }
    }
    $roots = @(
        "$env:LOCALAPPDATA\Packages\Microsoft.4297127D64EC6_8wekyb3d8bbwe\LocalCache\Local\runtime",
        "${env:ProgramFiles(x86)}\Minecraft Launcher\runtime",
        "$env:ProgramFiles\Minecraft Launcher\runtime",
        "$env:APPDATA\.minecraft\runtime",
        "$env:APPDATA\PrismLauncher\java",
        "$env:APPDATA\FreesmLauncher\java",
        "$env:APPDATA\ModrinthApp\meta\java_versions",
        "$env:APPDATA\.tlauncher\jvms"
    )
    foreach ($r in $roots) {
        if ($r -and (Test-Path -LiteralPath $r -PathType Container)) {
            $found = Get-ChildItem -LiteralPath $r -Recurse -Filter "java.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($found) { return $found.FullName }
        }
    }
    $cmd = Get-Command java -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    foreach ($r in @("$env:ProgramFiles\Eclipse Adoptium", "$env:ProgramFiles\Java")) {
        if ($r -and (Test-Path -LiteralPath $r -PathType Container)) {
            $found = Get-ChildItem -LiteralPath $r -Recurse -Filter "java.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($found) { return $found.FullName }
        }
    }
    return $null
}

# === Duplicate Mod ID Scanner (runs whenever mods/ already has .jar files) ===
function Test-DuplicateModId {
    param([string]$TargetDir)
    $modsDir = Join-Path $TargetDir "mods"
    if (-not (Test-Path -LiteralPath $modsDir -PathType Container)) { return }
    $jars = @(Get-ChildItem -LiteralPath $modsDir -Filter "*.jar" -File -ErrorAction SilentlyContinue)
    if ($jars.Count -eq 0) { return }

    try {
        Add-Type -AssemblyName System.IO.Compression -ErrorAction Stop
        Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction Stop
    } catch { return }

    $managed = @{}
    $statePath = Join-Path $TargetDir ".unsup-state.json"
    if (Test-Path -LiteralPath $statePath -PathType Leaf) {
        try {
            $st = [System.IO.File]::ReadAllText($statePath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
            if ($st -and $st.packwiz) {
                if ($st.packwiz.lastState) {
                    foreach ($p in $st.packwiz.lastState.PSObject.Properties) {
                        $managed[($p.Name -replace '\\', '/').ToLowerInvariant()] = $true
                    }
                }
                if ($st.packwiz.metafileFiles) {
                    foreach ($p in $st.packwiz.metafileFiles.PSObject.Properties) {
                        $managed[(([string]$p.Value) -replace '\\', '/').ToLowerInvariant()] = $true
                    }
                }
            }
        } catch { $null = $_ }
    }

    $idMap = @{}
    foreach ($jf in $jars) {
        $zip = $null
        try {
            $zip = [System.IO.Compression.ZipFile]::OpenRead($jf.FullName)
            $entry = $zip.GetEntry("fabric.mod.json")
            if (-not $entry) { continue }
            $sr = New-Object System.IO.StreamReader($entry.Open(), [System.Text.Encoding]::UTF8)
            $raw = $sr.ReadToEnd()
            $sr.Dispose()
            $mjson = $raw | ConvertFrom-Json
            $mid = if ($mjson -and $mjson.id) { ([string]$mjson.id).Trim() } else { "" }
            if (-not $mid -or $mid -in @("minecraft", "java", "fabricloader")) { continue }
            if (-not $idMap.ContainsKey($mid)) { $idMap[$mid] = @() }
            $relKey = ("mods/" + $jf.Name).ToLowerInvariant()
            $idMap[$mid] += [PSCustomObject]@{ File = $jf.Name; IsPack = $managed.ContainsKey($relKey) }
        } catch {
            $null = $_
        } finally {
            if ($zip) { $zip.Dispose() }
        }
    }

    $dupKeys = @($idMap.Keys | Where-Object { $idMap[$_].Count -gt 1 } | Sort-Object)
    if ($dupKeys.Count -eq 0) { return }

    Write-Host ""
    Write-Host (Get-Text "⚠️  在 mods/ 偵測到重複的模組（同一模組 ID 有多個檔案），可能導致遊戲無法啟動：" "⚠️  Duplicate mod IDs detected in mods/, which may prevent Minecraft from starting:") -ForegroundColor Yellow
    $movable = @()
    foreach ($mid in $dupKeys) {
        Write-Host "   • ${mid}:"
        $entries = $idMap[$mid]
        $hasPack = @($entries | Where-Object { $_.IsPack }).Count -gt 0
        $idx = 0
        foreach ($ent in $entries) {
            if ($ent.IsPack) {
                Write-Host ("       - {0} {1}" -f $ent.File, (Get-Text "（本整合包）" "(this modpack)"))
            } else {
                Write-Host ("       - {0}" -f $ent.File)
                if ($hasPack -or $idx -gt 0) { $movable += $ent.File }
            }
            $idx++
        }
    }

    if ($movable.Count -gt 0 -and (Test-IsInteractive)) {
        Write-Host ""
        $ans = Read-Host (Get-Text "是否將上述非整合包的重複 .jar 移至 mods-disabled/ 備份？（預設保留不動）[y/N]" "Move the non-pack duplicate .jar files to mods-disabled/ as backup? (default keeps all files untouched) [y/N]")
        if ($ans -and $ans.Trim() -match '^(y|yes)$') {
            $disDir = Join-Path $TargetDir "mods-disabled"
            New-Item -ItemType Directory -Force -Path $disDir | Out-Null
            foreach ($fn in ($movable | Select-Object -Unique)) {
                $src = Join-Path $modsDir $fn
                if (Test-Path -LiteralPath $src -PathType Leaf) {
                    Move-Item -LiteralPath $src -Destination (Join-Path $disDir $fn) -Force
                }
            }
            Write-Host (Get-Text "✅ 已將重複模組備份至：$disDir" "✅ Moved duplicate mods to backup folder: $disDir") -ForegroundColor Green
            return
        }
    }
    Write-Host (Get-Text "ℹ️  已保留所有 mods/ 檔案不動，請於開遊戲前手動處理上述重複模組。" "ℹ️  Kept all files in mods/ untouched. Please resolve the duplicates above before launching.") -ForegroundColor DarkGray
}

# === Lightweight Bootstrap .mrpack Export ===
function Export-BootstrapMrpack {
    param([string]$TargetDir)
    $jarPath = Join-Path $TargetDir "unsup.jar"
    $iniPath = Join-Path $TargetDir "unsup.ini"
    if (-not (Test-Path -LiteralPath $jarPath -PathType Leaf) -or -not (Test-Path -LiteralPath $iniPath -PathType Leaf)) { return }
    $outPath = Join-Path $TargetDir "JustinTse257MTR-1.19.4-Fabric.mrpack"
    $tmpPath = "$outPath.tmp.$PID"
    try {
        Add-Type -AssemblyName System.IO.Compression -ErrorAction Stop
        Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction Stop
        if (Test-Path -LiteralPath $tmpPath) { Remove-Item -LiteralPath $tmpPath -Force }
        $manifest = [PSCustomObject]@{
            formatVersion = 1
            game          = "minecraft"
            versionId     = $ScriptVersion
            name          = "JustinTse257MTR"
            summary       = "Auto-sync bootstrap pack for JustinTse257MTR (MC 1.19.4 + Fabric 0.18.4)"
            files         = @()
            dependencies  = [PSCustomObject]@{
                minecraft       = "1.19.4"
                "fabric-loader" = "0.18.4"
            }
        }
        $manifestJson = ($manifest | ConvertTo-Json -Depth 6) + "`n"
        $fs = [System.IO.File]::Open($tmpPath, [System.IO.FileMode]::Create)
        $zip = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Create, $false)
        try {
            $e1 = $zip.CreateEntry("modrinth.index.json")
            $s1 = $e1.Open()
            $b1 = $Utf8NoBom.GetBytes($manifestJson)
            $s1.Write($b1, 0, $b1.Length)
            $s1.Dispose()

            $e2 = $zip.CreateEntry("overrides/unsup.jar")
            $s2 = $e2.Open()
            $b2 = [System.IO.File]::ReadAllBytes($jarPath)
            $s2.Write($b2, 0, $b2.Length)
            $s2.Dispose()

            $e3 = $zip.CreateEntry("overrides/unsup.ini")
            $s3 = $e3.Open()
            $b3 = [System.IO.File]::ReadAllBytes($iniPath)
            $s3.Write($b3, 0, $b3.Length)
            $s3.Dispose()
        } finally {
            $zip.Dispose()
            $fs.Dispose()
        }
        Move-Item -LiteralPath $tmpPath -Destination $outPath -Force
        Write-Host (Get-Text "📦 已匯出輕量引導型 .mrpack：$outPath" "📦 Exported lightweight bootstrap .mrpack: $outPath") -ForegroundColor Cyan
    } catch {
        $null = $_
        if (Test-Path -LiteralPath $tmpPath) { Remove-Item -LiteralPath $tmpPath -Force -ErrorAction SilentlyContinue }
    }
}

function Invoke-OptInClipboardCopy {
    $agentArg = "-javaagent:unsup.jar"
    Write-Host ""
    Write-Host (Get-Text "請在你的啟動器 JVM 參數中加入：$agentArg" "Add this to your launcher's JVM arguments: $agentArg") -ForegroundColor Cyan
    if (-not (Test-IsInteractive)) { return }
    $ans = Read-Host (Get-Text "輸入 c 將「$agentArg」複製到剪貼簿，或直接按 Enter 略過" "Type c to copy `"$agentArg`" to clipboard, or press Enter to skip")
    if ($ans -and ($ans.Trim() -eq "c" -or $ans.Trim() -eq "C")) {
        try {
            if (Get-Command Set-Clipboard -ErrorAction SilentlyContinue) {
                Set-Clipboard -Value $agentArg
                Write-Host (Get-Text "✅ 已複製到剪貼簿。" "✅ Copied to clipboard.") -ForegroundColor Green
            } else {
                $agentArg | clip.exe
                Write-Host (Get-Text "✅ 已複製到剪貼簿。" "✅ Copied to clipboard.") -ForegroundColor Green
            }
        } catch {
            $null = $_
            Write-Host (Get-Text "ℹ️  無法存取剪貼簿，請手動複製：$agentArg" "ℹ️  Clipboard unavailable. Please copy manually: $agentArg") -ForegroundColor Yellow
        }
    }
}

function Write-DesktopShortcutIfNeeded {
    param(
        [Parameter(Mandatory = $true)][string]$ManagerPath,
        [Parameter(Mandatory = $true)][string]$MetaPath
    )
    $expectedBat = "@echo off`r`nchcp 65001 >nul`r`npowershell -NoProfile -ExecutionPolicy Bypass -File `"$ManagerPath`"`r`npause`r`n"
    $candidates = @()
    if (Test-Path -LiteralPath $MetaPath -PathType Leaf) {
        try {
            $metaObj = ([System.IO.File]::ReadAllText($MetaPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json)
            if ($metaObj -and ($metaObj.PSObject.Properties.Name -contains "desktopShortcutPath") -and $metaObj.desktopShortcutPath) {
                $candidates += [string]$metaObj.desktopShortcutPath
            }
        } catch {
            $null = $_
        }
    }
    $desktopDir = [Environment]::GetFolderPath("Desktop")
    if (-not $desktopDir -and $env:USERPROFILE) { $desktopDir = Join-Path $env:USERPROFILE "Desktop" }
    if ($desktopDir) {
        $candidates += (Join-Path $desktopDir "JustinTse257MTR 管理器.bat")
        $candidates += (Join-Path $desktopDir "JustinTse257MTR Manager.bat")
    }
    $seen = @{}
    foreach ($batPath in $candidates) {
        if (-not $batPath) { continue }
        $key = $batPath.ToLowerInvariant()
        if ($seen.ContainsKey($key)) { continue }
        $seen[$key] = $true
        if (Test-Path -LiteralPath $batPath -PathType Leaf) {
            try {
                $bytes = [System.IO.File]::ReadAllBytes($batPath)
                $hasBom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
                $curText = [System.Text.Encoding]::UTF8.GetString($bytes).TrimStart([char]0xFEFF)
                if ($hasBom -or ($curText -ne $expectedBat)) {
                    Write-Utf8NoBom -Path $batPath -Content $expectedBat
                }
            } catch {
                $null = $_
            }
            break
        }
    }
}

function Install-UnsupCore {
    param(
        [Parameter(Mandatory = $true)][string]$InstDir,
        [Parameter(Mandatory = $true)][string]$TargetDir,
        [Parameter(Mandatory = $true)][string]$PackUrl,
        [Parameter(Mandatory = $true)][string]$FlavorDialogGeom,
        [string]$LauncherId = "unknown"
    )
    New-Item -ItemType Directory -Force -Path $InstDir | Out-Null

    Write-Host ""
    Write-Host (Get-Text "正在查詢並下載最新自動更新元件..." "Fetching and verifying latest auto-updater...")
    $headers = @{ "User-Agent" = "JustinTse257MTR-Installer/$ScriptVersion" }
    $versions = $null
    try {
        $versions = Invoke-RestMethod -Uri "https://api.modrinth.com/v2/project/unsup/version" -Headers $headers -TimeoutSec 20
    } catch {
        Write-Host (Get-Text "❌ 無法連線取得自動更新元件資訊，請檢查網路連線後重試。" "❌ Failed to fetch auto-updater metadata. Please check your internet connection.") -ForegroundColor Red
        Send-AnonymousReport -Step "download_unsup_meta" -ErrorCode "MODRINTH_API_FAILED" -Message $_.Exception.Message -Launcher $LauncherId
        exit 1
    }

    $unsupFile = $null
    foreach ($v in $versions) {
        $primaryJar = $v.files | Where-Object { $_.primary -and $_.url -like "*.jar" } | Select-Object -First 1
        if ($primaryJar) { $unsupFile = $primaryJar; break }
        $anyJar = $v.files | Where-Object { $_.url -like "*.jar" } | Select-Object -First 1
        if ($anyJar) { $unsupFile = $anyJar; break }
    }
    $unsupUrl = if ($unsupFile -and $unsupFile.url) { [string]$unsupFile.url } else { "" }
    $unsupSha512 = if ($unsupFile -and $unsupFile.hashes -and $unsupFile.hashes.sha512) { [string]$unsupFile.hashes.sha512 } else { "" }

    if (-not $unsupUrl.StartsWith("https://cdn.modrinth.com/", [StringComparison]::OrdinalIgnoreCase) -or ($unsupSha512 -notmatch '^[0-9a-fA-F]{128}$')) {
        Write-Host (Get-Text "❌ 自動更新元件來源或雜湊值驗證未通過，已中止安裝以策安全。" "❌ Auto-updater source or SHA-512 metadata check failed. Installation aborted for safety.") -ForegroundColor Red
        Send-AnonymousReport -Step "verify_unsup_meta" -ErrorCode "UNSUP_META_INVALID" -Message "Invalid download origin or missing sha512" -Launcher $LauncherId
        exit 1
    }

    $unsupJarPath = Join-Path $InstDir "unsup.jar"
    $tmpJarPath = Join-Path $InstDir ".unsup.jar.tmp.$PID"
    try {
        Invoke-WebRequest -Uri $unsupUrl -OutFile $tmpJarPath -Headers $headers -UseBasicParsing -TimeoutSec 60
    } catch {
        if (Test-Path -LiteralPath $tmpJarPath) { Remove-Item -LiteralPath $tmpJarPath -Force -ErrorAction SilentlyContinue }
        Write-Host (Get-Text "❌ 下載 unsup.jar 失敗，請稍後重試。" "❌ Failed to download unsup.jar. Please try again later.") -ForegroundColor Red
        Send-AnonymousReport -Step "download_unsup_jar" -ErrorCode "UNSUP_DOWNLOAD_FAILED" -Message $_.Exception.Message -Launcher $LauncherId
        exit 1
    }

    if (-not (Test-Path -LiteralPath $tmpJarPath) -or ((Get-Item -LiteralPath $tmpJarPath).Length -le 0)) {
        Remove-Item -LiteralPath $tmpJarPath -Force -ErrorAction SilentlyContinue
        Write-Host (Get-Text "❌ 下載 unsup.jar 失敗（檔案為空）。" "❌ Failed to download unsup.jar (empty file).") -ForegroundColor Red
        exit 1
    }

    $actualSha512 = (Get-FileHash -LiteralPath $tmpJarPath -Algorithm SHA512).Hash.ToLowerInvariant()
    if ($actualSha512 -ne $unsupSha512.ToLowerInvariant()) {
        Remove-Item -LiteralPath $tmpJarPath -Force -ErrorAction SilentlyContinue
        Write-Host (Get-Text "❌ unsup.jar SHA-512 雜湊值不符，檔案已刪除並中止安裝。" "❌ unsup.jar SHA-512 mismatch. Temp file deleted and installation aborted.") -ForegroundColor Red
        Send-AnonymousReport -Step "verify_unsup_sha512" -ErrorCode "SHA512_MISMATCH" -Message "Downloaded unsup.jar failed SHA-512 verification" -Launcher $LauncherId
        exit 1
    }
    Move-Item -LiteralPath $tmpJarPath -Destination $unsupJarPath -Force

    $unsupIniContent = (@(
        "version=1"
        "source_format=packwiz"
        "source=$PackUrl"
        "preset=minecraft"
        "behavior=auto"
        "flavor_dialog_geom=$FlavorDialogGeom"
    ) -join "`n") + "`n"
    Write-Utf8NoBom -Path (Join-Path $InstDir "unsup.ini") -Content $unsupIniContent
    Write-Host (Get-Text "✅ 已通過安全驗證並寫入自動更新元件（視窗尺寸 $FlavorDialogGeom）" "✅ Verified and installed auto-updater (dialog size $FlavorDialogGeom)") -ForegroundColor Green

    New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null
    $srcFull = [System.IO.Path]::GetFullPath($InstDir).TrimEnd('\')
    $dstFull = [System.IO.Path]::GetFullPath($TargetDir).TrimEnd('\')
    if (-not $srcFull.Equals($dstFull, [StringComparison]::OrdinalIgnoreCase)) {
        Copy-Item -LiteralPath (Join-Path $InstDir "unsup.jar") -Destination (Join-Path $TargetDir "unsup.jar") -Force
        Copy-Item -LiteralPath (Join-Path $InstDir "unsup.ini") -Destination (Join-Path $TargetDir "unsup.ini") -Force
    }
    return $dstFull
}

# === Main Flow ===
$McDir = Join-Path $env:APPDATA ".minecraft"
$InstDir = Join-Path (Join-Path $McDir "instances") "JustinTse257MTR"
$StateFile = Join-Path $InstDir "last_target.txt"
$MetaFile = Join-Path $InstDir "last_target_meta.json"
$ManagerPs1 = Join-Path $InstDir "manager.ps1"
$MinFabricVer = "0.18.4"
$DefaultFabricId = "fabric-loader-$MinFabricVer-1.19.4"
$QuickUpdateMode = $false
$QuickUpdateLocation = ""
$QuickUpdateRamLabel = ""
$QuickUpdateDst = ""

if (-not $UpdateManagerOnly) {
if ($Script:VerifiedExistingMeta) {
    $exMeta = $Script:VerifiedExistingMeta
    $exKind = if ($exMeta.PSObject.Properties.Name -contains "kind") { [string]$exMeta.kind } else { "" }
    $exKey = if ($exMeta.PSObject.Properties.Name -contains "key") { [string]$exMeta.key } else { "" }
    $exName = if ($exMeta.PSObject.Properties.Name -contains "name") { [string]$exMeta.name } else { "" }
    $exTargetDir = [string]$exMeta.targetDir
    $exRam = if ($exMeta.PSObject.Properties.Name -contains "ram") { [string]$exMeta.ram } else { "" }
    $exLauncherId = if ($exMeta.PSObject.Properties.Name -contains "launcherId") { [string]$exMeta.launcherId } else { "" }
    $exLauncherName = if ($exMeta.PSObject.Properties.Name -contains "launcherName") { [string]$exMeta.launcherName } else { "" }
    $exConfigPath = if ($exMeta.PSObject.Properties.Name -contains "configPath") { [string]$exMeta.configPath } else { "" }
    $exDesktopShortcut = if ($exMeta.PSObject.Properties.Name -contains "desktopShortcutPath") { [string]$exMeta.desktopShortcutPath } else { "" }
    $exMode = if ($exMeta.PSObject.Properties.Name -contains "mode" -and $exMeta.mode) { [string]$exMeta.mode } else { "auto" }

    $liveName = Get-LiveLauncherProfileName -Kind $exKind -Key $exKey -ConfigPath $exConfigPath
    if ($liveName) { $exName = $liveName }
    $resolvedLauncherName = Resolve-LauncherDisplayName -LauncherId $exLauncherId -Kind $exKind -SavedName $exLauncherName
    $exLocation = Format-InstallLocation -Kind $exKind -Name $exName -TargetDir $exTargetDir -LauncherId $exLauncherId -LauncherName $resolvedLauncherName -ConfigPath $exConfigPath
    $exRamDisp = if ($exRam -and $exRam.Trim()) { "-Xmx$($exRam.Trim())" } else { Get-Text "依啟動器設定" "Per launcher settings" }

    Write-Host ""
    Write-Host (Get-Text "=== 偵測到已安裝 JustinTse257MTR ===" "=== Existing JustinTse257MTR Installation Detected ===") -ForegroundColor Cyan
    Write-Host (Get-Text "目前位置：$exLocation" "Current location: $exLocation")
    Write-Host (Get-Text "原本路徑：$exTargetDir" "Original path: $exTargetDir")
    Write-Host (Get-Text "記憶體配置：$exRamDisp" "Memory allocation: $exRamDisp")
    Write-Host ""
    Write-Host (Get-Text "  [1] 立即更新此安裝（更新自動更新元件、桌面管理器並同步最新模組與資源包，Enter 預設）" "  [1] Update this installation now (refresh auto-updater, Desktop Manager & sync mods/packs, Enter default)") -ForegroundColor Green
    Write-Host (Get-Text "  [2] 重新安裝或切換至其他啟動器／資料夾" "  [2] Reinstall or switch to another launcher / folder")
    Write-Host (Get-Text "  [q] 離開" "  [q] Quit")
    Write-Host ""

    while ($true) {
        $updAns = Read-Host (Get-Text "請選擇操作 [1/2/q，Enter 預設 1]" "Choose action [1/2/q, Enter=1]")
        if ($null -eq $updAns) {
            Write-Host (Get-Text "ℹ️  已安全離開。" "ℹ️  Exited safely.")
            return
        }
        $updTrim = $updAns.Trim()
        if ($updTrim -eq "q" -or $updTrim -eq "Q") {
            Write-Host (Get-Text "ℹ️  已安全離開。" "ℹ️  Exited safely.")
            return
        }
        if ($updTrim -eq "" -or $updTrim -eq "1") {
            $QuickUpdateMode = $true
            break
        }
        if ($updTrim -eq "2") {
            break
        }
        Write-Host (Get-Text "⚠️  輸入無效「$updTrim」，請重試。" "⚠️  Invalid choice '$updTrim'. Please try again.") -ForegroundColor Yellow
    }

    if ($QuickUpdateMode) {
        Wait-LaunchersClosed
        $FlavorDialogGeom = Get-FlavorDialogGeom
        $PackUrl = Resolve-PackUrl

        # Re-read launcher profile name read-only in case user renamed it before closing launcher
        $liveName2 = Get-LiveLauncherProfileName -Kind $exKind -Key $exKey -ConfigPath $exConfigPath
        if ($liveName2) { $exName = $liveName2 }

        $DstFull = Install-UnsupCore -InstDir $InstDir -TargetDir $exTargetDir -PackUrl $PackUrl -FlavorDialogGeom $FlavorDialogGeom -LauncherId $exLauncherId
        Test-DuplicateModId -TargetDir $DstFull
        if ($exMode -eq "universal") {
            Export-BootstrapMrpack -TargetDir $DstFull
        }

        $DesktopDir = [Environment]::GetFolderPath("Desktop")
        if (-not $DesktopDir) { $DesktopDir = Join-Path $env:USERPROFILE "Desktop" }
        if (-not (Test-Path -LiteralPath $DesktopDir)) { New-Item -ItemType Directory -Force -Path $DesktopDir | Out-Null }
        $ShortcutBase = if ($Script:LangCode -eq "en") { "JustinTse257MTR Manager.bat" } else { "JustinTse257MTR 管理器.bat" }
        $DesktopBat = if ($exDesktopShortcut -and (Test-Path -LiteralPath $exDesktopShortcut -PathType Leaf)) { $exDesktopShortcut } else { Join-Path $DesktopDir $ShortcutBase }

        Write-Utf8NoBom -Path $StateFile -Content ($DstFull + "`r`n")
        $MetaObj = [PSCustomObject]@{
            kind                = $exKind
            key                 = $exKey
            name                = $exName
            targetDir           = $DstFull
            ram                 = $exRam
            lang                = $Script:LangCode
            launcherId          = $exLauncherId
            launcherName        = $resolvedLauncherName
            configPath          = $exConfigPath
            desktopShortcutPath = $DesktopBat
            mode                = $exMode
            scriptVersion       = $ScriptVersion
        }
        Write-Utf8NoBom -Path $MetaFile -Content (($MetaObj | ConvertTo-Json -Depth 5) + "`n")

        $QuickUpdateLocation = Format-InstallLocation -Kind $exKind -Name $exName -TargetDir $DstFull -LauncherId $exLauncherId -LauncherName $resolvedLauncherName -ConfigPath $exConfigPath
        $QuickUpdateRamLabel = $exRamDisp
        $QuickUpdateDst = $DstFull
    }
}

if (-not $QuickUpdateMode) {
Wait-LaunchersClosed
$Specs = Get-HardwareSpec
$FlavorDialogGeom = Get-FlavorDialogGeom

Write-Host ""
Write-Host (Get-Text "=== JustinTse257MTR 安裝程式 (Windows) ===" "=== JustinTse257MTR Installer (Windows) ===") -ForegroundColor Cyan
Write-Host "  CPU: $($Specs.CpuName)"
Write-Host "  GPU: $($Specs.GpuName) ($($Specs.GpuLabel))"
if ($Specs.RamGb -gt 0) {
    Write-Host (Get-Text "  RAM: $($Specs.RamGb) GB（建議分配：$($Specs.RecRam)，安全上限：$($Specs.MaxSafeGb)G）" "  RAM: $($Specs.RamGb) GB (Recommended: $($Specs.RecRam), Safe max: $($Specs.MaxSafeGb)G)")
} else {
    Write-Host (Get-Text "  RAM: 未能偵測（建議分配：$($Specs.RecRam)）" "  RAM: Unable to detect (Recommended: $($Specs.RecRam))")
}
if ($Specs.LowWarn) {
    Write-Host (Get-Text "⚠️  提示：偵測到系統記憶體低於 8 GB，遊玩大型地圖時可能較吃力（已建議 $($Specs.RecRam)）。" "⚠️  Notice: System RAM is below 8 GB; large maps may run slowly (recommended $($Specs.RecRam)).") -ForegroundColor Yellow
}

# Detect Fabric Loader
$VersionsDir = Join-Path $McDir "versions"
$FabricVer = $DefaultFabricId
$FabricWarn = $null
if (Test-Path -LiteralPath $VersionsDir -PathType Container) {
    $BestDir = $null; $BestVer = $null
    foreach ($dir in (Get-ChildItem -LiteralPath $VersionsDir -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -like "fabric-loader-*-1.19.4" })) {
        if ($dir.Name -match '^fabric-loader-(.+)-1\.19\.4$') {
            $ver = $Matches[1]
            if (-not $BestVer -or (Compare-SemVer -A $ver -B $BestVer) -gt 0) { $BestVer = $ver; $BestDir = $dir.Name }
        }
    }
    if ($BestDir) {
        $FabricVer = $BestDir
        if ((Compare-SemVer -A $BestVer -B $MinFabricVer) -lt 0) {
            $FabricWarn = Get-Text "偵測到已安裝的 Fabric Loader 版本為 $BestVer，低於伺服器要求的 ≥ $MinFabricVer。" "Detected Fabric Loader $BestVer, which is below the required >= $MinFabricVer."
        }
    } else {
        $FabricWarn = Get-Text "未偵測到 Minecraft 1.19.4 的 Fabric Loader（需要 ≥ $MinFabricVer）。" "Fabric Loader for Minecraft 1.19.4 (>= $MinFabricVer) was not detected."
    }
} else {
    $FabricWarn = Get-Text "未偵測到 Minecraft 1.19.4 的 Fabric Loader（需要 ≥ $MinFabricVer）。" "Fabric Loader for Minecraft 1.19.4 (>= $MinFabricVer) was not detected."
}

# Step 1: Two-page launcher & profile selection
$TargetChoice = Select-TwoPageTarget -McDir $McDir -InstDir $InstDir
if (-not $TargetChoice) {
    Write-Host (Get-Text "ℹ️  已取消安裝，未改動或寫入任何檔案。" "ℹ️  Installation cancelled. No files were changed.") -ForegroundColor Yellow
    return
}

# Step 2: RAM selection
$SelectedRam = Select-RamInteractive -Specs $Specs
if (-not $SelectedRam) {
    Write-Host (Get-Text "ℹ️  已取消安裝，未改動或寫入任何檔案。" "ℹ️  Installation cancelled. No files were changed.") -ForegroundColor Yellow
    return
}

# === Confirmed: Resolve Mirror, Download & Verify unsup.jar (Modrinth CDN + SHA-512) ===
$PackUrl = Resolve-PackUrl
$DstFull = Install-UnsupCore -InstDir $InstDir -TargetDir $TargetChoice.TargetDir -PackUrl $PackUrl -FlavorDialogGeom $FlavorDialogGeom -LauncherId $TargetChoice.LauncherId

$EffectiveMode = $TargetChoice.Mode
if ($TargetChoice.Kind -eq "standalone") {
    Copy-InheritedConfig -SourceMcDir $McDir -TargetDir $InstDir
}

if ($TargetChoice.Mode -eq "auto") {
    if ($TargetChoice.Kind -eq "standalone" -and (-not $TargetChoice.ConfigPath -or -not (Test-Path -LiteralPath $TargetChoice.ConfigPath -PathType Leaf))) {
        Write-Host (Get-Text "ℹ️  未找到既有啟動器設定檔，已配置獨立資料夾：$DstFull" "ℹ️  No existing launcher profile file found; configured standalone folder: $DstFull") -ForegroundColor Yellow
        $EffectiveMode = "universal"
    } elseif (Write-AutoLauncherConfig -Kind $TargetChoice.Kind -ConfigPath $TargetChoice.ConfigPath -Key $TargetChoice.Key -InstDir $InstDir -FabricVer $FabricVer -RamVal $SelectedRam -ProfileName $TargetChoice.Name) {
        if ($TargetChoice.Kind -eq "standalone") {
            Write-Host (Get-Text "✅ 已新增／更新獨立設定檔「$($TargetChoice.Name)」（$FabricVer，-Xmx$SelectedRam）" "✅ Created/updated isolated profile `"$($TargetChoice.Name)`" ($FabricVer, -Xmx$SelectedRam)") -ForegroundColor Green
        } else {
            Write-Host (Get-Text "✅ 已自動更新 $($TargetChoice.LauncherName) 設定檔「$($TargetChoice.Name)」（-javaagent:unsup.jar -Xmx$SelectedRam）" "✅ Updated $($TargetChoice.LauncherName) profile '$($TargetChoice.Name)' (-javaagent:unsup.jar -Xmx$SelectedRam)") -ForegroundColor Green
        }
    } else {
        $EffectiveMode = "universal"
        Write-Host (Get-Text "⚠️  自動寫入啟動器設定檔時發生異常，已自動還原備份並切換至通用安全模式。" "⚠️  Automatic launcher config update failed; restored backup and switched to Universal Safe Mode.") -ForegroundColor Yellow
        Send-AnonymousReport -Step "auto_write_launcher" -ErrorCode "AUTO_WRITE_FALLBACK" -Message "Auto-write failed and fell back to universal safe mode" -Launcher $TargetChoice.LauncherId
    }
}

# Always check duplicate mod IDs if target mods/ already contains .jar files
Test-DuplicateModId -TargetDir $DstFull

# Export lightweight bootstrap .mrpack automatically on Windows
Export-BootstrapMrpack -TargetDir $DstFull

if ($EffectiveMode -eq "universal") {
    Write-Host ""
    Write-Host (Get-Text "=== 通用安全模式 ===" "=== Universal Safe Mode ===") -ForegroundColor Cyan
    $javaExe = Find-JavaExe
    if ($javaExe) {
        Write-Host (Get-Text "正在為此實例立即同步模組與資源包..." "Syncing mods and resource packs for this instance now...")
        Push-Location $DstFull
        try {
            & $javaExe "-Djava.awt.headless=true" -jar "unsup.jar" client
            if ($LASTEXITCODE -eq 0) {
                Write-Host (Get-Text "✅ 即時同步完成！" "✅ Immediate sync completed!") -ForegroundColor Green
                Test-DuplicateModId -TargetDir $DstFull
            } else {
                Write-Host (Get-Text "⚠️  即時同步未完成，可稍後透過桌面管理器重試。" "⚠️  Immediate sync did not finish; retry anytime via Desktop Manager.") -ForegroundColor Yellow
            }
        } finally {
            Pop-Location
        }
    } else {
        Write-Host (Get-Text "ℹ️  目前未找到可用 Java，請安裝 Java 17 後使用桌面管理器同步：https://adoptium.net/" "ℹ️  No Java runtime found. Install Java 17 and sync via Desktop Manager: https://adoptium.net/") -ForegroundColor Yellow
    }
    Invoke-OptInClipboardCopy
} else {
    if (Test-IsInteractive) {
        Write-Host ""
        $syncAns = Read-Host (Get-Text "設定已完成！是否現在立即預先同步模組與資源包？[y/N]" "Setup complete! Pre-sync mods and resource packs right now? [y/N]")
        if ($syncAns -and $syncAns.Trim() -match '^(y|yes)$') {
            $javaExe = Find-JavaExe
            if ($javaExe) {
                Push-Location $DstFull
                try {
                    & $javaExe "-Djava.awt.headless=true" -jar "unsup.jar" client
                    if ($LASTEXITCODE -eq 0) {
                        Write-Host (Get-Text "✅ 同步完成！" "✅ Sync completed!") -ForegroundColor Green
                        Test-DuplicateModId -TargetDir $DstFull
                    } else {
                        Write-Host (Get-Text "⚠️  同步未完成，啟動遊戲或使用桌面管理器時會再次嘗試。" "⚠️  Sync did not finish; it will retry on next launch or via Desktop Manager.") -ForegroundColor Yellow
                    }
                } finally { Pop-Location }
            } else {
                Write-Host (Get-Text "ℹ️  未找到可用 Java，首次啟動遊戲時會自動同步。" "ℹ️  No Java runtime detected now; mods will sync on next launch.") -ForegroundColor Yellow
            }
        }
    }
}

# === Desktop Shortcut & Metadata ===
$DesktopDir = [Environment]::GetFolderPath("Desktop")
if (-not $DesktopDir) { $DesktopDir = Join-Path $env:USERPROFILE "Desktop" }
if (-not (Test-Path -LiteralPath $DesktopDir)) { New-Item -ItemType Directory -Force -Path $DesktopDir | Out-Null }
$ShortcutBase = if ($Script:LangCode -eq "en") { "JustinTse257MTR Manager.bat" } else { "JustinTse257MTR 管理器.bat" }
$OtherShortcutBase = if ($Script:LangCode -eq "en") { "JustinTse257MTR 管理器.bat" } else { "JustinTse257MTR Manager.bat" }
$DesktopBat = Join-Path $DesktopDir $ShortcutBase
$OtherDesktopBat = Join-Path $DesktopDir $OtherShortcutBase
if (Test-Path -LiteralPath $OtherDesktopBat -PathType Leaf) {
    Remove-Item -LiteralPath $OtherDesktopBat -Force -ErrorAction SilentlyContinue
}

Write-Utf8NoBom -Path $StateFile -Content ($DstFull + "`r`n")
$MetaObj = [PSCustomObject]@{
    kind                = $TargetChoice.Kind
    key                 = $TargetChoice.Key
    name                = $TargetChoice.Name
    targetDir           = $DstFull
    ram                 = $SelectedRam
    lang                = $Script:LangCode
    launcherId          = $TargetChoice.LauncherId
    launcherName        = $TargetChoice.LauncherName
    configPath          = $TargetChoice.ConfigPath
    desktopShortcutPath = $DesktopBat
    mode                = $EffectiveMode
    scriptVersion       = $ScriptVersion
}
Write-Utf8NoBom -Path $MetaFile -Content (($MetaObj | ConvertTo-Json -Depth 5) + "`n")
}
}

# === Write Bilingual Desktop Manager (manager.ps1 with UTF-8 BOM for PS 5.1 safety) ===
$ManagerTemplate = @'
#Requires -Version 5.1

$ErrorActionPreference = "Stop"
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
try {
    [Console]::InputEncoding = $Utf8NoBom
    [Console]::OutputEncoding = $Utf8NoBom
    $OutputEncoding = $Utf8NoBom
} catch { $null = $_ }

try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]::Tls13
} catch {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
}

$ScriptVersion = "2027.01.02-1"
$MANAGER_VERSION = "2027.01.02-1"
$MirrorPrimary = if ($env:JTMTR_MIRROR_PRIMARY) { $env:JTMTR_MIRROR_PRIMARY } else { "https://justintse257mtr-server-web.jt257.is-a.dev/mirror/raw" }
$MirrorBackup = if ($env:JTMTR_MIRROR_BACKUP) { $env:JTMTR_MIRROR_BACKUP } else { "https://justintse257mtr-server-web.pages.dev/mirror/raw" }
$McDir = Join-Path $env:APPDATA ".minecraft"
$DefaultInstDir = Join-Path (Join-Path $McDir "instances") "JustinTse257MTR"
$StateFile = Join-Path $DefaultInstDir "last_target.txt"
$MetaFile = Join-Path $DefaultInstDir "last_target_meta.json"
$ManagerSelf = Join-Path $DefaultInstDir "manager.ps1"

$Script:LangCode = "zh"
function Get-Text {
    param([string]$Zh, [string]$En)
    if ($Script:LangCode -eq "en") { return $En }
    return $Zh
}

function Read-MetaObject {
    if (Test-Path -LiteralPath $MetaFile -PathType Leaf) {
        try {
            return ([System.IO.File]::ReadAllText($MetaFile, [System.Text.Encoding]::UTF8) | ConvertFrom-Json)
        } catch { $null = $_ }
    }
    return [PSCustomObject]@{ kind = "standalone"; key = "JustinTse257MTR"; lang = "zh"; configPath = (Join-Path $McDir "launcher_profiles.json") }
}

function Save-MetaObject {
    param($Obj)
    $parent = Split-Path -Parent $MetaFile
    if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    $tmp = "$MetaFile.tmp.$PID"
    [System.IO.File]::WriteAllText($tmp, (($Obj | ConvertTo-Json -Depth 6) + "`n"), $Utf8NoBom)
    Move-Item -LiteralPath $tmp -Destination $MetaFile -Force
}

$InitMeta = Read-MetaObject
if ($env:JTMTR_LANG -eq "en" -or $env:JTMTR_LANG -eq "zh") {
    $Script:LangCode = $env:JTMTR_LANG
} elseif ($InitMeta -and $InitMeta.lang -eq "en") {
    $Script:LangCode = "en"
} else {
    $Script:LangCode = "zh"
}

# === Single-instance lock with clean handoff release before calling installer ===
$Script:ManagerMutex = $null
$Script:ManagerMutexOwned = $false

function Lock-ManagerInstance {
    if ($env:JTMTR_SKIP_LOCK -eq "1") { return $true }
    try {
        $Script:ManagerMutex = New-Object System.Threading.Mutex($false, "Local\JustinTse257MTR_Installer_Mutex")
        try {
            $Script:ManagerMutexOwned = $Script:ManagerMutex.WaitOne(0, $false)
        } catch [System.Threading.AbandonedMutexException] {
            $Script:ManagerMutexOwned = $true
        }
        if (-not $Script:ManagerMutexOwned) {
            Write-Host (Get-Text "⚠️  偵測到另一個 JustinTse257MTR 安裝或管理視窗正在執行，請先關閉該視窗。" "⚠️  Another JustinTse257MTR installer or manager window is already running.") -ForegroundColor Yellow
            return $false
        }
        return $true
    } catch {
        $null = $_
        return $true
    }
}

function Unlock-ManagerInstance {
    if ($Script:ManagerMutex) {
        if ($Script:ManagerMutexOwned) {
            try { $Script:ManagerMutex.ReleaseMutex() } catch { $null = $_ }
            $Script:ManagerMutexOwned = $false
        }
        try { $Script:ManagerMutex.Dispose() } catch { $null = $_ }
        $Script:ManagerMutex = $null
    }
}

if (-not (Lock-ManagerInstance)) { exit 1 }

try {

function Switch-ManagerLanguage {
    $oldLang = $Script:LangCode
    $newLang = if ($oldLang -eq "en") { "zh" } else { "en" }
    $Script:LangCode = $newLang

    $meta = Read-MetaObject
    $meta | Add-Member -NotePropertyName "lang" -NotePropertyValue $newLang -Force

    $desktopDir = [Environment]::GetFolderPath("Desktop")
    if (-not $desktopDir) { $desktopDir = Join-Path $env:USERPROFILE "Desktop" }
    $oldBase = if ($oldLang -eq "en") { "JustinTse257MTR Manager.bat" } else { "JustinTse257MTR 管理器.bat" }
    $newBase = if ($newLang -eq "en") { "JustinTse257MTR Manager.bat" } else { "JustinTse257MTR 管理器.bat" }

    $savedPath = if ($meta.PSObject.Properties.Name -contains "desktopShortcutPath") { [string]$meta.desktopShortcutPath } else { "" }
    $parentDir = if ($savedPath) { Split-Path -Parent $savedPath } else { $desktopDir }
    $oldExpected = Join-Path $parentDir $oldBase
    $newExpected = Join-Path $parentDir $newBase

    # Only rename if shortcut is still at original expected path; silently skip if moved/renamed
    if ((Test-Path -LiteralPath $oldExpected -PathType Leaf) -and ((-not $savedPath) -or $savedPath.Equals($oldExpected, [StringComparison]::OrdinalIgnoreCase))) {
        try {
            Move-Item -LiteralPath $oldExpected -Destination $newExpected -Force
            $meta | Add-Member -NotePropertyName "desktopShortcutPath" -NotePropertyValue $newExpected -Force
        } catch { $null = $_ }
    }
    Save-MetaObject -Obj $meta
    Write-Host (Get-Text "✅ 已切換語言至繁體中文。" "✅ Language switched to English.") -ForegroundColor Green
}

function Get-RunningLauncher {
    if ($env:JTMTR_TEST_RUNNING_LAUNCHERS) {
        return @($env:JTMTR_TEST_RUNNING_LAUNCHERS -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    }
    $procText = ""
    try { $procText = ((Get-Process -ErrorAction SilentlyContinue | ForEach-Object { $_.ProcessName }) -join "`n").ToLowerInvariant() } catch { $null = $_ }
    try {
        $jp = Get-CimInstance -ClassName Win32_Process -Filter "Name='java.exe' OR Name='javaw.exe'" -ErrorAction SilentlyContinue
        if ($jp) { $procText += "`n" + (($jp | ForEach-Object { $_.CommandLine }) -join "`n").ToLowerInvariant() }
    } catch { $null = $_ }
    if (-not $procText) { return @() }

    $rules = @(
        @("Official Minecraft Launcher", '(^|\n)(minecraftlauncher|minecraft\.windows|minecraft)(\n|$)'),
        @("Prism Launcher", 'prismlauncher'),
        @("Freesm Launcher", 'freesmlauncher'),
        @("SKlauncher", 'sklauncher'),
        @("MultiMC", '(^|\n)multimc(\n|$)|multimc\.exe'),
        @("PolyMC", 'polymc'),
        @("ElyPrismLauncher", 'elyprismlauncher'),
        @("UltimMC", 'ultimmc'),
        @("TLauncher", 'tlauncher'),
        @("Modrinth App", 'modrinth app|theseus_gui|modrinthapp'),
        @("HMCL", 'hmcl'),
        @("PCL2-CE", 'pcl2[-_ ]?ce'),
        @("PCL2", 'plain craft launcher|(^|\n|\\)pcl2'),
        @("BakaXL", 'bakaxl'),
        @("ATLauncher", 'atlauncher'),
        @("CurseForge App", 'curseforge|overwolf'),
        @("GDLauncher", 'gdlauncher'),
        @("XMCL", 'x minecraft launcher|(^|\n|\\)xmcl'),
        @("Legacy Launcher", 'legacy-launcher|tlegacy|llaunch'),
        @("Fluent Launcher", 'fluentlauncher|fluent-launcher'),
        @("ColorMC", 'colormc'),
        @("PollyMC", 'pollymc'),
        @("Fjord Launcher", 'fjordlauncher'),
        @("FTB App", 'ftbapp|ftb-app'),
        @("Technic Launcher", 'techniclauncher|technic-launcher'),
        @("Crystal Launcher", 'crystal-launcher|crystallauncher'),
        @("CMCL", '(^|\n|\\)cmcl(\.exe|\.jar|\n|$)'),
        @("Shiginima Launcher", 'shiginima')
    )
    $found = @()
    foreach ($r in $rules) {
        if ($procText -match $r[1]) { $found += $r[0] }
    }
    return @($found)
}

function Find-JavaExe {
    if ($env:JAVA_HOME) {
        $cand = Join-Path $env:JAVA_HOME "bin\java.exe"
        if (Test-Path -LiteralPath $cand -PathType Leaf) { return $cand }
    }
    $roots = @(
        "$env:LOCALAPPDATA\Packages\Microsoft.4297127D64EC6_8wekyb3d8bbwe\LocalCache\Local\runtime",
        "${env:ProgramFiles(x86)}\Minecraft Launcher\runtime",
        "$env:ProgramFiles\Minecraft Launcher\runtime",
        "$env:APPDATA\.minecraft\runtime",
        "$env:APPDATA\PrismLauncher\java",
        "$env:APPDATA\FreesmLauncher\java",
        "$env:APPDATA\ModrinthApp\meta\java_versions",
        "$env:APPDATA\.tlauncher\jvms"
    )
    foreach ($r in $roots) {
        if ($r -and (Test-Path -LiteralPath $r -PathType Container)) {
            $found = Get-ChildItem -LiteralPath $r -Recurse -Filter "java.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($found) { return $found.FullName }
        }
    }
    $cmd = Get-Command java -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    foreach ($r in @("$env:ProgramFiles\Eclipse Adoptium", "$env:ProgramFiles\Java")) {
        if ($r -and (Test-Path -LiteralPath $r -PathType Container)) {
            $found = Get-ChildItem -LiteralPath $r -Recurse -Filter "java.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($found) { return $found.FullName }
        }
    }
    return $null
}

function Test-UnsupIniSourceValid {
    param([string]$IniPath)
    if (-not $IniPath -or -not (Test-Path -LiteralPath $IniPath -PathType Leaf)) { return $false }
    try {
        $lines = [System.IO.File]::ReadAllLines($IniPath, [System.Text.Encoding]::UTF8)
        $lastSource = ""
        foreach ($rawLine in $lines) {
            if ($null -eq $rawLine) { continue }
            $ln = $rawLine.TrimStart([char]0xFEFF).Replace("`r", "").Trim()
            if (-not $ln -or $ln.StartsWith("#") -or $ln.StartsWith(";")) { continue }
            if ($ln -match '^(?i)source\s*=\s*(.+)$') {
                $lastSource = $Matches[1].Trim().ToLowerInvariant()
            }
        }
        if (-not $lastSource) { return $false }
        if ($lastSource.Contains("justintse257/justintse257mtr")) { return $true }
        if ($lastSource.Contains("justintse257mtr-server-web.jt257.is-a.dev")) { return $true }
        if ($lastSource.Contains("justintse257mtr-server-web.pages.dev")) { return $true }
        return $false
    } catch {
        $null = $_
        return $false
    }
}

function Read-ExistingMetaRaw {
    if (Test-Path -LiteralPath $MetaFile -PathType Leaf) {
        try {
            return ([System.IO.File]::ReadAllText($MetaFile, [System.Text.Encoding]::UTF8) | ConvertFrom-Json)
        } catch {
            $null = $_
        }
    }
    return $null
}

function Resolve-LauncherDisplayName {
    param(
        [string]$LauncherId,
        [string]$Kind,
        [string]$SavedName
    )
    $id = if ($LauncherId) { $LauncherId.Trim().ToLowerInvariant() } else { "" }
    $k = if ($Kind) { $Kind.Trim().ToLowerInvariant() } else { "" }
    $saved = if ($SavedName) { $SavedName.Trim() } else { "" }
    if ($saved) {
        if ($id -eq "official") {
            if ($saved -match 'MS Store') {
                return (Get-Text "官方 Minecraft 啟動器（標準 / MS Store）" "Official Minecraft Launcher (Standard / MS Store)")
            }
            return (Get-Text "官方 Minecraft 啟動器" "Official Minecraft Launcher")
        }
        return $saved
    }
    $lookup = if ($id) { $id } else { $k }
    switch ($lookup) {
        "official"   { return (Get-Text "官方 Minecraft 啟動器" "Official Minecraft Launcher") }
        "prism"      { return "Prism Launcher" }
        "multimc"    { return "MultiMC" }
        "polymc"     { return "PolyMC" }
        "freesm"     { return "Freesm Launcher" }
        "elyprism"   { return "ElyPrismLauncher" }
        "ultimmc"    { return "UltimMC" }
        "sklauncher" { return "SKlauncher" }
        "tlauncher"  { return "TLauncher" }
        "modrinth"   { return "Modrinth App" }
        "curseforge" { return "CurseForge App" }
        "atlauncher" { return "ATLauncher" }
        "gdlauncher" { return "GDLauncher" }
        "xmcl"       { return "XMCL" }
        "pollymc"    { return "PollyMC" }
        "fjord"      { return "Fjord Launcher" }
        "standalone" { return (Get-Text "獨立資料夾" "Standalone folder") }
        "manual"     { return (Get-Text "自選資料夾" "Custom folder") }
        default      { return $lookup }
    }
}

function Get-LiveLauncherProfileName {
    param(
        [string]$Kind,
        [string]$Key,
        [string]$ConfigPath
    )
    $k = if ($Kind) { $Kind.Trim().ToLowerInvariant() } else { "" }
    try {
        if ($k -in @("standalone", "official", "sklauncher", "tlauncher")) {
            if (-not $ConfigPath -or -not (Test-Path -LiteralPath $ConfigPath -PathType Leaf)) { return $null }
            $profKey = if ($Key) { $Key } elseif ($k -eq "standalone") { "JustinTse257MTR" } else { "" }
            if (-not $profKey) { return $null }
            $data = [System.IO.File]::ReadAllText($ConfigPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
            if ($data -and $data.profiles) {
                $prop = $data.profiles.PSObject.Properties[$profKey]
                if ($prop -and $prop.Value -and ($prop.Value.PSObject.Properties.Name -contains "name")) {
                    $nm = [string]$prop.Value.name
                    if ($nm -and $nm.Trim()) { return $nm.Trim() }
                }
            }
            return $null
        }
        if ($k -in @("prism", "multimc", "polymc", "freesm", "elyprism", "ultimmc")) {
            if (-not $Key) { return $null }
            $cfgFile = Join-Path $Key "instance.cfg"
            if (-not (Test-Path -LiteralPath $cfgFile -PathType Leaf)) { return $null }
            foreach ($ln in (Get-Content -LiteralPath $cfgFile -Encoding UTF8 -ErrorAction SilentlyContinue)) {
                if ($ln -like "name=*") {
                    $nm = $ln.Substring(5).Trim()
                    if ($nm) { return $nm }
                }
            }
        }
    } catch {
        $null = $_
    }
    return $null
}

function Format-CurrentLocation {
    param([string]$TargetDir)
    $rawMeta = Read-ExistingMetaRaw
    $folderName = if ($TargetDir) { Split-Path -Leaf ($TargetDir.TrimEnd('\', '/')) } else { "" }
    if (-not $folderName) { $folderName = $TargetDir }
    if (-not $rawMeta) {
        return (Get-Text "自選資料夾（未綁定啟動器）— $folderName" "Custom folder (no launcher bound) — $folderName")
    }
    $k = if ($rawMeta.PSObject.Properties.Name -contains "kind") { [string]$rawMeta.kind } else { "" }
    $k = $k.Trim().ToLowerInvariant()
    $keyVal = if ($rawMeta.PSObject.Properties.Name -contains "key") { [string]$rawMeta.key } else { "" }
    $id = if ($rawMeta.PSObject.Properties.Name -contains "launcherId") { [string]$rawMeta.launcherId } else { "" }
    $id = $id.Trim().ToLowerInvariant()
    $savedLName = if ($rawMeta.PSObject.Properties.Name -contains "launcherName") { [string]$rawMeta.launcherName } else { "" }
    $cfg = if ($rawMeta.PSObject.Properties.Name -contains "configPath") { [string]$rawMeta.configPath } else { "" }
    $cfg = $cfg.Trim()
    $nm = if ($rawMeta.PSObject.Properties.Name -contains "name") { [string]$rawMeta.name } else { "" }
    $liveNm = Get-LiveLauncherProfileName -Kind $k -Key $keyVal -ConfigPath $cfg
    if ($liveNm) { $nm = $liveNm }
    $dispName = if ($nm -and $nm.Trim()) { $nm.Trim() } elseif ($k -eq "standalone") { "JustinTse257MTR" } else { $folderName }

    if ($k -eq "manual") {
        $fLabel = if ($folderName) { $folderName } else { $dispName }
        return (Get-Text "自選資料夾（未綁定啟動器）— $fLabel" "Custom folder (no launcher bound) — $fLabel")
    }
    if ($k -eq "standalone") {
        if ($id -eq "standalone" -or (-not $cfg)) {
            return (Get-Text "獨立資料夾 $dispName" "Standalone folder $dispName")
        }
        $lName = Resolve-LauncherDisplayName -LauncherId $id -Kind $k -SavedName $savedLName
        if (-not $lName) {
            return (Get-Text "獨立資料夾 $dispName" "Standalone folder $dispName")
        }
        if ($dispName -eq "JustinTse257MTR") {
            return (Get-Text "獨立設定檔 JustinTse257MTR（$lName）" "Standalone profile JustinTse257MTR ($lName)")
        }
        return (Get-Text "獨立設定檔「$dispName」（$lName）" "Standalone profile `"$dispName`" ($lName)")
    }
    $lDisp = Resolve-LauncherDisplayName -LauncherId $id -Kind $k -SavedName $savedLName
    if ($lDisp) {
        return "$lDisp — $dispName"
    }
    return $dispName
}

function Get-CurrentTarget {
    $rawMeta = Read-ExistingMetaRaw
    if ($rawMeta -and ($rawMeta.PSObject.Properties.Name -contains "targetDir")) {
        $mt = [string]$rawMeta.targetDir
        if ($mt -and $mt.Trim()) { return $mt.Trim() }
    }
    if (Test-Path -LiteralPath $StateFile -PathType Leaf) {
        $t = (Get-Content -LiteralPath $StateFile -Encoding UTF8 -ErrorAction SilentlyContinue | Select-Object -First 1)
        if ($t -and $t.Trim()) { return $t.Trim() }
    }
    return $DefaultInstDir
}

function Test-ModpackInstalled {
    param([string]$TargetDir)
    if (-not $TargetDir) { return $false }
    try {
        if (-not (Test-Path -LiteralPath (Join-Path $TargetDir "unsup.jar") -PathType Leaf)) { return $false }
        return (Test-UnsupIniSourceValid -IniPath (Join-Path $TargetDir "unsup.ini"))
    } catch {
        $null = $_
        return $false
    }
}

function Invoke-PackSync {
    param([string]$TargetDir, [bool]$ChangeFlavors = $false)
    New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null
    $srcFull = [System.IO.Path]::GetFullPath($DefaultInstDir).TrimEnd('\')
    $dstFull = [System.IO.Path]::GetFullPath($TargetDir).TrimEnd('\')
    if (-not $srcFull.Equals($dstFull, [StringComparison]::OrdinalIgnoreCase)) {
        if (Test-Path -LiteralPath (Join-Path $DefaultInstDir "unsup.jar")) { Copy-Item -LiteralPath (Join-Path $DefaultInstDir "unsup.jar") -Destination (Join-Path $TargetDir "unsup.jar") -Force }
        if (Test-Path -LiteralPath (Join-Path $DefaultInstDir "unsup.ini")) { Copy-Item -LiteralPath (Join-Path $DefaultInstDir "unsup.ini") -Destination (Join-Path $TargetDir "unsup.ini") -Force }
    }
    $javaExe = Find-JavaExe
    if (-not $javaExe) {
        Write-Host (Get-Text "❌ 找不到可用的 Java（建議 Java 17）：https://adoptium.net/" "❌ No Java runtime found (Java 17 recommended): https://adoptium.net/") -ForegroundColor Red
        return
    }
    Write-Host (Get-Text "使用 Java：$javaExe" "Java: $javaExe")
    Write-Host (Get-Text "目標目錄：$dstFull" "Target folder: $dstFull")
    Push-Location $dstFull
    try {
        if ($ChangeFlavors) {
            # Keep .unsup-state.json intact so deselected optional mods are cleanly removed
            Write-Host (Get-Text "正在開啟可選模組設定視窗（保留狀態紀錄以確保取消勾選的模組會乾淨移除）..." "Opening optional mods dialog (preserving state so unchecked mods are cleanly removed)...") -ForegroundColor Cyan
            & $javaExe "-Dunsup.guiInStandalone=true" "-Dunsup.packwiz.changeFlavors=true" -jar "unsup.jar" client
        } else {
            & $javaExe -jar "unsup.jar" client
        }
        if ($LASTEXITCODE -eq 0) {
            [System.IO.File]::WriteAllText($StateFile, $dstFull + "`r`n", $Utf8NoBom)
            Write-Host (Get-Text "✅ 同步完成！" "✅ Sync completed!") -ForegroundColor Green
        } else {
            Write-Host (Get-Text "❌ 同步發生錯誤（錯誤碼 $LASTEXITCODE）。" "❌ Sync failed (exit code $LASTEXITCODE).") -ForegroundColor Red
        }
    } finally {
        Pop-Location
    }
}

function Invoke-AdjustRam {
    $ramGb = 16; $maxSafe = 13; $recGb = 6
    try {
        $cs = Get-CimInstance -ClassName Win32_ComputerSystem | Select-Object -First 1
        if ($cs.TotalPhysicalMemory) { $ramGb = [int][Math]::Round([double]$cs.TotalPhysicalMemory / 1GB) }
        $gpus = (Get-CimInstance -ClassName Win32_VideoController | ForEach-Object { $_.Name }) -join " "
        $isDed = $gpus.ToLowerInvariant() -match 'nvidia|geforce|rtx|gtx|radeon rx|radeon pro'
        $maxSafe = [int][Math]::Min(16, [Math]::Max(2, (if ($isDed) { $ramGb - 2 } else { $ramGb - 3 })))
        $recGb = if ($ramGb -eq 8 -and -not $isDed) { 3 } else { [int][Math]::Min($maxSafe, [Math]::Min(8, [Math]::Max(3, [Math]::Round($ramGb * 0.4)))) }
    } catch { $null = $_ }

    Write-Host ""
    Write-Host (Get-Text "請輸入新的遊戲記憶體大小（Enter 採用建議 ${recGb}G；支援如 5、5G、4096；範圍 2G–${maxSafe}G；q 取消）：" "Enter new game memory size (Enter=${recGb}G; e.g. 5, 5G, 4096; range 2G-${maxSafe}G; q=cancel):") -ForegroundColor Cyan
    $ramVal = $null
    while ($true) {
        $ans = Read-Host ">"
        if ($null -eq $ans) { return }
        $tr = $ans.Trim()
        if ($tr -eq "q" -or $tr -eq "Q") { Write-Host (Get-Text "ℹ️  已取消，未修改任何設定。" "ℹ️  Cancelled. No changes made."); return }
        if ($tr -eq "") { $ramVal = "${recGb}G"; break }
        $u = ($tr -replace '\s+', '').ToUpperInvariant()
        if ($u -match '^(\d+)M$' -and [int]$Matches[1] -ge 2048 -and [int]$Matches[1] -le ($maxSafe * 1024)) { $ramVal = "$($Matches[1])M"; break }
        if ($u -match '^(\d+)G?$') {
            $n = [int]$Matches[1]
            if ($n -gt 64 -and $n -ge 2048 -and $n -le ($maxSafe * 1024)) { $ramVal = "${n}M"; break }
            if ($n -ge 2 -and $n -le $maxSafe) { $ramVal = "${n}G"; break }
        }
        Write-Host (Get-Text "⚠️  數值無效或超出安全範圍（2G–${maxSafe}G），請重試或輸入 q 取消。" "⚠️  Invalid value (must be 2G-${maxSafe}G). Try again or enter q.") -ForegroundColor Yellow
    }

    $meta = Read-MetaObject
    $kind = if ($meta.kind) { [string]$meta.kind } else { "standalone" }
    $key = if ($meta.key) { [string]$meta.key } else { "JustinTse257MTR" }
    $cfgPath = if ($meta.PSObject.Properties.Name -contains "configPath" -and $meta.configPath) { [string]$meta.configPath } else { Join-Path $McDir "launcher_profiles.json" }

    if (($kind -in @("standalone", "official", "sklauncher", "tlauncher")) -and (Test-Path -LiteralPath $cfgPath -PathType Leaf)) {
        Copy-Item -LiteralPath $cfgPath -Destination "$cfgPath.bak" -Force
        $data = [System.IO.File]::ReadAllText($cfgPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
        $prof = $data.profiles.PSObject.Properties[$key].Value
        if ($prof) {
            $cur = ([string]$prof.javaArgs).Trim()
            $cur = if ($cur -match '(?:^|\s)-Xmx\S+') { ($cur -replace '(?:^|\s)-Xmx\S+', " -Xmx$ramVal").Trim() } else { "$cur -Xmx$ramVal".Trim() }
            if ($cur -notmatch '-javaagent:') { $cur = "-javaagent:unsup.jar $cur".Trim() }
            $prof | Add-Member -NotePropertyName "javaArgs" -NotePropertyValue $cur -Force
            [System.IO.File]::WriteAllText($cfgPath, ($data | ConvertTo-Json -Depth 20) + "`n", $Utf8NoBom)
            Write-Host (Get-Text "✅ 已將設定檔記憶體更新為 -Xmx$ramVal" "✅ Updated memory to -Xmx$ramVal") -ForegroundColor Green
        }
    } elseif ($kind -in @("prism", "multimc", "polymc", "freesm", "elyprism", "ultimmc")) {
        $cfg = Join-Path $key "instance.cfg"
        if (Test-Path -LiteralPath $cfg -PathType Leaf) {
            Copy-Item -LiteralPath $cfg -Destination "$cfg.bak" -Force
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
            Write-Host (Get-Text "✅ 已將實例記憶體更新為 -Xmx$ramVal" "✅ Updated instance memory to -Xmx$ramVal") -ForegroundColor Green
        }
    } else {
        Write-Host (Get-Text "ℹ️  目前為通用安全模式，請於你的啟動器設定 -Xmx$ramVal。" "ℹ️  Universal mode: please set -Xmx$ramVal in your launcher.")
    }
    $meta | Add-Member -NotePropertyName "ram" -NotePropertyValue $ramVal -Force
    Save-MetaObject -Obj $meta
}

# === [U] Safe Uninstall (4-Layer Guardrail + Graceful No-State Handling + Manager Retention Choice) ===
function Invoke-SafeUninstall {
    param([string]$TargetDir)
    $dstFull = [System.IO.Path]::GetFullPath($TargetDir).TrimEnd('\')

    # Guardrail 1: Running launcher check (mandatory)
    while ($true) {
        $running = @(Get-RunningLauncher)
        if ($running.Count -eq 0) { break }
        $joined = $running -join ", "
        Write-Host ""
        Write-Host (Get-Text "⚠️  偵測到以下啟動器正在執行：$joined" "⚠️  Running launcher detected: $joined") -ForegroundColor Yellow
        Write-Host (Get-Text "   安全移除前必須先完全關閉啟動器。" "   Please close it completely before uninstalling.") -ForegroundColor Yellow
        $wAns = Read-Host (Get-Text "關閉後按 Enter 重新檢查，或輸入 q 取消移除" "Press Enter to re-check after closing, or type q to cancel")
        if ($null -eq $wAns -or $wAns.Trim() -eq "q" -or $wAns.Trim() -eq "Q") {
            Write-Host (Get-Text "ℹ️  已取消安全移除。" "ℹ️  Safe uninstall cancelled.")
            return $false
        }
    }

    # Guardrail 2: Strict allowlist from .unsup-state.json + path-traversal & ReparsePoint protection
    $statePath = Join-Path $dstFull ".unsup-state.json"
    $hasState = Test-Path -LiteralPath $statePath -PathType Leaf
    $protectedTop = @("saves", "screenshots", "options.txt", "servers.dat", "shaderpacks", "logs", "crash-reports", "schematics", "journeymap", "xaero", "optionsof.txt", "optionsshaders.txt")
    $safeFiles = @()
    $blockedCount = 0

    if ($hasState) {
        $rawSet = New-Object System.Collections.Generic.HashSet[string]
        try {
            $stateData = [System.IO.File]::ReadAllText($statePath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
            $queue = New-Object System.Collections.Queue
            $queue.Enqueue($stateData)
            while ($queue.Count -gt 0) {
                $cur = $queue.Dequeue()
                if (-not $cur) { continue }
                if ($cur.PSObject.Properties.Name -contains "packwiz" -and $cur.packwiz) {
                    if ($cur.packwiz.PSObject.Properties.Name -contains "lastState" -and $cur.packwiz.lastState) {
                        foreach ($p in $cur.packwiz.lastState.PSObject.Properties) { [void]$rawSet.Add([string]$p.Name) }
                    }
                    if ($cur.packwiz.PSObject.Properties.Name -contains "metafileFiles" -and $cur.packwiz.metafileFiles) {
                        foreach ($p in $cur.packwiz.metafileFiles.PSObject.Properties) { [void]$rawSet.Add([string]$p.Value) }
                    }
                }
                if ($cur.PSObject.Properties.Name -contains "mergeStates" -and $cur.mergeStates) {
                    foreach ($ms in $cur.mergeStates.PSObject.Properties) { $queue.Enqueue($ms.Value) }
                }
            }
        } catch { $null = $_ }

        $rootPrefix = $dstFull + "\"
        foreach ($raw in ($rawSet | Sort-Object)) {
            $rel = ($raw -replace '\\', '/').Trim()
            if (-not $rel -or $rel.StartsWith("/") -or $rel -match '^[A-Za-z]:' -or $rel -match '[\x00\r\n]') {
                $blockedCount++; continue
            }
            $parts = @($rel.Split('/') | Where-Object { $_ -ne "" })
            if ($parts.Count -eq 0 -or ($parts -contains ".") -or ($parts -contains "..")) {
                $blockedCount++; continue
            }
            if ($protectedTop -contains $parts[0].ToLowerInvariant()) {
                $blockedCount++; continue
            }
            $joined = Join-Path $dstFull ($parts -join "\")
            $resolved = [System.IO.Path]::GetFullPath($joined)
            if (-not $resolved.StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase)) {
                $blockedCount++; continue
            }
            # Block symlinks / junction points on file or parent directories
            $symBlocked = $false
            $walk = $dstFull
            foreach ($seg in $parts) {
                $walk = Join-Path $walk $seg
                if (Test-Path -LiteralPath $walk) {
                    $attr = (Get-Item -LiteralPath $walk -Force).Attributes
                    if (($attr -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
                        $symBlocked = $true; break
                    }
                }
            }
            if ($symBlocked) { $blockedCount++; continue }
            if (Test-Path -LiteralPath $resolved -PathType Leaf) {
                $safeFiles += [PSCustomObject]@{ Rel = ($parts -join "/"); Full = $resolved }
            }
        }
    }

    $modCnt = @($safeFiles | Where-Object { $_.Rel.StartsWith("mods/") }).Count
    $rpCnt = @($safeFiles | Where-Object { $_.Rel.StartsWith("resourcepacks/") -or $_.Rel.StartsWith("config/paxi/resourcepacks/") }).Count
    $otherCnt = $safeFiles.Count - $modCnt - $rpCnt

    # Guardrail 3: Dry-run preview summary
    Write-Host ""
    Write-Host (Get-Text "=== 安全移除預覽（乾跑摘要） ===" "=== Safe Uninstall Preview (Dry-Run) ===") -ForegroundColor Cyan
    Write-Host (Get-Text "目標實例目錄：$dstFull" "Target instance folder: $dstFull")
    if (-not $hasState) {
        Write-Host (Get-Text "• 尚無已同步的整合包檔案（未找到 .unsup-state.json），不會觸碰 mods/ 內任何檔案。" "• No synced modpack files yet (.unsup-state.json not found); nothing inside mods/ will be touched.")
    } else {
        Write-Host (Get-Text "• 白名單內將會刪除的整合包檔案：$modCnt 個模組、$rpCnt 個資源包、$otherCnt 個其他整合包檔案" "• Whitelisted synced files to remove: $modCnt mods, $rpCnt resource packs, $otherCnt other pack files")
        if ($blockedCount -gt 0) {
            Write-Host (Get-Text "• 安全護欄已攔截 $blockedCount 筆不安全或受保護路徑。" "• Safety guard blocked $blockedCount unsafe or protected path entries.") -ForegroundColor Yellow
        }
    }
    Write-Host (Get-Text "• 將移除整合包核心檔：unsup.jar、unsup.ini、.unsup-state.json" "• Will remove pack core files: unsup.jar, unsup.ini, .unsup-state.json")
    Write-Host (Get-Text "• 將先備份 .bak 再從啟動器設定檔移除 -javaagent:unsup.jar（若是獨立建立的 JustinTse257MTR 設定檔將一併移除該項目）" "• Will create a .bak backup before removing -javaagent:unsup.jar from launcher config (and remove standalone JustinTse257MTR profile if applicable)")
    Write-Host (Get-Text "🛡️  絕對不會觸碰：世界存檔 (saves/)、截圖 (screenshots/)、按鍵與伺服器清單 (options.txt、servers.dat)、光影 (shaderpacks/) 及你的個人模組。" "🛡️  NEVER touched: worlds (saves/), screenshots, options.txt, servers.dat, shaderpacks, or your personal mods.") -ForegroundColor Green
    Write-Host ""

    # Guardrail 4: Typed UNINSTALL confirmation
    $confirm = Read-Host (Get-Text "如確認執行，請完整輸入 UNINSTALL（直接按 Enter 取消）" "To confirm, type UNINSTALL exactly (press Enter to cancel)")
    if ($confirm -cne "UNINSTALL") {
        Write-Host (Get-Text "ℹ️  已取消安全移除，未改動任何檔案。" "ℹ️  Safe uninstall cancelled. No files were changed.")
        return $false
    }

    $removedCnt = 0
    foreach ($sf in $safeFiles) {
        if (Test-Path -LiteralPath $sf.Full -PathType Leaf) {
            Remove-Item -LiteralPath $sf.Full -Force -ErrorAction SilentlyContinue
            $removedCnt++
        }
    }
    foreach ($emptySub in @("config\paxi\resourcepacks", "config\paxi")) {
        $p = Join-Path $dstFull $emptySub
        if ((Test-Path -LiteralPath $p -PathType Container) -and (@(Get-ChildItem -LiteralPath $p -Force -ErrorAction SilentlyContinue).Count -eq 0)) {
            Remove-Item -LiteralPath $p -ErrorAction SilentlyContinue
        }
    }
    foreach ($core in @("unsup.jar", "unsup.ini", ".unsup-state.json", ".unsup-state.json.bak", "JustinTse257MTR-1.19.4-Fabric.mrpack")) {
        $cp = Join-Path $dstFull $core
        if (Test-Path -LiteralPath $cp -PathType Leaf) { Remove-Item -LiteralPath $cp -Force -ErrorAction SilentlyContinue }
    }
    if (-not $dstFull.Equals([System.IO.Path]::GetFullPath($DefaultInstDir).TrimEnd('\'), [StringComparison]::OrdinalIgnoreCase)) {
        foreach ($core in @("unsup.jar", "unsup.ini")) {
            $cp = Join-Path $DefaultInstDir $core
            if (Test-Path -LiteralPath $cp -PathType Leaf) { Remove-Item -LiteralPath $cp -Force -ErrorAction SilentlyContinue }
        }
    }

    # Backup .bak & strip -javaagent:unsup.jar
    $meta = Read-MetaObject
    $kind = if ($meta.kind) { [string]$meta.kind } else { "standalone" }
    $key = if ($meta.key) { [string]$meta.key } else { "JustinTse257MTR" }
    $cfgPath = if ($meta.PSObject.Properties.Name -contains "configPath" -and $meta.configPath) { [string]$meta.configPath } else { Join-Path $McDir "launcher_profiles.json" }

    if (($kind -in @("standalone", "official", "sklauncher", "tlauncher")) -and (Test-Path -LiteralPath $cfgPath -PathType Leaf)) {
        Copy-Item -LiteralPath $cfgPath -Destination "$cfgPath.bak" -Force
        try {
            $data = [System.IO.File]::ReadAllText($cfgPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
            if ($data -and $data.profiles -and ($data.profiles.PSObject.Properties.Name -contains $key)) {
                if ($kind -eq "standalone" -and $key -eq "JustinTse257MTR") {
                    $data.profiles.PSObject.Properties.Remove($key)
                } else {
                    $prof = $data.profiles.PSObject.Properties[$key].Value
                    $cleaned = (([string]$prof.javaArgs) -replace '(?:^|\s)-javaagent:(?:"unsup\.jar"|unsup\.jar)(?=\s|$)', ' ') -replace '\s+', ' '
                    $prof | Add-Member -NotePropertyName "javaArgs" -NotePropertyValue $cleaned.Trim() -Force
                }
                [System.IO.File]::WriteAllText($cfgPath, ($data | ConvertTo-Json -Depth 20) + "`n", $Utf8NoBom)
                Write-Host (Get-Text "✅ 已備份 (.bak) 並清理啟動器設定檔：$cfgPath" "✅ Backed up & cleaned launcher config: $cfgPath") -ForegroundColor Green
            }
        } catch { $null = $_ }
    } elseif ($kind -in @("prism", "multimc", "polymc", "freesm", "elyprism", "ultimmc")) {
        $icfg = Join-Path $key "instance.cfg"
        if (Test-Path -LiteralPath $icfg -PathType Leaf) {
            Copy-Item -LiteralPath $icfg -Destination "$icfg.bak" -Force
            $lines = Get-Content -LiteralPath $icfg -Encoding UTF8
            $out = @()
            foreach ($ln in $lines) {
                if ($ln -like "JvmArgs=*") {
                    $cleaned = ($ln.Substring(8) -replace '(?:^|\s)-javaagent:(?:"unsup\.jar"|unsup\.jar)(?=\s|$)', ' ') -replace '\s+', ' '
                    $out += "JvmArgs=" + $cleaned.Trim()
                } else { $out += $ln }
            }
            [System.IO.File]::WriteAllText($icfg, ($out -join "`n") + "`n", $Utf8NoBom)
            Write-Host (Get-Text "✅ 已備份 (.bak) 並清理實例設定檔：$icfg" "✅ Backed up & cleaned instance config: $icfg") -ForegroundColor Green
        }
    }

    Write-Host (Get-Text "✅ 已安全移除整合包檔案（共清除 $removedCnt 個白名單檔案）。" "✅ Modpack files safely removed ($removedCnt whitelisted files deleted).") -ForegroundColor Green
    Write-Host ""
    Write-Host (Get-Text "請問要如何處理桌面管理器？" "What would you like to do with the Desktop Manager?") -ForegroundColor Cyan
    Write-Host (Get-Text "  [1] 保留桌面管理器（日後可一鍵重新安裝，直接按 Enter 預設）" "  [1] Keep Desktop Manager (allows one-click reinstall later, press Enter)") -ForegroundColor Green
    Write-Host (Get-Text "  [2] 連同桌面管理器與桌面捷徑一併移除" "  [2] Also remove Desktop Manager and desktop shortcuts")
    Write-Host ""
    $keepAns = Read-Host (Get-Text "請選擇 [1/2，Enter 預設 1]" "Choice [1/2, Enter=1]")
    if ($keepAns -and $keepAns.Trim() -eq "2") {
        $desktopDir = [Environment]::GetFolderPath("Desktop")
        if (-not $desktopDir) { $desktopDir = Join-Path $env:USERPROFILE "Desktop" }
        $savedPath = if ($meta.PSObject.Properties.Name -contains "desktopShortcutPath") { [string]$meta.desktopShortcutPath } else { "" }
        foreach ($sp in @($savedPath, (Join-Path $desktopDir "JustinTse257MTR 管理器.bat"), (Join-Path $desktopDir "JustinTse257MTR Manager.bat"))) {
            if ($sp -and (Test-Path -LiteralPath $sp -PathType Leaf)) { Remove-Item -LiteralPath $sp -Force -ErrorAction SilentlyContinue }
        }
        foreach ($f in @($StateFile, $MetaFile, $ManagerSelf)) {
            if (Test-Path -LiteralPath $f -PathType Leaf) { Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue }
        }
        Write-Host (Get-Text "✅ 已移除桌面管理器與桌面捷徑。感謝使用！" "✅ Removed Desktop Manager and shortcuts. Thank you!") -ForegroundColor Green
        return $true
    } else {
        Write-Host (Get-Text "✅ 已保留桌面管理器，日後開啟即可一鍵重新安裝整合包。" "✅ Desktop Manager kept. Open it anytime to reinstall with one click.") -ForegroundColor Green
        return $false
    }
}

# === Handoff to Main Installer (Primary Mirror -> Backup Mirror, release Mutex BEFORE spawning child) ===
function Invoke-MainInstallerHandoff {
    $tmpInstaller = Join-Path ([System.IO.Path]::GetTempPath()) "jtmtr-install-$PID.ps1"
    $fetched = $false
    foreach ($base in @($MirrorPrimary, $MirrorBackup)) {
        try {
            $resp = Invoke-WebRequest -Uri "$base/install-win.ps1" -UseBasicParsing -TimeoutSec 20 -ErrorAction Stop
            if ($resp.Content -and $resp.Content.Length -gt 0) {
                [System.IO.File]::WriteAllText($tmpInstaller, $resp.Content, (New-Object System.Text.UTF8Encoding($true)))
                $fetched = $true
                break
            }
        } catch { $null = $_ }
    }
    if (-not $fetched) {
        Write-Host (Get-Text "❌ 無法下載安裝程式（主站與備用站皆暫時無法連線），請稍後重試。" "❌ Failed to download the installer from both primary and backup URLs. Please retry later.") -ForegroundColor Red
        return $false
    }

    # Release manager mutex BEFORE running installer so child process never collides with parent lock
    Unlock-ManagerInstance
    $prevLangEnv = $env:JTMTR_LANG
    $prevSkipUpdEnv = $env:JTMTR_SKIP_UPDATE_PROMPT
    $env:JTMTR_LANG = $Script:LangCode
    $env:JTMTR_SKIP_UPDATE_PROMPT = "1"
    $exitOk = $false
    try {
        $psExe = if ($PSVersionTable.PSEdition -eq "Core") { "pwsh" } else { "powershell.exe" }
        & $psExe -NoProfile -ExecutionPolicy Bypass -File $tmpInstaller
        $exitOk = ($LASTEXITCODE -eq 0)
    } finally {
        $env:JTMTR_LANG = $prevLangEnv
        $env:JTMTR_SKIP_UPDATE_PROMPT = $prevSkipUpdEnv
        if (Test-Path -LiteralPath $tmpInstaller) { Remove-Item -LiteralPath $tmpInstaller -Force -ErrorAction SilentlyContinue }
    }

    if ($exitOk -and (Test-Path -LiteralPath $ManagerSelf -PathType Leaf)) {
        # Reload updated manager script in the same console window and return $true to exit current loop
        $prevReloaded = $env:JTMTR_MANAGER_RELOADED
        $env:JTMTR_MANAGER_RELOADED = "1"
        try {
            $psExe = if ($PSVersionTable.PSEdition -eq "Core") { "pwsh" } else { "powershell.exe" }
            & $psExe -NoProfile -ExecutionPolicy Bypass -File $ManagerSelf
        } finally {
            $env:JTMTR_MANAGER_RELOADED = $prevReloaded
        }
        return $true
    }
    $null = Lock-ManagerInstance
    return $false
}

# === Silent Manager Self-Update Check (2.5s timeout, PS Parser verified, reload at most once) ===
function Resolve-ValidManagerVersion {
    param([string]$RawText)
    if ($null -eq $RawText) { return $null }
    $clean = $RawText.TrimStart([char]0xFEFF).Replace("`r", "").TrimEnd("`n")
    if ([string]::IsNullOrEmpty($clean) -or $clean.Length -gt 32) { return $null }
    if ($clean.Contains("`n")) { return $null }
    if ($clean -match '^[0-9]+(\.[0-9]+){1,3}(-[0-9A-Za-z.-]+)?$') {
        return $clean
    }
    return $null
}

function Get-RemoteManagerVersion {
    $tried = ""
    foreach ($base in @($MirrorPrimary, $MirrorBackup)) {
        if (-not $base -or $base -eq $tried) { continue }
        $tried = $base
        $resp = $null
        $reader = $null
        try {
            $req = [System.Net.HttpWebRequest]([System.Net.WebRequest]::Create("$base/manager-version.txt"))
            $req.Method = "GET"
            $req.Timeout = 2500
            $req.ReadWriteTimeout = 2500
            $req.AllowAutoRedirect = $true
            $req.UserAgent = "JustinTse257MTR-Manager/$MANAGER_VERSION"
            $resp = $req.GetResponse()
            if ([int]$resp.StatusCode -eq 200) {
                $stream = $resp.GetResponseStream()
                $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8)
                $body = $reader.ReadToEnd()
                $parsed = Resolve-ValidManagerVersion -RawText $body
                if ($parsed) { return $parsed }
            }
        } catch {
            $null = $_
        } finally {
            if ($reader) { try { $reader.Dispose() } catch { $null = $_ } }
            if ($resp) { try { $resp.Dispose() } catch { $null = $_ } }
        }
    }
    return $null
}

function Test-DownloadedInstallerScript {
    param([Parameter(Mandatory = $true)][string]$FilePath)
    if (-not (Test-Path -LiteralPath $FilePath -PathType Leaf)) { return $false }
    try {
        $content = [System.IO.File]::ReadAllText($FilePath, [System.Text.Encoding]::UTF8)
        if (-not $content -or $content.Length -lt 32) { return $false }
        if ($content.IndexOf("JTMTR_UPDATE_MANAGER_ONLY", [StringComparison]::Ordinal) -lt 0) { return $false }
        if ($content.IndexOf("MANAGER_VERSION", [StringComparison]::Ordinal) -lt 0) { return $false }
        $parseErrors = $null
        $tokens = $null
        $null = [System.Management.Automation.Language.Parser]::ParseFile($FilePath, [ref]$tokens, [ref]$parseErrors)
        $null = $tokens
        return ($null -eq $parseErrors -or $parseErrors.Count -eq 0)
    } catch {
        $null = $_
        return $false
    }
}

$Script:ManagerUpdateFailed = $false
$Script:ManagerNeedsReload = $false

function Invoke-ManagerSelfUpdateCheck {
    if ($env:JTMTR_MANAGER_RELOADED -eq "1") { return }
    $remoteVer = Get-RemoteManagerVersion
    if (-not $remoteVer -or $remoteVer -eq $MANAGER_VERSION) { return }

    Write-Host (Get-Text "🔄 發現桌面管理器新版（$MANAGER_VERSION → $remoteVer），正在自動更新..." "🔄 New Desktop Manager version found ($MANAGER_VERSION -> $remoteVer), updating automatically...") -ForegroundColor Cyan

    $tmpInstaller = Join-Path ([System.IO.Path]::GetTempPath()) "jtmtr-selfupdate-$PID.ps1"
    $validated = $false
    $tried = ""
    foreach ($base in @($MirrorPrimary, $MirrorBackup)) {
        if (-not $base -or $base -eq $tried) { continue }
        $tried = $base
        $resp = $null
        $reader = $null
        try {
            $req = [System.Net.HttpWebRequest]([System.Net.WebRequest]::Create("$base/install-win.ps1"))
            $req.Method = "GET"
            $req.Timeout = 15000
            $req.ReadWriteTimeout = 15000
            $req.AllowAutoRedirect = $true
            $req.UserAgent = "JustinTse257MTR-Manager/$MANAGER_VERSION"
            $resp = $req.GetResponse()
            if ([int]$resp.StatusCode -eq 200) {
                $stream = $resp.GetResponseStream()
                $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8)
                $scriptText = $reader.ReadToEnd().TrimStart([char]0xFEFF)
                if ($scriptText.Length -gt 0) {
                    [System.IO.File]::WriteAllText($tmpInstaller, $scriptText, (New-Object System.Text.UTF8Encoding($true)))
                    if (Test-DownloadedInstallerScript -FilePath $tmpInstaller) {
                        $validated = $true
                        break
                    }
                }
            }
        } catch {
            $null = $_
        } finally {
            if ($reader) { try { $reader.Dispose() } catch { $null = $_ } }
            if ($resp) { try { $resp.Dispose() } catch { $null = $_ } }
        }
    }

    if (-not $validated) {
        if (Test-Path -LiteralPath $tmpInstaller) { Remove-Item -LiteralPath $tmpInstaller -Force -ErrorAction SilentlyContinue }
        $Script:ManagerUpdateFailed = $true
        return
    }

    # Release manager mutex BEFORE running updater so child never collides with parent lock
    Unlock-ManagerInstance
    $prevUpdateOnly = $env:JTMTR_UPDATE_MANAGER_ONLY
    $prevLangEnv = $env:JTMTR_LANG
    $env:JTMTR_UPDATE_MANAGER_ONLY = "1"
    $env:JTMTR_LANG = $Script:LangCode
    $updateOk = $false
    try {
        $psExe = if ($PSVersionTable.PSEdition -eq "Core") { "pwsh" } else { "powershell.exe" }
        & $psExe -NoProfile -ExecutionPolicy Bypass -InputFormat None -File $tmpInstaller | Out-Null
        $updateOk = ($LASTEXITCODE -eq 0)
    } catch {
        $null = $_
        $updateOk = $false
    } finally {
        $env:JTMTR_UPDATE_MANAGER_ONLY = $prevUpdateOnly
        $env:JTMTR_LANG = $prevLangEnv
        if (Test-Path -LiteralPath $tmpInstaller) { Remove-Item -LiteralPath $tmpInstaller -Force -ErrorAction SilentlyContinue }
    }

    if ($updateOk -and (Test-Path -LiteralPath $ManagerSelf -PathType Leaf)) {
        Write-Host (Get-Text "✅ 桌面管理器已更新至 $remoteVer，正在重新載入..." "✅ Desktop Manager updated to $remoteVer, reloading...") -ForegroundColor Green
        $Script:ManagerNeedsReload = $true
        return
    }

    $null = Lock-ManagerInstance
    $Script:ManagerUpdateFailed = $true
}

if ($env:JTMTR_MANAGER_RELOADED -ne "1") {
    Invoke-ManagerSelfUpdateCheck
    if ($Script:ManagerNeedsReload) {
        $prevReloaded = $env:JTMTR_MANAGER_RELOADED
        $prevLangReload = $env:JTMTR_LANG
        $env:JTMTR_MANAGER_RELOADED = "1"
        $env:JTMTR_LANG = $Script:LangCode
        try {
            $psExe = if ($PSVersionTable.PSEdition -eq "Core") { "pwsh" } else { "powershell.exe" }
            & $psExe -NoProfile -ExecutionPolicy Bypass -File $ManagerSelf
        } finally {
            $env:JTMTR_MANAGER_RELOADED = $prevReloaded
            $env:JTMTR_LANG = $prevLangReload
        }
        return
    }
}

# === Manager Main Loop ===
while ($true) {
    $curTarget = Get-CurrentTarget
    $isInstalled = Test-ModpackInstalled -TargetDir $curTarget
    Write-Host ""
    Write-Host (Get-Text "=== JustinTse257MTR 管理器 v$ScriptVersion (Windows) ===" "=== JustinTse257MTR Manager v$ScriptVersion (Windows) ===") -ForegroundColor Cyan
    if ($Script:ManagerUpdateFailed) {
        Write-Host (Get-Text "⚠ 無法自動更新桌面管理器（已繼續使用目前版本），可稍後重試或於官網複製最新安裝指令更新" "⚠ Could not auto-update Desktop Manager (continuing with current version). Retry later or run the latest install command from the website.") -ForegroundColor Yellow
    }
    if ($isInstalled) {
        $curLocation = Format-CurrentLocation -TargetDir $curTarget
        Write-Host (Get-Text "目前位置：$curLocation" "Current location: $curLocation")
    }
    Write-Host (Get-Text "目前路徑：$curTarget" "Current path: $curTarget")
    Write-Host ""

    if ($isInstalled) {
        Write-Host (Get-Text "  [1] 立即同步更新模組與資源包（預設，直接按 Enter）" "  [1] Sync mods & resource packs now (Enter default)") -ForegroundColor Green
        Write-Host (Get-Text "  [2] 重新選擇可選模組（保留狀態，取消勾選將自動移除舊檔）" "  [2] Change optional mods (cleanly removes deselected mods)")
        Write-Host (Get-Text "  [3] 調整遊戲記憶體 (RAM)" "  [3] Adjust game memory (RAM)")
        Write-Host (Get-Text "  [4] 切換或新增啟動器設定檔" "  [4] Switch or add launcher profile")
        Write-Host (Get-Text "  [U] 安全移除本整合包" "  [U] Safely uninstall this modpack")
        Write-Host (Get-Text "  [L] Switch to English" "  [L] 切換至繁體中文")
        Write-Host (Get-Text "  [q] 離開" "  [q] Quit")
        Write-Host ""

        $ch = Read-Host (Get-Text "請選擇操作 [1-4/U/L/q，Enter 預設 1]" "Choose action [1-4/U/L/q, Enter=1]")
        if ($null -eq $ch) { break }
        $tr = $ch.Trim()
        if ($tr -eq "q" -or $tr -eq "Q") { Write-Host (Get-Text "ℹ️  已安全離開。" "ℹ️  Exited safely."); break }
        if ($tr -eq "" -or $tr -eq "1") { Invoke-PackSync -TargetDir $curTarget -ChangeFlavors $false; continue }
        if ($tr -eq "2") { Invoke-PackSync -TargetDir $curTarget -ChangeFlavors $true; continue }
        if ($tr -eq "3") { Invoke-AdjustRam; continue }
        if ($tr -eq "4") { if (Invoke-MainInstallerHandoff) { break }; continue }
        if ($tr -eq "u" -or $tr -eq "U") { if (Invoke-SafeUninstall -TargetDir $curTarget) { break }; continue }
        if ($tr -eq "l" -or $tr -eq "L") { Switch-ManagerLanguage; continue }
        Write-Host (Get-Text "⚠️  無效選項「$tr」。" "⚠️  Invalid choice '$tr'.") -ForegroundColor Yellow
    } else {
        Write-Host (Get-Text "ℹ️  目前目標資料夾尚未安裝本整合包。" "ℹ️  This modpack is not currently installed in the target folder.") -ForegroundColor Yellow
        Write-Host ""
        Write-Host (Get-Text "  [1] 一鍵重新下載並安裝本整合包（預設，直接按 Enter）" "  [1] One-click download & reinstall this modpack (Enter default)") -ForegroundColor Green
        Write-Host (Get-Text "  [L] Switch to English" "  [L] 切換至繁體中文")
        Write-Host (Get-Text "  [q] 離開" "  [q] Quit")
        Write-Host ""

        $ch = Read-Host (Get-Text "請選擇操作 [1/L/q，Enter 預設 1]" "Choose action [1/L/q, Enter=1]")
        if ($null -eq $ch) { break }
        $tr = $ch.Trim()
        if ($tr -eq "q" -or $tr -eq "Q") { Write-Host (Get-Text "ℹ️  已安全離開。" "ℹ️  Exited safely."); break }
        if ($tr -eq "" -or $tr -eq "1") { if (Invoke-MainInstallerHandoff) { break }; continue }
        if ($tr -eq "l" -or $tr -eq "L") { Switch-ManagerLanguage; continue }
        Write-Host (Get-Text "⚠️  無效選項「$tr」。" "⚠️  Invalid choice '$tr'.") -ForegroundColor Yellow
    }
}

} finally {
    Unlock-ManagerInstance
}
'@
Write-Utf8Bom -Path $ManagerPs1 -Content (($ManagerTemplate -replace "`r?`n", "`r`n") + "`r`n")

if ($UpdateManagerOnly) {
    Write-DesktopShortcutIfNeeded -ManagerPath $ManagerPs1 -MetaPath $MetaFile
    Write-Host (Get-Text "✅ 桌面管理器已更新至版本 $MANAGER_VERSION。" "✅ Desktop Manager updated to version $MANAGER_VERSION.") -ForegroundColor Green
    return
}

$BatContent = @"
@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "$ManagerPs1"
pause
"@
$BatContent = ($BatContent -replace "`r?`n", "`r`n") + "`r`n"
Write-Utf8NoBom -Path $DesktopBat -Content $BatContent

if ($QuickUpdateMode) {
    $javaExe = Find-JavaExe
    if ($javaExe) {
        Write-Host ""
        Write-Host (Get-Text "正在立即同步最新模組與資源包..." "Syncing latest mods and resource packs now...")
        Push-Location $QuickUpdateDst
        try {
            & $javaExe "-Djava.awt.headless=true" -jar "unsup.jar" client
            if ($LASTEXITCODE -eq 0) {
                Write-Host (Get-Text "✅ 模組與資源包同步完成！" "✅ Mods and resource packs synced!") -ForegroundColor Green
                Test-DuplicateModId -TargetDir $QuickUpdateDst
            } else {
                Write-Host (Get-Text "⚠️  同步未完成，可透過桌面管理器或啟動遊戲時自動重試。" "⚠️  Sync did not finish; retry via Desktop Manager or next game launch.") -ForegroundColor Yellow
            }
        } finally {
            Pop-Location
        }
    } else {
        Write-Host (Get-Text "ℹ️  未找到可用 Java，已完成自動更新元件與桌面管理器更新；請安裝 Java 17+（https://adoptium.net/）或透過啟動器啟動遊戲自動同步。" "ℹ️  No Java runtime found. Auto-updater and Desktop Manager are updated; install Java 17+ (https://adoptium.net/) or launch via your launcher to sync.") -ForegroundColor Yellow
    }

    Write-Host ""
    Write-Host (Get-Text "✅ 更新完成！" "✅ Update complete!") -ForegroundColor Green
    Write-Host (Get-Text "   - 目前位置：$QuickUpdateLocation" "   - Current location: $QuickUpdateLocation")
    Write-Host (Get-Text "   - 目前路徑：$QuickUpdateDst" "   - Current path: $QuickUpdateDst")
    Write-Host (Get-Text "   - 記憶體配置：$QuickUpdateRamLabel" "   - Memory allocation: $QuickUpdateRamLabel")
    Write-Host (Get-Text "   - 桌面管理器：$DesktopBat（v$MANAGER_VERSION）" "   - Desktop Manager: $DesktopBat (v$MANAGER_VERSION)")
    return
}

if ($FabricWarn) {
    Write-Host ""
    Write-Host "⚠️  $FabricWarn" -ForegroundColor Yellow
    Write-Host "   👉 https://fabricmc.net/use/installer/" -ForegroundColor Cyan
}

Write-Host ""
Write-Host (Get-Text "✅ 全部設定完成！" "✅ Setup complete!") -ForegroundColor Green
Write-Host (Get-Text "   - 目標遊戲目錄：$DstFull" "   - Target directory: $DstFull")
Write-Host (Get-Text "   - 記憶體配置：-Xmx$SelectedRam" "   - Memory allocation: -Xmx$SelectedRam")
Write-Host (Get-Text "   - 桌面管理器：$DesktopBat" "   - Desktop Manager: $DesktopBat")

} finally {
    Unlock-InstallerInstance
}

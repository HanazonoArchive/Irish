# Builds a ready-to-use Windows x64 .msi installer for Irish into dist\.
# Uses the project's tools folder (.toolchain\ or IRISH_TOOLCHAIN) and caches WiX 3.14
# and the Microsoft Edge WebView2 bootstrapper if not already present).
param(
    [switch]$SkipBuild,
    [switch]$Test,
    [switch]$SkipWebView2,
    [string]$OutDir = "dist"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# env.cmd (run by build-msi.cmd) already worked out the project and tools
# folders, without spaces; fall back to working them out here.
$Root = if ($env:IRISH_ROOT) { $env:IRISH_ROOT } else { & (Join-Path $PSScriptRoot "nospace.ps1") (Split-Path -Parent $PSScriptRoot) }
$Tc = if ($env:IRISH_TC) { $env:IRISH_TC } else { Join-Path $Root ".toolchain" }
$CargoHome = Join-Path $Tc "cargo"
$RustupHome = Join-Path $Tc "rustup"
$Cargo = Join-Path $CargoHome "bin\cargo.exe"
$Gcc = Join-Path $Tc "mingw64\bin\gcc.exe"
$Objdump = Join-Path $Tc "mingw64\bin\objdump.exe"
$Node = Join-Path $Tc "node\node.exe"
$Npm = Join-Path $Tc "node\npm.cmd"

if (-not (Test-Path $Cargo) -or -not (Test-Path $Gcc) -or -not (Test-Path $Node)) {
    throw "The build tools are incomplete in $Tc. Run setup.cmd first (the installer needs the project's own tools, not ones installed on the PC)."
}

$env:RUSTUP_HOME = $RustupHome
$env:CARGO_HOME = $CargoHome
$env:npm_config_cache = Join-Path $Tc "npm-cache"
$env:Path = "$CargoHome\bin;$Tc\mingw64\bin;$Tc\node;$env:Path"

$TauriConf = Get-Content (Join-Path $Root "app\src-tauri\tauri.conf.json") -Raw | ConvertFrom-Json
$ProductName = $TauriConf.productName
$Version = $TauriConf.version
if ($Version -notmatch '^\d+\.\d+\.\d+$') {
    throw "tauri.conf.json version '$Version' must match major.minor.patch for MSI packaging."
}

$AppDir = Join-Path $Root "app"
$NodeModules = Join-Path $AppDir "node_modules"
$LockFile = Join-Path $AppDir "package-lock.json"
$LockStamp = Join-Path $NodeModules ".irish-lock"

function Ensure-NodePackages {
    $needsInstall = (-not (Test-Path $NodeModules)) -or (-not (Test-Path $LockStamp))
    if (-not $needsInstall) {
        $h1 = (Get-FileHash $LockFile -Algorithm SHA256).Hash
        $h2 = (Get-FileHash $LockStamp -Algorithm SHA256).Hash
        if ($h1 -ne $h2) { $needsInstall = $true }
    }
    if ($needsInstall) {
        Write-Host "[1/6] Installing UI packages..."
        Push-Location $AppDir
        try {
            & $Npm ci
            if ($LASTEXITCODE -ne 0) { throw "npm ci failed (exit $LASTEXITCODE)" }
            Copy-Item $LockFile $LockStamp -Force
        } finally { Pop-Location }
    } else {
        Write-Host "[1/6] UI packages are up to date"
    }
}

if ($Test) {
    Ensure-NodePackages
    Write-Host "[Test] Running TypeScript check and Rust workspace tests..."
    Push-Location $AppDir
    try {
        & $Npm run typecheck
        if ($LASTEXITCODE -ne 0) { throw "TypeScript check failed" }
    } finally { Pop-Location }
    Push-Location $Root
    try {
        & $Cargo test --workspace
        if ($LASTEXITCODE -ne 0) { throw "cargo test failed" }
    } finally { Pop-Location }
}

if (-not $SkipBuild) {
    Ensure-NodePackages
    Write-Host "[2/6] Building production UI (app\dist)..."
    Push-Location $AppDir
    try {
        & $Npm run build
        if ($LASTEXITCODE -ne 0) { throw "UI build failed (exit $LASTEXITCODE)" }
    } finally { Pop-Location }

    Write-Host "[3/6] Building release binary (target\release\irish.exe)..."
    Push-Location $Root
    try {
        # custom-protocol: the UI is served from inside the exe, as in any
        # installed Tauri app (no dev server, no files next to it).
        & $Cargo build --release -p irish --features custom-protocol
        if ($LASTEXITCODE -ne 0) { throw "Cargo release build failed (exit $LASTEXITCODE)" }
    } finally { Pop-Location }
} else {
    Write-Host "[2/6] Skipping UI and Rust build (-SkipBuild)"
}

$ReleaseDir = Join-Path $Root "target\release"
$ExePath = Join-Path $ReleaseDir "irish.exe"
$LoaderPath = Join-Path $ReleaseDir "WebView2Loader.dll"
if (-not (Test-Path $ExePath)) { throw "Missing release binary: $ExePath" }
if (-not (Test-Path $LoaderPath)) { throw "Missing WebView2Loader.dll next to release binary: $LoaderPath" }

Write-Host "[4/6] Verifying binary DLL dependencies..."
$dllMatches = & $Objdump -p $ExePath | Select-String "DLL Name:\s*(.+)$"
$importedDlls = @($dllMatches | ForEach-Object { $_.Matches[0].Groups[1].Value.Trim() } | Select-Object -Unique)
$badDlls = @($importedDlls | Where-Object { $_ -match '^(libgcc|libwinpthread|libstdc\+\+|libmingw|libssp)' })
if ($badDlls.Count -gt 0) {
    throw "Unexpected MinGW runtime DLL dependencies found: $($badDlls -join ', ')"
}
Write-Host ("      Verified imports ({0} system DLLs + WebView2Loader.dll)" -f ($importedDlls.Count - 1))

# Locate WiX Toolset 3.14, or download portable WiX 3.14 into .toolchain\wix\
function Find-WixDir {
    $candidates = @(
        (Join-Path $Tc "wix"),
        (Join-Path $env:LOCALAPPDATA "tauri\WixTools314")
    )
    $cmdCandle = Get-Command candle.exe -ErrorAction SilentlyContinue
    if ($cmdCandle) {
        $candidates += (Split-Path -Parent $cmdCandle.Source)
    }
    foreach ($dir in $candidates) {
        if ($dir -and (Test-Path (Join-Path $dir "candle.exe")) -and (Test-Path (Join-Path $dir "light.exe"))) {
            return $dir
        }
    }
    return $null
}

$WixDir = Find-WixDir
if (-not $WixDir) {
    $WixDir = Join-Path $Tc "wix"
    New-Item -ItemType Directory -Force -Path $WixDir | Out-Null
    $wixZip = Join-Path $Tc "wix314-binaries.zip"
    Write-Host "[5/6] Downloading portable WiX Toolset 3.14 into the tools folder (wix\)..."
    Invoke-WebRequest "https://github.com/wixtoolset/wix3/releases/download/wix3141rtm/wix314-binaries.zip" -UseBasicParsing -OutFile $wixZip
    Expand-Archive -Path $wixZip -DestinationPath $WixDir -Force
    Remove-Item $wixZip -Force
} else {
    Write-Host "[5/6] Using WiX Toolset at $WixDir"
}

$Candle = Join-Path $WixDir "candle.exe"
$Light = Join-Path $WixDir "light.exe"

# Ensure WebView2 Evergreen Bootstrapper is cached unless -SkipWebView2
$WebView2Exe = Join-Path $Tc "webview2\MicrosoftEdgeWebView2Setup.exe"
$IncludeWebView2 = -not $SkipWebView2
if ($IncludeWebView2) {
    if (-not (Test-Path $WebView2Exe)) {
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $WebView2Exe) | Out-Null
        Write-Host "      Caching Microsoft Edge WebView2 bootstrapper (~2 MB)..."
        Invoke-WebRequest "https://go.microsoft.com/fwlink/p/?LinkId=2124703" -UseBasicParsing -OutFile $WebView2Exe
    }
    $sig = Get-AuthenticodeSignature $WebView2Exe
    if ($sig.Status -ne "Valid" -or $sig.SignerCertificate.Subject -notmatch "Microsoft") {
        Remove-Item $WebView2Exe -Force -ErrorAction SilentlyContinue
        throw "Downloaded WebView2 bootstrapper failed Microsoft Authenticode signature verification."
    }
}

# Stage assets, generate branded BMPs, and expand WiX template
$Stage = Join-Path $Root "target\msi-staging"
if (Test-Path $Stage) { Remove-Item $Stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $Stage | Out-Null

Copy-Item $ExePath (Join-Path $Stage "Irish.exe") -Force
Copy-Item $LoaderPath (Join-Path $Stage "WebView2Loader.dll") -Force
Copy-Item (Join-Path $Root "app\src-tauri\icons\icon.ico") (Join-Path $Stage "icon.ico") -Force
Copy-Item (Join-Path $Root "tools\wix\License.rtf") (Join-Path $Stage "License.rtf") -Force
if ($IncludeWebView2) {
    Copy-Item $WebView2Exe (Join-Path $Stage "MicrosoftEdgeWebView2Setup.exe") -Force
}

# Render crisp branded installer bitmaps matching Irish's Workbench palette
Add-Type -AssemblyName System.Drawing
$iconPng = [System.Drawing.Image]::FromFile((Join-Path $Root "app\src-tauri\icons\icon.png"))
try {
    # Dialog background (493x312): 164px dark Workbench sidebar + crisp white dialog area
    $dlg = New-Object System.Drawing.Bitmap 493, 312, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $g = [System.Drawing.Graphics]::FromImage($dlg)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.Clear([System.Drawing.Color]::White)
    $bgBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(14, 16, 20))
    $accentBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(201, 74, 67))
    $g.FillRectangle($bgBrush, 0, 0, 164, 312)
    $g.FillRectangle($accentBrush, 161, 0, 3, 312)
    $g.DrawImage($iconPng, 42, 86, 80, 80)
    $titleFont = New-Object System.Drawing.Font("Segoe UI", 13, [System.Drawing.FontStyle]::Bold)
    $subFont = New-Object System.Drawing.Font("Segoe UI", 8.5)
    $inkBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(237, 239, 242))
    $mutedBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(155, 163, 176))
    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Center
    $g.DrawString($ProductName, $titleFont, $inkBrush, 81, 176, $sf)
    $g.DrawString("v$Version", $subFont, $mutedBrush, 81, 202, $sf)
    $dlg.Save((Join-Path $Stage "dialog.bmp"), [System.Drawing.Imaging.ImageFormat]::Bmp)
    $g.Dispose(); $dlg.Dispose()

    # Top banner (493x58): white background with subtle bottom rule + right-aligned icon
    $ban = New-Object System.Drawing.Bitmap 493, 58, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $gb = [System.Drawing.Graphics]::FromImage($ban)
    $gb.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $gb.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $gb.Clear([System.Drawing.Color]::White)
    $linePen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(223, 226, 232)), 1
    $gb.DrawLine($linePen, 0, 57, 493, 57)
    $gb.DrawImage($iconPng, 441, 9, 40, 40)
    $ban.Save((Join-Path $Stage "banner.bmp"), [System.Drawing.Imaging.ImageFormat]::Bmp)
    $gb.Dispose(); $ban.Dispose()
} finally {
    $iconPng.Dispose()
}

$wv2Block = if ($IncludeWebView2) {
@"
    <Binary Id="WebView2Bootstrapper" SourceFile="MicrosoftEdgeWebView2Setup.exe" />
    <CustomAction Id="InstallWebView2"
                  BinaryKey="WebView2Bootstrapper"
                  ExeCommand="/silent /install"
                  Execute="deferred"
                  Impersonate="no"
                  Return="ignore" />
"@
} else {
    "    <!-- WebView2 bootstrapper skipped via -SkipWebView2 -->"
}
# One InstallExecuteSequence in the template holds every custom action.
$wv2Sequence = if ($IncludeWebView2) {
@"
      <Custom Action="InstallWebView2" Before="InstallFinalize">
        NOT Installed AND NOT WVRT_HKLM32 AND NOT WVRT_HKLM64 AND NOT WVRT_HKCU
      </Custom>
"@
} else { "" }

$wxsTemplate = Get-Content (Join-Path $Root "tools\wix\irish.wxs.template") -Raw
$wxsContent = $wxsTemplate.
    Replace("{{PRODUCT_NAME}}", $ProductName).
    Replace("{{IDENTIFIER}}", $TauriConf.identifier).
    Replace("{{VERSION}}", $Version).
    Replace("{{MANUFACTURER}}", "HanazonoArchive").
    Replace("{{UPGRADE_CODE}}", "A7E3F1D8-4C92-4B6F-9E1A-8D2C5F4B7A30").
    Replace("{{DESCRIPTION}}", "Roblox account and server hub for Windows").
    Replace("{{REPO_URL}}", "https://github.com/HanazonoArchive/Irish").
    Replace("{{WEBVIEW2_BLOCK}}", $wv2Block).
    Replace("{{WEBVIEW2_SEQUENCE}}", $wv2Sequence)

$WxsFile = Join-Path $Stage "irish.wxs"
[System.IO.File]::WriteAllText($WxsFile, $wxsContent, (New-Object System.Text.UTF8Encoding $false))

$ResolvedOutDir = if ([System.IO.Path]::IsPathRooted($OutDir)) { $OutDir } else { Join-Path $Root $OutDir }
New-Item -ItemType Directory -Force -Path $ResolvedOutDir | Out-Null
$MsiPath = Join-Path $ResolvedOutDir "$ProductName-$Version-x64.msi"
if (Test-Path $MsiPath) { Remove-Item $MsiPath -Force }

Write-Host "[6/6] Compiling and linking MSI installer..."
$WixObj = Join-Path $Stage "irish.wixobj"
& $Candle -nologo -arch x64 -ext WixUIExtension -ext WixUtilExtension -out $WixObj $WxsFile
if ($LASTEXITCODE -ne 0) { throw "WiX candle.exe failed (exit $LASTEXITCODE)" }

& $Light -nologo -b $Stage -ext WixUIExtension -ext WixUtilExtension -cultures:en-us -sice:ICE61 -out $MsiPath $WixObj
if ($LASTEXITCODE -ne 0) { throw "WiX light.exe failed (exit $LASTEXITCODE)" }

# Remove PDB emitted by WiX next to the MSI so dist\ stays clean
$PdbPath = [System.IO.Path]::ChangeExtension($MsiPath, ".wixpdb")
if (Test-Path $PdbPath) { Remove-Item $PdbPath -Force }

# Verify MSI tables via Windows Installer COM API
$installer = New-Object -ComObject WindowsInstaller.Installer
$db = $installer.GetType().InvokeMember("OpenDatabase", "InvokeMethod", $null, $installer, ([object[]]@([string]$MsiPath, [int]0)))
function Query-MsiValues([string]$sql) {
    $view = $db.GetType().InvokeMember("OpenView", "InvokeMethod", $null, $db, ([object[]]@($sql)))
    $view.GetType().InvokeMember("Execute", "InvokeMethod", $null, $view, $null) | Out-Null
    $rows = @()
    while ($true) {
        $rec = $view.GetType().InvokeMember("Fetch", "InvokeMethod", $null, $view, $null)
        if ($null -eq $rec) { break }
        $rows += $rec.GetType().InvokeMember("StringData", "GetProperty", $null, $rec, ([object[]]@([int]1)))
    }
    $view.GetType().InvokeMember("Close", "InvokeMethod", $null, $view, $null) | Out-Null
    return $rows
}

$files = Query-MsiValues "SELECT FileName FROM File"
$shortcuts = Query-MsiValues "SELECT Name FROM Shortcut"
$actions = Query-MsiValues "SELECT Action FROM InstallExecuteSequence"
[System.Runtime.InteropServices.Marshal]::ReleaseComObject($db) | Out-Null
[System.Runtime.InteropServices.Marshal]::ReleaseComObject($installer) | Out-Null

$cleanFiles = @($files | ForEach-Object { ($_ -split '\|')[-1] })
if ($cleanFiles -notcontains "Irish.exe" -or $cleanFiles -notcontains "WebView2Loader.dll") {
    throw "MSI verification failed: expected Irish.exe and WebView2Loader.dll, got: $($cleanFiles -join ', ')"
}

$sizeMb = [math]::Round((Get-Item $MsiPath).Length / 1MB, 2)
$sha = (Get-FileHash $MsiPath -Algorithm SHA256).Hash
Write-Host ""
Write-Host "Built MSI installer successfully:" -ForegroundColor Green
Write-Host "  Path:      $MsiPath"
Write-Host "  Size:      $sizeMb MB"
Write-Host "  SHA-256:   $sha"
Write-Host "  Files:     $($cleanFiles -join ', ')"
Write-Host "  Shortcuts: Start Menu + Desktop"
if ($IncludeWebView2) {
    Write-Host "  WebView2:  Auto-checked and silently installed if missing"
}
$closeNote = if ($actions -contains 'WixCloseApplications') { 'Graceful app close on upgrade/uninstall' } else { 'Standard' }
Write-Host "  Actions:   $closeNote"

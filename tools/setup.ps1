# Installs Rust and a portable GCC into .toolchain\ inside this project.
# Nothing is added to PATH or installed system-wide.
# Run it through setup.cmd (that handles PowerShell's script policy for you).

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"   # makes downloads much faster in Windows PowerShell
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Root = Split-Path -Parent $PSScriptRoot
if ($Root -match " ") {
    Write-Host "This project is in a folder whose path has a space:" -ForegroundColor Red
    Write-Host "  $Root"
    Write-Host "The portable GCC cannot link from there. Move the project to a path with no spaces,"
    Write-Host "for example C:\dev\rbx-hub, then run setup.cmd again."
    exit 1
}
$Tc = Join-Path $Root ".toolchain"
$env:RUSTUP_HOME = Join-Path $Tc "rustup"
$env:CARGO_HOME = Join-Path $Tc "cargo"
New-Item -ItemType Directory -Force -Path $Tc | Out-Null

# 1. Rust (windows-gnu flavor: needs no Visual Studio, so it can live in this folder)
$cargo = Join-Path $env:CARGO_HOME "bin\cargo.exe"
if (Test-Path $cargo) {
    Write-Host "[1/3] Rust is already set up in .toolchain"
} else {
    Write-Host "[1/3] Downloading the Rust installer..."
    $init = Join-Path $Tc "rustup-init.exe"
    Invoke-WebRequest "https://static.rust-lang.org/rustup/dist/x86_64-pc-windows-gnu/rustup-init.exe" -OutFile $init
    Write-Host "      Installing Rust into .toolchain (a few minutes)..."
    & $init -y --no-modify-path --profile minimal --default-toolchain stable --default-host x86_64-pc-windows-gnu
    if ($LASTEXITCODE -ne 0) { throw "Rust install failed (exit $LASTEXITCODE)" }
    Remove-Item $init -Force
}

# 2. Portable GCC (WinLibs MinGW-w64, msvcrt build to match Rust's windows-gnu target).
#    Some dependencies compile a little C code, and Tauri needs windres for the app icon.
$gcc = Join-Path $Tc "mingw64\bin\gcc.exe"
if (Test-Path $gcc) {
    Write-Host "[2/3] GCC is already set up in .toolchain"
} else {
    Write-Host "[2/3] Looking up the latest portable GCC (WinLibs)..."
    $releases = Invoke-RestMethod "https://api.github.com/repos/brechtsanders/winlibs_mingw/releases?per_page=40" `
        -Headers @{ "User-Agent" = "rbx-hub-setup" }
    $asset = $null
    foreach ($r in $releases) {
        if ($r.prerelease) { continue }
        $asset = $r.assets |
            Where-Object { $_.name -match '^winlibs-x86_64-posix-seh-gcc-[\d.]+-mingw-w64msvcrt-[\d.]+-r\d+\.zip$' } |
            Select-Object -First 1
        if ($asset) { break }
    }
    if (-not $asset) { throw "Could not find a WinLibs msvcrt zip on GitHub." }

    $mb = [math]::Round($asset.size / 1MB)
    Write-Host "      Downloading $($asset.name) (~$mb MB)..."
    $zip = Join-Path $Tc "mingw.zip"
    Invoke-WebRequest $asset.browser_download_url -OutFile $zip
    Write-Host "      Extracting..."
    tar -xf $zip -C $Tc
    if ($LASTEXITCODE -ne 0) { throw "Extracting GCC failed" }
    Remove-Item $zip -Force
}

# 3. Node.js (portable, for building the React UI)
$node = Join-Path $Tc "node\node.exe"
if (Test-Path $node) {
    Write-Host "[3/3] Node.js is already set up in .toolchain"
} else {
    Write-Host "[3/3] Looking up the current Node.js LTS..."
    $index = Invoke-RestMethod "https://nodejs.org/dist/index.json"
    $lts = $index | Where-Object { $_.lts -and ($_.files -contains "win-x64-zip") } | Select-Object -First 1
    if (-not $lts) { throw "Could not find a Node.js LTS build for Windows." }
    $v = $lts.version
    Write-Host "      Downloading Node.js $v (~30 MB)..."
    $zip = Join-Path $Tc "node.zip"
    Invoke-WebRequest "https://nodejs.org/dist/$v/node-$v-win-x64.zip" -OutFile $zip
    Write-Host "      Extracting..."
    tar -xf $zip -C $Tc
    if ($LASTEXITCODE -ne 0) { throw "Extracting Node.js failed" }
    Remove-Item $zip -Force
    Rename-Item (Join-Path $Tc "node-$v-win-x64") "node"
}

# Link only Irish's own Windows manifest (see fix-manifest.ps1).
& (Join-Path $PSScriptRoot "fix-manifest.ps1")

# Check
$env:Path = "$($env:CARGO_HOME)\bin;$Tc\mingw64\bin;$Tc\node;$env:Path"
Write-Host ""
& $cargo --version
& $gcc --version | Select-Object -First 1
Write-Host "node $(& $node --version)"
Write-Host ""
Write-Host "Done. Everything lives in .toolchain\ inside this project."
Write-Host "Next: double-click run-app.cmd to start Irish."

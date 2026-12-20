# GCC from MinGW-w64 links its own "default-manifest.o" into every program.
# Tauri already embeds Irish's manifest (Common Controls 6, DPI awareness), so
# the linker sees two and warns ".rsrc merge failure: multiple non-default
# manifests", keeping only one of them. This swaps the toolchain's default
# manifest for an empty object, so only Irish's own manifest is linked.
# It only touches the project's tools folder, keeps a backup, and runs
# once (env.cmd calls it until the marker file exists).
$ErrorActionPreference = "Stop"
$Tc = if ($env:IRISH_TC) { $env:IRISH_TC } else { Join-Path (Split-Path -Parent $PSScriptRoot) ".toolchain" }
$Mingw = Join-Path $Tc "mingw64"
$Gcc = Join-Path $Mingw "bin\gcc.exe"
$Marker = Join-Path $Mingw ".irish-no-default-manifest"
if (Test-Path $Marker) { exit 0 }
if (-not (Test-Path $Gcc)) { exit 0 }

$targets = @(Get-ChildItem -Path $Mingw -Recurse -Filter "default-manifest.o" -File -ErrorAction SilentlyContinue)
if ($targets.Count -eq 0) {
    New-Item -ItemType File -Path $Marker -Force | Out-Null
    exit 0
}

$empty = Join-Path $env:TEMP "irish-empty-$PID.o"
"" | & $Gcc -x c -c - -o $empty
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $empty)) { throw "Could not build an empty object with gcc." }
foreach ($t in $targets) {
    $backup = "$($t.FullName).orig"
    if (-not (Test-Path $backup)) { Copy-Item $t.FullName $backup }
    Copy-Item $empty $t.FullName -Force
    Write-Host "Replaced the toolchain's default manifest: $($t.FullName)"
}
Remove-Item $empty -Force
New-Item -ItemType File -Path $Marker -Force | Out-Null

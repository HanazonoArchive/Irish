# GCC from MinGW-w64 adds its own "default-manifest.o" to every program it
# links. That causes two problems for Irish:
#  - Tauri already embeds Irish's manifest, so ld warns ".rsrc merge failure:
#    multiple non-default manifests" and keeps only one of them;
#  - GCC passes that file's path to the linker without quotes, so when the
#    tools live under a folder with a space (D:\Coding Projects\...) linking
#    fails with "cannot find D:/Coding". GCC finds its real folder even when
#    started through a link, so a link without spaces doesn't help here.
# This writes a "specs" file next to GCC's own (GCC reads it automatically)
# that is GCC's built-in settings minus that one file. It only touches the
# project's tools folder, and runs once (env.cmd calls it until the marker
# file exists). Delete the specs file to undo it.
$ErrorActionPreference = "Stop"
$Tc = if ($env:IRISH_TC) { $env:IRISH_TC } else { Join-Path (Split-Path -Parent $PSScriptRoot) ".toolchain" }
$Mingw = Join-Path $Tc "mingw64"
$Gcc = Join-Path $Mingw "bin\gcc.exe"
$Marker = Join-Path $Mingw ".irish-specs"
if (Test-Path $Marker) { exit 0 }
if (-not (Test-Path $Gcc)) { exit 0 }

$libgcc = (& $Gcc -print-libgcc-file-name | Out-String).Trim()
$libDir = Split-Path -Parent $libgcc
if (-not (Test-Path -LiteralPath $libDir)) { throw "Couldn't find GCC's lib folder ($libgcc)." }
$specsFile = Join-Path $libDir "specs"

$specs = (& $Gcc -dumpspecs | Out-String) -replace "`r`n", "`n"
$before = $specs
$specs = $specs -replace '%\{!shared:\s*%:if-exists\(default-manifest\.o%s\)\s*\}', ''
$specs = $specs -replace '%:if-exists\(default-manifest\.o%s\)', ''
$specs = $specs -replace 'default-manifest\.o%s', ''
if ($specs -ne $before) {
    # ASCII, no byte-order mark: GCC reads it as plain text.
    [IO.File]::WriteAllText($specsFile, $specs, [Text.Encoding]::ASCII)
    Write-Host "GCC set to link only Irish's own manifest: $specsFile"
}
New-Item -ItemType File -Path $Marker -Force | Out-Null

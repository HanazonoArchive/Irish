# Prints a path to this project (or toolchain) folder that has no spaces.
# The portable GCC can't link from a path with a space, so for such a folder
# this makes a directory junction (a link, it takes no space) such as
# D:\.irish-links\rbx-hub pointing at it, and prints that instead. Junctions
# need no admin rights. A path without spaces is printed unchanged.
param([Parameter(Mandatory = $true)][string]$Path)
$ErrorActionPreference = "Stop"
$Path = (Resolve-Path -LiteralPath $Path).Path.TrimEnd('\')
if ($Path -notmatch ' ') { Write-Output $Path; exit 0 }

$name = (Split-Path $Path -Leaf) -replace '[^A-Za-z0-9._-]', '-'
$bases = @(
    (Join-Path ([IO.Path]::GetPathRoot($Path)) ".irish-links"),
    (Join-Path "$($env:SystemDrive)\" ".irish-links")
) | Select-Object -Unique

foreach ($base in $bases) {
    if ($base -match ' ') { continue }
    for ($i = 0; $i -lt 20; $i++) {
        $leaf = if ($i -eq 0) { $name } else { "$name-$i" }
        $link = Join-Path $base $leaf
        if (Test-Path -LiteralPath $link) {
            $item = Get-Item -LiteralPath $link -Force
            $target = "$($item.Target | Select-Object -First 1)".TrimEnd('\')
            if ($item.LinkType -eq "Junction" -and $target -ieq $Path) { Write-Output $link; exit 0 }
            continue   # taken by something else: try the next name
        }
        try {
            New-Item -ItemType Directory -Force -Path $base | Out-Null
            New-Item -ItemType Junction -Path $link -Target $Path | Out-Null
            Write-Output $link
            exit 0
        } catch {
            break      # can't make links here (for example a FAT/exFAT drive): try the next place
        }
    }
}
[Console]::Error.WriteLine("The path has a space and Irish couldn't make a link without one:`n  $Path`nMove the folder to a path without spaces, for example D:\dev\rbx-hub.")
exit 1

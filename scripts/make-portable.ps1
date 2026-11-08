# Makes the portable Leaf (1.9.79): release\win-unpacked (made by electron-builder) + portable.txt + a short README, zipped as Leaf-Book-Library-Portable-<version>.zip.
# usage: scripts\make-portable.ps1 [-Out <folder>]    (run after `pnpm exec electron-builder --win nsis --x64`)
param([string]$Out = '')
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
$unpacked = Join-Path $root 'release\win-unpacked'
if (-not (Test-Path (Join-Path $unpacked 'Leaf Book Library.exe'))) { throw "No $unpacked\Leaf Book Library.exe - package the app first." }
if (-not $Out) { $Out = Join-Path $root 'release' }
$stage = Join-Path $env:TEMP ('leaf-portable-' + $version); $folder = Join-Path $stage 'Leaf Book Library Portable'
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory $folder | Out-Null
robocopy $unpacked $folder /E /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy failed ($LASTEXITCODE)" }
Remove-Item (Join-Path $folder 'LeafData') -Recurse -Force -ErrorAction SilentlyContinue
Set-Content (Join-Path $folder 'portable.txt') "This file makes Leaf portable: everything Leaf saves goes into the LeafData folder next to Leaf Book Library.exe.`r`nDelete this file and Leaf saves in the usual place of the computer again." -Encoding ascii
Set-Content (Join-Path $folder 'READ ME FIRST.txt') "Leaf Book Library $version, portable.`r`n`r`nRun 'Leaf Book Library.exe' from this folder (a stick, another drive, any folder you can write in). Your library list, settings, covers and downloaded models are kept in LeafData beside it; nothing is installed or left on the computer.`r`nTo update: unzip the newest Leaf-Book-Library-Portable zip over this folder (LeafData stays).`r`nBooks are read from where they are: if the drive letter of your books changes, add the folder again in Leaf." -Encoding ascii
New-Item -ItemType Directory -Force $Out | Out-Null
$zip = Join-Path $Out ('Leaf-Book-Library-Portable-' + $version + '.zip')
if (Test-Path $zip) { Remove-Item $zip -Force }
tar.exe -a -c -f $zip -C $stage 'Leaf Book Library Portable'
if ($LASTEXITCODE -ne 0) { throw "tar failed ($LASTEXITCODE)" }
Remove-Item $stage -Recurse -Force
'{0}  {1:N0} bytes' -f $zip, (Get-Item $zip).Length

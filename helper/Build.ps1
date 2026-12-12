param([switch]$Test)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw 'Requires Windows x64 with .NET Framework 4.8.' }
$out = Join-Path $PSScriptRoot 'dist'
New-Item -ItemType Directory -Path $out -Force | Out-Null
$catalog = @{}
foreach ($kind in 'champion','spell') {
    $table = @{}
    $source = Join-Path $PSScriptRoot "../src/library/data/$kind.json"
    if (Test-Path -LiteralPath $source) {
        $rows = Get-Content -Raw -Encoding UTF8 -LiteralPath $source | ConvertFrom-Json
        foreach ($row in $rows) {
            if (-not $table.ContainsKey([string]$row.key)) { $table[[string]$row.key] = $row.id }
        }
        $catalog[$kind] = $table
    }
}
if ($catalog.Count -eq 2) {
    [IO.File]::WriteAllText((Join-Path $out 'catalog.json'),($catalog | ConvertTo-Json -Depth 5 -Compress), [Text.UTF8Encoding]::new($false))
} else {
    Copy-Item -LiteralPath 'catalog.json' -Destination (Join-Path $out 'catalog.json') -Force
}
# Reuse the installable site's mark in Explorer. Store the icon container only
# in dist, so no second master image is required in the website repository.
$logo = Join-Path $PSScriptRoot '../public/assets/brand/icon-192.png'
if (-not (Test-Path -LiteralPath $logo)) { $logo = Join-Path $PSScriptRoot 'icon-192.png' }
Copy-Item -LiteralPath $logo -Destination (Join-Path $out 'icon-192.png') -Force
Add-Type -AssemblyName System.Drawing
$sourceImage = [Drawing.Image]::FromFile($logo)
$sizes = @(16,24,32,48,64,128,192)
$frames = [Collections.Generic.List[byte[]]]::new()
try {
    foreach ($size in $sizes) {
        $bitmap = [Drawing.Bitmap]::new($size,$size)
        $surface = [Drawing.Graphics]::FromImage($bitmap)
        $stream = [IO.MemoryStream]::new()
        try {
            $surface.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $surface.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            $surface.DrawImage($sourceImage,0,0,$size,$size)
            $bitmap.Save($stream,[Drawing.Imaging.ImageFormat]::Png)
            $frames.Add($stream.ToArray())
        } finally { $surface.Dispose(); $bitmap.Dispose(); $stream.Dispose() }
    }
} finally { $sourceImage.Dispose() }
$ico = [IO.BinaryWriter]::new([IO.File]::Create((Join-Path $out 'mark.ico')))
try {
    $ico.Write([uint16]0)
    $ico.Write([uint16]1)
    $ico.Write([uint16]$sizes.Count)
    $offset = 6+16*$sizes.Count
    for ($i=0;$i -lt $sizes.Count;$i++) {
        $ico.Write([byte]$sizes[$i])
        $ico.Write([byte]$sizes[$i])
        $ico.Write([uint16]0)
        $ico.Write([uint16]1)
        $ico.Write([uint16]32)
        $ico.Write([uint32]$frames[$i].Length)
        $ico.Write([uint32]$offset)
        $offset += $frames[$i].Length
    }
    foreach ($frame in $frames) { $ico.Write([byte[]]$frame) }
} finally { $ico.Dispose() }
$common = @('/nologo','/win32icon:dist\mark.ico','/platform:x64','/optimize+','/warn:4','/codepage:65001',
    '/r:System.Web.Extensions.dll','/r:System.Management.dll','/r:System.Security.dll',
    '/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/resource:dist\catalog.json,catalog.json',
    'Game.cs','Transport.cs','History.cs','LocalEvidence.cs','Operations.cs','Preferences.cs','Dialogs.cs','Controls.cs','/win32manifest:sync.manifest')
& $compiler '/target:winexe' '/out:dist\WJSync.exe' @common 'Window.cs'
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
if ($Test) {
    & $compiler '/target:exe' '/main:Wj.Sync' '/out:dist\Check.exe' @common 'Window.cs' 'Tests.cs'
    if ($LASTEXITCODE -ne 0) { throw 'Test build failed' }
    & '.\dist\Check.exe'
    if ($LASTEXITCODE -ne 0) { throw 'Tests failed' }
}
# Hosts launched from another PowerShell runtime can inherit a different module path.
$hash = [System.Security.Cryptography.SHA256]::Create()
try {
    $program = [IO.File]::ReadAllBytes((Join-Path $out 'WJSync.exe'))
    'WJSync.exe SHA256 ' + [BitConverter]::ToString($hash.ComputeHash($program)).Replace('-','')
} finally { $hash.Dispose() }

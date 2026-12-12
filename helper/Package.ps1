$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
& .\Build.ps1 -Test
$files = @(
    'dist\WJSync.exe','dist\catalog.json','dist\icon-192.png','README.md','Build.ps1','Package.ps1',
    'Game.cs','Transport.cs','History.cs','LocalEvidence.cs','Operations.cs','Preferences.cs','Dialogs.cs','Controls.cs','sync.manifest',
    'Tests.cs','Window.cs','verify-site.mjs'
)
Compress-Archive -LiteralPath $files -DestinationPath '.\dist\WJSync-win-x64.zip' -Force
Get-FileHash -LiteralPath '.\dist\WJSync-win-x64.zip' -Algorithm SHA256

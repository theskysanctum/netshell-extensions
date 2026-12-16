# Copies every extension folder here into %APPDATA%\NetStar Shell\Extensions, which is where NetStar Shell
# reads them from. The folder name is the id, and an existing folder of the same id is replaced.

$ErrorActionPreference = 'Stop'

$source = $PSScriptRoot
$target = Join-Path $env:APPDATA 'NetStar Shell\Extensions'
New-Item -ItemType Directory -Force -Path $target | Out-Null

$copied = 0
Get-ChildItem -Path $source -Directory | Where-Object {
  $_.Name -ne '.git' -and (Test-Path (Join-Path $_.FullName 'extension.json'))
} | ForEach-Object {
  $destination = Join-Path $target $_.Name
  if (Test-Path $destination) { Remove-Item -Recurse -Force $destination }
  Copy-Item -Recurse -Force $_.FullName $destination
  # A checked-out dependency is not part of the extension NetStar Shell runs.
  Get-ChildItem -Path $destination -Directory -Filter 'node_modules' -ErrorAction SilentlyContinue |
    Remove-Item -Recurse -Force
  Write-Host "Installed $($_.Name) -> $destination"
  $copied += 1
}

if ($copied -eq 0) {
  Write-Host "No extension folders found in $source"
} else {
  Write-Host "Installed $copied extension(s). Open the Extensions tab in NetStar Shell."
}

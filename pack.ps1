<#
  Packs .\extension into a signed CRX with Edge (no developer mode needed),
  works out the extension ID, and writes everything you need into .\dist:

    site-restyler.crx        the packed extension
    update.xml               update manifest the policy points at
    install-policy.reg       registry file that force-installs it

  Usage:   powershell -ExecutionPolicy Bypass -File .\pack.ps1 [-InstallDir C:\EdgeExt]
  Then copy the contents of .\dist to -InstallDir (default C:\EdgeExt) and import install-policy.reg.

  Keep .\keys\site-restyler.pem safe. It fixes the extension ID. Lose it and you
  get a new ID, which means a new policy entry and users lose their saved rules.
#>
param(
  [string]$InstallDir = 'C:\EdgeExt',
  [string]$Edge = ''
)
$ErrorActionPreference = 'Stop'

$root = $PSScriptRoot
$src  = Join-Path $root 'extension'
$dist = Join-Path $root 'dist'
$keys = Join-Path $root 'keys'
New-Item -ItemType Directory -Force -Path $dist, $keys | Out-Null

if (-not $Edge) {
  $Edge = @(
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
  ) | Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $Edge) { throw 'msedge.exe not found. Pass -Edge <full path>.' }

$manifest = Get-Content (Join-Path $src 'manifest.json') -Raw | ConvertFrom-Json
$version  = $manifest.version
$pem      = Join-Path $keys 'site-restyler.pem'
$profile  = Join-Path $env:TEMP 'site-restyler-pack-profile'

# A separate profile stops the command being handed to an already-running Edge.
$packArgs = @("--pack-extension=`"$src`"", "--user-data-dir=`"$profile`"", '--no-first-run')
if (Test-Path $pem) { $packArgs += "--pack-extension-key=`"$pem`"" }

Remove-Item (Join-Path $root 'extension.crx') -ErrorAction SilentlyContinue
Start-Process -FilePath $Edge -ArgumentList $packArgs -Wait

$outCrx = Join-Path $root 'extension.crx'
$outPem = Join-Path $root 'extension.pem'
if (-not (Test-Path $outCrx)) { throw 'Packing failed: extension.crx was not created. Close Edge and try again.' }
Move-Item $outCrx (Join-Path $dist 'site-restyler.crx') -Force
if (Test-Path $outPem) { Move-Item $outPem $pem -Force; Write-Host "New key created: $pem  (back this up!)" }

# --- Extension ID: read from the CRX3 header (no OpenSSL needed) ---
function Read-Varint([byte[]]$buf, [ref]$p) {
  [uint64]$v = 0; $shift = 0
  while ($true) {
    $x = $buf[$p.Value]; $p.Value++
    $v = $v -bor ([uint64]($x -band 0x7F) -shl $shift)
    if (($x -band 0x80) -eq 0) { break }
    $shift += 7
  }
  return $v
}
function Get-CrxId([string]$Path) {
  $b = [IO.File]::ReadAllBytes($Path)
  if ([Text.Encoding]::ASCII.GetString($b, 0, 4) -ne 'Cr24') { throw 'Not a CRX file.' }
  if ([BitConverter]::ToUInt32($b, 4) -ne 3) { throw 'Only CRX3 is supported.' }
  $end = 12 + [int][BitConverter]::ToUInt32($b, 8)
  $p = [ref]12
  while ($p.Value -lt $end) {
    $tag   = Read-Varint $b $p
    $field = [int]($tag -shr 3)
    $wire  = [int]($tag -band 7)
    if ($wire -eq 2) {
      $len = [int](Read-Varint $b $p)
      if ($field -eq 10000) {              # signed_header_data -> { crx_id = field 1 }
        $q = [ref]$p.Value
        $innerEnd = $p.Value + $len
        while ($q.Value -lt $innerEnd) {
          $t2 = Read-Varint $b $q
          if (([int]($t2 -band 7)) -ne 2) { throw 'Unexpected CRX header layout.' }
          $l2 = [int](Read-Varint $b $q)
          if ([int]($t2 -shr 3) -eq 1 -and $l2 -eq 16) {
            $sb = New-Object Text.StringBuilder
            for ($i = 0; $i -lt 16; $i++) {
              $byte = $b[$q.Value + $i]
              [void]$sb.Append([char](97 + ($byte -shr 4)))
              [void]$sb.Append([char](97 + ($byte -band 15)))
            }
            return $sb.ToString()
          }
          $q.Value += $l2
        }
      }
      $p.Value += $len
    } elseif ($wire -eq 0) {
      [void](Read-Varint $b $p)
    } else {
      throw "Unexpected wire type $wire in CRX header."
    }
  }
  throw 'Could not find the extension ID in the CRX header.'
}

$id = Get-CrxId (Join-Path $dist 'site-restyler.crx')
$crxUrl = 'file:///' + ($InstallDir -replace '\\', '/').TrimEnd('/') + '/site-restyler.crx'
$xmlUrl = 'file:///' + ($InstallDir -replace '\\', '/').TrimEnd('/') + '/update.xml'

@"
<?xml version="1.0" encoding="UTF-8"?>
<gupdate xmlns="http://www.google.com/update2/response" protocol="2.0">
  <app appid="$id">
    <updatecheck codebase="$crxUrl" version="$version"/>
  </app>
</gupdate>
"@ | Set-Content -Path (Join-Path $dist 'update.xml') -Encoding UTF8

@"
Windows Registry Editor Version 5.00

; If value "1" is already used by another force-installed extension, change the name below.
[HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Edge\ExtensionInstallForcelist]
"1"="$id;$xmlUrl"
"@ | Set-Content -Path (Join-Path $dist 'install-policy.reg') -Encoding Unicode

Write-Host ''
Write-Host "Extension ID : $id"
Write-Host "Version      : $version"
Write-Host "Output       : $dist"
Write-Host ''
Write-Host "Next: copy the contents of dist\ to $InstallDir, import install-policy.reg, restart Edge."

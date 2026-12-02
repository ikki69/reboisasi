# lib.ps1 — utilitas bersama Reboisasi
# Hashing deterministik, tanggal, katalog spesies, I/O hutan, status README.

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

# Emoji dan aksen tetap tampil benar di konsol Windows.
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch { }

$script:RootDir    = Split-Path -Parent $PSScriptRoot
$script:ForestFile = Join-Path (Join-Path $script:RootDir 'data') 'forest.jsonl'
$script:GrowthFile = Join-Path (Join-Path $script:RootDir 'data') 'pertumbuhan.jsonl'
$script:SpeciesFile = Join-Path (Join-Path $script:RootDir 'data') 'species.tsv'
$script:StatsFile  = Join-Path (Join-Path $script:RootDir 'assets') 'stats.svg'
$script:ReadmeFile = Join-Path $script:RootDir 'README.md'
$script:Invariant  = [System.Globalization.CultureInfo]::InvariantCulture

$script:Bulan = @(
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
)

function Get-RootDir { return $script:RootDir }
function Get-ForestPath { return $script:ForestFile }
function Get-GrowthPath { return $script:GrowthFile }
function Get-StatsPath { return $script:StatsFile }
function Get-ReadmePath { return $script:ReadmeFile }

function Get-Today {
  (Get-Date).ToString('yyyy-MM-dd', $script:Invariant)
}

function ConvertTo-Hari {
  param([Parameter(Mandatory)][string]$Value)
  [datetime]::ParseExact($Value, 'yyyy-MM-dd', $script:Invariant, [System.Globalization.DateTimeStyles]::None)
}

function Format-Hari {
  param([Parameter(Mandatory)][datetime]$Tanggal)
  $Tanggal.ToString('yyyy-MM-dd', $script:Invariant)
}

function Format-HariManusia {
  param([Parameter(Mandatory)][string]$Hari)
  $d = ConvertTo-Hari $Hari
  '{0} {1} {2}' -f $d.Day, $script:Bulan[$d.Month - 1], $d.Year
}

function Format-HariPendek {
  param([Parameter(Mandatory)][string]$Hari)
  $d = ConvertTo-Hari $Hari
  '{0:00}.{1:00}.{2}' -f $d.Day, $d.Month, $d.Year
}

# --- hash ------------------------------------------------------------------

function Get-Sha256 {
  param([Parameter(Mandatory)][string]$Text)
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try {
    return $sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($Text))
  } finally {
    $sha.Dispose()
  }
}

function Get-SeedInt {
  param([Parameter(Mandatory)][string]$Text, [Parameter(Mandatory)][int]$Modulo)
  $bytes = Get-Sha256 $Text
  $n = [System.BitConverter]::ToUInt64($bytes, 0)
  return [int]($n % [uint64]$Modulo)
}

function Get-SeedHex {
  param([Parameter(Mandatory)][string]$Text, [int]$Length = 10)
  $bytes = Get-Sha256 $Text
  $sb = New-Object System.Text.StringBuilder
  for ($i = 0; $i -lt [math]::Ceiling($Length / 2); $i++) {
    [void]$sb.Append($bytes[$i].ToString('x2'))
  }
  return $sb.ToString().Substring(0, $Length)
}

# --- katalog & data --------------------------------------------------------

function Read-Species {
  if (-not (Test-Path -LiteralPath $script:SpeciesFile)) {
    throw "Katalog spesies tidak ditemukan: $script:SpeciesFile"
  }
  $rows = @(Get-Content -LiteralPath $script:SpeciesFile -Encoding UTF8 |
      Where-Object { $_.Trim().Length -gt 0 -and -not $_.TrimStart().StartsWith('#') })
  $list = New-Object System.Collections.ArrayList
  foreach ($row in $rows) {
    $f = $row -split "`t"
    if ($f.Count -lt 6) { continue }
    [void]$list.Add([pscustomobject]@{
        Slug   = $f[0].Trim()
        Nama   = $f[1].Trim()
        Latin  = $f[2].Trim()
        Hue    = [int]$f[3]
        Spread = [double]::Parse($f[4], $script:Invariant)
        Form   = $f[5].Trim()
      })
  }
  return @($list)
}

function Read-Forest {
  if (-not (Test-Path -LiteralPath $script:ForestFile)) { return @() }
  $lines = @(Get-Content -LiteralPath $script:ForestFile -Encoding UTF8 |
      Where-Object { $_.Trim().Length -gt 0 })
  $list = New-Object System.Collections.ArrayList
  foreach ($line in $lines) {
    try {
      [void]$list.Add(($line | ConvertFrom-Json))
    } catch {
      Write-Warning "Baris tidak terbaca, dilewati: $line"
    }
  }
  return @($list)
}

function Add-ForestLine {
  param([Parameter(Mandatory)][string]$Line)
  $dir = Split-Path -Parent $script:ForestFile
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  [System.IO.File]::AppendAllText($script:ForestFile, $Line + "`n", (New-Object System.Text.UTF8Encoding($false)))
}

function Add-GrowthLine {
  param([Parameter(Mandatory)][string]$Line)
  $dir = Split-Path -Parent $script:GrowthFile
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  [System.IO.File]::AppendAllText($script:GrowthFile, $Line + "`n", (New-Object System.Text.UTF8Encoding($false)))
}

# --- util tulis ------------------------------------------------------------

function Write-Utf8 {
  param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][string]$Text)
  $dir = Split-Path -Parent $Path
  if ($dir -and -not (Test-Path -LiteralPath $dir)) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
  }
  [System.IO.File]::WriteAllText($Path, $Text, (New-Object System.Text.UTF8Encoding($false)))
}

function Update-ReadmeStatus {
  param(
    [Parameter(Mandatory)]$Record,
    [Parameter(Mandatory)]$Species,
    [Parameter(Mandatory)][int]$Total
  )
  if (-not (Test-Path -LiteralPath $script:ReadmeFile)) { return }
  $text = [System.IO.File]::ReadAllText($script:ReadmeFile)
  $pattern = '(?s)<!-- HUTAN:START -->.*?<!-- HUTAN:END -->'
  if ($text -notmatch $pattern) { return }

  $blockText = @"
<!-- HUTAN:START -->
> **$Total pohon.** Terakhir menanam **$($Species.Nama)** — *$($Species.Latin)*.
<!-- HUTAN:END -->
"@
  $evaluator = [System.Text.RegularExpressions.MatchEvaluator] { param($match) return $blockText }
  $baru = [System.Text.RegularExpressions.Regex]::Replace($text, $pattern, $evaluator)
  if ($baru -ne $text) { Write-Utf8 -Path $script:ReadmeFile -Text $baru }
}

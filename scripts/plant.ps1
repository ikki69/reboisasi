<#
.SYNOPSIS
  Menanam pohon di hutan Reboisasi.

.DESCRIPTION
  Setiap tanggal hanya boleh punya satu pohon. Semua atribut pohon
  (spesies, posisi, tinggi, warna) dihitung deterministik dari tanggalnya,
  sehingga pohon yang sama selalu tampil sama di mana pun.

  Dengan -PerDay N, satu hari dipecah menjadi N commit: commit pertama
  menanam pohonnya, commit berikutnya mencatat tahap pertumbuhannya di
  data/pertumbuhan.jsonl. Semua commit memakai tanggal hari itu.

.EXAMPLE
  pwsh scripts/plant.ps1
  Tanam pohon untuk hari ini, lalu perbarui statistik.

.EXAMPLE
  pwsh scripts/plant.ps1 -Date 2026-12-02 -Commit
  Tanam pohon bertanggal tertentu dan commit.

.EXAMPLE
  pwsh scripts/plant.ps1 -CatchUp -Commit
  Tanam semua tanggal yang terlewat sampai hari ini.

.EXAMPLE
  pwsh scripts/plant.ps1 -CatchUp -PerDay 20 -Commit
  Kejar tanggal yang terlewat, 20 commit untuk setiap hari.
#>
[CmdletBinding()]
param(
  [string]$Date,
  [switch]$CatchUp,
  [string]$From,
  [switch]$Commit,
  [switch]$Push,
  [int]$PerDay = 1
)

. (Join-Path $PSScriptRoot 'lib.ps1')

if ($PerDay -lt 1) { $PerDay = 1 }
if ($PerDay -gt 50) {
  Write-Warning '-PerDay dibatasi 50 commit per hari.'
  $PerDay = 50
}

$Salt = 'reboisasi/v1'
$species = @(Read-Species)
if ($species.Count -eq 0) { throw 'Katalog spesies kosong.' }

# --- tentukan tanggal yang akan ditanam ------------------------------------
$records = @(Read-Forest)
$petaHari = @{}      # tanggal -> record
$sudahAda = @{}      # tanggal -> slug spesies
$hariTerakhir = $null
foreach ($r in $records) {
  $petaHari[$r.date] = $r
  $sudahAda[$r.date] = $r.species
  if (-not $hariTerakhir -or $r.date -gt $hariTerakhir) { $hariTerakhir = $r.date }
}

# Berapa tahap pertumbuhan yang sudah tercatat untuk setiap tanggal.
$tahapAda = @{}
$growthPath = Get-GrowthPath
if (Test-Path -LiteralPath $growthPath) {
  foreach ($baris in (Get-Content -LiteralPath $growthPath -Encoding UTF8)) {
    if (-not $baris.Trim()) { continue }
    try {
      $g = $baris | ConvertFrom-Json
      if ($tahapAda.ContainsKey($g.date)) { $tahapAda[$g.date]++ }
      else { $tahapAda[$g.date] = 1 }
    } catch { }
  }
}

$hariIni = Get-Today
$targets = New-Object System.Collections.ArrayList

if ($Date) {
  if (-not $Date -match '^\d{4}-\d{2}-\d{2}$') { throw "Format -Date harus YYYY-MM-DD (contoh: 2026-12-02)." }
  [void]$targets.Add($Date)
}
elseif ($CatchUp) {
  # Lanjutkan sehari setelah pohon terakhir. Memulai dari tanggal terakhir
  # membuat workflow harian selalu no-op karena tanggal itu sudah tertanam.
  $mulai = if ($From) { ConvertTo-Hari $From }
  elseif ($hariTerakhir) { (ConvertTo-Hari $hariTerakhir).AddDays(1) }
  else { ConvertTo-Hari $hariIni }
  $akhir = ConvertTo-Hari $hariIni
  if ($mulai -gt $akhir) {
    Write-Host 'Tidak ada tanggal yang perlu ditanam.' -ForegroundColor DarkGray
    return
  }
  $d = $mulai
  while ($d -le $akhir) {
    [void]$targets.Add((Format-Hari $d))
    $d = $d.AddDays(1)
  }
}
else {
  [void]$targets.Add($hariIni)
}

if ($Commit) {
  & git rev-parse --git-dir *> $null
  if ($LASTEXITCODE -ne 0) { throw 'Folder ini belum berupa repo git. Jalankan: git init -b main' }

  # Jangan gagal hanya karena identitas git belum diatur.
  $emailGit = & git config --get user.email 2>$null
  if (-not $emailGit) {
    & git config user.name 'Rifqi'
    & git config user.email '143815475+ikki69@users.noreply.github.com'
  }
}

# --- bantuan commit --------------------------------------------------------

function Set-CommitStamp {
  param(
    [Parameter(Mandatory)][string]$Hari,
    [int]$Detik = 0
  )
  # Semua commit satu hari memakai tanggal yang sama; detiknya maju sedikit
  # supaya urutan tahap enak dibaca di git log.
  $stamp = '{0}T09:17:{1:00}+07:00' -f $Hari, $Detik
  $env:GIT_AUTHOR_DATE = $stamp
  $env:GIT_COMMITTER_DATE = $stamp
}

function Clear-CommitStamp {
  Remove-Item Env:\GIT_AUTHOR_DATE -ErrorAction SilentlyContinue
  Remove-Item Env:\GIT_COMMITTER_DATE -ErrorAction SilentlyContinue
}

function Save-Commit {
  param(
    [Parameter(Mandatory)][string]$Hari,
    [Parameter(Mandatory)][string]$Pesan,
    [int]$Detik = 0
  )
  Set-CommitStamp -Hari $Hari -Detik $Detik
  & git add -A -- data assets README.md | Out-Null
  & git commit -q -m $Pesan
  Clear-CommitStamp
  return ($LASTEXITCODE -eq 0)
}

# Tahap pertumbuhan: persentase tinggi akhir, mengikuti kurva yang melambat.
function Get-TinggiTahap {
  param([int]$Tahap, [int]$Dari)
  $akhir = 1.0 - [math]::Exp(-3.2)
  $kini = 1.0 - [math]::Exp(-3.2 * ($Tahap / [double]$Dari))
  return [int][math]::Round(100.0 * $kini / $akhir)
}

function Add-TahapPertumbuhan {
  param(
    [Parameter(Mandatory)][string]$Hari,
    [Parameter(Mandatory)][int]$NomorHari,
    [Parameter(Mandatory)][int]$Tahap,
    [Parameter(Mandatory)][int]$Dari,
    [Parameter(Mandatory)][double]$Tinggi
  )
  $persen = Get-TinggiTahap -Tahap $Tahap -Dari $Dari
  $cm = [int][math]::Round(100.0 * $Tinggi * ($persen / 100.0))
  $tmpl = '{{"date":"{0}","day":{1},"tahap":{2},"dari":{3},"tumbuh":{4},"tinggi_cm":{5}}}'
  $baris = $tmpl -f $Hari, $NomorHari, $Tahap, $Dari, $persen, $cm
  Add-GrowthLine $baris
}

# --- tanam -----------------------------------------------------------------
$ditanam = 0
$ditambal = 0
$nomor = $records.Count

foreach ($hari in $targets) {
  $d = ConvertTo-Hari $hari

  # Sudah ada pohonnya? Kalau -PerDay lebih besar dari yang tercatat,
  # lengkapi tahap pertumbuhannya tanpa menanam pohon baru.
  if ($sudahAda.ContainsKey($hari)) {
    $sudah = if ($tahapAda.ContainsKey($hari)) { $tahapAda[$hari] } else { 0 }
    $maksTahap = $PerDay - 1
    if ($Commit -and $maksTahap -gt $sudah) {
      $rec = $petaHari[$hari]
      $nomorHari = if ($rec.PSObject.Properties['day']) { [int]$rec.day } else { 0 }
      $tinggiRec = if ($rec.PSObject.Properties['h']) { [double]$rec.h } else { 1.0 }

      for ($t = $sudah + 2; $t -le $PerDay; $t++) {
        Add-TahapPertumbuhan -Hari $hari -NomorHari $nomorHari -Tahap $t -Dari $PerDay -Tinggi $tinggiRec
        $ok = Save-Commit -Hari $hari -Detik ($t - 1) -Pesan ('Reboisasi {0} · pertumbuhan {1}/{2}' -f $hari, $t, $PerDay)
        if (-not $ok) { Write-Warning "Commit tahap $t untuk $hari gagal." }
      }
      $tahapAda[$hari] = $PerDay - 1
      $ditambal++
      Write-Host ("  · {0} sudah punya pohon; tahap pertumbuhan dilengkapi sampai {1}." -f $hari, $PerDay) -ForegroundColor DarkGray
    }
    else {
      Write-Host "  · $hari sudah punya pohon, dilewati." -ForegroundColor DarkGray
    }
    continue
  }

  $nomor++
  $idxSp = Get-SeedInt "spesies:${hari}:$Salt" $species.Count

  # Hutan tidak menanam spesies yang sama dua hari berturut-turut.
  $kunciKemarin = Format-Hari ($d.AddDays(-1))
  if ($sudahAda.ContainsKey($kunciKemarin) -and $sudahAda[$kunciKemarin] -eq $species[$idxSp].Slug) {
    $idxSp = ($idxSp + 1) % $species.Count
  }
  $sp = $species[$idxSp]

  # Sebaran rendah-diskrepansi (rasio emas) supaya pohon tidak menumpuk,
  # ditambah sedikit jitter agar terasa alami.
  $jitter = (Get-SeedInt "x:${hari}:$Salt" 1000) / 1000.0
  $x = (($nomor * 0.6180339887498949) % 1.0 + ($jitter - 0.5) * 0.07)
  $x = (($x % 1.0) + 1.0) % 1.0

  $tinggi = 0.80 + (Get-SeedInt "h:${hari}:$Salt" 460) / 1000.0
  $hueGeser = (Get-SeedInt "hue:${hari}:$Salt" 25) - 12
  $seed = Get-SeedHex "seed:${hari}:$Salt" 10

  $xStr = $x.ToString('0.####', $script:Invariant)
  $hStr = $tinggi.ToString('0.###', $script:Invariant)

  $tmpl = '{{"date":"{0}","day":{1},"species":"{2}","x":{3},"h":{4},"hue":{5},"seed":"{6}","notes":""}}'
  $line = $tmpl -f $hari, $nomor, $sp.Slug, $xStr, $hStr, $hueGeser, $seed

  Add-ForestLine $line
  $petaHari[$hari] = [pscustomobject]@{ date = $hari; day = $nomor; species = $sp.Slug; h = $tinggi }
  $sudahAda[$hari] = $sp.Slug
  $ditanam++

  Update-ReadmeStatus -Record ([pscustomobject]@{ date = $hari; day = $nomor }) -Species $sp -Total $nomor

  Write-Host ("  🌱 {0} · {1} ({2}) · hari ke-{3}" -f $hari, $sp.Nama, $sp.Latin, $nomor) -ForegroundColor Green

  # Statistik ikut tanggal pohon ini, jadi setiap commit berdiri sendiri.
  & (Join-Path $PSScriptRoot 'stats.ps1') -Quiet

  if ($Commit) {
    $ok = Save-Commit -Hari $hari -Detik 0 -Pesan ('Reboisasi {0} · {1} (hari ke-{2})' -f $hari, $sp.Nama, $nomor)
    if (-not $ok) { Write-Warning "Commit pohon $hari gagal (mungkin tidak ada perubahan)." }

    # Tahap pertumbuhan: satu baris + satu commit per tahap.
    for ($t = 2; $t -le $PerDay; $t++) {
      Add-TahapPertumbuhan -Hari $hari -NomorHari $nomor -Tahap $t -Dari $PerDay -Tinggi $tinggi
      $ok = Save-Commit -Hari $hari -Detik ($t - 1) -Pesan ('Reboisasi {0} · pertumbuhan {1}/{2}' -f $hari, $t, $PerDay)
      if (-not $ok) { Write-Warning "Commit tahap $t untuk $hari gagal." }
    }
    $tahapAda[$hari] = $PerDay - 1
  }
}

if ($ditanam -eq 0 -and $ditambal -eq 0) {
  Write-Host 'Hutan tidak berubah.' -ForegroundColor DarkGray
  return
}

if ($ditanam -gt 0) {
  Write-Host ("`n{0} pohon ditanam · total {1} pohon · {2} commit per hari." -f $ditanam, $nomor, $PerDay) -ForegroundColor Cyan
}
else {
  Write-Host ("`n{0} hari dilengkapi · {1} commit per hari." -f $ditambal, $PerDay) -ForegroundColor Cyan
}

if ($Push) {
  $remotes = @(& git remote)
  if ($LASTEXITCODE -eq 0 -and $remotes.Count -gt 0) {
    & git pull --rebase --autostash -q
    & git push
    if ($LASTEXITCODE -eq 0) { Write-Host 'Didorong ke remote.' -ForegroundColor Cyan }
    else { Write-Warning 'Push gagal. Periksa remote/kredensial.' }
  }
  else {
    Write-Warning 'Belum ada remote. Tambahkan dengan: git remote add origin <url>'
  }
}

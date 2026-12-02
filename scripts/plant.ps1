<#
.SYNOPSIS
  Menanam pohon di hutan Reboisasi.

.DESCRIPTION
  Setiap tanggal hanya boleh punya satu pohon. Semua atribut pohon
  (spesies, posisi, tinggi, warna) dihitung deterministik dari tanggalnya,
  sehingga pohon yang sama selalu tampil sama di mana pun.

.EXAMPLE
  pwsh scripts/plant.ps1
  Tanam pohon untuk hari ini, lalu perbarui statistik.

.EXAMPLE
  pwsh scripts/plant.ps1 -Date 2026-12-02 -Commit
  Tanam pohon bertanggal tertentu dan commit.

.EXAMPLE
  pwsh scripts/plant.ps1 -CatchUp -Commit
  Tanam semua tanggal yang terlewat sampai hari ini.
#>
[CmdletBinding()]
param(
  [string]$Date,
  [switch]$CatchUp,
  [string]$From,
  [switch]$Commit,
  [switch]$Push
)

. (Join-Path $PSScriptRoot 'lib.ps1')

$Salt = 'reboisasi/v1'
$species = @(Read-Species)
if ($species.Count -eq 0) { throw 'Katalog spesies kosong.' }

# --- tentukan tanggal yang akan ditanam ------------------------------------
$records = @(Read-Forest)
$sudahAda = @{}
$hariTerakhir = $null
foreach ($r in $records) {
  $sudahAda[$r.date] = $r.species
  if (-not $hariTerakhir -or $r.date -gt $hariTerakhir) { $hariTerakhir = $r.date }
}

$hariIni = Get-Today
$targets = New-Object System.Collections.ArrayList

if ($Date) {
  if (-not $Date -match '^\d{4}-\d{2}-\d{2}$') { throw "Format -Date harus YYYY-MM-DD (contoh: 2026-12-02)." }
  [void]$targets.Add($Date)
}
elseif ($CatchUp) {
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
}

# --- tanam -----------------------------------------------------------------
$ditanam = 0
$nomor = $records.Count

foreach ($hari in $targets) {
  if ($sudahAda.ContainsKey($hari)) {
    Write-Host "  · $hari sudah punya pohon, dilewati." -ForegroundColor DarkGray
    continue
  }

  $nomor++
  $d = ConvertTo-Hari $hari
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
  $sudahAda[$hari] = $sp.Slug
  $ditanam++

  Update-ReadmeStatus -Record ([pscustomobject]@{ date = $hari; day = $nomor }) -Species $sp -Total $nomor

  Write-Host ("  🌱 {0} · {1} ({2}) · hari ke-{3}" -f $hari, $sp.Nama, $sp.Latin, $nomor) -ForegroundColor Green

  # Statistik ikut tanggal pohon ini, jadi setiap commit berdiri sendiri.
  & (Join-Path $PSScriptRoot 'stats.ps1') -Quiet

  if ($Commit) {
    $env:GIT_AUTHOR_DATE = "${hari}T09:17:00+07:00"
    $env:GIT_COMMITTER_DATE = $env:GIT_AUTHOR_DATE
    & git add -A -- data assets README.md | Out-Null
    & git commit -q -m ("Reboisasi {0} · {1} (hari ke-{2})" -f $hari, $sp.Nama, $nomor)
    Remove-Item Env:\GIT_AUTHOR_DATE -ErrorAction SilentlyContinue
    Remove-Item Env:\GIT_COMMITTER_DATE -ErrorAction SilentlyContinue
    if ($LASTEXITCODE -ne 0) { Write-Warning "Commit untuk $hari gagal (mungkin tidak ada perubahan)." }
  }
}

if ($ditanam -eq 0) {
  Write-Host 'Hutan tidak berubah.' -ForegroundColor DarkGray
  return
}

Write-Host ("`n{0} pohon ditanam · total {1} pohon." -f $ditanam, $nomor) -ForegroundColor Cyan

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

<#
.SYNOPSIS
  Menanam pohon di hutan Reboisasi.

.DESCRIPTION
  Setiap tanggal hanya boleh punya satu pohon. Semua atribut pohon
  (spesies, posisi, tinggi, warna) dihitung deterministik dari tanggalnya,
  sehingga pohon yang sama selalu tampil sama di mana pun.

  Setiap tanggal yang baru ditanam menghasilkan satu commit yang menambahkan
  pohon untuk tanggal tersebut. Tanggal yang sudah memiliki pohon dilewati.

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
  pwsh scripts/plant.ps1 -CatchUp -Commit
  Kejar tanggal yang terlewat; satu commit dan satu pohon per tanggal.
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

if ($PerDay -ne 1) {
  throw 'Setiap tanggal hanya boleh menghasilkan satu commit yang menambahkan satu pohon. Parameter -PerDay selain 1 tidak didukung.'
}

$Salt = 'reboisasi/v1'
$species = @(Read-Species)
if ($species.Count -eq 0) { throw 'Katalog spesies kosong.' }

# --- tentukan tanggal yang akan ditanam ------------------------------------
$records = @(Read-Forest)
$sudahAda = @{}      # tanggal -> slug spesies
$hariPertama = $null
$hariTerakhir = $null
foreach ($r in $records) {
  $sudahAda[$r.date] = $r.species
  if (-not $hariPertama -or $r.date -lt $hariPertama) { $hariPertama = $r.date }
  if (-not $hariTerakhir -or $r.date -gt $hariTerakhir) { $hariTerakhir = $r.date }
}

$hariIni = Get-Today
$targets = New-Object System.Collections.ArrayList

if ($Date) {
  if (-not $Date -match '^\d{4}-\d{2}-\d{2}$') { throw "Format -Date harus YYYY-MM-DD (contoh: 2026-12-02)." }
  [void]$targets.Add($Date)
}
elseif ($CatchUp) {
  # Isi tanggal kosong di antara pohon pertama dan terakhir sebelum lanjut ke hari ini.
  $mulai = if ($From) { ConvertTo-Hari $From }
  elseif ($hariTerakhir) {
    $kandidat = ConvertTo-Hari $hariPertama
    $akhirTertanam = ConvertTo-Hari $hariTerakhir
    while ($kandidat -le $akhirTertanam -and $sudahAda.ContainsKey((Format-Hari $kandidat))) {
      $kandidat = $kandidat.AddDays(1)
    }
    if ($kandidat -gt $akhirTertanam) { $kandidat = $akhirTertanam.AddDays(1) }
    $kandidat
  }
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
  param([Parameter(Mandatory)][string]$Hari)
  $stamp = '{0}T09:17:00+07:00' -f $Hari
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
    [Parameter(Mandatory)][string]$Pesan
  )
  Set-CommitStamp -Hari $Hari
  & git add -A -- data/forest.jsonl assets/stats.svg README.md | Out-Null
  & git commit -q -m $Pesan -- data/forest.jsonl assets/stats.svg README.md
  Clear-CommitStamp
  return ($LASTEXITCODE -eq 0)
}

# --- tanam -----------------------------------------------------------------
$ditanam = 0
$nomor = $records.Count

foreach ($hari in $targets) {
  $d = ConvertTo-Hari $hari

  # Setiap tanggal hanya memiliki satu pohon dan satu commit penanaman.
  if ($sudahAda.ContainsKey($hari)) {
    Write-Host "  · $hari sudah punya pohon, dilewati." -ForegroundColor DarkGray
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
  $sudahAda[$hari] = $sp.Slug
  $ditanam++

  Update-ReadmeStatus -Record ([pscustomobject]@{ date = $hari; day = $nomor }) -Species $sp -Total $nomor

  Write-Host ("  🌱 {0} · {1} ({2}) · hari ke-{3}" -f $hari, $sp.Nama, $sp.Latin, $nomor) -ForegroundColor Green

  # Statistik ikut tanggal pohon ini, jadi setiap commit berdiri sendiri.
  & (Join-Path $PSScriptRoot 'stats.ps1') -Quiet

  if ($Commit) {
    $ok = Save-Commit -Hari $hari -Pesan ('Reboisasi {0} · {1} (hari ke-{2})' -f $hari, $sp.Nama, $nomor)
    if (-not $ok) { throw "Commit pohon $hari gagal; perubahan belum berhasil dicatat di Git." }
  }
}

if ($ditanam -eq 0) {
  Write-Host 'Hutan tidak berubah.' -ForegroundColor DarkGray
  return
}

if ($ditanam -gt 0) {
  Write-Host ("`n{0} pohon ditanam · total {1} pohon · satu commit per pohon." -f $ditanam, $nomor) -ForegroundColor Cyan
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

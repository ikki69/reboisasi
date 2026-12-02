# stats.ps1 — merender kartu statistik hutan ke assets/stats.svg
# Dipakai di README dan dijalankan otomatis setiap kali pohon ditanam.
# Semua gaya ditulis inline (tanpa <style>) supaya aman dirender GitHub.

[CmdletBinding()]
param([switch]$Quiet)

. (Join-Path $PSScriptRoot 'lib.ps1')

$FONT_MONO = "ui-monospace, SFMono-Regular, Menlo, monospace"
$FONT_SERIF = "Georgia, 'Times New Roman', serif"

function ConvertTo-Xml {
  param([string]$Text)
  if ($null -eq $Text) { return '' }
  return $Text.Replace('&', '&amp;').Replace('<', '&lt;').Replace('>', '&gt;')
}

function New-TextEl {
  param(
    [Parameter(Mandatory)][double]$X,
    [Parameter(Mandatory)][double]$Y,
    [Parameter(Mandatory)][string]$Text,
    [string]$Fill = '#5F7A6C',
    [double]$Size = 10,
    [string]$Font = $FONT_MONO,
    [double]$Tracking = 0,
    [string]$Anchor = 'start',
    [int]$Weight = 400,
    [switch]$Italic
  )
  $a = ''
  if ($Anchor -ne 'start') { $a += ' text-anchor="{0}"' -f $Anchor }
  if ($Tracking -gt 0) { $a += ' letter-spacing="{0}"' -f $Tracking }
  if ($Weight -ne 400) { $a += ' font-weight="{0}"' -f $Weight }
  if ($Italic) { $a += ' font-style="italic"' }
  return '<text x="{0}" y="{1}" font-family="{2}" font-size="{3}" fill="{4}"{5}>{6}</text>' -f `
    $X, $Y, $Font, $Size, $Fill, $a, (ConvertTo-Xml $Text)
}

$records = @(Read-Forest)
if ($records.Count -eq 0) {
  if (-not $Quiet) { Write-Warning 'Hutan masih kosong — belum ada yang bisa digambar.' }
  return
}

$sorted = @($records | Sort-Object -Property date)
$total = $sorted.Count
$pertama = $sorted[0].date
$terakhir = $sorted[-1].date

$bySlug = @{}
foreach ($s in (Read-Species)) { $bySlug[$s.Slug] = $s }

$spesiesUnik = @($sorted | ForEach-Object { $_.species } | Select-Object -Unique).Count
$spTerakhir = $bySlug[$sorted[-1].species]
$namaTerakhir = if ($spTerakhir) { $spTerakhir.Nama } else { $sorted[-1].species }
$latinTerakhir = if ($spTerakhir) { $spTerakhir.Latin } else { '' }

# Rentet: hari berurutan yang berakhir di pohon terakhir.
$himpunan = @{}
foreach ($r in $sorted) { $himpunan[$r.date] = $true }
$rentet = 0
$kursor = ConvertTo-Hari $terakhir
while ($himpunan.ContainsKey((Format-Hari $kursor))) {
  $rentet++
  $kursor = $kursor.AddDays(-1)
}

# Jaringan 12 pekan terakhir: kolom = pekan, baris = hari.
$hariIni = ConvertTo-Hari (Get-Today)
$offsetSenin = (([int]$hariIni.DayOfWeek + 6) % 7)
$gridMulai = $hariIni.AddDays(-$offsetSenin - 77)

$sel = New-Object System.Text.StringBuilder
$pitch = 11
$ukuran = 8
for ($kol = 0; $kol -lt 12; $kol++) {
  for ($bar = 0; $bar -lt 7; $bar++) {
    $tgl = $gridMulai.AddDays($kol * 7 + $bar)
    $kunci = Format-Hari $tgl
    if ($tgl -gt $hariIni) { $isi = '#101A16' }
    elseif ($himpunan.ContainsKey($kunci)) { $isi = '#5C9770' }
    else { $isi = '#17251F' }
    [void]$sel.AppendFormat(
      $script:Invariant,
      '<rect x="{0}" y="{1}" width="{2}" height="{2}" rx="2" fill="{3}"/>',
      (472 + $kol * $pitch), (44 + $bar * $pitch), $ukuran, $isi)
  }
}

$hariAktif = ([datetime]::ParseExact($terakhir, 'yyyy-MM-dd', $script:Invariant) -
  [datetime]::ParseExact($pertama, 'yyyy-MM-dd', $script:Invariant)).Days + 1
$rasio = [math]::Round(100.0 * $total / [math]::Max(1, $hariAktif))

$aria = "Reboisasi: $total pohon, rentet $rentet hari, terakhir $namaTerakhir pada $(Format-HariManusia $terakhir)."

$body = New-Object System.Text.StringBuilder
[void]$body.AppendLine((New-TextEl 32 42 'POHON DITANAM' -Tracking 2.2 -Size 9.5))
[void]$body.AppendLine((New-TextEl 32 90 "$total" -Fill '#E9F0E7' -Size 44 -Font $FONT_SERIF -Weight 500))
[void]$body.AppendLine((New-TextEl 31 112 "dimulai $(Format-HariManusia $pertama)" -Fill '#4E685C'))
[void]$body.AppendLine((New-TextEl 200 42 'RENTET' -Tracking 2.2 -Size 9.5))
[void]$body.AppendLine((New-TextEl 200 90 "$rentet" -Fill '#E9F0E7' -Size 44 -Font $FONT_SERIF -Weight 500))
[void]$body.AppendLine((New-TextEl 199 112 'hari berturut-turut' -Fill '#4E685C'))
[void]$body.AppendLine((New-TextEl 360 42 'POHON TERAKHIR' -Tracking 2.2 -Size 9.5))
[void]$body.AppendLine((New-TextEl 360 80 $namaTerakhir -Fill '#DCE7D8' -Size 21 -Font $FONT_SERIF))
[void]$body.AppendLine((New-TextEl 360 102 "$(Format-HariPendek $terakhir) · hari ke-$total" -Fill '#4E685C'))
[void]$body.AppendLine((New-TextEl 360 120 "$spesiesUnik spesies · $rasio% hari terisi" -Fill '#3F5349' -Size 9.5))

$svg = @"
<svg xmlns="http://www.w3.org/2000/svg" width="640" height="172" viewBox="0 0 640 172" role="img" aria-label="$(ConvertTo-Xml $aria)">
  <rect width="640" height="172" rx="14" fill="#0B1210"/>
  <rect x="0.5" y="0.5" width="639" height="171" rx="13.5" fill="none" stroke="#1D2B25"/>
  <line x1="170" y1="32" x2="170" y2="118" stroke="#1B2A24"/>
  <line x1="338" y1="32" x2="338" y2="118" stroke="#1B2A24"/>
$($body.ToString().TrimEnd())
$($sel.ToString())
  <line x1="32" y1="136" x2="608" y2="136" stroke="#17241F"/>
  <text x="32" y="156" font-family="$FONT_MONO" font-size="9.5" letter-spacing="1.8" fill="#45594F">REBOISASI</text>
  <text x="608" y="156" font-family="$FONT_MONO" font-size="9.5" letter-spacing="1.8" fill="#45594F" text-anchor="end">SATU POHON SETIAP HARI</text>
</svg>
"@

Write-Utf8 -Path (Get-StatsPath) -Text ($svg.Trim() + "`n")
if (-not $Quiet) {
  Write-Host ("Kartu statistik diperbarui · {0} pohon · rentet {1} hari" -f $total, $rentet) -ForegroundColor DarkGray
}

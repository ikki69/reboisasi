# stats.ps1 - merender kartu statistik hutan ke assets/stats.svg
# Dipakai di README dan dijalankan otomatis setiap kali pohon ditanam.
# Semua gaya ditulis inline (tanpa <style>) supaya aman dirender GitHub.

[CmdletBinding()]
param([switch]$Quiet)

. (Join-Path $PSScriptRoot 'lib.ps1')

$FONT_MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"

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
    [string]$Fill = '#4F7A55',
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
$pitch = 10.5
$ukuran = 7.5
for ($kol = 0; $kol -lt 12; $kol++) {
  for ($bar = 0; $bar -lt 7; $bar++) {
    $tgl = $gridMulai.AddDays($kol * 7 + $bar)
    $kunci = Format-Hari $tgl
    if ($tgl -gt $hariIni) { $isi = '#0A120C' }
    elseif ($himpunan.ContainsKey($kunci)) { $isi = '#8BE28B' }
    else { $isi = '#14251A' }
    [void]$sel.AppendFormat(
      $script:Invariant,
      '<rect x="{0}" y="{1}" width="{2}" height="{2}" rx="1" fill="{3}"/>',
      (492 + $kol * $pitch), (62 + $bar * $pitch), $ukuran, $isi)
  }
}

$hariAktif = ([datetime]::ParseExact($terakhir, 'yyyy-MM-dd', $script:Invariant) -
  [datetime]::ParseExact($pertama, 'yyyy-MM-dd', $script:Invariant)).Days + 1
$rasio = [math]::Round(100.0 * $total / [math]::Max(1, $hariAktif))

$aria = "Reboisasi: $total pohon, rentet $rentet hari, terakhir $namaTerakhir pada $(Format-HariManusia $terakhir)."

$body = New-Object System.Text.StringBuilder
[void]$body.AppendLine((New-TextEl 26 21 'reboisasi@hutan:~$ stats' -Fill '#4F7A55' -Size 9.5 -Tracking 0.5))
[void]$body.AppendLine((New-TextEl 614 21 ("hari aktif: {0}" -f $hariAktif) -Fill '#33503B' -Size 9 -Tracking 0.9 -Anchor 'end'))
[void]$body.AppendLine('<line x1="26" y1="32" x2="614" y2="32" stroke="#163021"/>')

[void]$body.AppendLine((New-TextEl 26 56 'POHON' -Fill '#4F7A55' -Size 9 -Tracking 2.4))
[void]$body.AppendLine((New-TextEl 24 98 ('{0:D3}' -f $total) -Fill '#C6FFB8' -Size 38 -Weight 500 -Tracking 1))
[void]$body.AppendLine((New-TextEl 26 118 ("dimulai " + (Format-HariManusia $pertama)) -Fill '#33503B' -Size 9.5))

[void]$body.AppendLine((New-TextEl 202 56 'RENTET' -Fill '#4F7A55' -Size 9 -Tracking 2.4))
[void]$body.AppendLine((New-TextEl 200 98 ('{0:D3}' -f $rentet) -Fill '#C6FFB8' -Size 38 -Weight 500 -Tracking 1))
[void]$body.AppendLine((New-TextEl 202 118 'hari berturut-turut' -Fill '#33503B' -Size 9.5))

[void]$body.AppendLine((New-TextEl 362 56 'TERAKHIR' -Fill '#4F7A55' -Size 9 -Tracking 2.4))
[void]$body.AppendLine((New-TextEl 362 84 $namaTerakhir -Fill '#C6FFB8' -Size 19 -Weight 500))
[void]$body.AppendLine((New-TextEl 362 100 $latinTerakhir -Fill '#4F7A55' -Size 9.5 -Italic))
[void]$body.AppendLine((New-TextEl 362 118 ("hari ke-{0} · {1}" -f $total, (Format-HariPendek $terakhir)) -Fill '#33503B' -Size 8.5))
[void]$body.AppendLine((New-TextEl 362 132 ("{0} spesies · {1}% terisi" -f $spesiesUnik, $rasio) -Fill '#2F4A36' -Size 8.5))

[void]$body.AppendLine('<line x1="186" y1="44" x2="186" y2="140" stroke="#12241A"/>')
[void]$body.AppendLine('<line x1="342" y1="44" x2="342" y2="140" stroke="#12241A"/>')
[void]$body.AppendLine('<line x1="476" y1="44" x2="476" y2="140" stroke="#12241A"/>')
[void]$body.AppendLine((New-TextEl 492 56 '12 PEKAN' -Fill '#4F7A55' -Size 8.5 -Tracking 1.3))

[void]$body.AppendLine('<line x1="26" y1="154" x2="614" y2="154" stroke="#163021"/>')
[void]$body.AppendLine((New-TextEl 26 174 'REBOISASI' -Fill '#4F7A55' -Size 9 -Tracking 2))
[void]$body.AppendLine((New-TextEl 614 174 'SATU POHON SETIAP HARI' -Fill '#33503B' -Size 9 -Tracking 1.4 -Anchor 'end'))

$svg = @"
<svg xmlns="http://www.w3.org/2000/svg" width="640" height="190" viewBox="0 0 640 190" role="img" aria-label="$(ConvertTo-Xml $aria)">
  <rect width="640" height="190" fill="#050A06"/>
  <rect x="0.5" y="0.5" width="639" height="189" fill="none" stroke="#1E3A26"/>
  <path d="M10 22V10h12" fill="none" stroke="#2F4A36"/>
  <path d="M630 22V10h-12" fill="none" stroke="#2F4A36"/>
  <path d="M10 168v12h12" fill="none" stroke="#2F4A36"/>
  <path d="M630 168v12h-12" fill="none" stroke="#2F4A36"/>
$($body.ToString().TrimEnd())
$($sel.ToString())
</svg>
"@

# Normalisasi ke LF supaya Git tidak memperingatkan konversi CRLF di Windows.
$svgText = ($svg.Trim() + "`n") -replace "`r`n", "`n"
Write-Utf8 -Path (Get-StatsPath) -Text $svgText
if (-not $Quiet) {
  Write-Host ("Kartu statistik diperbarui · {0} pohon · rentet {1} hari" -f $total, $rentet) -ForegroundColor DarkGray
}

<div align="center">

# Reboisasi

**Hutan digital yang tumbuh satu pohon setiap hari.**

<img src="assets/hutan.jpg" alt="Hutan Reboisasi: deretan pohon di bawah langit pagi" width="100%">

<img src="assets/stats.svg" alt="Statistik hutan Reboisasi" width="640">

</div>

---

<!-- HUTAN:START -->
> **1 pohon.** Terakhir menanam **Beringin** — *Ficus benjamina*.
<!-- HUTAN:END -->

## Apa ini

Setiap hari, satu pohon ditanam di repositori ini. Pohon itu bukan gambar tempelan: ia punya tanggal, spesies, tinggi, dan posisi yang dihitung deterministik dari tanggalnya sendiri. Pohon yang ditanam hari ini akan tampil persis sama sepuluh tahun lagi.

Semua pohon berkumpul menjadi satu hutan yang bisa dijelajahi di **[halaman hutan](index.html)** — ada siklus siang dan malam yang mengikuti jam setempat, kunang-kunang saat gelap, dan setiap pohon bisa diklik untuk dibaca asal-usulnya.

## Cara kerjanya

```
tanggal ──► SHA-256 ──► spesies · posisi · tinggi · warna ──► data/forest.jsonl
                                                                   │
                                     GitHub Actions (09:17 WIB) ───┘
                                                                   │
                                                      commit + push ke main
                                                                   │
                                               contribution graph menghijau
```

Satu baris di `data/forest.jsonl` adalah satu pohon:

```json
{"date":"2026-12-02","day":1,"species":"beringin","x":0.6427,"h":1.158,"hue":-8,"seed":"132c52e449","notes":""}
```

Karena semuanya diturunkan dari tanggal, menjalankan penanaman dua kali tidak menggandakan pohon, dan menanam ulang tidak mengubah bentuk hutan.

## Menanam

Butuh PowerShell 5.1 atau lebih baru (tersedia di semua Windows; PowerShell 7 di macOS/Linux dan runner GitHub).

```pwsh
pwsh scripts/plant.ps1                  # tanam pohon hari ini
pwsh scripts/plant.ps1 -Date 2026-12-02 # tanam untuk tanggal tertentu
pwsh scripts/plant.ps1 -CatchUp -Commit # kejar tanggal yang terlewat, lalu commit
pwsh scripts/plant.ps1 -CatchUp -Commit -Push
```

Di Windows tanpa PowerShell 7:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\plant.ps1
```

Memperbarui kartu statistik saja:

```pwsh
pwsh scripts/stats.ps1
```

## Catatan per pohon

Setiap pohon punya ruang untuk satu baris catatan. Isi kolom `notes` pada barisnya:

```json
{"date":"2026-12-02","day":1,"species":"beringin","notes":"Belajar propagasi galat di sistem terdistribusi."}
```

Catatan itu muncul saat pohon diklik. Hutan tetap tumbuh tanpa catatan, tapi catatan membuatnya punya isi.

## Berkas

| Berkas | Isi |
| --- | --- |
| `data/forest.jsonl` | Daftar pohon, satu baris per hari. Sumber kebenaran. |
| `data/species.tsv` | Katalog spesies: nama, latin, hue, lebar tajuk, bentuk. |
| `scripts/plant.ps1` | Menanam pohon dan (opsional) commit. |
| `scripts/stats.ps1` | Merender `assets/stats.svg`. |
| `scripts/lib.ps1` | Hash, tanggal, I/O, status README. |
| `index.html` · `main.js` · `styles.css` | Hutan yang bisa dijelajahi. |
| `.github/workflows/plant.yml` | Penanaman harian otomatis. |
| `.github/workflows/pages.yml` | Deploy halaman hutan ke GitHub Pages. |

## Memasang di GitHub

1. Buat repositori publik bernama `reboisasi`, lalu dorong isi folder ini:

   ```pwsh
   git remote add origin https://github.com/ikki69/reboisasi.git
   git push -u origin main
   ```

2. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
3. **Settings → Actions → General → Workflow permissions: Read and write permissions.**
4. Uji sekali lewat **Actions → Tanam → Run workflow**.

Halaman hutan tersedia di `https://ikki69.github.io/reboisasi/`.

Commit dari workflow ditulis atas namamu, bukan `github-actions[bot]`, supaya masuk ke contribution graph. Untuk repo privat, aktifkan **Profile → Contribution settings → Include private contributions**.

## Catatan jujur

Pohon-pohon ini tercatat sebagai commit pada tanggal pohonnya, tetapi isinya bukan pekerjaan kode — isinya penanda hari. Kalau ingin graph ini mencerminkan kerja nyata, isi catatan tiap pohon dengan apa yang benar-benar kamu kerjakan hari itu. Hutan yang jujur lebih menarik daripada hutan yang padat.

Lisensi [MIT](LICENSE) · 2026 · [ikki69](https://github.com/ikki69)

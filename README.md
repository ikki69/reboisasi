<div align="center">

# Reboisasi

**Hutan digital ASCII yang tumbuh satu pohon setiap hari.**

<img src="assets/hutan-ascii.png" alt="Hutan Reboisasi dirender sebagai karakter ASCII di terminal hijau fosfor" width="100%">

<img src="assets/stats.svg" alt="Statistik hutan Reboisasi" width="640">

</div>

---

<!-- HUTAN:START -->
> **17 pohon.** Terakhir menanam **Kayu Putih** — *Melaleuca leucadendra*.
<!-- HUTAN:END -->

## Apa ini

Setiap hari, satu pohon ditanam di repositori ini. Pohon itu bukan gambar tempelan: ia punya tanggal, spesies, tinggi, dan posisi yang dihitung deterministik dari tanggalnya sendiri. Pohon yang ditanam hari ini akan tampil persis sama sepuluh tahun lagi.

Semua pohon berkumpul menjadi satu hutan ASCII yang bisa dijelajahi di **[halaman hutan](index.html)**. Langit, garis horizon, tanah, dan tajuk pohon semuanya dirender sebagai karakter monospace di atas kanvas; kamera bisa digeser dan di-zoom. Siklus siang-malam mengikuti jam setempat, kunang-kunang muncul saat gelap, dan setiap pohon bisa diklik untuk dibaca asal-usulnya.

Ingin melihat suasana jam lain tanpa menunggu? Tambahkan `?jam=18.5` pada URL halaman hutan.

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

### Beberapa commit per hari

`-PerDay N` memecah satu hari menjadi **N commit**. Commit pertama menanam pohonnya; commit ke-2 sampai ke-N mencatat tahap pertumbuhan pohon itu — satu baris baru di `data/pertumbuhan.jsonl` per commit, jadi tidak ada commit kosong.

```pwsh
pwsh scripts/plant.ps1 -PerDay 20 -Commit                     # 20 commit untuk hari ini
pwsh scripts/plant.ps1 -CatchUp -PerDay 20 -Commit -Push      # 20 commit untuk setiap hari yang terlewat
```

Karena GitHub menghitung setiap commit di branch default, 20 commit sehari membuat kotak hari itu berada di tingkat paling hijau. Workflow harian sudah memakai `-PerDay 20`.

Kalau sebuah hari sudah pernah ditanam dengan commit lebih sedikit, menjalankannya lagi dengan `-PerDay` yang lebih besar akan **melengkapi** tahap yang kurang, bukan menanam pohon kedua:

```pwsh
pwsh scripts/plant.ps1 -Date 2026-12-02 -PerDay 20 -Commit
```

Semua commit satu hari memakai tanggal hari itu (`09:17 WIB`), dengan detik yang maju per tahap agar urutannya rapi di `git log`.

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
| `data/pertumbuhan.jsonl` | Tahap pertumbuhan tiap pohon, satu baris per commit tambahan. |
| `data/species.tsv` | Katalog spesies: nama, latin, hue, lebar tajuk, bentuk. |
| `scripts/plant.ps1` | Menanam pohon dan (opsional) commit. |
| `scripts/stats.ps1` | Merender `assets/stats.svg`. |
| `scripts/lib.ps1` | Hash, tanggal, I/O, status README. |
| `index.html` · `main.js` · `styles.css` | Hutan ASCII yang bisa dijelajahi. |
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

Halaman hutan tersedia di `https://ikki69.github.io/reboisasi/`. Workflow `Hutan` men-deploy ulang halaman setelah setiap run `Tanam`, jadi pohon baru langsung muncul meskipun commit dibuat oleh bot.

Commit dari workflow ditulis atas namamu, bukan `github-actions[bot]`, supaya masuk ke contribution graph. Untuk repo privat, aktifkan **Profile → Contribution settings → Include private contributions**.

## Catatan jujur

Pohon-pohon ini tercatat sebagai commit pada tanggal pohonnya, tetapi isinya bukan pekerjaan kode — isinya penanda hari. `-PerDay 20` hanya memecah satu penanda hari menjadi dua puluh commit; ia tidak menambah pekerjaan yang nyata. Kalau ingin graph ini mencerminkan kerja sungguhan, isi catatan tiap pohon dengan apa yang benar-benar kamu kerjakan hari itu. Hutan yang jujur lebih menarik daripada hutan yang padat.

Menambal ratusan hari ke belakang sekaligus akan membuat graph terlihat padat secara sintetis. Itu tidak bisa dibatalkan dengan mudah: satu-satunya cara menghapusnya adalah menulis ulang riwayat dan force-push.

Lisensi [MIT](LICENSE) · 2026 · [ikki69](https://github.com/ikki69)

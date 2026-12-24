# BRIEF — qa-anything

> Agent QA: crawl, klik tombol aman, fuzz form, lalu laporkan XSS, crash, link/gambar rusak, console error,
> API gagal, aksesibilitas, layout mobile — tiap bug dengan screenshot, langkah reproduksi, dan **tes Playwright**.
> Paket npm: `qa-anything` · dependency: `playwright` · Node ≥ 18.17

## Status

| Hal | Status |
|---|---|
| Tes otomatis | ✅ 4/4 lulus di Linux & Windows lokal dengan Chromium sungguhan (2026-12-24, durasi ~74.6s) |
| Uji nyata (`npm run demo`) | ✅ 8 halaman di-crawl dalam 18.6s → 13 bug ditemukan (5 critical, 3 high, 4 medium, 1 low), `qa-report/index.html` & `qa-report/tests/qa-anything.spec.ts` terbentuk (2026-12-24) |
| False positive | ✅ halaman bersih = 0 temuan; versi "sudah diperbaiki" = 0 temuan, skor 100 |
| Tes yang di-generate | ✅ 13/13 **gagal sebelum fix**, 13/13 **lulus setelah fix** |
| Mode read-only | ✅ 0 POST terkirim |
| Situs nyata (Next.js, WordPress, SPA berat) | ⚠️ End-to-end browser nyata di situs demo multi-halaman terverifikasi (2026-12-24); uji di 3 aplikasi produksi/SPA milikmu tetap perlu dilakukan manual sebelum launch |

## Arsitektur

| File | Isi |
|---|---|
| `src/qa.js` | Crawler BFS + semua cek: load, klik, fuzz form (4 payload), broken link, mobile 390px |
| `src/audit.js` | Script dalam halaman: gambar rusak, alt, label, nama tombol/link, lang, title, h1, overflow, form, tombol |
| `src/tests.js` | Generator `tests/qa-anything.spec.ts` (satu tes per bug) + `playwright.config.ts` |
| `src/report.js` | `index.html`, `report.md`, `report.json` + saran perbaikan per jenis bug |
| `fixtures/buggy-site.mjs` | Situs demo (`--fixed` = versi tanpa bug) |
| `fixtures/demo.mjs` | `npm run demo` |

## Cara pakai & tes

```bash
npm install && npx playwright install chromium
npm test
npm run demo                              # buka qa-report/index.html
npx qa-anything http://localhost:3000
npx playwright test -c qa-report/tests
```

## Keamanan — yang perlu kamu tahu

- Klik & submit form **hanya otomatis di target lokal** (localhost, IP privat, `*.local/.test`). Situs publik = read-only kecuali `--allow-mutations`.
- Tombol yang terlihat berbahaya (delete, pay, checkout, send, logout, confirm…) tidak pernah diklik — tapi ini berbasis teks label; tombol ikon tanpa label tidak diklik (aman), tombol berlabel aneh bisa lolos. Sarankan user pakai staging.
- Probe XSS hanya menyetel `window.__qaXss`, tidak mengirim apa pun ke luar.
- Fuzz form di localhost **benar-benar mengirim data** ke backend dev (bisa membuat record di database dev).

## Backlog

**P0**
1. Coba di 3 app nyata (app Next.js milikmu, mis. Barengan/Relmano di lokal). Catat false positive, waktu crawl, error crawler di SPA (routing client-side, link tanpa `href`).
2. Rekam demo: jalankan di app nyata + tampilkan tes merah → fix → hijau.

**P1**
3. Crawl dalam keadaan login (`--storage-state auth.json` dari Playwright).
4. Integrasi axe-core untuk cakupan WCAG lengkap.
5. Video recap bug otomatis dengan Remotion (keahlianmu — pembeda kuat).
6. Deteksi navigasi SPA (klik link `router.push`) dan dedupe URL dengan query berbeda.

**P2**
7. Visual regression antar run. 8. GitHub Action resmi + komentar PR otomatis. 9. Mode "agent" (Claude memilih langkah eksplorasi berikutnya).

## Prompt lanjutan untuk Claude Code

```
Baca BRIEF.md. Jalankan `npx qa-anything http://localhost:3000 -o qa-report` pada app saya yang sedang jalan,
pilah temuan nyata vs false positive, perbaiki penyebab false positive di src/qa.js atau src/audit.js,
tambahkan kasusnya ke fixtures/buggy-site.mjs dan tes, lalu npm test sampai lulus.
```

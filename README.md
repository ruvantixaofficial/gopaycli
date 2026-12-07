# gopaycli

CLI komunitas Ruvantixa untuk melihat outlet GoFood Merchant, membuat payment link atau QRIS, serta memantau transaksi dari terminal. Proyek ini menggunakan klien lokal hasil reverse engineering dan tidak berafiliasi dengan GoFood atau GoPay.

## Mulai menggunakan CLI

Gunakan Node.js 22 dan npm. Dari direktori proyek, jalankan:

```sh
npm ci
npm run build
node dist/index.js --help
```

Untuk login merchant, siapkan `GOBIZ_MOBILE_CLIENT_SECRET` di environment shell menggunakan kredensial integrasi yang berhak Anda gunakan. Nilainya tidak disertakan di repositori. Jalankan `node dist/index.js login`, pilih nomor HP atau email terdaftar, lalu masukkan OTP yang dikirim lewat kanal pilihan Anda. Jika diminta, selesaikan verifikasi tambahan. Sesi tersimpan lokal di `~/.gopaycli/`; jangan bagikan folder tersebut.

| Tujuan | Perintah setelah build |
|---|---|
| Lihat outlet | `node dist/index.js outlets` |
| Buat payment link Rp50.000 | `node dist/index.js paylink create 50000` |
| Lihat riwayat transaksi | `node dist/index.js tx` |
| Cek transaksi berdasarkan ID | `node dist/index.js status ID_TRANSAKSI` |
| Keluar dari sesi merchant | `node dist/index.js logout` |

Untuk membuat layanan web dari kode ini, baca [panduan engine web](readme-layanan-web.md). Panduan menjelaskan perbedaan sesi merchant dan customer serta cara mencocokkan pembayaran dengan pesanan.

## Komunitas Ruvantixa

- Grup Telegram: [Ruvantixa Community](https://t.me/RuvantixaCommunity)
- Telegram owner: [@ruvantixa](https://t.me/ruvantixa)
- WhatsApp: [085861729278](https://wa.me/6285861729278)

## Donasi via QRIS

Jika proyek ini membantu, Anda bisa mendukung pengembangannya dengan memindai QRIS berikut. Periksa nama penerima di aplikasi pembayaran sebelum konfirmasi.

[![QRIS donasi Ruvantixa](assets/qris-ruvantixa.jpg)](assets/qris-ruvantixa.jpg)

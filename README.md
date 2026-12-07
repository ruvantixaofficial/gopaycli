# gopaycli

CLI komunitas Ruvantixa untuk melihat outlet GoFood Merchant, membuat payment link atau QRIS, serta memantau transaksi dari terminal. Proyek ini menggunakan klien lokal hasil reverse engineering dan tidak berafiliasi dengan GoFood atau GoPay.

## Mulai menggunakan CLI

Gunakan Git, Node.js 22 dan npm. Untuk memasang dari GitHub:

```sh
git clone https://github.com/maivibecoding/gopaycli.git
cd gopaycli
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

## Contoh: menagih Rp50.000 untuk satu pesanan

Setelah login, cek outlet dengan `node dist/index.js outlets`. Gunakan nomor pesanan yang belum pernah dipakai. Contoh berikut membuat link pembayaran dengan batas waktu 60 menit:

```sh
node dist/index.js paylink create 50000 --order-id INV-1001 --title "Pesanan INV-1001" --expires 60 --json
node dist/index.js paylink get INV-1001 --json
```

Simpan `order_id` dan bagikan `payment_url` kepada pembeli. Pembeli tidak perlu login ke CLI. Jika ingin menerbitkan QRIS Snap untuk pesanan lain, gunakan:

```sh
node dist/index.js paylink create 75000 --order-id INV-1002 --qris --out invoice-1002.png --json
```

Pada mode ini, simpan `payment_link_order_id` untuk mencari link dan `transaction_id` untuk mengecek pembayaran. Ganti `ID_TRANSAKSI` dengan nilai tersebut pada `node dist/index.js status ID_TRANSAKSI`. Link atau PNG yang berhasil dibuat belum berarti lunas: cocokkan status pembayaran, merchant, dan nominal sebelum menyerahkan pesanan.

## Referensi perintah merchant

Semua contoh pada tabel berikut adalah argumen setelah `node dist/index.js`. Tambahkan `--help` ke subperintah untuk melihat opsi lengkap, misalnya `node dist/index.js paylink create --help`.

| Argumen | Kapan digunakan |
|---|---|
| `config`, `outlets` | Memeriksa sesi merchant dan outlet setelah login. |
| `qris static --out outlet.png` | Menyimpan QRIS statis outlet. |
| `qris 50000 --out tagihan.png` | Membuat QR berisi nominal dari QRIS outlet. Berbeda dengan `--midtrans`, yang meminta pembuatan transaksi di server. |
| `paylink list --limit 10`, `paylink get INV-1001` | Menemukan link lama tanpa membuat tagihan baru. |
| `paylink delete INV-1001` | Menghapus link pembayaran. Ini berbeda dari membatalkan transaksi. |
| `tx --today`, `tx --month --json` | Melihat transaksi hari ini atau bulan berjalan (WIB). |
| `monitor ID_TRANSAKSI --interval 5` | Memeriksa status setiap lima detik. Tekan Ctrl+C untuk menghentikan pemantauan. |
| `cancel ID_TRANSAKSI` | Meminta pembatalan transaksi; periksa ID dan statusnya terlebih dahulu. |
| `summary`, `payout --history` | Melihat ringkasan penjualan atau riwayat pencairan. `payout` tidak mengirim dana. |

### Bagaimana dengan akun GoPay pribadi?

`customer` adalah kelompok perintah terpisah bagi pemilik akun GoPay pribadi. Misalnya, `customer balance` menampilkan saldo setelah `customer login`. Sesi ini disimpan terpisah dari sesi merchant. Untuk menerima pembayaran di outlet, gunakan login merchant biasa; jangan meminta token atau OTP GoPay milik pembeli.

## Jika terjadi kendala

| Gejala | Langkah pertama |
|---|---|
| `dist/index.js` tidak ditemukan | Dari direktori hasil clone, jalankan `npm ci` lalu `npm run build`. |
| Diminta login meski sudah login sebagai customer | Jalankan `node dist/index.js login` untuk membuat sesi **merchant**. |
| OTP tidak sampai | Periksa nomor HP/email terdaftar dan tujuan tersamarkan yang ditampilkan. Gunakan kanal yang ditawarkan untuk akun itu. Jangan kirim OTP ke grup bantuan. |
| Pembayaran belum ditemukan | Pastikan outlet, ID dan sumber data sesuai. Untuk transaksi Midtrans, cek `tx --source midtrans`. Jangan langsung membuat tagihan kedua. |

## Untuk pengembang dashboard atau engine web

Mulai dari [panduan engine web](readme-layanan-web.md). Untuk alur **nomor HP/email → OTP → sesi merchant**, baca [handler login merchant](src/commands/merchantAuth.ts). Untuk checkout, baca [handler payment link](src/commands/paylink.ts) bersama [implementasi lokal GobizClient](src/api/gobizClient.ts). Tidak ada paket `GobizClient` yang perlu dicari di npm.

CLI menyimpan satu sesi merchant lokal. Pada dashboard banyak penjual, backend harus memilih dan memperbarui sesi berdasarkan penjual yang sedang login. Endpoint HTTP dalam panduan web merupakan rancangan untuk aplikasi Anda; menjalankan CLI tidak membuka server HTTP.

## Komunitas Ruvantixa

- Grup Telegram: [Ruvantixa Community](https://t.me/RuvantixaCommunity)
- Telegram owner: [@ruvantixa](https://t.me/ruvantixa)
- WhatsApp: [085861729278](https://wa.me/6285861729278)

## Donasi via QRIS

Jika proyek ini membantu, Anda bisa mendukung pengembangannya dengan memindai QRIS berikut. Periksa nama penerima di aplikasi pembayaran sebelum konfirmasi.

[![QRIS donasi Ruvantixa](assets/qris-ruvantixa.jpg)](assets/qris-ruvantixa.jpg)

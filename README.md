# gopaycli

CLI komunitas Ruvantixa untuk melihat outlet GoFood Merchant, membuat payment link atau QRIS, serta memantau transaksi dari terminal. Proyek ini menggunakan klien lokal hasil reverse engineering dan tidak berafiliasi dengan GoFood atau GoPay.

## Mulai menggunakan CLI

Gunakan Git, Node.js 22 dan npm. Untuk memasang dari GitHub:

```sh
git clone https://github.com/ruvantixaofficial/gopaycli.git
cd gopaycli
npm ci
npm run build
node dist/index.js --help
```

Untuk login merchant, isi `GOBIZ_MOBILE_CLIENT_SECRET` di environment atau di file `.env` pada direktori tempat CLI dijalankan. Nilainya tidak disertakan di Git. Jalankan `node dist/index.js login`, masukkan **nomor HP terdaftar**, lalu pilih **WhatsApp, SMS, atau email** dari kanal yang tersedia untuk akun tersebut. OTP email dikirim ke alamat yang sudah terdaftar. Masukkan OTP di terminal sendiri.

| Tujuan | Perintah setelah build |
|---|---|
| Lihat outlet | `node dist/index.js outlets` |
| Buat payment link Rp50.000 | `node dist/index.js paylink create 50000` |
| Lihat riwayat transaksi | `node dist/index.js tx` |
| Cek transaksi berdasarkan ID | `node dist/index.js status ID_TRANSAKSI` |
| Keluar dari sesi merchant | `node dist/index.js logout` |

## Alur login dan hasil reverse engineering

Sumber alur login adalah **GoFood Merchant 5.26.0** (`GoFoodMerchant.5.26.0.xapk`, paket `com.gojek.resto`, versionCode 224). Di APK, `VerificationApi` mendefinisikan operasi OTP dan `LSdkApi` mendefinisikan operasi akun serta sesi. Tabel ini menunjukkan bagaimana [klien](src/api/gobizClient.ts) memakai hasil satu langkah sebagai masukan langkah berikutnya. Semua path pada tabel login menggunakan host `accounts.goto-products.com`.

| Langkah | Endpoint | Hasil yang dipakai CLI |
|---|---|---|
| 1. Cari kanal untuk nomor HP | `POST /cvs/v1/methods` | `verification_id`, `methods`, dan bila tersedia `default_method`. CLI menampilkan kanal OTP yang ditawarkan server. Jika hanya pengenalan wajah yang tersedia, lanjutkan di aplikasi resmi. |
| 2. Kirim OTP lewat kanal pilihan | `POST /cvs/v1/initiate` | `otp_token` untuk verifikasi, panjang kode, dan bila tersedia tujuan tersamarkan atau tautan WhatsApp. |
| 3. Verifikasi kode | `POST /cvs/v1/verify` | `verification_token` untuk meminta daftar akun. Ketiga langkah pertama memakai `flow=login_1fa`. |
| 4. Pilih akun | `POST /goto-auth/accountlist` | `account_list` dan `1fa_token`. Jika ada beberapa akun, pengguna memilih `account_id`. |
| 5. Buat sesi | `POST /goto-auth/token` | CLI menukar `1fa_token` untuk akun pilihan. Jika berhasil, CLI menerima `access_token` dan `refresh_token`. Jika server meminta 2FA, CLI menjalankan tahap OTP kedua (`login_2fa`), lalu melanjutkan pertukaran token. |

Setelah pertukaran token berhasil, CLI mencoba mengambil data outlet dan menyimpan sesi di `~/.gopaycli/merchant-session.json`. **Status pengujian:** alur login sudah diuji end-to-end pada akun merchant nyata. Faktor pertama lewat OTP WhatsApp terkirim dan terverifikasi, daftar akun berhasil diambil, akun meminta 2FA lewat OTP email, lalu pertukaran token (`cvs` dan `challenge`) berhasil dan sesi tersimpan. Pengambilan outlet dan riwayat jurnal juga sudah dicoba dengan sesi hasil login tersebut. Kanal SMS tersedia di server, tetapi belum diuji terpisah.

### Endpoint setelah login

Berikut rute yang dipakai oleh implementasi merchant. Daftar ini memetakan fungsi CLI; hasil uji login di atas tidak memverifikasi seluruh operasi pembayaran. [Konstanta host dan path](src/api/gobizConstants.ts) dan [implementasi request](src/api/gobizClient.ts) memuat rincian lengkap.

| Host | Endpoint | Data atau tindakan |
|---|---|---|
| `api.gobiz.co.id` | `GET /v1/users/me`, `POST /v1/merchants/search`, `GET /v1/merchants/{id}` | Profil pengguna, daftar outlet yang dapat diakses (`hits`), dan detail outlet terpilih. |
| `api.gobiz.co.id` | `GET /gobiz/merchants/{id}/qris_pops` | Data QRIS outlet bila tersedia; sumber untuk QRIS statis. |
| `api.gobiz.co.id` | `POST /journals/search` | Entri jurnal untuk mutasi dan riwayat transaksi. Tidak ada endpoint terpisah per periode; rentang waktu dikirim di body. |
| `api.midtrans.com` | `POST /v1/payment-links`, `GET /v1/payment-links/{order_id}` | Buat link pembayaran, lalu ambil detailnya berdasarkan nomor pesanan. |
| `api.midtrans.com` | `GET /v2/{id}/status`, `POST /v2/{id}/cancel` | Baca status pembayaran atau ajukan pembatalan. `monitor` membaca status secara berkala. |

### Mutasi dan periode transaksi

Aplikasi GoFood Merchant tidak memakai path berbeda untuk mutasi 1 jam, 7 hari, 30 hari, dan seterusnya. Semua riwayat transaksi maupun aktivitas saldo memakai satu endpoint, `POST /journals/search` pada `api.gobiz.co.id`, lalu periode ditentukan lewat rentang waktu di body:

```json
{
  "from": 0,
  "size": 20,
  "sort": { "time": { "order": "desc" } },
  "included_categories": { "incoming": ["transaction_share", "action"] },
  "query": [
    {
      "op": "and",
      "clauses": [
        { "field": "metadata.transaction.transaction_time", "op": "gte", "value": "<mulai>" },
        { "field": "metadata.transaction.transaction_time", "op": "lte", "value": "<selesai>" },
        { "field": "metadata.transaction.merchant_id", "op": "equal", "value": "<id outlet>" }
      ]
    }
  ],
  "time_range": { "gte": "<mulai>", "lt": "<selesai>" }
}
```

Nilai `gte`/`lt` adalah waktu berformat ISO 8601. `size` mengatur jumlah entri per halaman dan `from` adalah offset. Header `Accept: application/vnd.journal.v1+json` dipakai untuk riwayat transaksi; aktivitas saldo memakai varian header journal yang sama pada endpoint ini.

Pilihan periode di aplikasi aslinya adalah enum tanggal (`TODAY`, `YESTERDAY`, `THIS_WEEK`, `LAST_WEEK`, `THIS_MONTH`, `LAST_MONTH`, `RANGE`), bukan 1 jam/7 jam/30 jam. Karena server hanya menerima rentang, CLI menghitung sendiri batas waktunya dalam zona WIB:

| Argumen `tx`/`summary` | Rentang yang dikirim |
|---|---|
| `1h`, `7h`, `30h` | 1, 7, atau 30 jam terakhir |
| `7d`, `30d`, `7`, `30` | 7 atau 30 hari terakhir |
| `2w` | 2 minggu terakhir |
| `today`, `hari-ini` | sejak tengah malam WIB |
| `yesterday`, `kemarin` | kemarin penuh |
| `this-week`, `minggu-ini` | sejak Senin minggu berjalan |
| `last-week`, `minggu-lalu` | Senin sampai Minggu minggu lalu |
| `month`, `bulan-ini` | sejak tanggal 1 bulan berjalan |
| `last-month`, `bulan-lalu` | bulan lalu penuh |

Tanpa argumen, `tx` memakai 7 hari terakhir. `summary` memakai rentang yang sama untuk menghitung omzet dari data teragregasi.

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
| `tx --today`, `tx --month --json` | Melihat transaksi hari ini atau bulan berjalan (WIB). Argumen periode seperti `tx 1h`, `tx 7d` memakai rentang bebas; lihat tabel mutasi di atas. |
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
| OTP tidak sampai | Periksa nomor HP terdaftar dan tujuan tersamarkan yang ditampilkan. Tunggu masa berlaku OTP habis sebelum meminta kode baru. Jangan kirim OTP ke grup bantuan. |
| `Harap perbarui versi aplikasi resmi Anda` | Periksa konfigurasi `GOBIZ_MOBILE_CLIENT_SECRET` dan versi build. Pesan ini saja tidak cukup untuk menentukan penyebabnya. |
| Pembayaran belum ditemukan | Pastikan outlet, ID dan sumber data sesuai. Untuk transaksi Midtrans, cek `tx --source midtrans`. Jangan langsung membuat tagihan kedua. |

## Untuk pengembang dashboard atau engine web

Mulai dari [panduan engine web](readme-layanan-web.md). Untuk alur **nomor HP → OTP → sesi merchant**, baca [handler login merchant](src/commands/merchantAuth.ts). Untuk checkout, baca [handler payment link](src/commands/paylink.ts) bersama [implementasi lokal GobizClient](src/api/gobizClient.ts). Tidak ada paket `GobizClient` yang perlu dicari di npm.

CLI menyimpan satu sesi merchant lokal. Pada dashboard banyak penjual, backend harus memilih dan memperbarui sesi berdasarkan penjual yang sedang login. Endpoint HTTP dalam panduan web merupakan rancangan untuk aplikasi Anda; menjalankan CLI tidak membuka server HTTP.

## Komunitas Ruvantixa

- Grup Telegram: [Ruvantixa Community](https://t.me/RuvantixaCommunity)
- Telegram owner: [@ruvantixa](https://t.me/ruvantixa)
- WhatsApp: [085861729278](https://wa.me/6285861729278)

## Donasi

Dukung pengembangan gopaycli melalui [ruvantixa.com/donate](https://ruvantixa.com/donate).

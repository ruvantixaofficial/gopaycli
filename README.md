# gopaycli — GoPay Merchant CLI untuk QRIS, mutasi dan Midtrans Payment Link

![Node.js](https://img.shields.io/badge/Node.js-22-237a3b?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-CLI-3178c6?logo=typescript&logoColor=white)
[![Telegram](https://img.shields.io/badge/Telegram-Ruvantixa-168ac4?logo=telegram&logoColor=white)](https://t.me/RuvantixaCommunity)
[![Donasi](https://img.shields.io/badge/Dukung-Ruvantixa-8957e5)](https://ruvantixa.com/donate)

**gopaycli** membantu pemilik outlet GoBiz / GoFood Merchant mengecek pembayaran masuk dari terminal. Buat QRIS dinamis dengan nominal rupiah, kirim tautan pembayaran, cari transaksi berdasarkan ID, lalu bandingkan omzet dengan saldo yang siap dicairkan. Pengembang bisa memakai keluaran JSON untuk laporan atau integrasi toko online.

[Instalasi](#instalasi) · [Login OTP](#login-merchant-dan-2fa) · [Cek mutasi](#cek-mutasi-gopay-merchant) · [QRIS](#membuat-qris-statis-dan-dinamis) · [Payment Link](#midtrans-payment-link) · [Laporan](#omzet-mdr-dan-pencairan) · [API](#referensi-api-merchant) · [FAQ](#jika-terjadi-kendala)

> Proyek komunitas Ruvantixa, tidak berafiliasi dengan GoPay, GoFood atau Midtrans. Klien menggunakan hasil *reverse engineering* aplikasi merchant. Ketersediaan fitur bergantung pada akun dan dapat berubah saat layanan diperbarui.

## Pilih alur sesuai kebutuhan

| Saya ingin… | Mulai dengan | Hasil |
|---|---|---|
| Cek pembayaran QRIS yang baru masuk | `tx 1h` | Jurnal satu jam terakhir, termasuk status dan nominal |
| Pasang QR di meja kasir | `qris static` | PNG QRIS outlet |
| Mengisi nominal sebelum pembeli memindai | `qris 50000` | QRIS Rp50.000 yang dibuat secara lokal |
| Menagih lewat chat | `paylink create 50000` | URL pembayaran dan QR berisi URL |
| Melacak satu pesanan di antara banyak tagihan senilai sama | `paylink create 50000 --qris` | QRIS Snap dan ID transaksi dari server |
| Menutup kas harian | `summary today`, `payout` | Omzet hari ini dan posisi dana siap cair |

Setiap contoh singkat di tabel dijalankan setelah `node dist/index.js`. Untuk mencoba tanpa membuat tagihan, mulai dengan `outlets` dan `tx`.

## Instalasi

Siapkan Git, Node.js 22 dan npm. Untuk login, siapkan akun merchant aktif, akses ke kanal OTP terdaftar dan nilai `GOBIZ_MOBILE_CLIENT_SECRET`. File APK tidak diperlukan saat menjalankan CLI.

### 1. Unduh dan build

```sh
git clone https://github.com/ruvantixaofficial/gopaycli.git
cd gopaycli
npm ci
npm run build
node dist/index.js --help
```

Jika daftar perintah muncul, instalasi selesai. Di PowerShell, gunakan `npm.cmd ci` dan `npm.cmd run build` jika `npm` diblokir oleh kebijakan skrip.

### 2. Konfigurasi `.env`

Salin [`.env.example`](.env.example) menjadi `.env` di direktori proyek jika belum ada. Buka `.env` dan isi nilai setelah tanda `=`:

```dotenv
GOBIZ_MOBILE_CLIENT_SECRET=
```

Variabel ini adalah kredensial klien mobile untuk login dan pembaruan sesi. Nilainya tidak disertakan dalam repositori. Gunakan nilai yang berhak Anda gunakan dari pengelola integrasi. OTP, PIN, nomor HP dan Midtrans Server Key tidak bisa menggantikannya. Jika variabel sudah diatur di lingkungan proses, Anda bisa melewati file `.env`.

## Login merchant dan 2FA

```sh
node dist/index.js login
```

1. Masukkan nomor HP yang terdaftar di akun merchant.
2. Pilih **WhatsApp, SMS atau email** sesuai pilihan server. Masukkan OTP langsung di terminal. Jika hanya tersedia satu kanal OTP, CLI memilihnya otomatis.
3. Pilih akun bila daftar berisi lebih dari satu akun. Jika server meminta verifikasi dua langkah (2FA), ikuti petunjuk untuk kode kedua. Kanalnya bisa berbeda dari yang pertama.
4. Pilih outlet bila diminta. Periksa outlet aktif dan ambil lima transaksi terbaru hari ini:

```sh
node dist/index.js outlets
node dist/index.js tx today --limit 5
```

Jika belum ada transaksi hari ini, coba `node dist/index.js tx 30d`. Hasil kosong berbeda dari pesan gagal autentikasi.

### Sesi lokal dan penggunaan di VPS

`config` membaca sesi lokal. `outlets` meminta daftar outlet dari server dan menawarkan perpindahan outlet jika ada beberapa pilihan. Saat permintaan yang mendukung pembaruan sesi menerima HTTP 401, CLI mencoba memakai refresh token lalu mengulang permintaan sekali. Tidak ada proses pembaruan terjadwal.

Untuk penggunaan di VPS, lakukan instalasi dan login dari terminal SSH dengan pengguna sistem yang akan menjalankan CLI. Jalankan perintah dari folder proyek agar `.env` terbaca dan pertahankan direktori home pengguna tersebut untuk menyimpan sesi. `monitor` hanya berjalan selama prosesnya aktif.

> [!IMPORTANT]
> Simpan `.env` dan `~/.gopaycli/merchant-session.json` secara privat. Keluaran `config --json`, `outlets --json` dan data mentah transaksi dapat memuat kunci pembayaran atau data pribadi. Jangan lampirkan keluaran lengkap, OTP atau file sesi ke issue, chat maupun repositori.

| Tujuan | Perintah setelah build |
|---|---|
| Lihat outlet | `node dist/index.js outlets` |
| Buat payment link Rp50.000 | `node dist/index.js paylink create 50000` |
| Lihat riwayat transaksi | `node dist/index.js tx` |
| Cek transaksi berdasarkan ID | `node dist/index.js status ID_TRANSAKSI` |
| Keluar dari sesi merchant | `node dist/index.js logout` |

## Cek mutasi GoPay Merchant

```sh
node dist/index.js tx 1h
node dist/index.js tx 7d --limit 50
node dist/index.js tx kemarin --source midtrans
node dist/index.js tx today --json
```

`tx` memakai jurnal GoBiz (`--source journals`) secara default. Gunakan `--source midtrans` untuk memeriksa data pembayaran Midtrans. Kedua sumber bisa memuat pembayaran yang sama. Jangan menjumlahkan keduanya tanpa mencocokkan ID.

### Contoh hasil JSON

Contoh fiktif `tx today --limit 1 --json` berikut dipotong untuk menampilkan satu transaksi. `total` menunjukkan jumlah hasil yang dilaporkan server; `--limit` membatasi jumlah yang diambil (default 20).

```json
{
  "source": "journals",
  "period": "Hari Ini",
  "total": 12,
  "transactions": [
    {
      "id": "TX-CONTOH-01",
      "order_id": "INV-1001",
      "status": "settlement",
      "payment_type": "QRIS",
      "issuer": "Bank Contoh",
      "gross_amount": 50000,
      "net_amount": 49650,
      "time": "2026-12-18T08:00:00.000Z"
    }
  ]
}
```

Di `transactions`, nominal ditampilkan dalam rupiah. `net_amount` bisa tidak tersedia. Keluaran lengkap juga berisi `raw` dari penyedia yang satuannya bisa berbeda. Waktu `08:00Z` pada contoh tampil sebagai `15:00 WIB` di terminal.

### Filter jam, hari dan minggu

`7h` berarti **7 jam**, sedangkan `7d` atau `7hari` berarti **7 hari**. Durasi dihitung mundur dari saat perintah dijalankan. Periode kalender mengikuti WIB.

| Argumen `tx`/`summary` | Rentang yang dikirim |
|---|---|
| `1h`, `7h`, `30h` | 1, 7, atau 30 jam terakhir |
| `7d`, `30d`, `7`, `30` | 7 atau 30 hari terakhir |
| `2w` | 2 minggu terakhir |
| `today`, `hari-ini` | Sejak tengah malam WIB |
| `yesterday`, `kemarin` | Kemarin penuh |
| `this-week`, `minggu-ini` | Sejak Senin minggu berjalan |
| `last-week`, `minggu-lalu` | Senin sampai Minggu pekan lalu |
| `month`, `bulan-ini` | Sejak tanggal 1 bulan berjalan |
| `last-month`, `bulan-lalu` | Bulan lalu penuh |

Tanpa argumen, kedua perintah memakai 7 hari terakhir. Untuk 24 jam terakhir, tulis `1d`. Khusus `summary 1`, CLI mempertahankan arti lama yaitu hari ini.

## Membuat QRIS statis dan dinamis

### QRIS outlet dan nominal lokal

```sh
node dist/index.js qris static --out outlet.png
node dist/index.js qris 50000 --invoice INV-1001 --out kasir.png --json
```

Perintah pertama menyalin QRIS statis outlet ke PNG. Perintah kedua menyisipkan nominal Rp50.000 ke data QRIS dan menghitung ulang checksum. Ini berguna di kasir saat pembeli tidak perlu mengetik nominal. Nomor invoice lokal tidak membuat pesanan baru di Midtrans.

| Opsi lokal | Fungsi |
|---|---|
| `--invoice INV-1001` | Menyisipkan nomor tagihan, maksimal 25 karakter |
| `--tref KASIR-2` | Menyisipkan referensi transaksi pada QR |
| `--unique 99` | Menambahkan Rp1–Rp99 secara acak. Tunjukkan jumlah akhir `amount` kepada pembeli. |
| `--watch` | Mencari pembayaran dengan nominal yang sesuai di jurnal setiap 5 detik |

**Dua pesanan sama-sama Rp50.000?** Pemantauan lokal berdasarkan nominal bisa menemukan pembayaran milik pesanan lain. Untuk pesanan yang perlu dilacak satu per satu, gunakan ID transaksi dari QRIS server.

### QRIS dinamis Midtrans

```sh
node dist/index.js qris 50000 --midtrans --order-id INV-1002 --out inv-1002.png --json
```

Perintah ini membuat tagihan di server. Gunakan nomor pesanan yang unik dan simpan `transaction_id` untuk pemeriksaan status. `qr_image` menunjuk file di komputer tempat CLI dijalankan.

## Midtrans Payment Link

### Kirim tautan pembayaran

Contoh untuk pesanan Rp50.000 yang dapat dipakai sekali dan berlaku 60 menit:

```sh
node dist/index.js paylink create 50000 --order-id INV-1003 --title "Pesanan INV-1003" --expires 60 --limit 1 --out link.png --json
node dist/index.js paylink get INV-1003 --json
```

Bagikan `payment_url` kepada pembeli. PNG `link.png` berisi URL checkout. Jika koneksi putus setelah pembuatan, periksa `paylink get` dengan ID yang sama sebelum membuat tagihan lain.

### Terbitkan QRIS Snap dari link

```sh
node dist/index.js paylink create 75000 --order-id INV-1004 --qris --out inv-1004.png --json
```

Dengan `--qris`, PNG berisi QRIS untuk dipindai aplikasi pembayaran. Simpan tiga pengenal berikut secara terpisah:

| Field hasil `--qris` | Kegunaan |
|---|---|
| `payment_link_order_id` | ID link asli, misalnya `INV-1004`, untuk `paylink get` |
| `order_id` | Nomor pesanan dari transaksi Snap, bisa berbeda dari ID link |
| `transaction_id` | ID transaksi untuk `status` dan `monitor` |

### Cek status pembayaran

Ganti `ID_TRANSAKSI` dengan nilai `transaction_id` dari hasil sebelumnya.

```sh
node dist/index.js status ID_TRANSAKSI --json
node dist/index.js monitor ID_TRANSAKSI --interval 5
```

`status` memeriksa sekali. `monitor` memeriksa berkala hingga status akhir atau dihentikan dengan Ctrl+C. Interval default 5 detik, minimum 2 detik. Menghentikan monitor tidak membatalkan tagihan.

| Status | Tindakan |
|---|---|
| `pending` | Tunggu pembayaran. Jangan tandai lunas. |
| `settlement`, `capture` | Cocokkan ID, outlet, nominal dan status penyedia sebelum memproses pesanan. |
| `expire`, `cancel`, `deny` | Periksa penyebab tagihan berakhir sebelum menerbitkan pengganti. |
| `refund` | Periksa pengembalian dana dan sesuaikan catatan pesanan. |

## Omzet, MDR dan pencairan

```sh
node dist/index.js summary today
node dist/index.js summary last-month --json
node dist/index.js payout
node dist/index.js payout --history --page 1 --limit 10
```

`summary` merangkum penjualan pada periode pilihan. `payout` membaca dana yang siap dicairkan, potongan MDR (*Merchant Discount Rate*) dan riwayat pencairan. Omzet hari ini bisa berbeda dari saldo siap cair karena potongan dan batas waktu pemrosesan. Untuk menelusuri selisih, periksa waktu *cutoff*, status transaksi dan pencairan sebelumnya. `payout` tidak memindahkan dana.

## Referensi API merchant

Bagian ini mendokumentasikan permintaan keluar dari CLI. Untuk membangun API pembayaran sendiri, lihat [panduan integrasi web](readme-layanan-web.md).

### Alur login dan hasil reverse engineering

Sumber alur login adalah **GoFood Merchant 5.26.0** (`GoFoodMerchant.5.26.0.xapk`, paket `com.gojek.resto`, versionCode 224). Di APK, `VerificationApi` mendefinisikan operasi OTP dan `LSdkApi` mendefinisikan operasi akun serta sesi. Tabel ini menunjukkan bagaimana [klien](src/api/gobizClient.ts) memakai hasil satu langkah sebagai masukan langkah berikutnya. Semua path pada tabel login menggunakan host `accounts.goto-products.com`.

| Langkah | Endpoint | Hasil yang dipakai CLI |
|---|---|---|
| 1. Cari kanal untuk nomor HP | `POST /cvs/v1/methods` | `verification_id`, `methods`, dan bila tersedia `default_method`. CLI menampilkan kanal OTP yang ditawarkan server. Jika hanya pengenalan wajah yang tersedia, lanjutkan di aplikasi resmi. |
| 2. Kirim OTP lewat kanal pilihan | `POST /cvs/v1/initiate` | `otp_token` untuk verifikasi, panjang kode, dan bila tersedia tujuan tersamarkan atau tautan WhatsApp. |
| 3. Verifikasi kode | `POST /cvs/v1/verify` | `verification_token` untuk meminta daftar akun. Ketiga langkah pertama memakai `flow=login_1fa`. |
| 4. Pilih akun | `POST /goto-auth/accountlist` | `account_list` dan `1fa_token`. Jika ada beberapa akun, pengguna memilih `account_id`. |
| 5. Buat sesi | `POST /goto-auth/token` | CLI menukar `1fa_token` untuk akun pilihan. Jika berhasil, CLI menerima `access_token` dan `refresh_token`. Jika server meminta 2FA, CLI menjalankan tahap OTP kedua (`login_2fa`), lalu melanjutkan pertukaran token. |

**Hasil uji 18 Desember 2026:** pengujian dengan skrip yang memanggil metode klien pada akun merchant nyata berhasil memverifikasi OTP WhatsApp dan mengambil daftar akun. Permintaan `cvs` memicu 2FA email, lalu `challenge` menghasilkan token. Sesi baru tersimpan di `~/.gopaycli/merchant-session.json` dan berhasil dipakai untuk membaca outlet serta jurnal transaksi. SMS tersedia di akun uji, tetapi belum dicoba terpisah.

### Endpoint setelah login

Berikut rute yang dipakai oleh implementasi merchant. Daftar ini memetakan fungsi CLI; hasil uji login di atas tidak memverifikasi seluruh operasi pembayaran. [Konstanta host dan path](src/api/gobizConstants.ts) dan [implementasi request](src/api/gobizClient.ts) memuat rincian lengkap.

| Host | Endpoint | Data atau tindakan |
|---|---|---|
| `api.gobiz.co.id` | `GET /v1/users/me`, `POST /v1/merchants/search`, `GET /v1/merchants/{id}` | Profil pengguna, daftar outlet yang dapat diakses (`hits`), dan detail outlet terpilih. |
| `api.gobiz.co.id` | `GET /gobiz/merchants/{id}/qris_pops` | Data QRIS outlet bila tersedia; sumber untuk QRIS statis. |
| `api.gobiz.co.id` | `POST /journals/search` | Entri jurnal untuk mutasi dan riwayat transaksi. Tidak ada endpoint terpisah per periode; rentang waktu dikirim di body. |
| `api.gobiz.co.id` | `POST /v2/payments/aggregated?outlets-summary` | Agregasi pembayaran per outlet untuk `summary`. |
| `api.gojekapi.com` | `GET /merchant-analytics/v2/merchants/transactions/summary` | Ringkasan analitik bila tersedia untuk merchant. |
| `api.gobiz.co.id` | `GET /v1/merchants/payouts/payable_detail`, `GET /v1/merchants/payouts` | Saldo siap cair dan riwayat pencairan. |
| `api.midtrans.com` | `POST /v1/payments/search` | Pencarian pembayaran untuk `tx --source midtrans`. |
| `api.midtrans.com` | `POST /v1/payment-links`, `GET /v1/payment-links/{order_id}` | Buat link pembayaran, lalu ambil detailnya berdasarkan nomor pesanan. |
| `api.midtrans.com` | `GET /v2/{id}/status`, `POST /v2/{id}/cancel` | Baca status pembayaran atau ajukan pembatalan. `monitor` membaca status secara berkala. |

### Mutasi dan periode transaksi

Di APK, pilihan tanggal mencakup `TODAY`, `YESTERDAY`, `THIS_WEEK`, `LAST_WEEK`, `THIS_MONTH`, `LAST_MONTH` dan `RANGE`. CLI menerjemahkan [filter waktu](#filter-jam-hari-dan-minggu) menjadi rentang waktu pada `POST /journals/search`. Contoh struktur permintaan untuk satu outlet:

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

`time_range` memakai waktu ISO 8601 dengan awal inklusif (`gte`) dan akhir eksklusif (`lt`). `size` mengatur jumlah entri per halaman dan `from` adalah offset. Klien mengirim `Accept: application/vnd.journal.v1+json` untuk riwayat transaksi.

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
| `verification_id_invalid` | Mulai ulang `login` dan selesaikan verifikasi di terminal yang sama. Gunakan kode dari permintaan terbaru. |
| `config` menampilkan outlet, tetapi `tx` gagal dengan 401 | Cek `.env` dari direktori tempat CLI dijalankan, lalu login ulang bila pembaruan sesi gagal. |
| QRIS statis kosong | Periksa outlet aktif dengan `outlets` dan pastikan QRIS sudah aktif di aplikasi merchant. |
| Jumlah baris lebih kecil dari `total` | Naikkan `--limit` atau persempit rentang pencarian. `tx` mengambil satu halaman. |
| `Harap perbarui versi aplikasi resmi Anda` | Periksa konfigurasi `GOBIZ_MOBILE_CLIENT_SECRET` dan versi build. Pesan ini saja tidak cukup untuk menentukan penyebabnya. |
| Pembayaran belum ditemukan | Pastikan outlet, ID dan sumber data sesuai. Untuk transaksi Midtrans, cek `tx --source midtrans`. Jangan langsung membuat tagihan kedua. |

## Untuk pengembang dashboard atau engine web

Mulai dari [panduan engine web](readme-layanan-web.md). Untuk alur **nomor HP → OTP → sesi merchant**, baca [handler login merchant](src/commands/merchantAuth.ts). Untuk checkout, baca [handler payment link](src/commands/paylink.ts) bersama [implementasi lokal GobizClient](src/api/gobizClient.ts). Tidak ada paket `GobizClient` yang perlu dicari di npm.

CLI menyimpan satu sesi merchant lokal. Pada dashboard banyak penjual, backend harus memilih dan memperbarui sesi berdasarkan penjual yang sedang login. Endpoint HTTP dalam panduan web merupakan rancangan untuk aplikasi Anda; menjalankan CLI tidak membuka server HTTP.

### Struktur proyek

| Lokasi | Isi |
|---|---|
| [`src/index.ts`](src/index.ts) | Nama perintah, opsi dan nilai bawaan |
| [`src/api/`](src/api/) | Klien merchant dan customer, tipe respons dan alamat layanan |
| [`src/commands/`](src/commands/) | Login, QRIS, Payment Link, transaksi dan pencairan |
| [`src/utils/qris.ts`](src/utils/qris.ts) | Pembacaan dan penyusunan data QRIS |
| [`src/utils/session.ts`](src/utils/session.ts) | Penyimpanan dan pemuatan sesi |

### Kontribusi dan laporan masalah

Sebelum mengajukan perubahan, jalankan `npx.cmd tsc --noEmit` dan `npm.cmd run build` di Windows, atau `npx tsc --noEmit` dan `npm run build` di Linux. Sertakan contoh perintah dan hasil yang diharapkan. Untuk [laporan masalah](https://github.com/ruvantixaofficial/gopaycli/issues), cantumkan versi Node.js, sistem operasi dan kode kesalahan yang sudah disamarkan.

## Komunitas Ruvantixa

- Grup Telegram: [Ruvantixa Community](https://t.me/RuvantixaCommunity)
- Telegram owner: [@ruvantixa](https://t.me/ruvantixa)
- WhatsApp: [085861729278](https://wa.me/6285861729278)

## Donasi

Dukung pengembangan gopaycli melalui [ruvantixa.com/donate](https://ruvantixa.com/donate).

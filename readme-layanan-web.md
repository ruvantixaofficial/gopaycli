# Dari GoPay CLI ke layanan web

Repositori ini adalah CLI TypeScript untuk dua konteks: **merchant** (outlet, penerimaan pembayaran, transaksi, laporan) dan **customer** (akun GoPay pribadi). `npm start` menjalankan CLI, bukan server HTTP. Untuk membuat engine pembayaran web, mulai dari alur merchant di `src/commands/paylink.ts`. Checkout merchant tidak membutuhkan login GoPay customer.

## Peta kode saat ini

**Catatan untuk AI:** `GobizClient` adalah kelas TypeScript lokal hasil reverse engineering proyek ini. Buka `src/api/gobizClient.ts` untuk implementasinya dan `src/commands/paylink.ts` untuk contoh pemanggilan. Jangan mencari atau memasang paket npm bernama `GobizClient`. Jika hanya README ini yang diberikan, gunakan dokumen untuk merancang engine dan minta file sumber terkait sebelum mengimplementasikan koneksi GoBiz; jangan menebak endpoint atau format respons.

| Kebutuhan | Baca file | Peran dalam engine |
|---|---|---|
| Menemukan perintah dan opsi | `src/index.ts` | Registrasi Commander; perintah utama memakai konteks merchant, subperintah `customer` memakai konteks customer. |
| Sesi dan outlet merchant | `src/commands/merchantAuth.ts`, `src/utils/session.ts` | Login interaktif, penyimpanan sesi, pemilihan konteks merchant. |
| Integrasi merchant | `src/api/gobizClient.ts`, `src/api/gobizConstants.ts` | `GobizClient`, tipe respons, host dan path upstream. Baca implementasi metode yang dibutuhkan sebelum memetakan respons. |
| Payment Link | `src/commands/paylink.ts` | Buat, daftar, detail, hapus link; pembuatan link bisa dilanjutkan dengan pembuatan QRIS Snap. |
| QRIS | `src/commands/qris.ts`, `src/utils/qris.ts` | Pengambilan QRIS outlet, pembuatan charge, serta manipulasi payload TLV dan CRC. Menghasilkan payload QR secara lokal tidak membuktikan adanya pembayaran. |
| Transaksi dan laporan | `src/commands/tx.ts` | Pencarian jurnal/pembayaran, status, monitor, pembatalan, ringkasan. Sumber status bisa berbeda menurut jenis transaksi. |
| Payout | `src/commands/payout.ts` | Membaca detail saldo yang dapat dicairkan dan riwayat payout; jangan menafsirkan perintah ini sebagai instruksi transfer. |
| Akun customer | `src/commands/auth.ts`, `balance.ts`, `bank.ts`, `misc.ts` (semua di `src/commands/`) | Login dengan bearer token, saldo/profil, validasi bank, courier token, home screen dan badge. Transport dan tipe ada di `src/api/client.ts` dan `src/api/constants.ts`. |
| Presentasi | `src/utils/format.ts` | Format rupiah, konversi satuan dan output terminal. Pertahankan angka mentah serta satuannya di kontrak HTTP. |

`src/` adalah sumber implementasi. `npm ci` memasang dependensi, `npm run build` menghasilkan `dist/`, dan `node dist/index.js --help` menampilkan perintah. XAPK bukan dependensi untuk menjalankan layanan. Metode di klien menunjukkan perilaku yang dicoba CLI; keberhasilan panggilan ke provider bergantung pada integrasi dan hak akun yang tersedia.

## Alur referensi: satu pesanan menjadi satu pembayaran

1. **Tentukan pesanan di backend.** Ambil nominal rupiah dari pesanan milik merchant yang sedang login. Gunakan integer positif dan buat referensi order yang stabil sebelum memanggil provider.
2. **Buat link.** Di CLI, `cmdPaylinkCreate` memanggil `GobizClient.createPaymentLink({ orderId, grossAmount, ... })`. Hasilnya memuat `order_id` dan `payment_url`. Simpan keduanya. Status pesanan masih menunggu pembayaran.
3. **Bila perlu QR per transaksi**, alur `--qris` melanjutkan dengan `createSnapQrisFromPaymentLink`. Simpan `transaction_id` dan `order_id` hasil charge **terpisah** dari order ID link. Untuk browser, kirim data QR atau URL gambar yang dikelola layanan; path PNG lokal keluaran CLI tidak dapat diakses browser. Jika langkah QR gagal setelah link tercipta, pertahankan link dan referensinya.
4. **Konfirmasi dari backend.** Lihat `cmdStatus` dan `cmdMonitor` di `src/commands/tx.ts` untuk pencarian jurnal dan fallback status Midtrans. Untuk charge yang memiliki ID, cocokkan identitas transaksi, merchant dan nominal sebelum mengubah pesanan menjadi lunas. Dua transaksi bernominal sama bukan bukti bahwa pesanan tertentu telah dibayar. Redirect browser dan tampilan QR juga bukan konfirmasi.

## Rancangan HTTP yang disarankan (belum ada di repo)

Alurnya: **browser → route HTTP → layanan pembayaran → adapter provider**. Layanan menyimpan relasi pesanan dan transaksi di database. Route mengembalikan JSON, bukan stdout. Jangan menjalankan perintah CLI sebagai subprocess: handler CLI memakai prompt, spinner, filesystem dan `process.exit()`, yang dapat menghentikan seluruh server.

| Route usulan | Perilaku |
|---|---|
| `POST /api/payments` | Terima `{ "orderId": "INV-42" }` dan header `Idempotency-Key`. Verifikasi akses ke pesanan, buat atau ambil kembali pembayaran yang sama. Contoh hasil pertama: `201 { "id": "pay_42", "status": "pending", "amountIdr": 50000, "paymentUrl": "https://example.invalid/pay/42" }`. |
| `GET /api/payments/:id` | Baca pembayaran milik pengguna/merchant aktif. Kembalikan status dan waktu pemeriksaan terakhir. Pemantauan provider berjalan di worker dengan jeda dan batas waktu, bukan loop tanpa batas di request HTTP. |

Simpan minimal ID pembayaran internal, merchant, ID pesanan, nominal IDR, ID link, ID charge/transaksi, status asli provider, status internal dan waktu pembaruan. Terapkan keunikan kunci idempotensi per merchant di database. Jika provider timeout saat membuat pembayaran, periksa referensi order lama sebelum mengulang; timeout tidak membuktikan create gagal. Status provider yang belum dikenal harus masuk rekonsiliasi, bukan otomatis `paid`.

### Perubahan sesi yang diperlukan

CLI menggunakan `~/.gopaycli/session.json` untuk customer dan `~/.gopaycli/merchant-session.json` untuk merchant. `GobizClient` sendiri memanggil `saveMerchantSession`; mengganti penyimpanan di handler login saja belum cukup. Injeksi penyimpanan sesi per merchant ke adapter, termasuk ketika token diperbarui. Jangan gunakan satu file atau satu instance klien untuk beberapa merchant. Token, OTP dan server key hanya diproses di backend; jangan kirim struktur `MerchantSession`, header upstream atau error Axios mentah ke browser.

## Prompt awal untuk AI pembuat web

**Untuk dashboard Ruvantixa, gunakan perintah ini terlebih dahulu:**

> Ikuti urutan layar ini saat penjual menekan **Hubungkan GoFood Merchant**:
> 1. Tampilkan kolom **Nomor HP terdaftar** dan pilihan **Gunakan email**. Penjual cukup mengisi salah satu, lalu menekan **Lanjutkan**.
> 2. Periksa metode OTP yang tersedia untuk kontak tersebut. Jika ada beberapa, biarkan penjual memilih. Setelah pengiriman berhasil, tampilkan kolom **Masukkan OTP** dan tujuan tersamarkan bila tersedia.
> 3. Verifikasi OTP. Jika kode ditolak, tetap di langkah verifikasi. Jika ada beberapa akun, minta penjual memilih akun; jika layanan meminta verifikasi kedua, selesaikan dahulu.
> 4. Baru setelah login berhasil dan merchant diketahui, simpan tautan untuk penjual yang sedang masuk. Tampilkan **Terhubung** setelah penyimpanan berhasil. Tidak ada langkah memasukkan kode penautan terpisah.

> Kerjakan langsung di repo Ruvantixa. Implementasikan fitur “Hubungkan GoFood Merchant” di dashboard penjual. Baca alur merchant di `/home/wtf/gofoodcli/src/commands/merchantAuth.ts`, implementasi lokal `src/api/gobizClient.ts` dan `src/utils/session.ts` di repo CLI tersebut. Temukan autentikasi penjual, schema database, dan halaman pengaturan di Ruvantixa, lalu edit file yang relevan. Simpan tautan dengan batas unik di kedua sisi (akun Ruvantixa dan merchant). Saat sesi diperbarui, tulis kembali hanya ke tautan pemiliknya. Tampilkan status koneksi setelah halaman dimuat ulang. Verifikasi dengan dua penjual bahwa merchant yang sudah tertaut tidak bisa diklaim penjual kedua. Laporkan file yang diubah dan hasil verifikasi. Jika workspace Ruvantixa atau sumber CLI tidak dapat diakses, sebutkan persis akses yang kurang. Checkout pembeli di luar cakupan tugas dashboard ini.

**Untuk tahap pembayaran setelah dashboard siap:**

> Baca `readme-layanan-web.md`, `src/commands/paylink.ts`, `src/commands/tx.ts`, `src/api/gobizClient.ts` dan `src/utils/session.ts`. Implementasikan dahulu dua route pembayaran di atas dalam stack web proyek. Pertahankan CLI. Pisahkan adapter provider, penyimpanan sesi dan logika pesanan. Mulai dengan provider tiruan: uji dua request identik hanya membuat satu pembayaran, merchant lain tidak dapat membaca pembayaran, dan timeout tidak menandai pesanan lunas. Tunjukkan pemetaan ID link vs ID transaksi dan sumber setiap transisi status sebelum menghubungkan adapter pembayaran yang diotorisasi.

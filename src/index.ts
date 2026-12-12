#!/usr/bin/env node
import { Command } from "commander";
import chalk from "chalk";
import { cmdLogin, cmdLogout, cmdConfig } from "./commands/auth.js";
import { cmdBalance, cmdProfile } from "./commands/balance.js";
import { cmdValidateBank } from "./commands/bank.js";
import { cmdCourierToken, cmdHomeScreen, cmdRedBadges } from "./commands/misc.js";
import {
  cmdMerchantLogin,
  cmdMerchantLogout,
  cmdMerchantConfig,
  cmdOutlets,
} from "./commands/merchantAuth.js";
import { cmdQris } from "./commands/qris.js";
import { cmdTx, cmdStatus, cmdMonitor, cmdSummary, cmdCancel } from "./commands/tx.js";
import { cmdPayout } from "./commands/payout.js";
import {
  cmdPaylinkCreate,
  cmdPaylinkDelete,
  cmdPaylinkGet,
  cmdPaylinkList,
} from "./commands/paylink.js";

const program = new Command();

program
  .name("gopaycli")
  .description(
    chalk.cyan("GoBiz / GoPay Merchant CLI") +
      chalk.dim(" — toolkit terminal berbasis GoBiz Mobile API & Midtrans Payment Link\n") +
      chalk.dim("  Gunakan hanya pada akun merchant / GoPay milik Anda sendiri.")
  )
  .version("2.1.0");

// ── Merchant Auth & Outlets (api.gobiz.co.id & accounts.goto-products.com) ─

program
  .command("login")
  .description("Login ke GoBiz Merchant via OTP (pilih SMS / WhatsApp / Email)")
  .action(cmdMerchantLogin);

program
  .command("logout")
  .description("Logout & hapus sesi merchant tersimpan")
  .action(cmdMerchantLogout);

program
  .command("config")
  .description("Lihat konfigurasi sesi merchant aktif")
  .option("--json", "Output JSON")
  .action((opts) => cmdMerchantConfig(!!opts.json));

program
  .command("outlets")
  .description("Lihat daftar outlet merchant & ganti outlet aktif")
  .option("--json", "Output JSON")
  .action((opts) => cmdOutlets(!!opts.json));

// ── QRIS (EMVCo TLV + CRC16) ──────────────────────────────────────────────────

program
  .command("qris <amount_or_static>")
  .description(
    "Generate QRIS dinamis (`gopaycli qris 50000`), server-side Midtrans (`--midtrans`), atau statis (`gopaycli qris static`)"
  )
  .option("--midtrans", "Terbitkan QRIS dinamis server-side Midtrans (status pending -> settlement; perlu sesi GoBiz)")
  .option("--order-id <id>", "Custom order_id untuk mode --midtrans (default: GOPAYCLI-<timestamp>)")
  .option("--title <title>", "Judul transaksi untuk mode --midtrans")
  .option("--invoice <id>", "Sisipkan Tag 62.01 (Bill Number / Invoice ID, maks 25 karakter)")
  .option("--tref <ref>", "Sisipkan Tag 62.50 (Transaction Reference)")
  .option("--unique [max_offset]", "Tambah nominal unik acak (1..99 atau 1..max_offset) untuk rekonsiliasi")
  .option("-o, --out <path>", "Simpan file PNG QRIS ke path tertentu")
  .option("--watch", "Pantau pembayaran masuk secara real-time setelah generate QRIS")
  .option("--json", "Output JSON")
  .action((arg, opts) =>
    cmdQris(arg, {
      json: !!opts.json,
      watch: !!opts.watch,
      invoice: opts.invoice,
      tref: opts.tref,
      unique: opts.unique,
      out: opts.out,
      midtrans: !!opts.midtrans,
      orderId: opts.orderId,
      title: opts.title,
    }),
  );

// ── Midtrans Payment Links (requires go-biz-mobile session) ───────────────────

const paylink = program
  .command("paylink")
  .description("Kelola Midtrans Payment Link (memerlukan sesi GoBiz)");

paylink
  .command("create <amount>")
  .description("Buat Midtrans Payment Link baru dengan custom order_id")
  .option("--order-id <id>", "Custom order_id (default: GOPAYCLI-<timestamp>)")
  .option("--title <title>", "Judul / nama transaksi pada halaman Payment Link")
  .option("--note <text>", "Catatan (custom_field1)")
  .option("--expires <minutes>", "Durasi kedaluwarsa dalam menit")
  .option("--limit <n>", "Batas pemakaian link (default: 1)", "1")
  .option("--qris", "Langsung terbitkan QRIS dinamis Snap (status pending -> settlement) daripada QR URL")
  .option("-o, --out <path>", "Simpan file PNG QR ke path tertentu")
  .option("--watch", "Pantau status pembayaran order sampai settlement/cancel/expire")
  .option("--json", "Output JSON")
  .action((amount, opts) =>
    cmdPaylinkCreate(amount, {
      orderId: opts.orderId,
      title: opts.title,
      note: opts.note,
      expires: opts.expires,
      limit: opts.limit,
      qris: !!opts.qris,
      out: opts.out,
      watch: !!opts.watch,
      json: !!opts.json,
    }),
  );

paylink
  .command("list")
  .description("Lihat daftar Midtrans Payment Link")
  .option("-l, --limit <n>", "Jumlah item per halaman", "20")
  .option("--json", "Output JSON")
  .action((opts) => cmdPaylinkList({ json: !!opts.json, limit: opts.limit }));

paylink
  .command("get <order_id>")
  .description("Lihat detail Payment Link berdasarkan order_id")
  .option("--json", "Output JSON")
  .action((orderId, opts) => cmdPaylinkGet(orderId, { json: !!opts.json }));

paylink
  .command("delete <order_id>")
  .description("Hapus Payment Link berdasarkan order_id")
  .option("--json", "Output JSON")
  .action((orderId, opts) => cmdPaylinkDelete(orderId, { json: !!opts.json }));

// ── Transactions & Summary (api.gobiz.co.id & api.midtrans.com) ───────────────

program
  .command("tx [period]")
  .description("Lihat riwayat transaksi / mutasi merchant (contoh: 1h, 7h, 30h, 7d, today, yesterday, this-week, last-week, month, last-month)")
  .option("-l, --limit <n>", "Jumlah transaksi ditampilkan", "20")
  .option("-s, --source <source>", "Sumber data: journals (default) atau midtrans", "journals")
  .option("--today", "Filter mutasi transaksi hari ini (WIB)")
  .option("--month", "Filter mutasi transaksi bulan ini (WIB)")
  .option("--json", "Output JSON")
  .action((period, opts) =>
    cmdTx(period, {
      json: !!opts.json,
      limit: opts.limit,
      source: opts.source,
      today: !!opts.today,
      month: !!opts.month,
    }),
  );

program
  .command("status <transaction_id>")
  .description("Cek status transaksi berdasarkan ID atau order_id")
  .option("--json", "Output JSON")
  .action((txId, opts) => cmdStatus(txId, { json: !!opts.json }));

program
  .command("monitor <transaction_id>")
  .description("Pantau status transaksi real-time sampai settlement/cancel/expire")
  .option("-i, --interval <sec>", "Interval polling dalam detik", "5")
  .option("--json", "Output JSON")
  .action((txId, opts) => cmdMonitor(txId, { json: !!opts.json, interval: opts.interval }));

program
  .command("cancel <transaction_id>")
  .description("Batalkan transaksi Midtrans yang masih pending (memerlukan sesi GoBiz)")
  .option("--json", "Output JSON")
  .action((txId, opts) => cmdCancel(txId, { json: !!opts.json }));

program
  .command("summary [period]")
  .description("Ringkasan total transaksi & omzet merchant (contoh: 1h, 7h, 30h, 7d, today, month)")
  .option("--json", "Output JSON")
  .action((period, opts) => cmdSummary(period, { json: !!opts.json }));

program
  .command("payout")
  .description("Cek saldo penjualan QRIS siap tarik (payable), potongan MDR, dan riwayat penarikan")
  .option("-p, --page <n>", "Nomor halaman riwayat penarikan", "1")
  .option("-l, --limit <n>", "Jumlah data riwayat penarikan", "10")
  .option("--history", "Tampilkan riwayat penarikan lengkap")
  .option("--json", "Output JSON")
  .action((opts) =>
    cmdPayout({
      json: !!opts.json,
      history: !!opts.history,
      page: opts.page,
      limit: opts.limit,
    }),
  );

// ── GoPay Customer API subcommands (customer.gopayapi.com) ────────────────────

const customer = program
  .command("customer")
  .description("Subcommand untuk GoPay Customer App API (customer.gopayapi.com)");

customer.command("login").description("Simpan Bearer token sesi GoPay Customer").action(cmdLogin);
customer.command("logout").description("Hapus sesi GoPay Customer").action(cmdLogout);
customer
  .command("config")
  .description("Lihat konfigurasi sesi GoPay Customer")
  .option("--json", "Output JSON")
  .action((opts) => cmdConfig(!!opts.json));
customer
  .command("balance")
  .description("Lihat saldo GoPay Customer")
  .option("--json", "Output JSON")
  .action((opts) => cmdBalance(!!opts.json));
customer
  .command("profile")
  .description("Lihat profil & status KYC GoPay Customer")
  .option("--json", "Output JSON")
  .action((opts) => cmdProfile(!!opts.json));
customer
  .command("validate-bank <bank_code> <account_number>")
  .description("Validasi rekening bank tujuan transfer")
  .option("--json", "Output JSON")
  .action((bankCode, accountNumber, opts) => cmdValidateBank(bankCode, accountNumber, !!opts.json));
customer
  .command("courier-token")
  .description("Ambil MQTT broker credentials")
  .option("--json", "Output JSON")
  .action((opts) => cmdCourierToken(!!opts.json));
customer
  .command("home-screen")
  .description("Ambil payload BFF home screen")
  .option("--json", "Output JSON")
  .action((opts) => cmdHomeScreen(!!opts.json));
customer
  .command("red-badges")
  .description("Ambil data red badges notifikasi")
  .option("--json", "Output JSON")
  .action((opts) => cmdRedBadges(!!opts.json));

program.parse();

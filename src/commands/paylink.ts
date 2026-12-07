import fs from "fs";
import path from "path";
import ora from "ora";
import chalk from "chalk";
import QRCode from "qrcode";
import qrcodeTerminal from "qrcode-terminal";
import { GobizClient } from "../api/gobizClient.js";
import { requireMerchantSession } from "../utils/session.js";
import { formatRupiah, printError, printHeader, printJSON, printKV, printSuccess } from "../utils/format.js";

function assertMobileSession(_client: GobizClient) {
  const session = requireMerchantSession();
  if (!session.merchantId && session.clientId !== "go-biz-mobile") {
    throw new Error(
      "Endpoint Midtrans Payment Link memerlukan sesi GoBiz Mobile atau merchantId aktif. Jalankan `gopaycli login`.",
    );
  }
}

export interface PaylinkCreateOpts {
  orderId?: string;
  title?: string;
  note?: string;
  expires?: string;
  limit?: string;
  out?: string;
  qris?: boolean;
  watch?: boolean;
  json?: boolean;
}

export async function cmdPaylinkCreate(amountArg: string, opts: PaylinkCreateOpts) {
  const session = requireMerchantSession();
  const client = new GobizClient(session);
  const amount = Number(amountArg.replace(/[^\d]/g, ""));
  if (!amount || Number.isNaN(amount) || amount <= 0) {
    printError("Nominal tidak valid. Contoh: `gopaycli paylink create 50000`");
    process.exit(1);
  }

  const orderId = opts.orderId?.trim() || `GOPAYCLI-${Date.now()}`;
  const expiryDuration = opts.expires ? Math.max(1, parseInt(opts.expires, 10) || 60) : undefined;
  const usageLimit = opts.limit ? Math.max(1, parseInt(opts.limit, 10) || 1) : 1;

  const spinner = opts.json ? null : ora(`Membuat Payment Link (${orderId})...`).start();
  try {
    assertMobileSession(client);
    const created = await client.createPaymentLink({
      orderId,
      grossAmount: amount,
      title: opts.title,
      customField1: opts.note,
      usageLimit,
      expiryDuration,
      expiryUnit: "minutes",
      enabledPayments: ["gopay", "other_qris"],
    });

    if (opts.qris) {
      if (spinner) spinner.text = `Membuat QRIS Dinamis Snap (${orderId})...`;
      const snapQris = await client.createSnapQrisFromPaymentLink(
        created.payment_url,
        amount,
        session.merchantId,
      );
      spinner?.stop();

      let pngPath: string;
      if (opts.out) {
        pngPath = path.resolve(opts.out);
        fs.mkdirSync(path.dirname(pngPath), { recursive: true });
      } else {
        const outDir = "/tmp/antigravity";
        fs.mkdirSync(outDir, { recursive: true });
        pngPath = path.join(outDir, `gopay_qris_${Date.now()}.png`);
      }
      await QRCode.toFile(pngPath, snapQris.qr_string, { width: 512, margin: 2 });

      if (opts.json && !opts.watch) {
        printJSON({
          order_id: snapQris.order_id,
          payment_link_order_id: created.order_id,
          transaction_id: snapQris.transaction_id,
          transaction_status: snapQris.transaction_status,
          gross_amount: amount,
          payment_url: created.payment_url,
          qris_url: snapQris.qris_url ?? null,
          expiry_time: snapQris.expiry_time ?? null,
          qr_string: snapQris.qr_string,
          qr_image: pngPath,
        });
        return;
      }

      printHeader("Midtrans Payment Link — QRIS Dinamis");
      printKV("Transaction ID", snapQris.transaction_id);
      printKV("Order ID", snapQris.order_id);
      printKV("Payment Link ID", created.order_id);
      printKV("Status", snapQris.transaction_status);
      printKV("Nominal", formatRupiah(amount));
      if (snapQris.expiry_time) printKV("Kedaluwarsa", snapQris.expiry_time);
      printKV("Payment URL", created.payment_url);
      if (snapQris.qris_url) printKV("QRIS PNG URL", snapQris.qris_url);
      printKV("QR Lokal", pngPath);
      console.log();
      qrcodeTerminal.generate(snapQris.qr_string, { small: true }, (qr) => {
        console.log(qr);
      });
      console.log(chalk.dim(`  QR String: ${snapQris.qr_string}`));
      console.log();

      if (opts.watch) {
        await watchOrderStatus(client, snapQris.transaction_id, !!opts.json);
      }
      return;
    }

    spinner?.stop();

    let pngPath: string;
    if (opts.out) {
      pngPath = path.resolve(opts.out);
      fs.mkdirSync(path.dirname(pngPath), { recursive: true });
    } else {
      const outDir = "/tmp/antigravity";
      fs.mkdirSync(outDir, { recursive: true });
      pngPath = path.join(outDir, `gopay_paylink_${Date.now()}.png`);
    }
    await QRCode.toFile(pngPath, created.payment_url, { width: 512, margin: 2 });

    if (opts.json && !opts.watch) {
      printJSON({
        order_id: created.order_id,
        gross_amount: amount,
        payment_url: created.payment_url,
        qr_url: created.qr_url ?? null,
        qr_image: pngPath,
      });
      return;
    }

    printHeader("Midtrans Payment Link");
    printKV("Order ID", created.order_id);
    printKV("Nominal", formatRupiah(amount));
    printKV("Payment URL", created.payment_url);
    if (created.qr_url) printKV("QR PNG URL", created.qr_url);
    printKV("QR URL Lokal", pngPath);
    console.log(chalk.dim("  Catatan: QR di bawah berisi Payment URL (buka di browser), gunakan `--qris` untuk QRIS scan langsung."));
    console.log();
    qrcodeTerminal.generate(created.payment_url, { small: true }, (qr) => {
      console.log(qr);
    });
    console.log();

    if (opts.watch) {
      await watchOrderStatus(client, created.order_id, !!opts.json);
    }
  } catch (err: any) {
    spinner?.stop();
    printError(`Gagal membuat Payment Link: ${err?.response?.data?.error_messages?.[0] ?? err?.response?.data?.status_message ?? err?.response?.data?.message ?? err.message}`);
    process.exit(1);
  }
}

export async function cmdPaylinkList(opts: { json?: boolean; limit?: string }) {
  const session = requireMerchantSession();
  const client = new GobizClient(session);
  const limit = opts.limit ? Math.max(1, parseInt(opts.limit, 10) || 20) : 20;
  const spinner = opts.json ? null : ora("Mengambil daftar Payment Link...").start();

  try {
    assertMobileSession(client);
    const res = await client.listPaymentLinks(1, limit);
    spinner?.stop();
    const links = res.payment_links || [];

    if (opts.json) {
      printJSON(res);
      return;
    }

    printHeader(`Payment Links (${res.meta?.total ?? links.length})`);
    if (!links.length) {
      console.log(chalk.dim("  Belum ada payment link."));
      console.log();
      return;
    }

    for (const pl of links) {
      const status = pl.last_snap_transaction_status || "unpaid";
      console.log(
        `  ${chalk.bold(pl.order_id)}  ${chalk.cyan(formatRupiah(pl.gross_amount ?? 0).padEnd(14))}  [${status}]  ${chalk.dim(pl.payment_link_url || "")}`,
      );
    }
    console.log();
  } catch (err: any) {
    spinner?.stop();
    printError(`Gagal mengambil Payment Links: ${err?.response?.data?.message ?? err.message}`);
    process.exit(1);
  }
}

export async function cmdPaylinkGet(orderId: string, opts: { json?: boolean }) {
  const session = requireMerchantSession();
  const client = new GobizClient(session);
  const spinner = opts.json ? null : ora(`Mengambil detail Payment Link ${orderId}...`).start();

  try {
    assertMobileSession(client);
    const pl = await client.getPaymentLink(orderId);
    spinner?.stop();

    if (opts.json) {
      printJSON(pl);
      return;
    }

    printHeader("Detail Payment Link");
    printKV("Order ID", pl.order_id);
    printKV("Nominal", formatRupiah(pl.gross_amount ?? 0));
    printKV("Status Snap", pl.last_snap_transaction_status || "unpaid");
    printKV("Pemakaian", `${pl.usage ?? 0} / ${pl.usage_limit ?? 1}`);
    printKV("Payment URL", pl.payment_link_url);
    if (pl.qr_url) printKV("QR URL", pl.qr_url);
    printKV("Kedaluwarsa", pl.expires_at);
    console.log();
  } catch (err: any) {
    spinner?.stop();
    printError(`Gagal mengambil Payment Link: ${err?.response?.data?.error_messages?.[0] ?? err?.response?.data?.message ?? err.message}`);
    process.exit(1);
  }
}

export async function cmdPaylinkDelete(orderId: string, opts: { json?: boolean }) {
  const session = requireMerchantSession();
  const client = new GobizClient(session);
  const spinner = opts.json ? null : ora(`Menghapus Payment Link ${orderId}...`).start();

  try {
    assertMobileSession(client);
    const res = await client.deletePaymentLink(orderId);
    spinner?.stop();

    if (opts.json) {
      printJSON(res);
      return;
    }

    printSuccess(res.message || `Payment Link ${orderId} dihapus.`);
  } catch (err: any) {
    spinner?.stop();
    printError(`Gagal menghapus Payment Link: ${err?.response?.data?.error_messages?.[0] ?? err?.response?.data?.message ?? err.message}`);
    process.exit(1);
  }
}

async function watchOrderStatus(client: GobizClient, orderId: string, asJson: boolean) {
  const spinner = asJson
    ? null
    : ora(`Menunggu pembayaran order ${orderId} (polling setiap 5 detik)...`).start();
  const terminal = new Set(["settlement", "capture", "cancel", "expire", "deny", "refund"]);

  for (;;) {
    await new Promise((r) => setTimeout(r, 5000));
    try {
      const st = await client.getMidtransStatus(orderId);
      const txStatus = String(st?.transaction_status || "").toLowerCase();
      if (txStatus && terminal.has(txStatus)) {
        spinner?.stop();
        if (asJson) {
          printJSON(st);
        } else {
          printSuccess(`Pembayaran ${orderId}: ${txStatus}`);
          if (st.gross_amount) printKV("Jumlah", formatRupiah(st.gross_amount));
          if (st.payment_type) printKV("Metode", String(st.payment_type).toUpperCase());
          if (st.transaction_id) printKV("Transaction ID", st.transaction_id);
          if (st.transaction_time) printKV("Waktu", st.transaction_time);
          console.log();
        }
        return;
      }
      if (txStatus && spinner) {
        spinner.text = `Order ${orderId} — status: ${txStatus}`;
      }
    } catch {
      // Abaikan error polling sementara (misal sebelum customer membuka link)
    }
  }
}

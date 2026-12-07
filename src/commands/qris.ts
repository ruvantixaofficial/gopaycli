import fs from "fs";
import path from "path";
import ora from "ora";
import chalk from "chalk";
import QRCode from "qrcode";
import qrcodeTerminal from "qrcode-terminal";
import { GobizClient } from "../api/gobizClient.js";
import { requireMerchantSession, saveMerchantSession } from "../utils/session.js";
import { generateUniqueAmount, makeDynamicQris, parseQrisInfo } from "../utils/qris.js";
import { formatRupiah, printError, printHeader, printJSON, printKV, printSuccess } from "../utils/format.js";

async function ensureStaticQris(silent = false): Promise<{ staticQris: string; merchantName: string; nmid?: string; merchantId?: string }> {
  const session = requireMerchantSession();
  if (session.staticQris) {
    return {
      staticQris: session.staticQris,
      merchantName: session.merchantName || "-",
      nmid: session.nmid,
      merchantId: session.merchantId,
    };
  }

  const client = new GobizClient(session);
  const spinner = silent ? null : ora("Mengambil QRIS statis merchant...").start();
  try {
    const res = await client.searchMerchants(0, 10);
    const m = res.hits?.find((h) => h.id === session.merchantId) || res.hits?.[0];
    let staticQris = m?.pops?.find((p) => p.gopay?.aspi_qr_string)?.gopay?.aspi_qr_string || undefined;
    let receiverId = m?.pops?.find((p) => p.gopay?.aspi_qr_string)?.gopay?.gopay_receiver_id;

    if (!staticQris && (m?.id || session.merchantId)) {
      const pops = await client.getQrisPops(m?.id || session.merchantId!);
      const activePop = pops.find((p) => p.gopay?.status === "active" && p.gopay?.aspi_qr_string) || pops.find((p) => p.gopay?.aspi_qr_string);
      staticQris = activePop?.gopay?.aspi_qr_string || undefined;
      receiverId = activePop?.gopay?.gopay_receiver_id || receiverId;
    }

    spinner?.stop();
    if (!m || !staticQris) {
      throw new Error("Outlet tidak memiliki QRIS statis aktif (aspi_qr_string kosong).");
    }
    session.merchantId = m.id;
    session.merchantName = m.outlet_name || m.merchant_name;
    session.nmid = m.aspi?.nmid;
    session.staticQris = staticQris;
    session.receiverId = receiverId;
    saveMerchantSession(session);
    return {
      staticQris: session.staticQris,
      merchantName: session.merchantName || "-",
      nmid: session.nmid,
      merchantId: session.merchantId,
    };
  } catch (err: any) {
    spinner?.stop();
    throw err;
  }
}

export interface QrisCommandOptions {
  json?: boolean;
  watch?: boolean;
  invoice?: string;
  tref?: string;
  unique?: boolean | string;
  out?: string;
  midtrans?: boolean;
  orderId?: string;
  title?: string;
}

export async function cmdQris(amountOrStatic: string, opts: QrisCommandOptions) {
  try {
    const isStatic = amountOrStatic.toLowerCase() === "static";
    const baseAmount = isStatic ? undefined : Number(amountOrStatic.replace(/[^\d]/g, ""));

    if (!isStatic && (!baseAmount || Number.isNaN(baseAmount) || baseAmount <= 0)) {
      printError("Nominal tidak valid. Contoh: `gopaycli qris 50000` atau `gopaycli qris static`");
      process.exit(1);
    }

    if (opts.midtrans) {
      if (isStatic || !baseAmount) {
        printError("Mode `--midtrans` hanya mendukung QRIS dinamis dengan nominal.");
        process.exit(1);
      }
      const session = requireMerchantSession();
      const client = new GobizClient(session);
      if (!client.isMobileSession() && !session.merchantId) {
        printError(
          "Mode `--midtrans` memerlukan sesi GoBiz Mobile atau merchantId aktif. Jalankan `gopaycli login`.",
        );
        process.exit(1);
      }

      let amount = baseAmount;
      let uniqueApplied = false;
      if (opts.unique) {
        const maxOffset = typeof opts.unique === "string" ? parseInt(opts.unique, 10) || 99 : 99;
        amount = generateUniqueAmount(amount, maxOffset);
        uniqueApplied = true;
      }

      const orderId = opts.orderId?.trim() || opts.invoice?.trim() || `GOPAYCLI-${Date.now()}`;
      const spinner = opts.json ? null : ora(`Membuat QRIS Dinamis Midtrans (${orderId})...`).start();
      const charge = await client.createMidtransDynamicQris({
        grossAmount: amount,
        orderId,
        title: opts.title || (opts.invoice ? `Invoice ${opts.invoice}` : undefined),
        note: opts.tref,
      });
      spinner?.stop();

      const info = parseQrisInfo(charge.qr_string);
      let pngPath: string;
      if (opts.out) {
        pngPath = path.resolve(opts.out);
        fs.mkdirSync(path.dirname(pngPath), { recursive: true });
      } else {
        const outDir = "/tmp/antigravity";
        fs.mkdirSync(outDir, { recursive: true });
        pngPath = path.join(outDir, `gopay_qris_${Date.now()}.png`);
      }
      await QRCode.toFile(pngPath, charge.qr_string, { width: 512, margin: 2 });

      const payload = {
        mode: "midtrans_snap_qris",
        transaction_id: charge.transaction_id,
        order_id: charge.order_id,
        payment_link_order_id: charge.payment_link_order_id ?? orderId,
        transaction_status: charge.transaction_status,
        merchant_id: charge.merchant_id || session.merchantId,
        merchant_name: session.merchantName || "-",
        nmid: session.nmid ?? info.nmid ?? null,
        base_amount: baseAmount,
        amount,
        unique_amount: uniqueApplied,
        expiry_time: charge.expiry_time ?? null,
        qris_url: charge.qris_url ?? null,
        payment_url: charge.payment_url ?? null,
        crc_valid: info.crcValid,
        qr_string: charge.qr_string,
        qr_image: pngPath,
      };

      if (opts.json && !opts.watch) {
        printJSON(payload);
        return;
      }

      printHeader("QRIS Dinamis (Midtrans Snap)");
      printKV("Merchant", session.merchantName || "-");
      if (session.nmid || info.nmid) printKV("NMID", session.nmid || info.nmid);
      printKV("Transaction ID", charge.transaction_id);
      printKV("Order ID", charge.order_id);
      printKV("Status", charge.transaction_status);
      if (uniqueApplied) printKV("Nominal Dasar", formatRupiah(baseAmount));
      printKV(uniqueApplied ? "Nominal Unik" : "Jumlah", formatRupiah(amount));
      if (charge.expiry_time) printKV("Kedaluwarsa", charge.expiry_time);
      if (charge.qris_url) printKV("QRIS URL", charge.qris_url);
      printKV("CRC16 Valid", info.crcValid ? "Ya" : "Tidak");
      printKV("Gambar QR", pngPath);
      console.log();

      qrcodeTerminal.generate(charge.qr_string, { small: true }, (qr) => {
        console.log(qr);
      });
      console.log(chalk.dim(`  QR String: ${charge.qr_string}`));
      console.log();

      if (opts.watch) {
        await watchMidtransTransaction(client, charge.transaction_id, charge.order_id, !!opts.json);
      }
      return;
    }

    const { staticQris, merchantName, nmid, merchantId } = await ensureStaticQris(!!opts.json);

    let amount = baseAmount;
    let uniqueApplied = false;
    if (!isStatic && amount && opts.unique) {
      const maxOffset = typeof opts.unique === "string" ? parseInt(opts.unique, 10) || 99 : 99;
      amount = generateUniqueAmount(amount, maxOffset);
      uniqueApplied = true;
    }

    const qrisString = isStatic
      ? staticQris
      : makeDynamicQris(staticQris, amount!, {
          invoice: opts.invoice,
          tref: opts.tref,
        });
    const info = parseQrisInfo(qrisString);

    let pngPath: string;
    if (opts.out) {
      pngPath = path.resolve(opts.out);
      fs.mkdirSync(path.dirname(pngPath), { recursive: true });
    } else {
      const outDir = "/tmp/antigravity";
      fs.mkdirSync(outDir, { recursive: true });
      pngPath = path.join(outDir, `gopay_qris_${Date.now()}.png`);
    }
    await QRCode.toFile(pngPath, qrisString, { width: 512, margin: 2 });

    const payload = {
      type: info.type,
      merchant_id: merchantId,
      merchant_name: merchantName,
      nmid: nmid ?? info.nmid ?? null,
      base_amount: baseAmount ?? null,
      amount: amount ?? null,
      unique_amount: uniqueApplied,
      invoice: info.invoice ?? null,
      tref: info.tref ?? null,
      terminal_label: info.terminalLabel ?? null,
      crc_valid: info.crcValid,
      qr_string: qrisString,
      qr_image: pngPath,
    };

    if (opts.json && !opts.watch) {
      printJSON(payload);
      return;
    }

    printHeader(isStatic ? "QRIS Statis" : "QRIS Dinamis");
    printKV("Merchant", merchantName);
    if (nmid || info.nmid) printKV("NMID", nmid || info.nmid);
    printKV("Tipe", isStatic ? "Statis (customer isi nominal)" : "Dinamis");
    if (uniqueApplied && baseAmount) printKV("Nominal Dasar", formatRupiah(baseAmount));
    if (amount) printKV(uniqueApplied ? "Nominal Unik" : "Jumlah", formatRupiah(amount));
    if (info.invoice) printKV("Invoice (62.01)", info.invoice);
    if (info.tref) printKV("Ref (62.50)", info.tref);
    if (info.terminalLabel) printKV("Terminal (62.07)", info.terminalLabel);
    printKV("CRC16 Valid", info.crcValid ? "Ya" : "Tidak");
    printKV("Gambar QR", pngPath);
    console.log();

    qrcodeTerminal.generate(qrisString, { small: true }, (qr) => {
      console.log(qr);
    });
    console.log(chalk.dim(`  QR String: ${qrisString}`));
    console.log();

    if (opts.watch && amount) {
      await watchPaymentForAmount(amount, merchantId, !!opts.json);
    }
  } catch (err: any) {
    const msg =
      err?.response?.data?.errors?.[0]?.message ??
      err?.response?.data?.error_messages?.[0] ??
      err?.response?.data?.status_message ??
      err?.response?.data?.message ??
      err.message;
    printError(`Gagal generate QRIS: ${msg}`);
    process.exit(1);
  }
}

async function watchMidtransTransaction(
  client: GobizClient,
  transactionId: string,
  orderId: string,
  asJson = false,
) {
  const spinner = asJson
    ? null
    : ora(`Menunggu pembayaran ${orderId} (status: pending, polling setiap 5 detik)...`).start();
  const terminal = new Set(["settlement", "capture", "cancel", "expire", "deny", "refund"]);
  let lastStatus = "pending";

  for (;;) {
    await new Promise((r) => setTimeout(r, 5000));
    try {
      const st = await client.getMidtransStatus(transactionId);
      const txStatus = String(st?.transaction_status || "").toLowerCase();
      if (txStatus && txStatus !== lastStatus) {
        lastStatus = txStatus;
        if (spinner) spinner.text = `Order ${orderId} — status: ${txStatus}`;
      }
      if (txStatus && terminal.has(txStatus)) {
        spinner?.stop();
        if (asJson) {
          printJSON(st);
        } else {
          printSuccess(`Status final ${orderId}: ${txStatus}`);
          if (st.transaction_id) printKV("Transaction ID", st.transaction_id);
          if (st.order_id) printKV("Order ID", st.order_id);
          if (st.gross_amount) printKV("Jumlah", formatRupiah(st.gross_amount));
          if (st.payment_type) printKV("Pembayaran", String(st.payment_type).toUpperCase());
          if (st.issuer) printKV("Penerbit", st.issuer);
          if (st.transaction_time) printKV("Waktu", st.transaction_time);
          console.log();
        }
        return;
      }
    } catch {
      // Lanjut polling bila terjadi error jaringan sementara
    }
  }
}

async function watchPaymentForAmount(amount: number, merchantId?: string, asJson = false) {
  const session = requireMerchantSession();
  const client = new GobizClient(session);
  const startTime = new Date(Date.now() - 10_000).toISOString();

  const spinner = asJson
    ? null
    : ora(`Menunggu pembayaran ${formatRupiah(amount)} (polling setiap 5 detik)...`).start();

  for (;;) {
    await new Promise((r) => setTimeout(r, 5000));
    try {
      const nowIso = new Date().toISOString();
      const res = await client.searchJournals({
        from: 0,
        size: 10,
        fromDateIso: startTime,
        toDateIso: nowIso,
        merchantId,
        paymentTypes: ["qris", "gopay"],
      });

      const match = (res.hits || []).find((h) => {
        const tx = h.metadata?.transaction;
        const gross = Number(tx?.gross_amount ?? 0);
        return (
          tx &&
          (gross === amount * 100 || gross === amount) &&
          ["settlement", "capture"].includes((tx.status || "").toLowerCase())
        );
      });

      if (match) {
        spinner?.stop();
        const tx = match.metadata!.transaction!;
        if (asJson) {
          printJSON(match);
        } else {
          const displayAmount =
            typeof tx.gross_amount === "number" ? tx.gross_amount / 100 : amount;
          printSuccess("Pembayaran diterima!");
          printKV("ID Transaksi", tx.id);
          printKV("Status", tx.status);
          printKV("Jumlah", formatRupiah(displayAmount));
          printKV("Pembayaran", tx.payment_type?.toUpperCase());
          printKV("Penerbit", match.metadata?.provider_metadata?.aspi?.issuer || "-");
          printKV("Waktu", tx.transaction_time);
          console.log();
        }
        return;
      }
    } catch {
      // Lanjut polling bila terjadi error jaringan sementara
    }
  }
}

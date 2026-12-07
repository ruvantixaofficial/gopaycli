import ora from "ora";
import chalk from "chalk";
import { GobizClient, JournalHit } from "../api/gobizClient.js";
import { requireMerchantSession } from "../utils/session.js";
import {
  formatRupiah,
  minorUnitsToRupiah,
  printError,
  printHeader,
  printJSON,
  printKV,
  printSuccess,
} from "../utils/format.js";

function getWibBoundary(type: "today" | "month"): Date {
  const d = new Date();
  const wibOffset = 7 * 60; // WIB is UTC+7
  const localOffset = d.getTimezoneOffset(); // in minutes
  const diff = (wibOffset + localOffset) * 60_000;
  const wibDate = new Date(d.getTime() + diff);
  if (type === "today") {
    wibDate.setHours(0, 0, 0, 0);
  } else {
    wibDate.setDate(1);
    wibDate.setHours(0, 0, 0, 0);
  }
  return new Date(wibDate.getTime() - diff);
}

function summarizeHit(h: JournalHit) {
  const tx = h.metadata?.transaction;
  const issuer = h.metadata?.provider_metadata?.aspi?.issuer;
  const hasShare = (h.transaction_share || []).length > 0;
  const netMinor = (h.transaction_share || []).reduce((acc, s) => acc + (s.metadata?.merchant_share ?? 0), 0);
  return {
    id: tx?.id || h.id || "-",
    order_id: tx?.order_id || "-",
    status: tx?.status || "-",
    payment_type: tx?.payment_type?.toUpperCase() || "-",
    issuer: issuer || "-",
    gross_amount: minorUnitsToRupiah(tx?.gross_amount ?? tx?.real_gross_amount ?? 0),
    net_amount: hasShare ? minorUnitsToRupiah(netMinor) : undefined,
    time: tx?.transaction_time || h.time || "-",
    source: h.metadata?.source || h.metadata?.gopay?.source || "-",
  };
}

function summarizeMidtransHit(h: any) {
  const src = h?._source ?? h;
  const tx = src?.transaction ?? src?.metadata?.transaction ?? src;
  const issuer = src?.provider_metadata?.aspi?.issuer ?? src?.metadata?.provider_metadata?.aspi?.issuer;
  return {
    id: tx?.id || tx?.transaction_id || h?.id || "-",
    order_id: tx?.order_id || "-",
    status: tx?.status || tx?.transaction_status || "-",
    payment_type: (tx?.payment_type ? String(tx.payment_type).toUpperCase() : "-"),
    issuer: issuer || "-",
    gross_amount: minorUnitsToRupiah(tx?.gross_amount ?? tx?.real_gross_amount ?? 0),
    net_amount: undefined as number | undefined,
    time: tx?.transaction_time || h?.time || "-",
    source: src?.source || src?.gopay?.source || "midtrans",
  };
}

export interface TxCommandOptions {
  json?: boolean;
  limit?: string;
  source?: string;
  today?: boolean;
  month?: boolean;
}

export async function cmdTx(
  daysArg: string | undefined,
  opts: TxCommandOptions,
) {
  const session = requireMerchantSession();
  const client = new GobizClient(session);
  const size = opts.limit ? Math.max(1, parseInt(opts.limit, 10) || 20) : 20;
  const source = (opts.source || "journals").toLowerCase();

  if (source !== "journals" && source !== "midtrans") {
    printError("Source tidak valid. Gunakan `--source journals` atau `--source midtrans`.");
    process.exit(1);
  }

  let fromDate: Date;
  let periodLabel: string;
  const argLower = (daysArg || "").toLowerCase().trim();

  if (opts.today || argLower === "today" || argLower === "hari-ini") {
    fromDate = getWibBoundary("today");
    periodLabel = "Hari Ini";
  } else if (opts.month || argLower === "month" || argLower === "bulan-ini") {
    fromDate = getWibBoundary("month");
    periodLabel = "Bulan Ini";
  } else {
    const days = daysArg ? Math.max(1, parseInt(daysArg, 10) || 7) : 7;
    fromDate = new Date(Date.now() - days * 86400_000);
    periodLabel = `${days} hari terakhir`;
  }

  const toDateIso = new Date().toISOString();
  const fromDateIso = fromDate.toISOString();

  const spinner = opts.json
    ? null
    : ora(
        `Mengambil riwayat transaksi (${source}) ${periodLabel}...`,
      ).start();
  try {
    if (source === "midtrans") {
      const res = await client.searchMidtransPayments({
        from: 0,
        size,
        fromDateIso,
        toDateIso,
        merchantId: session.merchantId,
      });
      spinner?.stop();

      const hits: any[] = res?.hits || [];
      const total = res?.total ?? hits.length;
      const summarized = hits.map(summarizeMidtransHit);

      if (opts.json) {
        printJSON({ source: "midtrans", period: periodLabel, total, transactions: summarized, raw: hits });
        return;
      }

      printHeader(`Riwayat Transaksi Midtrans (${periodLabel}, total: ${total})`);
      if (!hits.length) {
        console.log(chalk.dim("  Tidak ada transaksi."));
        console.log();
        return;
      }

      for (const s of summarized) {
        const statusColor =
          s.status === "settlement" || s.status === "capture"
            ? chalk.green(s.status)
            : s.status === "pending"
              ? chalk.yellow(s.status)
              : chalk.red(s.status);
        console.log(
          `  ${chalk.bold(s.order_id !== "-" ? s.order_id : s.id)}  ${statusColor.padEnd(18)}  ${chalk.cyan(formatRupiah(s.gross_amount).padEnd(14))}  ${s.payment_type}${s.issuer !== "-" ? ` (${s.issuer})` : ""}  ${chalk.dim(s.time)}`,
        );
      }
      console.log();
      return;
    }

    const res = await client.searchJournals({
      from: 0,
      size,
      fromDateIso,
      toDateIso,
      merchantId: session.merchantId,
    });
    spinner?.stop();

    const hits = res.hits || [];
    if (opts.json) {
      printJSON({ source: "journals", period: periodLabel, total: res.total ?? hits.length, transactions: hits.map(summarizeHit), raw: hits });
      return;
    }

    printHeader(`Riwayat Transaksi (${periodLabel}, total: ${res.total ?? hits.length})`);
    if (!hits.length) {
      console.log(chalk.dim("  Tidak ada transaksi."));
      console.log();
      return;
    }

    for (const h of hits) {
      const s = summarizeHit(h);
      const statusColor =
        s.status === "settlement" || s.status === "capture"
          ? chalk.green(s.status)
          : s.status === "pending"
            ? chalk.yellow(s.status)
            : chalk.red(s.status);
      console.log(
        `  ${chalk.bold(s.id)}  ${statusColor.padEnd(18)}  ${chalk.cyan(formatRupiah(s.gross_amount).padEnd(14))}  ${s.payment_type}${s.issuer !== "-" ? ` (${s.issuer})` : ""}  ${chalk.dim(s.time)}`,
      );
    }
    console.log();
  } catch (err: any) {
    spinner?.stop();
    printError(`Gagal mengambil transaksi: ${err?.response?.data?.errors?.[0]?.message ?? err?.response?.data?.message ?? err.message}`);
    process.exit(1);
  }
}

export async function cmdStatus(txId: string, opts: { json?: boolean }) {
  const session = requireMerchantSession();
  const client = new GobizClient(session);
  const spinner = opts.json ? null : ora(`Mengecek transaksi ${txId}...`).start();

  try {
    const hit = await client.getTransactionById(txId);
    if (hit) {
      spinner?.stop();
      if (opts.json) {
        printJSON(hit);
        return;
      }

      const s = summarizeHit(hit);
      printHeader("Status Transaksi");
      printKV("ID", s.id);
      printKV("Order ID", s.order_id);
      printKV("Status", s.status);
      printKV("Pembayaran", s.payment_type);
      printKV("Jumlah", formatRupiah(s.gross_amount));
      if (s.net_amount !== undefined) printKV("Net Merchant", formatRupiah(s.net_amount));
      if (s.issuer !== "-") printKV("Penerbit", s.issuer);
      printKV("Sumber", s.source);
      printKV("Waktu", s.time);
      console.log();
      return;
    }

    if (client.isMobileSession() || session.merchantId) {
      const st = await client.getMidtransStatus(txId);
      if (st && st.status_code !== "404" && (st.transaction_id || st.order_id || st.transaction_status)) {
        spinner?.stop();
        if (opts.json) {
          printJSON(st);
          return;
        }
        printHeader("Status Transaksi (Midtrans)");
        printKV("ID", st.transaction_id || "-");
        printKV("Order ID", st.order_id || txId);
        printKV("Status", st.transaction_status || st.status_message || "-");
        printKV("Pembayaran", st.payment_type ? String(st.payment_type).toUpperCase() : "-");
        if (st.gross_amount) printKV("Jumlah", formatRupiah(st.gross_amount));
        if (st.issuer) printKV("Penerbit", st.issuer);
        if (st.transaction_time) printKV("Waktu", st.transaction_time);
        console.log();
        return;
      }
    }

    spinner?.stop();
    printError(`Transaksi ${txId} tidak ditemukan.`);
    process.exit(1);
  } catch (err: any) {
    spinner?.stop();
    printError(`Gagal cek status: ${err?.response?.data?.errors?.[0]?.message ?? err?.response?.data?.message ?? err.message}`);
    process.exit(1);
  }
}

export async function cmdMonitor(txId: string, opts: { json?: boolean; interval?: string }) {
  const session = requireMerchantSession();
  const client = new GobizClient(session);
  const intervalMs = Math.max(2000, (parseInt(opts.interval || "5", 10) || 5) * 1000);
  const terminalStatuses = new Set(["settlement", "capture", "cancel", "expire", "deny", "refund"]);

  const spinner = opts.json ? null : ora(`Memantau transaksi ${txId}...`).start();
  let lastStatus = "";

  for (;;) {
    try {
      const hit = await client.getTransactionById(txId);
      if (hit) {
        const s = summarizeHit(hit);
        const st = s.status.toLowerCase();
        if (st !== lastStatus) {
          lastStatus = st;
          if (spinner) spinner.text = `Transaksi ${txId} — status: ${s.status}`;
        }
        if (terminalStatuses.has(st)) {
          spinner?.stop();
          if (opts.json) {
            printJSON(hit);
          } else {
            printSuccess(`Status final: ${s.status}`);
            printKV("ID", s.id);
            printKV("Jumlah", formatRupiah(s.gross_amount));
            printKV("Pembayaran", s.payment_type);
            if (s.issuer !== "-") printKV("Penerbit", s.issuer);
            printKV("Waktu", s.time);
            console.log();
          }
          return;
        }
      } else if (client.isMobileSession() || session.merchantId) {
        const mt = await client.getMidtransStatus(txId);
        if (mt && mt.status_code !== "404" && mt.transaction_status) {
          const st = String(mt.transaction_status).toLowerCase();
          if (st !== lastStatus) {
            lastStatus = st;
            if (spinner) spinner.text = `Transaksi ${txId} — status: ${mt.transaction_status}`;
          }
          if (terminalStatuses.has(st)) {
            spinner?.stop();
            if (opts.json) {
              printJSON(mt);
            } else {
              printSuccess(`Status final: ${mt.transaction_status}`);
              if (mt.transaction_id) printKV("ID", mt.transaction_id);
              if (mt.order_id) printKV("Order ID", mt.order_id);
              if (mt.gross_amount) printKV("Jumlah", formatRupiah(mt.gross_amount));
              if (mt.payment_type) printKV("Pembayaran", String(mt.payment_type).toUpperCase());
              if (mt.transaction_time) printKV("Waktu", mt.transaction_time);
              console.log();
            }
            return;
          }
        }
      }
    } catch {
      // Abaikan error sementara saat polling
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

export async function cmdSummary(periodArg: string | undefined, opts: { json?: boolean }) {
  const session = requireMerchantSession();
  const client = new GobizClient(session);

  let fromDate: Date;
  let periodLabel: string;
  const now = new Date();
  const argLower = (periodArg || "").toLowerCase().trim();

  if (argLower === "today" || argLower === "hari-ini" || argLower === "1") {
    fromDate = getWibBoundary("today");
    periodLabel = "Hari Ini";
  } else if (argLower === "month" || argLower === "bulan-ini") {
    fromDate = getWibBoundary("month");
    periodLabel = "Bulan Ini";
  } else {
    const days = Math.max(1, parseInt(argLower || "7", 10) || 7);
    fromDate = new Date(Date.now() - days * 86400_000);
    periodLabel = `${days} hari terakhir`;
  }

  const toDateIso = now.toISOString();
  const fromDateIso = fromDate.toISOString();
  const spinner = opts.json ? null : ora(`Mengambil ringkasan penjualan ${periodLabel}...`).start();

  try {
    let analytics: any = null;
    try {
      analytics = await client.getAnalyticsSummary({
        startTime: fromDateIso,
        endTime: toDateIso,
        merchantId: session.merchantId,
      });
    } catch {
      // Abaikan bila endpoint analytics tidak merespon
    }

    const aggRes = await client.getAggregatedSummary(fromDateIso, toDateIso, session.merchantId);
    spinner?.stop();

    if (opts.json) {
      printJSON({
        period: periodLabel,
        from: fromDateIso,
        to: toDateIso,
        merchant_id: session.merchantId,
        merchant_name: session.merchantName,
        analytics: analytics?.transactions || null,
        aggregated: aggRes,
      });
      return;
    }

    printHeader(`Ringkasan Penjualan (${periodLabel})`);
    printKV("Outlet", `${session.merchantName || "-"} (${session.merchantId})`);
    printKV("Periode", `${fromDateIso.slice(0, 10)} s/d ${toDateIso.slice(0, 10)}`);

    if (analytics?.transactions) {
      const tx = analytics.transactions;
      const qrisGross = minorUnitsToRupiah(tx.qris_gross_amount);
      const allGross = minorUnitsToRupiah(tx.all_gross_amount);
      printKV("Total Transaksi Sukses", `${tx.all_txn_count} tx`);
      printKV("Total Omzet Penjualan", chalk.bold(formatRupiah(allGross)));
      if (tx.qris_txn_count > 0) {
        printKV("Transaksi QRIS", `${tx.qris_txn_count} tx — ${chalk.cyan(formatRupiah(qrisGross))}`);
      }
    }

    const buckets = aggRes?.aggregations?.by_merchant?.buckets || [];
    if (buckets.length > 0 && !analytics?.transactions) {
      for (const b of buckets) {
        printKV(`Outlet (${b.key})`, `${b.doc_count} tx — ${formatRupiah(minorUnitsToRupiah(b.total?.value ?? 0))}`);
      }
    } else if (!buckets.length && !analytics?.transactions?.all_txn_count) {
      console.log(chalk.dim("  Belum ada data penjualan pada periode ini."));
    }
    console.log();
  } catch (err: any) {
    spinner?.stop();
    printError(`Gagal mengambil ringkasan: ${err?.response?.data?.errors?.[0]?.message ?? err.message}`);
    process.exit(1);
  }
}

export async function cmdCancel(txId: string, opts: { json?: boolean }) {
  const session = requireMerchantSession();
  const client = new GobizClient(session);
  if (!client.isMobileSession() && !session.merchantId) {
    printError("Perintah `cancel` memerlukan sesi GoBiz Mobile atau merchantId aktif.");
    process.exit(1);
  }

  const spinner = opts.json ? null : ora(`Membatalkan transaksi ${txId}...`).start();
  try {
    const res = await client.cancelMidtransTransaction(txId);
    spinner?.stop();
    if (opts.json) {
      printJSON(res);
      return;
    }
    if (String(res?.status_code) !== "200") {
      printError(res?.status_message || `Gagal membatalkan transaksi (${res?.status_code || "unknown"})`);
      process.exit(1);
    }
    printSuccess(res?.status_message || `Transaksi ${txId} dibatalkan.`);
    if (res.transaction_id) printKV("Transaction ID", res.transaction_id);
    if (res.order_id) printKV("Order ID", res.order_id);
    if (res.transaction_status) printKV("Status", res.transaction_status);
    console.log();
  } catch (err: any) {
    spinner?.stop();
    printError(`Gagal membatalkan transaksi: ${err?.response?.data?.status_message ?? err?.response?.data?.message ?? err.message}`);
    process.exit(1);
  }
}

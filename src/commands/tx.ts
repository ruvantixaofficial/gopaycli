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

const WIB_OFFSET_MS = 7 * 60 * 60_000;

interface PeriodRange {
  from: Date;
  to: Date;
  label: string;
}

/** Bagian kalender WIB (UTC+7) dari sebuah Date. */
function wibParts(d: Date) {
  const wib = new Date(d.getTime() + WIB_OFFSET_MS);
  return {
    year: wib.getUTCFullYear(),
    month: wib.getUTCMonth(),
    day: wib.getUTCDate(),
    weekday: wib.getUTCDay(),
  };
}

/** Date untuk tengah malam WIB pada tanggal tertentu. */
function wibMidnight(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month, day) - WIB_OFFSET_MS);
}

function getWibBoundary(type: "today" | "month"): Date {
  const now = wibParts(new Date());
  return type === "today"
    ? wibMidnight(now.year, now.month, now.day)
    : wibMidnight(now.year, now.month, 1);
}

/** Tanggal `yyyy-MM-dd` dalam WIB. */
function formatWibDate(d: Date): string {
  const p = wibParts(d);
  return `${p.year}-${String(p.month + 1).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

const WIB_MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

/** Waktu `dd MMM yyyy HH:mm:ss` dalam WIB, seperti tampilan aplikasi. */
function formatWibDateTime(value: string | Date): string {
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return typeof value === "string" ? value : "-";
  const wib = new Date(d.getTime() + WIB_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(wib.getUTCDate())} ${WIB_MONTHS[wib.getUTCMonth()]} ${wib.getUTCFullYear()} ${pad(wib.getUTCHours())}:${pad(wib.getUTCMinutes())}:${pad(wib.getUTCSeconds())}`;
}

/**
 * Rentang waktu untuk `tx`/`summary`.
 *
 * `/journals/search` tidak punya parameter periode di server: aplikasi
 * GoFood Merchant mengirim `time_range` berisi `gte`/`lt`. Rentang di bawah
 * mengikuti pilihan tanggal aplikasi (hari ini, kemarin, minggu/bulan ini
 * dan sebelumnya) dan menerima durasi bebas seperti `1h`, `7h`, `30h`,
 * `7d`, `30d`, atau `2w`.
 */
function resolvePeriod(
  arg: string | undefined,
  opts: { today?: boolean; month?: boolean } = {},
): PeriodRange {
  const now = new Date();
  const wib = wibParts(now);
  const argLower = (arg || "").toLowerCase().trim();
  const since = (ms: number, label: string): PeriodRange => ({
    from: new Date(now.getTime() - ms),
    to: now,
    label,
  });

  if (opts.today || argLower === "today" || argLower === "hari-ini") {
    return { from: getWibBoundary("today"), to: now, label: "Hari Ini" };
  }
  if (argLower === "yesterday" || argLower === "kemarin") {
    const todayStart = getWibBoundary("today");
    return {
      from: new Date(todayStart.getTime() - 86400_000),
      to: todayStart,
      label: "Kemarin",
    };
  }
  if (argLower === "this-week" || argLower === "minggu-ini") {
    // Senin sebagai awal minggu, sama seperti DateConfig THIS_WEEK di APK.
    const daysSinceMonday = (wib.weekday + 6) % 7;
    return {
      from: wibMidnight(wib.year, wib.month, wib.day - daysSinceMonday),
      to: now,
      label: "Minggu Ini",
    };
  }
  if (argLower === "last-week" || argLower === "minggu-lalu") {
    const daysSinceMonday = (wib.weekday + 6) % 7;
    const thisMonday = wibMidnight(wib.year, wib.month, wib.day - daysSinceMonday);
    return {
      from: new Date(thisMonday.getTime() - 7 * 86400_000),
      to: thisMonday,
      label: "Minggu Lalu",
    };
  }
  if (opts.month || argLower === "month" || argLower === "bulan-ini") {
    return { from: getWibBoundary("month"), to: now, label: "Bulan Ini" };
  }
  if (argLower === "last-month" || argLower === "bulan-lalu") {
    const thisMonth = wibMidnight(wib.year, wib.month, 1);
    return {
      from: wibMidnight(wib.year, wib.month - 1, 1),
      to: thisMonth,
      label: "Bulan Lalu",
    };
  }

  const hours = argLower.match(/^(\d+)\s*(?:h|hour|hours|jam)$/);
  if (hours) {
    const n = Math.max(1, parseInt(hours[1], 10));
    return since(n * 3600_000, `${n} jam terakhir`);
  }

  const weeks = argLower.match(/^(\d+)\s*(?:w|week|weeks|minggu)$/);
  if (weeks) {
    const n = Math.max(1, parseInt(weeks[1], 10));
    return since(n * 7 * 86400_000, `${n} minggu terakhir`);
  }

  const days = argLower.match(/^(\d+)\s*(?:d|day|days|hari)?$/);
  const n = days ? Math.max(1, parseInt(days[1], 10)) : 7;
  return since(n * 86400_000, `${n} hari terakhir`);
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

  const period = resolvePeriod(daysArg, { today: opts.today, month: opts.month });
  const fromDate = period.from;
  const toDate = period.to;
  const periodLabel = period.label;

  const toDateIso = toDate.toISOString();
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
          `  ${chalk.bold(s.order_id !== "-" ? s.order_id : s.id)}  ${statusColor.padEnd(18)}  ${chalk.cyan(formatRupiah(s.gross_amount).padEnd(14))}  ${s.payment_type}${s.issuer !== "-" ? ` (${s.issuer})` : ""}  ${chalk.dim(formatWibDateTime(s.time))}`,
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
        `  ${chalk.bold(s.id)}  ${statusColor.padEnd(18)}  ${chalk.cyan(formatRupiah(s.gross_amount).padEnd(14))}  ${s.payment_type}${s.issuer !== "-" ? ` (${s.issuer})` : ""}  ${chalk.dim(formatWibDateTime(s.time))}`,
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

  const normalised = (periodArg || "").toLowerCase().trim();
  // `summary 1` secara historis berarti hari ini; pertahankan perilaku itu.
  const period = resolvePeriod(
    normalised === "1" ? "today" : periodArg,
  );
  const fromDate = period.from;
  const toDate = period.to;
  const periodLabel = period.label;

  const toDateIso = toDate.toISOString();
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
    printKV("Periode", `${formatWibDate(fromDate)} s/d ${formatWibDate(toDate)} (WIB)`);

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

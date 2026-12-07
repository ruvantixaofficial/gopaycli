import ora from "ora";
import chalk from "chalk";
import { GobizClient } from "../api/gobizClient.js";
import { requireMerchantSession } from "../utils/session.js";
import { formatRupiah, minorUnitsToRupiah, printError, printHeader, printJSON, printKV } from "../utils/format.js";

export interface PayoutOptions {
  json?: boolean;
  history?: boolean;
  page?: string;
  limit?: string;
}

export async function cmdPayout(opts: PayoutOptions) {
  const session = requireMerchantSession();
  const client = new GobizClient(session);

  const page = opts.page ? Math.max(1, parseInt(opts.page, 10) || 1) : 1;
  const limit = opts.limit ? Math.max(1, parseInt(opts.limit, 10) || 10) : (opts.history ? 20 : 5);

  const spinner = opts.json ? null : ora("Mengambil data penarikan saldo QRIS...").start();

  try {
    const [payableRes, historyRes] = await Promise.all([
      client.getPayableDetail(session.merchantId),
      client.getPayoutHistory(page, limit),
    ]);
    spinner?.stop();

    const p = payableRes.payable_detail;
    const rawPayable = parseFloat(p.payable || "0");
    const rawMdr = parseFloat(p.total_mdr || "0");
    const rawNet = parseFloat(p.net_amount || "0");
    const rawTotalSettlement = parseFloat(p.total_settlement || "0");

    const payableAmount = minorUnitsToRupiah(rawPayable);
    const mdrAmount = minorUnitsToRupiah(rawMdr);
    const netAmount = minorUnitsToRupiah(rawNet);
    const totalSettlementAmount = minorUnitsToRupiah(rawTotalSettlement);

    const payouts = historyRes.payouts || [];

    if (opts.json) {
      printJSON({
        merchant_id: session.merchantId,
        merchant_name: session.merchantName,
        payable_detail: {
          raw_payable: rawPayable,
          payable_rupiah: payableAmount,
          raw_total_mdr: rawMdr,
          mdr_rupiah: mdrAmount,
          raw_net_amount: rawNet,
          net_amount_rupiah: netAmount,
          raw_total_settlement: rawTotalSettlement,
          total_settlement_rupiah: totalSettlementAmount,
          cutoff_date: p.cutoff_date,
          cutoff_days: p.cutoff_days,
          adjustments: p.adjustments,
        },
        history: payouts.map((h) => ({
          payout_id: h.payout_id,
          amount_rupiah: minorUnitsToRupiah(parseFloat(h.net_amount || h.gross_amount || "0")),
          status: h.status,
          created_at: h.created_at,
          paid_at: h.paid_at,
          bank_name: h.bank_name,
          account_no: h.account_no,
          account_name: h.account_name,
          iris_reference_no: h.iris_reference_no,
          source: h.source,
        })),
        pagination: {
          current_page: historyRes.current_page,
          per: historyRes.per,
          next_page: historyRes.next_page,
        },
      });
      return;
    }

    if (!opts.history) {
      printHeader("Saldo Penjualan QRIS (Siap Tarik)");
      printKV("Outlet", `${session.merchantName || "-"} (${session.merchantId})`);
      printKV("Total Penjualan", formatRupiah(totalSettlementAmount || payableAmount));
      printKV("Potongan MDR", formatRupiah(mdrAmount));
      printKV("Saldo Bersih Siap Cair", chalk.green.bold(formatRupiah(netAmount)));
      if (p.cutoff_date) printKV("Cutoff Date", p.cutoff_date);
      console.log();
    }

    const title = opts.history
      ? `Riwayat Penarikan Saldo QRIS (Halaman ${historyRes.current_page})`
      : `Riwayat Penarikan Terakhir (${payouts.length})`;
    printHeader(title);

    if (!payouts.length) {
      console.log(chalk.dim("  Belum ada riwayat penarikan dana."));
      console.log();
      return;
    }

    for (const h of payouts) {
      const amt = minorUnitsToRupiah(parseFloat(h.net_amount || h.gross_amount || "0"));
      const isPaid = h.status.toLowerCase() === "paid";
      const statusBadge = isPaid ? chalk.green(`[${h.status.toUpperCase()}]`) : chalk.yellow(`[${h.status.toUpperCase()}]`);
      const dateStr = h.paid_at || h.created_at || "-";

      console.log(`  ${statusBadge} ${chalk.bold(formatRupiah(amt))} — ${chalk.dim(dateStr)}`);
      printKV("    ID Payout", h.payout_id);
      printKV("    Rekening Tujuan", `${h.bank_name} ${h.account_no} a.n. ${h.account_name}`);
      if (h.iris_reference_no) printKV("    Ref Transfer", h.iris_reference_no);
      console.log();
    }
  } catch (err: any) {
    spinner?.stop();
    printError(`Gagal mengambil data payout: ${err?.response?.data?.errors?.[0]?.message ?? err?.response?.data?.message ?? err.message}`);
    process.exit(1);
  }
}

import ora from "ora";
import { GopayClient } from "../api/client.js";
import { requireSession } from "../utils/session.js";
import { printHeader, printKV, printJSON, printError, formatRupiah } from "../utils/format.js";

export async function cmdBalance(asJson: boolean) {
  const session = requireSession();
  const client = new GopayClient(session, session.env);
  const spinner = asJson ? null : ora("Mengambil saldo...").start();

  try {
    const [balance, payments] = await Promise.all([
      client.walletBalance(),
      client.paymentBalances(),
    ]);
    spinner?.stop();

    if (asJson) {
      printJSON({ balance, payments });
      return;
    }

    printHeader("Saldo GoPay");
    printKV("GoPay Balance", balance.balance.text);
    if (balance.secondary_balances?.length) {
      for (const sb of balance.secondary_balances) {
        printKV("Secondary", sb.text);
      }
    }
    printKV("Visibility", balance.balance_visibility);

    if (payments && payments.length) {
      console.log();
      console.log("  Rincian payment options:");
      for (const p of payments) {
        printKV(`  ${p.type}`, p.balance.display_value || formatRupiah(p.balance.value));
      }
    }
    console.log();
  } catch (err: any) {
    spinner?.stop();
    printError(`Gagal mengambil saldo: ${err?.response?.data?.errors?.[0]?.message ?? err.message}`);
    process.exit(1);
  }
}

export async function cmdProfile(asJson: boolean) {
  const session = requireSession();
  const client = new GopayClient(session, session.env);
  const spinner = asJson ? null : ora("Mengambil profil...").start();

  try {
    const [profile, kyc] = await Promise.all([
      client.userProfile(),
      client.kycStatus(),
    ]);
    spinner?.stop();

    if (asJson) {
      printJSON({ profile, kyc });
      return;
    }

    printHeader("Profil");
    printKV("QR ID", profile.qr_id);
    printKV("PIN setup", profile.is_pin_setup ? "Ya" : "Tidak");
    printKV("Blocked", profile.blocked ? "Ya" : "Tidak");
    printKV("KYC status", kyc.status);
    printKV("KYC tipe", kyc.kyc_sub_type);
    console.log();
  } catch (err: any) {
    spinner?.stop();
    printError(`Gagal mengambil profil: ${err?.response?.data?.errors?.[0]?.message ?? err.message}`);
    process.exit(1);
  }
}

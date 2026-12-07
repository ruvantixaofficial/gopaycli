import ora from "ora";
import { GopayClient } from "../api/client.js";
import { requireSession } from "../utils/session.js";
import { printHeader, printKV, printJSON, printError } from "../utils/format.js";

export async function cmdValidateBank(bankCode: string, accountNumber: string, asJson: boolean) {
  const session = requireSession();
  const client = new GopayClient(session, session.env);
  const spinner = asJson ? null : ora(`Validasi rekening ${bankCode} ${accountNumber}...`).start();

  try {
    const result = await client.validateBankAccount(bankCode, accountNumber);
    spinner?.stop();

    if (asJson) {
      printJSON(result);
      return;
    }

    printHeader("Validasi Rekening");
    printKV("Nama", result.display_account_name || result.account_name);
    printKV("No. Rekening", result.account_number);
    printKV("Bank", result.bank_name);
    printKV("Kode Bank", result.bank_code);
    printKV("Tipe", result.account_type);
    console.log();
  } catch (err: any) {
    spinner?.stop();
    const msg = err?.response?.data?.errors?.[0]?.message ?? err.message;
    printError(`Gagal validasi: ${msg}`);
    process.exit(1);
  }
}

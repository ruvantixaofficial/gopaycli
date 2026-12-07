import inquirer from "inquirer";
import ora from "ora";
import chalk from "chalk";
import crypto from "crypto";
import { GobizClient, MerchantHit, MobileAccount, normalizePhone, TokenResponse } from "../api/gobizClient.js";
import { GOBIZ_MOBILE_APP_VERSION, GOBIZ_MOBILE_CLIENT_ID } from "../api/gobizConstants.js";
import {
  clearMerchantSession,
  GobizClientType,
  loadMerchantSession,
  MerchantSession,
  requireMerchantSession,
  saveMerchantSession,
} from "../utils/session.js";
import { printError, printHeader, printJSON, printKV, printSuccess, printWarn } from "../utils/format.js";

function extractQrisFromMerchant(m?: MerchantHit) {
  if (!m) return {};
  const qrisPop =
    m.pops?.find((p) => p.gopay?.status === "active" && p.gopay?.aspi_qr_string) ||
    m.pops?.find((p) => p.gopay?.aspi_qr_string);
  return {
    merchantId: m.id,
    merchantName: m.outlet_name || m.merchant_name || m.id,
    nmid: m.aspi?.nmid,
    staticQris: qrisPop?.gopay?.aspi_qr_string || undefined,
    receiverId: qrisPop?.gopay?.gopay_receiver_id || undefined,
    midtransServerKey: m.server_key || undefined,
    midtransClientKey: m.client_key || undefined,
  };
}

async function finalizeMerchantLogin(
  tokens: TokenResponse,
  uniqueId: string,
  contact: { phone?: string; email?: string; accountId?: string; fullname?: string },
  clientId: GobizClientType = GOBIZ_MOBILE_CLIENT_ID,
) {
  const session: MerchantSession = {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    uniqueId,
    clientId,
    appVersion: GOBIZ_MOBILE_APP_VERSION,
    userId: contact.accountId,
    phone: contact.phone,
    email: contact.email,
    savedAt: new Date().toISOString(),
  };

  const client = new GobizClient(session);
  const spinner = ora("Mengambil data merchant & QRIS statis...").start();
  try {
    const [meRes, searchRes] = await Promise.allSettled([
      client.getUserMe(),
      client.searchMerchants(0, 20),
    ]);

    if (meRes.status === "fulfilled" && meRes.value?.user) {
      session.userId = String(meRes.value.user.id ?? "");
      session.email = session.email || meRes.value.user.email;
      session.phone = session.phone || meRes.value.user.phone;
      session.merchantId = meRes.value.user.merchant_id;
    }

    if (searchRes.status === "fulfilled" && searchRes.value?.hits?.length) {
      const hits = searchRes.value.hits;
      let chosen = hits.find((h) => h.id === session.merchantId) || hits[0];
      if (hits.length > 1) {
        spinner.stop();
        const { selectedId } = await inquirer.prompt([
          {
            type: "list",
            name: "selectedId",
            message: "Pilih outlet merchant:",
            choices: hits.map((h) => ({
              name: `${h.outlet_name || h.merchant_name} (${h.id})${h.aspi?.nmid ? ` — NMID: ${h.aspi.nmid}` : ""}`,
              value: h.id,
            })),
          },
        ]);
        chosen = hits.find((h) => h.id === selectedId) || chosen;
      }
      Object.assign(session, extractQrisFromMerchant(chosen));
    }
    spinner.stop();
  } catch {
    spinner.stop();
    printWarn("Login berhasil, namun gagal auto-fetch outlet. Anda bisa jalankan `gopaycli outlets`.");
  }

  saveMerchantSession(session);
  printSuccess("Login merchant berhasil! Sesi disimpan di ~/.gopaycli/merchant-session.json");
  if (session.merchantName) printKV("Outlet", `${session.merchantName} (${session.merchantId})`);
  if (session.nmid) printKV("NMID", session.nmid);
  if (session.staticQris) printKV("QRIS Statis", "Tersedia ✓");
  console.log();
}

export async function cmdMerchantLogin() {
  printHeader("GoBiz Merchant — Login");

  const existing = loadMerchantSession();
  if (existing) {
    const { overwrite } = await inquirer.prompt([
      {
        type: "confirm",
        name: "overwrite",
        message: `Sudah ada sesi aktif (${existing.merchantName || existing.merchantId || "merchant"}). Login ulang?`,
        default: false,
      },
    ]);
    if (!overwrite) return;
  }

  const uniqueId = crypto.randomUUID();
  const client = new GobizClient({
    accessToken: "",
    uniqueId,
    clientId: GOBIZ_MOBILE_CLIENT_ID,
    appVersion: GOBIZ_MOBILE_APP_VERSION,
    savedAt: new Date().toISOString(),
  });

  try {
    const { idType } = await inquirer.prompt([
      {
        type: "list",
        name: "idType",
        message: "Login GoBiz menggunakan:",
        choices: [
          { name: "Email terdaftar", value: "email" },
          { name: "Nomor HP terdaftar", value: "phone" },
        ],
      },
    ]);

    let email: string | undefined;
    let phone: string | undefined;
    if (idType === "email") {
      const ans = await inquirer.prompt([
        {
          type: "input",
          name: "email",
          message: "Email terdaftar:",
          validate: (v: string) => v.includes("@") || "Email tidak valid",
        },
      ]);
      email = ans.email.trim();
    } else {
      const ans = await inquirer.prompt([
        {
          type: "input",
          name: "phone",
          message: "Nomor HP terdaftar (cth: 0858... atau 858...):",
          validate: (v: string) => normalizePhone(v).length >= 8 || "Nomor HP tidak valid",
        },
      ]);
      phone = normalizePhone(ans.phone);
    }

    const methodSpin = ora("Mengambil metode login GoBiz...").start();
    const { verificationId, methods } = await client.mobileLoginMethods({ email, phone });
    methodSpin.stop();

    const otpChoices = (["otp_email", "otp_wa", "otp_sms"] as const).filter((m) => methods.includes(m));
    if (!otpChoices.length) {
      throw new Error(`Tidak ada metode OTP yang tersedia (server: ${methods.join(", ")})`);
    }

    const { m1 } = await inquirer.prompt([
      {
        type: "list",
        name: "m1",
        message: "Pilih metode OTP 1FA:",
        choices: otpChoices.map((m) => ({
          name: m === "otp_email" ? "Email OTP (6 digit)" : m === "otp_wa" ? "WhatsApp OTP (4 digit)" : "SMS OTP (4 digit)",
          value: m,
        })),
      },
    ]);

    const initSpin = ora("Mengirim OTP 1FA...").start();
    const init1 = await client.mobileInitiateOtp({
      flow: "login_1fa",
      verificationId,
      verificationMethod: m1,
      email,
      phone,
    });
    initSpin.succeed(`OTP 1FA terkirim${init1.maskedTarget ? ` ke ${init1.maskedTarget}` : ""}`);

    const { otp1 } = await inquirer.prompt([
      {
        type: "input",
        name: "otp1",
        message: `Masukkan kode OTP 1FA (${init1.otpLength} digit):`,
        validate: (v: string) => v.trim().length >= 4 || "Kode OTP tidak valid",
      },
    ]);

    const ver1Spin = ora("Memverifikasi OTP 1FA...").start();
    const vtoken1 = await client.mobileVerifyOtp({
      flow: "login_1fa",
      verificationId,
      verificationMethod: m1,
      otp: otp1,
      otpToken: init1.otpToken,
    });
    ver1Spin.succeed("OTP 1FA berhasil diverifikasi");

    const accSpin = ora("Mengambil daftar akun GoBiz...").start();
    const { accounts, oneFaToken } = await client.mobileAccountList({
      verificationToken: vtoken1,
    });
    accSpin.stop();

    let selectedAccount: MobileAccount;
    if (accounts.length === 1) {
      selectedAccount = accounts[0];
      const accDesc =
        selectedAccount.fullname ||
        selectedAccount.email ||
        selectedAccount.phone_number ||
        selectedAccount.account_id;
      printSuccess(`Akun GoBiz: ${accDesc}`);
    } else {
      const { accountId } = await inquirer.prompt([
        {
          type: "list",
          name: "accountId",
          message: "Pilih akun GoBiz:",
          choices: accounts.map((acc) => ({
            name: `${acc.fullname || "Akun"} (${[acc.email, acc.phone_number, acc.account_id].filter(Boolean).join(" • ")})`,
            value: acc.account_id,
          })),
        },
      ]);
      selectedAccount = accounts.find((a) => a.account_id === accountId) || accounts[0];
    }

    const ex1Spin = ora("Menghubungkan akun GoBiz...").start();
    const ex1 = await client.mobileExchangeToken({
      grantType: "cvs",
      accountId: selectedAccount.account_id,
      token: oneFaToken,
    });
    ex1Spin.stop();

    let finalTokens = ex1.tokens;
    if (ex1.status === "need_2fa" && ex1.twoFa) {
      const twoFaChoices = (["otp_wa", "otp_sms", "otp_email"] as const).filter((m) =>
        ex1.twoFa!.methods.includes(m),
      );
      if (!twoFaChoices.length) {
        throw new Error(
          `2FA diperlukan namun tidak ada metode OTP tersedia (${ex1.twoFa.methods.join(", ")})`,
        );
      }
      const { m2 } = await inquirer.prompt([
        {
          type: "list",
          name: "m2",
          message: "Server meminta verifikasi 2FA. Pilih metode OTP 2FA:",
          choices: twoFaChoices.map((m) => ({
            name:
              m === "otp_wa"
                ? "WhatsApp OTP (4 digit)"
                : m === "otp_sms"
                  ? "SMS OTP (4 digit)"
                  : "Email OTP (6 digit)",
            value: m,
          })),
        },
      ]);

      const twoFaPhone = ex1.twoFa.phoneNumber || phone;
      const init2Spin = ora("Mengirim OTP 2FA...").start();
      const init2 = await client.mobileInitiateOtp({
        flow: "login_2fa",
        verificationId: ex1.twoFa.verificationId,
        verificationMethod: m2,
        email,
        phone: twoFaPhone,
      });
      init2Spin.succeed(`OTP 2FA terkirim${init2.maskedTarget ? ` ke ${init2.maskedTarget}` : ""}`);

      const { otp2 } = await inquirer.prompt([
        {
          type: "input",
          name: "otp2",
          message: `Masukkan kode OTP 2FA (${init2.otpLength} digit):`,
          validate: (v: string) => v.trim().length >= 4 || "Kode OTP tidak valid",
        },
      ]);

      const ver2Spin = ora("Memverifikasi OTP 2FA...").start();
      const vtoken2 = await client.mobileVerifyOtp({
        flow: "login_2fa",
        verificationId: ex1.twoFa.verificationId,
        verificationMethod: m2,
        otp: otp2,
        otpToken: init2.otpToken,
      });
      ver2Spin.succeed("OTP 2FA berhasil diverifikasi");

      const ex2Spin = ora("Menukar token 2FA...").start();
      const ex2 = await client.mobileExchangeToken({
        grantType: "challenge",
        accountId: selectedAccount.account_id,
        token: ex1.twoFa.twoFaToken,
        verificationToken: vtoken2,
      });
      ex2Spin.stop();
      finalTokens = ex2.tokens;
    }

    if (!finalTokens?.access_token) {
      throw new Error("Token akses GoBiz tidak diterima");
    }
    await finalizeMerchantLogin(
      finalTokens,
      uniqueId,
      {
        email: selectedAccount.email || email,
        phone: selectedAccount.phone_number || (phone ? `+62${phone}` : undefined),
        accountId: selectedAccount.account_id,
        fullname: selectedAccount.fullname,
      },
      GOBIZ_MOBILE_CLIENT_ID,
    );
  } catch (err: any) {
    const apiErr =
      err?.response?.data?.errors?.[0]?.message ||
      err?.response?.data?.message ||
      err?.message;
    printError(`Login gagal: ${apiErr}`);
    if (err?.response?.status) {
      console.log(chalk.dim(`  HTTP ${err.response.status} — cek apakah nomor/email terdaftar atau versi X-AppVersion perlu update.`));
    }
    process.exit(1);
  }
}

export async function cmdMerchantLogout() {
  const s = loadMerchantSession();
  if (s) {
    try {
      const client = new GobizClient(s);
      await client.logout();
    } catch {
      // Abaikan jika token sudah expired; tetap hapus lokal
    }
  }
  clearMerchantSession();
  printSuccess("Sesi merchant dihapus.");
}

export function cmdMerchantConfig(asJson: boolean) {
  const s = loadMerchantSession();
  if (!s) {
    if (asJson) {
      printJSON({ error: "Belum login merchant. Jalankan: gopaycli login" });
      return;
    }
    printError("Belum login merchant. Jalankan: gopaycli login");
    return;
  }
  if (asJson) {
    const safe = {
      ...s,
      accessToken: "***REDACTED***",
      refreshToken: s.refreshToken ? "***SET***" : undefined,
    };
    printJSON(safe);
    return;
  }
  printHeader("Konfigurasi Merchant");
  printKV("Outlet", s.merchantName);
  printKV("Merchant ID", s.merchantId);
  printKV("Client", s.clientId || GOBIZ_MOBILE_CLIENT_ID);
  printKV("NMID", s.nmid);
  printKV("Phone", s.phone);
  printKV("Email", s.email);
  printKV("AppVersion", s.appVersion);
  printKV("QRIS Statis", s.staticQris ? `${s.staticQris.slice(0, 32)}...` : "(belum diambil)");
  printKV("Access Token", `...${s.accessToken.slice(-12)}`);
  printKV("Refresh Token", s.refreshToken ? "SET" : "(tidak ada)");
  printKV("Saved at", s.savedAt);
  console.log();
}

export async function cmdOutlets(asJson: boolean) {
  const session = requireMerchantSession();
  const client = new GobizClient(session);
  const spinner = asJson ? null : ora("Mengambil daftar outlet...").start();

  try {
    const res = await client.searchMerchants(0, 50);
    spinner?.stop();
    const hits = res.hits || [];

    if (asJson) {
      printJSON(hits);
      return;
    }

    printHeader(`Outlet Merchant (${hits.length})`);
    for (const m of hits) {
      const active = m.id === session.merchantId ? chalk.green(" [AKTIF]") : "";
      console.log(`  ${chalk.bold(m.outlet_name || m.merchant_name || "-")}${active}`);
      printKV("    ID", m.id);
      printKV("    Alamat", m.outlet_address);
      printKV("    NMID", m.aspi?.nmid);
      const qrisPop = m.pops?.find((p) => p.gopay?.aspi_qr_string);
      printKV("    QRIS", qrisPop?.gopay?.aspi_qr_string ? "Tersedia" : "Tidak ada");
      console.log();
    }

    if (hits.length > 1) {
      const { switchOutlet } = await inquirer.prompt([
        {
          type: "confirm",
          name: "switchOutlet",
          message: "Ganti outlet aktif?",
          default: false,
        },
      ]);
      if (switchOutlet) {
        const { selectedId } = await inquirer.prompt([
          {
            type: "list",
            name: "selectedId",
            message: "Pilih outlet:",
            choices: hits.map((h) => ({
              name: `${h.outlet_name || h.merchant_name} (${h.id})`,
              value: h.id,
            })),
          },
        ]);
        const chosen = hits.find((h) => h.id === selectedId);
        if (chosen) {
          Object.assign(session, extractQrisFromMerchant(chosen));
          saveMerchantSession(session);
          printSuccess(`Outlet aktif diganti ke ${session.merchantName}`);
        }
      }
    }
  } catch (err: any) {
    spinner?.stop();
    printError(`Gagal mengambil outlets: ${err?.response?.data?.errors?.[0]?.message ?? err.message}`);
    process.exit(1);
  }
}

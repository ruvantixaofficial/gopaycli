import inquirer from "inquirer";
import ora from "ora";
import chalk from "chalk";
import crypto from "crypto";
import {
  GobizClient,
  MerchantHit,
  MobileAccount,
  MobileOtpChannel,
  normalizePhone,
  TokenResponse,
} from "../api/gobizClient.js";
import {
  GOBIZ_MOBILE_2FA_FLOW,
  GOBIZ_MOBILE_APP_VERSION,
  GOBIZ_MOBILE_CLIENT_ID,
  GOBIZ_WEB_APP_VERSION,
  GOBIZ_WEB_CLIENT_ID,
} from "../api/gobizConstants.js";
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
    appVersion: clientId === GOBIZ_MOBILE_CLIENT_ID ? GOBIZ_MOBILE_APP_VERSION : GOBIZ_WEB_APP_VERSION,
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

const OTP_CHANNEL_LABELS: Record<string, string> = {
  otp_sms: "SMS",
  otp_wa: "WhatsApp",
  otp_email: "Email",
};

function otpChannelChoices(methods: string[], defaultMethod?: string) {
  return methods
    .filter((m) => OTP_CHANNEL_LABELS[m])
    .map((m) => ({
      name: `${OTP_CHANNEL_LABELS[m]}${m === defaultMethod ? " (disarankan)" : ""}`,
      value: m as MobileOtpChannel,
    }));
}

/** Ask which channel the OTP should be delivered through (SMS / WhatsApp / email). */
async function promptOtpChannel(
  methods: string[],
  defaultMethod?: string,
  title = "Kirim OTP lewat:",
): Promise<MobileOtpChannel> {
  const choices = otpChannelChoices(methods, defaultMethod);
  if (!choices.length) {
    const offered = methods.length ? methods.join(", ") : "(tidak ada)";
    throw new Error(
      `Server hanya menawarkan metode ${offered}. CLI mendukung OTP SMS/WhatsApp/Email — silakan login lewat aplikasi GoBiz.`,
    );
  }
  if (choices.length === 1) {
    printKV("Metode OTP", choices[0].name.replace(" (disarankan)", ""));
    return choices[0].value;
  }
  const { channel } = await inquirer.prompt([
    {
      type: "list",
      name: "channel",
      message: title,
      choices,
      default: choices.find((c) => c.value === defaultMethod)?.value ?? choices[0].value,
    },
  ]);
  return channel as MobileOtpChannel;
}

/**
 * CVSDK initiate -> OTP prompt -> verify, returning the `verification_token`.
 * Mirrors com.scp.verification (MethodSelectionFragment -> OtpFragment).
 */
async function requestAndVerifyOtp(
  client: GobizClient,
  opts: {
    verificationId: string;
    methods: string[];
    defaultMethod?: string;
    flow?: string;
    phone?: string;
    email?: string;
    title?: string;
  },
): Promise<string> {
  const channel = await promptOtpChannel(opts.methods, opts.defaultMethod, opts.title);
  const label = OTP_CHANNEL_LABELS[channel];

  const sendSpin = ora(`Mengirim OTP via ${label}...`).start();
  const otp = await client.mobileInitiateOtp({
    verificationId: opts.verificationId,
    verificationMethod: channel,
    flow: opts.flow,
    phone: opts.phone,
    email: opts.email,
  });
  sendSpin.succeed(
    `OTP dikirim via ${label}${otp.maskedTarget ? ` ke ${otp.maskedTarget}` : ""} (${otp.otpLength} digit)`,
  );
  if (otp.whatsappDeeplink) {
    printKV("WhatsApp", otp.whatsappDeeplink);
  }

  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const { code } = await inquirer.prompt([
      {
        type: "input",
        name: "code",
        message: `Masukkan kode OTP${otp.maskedTarget ? ` (${otp.maskedTarget})` : ""}:`,
        validate: (v: string) => v.trim().length >= 4 || "Kode OTP tidak valid",
      },
    ]);

    const verifySpin = ora("Memverifikasi OTP...").start();
    try {
      const verificationToken = await client.mobileVerifyOtp({
        verificationId: opts.verificationId,
        verificationMethod: channel,
        flow: opts.flow,
        otp: code,
        otpToken: otp.otpToken,
      });
      verifySpin.succeed("OTP berhasil diverifikasi");
      return verificationToken;
    } catch (err: any) {
      verifySpin.fail("OTP tidak valid");
      const errCode = String(err?.response?.data?.errors?.[0]?.code || "");
      if (!errCode.includes("otp_invalid") || attempt === maxAttempts) throw err;
      printWarn(`OTP salah, silakan coba lagi (${attempt}/${maxAttempts}).`);
    }
  }
  throw new Error("Verifikasi OTP gagal");
}

async function selectMobileAccount(accounts: MobileAccount[]): Promise<MobileAccount> {
  if (accounts.length === 1) return accounts[0];
  const { accountId } = await inquirer.prompt([
    {
      type: "list",
      name: "accountId",
      message: "Pilih akun GoBiz:",
      choices: accounts.map((a) => ({
        name: `${a.fullname || a.email || a.phone_number || a.account_id}${
          a.email && a.fullname ? ` — ${a.email}` : ""
        }`,
        value: a.account_id,
      })),
    },
  ]);
  return accounts.find((a) => a.account_id === accountId) || accounts[0];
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
  const client = new GobizClient();

  try {
    // GoFood Merchant logs in with the registered phone number; the CVS
    // `methods` endpoint rejects email-only identifiers. The email OTP channel
    // still appears because the OTP is sent to the account's registered email.
    const ans = await inquirer.prompt([
      {
        type: "input",
        name: "phone",
        message: "Nomor HP terdaftar (cth: 0858... atau 858...):",
        validate: (v: string) => normalizePhone(v).length >= 8 || "Nomor HP tidak valid",
      },
    ]);
    const phone = normalizePhone(ans.phone);

    const methodSpin = ora("Memeriksa metode verifikasi yang tersedia...").start();
    const methods = await client.mobileLoginMethods({ phone });
    methodSpin.stop();
    printKV(
      "Metode tersedia",
      methods.methods
        .map((m) => OTP_CHANNEL_LABELS[m] || (m === "fr" ? "Face Recognition (khusus aplikasi)" : m))
        .join(", ") || "(tidak ada)",
    );

    const verificationToken = await requestAndVerifyOtp(client, {
      verificationId: methods.verificationId,
      methods: methods.methods,
      defaultMethod: methods.defaultMethod,
      phone,
    });

    const listSpin = ora("Mengambil daftar akun GoBiz...").start();
    const accountList = await client.mobileAccountList({ verificationToken });
    listSpin.succeed(`Akun ditemukan: ${accountList.accounts.length}`);

    const account = await selectMobileAccount(accountList.accounts);

    let exchange = await client.mobileExchangeToken({
      accountId: account.account_id,
      token: accountList.oneFaToken,
    });

    if (exchange.status === "need_2fa") {
      const twoFa = exchange.twoFa!;
      printWarn("Akun ini mengaktifkan verifikasi 2 langkah (2FA).");
      const twoFaVerificationToken = await requestAndVerifyOtp(client, {
        verificationId: twoFa.verificationId,
        methods: twoFa.methods,
        defaultMethod: twoFa.defaultMethod,
        flow: GOBIZ_MOBILE_2FA_FLOW,
        phone:
          twoFa.phoneNumber && !twoFa.phoneNumber.includes("*")
            ? normalizePhone(twoFa.phoneNumber)
            : phone,
        title: "Verifikasi 2 langkah — kirim OTP lewat:",
      });
      exchange = await client.mobileExchangeToken({
        grantType: "challenge",
        accountId: account.account_id,
        token: twoFa.twoFaToken,
        verificationToken: twoFaVerificationToken,
      });
    }

    if (exchange.status !== "ok" || !exchange.tokens) {
      throw new Error("Verifikasi 2 langkah diperlukan, namun tukar token belum berhasil.");
    }

    await finalizeMerchantLogin(
      exchange.tokens,
      uniqueId,
      {
        email: account.email,
        phone: account.phone_number || `+62${phone}`,
        accountId: account.account_id,
        fullname: account.fullname,
      },
      GOBIZ_MOBILE_CLIENT_ID,
    );
  } catch (err: any) {
    const apiErr = err?.response?.data?.errors?.[0];
    const apiErrMessage = apiErr?.message || err?.response?.data?.message || err?.message;
    printError(`Login gagal: ${apiErrMessage}`);
    if (apiErr?.code) {
      console.log(chalk.dim(`  Kode: ${apiErr.code}`));
    }
    if (err?.response?.status) {
      console.log(
        chalk.dim(
          `  HTTP ${err.response.status} — periksa nomor/email terdaftar, masa berlaku OTP, lalu coba lagi beberapa saat.`,
        ),
      );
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

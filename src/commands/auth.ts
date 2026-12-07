import inquirer from "inquirer";
import chalk from "chalk";
import { saveSession, clearSession, loadSession } from "../utils/session.js";
import { printHeader, printSuccess, printError, printKV } from "../utils/format.js";

// LOGIN: User harus capture Bearer token dari session mereka sendiri
// (via proxy HTTPToolkit/mitmproxy pada device sendiri)
// Token TIDAK disimpan di source control — hanya di ~/.gopaycli/session.json (chmod 600)
export async function cmdLogin() {
  printHeader("GoPay CLI — Login");
  console.log(chalk.dim("  Untuk mendapatkan Bearer token, capture traffic GoPay app"));
  console.log(chalk.dim("  menggunakan HTTPToolkit/mitmproxy pada device Anda sendiri."));
  console.log(chalk.dim("  Cari header: Authorization: Bearer <token>"));
  console.log();

  const existing = loadSession();
  if (existing) {
    const { overwrite } = await inquirer.prompt([
      {
        type: "confirm",
        name: "overwrite",
        message: "Session sudah ada. Timpa?",
        default: false,
      },
    ]);
    if (!overwrite) return;
  }

  const answers = await inquirer.prompt([
    {
      type: "password",
      name: "bearerToken",
      message: "Bearer token (JWE dari Authorization header):",
      validate: (v: string) => v.length > 20 || "Token terlalu pendek",
    },
    {
      type: "password",
      name: "refreshToken",
      message: "Refresh token (opsional, untuk auto-refresh):",
    },
    {
      type: "list",
      name: "env",
      message: "Environment:",
      choices: ["PRODUCTION", "SANDBOX"],
      default: "PRODUCTION",
    },
    {
      type: "input",
      name: "uniqueid",
      message: "x-uniqueid (device ID dari header GoPay):",
    },
    {
      type: "input",
      name: "phonemake",
      message: "x-phonemake (opsional, default: Samsung):",
      default: "Samsung",
    },
    {
      type: "input",
      name: "phonemodel",
      message: "x-phonemodel (opsional, default: SM-S911B):",
      default: "SM-S911B",
    },
    {
      type: "input",
      name: "appversion",
      message: "x-appversion (opsional, default: 2.20.1):",
      default: "2.20.1",
    },
  ]);

  saveSession({
    bearerToken: answers.bearerToken,
    refreshToken: answers.refreshToken || undefined,
    env: answers.env,
    savedAt: new Date().toISOString(),
    deviceHeaders: {
      "x-appversion": answers.appversion,
      "x-appid": "com.gojek.gopay",
      "x-apptype": "GOPAY",
      "x-user-type": "CUSTOMER",
      "x-deviceos": "android",
      "x-phonemake": answers.phonemake,
      "x-phonemodel": answers.phonemodel,
      "x-platform": "android",
      "x-uniqueid": answers.uniqueid,
    },
  });

  printSuccess("Session disimpan di ~/.gopaycli/session.json");
  console.log(chalk.dim("  File ini tidak di-track git dan hanya readable oleh user Anda."));
}

export function cmdLogout() {
  clearSession();
  printSuccess("Session dihapus.");
}

export function cmdConfig(asJson: boolean) {
  const s = loadSession();
  if (!s) {
    printError("Belum login.");
    return;
  }
  if (asJson) {
    // Redact token dari output JSON
    const safe = { ...s, bearerToken: "***REDACTED***", refreshToken: s.refreshToken ? "***SET***" : undefined };
    console.log(JSON.stringify(safe, null, 2));
    return;
  }
  printHeader("Konfigurasi");
  printKV("Environment", s.env);
  printKV("Saved at", s.savedAt);
  printKV("Bearer token", s.bearerToken ? `...${s.bearerToken.slice(-12)}` : "(tidak ada)");
  printKV("Refresh token", s.refreshToken ? "SET" : "(tidak ada)");
  printKV("x-uniqueid", s.deviceHeaders["x-uniqueid"] ?? "-");
  printKV("x-phonemake", s.deviceHeaders["x-phonemake"] ?? "-");
  printKV("x-phonemodel", s.deviceHeaders["x-phonemodel"] ?? "-");
  printKV("x-appversion", s.deviceHeaders["x-appversion"] ?? "-");
  console.log();
}

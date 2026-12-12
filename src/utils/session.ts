import fs from "fs";
import path from "path";
import os from "os";
import crypto from "crypto";

const CONFIG_DIR = path.join(os.homedir(), ".gopaycli");
const CONFIG_PATH = path.join(CONFIG_DIR, "session.json");
const MERCHANT_SESSION_PATH = path.join(CONFIG_DIR, "merchant-session.json");

export interface DeviceHeaders {
  "x-appversion"?: string;
  "x-appid"?: string;
  "x-apptype"?: string;
  "x-user-type"?: string;
  "x-deviceos"?: string;
  "x-phonemake"?: string;
  "x-phonemodel"?: string;
  "x-platform"?: string;
  "x-uniqueid"?: string;
  [key: string]: string | undefined;
}

export interface Session {
  bearerToken: string;
  refreshToken?: string;
  savedAt: string;
  env: "PRODUCTION" | "SANDBOX";
  deviceHeaders: DeviceHeaders;
}

export type GobizClientType = "go-biz-mobile" | "go-biz-web-new";

export interface MerchantSession {
  accessToken: string;
  refreshToken?: string;
  uniqueId: string;
  clientId?: GobizClientType;
  appVersion?: string;
  merchantId?: string;
  merchantName?: string;
  userId?: string;
  email?: string;
  phone?: string;
  staticQris?: string;
  nmid?: string;
  receiverId?: string;
  midtransServerKey?: string;
  midtransClientKey?: string;
  savedAt: string;
}

export function loadSession(): Session | null {
  if (!fs.existsSync(CONFIG_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")) as Session;
  } catch {
    return null;
  }
}

export function saveSession(session: Session): void {
  fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(session, null, 2), { mode: 0o600 });
}

export function clearSession(): void {
  if (fs.existsSync(CONFIG_PATH)) fs.unlinkSync(CONFIG_PATH);
}

export function requireSession(): Session {
  const s = loadSession();
  if (!s) {
    console.error("Belum login (Customer). Jalankan: gopaycli customer login");
    process.exit(1);
  }
  return s;
}

export function loadMerchantSession(): MerchantSession | null {
  if (!fs.existsSync(MERCHANT_SESSION_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(MERCHANT_SESSION_PATH, "utf8")) as MerchantSession;
  } catch {
    return null;
  }
}

export function saveMerchantSession(session: MerchantSession): void {
  fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(MERCHANT_SESSION_PATH, JSON.stringify(session, null, 2), { mode: 0o600 });
}

export function clearMerchantSession(): void {
  if (fs.existsSync(MERCHANT_SESSION_PATH)) fs.unlinkSync(MERCHANT_SESSION_PATH);
}

export function requireMerchantSession(): MerchantSession {
  const s = loadMerchantSession();
  if (!s || !s.accessToken) {
    console.error("Belum login merchant. Jalankan: gopaycli login");
    process.exit(1);
  }
  if (!s.uniqueId) {
    s.uniqueId = crypto.randomUUID();
  }
  return s;
}

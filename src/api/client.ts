import axios, { AxiosInstance, AxiosRequestConfig } from "axios";
import { CUSTOMER_HOST, COURIER_TOKEN_URL, EnvName } from "./constants.js";
import type { Session } from "../utils/session.js";

export class GopayClient {
  private http: AxiosInstance;
  private customerBase: string;

  constructor(private session: Session, env: EnvName = "PRODUCTION") {
    this.customerBase = CUSTOMER_HOST[env].replace(/\/+$/, "");
    this.http = axios.create({ timeout: 15000 });
  }

  private buildHeaders(): Record<string, string> {
    const s = this.session;
    return {
      Authorization: `Bearer ${s.bearerToken}`,
      "Content-Type": "application/json",
      "x-appversion": s.deviceHeaders["x-appversion"] ?? "2.20.1",
      "x-appid": s.deviceHeaders["x-appid"] ?? "com.gojek.gopay",
      "x-apptype": s.deviceHeaders["x-apptype"] ?? "GOPAY",
      "x-user-type": s.deviceHeaders["x-user-type"] ?? "CUSTOMER",
      "x-deviceos": s.deviceHeaders["x-deviceos"] ?? "android",
      "x-phonemake": s.deviceHeaders["x-phonemake"] ?? "Samsung",
      "x-phonemodel": s.deviceHeaders["x-phonemodel"] ?? "SM-S911B",
      "x-platform": s.deviceHeaders["x-platform"] ?? "android",
      "x-uniqueid": s.deviceHeaders["x-uniqueid"] ?? "",
      "country-code": "ID",
      "gojek-country-code": "ID",
      "gojek-service-area": "ID",
      "gojek-timezone": "Asia/Jakarta",
      "x-user-locale": "id-ID",
      "user-agent": "GoPay/2.20.1 (com.gojek.gopay; build:2201; Android, 15)",
    };
  }

  private async get<T>(path: string, params?: Record<string, string>): Promise<T> {
    const url = this.customerBase + path;
    const cfg: AxiosRequestConfig = { headers: this.buildHeaders(), params };
    const res = await this.http.get<{ data: T; success: boolean }>(url, cfg);
    return res.data.data;
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const url = this.customerBase + path;
    const res = await this.http.post<{ data: T; success: boolean }>(url, body, {
      headers: this.buildHeaders(),
    });
    return res.data.data;
  }

  // ── Home / Balance ──────────────────────────────────────────────────────────

  async walletBalance(screen = "home_3_1") {
    return this.get<WalletBalance>(`/v1/user/wallet-card/balance`, { screen });
  }

  async paymentBalances() {
    return this.get<PaymentBalance[]>("/v1/payment-options/balances");
  }

  async userProfile() {
    return this.get<UserProfile>("/v1/users/profile");
  }

  async kycStatus() {
    return this.get<KycStatus>("/v2/users/kyc/status");
  }

  // ── Bank Account Validation ─────────────────────────────────────────────────
  // OBSERVED: GET /v1/bank-accounts/validate?bank_code=...&account_number=...
  async validateBankAccount(bankCode: string, accountNumber: string) {
    return this.get<BankValidation>("/v1/bank-accounts/validate", {
      bank_code: bankCode,
      account_number: accountNumber,
    });
  }

  // ── Courier (MQTT creds) ────────────────────────────────────────────────────
  // OBSERVED: GET https://api.gojekapi.com/courier/v1/token
  async getCourierToken() {
    const res = await this.http.get<CourierToken>(COURIER_TOKEN_URL, {
      headers: this.buildHeaders(),
    });
    return res.data;
  }

  // ── Misc ────────────────────────────────────────────────────────────────────
  async homeScreen() {
    return this.get("/bff/v1/screens/gopay-home-v3");
  }

  async redBadges() {
    return this.get("/v1/users/red-badges");
  }
}

// ── Response shapes (OBSERVED envelopes) ────────────────────────────────────

export interface WalletBalance {
  balance: {
    currency: { text: string };
    text: string;
    highlight_text: string;
    hidden_text: string;
    deeplink: string;
  };
  secondary_balances: Array<{ text: string }>;
  balance_visibility: string;
}

export interface PaymentBalance {
  balance: { value: number; currency: string; display_value: string };
  type: "GOPAY_WALLET" | "GOPAY_COINS" | "DEBIT" | "REWARD";
  token: string;
  country_code: string;
}

export interface UserProfile {
  qr_id: string;
  blocked: boolean;
  is_pin_setup: boolean;
}

export interface KycStatus {
  status: string;
  kyc_sub_type: string;
}

export interface BankValidation {
  account_name: string;
  account_number: string;
  bank_name: string;
  bank_code: string;
  bank_icon_url: string;
  account_type: string;
  total_amount: { currency: string; value: number };
  display_account_name: string;
}

export interface CourierToken {
  token: string;
  expiry_in_sec: number;
  broker: { host: string; port: number };
}

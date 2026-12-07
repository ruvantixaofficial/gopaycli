import axios, { AxiosError, AxiosInstance } from "axios";
import crypto from "crypto";
import {
  GOBIZ_HOSTS,
  GOBIZ_LITMUS_CLIENT_ID,
  GOBIZ_MOBILE_APP_ID,
  GOBIZ_MOBILE_APP_VERSION,
  GOBIZ_MOBILE_AUTH_SDK_VERSION,
  GOBIZ_MOBILE_CLIENT_ID,
  GOBIZ_MOBILE_CLIENT_SECRET,
  GOBIZ_MOBILE_CVSDK_VERSION,
  GOBIZ_PATHS,
} from "./gobizConstants.js";
import { MerchantSession, saveMerchantSession } from "../utils/session.js";

/**
 * Normalize Indonesian phone number to bare national digits (e.g. "0851..." / "+62851..." -> "851...")
 */
export function normalizePhone(raw: string): string {
  let s = raw.trim().replace(/[\s\-()]/g, "");
  if (s.startsWith("+")) s = s.slice(1);
  if (s.startsWith("62")) s = s.slice(2);
  if (s.startsWith("0")) s = s.slice(1);
  return s;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type?: string;
  expires_in?: number;
  errors?: Array<{ code?: string; message?: string }>;
}

export interface MerchantPop {
  pop_id: string;
  name: string;
  gopay: {
    status: string;
    gopay_pop_type: string;
    aspi_qr_string: string | null;
    gopay_qr_string: string | null;
    gopay_receiver_id: string;
    aspi_terminal_id?: string;
  };
}

export interface MerchantHit {
  id: string;
  outlet_name: string;
  outlet_address?: string;
  outlet_city?: string;
  merchant_name?: string;
  business_type?: string;
  phone?: string;
  email?: string;
  server_key?: string;
  client_key?: string;
  aspi?: { nmid?: string; version?: string; name?: string };
  pops?: MerchantPop[];
  feature_types?: string[];
  applications?: Record<string, { status?: string }>;
}

export interface JournalHit {
  id?: string;
  time?: string;
  metadata?: {
    source?: string;
    gopay?: { source?: string };
    gopay_transaction_id?: string;
    provider_metadata?: {
      aspi?: { issuer?: string; acquirer?: string };
      metadata?: { retrieval_reference_number?: string };
    };
    transaction?: {
      id?: string;
      order_id?: string;
      merchant_id?: string;
      status?: string;
      fraud_status?: string;
      payment_type?: string;
      currency?: string;
      gross_amount?: number;
      real_gross_amount?: number;
      transaction_time?: string;
      expire_time?: string;
      metadata?: { merchant_cross_reference_id?: string };
      refunds?: Array<{ id?: string; amount?: number; reason?: string; created_at?: string }>;
    };
  };
  transaction_share?: Array<{
    metadata?: {
      merchant_share?: number;
      total_fee?: number;
    };
  }>;
}

export interface QrisPopItem {
  status: string;
  pop_id: string;
  merchant_id: string;
  gopay?: {
    status: string;
    gopay_pop_type: string;
    aspi_qr_string: string | null;
    aspi_qr_image_url?: string | null;
    gopay_qr_string: string | null;
    gopay_receiver_id: string;
    aspi_terminal_id?: string;
  };
}

export interface PaymentLinkCreateParams {
  orderId: string;
  grossAmount: number;
  title?: string;
  customField1?: string;
  usageLimit?: number;
  expiryDuration?: number;
  expiryUnit?: "minutes" | "hours" | "days" | "months";
  customerRequired?: boolean;
  enabledPayments?: string[];
}

export interface PaymentLinkCreateResponse {
  order_id: string;
  payment_url: string;
  qr_url?: string;
}

export interface SnapQrisChargeResponse {
  status_code?: string;
  status_message?: string;
  transaction_id: string;
  order_id: string;
  merchant_id?: string;
  gross_amount?: string;
  currency?: string;
  payment_type?: string;
  transaction_time?: string;
  transaction_status: string;
  fraud_status?: string;
  acquirer?: string;
  qr_string: string;
  qris_url?: string;
  expiry_time?: string;
  qris_expiration?: string;
  snap_token: string;
  payment_link_order_id?: string;
  payment_url?: string;
}

export interface PaymentLinkItem {
  id?: number;
  order_id: string;
  payment_link_id?: string;
  payment_link_url?: string;
  qr_url?: string;
  gross_amount?: number;
  currency?: string;
  enabled_payments?: string[];
  usage?: number;
  usage_limit?: number;
  expires_at?: string;
  created_at?: string;
  custom_field1?: string | null;
  title?: string | null;
  last_snap_transaction_status?: string | null;
}

export interface MobileLoginMethodsResponse {
  data?: {
    default_method?: string;
    methods?: string[];
    verification_id?: string;
    phone_number?: string;
    country_code?: string;
  };
  success?: boolean;
  errors?: Array<{ code?: string; message?: string; message_title?: string }>;
}

export interface MobileOtpInitiateResponse {
  data?: {
    otp_token?: string;
    otp_length?: number;
    retry_timer_in_seconds?: number[];
    metadata?: {
      phone?: string;
      email?: string;
      whatsapp_deeplink?: string;
    };
  };
  success?: boolean;
  errors?: Array<{ code?: string; message?: string; message_title?: string }>;
}

export interface MobileAccount {
  account_id: string;
  fullname?: string;
  email?: string;
  phone_number?: string;
  image?: string;
}

export interface MobileAccountListResult {
  accounts: MobileAccount[];
  oneFaToken: string;
}

export interface MobileTokenExchangeResult {
  status: "ok" | "need_2fa";
  tokens?: TokenResponse;
  twoFa?: {
    verificationId: string;
    twoFaToken: string;
    methods: string[];
    phoneNumber?: string;
    countryCode?: string;
  };
}

export class GobizClient {
  private http: AxiosInstance;
  private midtransHttp: AxiosInstance;
  private accountsHttp: AxiosInstance;
  private session?: MerchantSession;
  private uniqueId: string;
  private transactionId: string;
  private appVersion: string;

  constructor(session?: MerchantSession) {
    this.session = session;
    this.uniqueId = session?.uniqueId || crypto.randomUUID();
    this.transactionId = crypto.randomUUID();
    this.appVersion = session?.appVersion || GOBIZ_MOBILE_APP_VERSION;
    this.http = axios.create({
      baseURL: GOBIZ_HOSTS.api,
      timeout: 30000,
    });
    this.midtransHttp = axios.create({
      baseURL: GOBIZ_HOSTS.midtrans,
      timeout: 30000,
    });
    this.accountsHttp = axios.create({
      baseURL: GOBIZ_HOSTS.accounts,
      timeout: 30000,
    });
  }

  getUniqueId(): string {
    return this.uniqueId;
  }

  isMobileSession(): boolean {
    return this.session?.clientId === GOBIZ_MOBILE_CLIENT_ID;
  }

  private mobileAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
    return {
      "Content-Type": "application/json",
      Accept: "application/json",
      "Accept-Language": "id",
      "X-User-Locale": "id_ID",
      "Gojek-Country-Code": "ID",
      "Gojek-Timezone": "Asia/Jakarta",
      "X-Platform": "Android",
      "X-DeviceOS": "Android,13",
      "X-User-Type": "merchant",
      "X-AppId": GOBIZ_MOBILE_APP_ID,
      "X-AppVersion": this.appVersion,
      "X-AuthSDK-Version": GOBIZ_MOBILE_AUTH_SDK_VERSION,
      "X-CVSDK-Version": GOBIZ_MOBILE_CVSDK_VERSION,
      "X-PhoneMake": "samsung",
      "X-PhoneModel": "samsung,SM-A528B",
      "X-DeviceToken": "NA",
      "X-PushTokenType": "FCM",
      "X-UniqueId": this.uniqueId,
      "Transaction-ID": this.transactionId,
      "User-Agent": "okhttp/4.12.0",
      ...extra,
    };
  }

  /**
   * Standard Bearer headers for `api.gobiz.co.id` data endpoints (NO device headers).
   */
  private apiHeaders(extra: Record<string, string> = {}): Record<string, string> {
    if (!this.session?.accessToken) {
      throw new Error("Session merchant tidak ditemukan");
    }
    return {
      "Content-Type": "application/json",
      "Authentication-Type": "go-id",
      Authorization: `Bearer ${this.session.accessToken}`,
      ...extra,
    };
  }

  private async requestWithRefresh<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      const axErr = err as AxiosError;
      if (axErr.response?.status === 401 && this.session?.refreshToken) {
        await this.refreshAccessToken();
        return await fn();
      }
      throw err;
    }
  }

  // ── Auth (/goto-auth/token Refresh) ─────────────────────────────────────────

  async refreshAccessToken(): Promise<TokenResponse> {
    if (!this.session?.refreshToken) {
      throw new Error("Tidak ada refresh_token tersimpan");
    }

    const res = await this.accountsHttp.post<{
      data?: { access_token?: string; refresh_token?: string; token_type?: string };
      errors?: Array<{ code?: string; message?: string }>;
    }>(
      GOBIZ_PATHS.gotoAuthToken,
      {
        client_id: GOBIZ_MOBILE_CLIENT_ID,
        client_secret: GOBIZ_MOBILE_CLIENT_SECRET,
        grant_type: "refresh_token",
        token: this.session.refreshToken,
        scopes: [],
      },
      { headers: this.mobileAuthHeaders() },
    );
    const accessToken = res.data?.data?.access_token;
    const refreshToken = res.data?.data?.refresh_token;
    if (!accessToken) {
      throw new Error(res.data?.errors?.[0]?.message || "Refresh token GoBiz gagal — silakan login ulang");
    }
    this.session.accessToken = accessToken;
    if (refreshToken) this.session.refreshToken = refreshToken;
    this.session.savedAt = new Date().toISOString();
    saveMerchantSession(this.session);
    return {
      access_token: accessToken,
      refresh_token: refreshToken || this.session.refreshToken,
      token_type: res.data?.data?.token_type,
    };
  }

  // ── Mobile Auth (accounts.goto-products.com, go-biz-mobile) ─────────────────

  async mobileLoginMethods(identifier: { phone?: string; email?: string }): Promise<{
    verificationId: string;
    methods: string[];
  }> {
    const body: Record<string, string> = {
      client_id: GOBIZ_MOBILE_CLIENT_ID,
      client_secret: GOBIZ_MOBILE_CLIENT_SECRET,
    };
    if (identifier.email) {
      body.email = identifier.email.trim();
    } else if (identifier.phone) {
      body.country_code = "+62";
      body.phone_number = normalizePhone(identifier.phone);
    }
    const res = await this.accountsHttp.post<MobileLoginMethodsResponse>(
      GOBIZ_PATHS.gotoAuthMethods,
      body,
      { headers: this.mobileAuthHeaders() },
    );
    const vid = res.data?.data?.verification_id;
    if (!vid) {
      throw new Error(res.data?.errors?.[0]?.message || "verification_id tidak ditemukan");
    }
    return {
      verificationId: vid,
      methods: res.data?.data?.methods || [],
    };
  }

  async mobileInitiateOtp(opts: {
    flow: "login_1fa" | "login_2fa";
    verificationId: string;
    verificationMethod: "otp_email" | "otp_wa" | "otp_sms";
    email?: string;
    phone?: string;
  }): Promise<{ otpToken: string; otpLength: number; maskedTarget?: string }> {
    const body: Record<string, string> = {
      client_id: GOBIZ_MOBILE_CLIENT_ID,
      client_secret: GOBIZ_MOBILE_CLIENT_SECRET,
      flow: opts.flow,
      verification_id: opts.verificationId,
      verification_method: opts.verificationMethod,
    };
    if (opts.email) {
      body.email_address = opts.email.trim();
    } else if (opts.phone) {
      body.country_code = "+62";
      body.phone_number = normalizePhone(opts.phone);
    }
    const res = await this.accountsHttp.post<MobileOtpInitiateResponse>(
      GOBIZ_PATHS.cvsInitiate,
      body,
      { headers: this.mobileAuthHeaders() },
    );
    const otpToken = res.data?.data?.otp_token;
    if (!otpToken) {
      throw new Error(res.data?.errors?.[0]?.message || "otp_token tidak ditemukan");
    }
    return {
      otpToken,
      otpLength: res.data?.data?.otp_length ?? (opts.verificationMethod === "otp_email" ? 6 : 4),
      maskedTarget: res.data?.data?.metadata?.phone || res.data?.data?.metadata?.email,
    };
  }

  async mobileVerifyOtp(opts: {
    flow: "login_1fa" | "login_2fa";
    verificationId: string;
    verificationMethod: "otp_email" | "otp_wa" | "otp_sms";
    otp: string;
    otpToken: string;
  }): Promise<string> {
    const res = await this.accountsHttp.post<{
      data?: { verification_token?: string };
      errors?: Array<{ code?: string; message?: string }>;
    }>(
      GOBIZ_PATHS.cvsVerify,
      {
        client_id: GOBIZ_MOBILE_CLIENT_ID,
        client_secret: GOBIZ_MOBILE_CLIENT_SECRET,
        flow: opts.flow,
        verification_id: opts.verificationId,
        verification_method: opts.verificationMethod,
        data: {
          otp: opts.otp.trim(),
          otp_token: opts.otpToken,
        },
      },
      { headers: this.mobileAuthHeaders() },
    );
    const vtoken = res.data?.data?.verification_token;
    if (!vtoken) {
      throw new Error(res.data?.errors?.[0]?.message || "verification_token tidak ditemukan");
    }
    return vtoken;
  }

  async mobileAccountList(opts: {
    verificationToken: string;
  }): Promise<MobileAccountListResult> {
    const res = await this.accountsHttp.post<{
      data?: {
        account_list?: MobileAccount[];
        "1fa_token"?: string;
      };
      errors?: Array<{ code?: string; message?: string }>;
    }>(
      GOBIZ_PATHS.gotoAuthAccountList,
      {
        client_id: GOBIZ_MOBILE_CLIENT_ID,
        client_secret: GOBIZ_MOBILE_CLIENT_SECRET,
      },
      {
        headers: this.mobileAuthHeaders({
          "Verification-Token": `Bearer ${opts.verificationToken}`,
        }),
      },
    );

    const accounts = res.data?.data?.account_list || [];
    const oneFaToken = res.data?.data?.["1fa_token"];

    if (!oneFaToken) {
      throw new Error(
        res.data?.errors?.[0]?.message || "Gagal mendapatkan 1fa_token dari GoBiz",
      );
    }

    if (!accounts.length) {
      throw new Error(
        res.data?.errors?.[0]?.message || "Tidak ada akun GoBiz ditemukan untuk kredensial ini",
      );
    }

    return {
      accounts,
      oneFaToken,
    };
  }

  async mobileExchangeToken(opts: {
    grantType?: "cvs" | "challenge";
    accountId: string;
    token: string;
    verificationToken?: string;
  }): Promise<MobileTokenExchangeResult> {
    const grantType = opts.grantType || "cvs";
    const body: Record<string, unknown> = {
      client_id: GOBIZ_MOBILE_CLIENT_ID,
      client_secret: GOBIZ_MOBILE_CLIENT_SECRET,
      grant_type: grantType,
      token: opts.token,
      account_id: opts.accountId,
      scopes: [],
    };

    const extraHeaders: Record<string, string> = {};
    if (opts.verificationToken) {
      extraHeaders["Verification-Token"] = `Bearer ${opts.verificationToken}`;
    }

    const res = await this.accountsHttp.post<{
      data?: {
        access_token?: string;
        refresh_token?: string;
        token_type?: string;
        verification_id?: string;
        "2fa_token"?: string;
        methods?: string[];
        phone_number?: string;
        country_code?: string;
      };
      errors?: Array<{ code?: string; message?: string }>;
    }>(GOBIZ_PATHS.gotoAuthToken, body, {
      headers: this.mobileAuthHeaders(extraHeaders),
      validateStatus: (s) => (s >= 200 && s < 300) || s === 403,
    });

    if (res.status === 403 && res.data?.data?.verification_id && res.data?.data?.["2fa_token"]) {
      return {
        status: "need_2fa",
        twoFa: {
          verificationId: res.data.data.verification_id,
          twoFaToken: res.data.data["2fa_token"],
          methods: res.data.data.methods || [],
          phoneNumber: res.data.data.phone_number,
          countryCode: res.data.data.country_code,
        },
      };
    }

    const accessToken = res.data?.data?.access_token;
    if (!accessToken) {
      throw new Error(res.data?.errors?.[0]?.message || `Gagal tukar token mobile (HTTP ${res.status})`);
    }
    return {
      status: "ok",
      tokens: {
        access_token: accessToken,
        refresh_token: res.data?.data?.refresh_token || "",
        token_type: res.data?.data?.token_type,
      },
    };
  }

  /**
   * DELETE /goid/token (observed in auth_5696.js)
   */
  async logout(): Promise<void> {
    if (!this.session?.accessToken) return;
    await this.http.delete(GOBIZ_PATHS.token, {
      headers: this.apiHeaders(),
    });
  }

  // ── User & Merchants ────────────────────────────────────────────────────────

  async getUserMe() {
    return this.requestWithRefresh(async () => {
      const res = await this.http.get(GOBIZ_PATHS.userMe, {
        headers: this.apiHeaders(),
      });
      return res.data;
    });
  }

  async getUserConfig() {
    return this.requestWithRefresh(async () => {
      const res = await this.http.get(GOBIZ_PATHS.userConfig, {
        headers: this.apiHeaders(),
      });
      return res.data;
    });
  }

  async searchMerchants(from = 0, size = 20): Promise<{ hits: MerchantHit[]; total?: number }> {
    return this.requestWithRefresh(async () => {
      const res = await this.http.post<{ hits: MerchantHit[]; total?: number }>(
        GOBIZ_PATHS.merchantsSearch,
        { from, size },
        { headers: this.apiHeaders() },
      );
      return res.data;
    });
  }

  async getMerchant(id: string): Promise<MerchantHit> {
    return this.requestWithRefresh(async () => {
      const res = await this.http.get<MerchantHit>(`${GOBIZ_PATHS.merchantById}/${encodeURIComponent(id)}`, {
        headers: this.apiHeaders(),
      });
      return res.data;
    });
  }

  /**
   * Dedicated QRIS POP lookup (observed in PopApi / qris_pops):
   * GET /gobiz/merchants/{merchant_id}/qris_pops
   */
  async getQrisPops(merchantId: string): Promise<QrisPopItem[]> {
    return this.requestWithRefresh(async () => {
      const res = await this.http.get<{ success?: boolean; data?: QrisPopItem[] }>(
        GOBIZ_PATHS.qrisPops(merchantId),
        { headers: this.apiHeaders() },
      );
      return res.data?.data || [];
    });
  }

  // ── Journals / Transactions ─────────────────────────────────────────────────

  async searchJournals(opts: {
    from?: number;
    size?: number;
    fromDateIso: string;
    toDateIso: string;
    merchantId?: string;
    paymentTypes?: string[];
    statuses?: string[];
  }): Promise<{ hits: JournalHit[]; total: number }> {
    const clauses: Array<Record<string, unknown>> = [
      {
        field: "metadata.transaction.transaction_time",
        op: "gte",
        value: opts.fromDateIso,
      },
      {
        field: "metadata.transaction.transaction_time",
        op: "lte",
        value: opts.toDateIso,
      },
    ];
    if (opts.merchantId) {
      clauses.push({
        field: "metadata.transaction.merchant_id",
        op: "equal",
        value: opts.merchantId,
      });
    }
    if (opts.paymentTypes?.length) {
      clauses.push({
        field: "metadata.transaction.payment_type",
        op: "in",
        value: opts.paymentTypes,
      });
    }
    if (opts.statuses?.length) {
      clauses.push({
        field: "metadata.transaction.status",
        op: "in",
        value: opts.statuses,
      });
    }

    return this.requestWithRefresh(async () => {
      const res = await this.http.post<{ hits: JournalHit[]; total: number }>(
        GOBIZ_PATHS.journalsSearch,
        {
          from: opts.from ?? 0,
          size: opts.size ?? 20,
          sort: { time: { order: "desc" } },
          included_categories: { incoming: ["transaction_share", "action"] },
          query: [{ clauses, op: "and" }],
          time_range: { gte: opts.fromDateIso, lt: opts.toDateIso },
        },
        {
          headers: this.apiHeaders({
            accept: "application/vnd.journal.v1+json",
            "X-Client-Id": GOBIZ_LITMUS_CLIENT_ID,
          }),
        },
      );
      return res.data;
    });
  }

  /**
   * Single transaction lookup by transaction.id OR transaction.order_id
   */
  async getTransactionById(txId: string): Promise<JournalHit | null> {
    return this.requestWithRefresh(async () => {
      const queryByField = async (field: string) => {
        const res = await this.http.post<{ hits: JournalHit[]; total: number }>(
          GOBIZ_PATHS.journalsSearch,
          {
            query: [
              {
                op: "and",
                clauses: [{ op: "equal", field, value: txId }],
              },
            ],
            size: 1,
            from: 0,
            included_categories: { incoming: ["transaction_share", "action"] },
          },
          {
            headers: this.apiHeaders({
              accept: "application/vnd.journal.v1+json",
              "X-Client-Id": GOBIZ_LITMUS_CLIENT_ID,
            }),
          },
        );
        return res.data?.hits?.[0] ?? null;
      };
      return (await queryByField("metadata.transaction.id")) || (await queryByField("metadata.transaction.order_id"));
    });
  }

  // ── Midtrans / Snap Payment Links & Search (api.midtrans.com) ───────────────

  private async ensureMidtransServerKey(forceRefresh = false): Promise<string | undefined> {
    if (!forceRefresh && this.session?.midtransServerKey) {
      return this.session.midtransServerKey;
    }
    const merchantId = this.session?.merchantId;
    if (!merchantId || !this.session) return undefined;
    const merchant = await this.getMerchant(merchantId);
    if (merchant?.server_key) {
      this.session.midtransServerKey = merchant.server_key;
      if (merchant.client_key) {
        this.session.midtransClientKey = merchant.client_key;
      }
      saveMerchantSession(this.session);
      return merchant.server_key;
    }
    return undefined;
  }

  private midtransBasicHeaders(serverKey: string, extra: Record<string, string> = {}): Record<string, string> {
    const basic = Buffer.from(`${serverKey}:`, "utf8").toString("base64");
    return {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Basic ${basic}`,
      ...(this.session?.merchantId ? { "X-Merchant-Id": this.session.merchantId } : {}),
      ...extra,
    };
  }

  private midtransPaymentLinkHeaders(serverKey?: string): Record<string, string> {
    const extra: Record<string, string> = {
      "X-Service": "payment-sdk/snap",
      "X-Source": "gobiz",
    };
    if (serverKey) {
      return this.midtransBasicHeaders(serverKey, extra);
    }
    if (this.session?.merchantId) {
      extra["X-Merchant-Id"] = this.session.merchantId;
    }
    return this.apiHeaders(extra);
  }

  private midtransGobizHeaders(): Record<string, string> {
    return this.apiHeaders({
      "X-Service": "GoBiz",
      "X-Source": this.isMobileSession() ? "GoBiz-Mobile" : "GoBiz-Web",
      ...(this.session?.merchantId ? { "X-Merchant-Id": this.session.merchantId } : {}),
    });
  }

  private async requestMidtransWithServerKey<T>(
    fn: (headers: Record<string, string>) => Promise<T>,
    extraHeaders: Record<string, string> = {},
  ): Promise<T> {
    let serverKey: string | undefined;
    try {
      serverKey = await this.ensureMidtransServerKey(false);
    } catch {
      serverKey = undefined;
    }

    if (serverKey) {
      try {
        return await fn(this.midtransBasicHeaders(serverKey, extraHeaders));
      } catch (err) {
        const axErr = err as AxiosError;
        if (axErr.response?.status === 401) {
          const refreshedKey = await this.ensureMidtransServerKey(true).catch(() => undefined);
          if (refreshedKey) {
            return await fn(this.midtransBasicHeaders(refreshedKey, extraHeaders));
          }
        }
        throw err;
      }
    }

    return this.requestWithRefresh(async () =>
      fn(
        this.apiHeaders({
          ...extraHeaders,
          ...(this.session?.merchantId ? { "X-Merchant-Id": this.session.merchantId } : {}),
        }),
      ),
    );
  }

  async searchMidtransPayments(opts: {
    from?: number;
    size?: number;
    merchantId?: string;
    orderId?: string;
    fromDateIso?: string;
    toDateIso?: string;
  }) {
    const clauses: Array<Record<string, unknown>> = [];
    if (opts.merchantId) {
      clauses.push({ field: "transaction.merchant_id", op: "equal", value: opts.merchantId });
    }
    if (opts.orderId) {
      clauses.push({ field: "transaction.order_id", op: "equal", value: opts.orderId });
    }
    if (opts.fromDateIso) {
      clauses.push({ field: "transaction.transaction_time", op: "gte", value: opts.fromDateIso });
    }
    if (opts.toDateIso) {
      clauses.push({ field: "transaction.transaction_time", op: "lte", value: opts.toDateIso });
    }
    return this.requestWithRefresh(async () => {
      const res = await this.midtransHttp.post(
        GOBIZ_PATHS.midtransPaymentsSearch,
        {
          from: opts.from ?? 0,
          size: opts.size ?? 20,
          sort: { "transaction.transaction_time": { order: "desc" } },
          ...(clauses.length ? { query: [{ op: "and", clauses }] } : {}),
        },
        { headers: this.midtransGobizHeaders() },
      );
      return res.data;
    });
  }

  async getMidtransStatus(orderId: string) {
    return this.requestMidtransWithServerKey(
      async (headers) => {
        const res = await this.midtransHttp.get(GOBIZ_PATHS.midtransStatus(orderId), {
          headers,
        });
        return res.data;
      },
      {
        "X-Service": "GoBiz",
        "X-Source": this.isMobileSession() ? "GoBiz-Mobile" : "GoBiz-Web",
      },
    );
  }

  async cancelMidtransTransaction(txId: string) {
    return this.requestMidtransWithServerKey(
      async (headers) => {
        const res = await this.midtransHttp.post(GOBIZ_PATHS.midtransCancel(txId), {}, { headers });
        return res.data;
      },
      {
        "X-Service": "GoBiz",
        "X-Source": this.isMobileSession() ? "GoBiz-Mobile" : "GoBiz-Web",
      },
    );
  }

  async createPaymentLink(params: PaymentLinkCreateParams): Promise<PaymentLinkCreateResponse> {
    const body: Record<string, unknown> = {
      transaction_details: {
        order_id: params.orderId,
        gross_amount: Math.round(params.grossAmount),
      },
      usage_limit: params.usageLimit ?? 1,
      customer_required: params.customerRequired ?? false,
    };
    if (params.title) body.title = params.title;
    if (params.customField1) body.custom_field1 = params.customField1;
    if (params.enabledPayments?.length) body.enabled_payments = params.enabledPayments;
    if (params.expiryDuration) {
      body.expiry = {
        duration: params.expiryDuration,
        unit: params.expiryUnit ?? "minutes",
      };
    }
    return this.requestMidtransWithServerKey(
      async (headers) => {
        const res = await this.midtransHttp.post<PaymentLinkCreateResponse>(
          GOBIZ_PATHS.midtransPaymentLinks,
          body,
          { headers },
        );
        return res.data;
      },
      {
        "X-Service": "payment-sdk/snap",
        "X-Source": "gobiz",
      },
    );
  }

  /**
   * Generate a real server-side Midtrans Dynamic QRIS (pending -> settlement)
   * from an existing Payment Link URL via Snap checkout flow.
   */
  async createSnapQrisFromPaymentLink(
    paymentUrl: string,
    grossAmount: number,
    fallbackMerchantId?: string,
  ): Promise<SnapQrisChargeResponse> {
    const browserUa = "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36";
    const pageRes = await axios.get<string>(paymentUrl, {
      headers: { "User-Agent": browserUa },
      timeout: 30000,
    });
    const html = typeof pageRes.data === "string" ? pageRes.data : String(pageRes.data);

    const setCookies = pageRes.headers["set-cookie"] || [];
    const cookiePairs = (Array.isArray(setCookies) ? setCookies : [setCookies])
      .map((c) => String(c).split(";")[0]?.trim())
      .filter(Boolean);

    const extractField = (key: string): string | undefined => {
      const escaped = html.match(new RegExp(`${key}\\\\"?:\\\\"([^"\\\\]+)`));
      if (escaped?.[1]) return escaped[1];
      const plain = html.match(new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`));
      return plain?.[1];
    };

    const csrfToken = extractField("csrfToken");
    const clientKey = extractField("client_key");
    const merchantId = extractField("merchant_id") || fallbackMerchantId || this.session?.merchantId;
    const paymentLinkId =
      extractField("payment_link_id") || paymentUrl.replace(/\/+$/, "").split("/").pop() || "";

    if (!paymentLinkId || !clientKey || !merchantId) {
      throw new Error("Gagal membaca metadata Payment Link (client_key / merchant_id / payment_link_id).");
    }

    if (csrfToken) {
      cookiePairs.push(`XSRF-TOKEN=${csrfToken}`);
    }
    const cookieHeader = cookiePairs.join("; ");

    const snapTokenRes = await axios.post<{ message?: string; data?: { snap_token?: string } }>(
      `${GOBIZ_HOSTS.appMidtrans}/payment-links/create-snap-token`,
      {
        payment_link_id: paymentLinkId,
        customer_details: {},
        amount: { value: Math.round(grossAmount), currency: "IDR" },
        client_key: clientKey,
        merchant_id: merchantId,
      },
      {
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Origin: GOBIZ_HOSTS.appMidtrans,
          Referer: paymentUrl,
          "User-Agent": browserUa,
          ...(cookieHeader ? { Cookie: cookieHeader } : {}),
        },
        timeout: 30000,
      },
    );

    const snapToken = snapTokenRes.data?.data?.snap_token;
    if (!snapToken) {
      throw new Error(snapTokenRes.data?.message || "Gagal mendapatkan snap_token dari Midtrans.");
    }

    const payRes = await axios.post<SnapQrisChargeResponse>(
      `${GOBIZ_HOSTS.appMidtrans}/snap/v1/transactions/${encodeURIComponent(snapToken)}/pay`,
      { payment_type: "other_qris" },
      {
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Origin: GOBIZ_HOSTS.appMidtrans,
          Referer: `${GOBIZ_HOSTS.appMidtrans}/snap/v2/vtweb/${encodeURIComponent(snapToken)}`,
          "User-Agent": browserUa,
          ...(cookieHeader ? { Cookie: cookieHeader } : {}),
        },
        timeout: 30000,
      },
    );

    if (!payRes.data?.qr_string) {
      throw new Error(payRes.data?.status_message || "Midtrans tidak mengembalikan qr_string.");
    }

    return {
      ...payRes.data,
      snap_token: snapToken,
      payment_url: paymentUrl,
    };
  }

  /**
   * Convenience: create a single-use Payment Link and immediately issue a server-side Midtrans QRIS.
   */
  async createMidtransDynamicQris(opts: {
    grossAmount: number;
    orderId?: string;
    title?: string;
    note?: string;
    expiryDuration?: number;
  }): Promise<SnapQrisChargeResponse> {
    const orderId = opts.orderId?.trim() || `GOPAYCLI-${Date.now()}`;
    const link = await this.createPaymentLink({
      orderId,
      grossAmount: opts.grossAmount,
      title: opts.title || `Pembayaran ${orderId}`,
      customField1: opts.note,
      usageLimit: 1,
      expiryDuration: opts.expiryDuration,
      expiryUnit: "minutes",
      enabledPayments: ["gopay", "other_qris"],
    });

    const snapQris = await this.createSnapQrisFromPaymentLink(
      link.payment_url,
      opts.grossAmount,
      this.session?.merchantId,
    );

    return {
      ...snapQris,
      payment_link_order_id: link.order_id,
      payment_url: link.payment_url,
    };
  }

  async listPaymentLinks(page = 1, limit = 20): Promise<{
    payment_links: PaymentLinkItem[];
    meta?: { total?: number; current_page?: number; limit?: number; pages?: number };
  }> {
    return this.requestMidtransWithServerKey(
      async (headers) => {
        const res = await this.midtransHttp.get(GOBIZ_PATHS.midtransPaymentLinks, {
          params: { page, limit },
          headers,
        });
        return res.data;
      },
      {
        "X-Service": "payment-sdk/snap",
        "X-Source": "gobiz",
      },
    );
  }

  async getPaymentLink(orderId: string): Promise<PaymentLinkItem> {
    return this.requestMidtransWithServerKey(
      async (headers) => {
        const res = await this.midtransHttp.get<PaymentLinkItem>(
          `${GOBIZ_PATHS.midtransPaymentLinks}/${encodeURIComponent(orderId)}`,
          { headers },
        );
        return res.data;
      },
      {
        "X-Service": "payment-sdk/snap",
        "X-Source": "gobiz",
      },
    );
  }

  async deletePaymentLink(orderId: string): Promise<{ message?: string }> {
    return this.requestMidtransWithServerKey(
      async (headers) => {
        const res = await this.midtransHttp.delete<{ message?: string }>(
          `${GOBIZ_PATHS.midtransPaymentLinks}/${encodeURIComponent(orderId)}`,
          { headers },
        );
        return res.data;
      },
      {
        "X-Service": "payment-sdk/snap",
        "X-Source": "gobiz",
      },
    );
  }

  /**
   * Aggregated payment summary (observed in dash_510.js `/v2/payments/aggregated?summary-graph`)
   */
  async getAggregatedSummary(fromIso: string, toIso: string, merchantId?: string) {
    const clauses: Array<Record<string, unknown>> = [
      { field: "transaction.transaction_time", op: "gte", value: fromIso },
      { field: "transaction.transaction_time", op: "lte", value: toIso },
    ];
    if (merchantId) {
      clauses.push({ field: "transaction.merchant_id", op: "equal", value: merchantId });
    }
    return this.requestWithRefresh(async () => {
      const res = await this.http.post(
        `${GOBIZ_PATHS.paymentsAggregated}?outlets-summary`,
        {
          query: [{ clauses, op: "and" }],
          aggs: {
            by_merchant: {
              terms: {
                field: "transaction.metadata.merchant_cross_reference_id.keyword",
                size: 50,
                order: { "total.value": "desc" },
              },
              aggs: {
                total: { sum: { field: "transaction.real_gross_amount" } },
              },
            },
          },
        },
        { headers: this.apiHeaders() },
      );
      return res.data;
    });
  }

  /**
   * Payout Payable Detail: saldo penjualan QRIS yang siap ditarik/dicairkan
   */
  async getPayableDetail(merchantId?: string): Promise<{
    payable_detail: {
      cutoff_days: number | null;
      cutoff_date: string | null;
      refund_amount: string;
      payable: string;
      total_mdr: string;
      total_refund_mdr: string;
      transaction_fee: string;
      total_fee: string;
      net_amount: string;
      total_settlement: string;
      payout_bank_transfer_fee: string;
      total_adjustment: string;
      adjustments: any[];
      total_gross: string;
      merchant_funded_promo_amount: string;
      midtrans_to_iris_amount: string;
      midtrans_amount: string;
    };
  }> {
    const mId = merchantId || this.session?.merchantId;
    if (!mId) {
      throw new Error("merchantId diperlukan untuk mengambil payable detail.");
    }
    return this.requestWithRefresh(async () => {
      const res = await this.http.get(
        `${GOBIZ_PATHS.merchantsPayableDetail}?merchant_id=${encodeURIComponent(mId)}`,
        { headers: this.apiHeaders() },
      );
      return res.data;
    });
  }

  /**
   * Payout History: riwayat penarikan saldo QRIS / pencairan dana ke rekening bank / GoPay
   */
  async getPayoutHistory(page = 1, per = 20): Promise<{
    payouts: Array<{
      payout_id: string;
      merchant_id: string;
      merchant_name: string | null;
      net_amount: string;
      total_settlement: string | null;
      gross_amount: string;
      refund_amount: string;
      total_fee: string;
      total_mdr: string;
      total_refund_mdr: string;
      transaction_fee: string;
      payout_bank_transfer_fee: string;
      status: string;
      created_at: string;
      cancelled_at: string | null;
      paid_at: string | null;
      account_no: string;
      account_name: string;
      bank_name: string;
      branch_name: string | null;
      requested_at: string;
      origin: string | null;
      origin_payout_id: string | null;
      source: string;
      is_consolidate: boolean;
      merchant_loan_adjustments: any[];
      merchant_funded_promo_amount: string;
      iris_reference_no: string | null;
      iris_failed_error: string | null;
      iris_error_code: string | null;
    }>;
    current_page: number;
    per: number;
    next_page: number | null;
  }> {
    return this.requestWithRefresh(async () => {
      const res = await this.http.get(
        `${GOBIZ_PATHS.merchantsPayouts}?page=${page}&per=${per}`,
        { headers: this.apiHeaders() },
      );
      return res.data;
    });
  }

  /**
   * Ringkasan performa & omzet penjualan (GoBiz Mobile Analytics)
   */
  async getAnalyticsSummary(opts: {
    startTime: string;
    endTime: string;
    merchantId?: string;
  }): Promise<{
    transactions: {
      all_txn_count: number;
      all_gross_amount: number;
      gofood_delivery_txn_count: number;
      gofood_delivery_gross_amount: number;
      gofood_pickup_txn_count: number;
      gofood_pickup_gross_amount: number;
      gofood_catering_txn_count: number;
      gofood_catering_gross_amount: number;
      gomart_txn_count: number;
      gomart_gross_amount: number;
      qris_txn_count: number;
      qris_gross_amount: number;
    };
    orders?: any;
    wallet_transactions?: any;
  }> {
    const mId = opts.merchantId || this.session?.merchantId;
    if (!mId) {
      throw new Error("merchantId diperlukan untuk mengambil summary analytics.");
    }
    return this.requestWithRefresh(async () => {
      const res = await this.http.get(
        `${GOBIZ_HOSTS.gofood}${GOBIZ_PATHS.merchantAnalyticsSummary}?merchant_ids=${encodeURIComponent(mId)}&start_time=${encodeURIComponent(opts.startTime)}&end_time=${encodeURIComponent(opts.endTime)}`,
        { headers: this.apiHeaders() },
      );
      return res.data;
    });
  }

  /**
   * Mutasi transaksi lengkap GoBiz Mobile Analytics (dengan RRN, nama issuer/bank, fee sharing)
   */
  async getAnalyticsTransactions(opts: {
    startTime: string;
    endTime: string;
    merchantId?: string;
    from?: number;
    size?: number;
    statuses?: string[];
  }): Promise<{
    from: number;
    size: number;
    total: number;
    transactions: Array<{
      id: string;
      wallstreet_transaction_id: string;
      gopay_transaction_reference?: string;
      merchant_id: string;
      order_id: string;
      transaction_status: string;
      payment_type: string;
      transaction_time: string;
      settlement_time?: string;
      gross_amount: number;
      real_gross_amount: number;
      currency: string;
      service_type: string;
      transaction_source: string;
      qris_provider_retrieval_reference_number?: string;
      qris_on_us?: boolean;
      qris_provider_aspi_issuer?: string;
      qris_provider_aspi_acquirer?: string;
      expire_time?: string;
      pop_id?: string;
      shares?: any[];
      transaction_history?: any[];
    }>;
  }> {
    const mId = opts.merchantId || this.session?.merchantId;
    if (!mId) {
      throw new Error("merchantId diperlukan untuk mengambil daftar transaksi analytics.");
    }
    const params = new URLSearchParams({
      merchant_ids: mId,
      start_time: opts.startTime,
      end_time: opts.endTime,
      from: String(opts.from ?? 0),
      size: String(opts.size ?? 20),
    });
    if (opts.statuses?.length) {
      for (const st of opts.statuses) {
        params.append("statuses", st);
      }
    }
    return this.requestWithRefresh(async () => {
      const res = await this.http.get(
        `${GOBIZ_HOSTS.gofood}${GOBIZ_PATHS.merchantTransactions}?${params.toString()}`,
        { headers: this.apiHeaders() },
      );
      return res.data;
    });
  }
}

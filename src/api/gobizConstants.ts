// Mobile constants OBSERVED from gobiz-5-59-0.xapk (com.gojek.resto)

export const GOBIZ_HOSTS = {
  api: "https://api.gobiz.co.id",
  gofood: "https://api.gojekapi.com",
  midtrans: "https://api.midtrans.com",
  appMidtrans: "https://app.midtrans.com",
  accounts: "https://accounts.goto-products.com",
} as const;

export const GOBIZ_LITMUS_CLIENT_ID = "gobiz-web";

export const GOBIZ_MOBILE_CLIENT_ID = "go-biz-mobile";
export const GOBIZ_MOBILE_CLIENT_SECRET = process.env.GOBIZ_MOBILE_CLIENT_SECRET;
export const GOBIZ_MOBILE_APP_ID = "com.gojek.resto";
export const GOBIZ_MOBILE_APP_VERSION = "5.59.0";
export const GOBIZ_MOBILE_AUTH_SDK_VERSION = "3.125.0";
export const GOBIZ_MOBILE_CVSDK_VERSION = "3.84.0";

export const GOBIZ_PATHS = {
  token: "/goid/token",
  userMe: "/v1/users/me",
  userConfig: "/goresto/v5/public/users/config",
  merchantsSearch: "/v1/merchants/search",
  merchantById: "/v1/merchants",
  qrisPops: (merchantId: string) => `/gobiz/merchants/${encodeURIComponent(merchantId)}/qris_pops`,
  journalsSearch: "/journals/search",
  paymentsAggregated: "/v2/payments/aggregated",
  merchantTransactions: "/merchant-analytics/v2/merchants/transactions",
  merchantAnalyticsSummary: "/merchant-analytics/v2/merchants/transactions/summary",
  merchantsPayouts: "/v1/merchants/payouts",
  merchantsPayableDetail: "/v1/merchants/payouts/payable_detail",
  midtransPaymentsSearch: "/v1/payments/search",
  midtransPaymentLinks: "/v1/payment-links",
  midtransStatus: (orderId: string) => `/v2/${encodeURIComponent(orderId)}/status`,
  midtransCancel: (orderId: string) => `/v2/${encodeURIComponent(orderId)}/cancel`,
  gotoAuthMethods: "/goto-auth/login/methods",
  gotoAuthAccountList: "/goto-auth/accountlist",
  gotoAuthToken: "/goto-auth/token",
  cvsInitiate: "/cvs/v1/initiate",
  cvsVerify: "/cvs/v1/verify",
} as const;

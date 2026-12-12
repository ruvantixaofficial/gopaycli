import "dotenv/config";

// Constants OBSERVED from GoFoodMerchant.5.26.0.xapk (com.gojek.resto)

export const GOBIZ_HOSTS = {
  api: "https://api.gobiz.co.id",
  gofood: "https://api.gojekapi.com",
  midtrans: "https://api.midtrans.com",
  appMidtrans: "https://app.midtrans.com",
  accounts: "https://accounts.goto-products.com",
  portal: "https://portal.gofoodmerchant.co.id",
} as const;

export const GOBIZ_LITMUS_CLIENT_ID = "gobiz-web";

// Browser GoID login (portal.gofoodmerchant.co.id -> api.gobiz.co.id/goid/*).
// Kept only to refresh sessions created by the earlier web flow; new logins use
// the mobile CVSDK flow below.
export const GOBIZ_WEB_CLIENT_ID = "go-biz-web-new";
export const GOBIZ_WEB_APP_ID = "go-biz-web-dashboard";
export const GOBIZ_WEB_APP_VERSION = "platform-v3.132.0-f584dad1";
export const GOBIZ_WEB_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36";

export const GOBIZ_MOBILE_CLIENT_ID = "go-biz-mobile";
// Client secret shipped in GoFoodMerchant 5.26.0 (`o.onTransitionCancel.ICustomTabsCallback()`).
// Without it every goto-auth request is rejected with
// 401 "Harap perbarui versi aplikasi resmi Anda dan coba masuk lagi".
export const GOBIZ_MOBILE_CLIENT_SECRET =
  process.env.GOBIZ_MOBILE_CLIENT_SECRET ?? "";
export const GOBIZ_MOBILE_APP_ID = "com.gojek.resto";
export const GOBIZ_MOBILE_APP_VERSION = "5.26.0";
export const GOBIZ_MOBILE_AUTH_SDK_VERSION = "3.125.0";
export const GOBIZ_MOBILE_CVSDK_VERSION = "3.84.0";
// The login SDK (LSdkApi) hardcodes its own auth-SDK version in the header
// interceptor (`okio.setVolume`): X-AuthSDK-Version: 3.90.0.
export const GOBIZ_MOBILE_LOGIN_SDK_VERSION = "3.90.0";
// CVSDK "flow" value sent on methods/initiate/verify.
// GoFoodMerchant's login activity (`LSdkGojekBaseActivity`) treats `login_1fa`
// as the first factor; the second factor is `login_2fa`. Using `signup` mints a
// verification token that `/goto-auth/accountlist` rejects as unauthorized.
export const GOBIZ_MOBILE_LOGIN_FLOW = "login_1fa";
export const GOBIZ_MOBILE_2FA_FLOW = "login_2fa";

export const GOBIZ_PATHS = {
  token: "/goid/token",
  goidLoginRequest: "/goid/login/request",
  goidToken: "/goid/token",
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
  cvsMethods: "/cvs/v1/methods",
  cvsInitiate: "/cvs/v1/initiate",
  cvsVerify: "/cvs/v1/verify",
} as const;

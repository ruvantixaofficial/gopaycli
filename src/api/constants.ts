// OBSERVED: GopayMiniAppContainerEnvironment.getBaseUrl()
export type EnvName = "PRODUCTION" | "SANDBOX";

export const CUSTOMER_HOST: Record<EnvName, string> = {
  PRODUCTION: "https://customer.gopayapi.com",
  SANDBOX: "https://customer.sandbox.gopayapi.com",
};

// OBSERVED path literals (UrlProviderImpl + BuildConfig mirrors)
export const PATH = {
  gtfToken: "/v1/identity/gtf-token",
  identityAuth: "/api/v3/partner/identity/auth",
  identityTokenV2: "/v2/identity/token",
  refreshToken: "/goto-auth/token",
  userProfileV1: "/v1/identity/profile",
  userProfileV2: "/v2/identity/profile",
} as const;

// OBSERVED: GET {customerBase}/v1/bank-accounts/validate
// OBSERVED home burst endpoints
export const CUSTOMER_PATHS = {
  walletBalance: "/v1/user/wallet-card/balance",
  paymentBalances: "/v1/payment-options/balances",
  userProfile: "/v1/users/profile",
  kycStatus: "/v2/users/kyc/status",
  validateBank: "/v1/bank-accounts/validate",
  crossSells: "/v2/users/cross-sells",
  redBadges: "/v1/users/red-badges",
  homeScreen: "/bff/v1/screens/gopay-home-v3",
  renderScreen: "/v1/screen/render",
} as const;

// OBSERVED: GET https://api.gojekapi.com/courier/v1/token
export const COURIER_TOKEN_URL = "https://api.gojekapi.com/courier/v1/token";
export const STATIC_ASSET_HOST = "https://static.asset.gopay.co.id";

export interface ApiCredential {
  clientId: string;
  clientSecret: string;
  grantType: string;
  identityTokenBaseUrl: string;
  refreshTokenBaseUrl: string;
  userProfilesBaseUrl: string;
}

// Gojek device headers required by all API calls (names OBSERVED via HTTPToolkit)
export interface DeviceHeaders {
  "x-appversion": string;
  "x-appid": string;
  "x-apptype": string;
  "x-user-type": string;
  "x-deviceos": string;
  "x-phonemake": string;
  "x-phonemodel": string;
  "x-platform": string;
  "x-uniqueid": string;
  "user-agent": string;
  "country-code": string;
  "gojek-country-code": string;
  "gojek-service-area": string;
  "gojek-timezone": string;
  "x-user-locale": string;
  [key: string]: string;
}

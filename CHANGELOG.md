# Changelog

## 0.5.0 — 2026-12-18

- Added online receipts: `client.receipts` with `create`, `get`, `getByExternalId`,
  `markInvoicePaid` and `cancelInvoice`, using a separate lazily minted `receipts` token.
- `receipts.create` needs an `idempotencyKey` option or an `externalId`; with only `externalId`
  the key is `ext-` + first 40 hex of SHA-256(external id) (`externalIdKey`), so a retry never
  creates a duplicate receipt. Neither given is a local `ValidationError`. Mark-paid and cancel
  default to `paid-<id>` / `cancel-<id>`.
- Domain refusals are typed `ReceiptResultError` subclasses (for example
  `RecipientNotFoundError`, `InvoiceClosedError`) with the wire `result` and the receipt.
- `ApiError.body` keeps the raw response body of non-2xx answers.
- Receipts are in beta: they work once Link enables them for your project.
- `receipts.create` requires `currency` (ISO 4217, upper case) and `locale` (BCP 47, for example `en-US`)
  and throws `ValidationError` without them, before any request.
- A business refusal (a response with a `result` code) is final and is no longer retried, even
  with HTTP 429 or 503; gateway errors without a result code are still retried with the same key.
- Examples `receipts-create-sale`, `receipts-refund` and `receipts-invoice`.
- Lowered the minimum supported Node.js version to 20. The SDK only needs global `fetch` and
  Ed25519 in `node:crypto`; CI tests Node.js 20, 22 and 24. Builds and local development still
  use Node.js 24 from `.nvmrc`.
- New examples in a shared layout: `token`, `otp-send` and `login-verify-id-token`. The README
  no longer describes Mini Apps merchant payments; that API is unchanged.

## 0.4.0 — 2026-10-29

- **Breaking:** raised the minimum supported Node.js version to 24.22.1 LTS
  for the October 2026 security fixes. Builds target Node.js 24; local development
  and release automation use `.nvmrc`, and CI tests the minimum and latest 24.x.
- Added Mini Apps merchant payments: create, read, lookup by merchant reference,
  cancel and record fulfillment, with typed requests, responses and contract enums.
- Added a separate lazily minted `payments` token cache, preserving OTP scope behavior.
- Added lossless ProtoJSON int64 handling, durable operation-ID retries and support
  for gateway ProtoJSON errors alongside the existing OTP error format.
- Added Test merchant examples and contract fixtures covering business refusals,
  token scope isolation, refresh and unchanged retry bodies.

## 0.3.0 — 2026-10-24

- Added standalone `LoginClient.verifyIdToken` and UserInfo without a private key:
  EdDSA signature, trusted issuer/client/azp/time validation and required backend
  nonce, bounded concurrent JWKS cache/rotation. Uses the `jose` runtime dependency.
- Added a runnable own-backend example: server challenge, nonce, subject-bound
  profile/phone, opaque app access/refresh tokens, rotation/reuse revocation/logout.

- `client.login.getUserInfo(accessToken)` and `client.miniApps.getUserInfo(accessToken)`
  return typed profile/phone data. Optional `expectedSub` binds to a verified session.
- UserInfo uses a per-call user bearer without app-token exchange, retries,
  redirects or data caching; bounded JSON, cancellation and sanitized errors.

## 0.2.0 — 2026-06-05

- OAuth2 `client_credentials` via `private_key_jwt` (Ed25519) replaces HMAC
  authentication for OTP; credentials use `clientId`, `privateKey`, `baseUrl`.

## 0.1.0

- Initial release.
- `ConsoleClient` with `otp.send(...)`; construct from a key pair, a key file, or key JSON.
- HMAC-signed requests (byte-identical wire contract to the Go SDK), automatic
  idempotency keys, and transparent retries with exponential backoff + jitter.
- Typed error hierarchy: `ApiError`, `AuthenticationError`, `IdempotencyError`,
  `RateLimitError`, `ConnectionError`, `ValidationError`, `ConfigError`.
- ESM + CommonJS builds, first-class TypeScript types, zero runtime dependencies,
  Node.js ≥ 18.

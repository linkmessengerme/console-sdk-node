import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  ApiError, ConsoleClient, InvalidTotalsError, InvoiceClosedError, MiniappNotInProjectError,
  NotInvoiceError, PhoneSendNotAllowedError, ReceiptIdempotencyConflictError, ReceiptKind,
  ReceiptNotFoundError, ReceiptResultError, RecipientLimitError, RecipientNotFoundError,
  RefNotFoundError, RefundExceedsTotalError, SenderNotReadyError, MerchantNotEnabledError,
  PaymentMethod, ValidationError, externalIdKey,
} from "../src/index";

const PEM = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const BASE = "https://api.example.test";
const RECEIPT_ID = "0b6c1d36-9a4e-4d3c-8f55-0a5b1f7a2c10";
const REF = {
  id: RECEIPT_ID, number: "A-1", kind: "RECEIPT_KIND_SALE", state: "paid", revision: 1,
  delivery_status: "queued", verify_url: "https://verify.example/r/abc", issued_at: "2026-12-01T10:00:00Z",
};

function respond(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function setup(status: number, body: unknown, retry = false) {
  const scopes: string[] = [];
  const requests: { url: string; init: RequestInit; body: any; headers: Headers }[] = [];
  const fetchImpl: typeof fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.endsWith("/oauth/v1/token")) {
      scopes.push(new URLSearchParams(String(init.body)).get("scope")!);
      return respond(200, { access_token: "rcpt-token", expires_in: 900 });
    }
    requests.push({ url, init, body: JSON.parse(String(init.body)), headers: new Headers(init.headers) });
    return respond(status, body);
  };
  const client = new ConsoleClient({
    clientId: "test-client", privateKey: PEM, baseUrl: BASE, fetch: fetchImpl,
    retry: retry ? { maxRetries: 2, initialBackoffMs: 1, maxBackoffMs: 1 } : false,
  });
  return { client, scopes, requests };
}

const sale = {
  externalId: "order-1", kind: ReceiptKind.Sale, phone: "+15555550100", currency: "USD", locale: "en-US",
  deliveryFee: 100,
  lines: [{ name: "Tea", qty: 2, unitPrice: 500, amount: "1000" }],
};

describe("receipts", () => {
  it("create sends Idempotency-Key and the receipts scope", async () => {
    const { client, scopes, requests } = setup(200, { result: "CREATE_RECEIPT_RESULT_CODE_OK", receipt: REF });
    const ref = await client.receipts.create(sale);
    expect(scopes).toEqual(["receipts"]);
    const r = requests[0]!;
    expect(r.url).toBe(`${BASE}/sdk/v1/receipts`);
    expect(r.init.method).toBe("POST");
    expect(r.headers.get("Authorization")).toBe("Bearer rcpt-token");
    expect(r.headers.get("Idempotency-Key")).toBe(externalIdKey("order-1"));
    expect(r.headers.get("Idempotency-Key")).toMatch(/^ext-[0-9a-f]{40}$/);
    expect(r.body).toEqual({
      external_id: "order-1", kind: "RECEIPT_KIND_SALE", phone: "+15555550100", currency: "USD", locale: "en-US",
      delivery_fee: "100",
      lines: [{ name: "Tea", qty: 2, unit_price: "500", amount: "1000" }],
    });
    expect(ref).toEqual({
      id: RECEIPT_ID, number: "A-1", kind: "RECEIPT_KIND_SALE", state: "paid", revision: 1,
      deliveryStatus: "queued", verifyUrl: "https://verify.example/r/abc", issuedAt: "2026-12-01T10:00:00Z",
    });
  });

  it("create passes a caller idempotency key through and rejects a bad one before I/O", async () => {
    const { client, requests } = setup(200, { result: "CREATE_RECEIPT_RESULT_CODE_OK", receipt: REF });
    await client.receipts.create(sale, { idempotencyKey: "order-1:v1" });
    expect(requests[0]!.headers.get("Idempotency-Key")).toBe("order-1:v1");
    await expect(client.receipts.create(sale, { idempotencyKey: "bad key" })).rejects.toBeInstanceOf(ValidationError);
    await expect(client.receipts.create(sale, { idempotencyKey: "x".repeat(129) })).rejects.toBeInstanceOf(ValidationError);
    expect(requests).toHaveLength(1);
  });

  it("externalIdKey matches the shared cross-SDK vector", () => {
    expect(externalIdKey("order-42")).toBe("ext-3bf8b157c4238eefe5ae4a66eca81c6b887d4dce");
  });

  it("create without a key or externalId is refused locally, naming both options", async () => {
    const { client, requests } = setup(200, {});
    const { externalId: _drop, ...noExt } = sale;
    const err = await client.receipts.create(noExt).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.message).toContain("idempotencyKey");
    expect(err.message).toContain("externalId");
    expect(requests).toHaveLength(0);
    const ok = setup(200, { result: "CREATE_RECEIPT_RESULT_CODE_OK", receipt: REF });
    await ok.client.receipts.create(noExt, { idempotencyKey: "k-1" });
    expect(ok.requests[0]!.headers.get("Idempotency-Key")).toBe("k-1");
  });

  it("a blank idempotencyKey counts as not given", async () => {
    let s = setup(200, { result: "CREATE_RECEIPT_RESULT_CODE_OK", receipt: REF });
    await s.client.receipts.create({ ...sale, externalId: "order-42" }, { idempotencyKey: "   " });
    expect(s.requests[0]!.headers.get("Idempotency-Key")).toBe("ext-3bf8b157c4238eefe5ae4a66eca81c6b887d4dce");
    const { externalId: _drop, ...noExt } = sale;
    s = setup(200, {});
    const err = await s.client.receipts.create(noExt, { idempotencyKey: "" }).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.message).toContain("externalId");
    expect(s.requests).toHaveLength(0);
    s = setup(200, { result: "CANCEL_INVOICE_RESULT_CODE_OK", receipt: REF });
    await s.client.receipts.cancelInvoice({ receiptId: RECEIPT_ID }, { idempotencyKey: " " });
    expect(s.requests[0]!.headers.get("Idempotency-Key")).toBe(`cancel-${RECEIPT_ID}`);
  });

  it("markInvoicePaid and cancelInvoice default to deterministic keys", async () => {
    let s = setup(200, { result: "MARK_INVOICE_PAID_RESULT_CODE_OK", receipt: REF });
    await s.client.receipts.markInvoicePaid({ receiptId: RECEIPT_ID });
    expect(s.requests[0]!.headers.get("Idempotency-Key")).toBe(`paid-${RECEIPT_ID}`);
    s = setup(200, { result: "CANCEL_INVOICE_RESULT_CODE_OK", receipt: REF });
    await s.client.receipts.cancelInvoice({ receiptId: RECEIPT_ID });
    expect(s.requests[0]!.headers.get("Idempotency-Key")).toBe(`cancel-${RECEIPT_ID}`);
    s = setup(200, { result: "CANCEL_INVOICE_RESULT_CODE_OK", receipt: REF });
    await s.client.receipts.cancelInvoice({ receiptId: RECEIPT_ID }, { idempotencyKey: "mine" });
    expect(s.requests[0]!.headers.get("Idempotency-Key")).toBe("mine");
  });

  it("an unknown kind in a 2xx response is kept, not rejected", async () => {
    const { client } = setup(200, { result: "CREATE_RECEIPT_RESULT_CODE_OK", receipt: { ...REF, kind: "RECEIPT_KIND_FUTURE" } });
    const ref = await client.receipts.create(sale);
    expect(ref.kind).toBe("RECEIPT_KIND_FUTURE");
  });

  it("create maps RECIPIENT_NOT_FOUND to a typed error", async () => {
    const { client } = setup(404, { result: "CREATE_RECEIPT_RESULT_CODE_RECIPIENT_NOT_FOUND" });
    const err = await client.receipts.create(sale).catch((e) => e);
    expect(err).toBeInstanceOf(RecipientNotFoundError);
    expect(err).toBeInstanceOf(ReceiptResultError);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.statusCode).toBe(404);
    expect(err.code).toBe("RECIPIENT_NOT_FOUND");
    expect(err.result).toBe("CREATE_RECEIPT_RESULT_CODE_RECIPIENT_NOT_FOUND");
  });

  it("create maps every refusal to its own class", async () => {
    const cases: [string, number, new (...a: any[]) => Error][] = [
      ["IDEMPOTENCY_CONFLICT", 409, ReceiptIdempotencyConflictError],
      ["RECIPIENT_NOT_FOUND", 404, RecipientNotFoundError],
      ["RECIPIENT_LIMIT", 429, RecipientLimitError],
      ["MERCHANT_NOT_ENABLED", 403, MerchantNotEnabledError],
      ["PHONE_SEND_NOT_ALLOWED", 403, PhoneSendNotAllowedError],
      ["MINIAPP_NOT_IN_PROJECT", 403, MiniappNotInProjectError],
      ["INVALID_TOTALS", 422, InvalidTotalsError],
      ["REF_NOT_FOUND", 422, RefNotFoundError],
      ["REFUND_EXCEEDS_TOTAL", 422, RefundExceedsTotalError],
      ["SENDER_NOT_READY", 503, SenderNotReadyError],
    ];
    for (const [code, status, cls] of cases) {
      const { client } = setup(status, { result: `CREATE_RECEIPT_RESULT_CODE_${code}` });
      const err = await client.receipts.create(sale).catch((e) => e);
      expect(err, code).toBeInstanceOf(cls);
    }
  });

  it("retries a transient gateway 503 with the same key", async () => {
    const { client, requests } = setup(
      503, { code: "ERROR_CODE_UNAVAILABLE", detail: "receipts dependency unavailable; retry the same request" }, true,
    );
    await expect(client.receipts.create(sale)).rejects.toBeInstanceOf(ApiError);
    expect(requests).toHaveLength(3);
    expect(new Set(requests.map((r) => r.headers.get("Idempotency-Key"))).size).toBe(1);
  });

  it("never retries a business refusal, even with a 429 or 503 status", async () => {
    for (const [status, code, Cls] of [
      [429, "RECIPIENT_LIMIT", RecipientLimitError],
      [503, "SENDER_NOT_READY", SenderNotReadyError],
    ] as const) {
      const { client, requests } = setup(status, { result: `CREATE_RECEIPT_RESULT_CODE_${code}` }, true);
      await expect(client.receipts.create(sale)).rejects.toBeInstanceOf(Cls);
      expect(requests).toHaveLength(1);
    }
  });

  it("requires currency and locale before any request", async () => {
    for (const patch of [{ currency: "" }, { currency: "usd" }, { locale: "" }, { locale: "en_US" }]) {
      const { client, requests } = setup(200, {});
      await expect(client.receipts.create({ ...sale, ...patch })).rejects.toBeInstanceOf(ValidationError);
      expect(requests).toHaveLength(0);
    }
  });

  it("markInvoicePaid INVOICE_CLOSED is a typed error keeping the receipt", async () => {
    const { client, requests } = setup(409, { result: "MARK_INVOICE_PAID_RESULT_CODE_INVOICE_CLOSED", receipt: REF });
    const err = await client.receipts
      .markInvoicePaid({ externalId: "inv-1", payment: { method: PaymentMethod.CardOnline, label: "Visa 6411" } })
      .catch((e) => e);
    expect(err).toBeInstanceOf(InvoiceClosedError);
    expect(err.receipt.id).toBe(RECEIPT_ID);
    const r = requests[0]!;
    expect(r.url).toBe(`${BASE}/sdk/v1/receipts/invoices/mark-paid`);
    expect(r.headers.get("Idempotency-Key")).toBeTruthy();
    expect(r.body).toEqual({ external_id: "inv-1", payment: { method: "PAYMENT_METHOD_CARD_ONLINE", label: "Visa 6411" } });
  });

  it("cancelInvoice maps NOT_INVOICE and NOT_FOUND", async () => {
    let s = setup(422, { result: "CANCEL_INVOICE_RESULT_CODE_NOT_INVOICE" });
    await expect(s.client.receipts.cancelInvoice({ receiptId: RECEIPT_ID, reason: "dup" })).rejects.toBeInstanceOf(NotInvoiceError);
    expect(s.requests[0]!.url).toBe(`${BASE}/sdk/v1/receipts/invoices/cancel`);
    expect(s.requests[0]!.body).toEqual({ receipt_id: RECEIPT_ID, reason: "dup" });
    s = setup(404, { result: "CANCEL_INVOICE_RESULT_CODE_NOT_FOUND" });
    await expect(s.client.receipts.cancelInvoice({ externalId: "x" })).rejects.toBeInstanceOf(ReceiptNotFoundError);
  });

  it("requires exactly one reference for mark-paid and cancel", async () => {
    const { client, requests } = setup(200, {});
    await expect(client.receipts.markInvoicePaid({} as any)).rejects.toBeInstanceOf(ValidationError);
    await expect(client.receipts.cancelInvoice({ receiptId: "a", externalId: "b" })).rejects.toBeInstanceOf(ValidationError);
    expect(requests).toHaveLength(0);
  });

  it("get parses lines, string money and delivery_error without a key", async () => {
    const { client, requests } = setup(200, {
      receipt: {
        id: RECEIPT_ID, external_id: "order-1", number: "A-1", kind: "RECEIPT_KIND_INVOICE", state: "awaiting", revision: 3,
        delivery_status: "failed", delivery_error: "PRICE_NOT_SET", verify_url: "", issued_at: "2026-12-01T10:00:00Z",
        currency: "USD", total: "9007199254740993", refunded_total: "250", due_at: "2026-12-31T00:00:00Z",
        lines: [{ name: "Tea", pack: "100 g", qty: 2.5, unit_price: "500", amount: "1250" }],
      },
    });
    const r = await client.receipts.get(RECEIPT_ID);
    expect(requests[0]!.url).toBe(`${BASE}/sdk/v1/receipts/get`);
    expect(requests[0]!.headers.get("Idempotency-Key")).toBeNull();
    expect(requests[0]!.body).toEqual({ receipt_id: RECEIPT_ID });
    expect(r.total).toBe("9007199254740993");
    expect(r.refundedTotal).toBe("250");
    expect(r.deliveryStatus).toBe("failed");
    expect(r.deliveryError).toBe("PRICE_NOT_SET");
    expect(r.dueAt).toBe("2026-12-31T00:00:00Z");
    expect(r.paidAt).toBeUndefined();
    expect(r.lines).toEqual([{ name: "Tea", pack: "100 g", qty: 2.5, unitPrice: "500", amount: "1250" }]);
  });

  it("getByExternalId uses its path", async () => {
    const { client, requests } = setup(200, { receipt: { id: RECEIPT_ID, external_id: "order-1", kind: "RECEIPT_KIND_SALE", total: "10" } });
    const r = await client.receipts.getByExternalId("order-1");
    expect(r.externalId).toBe("order-1");
    expect(requests[0]!.url).toBe(`${BASE}/sdk/v1/receipts/by-external-id`);
    expect(requests[0]!.body).toEqual({ external_id: "order-1" });
  });
});

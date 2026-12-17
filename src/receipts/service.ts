import { createHash } from "node:crypto";
import { ApiError, InvalidResponseError, ValidationError } from "../errors";
import { isValidIdempotencyKey } from "../internal/idempotency";
import type { HttpTransport } from "../internal/transport";
import { RECEIPT_ERROR_CLASSES, ReceiptResultError } from "./errors";
import type {
  CancelInvoiceRequest, CreateReceiptRequest, Int64Input, MarkInvoicePaidRequest,
  PaymentInfo, Receipt, ReceiptLine, ReceiptRef,
} from "./types";

const BASE = "/sdk/v1/receipts";
const MAX_KEY_LEN = 128;
const MIN_INT64 = -9223372036854775808n;
const MAX_INT64 = 9223372036854775807n;
const CURRENCY_RE = /^[A-Z]{3}$/;
const LOCALE_RE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const RESULT_RE = /^(?:CREATE_RECEIPT|MARK_INVOICE_PAID|CANCEL_INVOICE)_RESULT_CODE_([A-Z_]+)$/;

export interface ReceiptWriteOptions {
  /**
   * Idempotency-Key (1-128 of letters, digits, `_`, `-`, `:`). Never random: when omitted,
   * `create` derives it from `externalId` ({@link externalIdKey}) and throws a
   * `ValidationError` if there is neither; mark-paid and cancel use `paid-<receiptId>` /
   * `cancel-<receiptId>`. For `create` the service stores it for 24 hours; mark-paid and cancel
   * are idempotent by state on the server. Reuse it to retry after an uncertain result.
   */
  idempotencyKey?: string;
  signal?: AbortSignal;
}

/**
 * The Idempotency-Key `create` derives from an external id when no key is given:
 * `ext-` + the first 40 lowercase hex characters of SHA-256 of the UTF-8 external id.
 */
export function externalIdKey(externalId: string): string {
  return `ext-${createHash("sha256").update(externalId, "utf8").digest("hex").slice(0, 40)}`;
}

export interface ReceiptReadOptions { signal?: AbortSignal }

/**
 * Online receipts (`client.receipts`, scope `receipts`). Domain refusals throw
 * {@link ReceiptResultError} subclasses (e.g. `RecipientNotFoundError`).
 */
export class ReceiptsService {
  constructor(private readonly transport: HttpTransport) {}

  /** Issues a receipt. Returns the existing one when the same key and body were already stored. */
  async create(req: CreateReceiptRequest, options: ReceiptWriteOptions = {}): Promise<ReceiptRef> {
    if (!req.kind || req.kind === "RECEIPT_KIND_UNSPECIFIED") {
      throw new ValidationError("kind is required");
    }
    if (req.phone && req.miniappSubject) {
      throw new ValidationError("set either phone or miniappSubject, not both");
    }
    if (typeof req.currency !== "string" || !CURRENCY_RE.test(req.currency)) {
      throw new ValidationError("currency is required: an ISO 4217 code in upper case, such as USD");
    }
    if (typeof req.locale !== "string" || req.locale.length > 35 || !LOCALE_RE.test(req.locale)) {
      throw new ValidationError("locale is required: a BCP 47 language tag, such as en-US");
    }
    if (!options.idempotencyKey?.trim() && !req.externalId) {
      throw new ValidationError(
        "receipts.create needs an idempotency key or an externalId: pass options.idempotencyKey or set externalId (the key is then derived from it)",
      );
    }
    const body: Record<string, unknown> = { kind: req.kind };
    if (req.externalId) body.external_id = req.externalId;
    if (req.phone) body.phone = req.phone;
    if (req.miniappSubject) {
      body.miniapp_subject = { app_id: req.miniappSubject.appId, sub: req.miniappSubject.sub };
    }
    if (req.number) body.number = req.number;
    body.currency = req.currency;
    body.locale = req.locale;
    if (req.lines?.length) {
      body.lines = req.lines.map((l) => ({
        name: l.name, ...(l.pack ? { pack: l.pack } : {}), qty: l.qty,
        unit_price: int64Input(l.unitPrice), amount: int64Input(l.amount),
      }));
    }
    if (req.deliveryFee !== undefined) body.delivery_fee = int64Input(req.deliveryFee);
    if (req.discount !== undefined) body.discount = int64Input(req.discount);
    if (req.payment) body.payment = wirePayment(req.payment);
    if (req.purpose) body.purpose = req.purpose;
    if (req.refReceiptId) body.ref_receipt_id = req.refReceiptId;
    if (req.dueAt !== undefined) body.due_at = timeInput(req.dueAt);
    if (req.total !== undefined) body.total = int64Input(req.total);
    return this.write(BASE, body, "OK", options, req.externalId ? externalIdKey(req.externalId) : undefined);
  }

  /** Marks an invoice paid. Idempotent by state: marking a paid invoice again succeeds. */
  async markInvoicePaid(req: MarkInvoicePaidRequest, options: ReceiptWriteOptions = {}): Promise<ReceiptRef> {
    const body: Record<string, unknown> = { ...invoiceRef(req) };
    if (req.payment) body.payment = wirePayment(req.payment);
    if (req.paidAt !== undefined) body.paid_at = timeInput(req.paidAt);
    return this.write(`${BASE}/invoices/mark-paid`, body, "OK", options, `paid-${refSuffix(req)}`);
  }

  /** Cancels an invoice. Idempotent by state. */
  async cancelInvoice(req: CancelInvoiceRequest, options: ReceiptWriteOptions = {}): Promise<ReceiptRef> {
    const body: Record<string, unknown> = { ...invoiceRef(req) };
    if (req.reason) body.reason = req.reason;
    return this.write(`${BASE}/invoices/cancel`, body, "OK", options, `cancel-${refSuffix(req)}`);
  }

  /** Reads a receipt by id. An unknown id (or another merchant's) is an `ApiError` with HTTP 404. */
  async get(receiptId: string, options: ReceiptReadOptions = {}): Promise<Receipt> {
    if (typeof receiptId !== "string" || !receiptId.trim()) throw new ValidationError("receiptId is required");
    return this.read(`${BASE}/get`, { receipt_id: receiptId }, options);
  }

  /** Reads a receipt by the merchant's external id. */
  async getByExternalId(externalId: string, options: ReceiptReadOptions = {}): Promise<Receipt> {
    if (typeof externalId !== "string" || !externalId.trim()) throw new ValidationError("externalId is required");
    return this.read(`${BASE}/by-external-id`, { external_id: externalId }, options);
  }

  private async read(path: string, body: unknown, options: ReceiptReadOptions): Promise<Receipt> {
    const wire = object(await this.transport.doJSON("POST", path, body, { retrySafe: true, signal: options.signal }));
    return decodeReceipt(wire.receipt);
  }

  private async write(
    path: string, body: unknown, okSuffix: string, options: ReceiptWriteOptions, defaultKey: string | undefined,
  ): Promise<ReceiptRef> {
    const key = options.idempotencyKey?.trim() || defaultKey || "";
    if (!key || key.length > MAX_KEY_LEN || !isValidIdempotencyKey(key)) {
      throw new ValidationError("idempotencyKey must be 1-128 characters of letters, digits, '_', '-' or ':'");
    }
    let raw: unknown;
    try {
      raw = await this.transport.doJSON("POST", path, body, { idempotencyKey: key, signal: options.signal });
    } catch (err) {
      throw refusal(err);
    }
    const wire = object(raw);
    const match = typeof wire.result === "string" ? RESULT_RE.exec(wire.result) : null;
    if (!match || match[1] !== okSuffix) throw invalid();
    return decodeRef(wire.receipt);
  }
}

function refusal(err: unknown): unknown {
  if (!(err instanceof ApiError) || !err.body) return err;
  let wire: any;
  try {
    wire = JSON.parse(err.body);
  } catch {
    return err;
  }
  const match = typeof wire?.result === "string" ? RESULT_RE.exec(wire.result) : null;
  if (!match) return err;
  const short = match[1]!;
  const Cls = RECEIPT_ERROR_CLASSES[short] ?? ReceiptResultError;
  let receipt: ReceiptRef | undefined;
  try {
    receipt = wire.receipt == null ? undefined : decodeRef(wire.receipt);
  } catch {
    receipt = undefined;
  }
  return new Cls({
    statusCode: err.statusCode, code: short, message: `receipts refusal ${wire.result}`,
    requestId: err.requestId, body: err.body, result: wire.result, receipt,
  });
}

function refSuffix(req: { receiptId?: string; externalId?: string }): string {
  return req.receiptId ? req.receiptId : externalIdKey(req.externalId!);
}

function invoiceRef(req: { receiptId?: string; externalId?: string }): Record<string, string> {
  const hasId = !!req.receiptId, hasExt = !!req.externalId;
  if (hasId === hasExt) throw new ValidationError("set exactly one of receiptId or externalId");
  return hasId ? { receipt_id: req.receiptId! } : { external_id: req.externalId! };
}

function wirePayment(p: PaymentInfo): Record<string, string> {
  return { method: p.method, ...(p.label ? { label: p.label } : {}) };
}

function int64Input(value: Int64Input): string {
  let n: bigint;
  try {
    if (typeof value === "number") {
      if (!Number.isSafeInteger(value)) throw new Error("unsafe");
      n = BigInt(value);
    } else if (typeof value === "bigint") {
      n = value;
    } else if (typeof value === "string" && /^-?(0|[1-9][0-9]{0,18})$/.test(value)) {
      n = BigInt(value);
    } else {
      throw new Error("format");
    }
  } catch {
    throw new ValidationError("amount must be an int64 (decimal string, bigint or safe integer)");
  }
  if (n < MIN_INT64 || n > MAX_INT64) throw new ValidationError("amount is out of int64 range");
  return n.toString();
}

function timeInput(value: string | Date): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new ValidationError("invalid date");
    return value.toISOString();
  }
  if (typeof value !== "string" || !value) throw new ValidationError("timestamp must be an RFC 3339 string or Date");
  return value;
}

function invalid(): InvalidResponseError { return new InvalidResponseError("invalid receipts response"); }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}
function str(value: unknown, fallback?: string): string {
  if (value == null && fallback !== undefined) return fallback;
  if (typeof value !== "string") throw invalid();
  return value;
}
function optStr(value: unknown): string | undefined { return value == null ? undefined : str(value); }
function num(value: unknown, fallback = 0): number {
  if (value == null) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value)) throw invalid();
  return value;
}
function int64(value: unknown): string {
  if (value == null) return "0";
  if (typeof value !== "string" || !/^-?(0|[1-9][0-9]{0,18})$/.test(value)) throw invalid();
  const n = BigInt(value);
  if (n < MIN_INT64 || n > MAX_INT64) throw invalid();
  return value;
}

function decodeRef(value: unknown): ReceiptRef {
  const r = object(value);
  const id = str(r.id);
  if (!id) throw invalid();
  return {
    id, number: str(r.number, ""), kind: str(r.kind, "RECEIPT_KIND_UNSPECIFIED") as ReceiptRef["kind"],
    state: str(r.state, ""), revision: num(r.revision), deliveryStatus: str(r.delivery_status, ""),
    verifyUrl: str(r.verify_url, ""), issuedAt: optStr(r.issued_at),
  };
}

function decodeLine(value: unknown): ReceiptLine {
  const l = object(value);
  return {
    name: str(l.name, ""), pack: str(l.pack, ""), qty: num(l.qty),
    unitPrice: int64(l.unit_price), amount: int64(l.amount),
  };
}

function decodeReceipt(value: unknown): Receipt {
  const r = object(value);
  const id = str(r.id);
  if (!id) throw invalid();
  if (r.lines != null && !Array.isArray(r.lines)) throw invalid();
  return {
    id, externalId: str(r.external_id, ""), number: str(r.number, ""),
    kind: str(r.kind, "RECEIPT_KIND_UNSPECIFIED") as Receipt["kind"], state: str(r.state, ""),
    revision: num(r.revision), deliveryStatus: str(r.delivery_status, ""),
    deliveryError: str(r.delivery_error, ""), verifyUrl: str(r.verify_url, ""),
    issuedAt: optStr(r.issued_at), currency: str(r.currency, ""), total: int64(r.total),
    refundedTotal: int64(r.refunded_total), dueAt: optStr(r.due_at), paidAt: optStr(r.paid_at),
    lines: ((r.lines as unknown[] | undefined) ?? []).map(decodeLine),
  };
}

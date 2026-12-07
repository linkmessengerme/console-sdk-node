import { ApiError, type ApiErrorInit } from "../errors";
import type { ReceiptRef } from "./types";

export interface ReceiptResultErrorInit extends ApiErrorInit {
  /** Full wire code, e.g. `CREATE_RECEIPT_RESULT_CODE_RECIPIENT_NOT_FOUND`. */
  result: string;
  receipt?: ReceiptRef;
}

/**
 * A domain refusal of a receipts write call (HTTP 4xx/5xx with a `result` code).
 * `code` is the short code (e.g. `RECIPIENT_NOT_FOUND`); each code has its own subclass.
 */
export class ReceiptResultError extends ApiError {
  readonly result: string;
  /** The receipt the service attached to the refusal, if any. */
  readonly receipt?: ReceiptRef;

  constructor(init: ReceiptResultErrorInit) {
    super(init);
    this.result = init.result;
    this.receipt = init.receipt;
  }
}

// Create refusals.
export class ReceiptIdempotencyConflictError extends ReceiptResultError {}
export class RecipientNotFoundError extends ReceiptResultError {}
export class RecipientLimitError extends ReceiptResultError {}
export class MerchantNotEnabledError extends ReceiptResultError {}
export class PhoneSendNotAllowedError extends ReceiptResultError {}
export class MiniappNotInProjectError extends ReceiptResultError {}
export class InvalidTotalsError extends ReceiptResultError {}
export class RefNotFoundError extends ReceiptResultError {}
export class RefundExceedsTotalError extends ReceiptResultError {}
/** Retry later with the same Idempotency-Key. */
export class SenderNotReadyError extends ReceiptResultError {}
// Mark-paid and cancel refusals.
export class ReceiptNotFoundError extends ReceiptResultError {}
export class NotInvoiceError extends ReceiptResultError {}
export class InvoiceClosedError extends ReceiptResultError {}

type ErrorClass = new (init: ReceiptResultErrorInit) => ReceiptResultError;

/** Short code -> class; the same short code is shared by create, mark-paid and cancel prefixes. */
export const RECEIPT_ERROR_CLASSES: Record<string, ErrorClass> = {
  IDEMPOTENCY_CONFLICT: ReceiptIdempotencyConflictError,
  RECIPIENT_NOT_FOUND: RecipientNotFoundError,
  RECIPIENT_LIMIT: RecipientLimitError,
  MERCHANT_NOT_ENABLED: MerchantNotEnabledError,
  PHONE_SEND_NOT_ALLOWED: PhoneSendNotAllowedError,
  MINIAPP_NOT_IN_PROJECT: MiniappNotInProjectError,
  INVALID_TOTALS: InvalidTotalsError,
  REF_NOT_FOUND: RefNotFoundError,
  REFUND_EXCEEDS_TOTAL: RefundExceedsTotalError,
  SENDER_NOT_READY: SenderNotReadyError,
  NOT_FOUND: ReceiptNotFoundError,
  NOT_INVOICE: NotInvoiceError,
  INVOICE_CLOSED: InvoiceClosedError,
};

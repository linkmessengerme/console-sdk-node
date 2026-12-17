/**
 * Online receipts contract. Money is in minor currency units. Like payments, every
 * int64 read from the API is a decimal string (never a JS number); requests also
 * accept `number` (safe integers) and `bigint`.
 */
export type ReceiptInt64 = string;
/** Accepted for request amounts; serialized as a decimal string. */
export type Int64Input = string | number | bigint;

export const ReceiptKind = {
  Unspecified: "RECEIPT_KIND_UNSPECIFIED",
  Sale: "RECEIPT_KIND_SALE",
  Refund: "RECEIPT_KIND_REFUND",
  Invoice: "RECEIPT_KIND_INVOICE",
} as const;
export type ReceiptKind = (typeof ReceiptKind)[keyof typeof ReceiptKind];

export const PaymentMethod = {
  Unspecified: "PAYMENT_METHOD_UNSPECIFIED",
  CashCourier: "PAYMENT_METHOD_CASH_COURIER",
  CardCourier: "PAYMENT_METHOD_CARD_COURIER",
  CardOnline: "PAYMENT_METHOD_CARD_ONLINE",
  LinkBalance: "PAYMENT_METHOD_LINK_BALANCE",
} as const;
export type PaymentMethod = (typeof PaymentMethod)[keyof typeof PaymentMethod];

export interface MiniappSubject {
  appId: string;
  sub: string;
}

export interface ReceiptLineInput {
  name: string;
  pack?: string;
  qty: number;
  unitPrice: Int64Input;
  amount: Int64Input;
}

export interface ReceiptLine {
  name: string;
  pack: string;
  qty: number;
  unitPrice: ReceiptInt64;
  amount: ReceiptInt64;
}

export interface PaymentInfo {
  method: PaymentMethod;
  label?: string;
}

/**
 * Set exactly one of `phone` (E.164, only for merchants allowed to send by phone)
 * or `miniappSubject` for SALE and INVOICE; a REFUND goes to the recipient of the
 * original receipt. `total` is optional with `lines` (it must equal
 * sum(lines) + deliveryFee - discount) and required without them.
 */
export interface CreateReceiptRequest {
  externalId?: string;
  kind: ReceiptKind;
  phone?: string;
  miniappSubject?: MiniappSubject;
  number?: string;
  /** ISO 4217 code in upper case, for example USD. */
  currency: string;
  /** BCP 47 language tag of the receipt text, for example en-US. */
  locale: string;
  lines?: ReceiptLineInput[];
  deliveryFee?: Int64Input;
  discount?: Int64Input;
  payment?: PaymentInfo;
  purpose?: string;
  /** REFUND only: the original receipt id. */
  refReceiptId?: string;
  /** RFC 3339 string or Date. */
  dueAt?: string | Date;
  total?: Int64Input;
}

/** Exactly one of `receiptId` or `externalId`. */
export type InvoiceRef = { receiptId: string; externalId?: undefined } | { externalId: string; receiptId?: undefined };

export type MarkInvoicePaidRequest = InvoiceRef & {
  payment?: PaymentInfo;
  /** Absent means now. */
  paidAt?: string | Date;
};

export type CancelInvoiceRequest = InvoiceRef & { reason?: string };

/** Short view returned by the write routes. */
export interface ReceiptRef {
  id: string;
  number: string;
  kind: ReceiptKind;
  /** paid | awaiting | cancelled | expired | declined | refunded */
  state: string;
  revision: number;
  /** pending | awaiting_consent | queued | sent | delivered | read | failed */
  deliveryStatus: string;
  /** Empty for test receipts. */
  verifyUrl: string;
  issuedAt?: string;
}

/** The merchant's read view of a receipt. The recipient phone is never returned. */
export interface Receipt {
  id: string;
  externalId: string;
  number: string;
  kind: ReceiptKind;
  state: string;
  revision: number;
  deliveryStatus: string;
  /** Why delivery failed (for example PRICE_NOT_SET, VAS_REJECTED); empty otherwise. */
  deliveryError: string;
  verifyUrl: string;
  issuedAt?: string;
  currency: string;
  total: ReceiptInt64;
  refundedTotal: ReceiptInt64;
  dueAt?: string;
  paidAt?: string;
  lines: ReceiptLine[];
}

/**
 * Refunds part of an issued receipt.
 *
 *   LINK_KEY_FILE=./<client_id>.json LINK_RECEIPT_ID=<receipt id> node examples/receipts-refund/index.ts
 *
 * The refund goes to the recipient of the original receipt.
 */
import { ConsoleClient, ReceiptKind, RefNotFoundError, RefundExceedsTotalError } from "@link-apps/console-sdk";

const keyFile = process.env.LINK_KEY_FILE ?? "";
const baseUrl = process.env.LINK_API_BASE_URL || undefined;
const saleId = process.env.LINK_RECEIPT_ID ?? "";

// docs:start main
const client = ConsoleClient.fromKeyFile(keyFile, { baseUrl });

try {
  // No phone or mini app user here: a refund always goes to the original recipient.
  const ref = await client.receipts.create({
    externalId: "order-42-refund-1",
    kind: ReceiptKind.Refund,
    refReceiptId: saleId,
    currency: "USD",
    locale: "en-US",
    lines: [{ name: "Green tea", pack: "100 g", qty: 1, unitPrice: 450, amount: 450 }],
    purpose: "Item out of stock",
  });
  console.log(`refund ${ref.id} number=${ref.number}`);
} catch (err) {
  if (err instanceof RefundExceedsTotalError) throw new Error("the refunds would exceed the original total");
  if (err instanceof RefNotFoundError) throw new Error("no such receipt to refund");
  // An ApiError with HTTP 409 and no result code means the receipt has reached its
  // refund limit and cannot be changed any more.
  throw err;
}
// docs:end main

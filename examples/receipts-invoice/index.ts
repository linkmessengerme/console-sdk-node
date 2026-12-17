/**
 * Issues an invoice, then marks it paid.
 *
 *   LINK_KEY_FILE=./<client_id>.json node examples/receipts-invoice/index.ts
 *
 * An invoice is a receipt the user pays later. Close it with markInvoicePaid
 * once the money arrives, or with cancelInvoice.
 */
import { ConsoleClient, InvoiceClosedError, PaymentMethod, ReceiptKind } from "@link-apps/console-sdk";

const keyFile = process.env.LINK_KEY_FILE ?? "";
const baseUrl = process.env.LINK_API_BASE_URL || undefined;

// docs:start main
const client = ConsoleClient.fromKeyFile(keyFile, { baseUrl });

const invoice = await client.receipts.create({
  externalId: "invoice-1001",
  kind: ReceiptKind.Invoice,
  phone: "+15555550100",
  currency: "USD",
  locale: "en-US",
  lines: [{ name: "Monthly plan", qty: 1, unitPrice: 1500, amount: 1500 }],
  dueAt: new Date(Date.now() + 72 * 3600 * 1000),
});
console.log(`invoice ${invoice.id} state=${invoice.state}`);

// Later, when the payment arrives. Marking it paid again is safe.
try {
  const paid = await client.receipts.markInvoicePaid({
    externalId: "invoice-1001",
    payment: { method: PaymentMethod.CardOnline, label: "Visa 4242" },
  });
  console.log(`invoice ${paid.id} state=${paid.state}`);
} catch (err) {
  if (err instanceof InvoiceClosedError) throw new Error("the invoice was cancelled");
  throw err;
}

// Or, to withdraw it instead:
//   await client.receipts.cancelInvoice({ externalId: "invoice-1001", reason: "Order changed" });
// docs:end main

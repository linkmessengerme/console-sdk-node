/**
 * Sends a sale receipt to a Link user and reads it back.
 *
 *   LINK_KEY_FILE=./<client_id>.json node examples/receipts-create-sale/index.ts
 *
 * Receipts are in beta: they work once Link enables them for your project.
 * Use a Test key file while you integrate.
 */
import {
  ConsoleClient, PaymentMethod, ReceiptKind, RecipientLimitError, RecipientNotFoundError, SenderNotReadyError,
} from "@link-apps/console-sdk";

const keyFile = process.env.LINK_KEY_FILE ?? "";
const baseUrl = process.env.LINK_API_BASE_URL || undefined;

// docs:start main
const client = ConsoleClient.fromKeyFile(keyFile, { baseUrl });

try {
  // Amounts are integers in minor units (cents for USD). The idempotency key is derived
  // from externalId, so repeating this call after a timeout never issues a second receipt.
  const ref = await client.receipts.create({
    externalId: "order-42",
    kind: ReceiptKind.Sale,
    phone: "+15555550100", // or miniappSubject for a user of your mini app
    currency: "USD",
    locale: "en-US",
    lines: [{ name: "Green tea", pack: "100 g", qty: 2, unitPrice: 450, amount: 900 }],
    deliveryFee: 300,
    payment: { method: PaymentMethod.CardOnline, label: "Visa 4242" },
  });
  console.log(`receipt ${ref.id} number=${ref.number} delivery=${ref.deliveryStatus}`);
} catch (err) {
  if (err instanceof RecipientNotFoundError) throw new Error("this phone number has no Link account");
  if (err instanceof RecipientLimitError || err instanceof SenderNotReadyError) {
    throw new Error("not sent; try again later with the same externalId");
  }
  throw err;
}

// Delivery is asynchronous; read the receipt later (or subscribe to receipt webhooks).
const current = await client.receipts.getByExternalId("order-42");
console.log(`total=${current.total} ${current.currency} delivery=${current.deliveryStatus}`);
// docs:end main

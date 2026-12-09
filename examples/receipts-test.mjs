// Build first (`npm run build`), then: node examples/receipts-test.mjs
// Test credentials only: sends a receipt, reads it back and handles a typed refusal.
import { readFileSync } from "node:fs";
import {
  ConsoleClient, ReceiptKind, RecipientNotFoundError, SenderNotReadyError,
} from "@link-apps/console-sdk";

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`set ${name} before running`);
  return value;
}
const key = JSON.parse(readFileSync(required("LINK_TEST_KEY_FILE"), "utf8"));
if (key.environment !== "test") throw new Error("this example requires Test credentials");
const client = ConsoleClient.fromCredentialsJSON(key);
const externalId = required("LINK_ORDER_ID");
try {
  // Without idempotencyKey the key is derived from externalId, so repeating the same call
  // after a timeout or lost response never creates a second receipt.
  const ref = await client.receipts.create({
    externalId,
    kind: ReceiptKind.Sale,
    // Or miniappSubject: { appId, sub }.
    phone: required("LINK_RECIPIENT_PHONE"),
    lines: [{ name: "Tea", qty: 2, unitPrice: "500", amount: "1000" }],
  }, { idempotencyKey: `receipt-${externalId}` });
  console.log(`receipt ${ref.id} state=${ref.state} delivery=${ref.deliveryStatus}`);
  const current = await client.receipts.getByExternalId(externalId);
  console.log(`total=${current.total} ${current.currency} deliveryError=${JSON.stringify(current.deliveryError)}`);
} catch (err) {
  if (err instanceof RecipientNotFoundError) throw new Error("the recipient is not a Link user");
  if (err instanceof SenderNotReadyError) throw new Error("retry later with the same idempotency key");
  throw err;
}

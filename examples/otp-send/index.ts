/**
 * Sends a one-time code through Link.
 *
 *   LINK_KEY_FILE=./<client_id>.json node examples/otp-send/index.ts
 *
 * Your backend generates the code, stores it and checks what the user enters;
 * Link only delivers it.
 */
import { ConsoleClient, Locale } from "@link-apps/console-sdk";

const keyFile = process.env.LINK_KEY_FILE ?? "";
const baseUrl = process.env.LINK_API_BASE_URL || undefined;

// docs:start main
// The key file from Link Console carries the client ID, the private key and the API URL.
const client = ConsoleClient.fromKeyFile(keyFile, { baseUrl });

const res = await client.otp.send(
  { phone: "+15555550100", code: "123456", locale: Locale.English },
  // Reuse the same key when you retry the same message, so it is sent once.
  { idempotencyKey: "signup-42-attempt-1" },
);
console.log(`request_id=${res.requestId} status=${res.status}`);
// docs:end main

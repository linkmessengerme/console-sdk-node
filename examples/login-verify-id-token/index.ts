/**
 * Verifies a Login with Link ID token on your backend.
 *
 *   LINK_CLIENT_ID=<login client id> LINK_ID_TOKEN=<id_token> LINK_NONCE=<nonce> \
 *     node examples/login-verify-id-token/index.ts
 *
 * No private key is needed: the token is checked against Link's published keys.
 */
import { LoginClient } from "@link-apps/console-sdk";

const idToken = process.env.LINK_ID_TOKEN ?? "";
// The nonce your backend issued for this sign-in and saved; consume it once.
const nonce = process.env.LINK_NONCE ?? "";

// docs:start main
// Create one LoginClient at startup and reuse it: it caches Link's signing keys.
const login = new LoginClient({
  issuer: "https://api-sdk.linkmessenger.me",
  clientIds: [process.env.LINK_CLIENT_ID ?? ""], // your iOS, Android and web client IDs
});

const claims = await login.verifyIdToken(idToken, { nonce }); // throws: reject the sign-in
// sub is stable per project: use it as the user's Link ID in your database.
console.log(`sub=${claims.sub} client_id=${claims.clientId}`);
// docs:end main

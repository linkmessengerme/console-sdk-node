/**
 * Prints an access token for curl examples.
 *
 * Reads the key file downloaded from Link Console, signs a private_key_jwt client
 * assertion (EdDSA) and exchanges it at the token endpoint. It uses only Node.js
 * built-ins, so the flow is easy to follow and port.
 *
 *   LINK_KEY_FILE=./<client_id>.json LINK_SCOPE=otp node examples/token/index.ts
 *   TOKEN=$(node examples/token/index.ts)
 */
import { createPrivateKey, randomBytes, sign } from "node:crypto";
import { readFileSync } from "node:fs";

interface KeyFile {
  client_id: string;
  private_key: string;
  api_base_url: string;
  token_url?: string;
  issuer?: string;
}

const key = JSON.parse(readFileSync(process.env.LINK_KEY_FILE ?? "", "utf8")) as KeyFile;
const scope = process.env.LINK_SCOPE || "otp";

// docs:start main
const base = (process.env.LINK_API_BASE_URL || key.api_base_url).replace(/\/+$/, "");
const tokenUrl = key.token_url || `${base}/oauth/v1/token`;
const issuer = key.issuer || base;

const b64url = (data: string | Buffer): string => Buffer.from(data).toString("base64url");

// The client assertion: a JWT signed with the client's private key, valid for 5 minutes.
const now = Math.floor(Date.now() / 1000);
const signingInput = [
  b64url(JSON.stringify({ alg: "EdDSA", typ: "JWT" })),
  b64url(JSON.stringify({
    iss: key.client_id,
    sub: key.client_id,
    aud: issuer,
    iat: now,
    exp: now + 300,
    jti: randomBytes(16).toString("hex"),
  })),
].join(".");
const signature = sign(null, Buffer.from(signingInput), createPrivateKey(key.private_key));
const assertion = `${signingInput}.${b64url(signature)}`;

const res = await fetch(tokenUrl, {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    grant_type: "client_credentials",
    client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
    client_assertion: assertion,
    scope,
  }),
});
const token = (await res.json()) as { access_token?: string; error?: string };
if (!res.ok || !token.access_token) {
  throw new Error(`token request failed: ${res.status} ${token.error ?? ""}`);
}
console.log(token.access_token);
// docs:end main

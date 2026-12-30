import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

/** The Cookie the local copy of staging's data takes for its test admin, verify-admin: the session it keeps, signed with
    the secret the dev server reads from .dev.vars, or in a clone with none the one the config binds (E2E_AUTH_SECRET).
    Two specs write as this account, each what is its own: frame.spec.ts its likes, reading.spec.ts a collection. */
export function adminSession() {
  const token = "tokenadminverify0000000000000000";
  let vars = "";
  try {
    vars = readFileSync(new URL("../.dev.vars", import.meta.url), "utf8");
  } catch {
    /* a clone with no .dev.vars */
  }
  const secret =
    vars.match(/^BETTER_AUTH_SECRET=["']?(.*?)["']?$/m)?.[1] ?? process.env.E2E_AUTH_SECRET ?? "";
  const signature = createHmac("sha256", secret).update(token).digest("base64");
  return { name: "better-auth.session_token", value: encodeURIComponent(`${token}.${signature}`) };
}

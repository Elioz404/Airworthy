// SHA-256 of a UTF-8 string, lowercase hex (SPEC 5). node:crypto is available in the Forge
// Node runtime and is the only import the domain allows.
import { createHash } from "node:crypto";
import { canonicalJson } from "./canonicalJson.js";

export function sha256Hex(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export const hashOf = (value) => sha256Hex(canonicalJson(value));

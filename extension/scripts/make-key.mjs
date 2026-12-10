// Creates the extension's signing key once and writes its PUBLIC half into manifest.json
// ("key"), so the extension ID stays the same on every machine and in the Web Store.
//
//   extension/key.pem  PRIVATE key. Git-ignored. Back it up somewhere safe (a password
//                      manager). Losing it means a new extension ID; leaking it lets someone
//                      publish an extension with Hirelight's ID.
//
// Usage: npm run make-key            (does nothing if key.pem already exists)
//        npm run make-key -- --print (just print the ID from manifest.json)
import { createHash, createPublicKey, generateKeyPairSync } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const keyPath = `${root}key.pem`;
const manifestPath = `${root}manifest.json`;

/** Chrome's extension ID: first 16 bytes of sha256(public key DER), hex digits mapped 0-f -> a-p. */
export function extensionId(publicKeyDer) {
  const hex = createHash("sha256").update(publicKeyDer).digest("hex").slice(0, 32);
  return [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join("");
}

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

if (process.argv.includes("--print")) {
  if (!manifest.key) throw new Error("manifest.json has no key yet: run npm run make-key");
  console.log(extensionId(Buffer.from(manifest.key, "base64")));
  process.exit(0);
}

let pem;
if (existsSync(keyPath)) {
  pem = readFileSync(keyPath, "utf8");
  console.log(`Using the existing ${keyPath}`);
} else {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  pem = privateKey.export({ type: "pkcs8", format: "pem" });
  writeFileSync(keyPath, pem, { mode: 0o600 });
  console.log(`Created ${keyPath} (PRIVATE: back it up, never commit it)`);
}

const der = createPublicKey(pem).export({ type: "spki", format: "der" });
manifest.key = der.toString("base64");
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

const id = extensionId(der);
console.log(`Extension ID: ${id}`);
console.log(`EXTENSION_ORIGINS=chrome-extension://${id}`);

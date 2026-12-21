// Secrets live in the system keyring (via @napi-rs/keyring), never in plain files:
// the macOS Keychain, or the Secret Service (KWallet, GNOME Keyring) on Linux.
import { Entry } from "@napi-rs/keyring";
import { randomBytes } from "node:crypto";

const SERVICE = process.env.NOTESNOOK_MCP_KEYCHAIN_SERVICE || "notesnook-mcp";

export type SecretName = "db-key" | "user-encryption-key" | "session-token";

function entry(name: SecretName) {
  // Without this, Linux silently falls back to the kernel keyring when no Secret
  // Service is running, and those keys are lost on reboot. Ignored on other platforms.
  return new Entry(SERVICE, name, { linux: { store: "secret-service" } });
}

export function getSecret(name: SecretName): string | undefined {
  return entry(name).getPassword() ?? undefined;
}

export function setSecret(name: SecretName, value: string) {
  entry(name).setPassword(value);
}

export function deleteSecret(name: SecretName) {
  const item = entry(name);
  if (item.getPassword() !== null) item.deletePassword();
}

/** Key used to encrypt the local SQLite database (SQLite3MultipleCiphers). */
export function getOrCreateDbKey(create: boolean): string | undefined {
  let key = getSecret("db-key");
  if (!key && create) {
    key = randomBytes(32).toString("hex");
    setSecret("db-key", key);
  }
  return key;
}

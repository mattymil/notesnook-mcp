import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import test from "node:test";

const moduleUrl = new URL("../dist/paths.js", import.meta.url).href;

function defaultDir(platform, xdg) {
  const env = { ...process.env };
  delete env.XDG_DATA_HOME;
  delete env.NOTESNOOK_MCP_DIR;
  if (xdg !== undefined) env.XDG_DATA_HOME = xdg;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e",
    `Object.defineProperty(process, "platform", { value: ${JSON.stringify(platform)} });
     console.log((await import(${JSON.stringify(moduleUrl)})).APP_DIR);`
  ], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

test("data directory follows each platform's convention", () => {
  const linuxDefault = path.join(homedir(), ".local", "share", "notesnook-mcp");
  assert.equal(defaultDir("darwin", "/data"),
    path.join(homedir(), "Library", "Application Support", "notesnook-mcp"));
  assert.equal(defaultDir("linux"), linuxDefault);
  assert.equal(defaultDir("linux", "/data"), "/data/notesnook-mcp");
  assert.equal(defaultDir("linux", "relative"), linuxDefault);
});

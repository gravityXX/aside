// src/statusline.ts
import { readFile } from "node:fs/promises";

// src/copilot.ts
import { dirname, join as join2 } from "node:path";

// src/store.ts
import { homedir } from "node:os";
import { join } from "node:path";
var asideHome = (env = process.env) => env.ASIDE_HOME ?? join(env.COPILOT_HOME ?? join(homedir(), ".copilot"), "aside");

// src/copilot.ts
var bandPath = (home, sessionId) => join2(home, "band", `${sessionId}.txt`);
var MAX_OUTPUT = 16 * 1024 * 1024;

// src/statusline.ts
async function main() {
  let input = "";
  for await (const chunk of process.stdin) input += String(chunk);
  const sessionId = JSON.parse(input).session_id;
  if (typeof sessionId !== "string" || !/^[\w-]+$/.test(sessionId)) {
    return;
  }
  const line = (await readFile(bandPath(asideHome(), sessionId), "utf8")).trim();
  if (line !== "") process.stdout.write(`${line}
`);
}
await main().catch(() => void 0);

import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

/** Load repo-root `.env` / `.env.local`; shell exports take precedence. */
export function loadRepoEnv(repoRoot) {
  for (const name of [".env", ".env.local"]) {
    const p = join(repoRoot, name);
    if (!existsSync(p)) continue;
    for (const line of readFileSync(p, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      if (process.env[key] !== undefined) continue;
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      } else {
        const hash = val.indexOf(" #");
        if (hash !== -1) val = val.slice(0, hash).trim();
      }
      process.env[key] = val;
    }
  }
}

import { join } from "node:path";

const banner = `import { app } from "../../../scripts/app.js";
import { api } from "../../../scripts/api.js";
`;

const result = await Bun.build({
  entrypoints: ["./src/index.ts"],
  outdir: "./web/js",
  naming: "jsonNodes.js",
  format: "esm",
  target: "browser",
  sourcemap: "none",
  minify: false,
});

if (!result.success) {
  for (const log of result.logs) {
    console.error(log);
  }
  process.exit(1);
}

// Prepend ComfyUI imports (Bun banner doesn't reliably inject for ESM)
const outPath = join(import.meta.dir, "web/js/jsonNodes.js");
const built = await Bun.file(outPath).text();
await Bun.write(outPath, banner + built);

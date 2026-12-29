import { build } from "esbuild";
import { mkdir, copyFile } from "node:fs/promises";

await mkdir("dist/web", { recursive: true });
const options = {
  bundle: true,
  format: "esm",
  target: "es2022",
  logLevel: "warning",
};
await Promise.all([
  build({
    ...options,
    entryPoints: ["apps/worker/index.ts"],
    outfile: "dist/worker.mjs",
    platform: "neutral",
    external: ["cloudflare:sockets"],
    mainFields: ["module", "main"],
    minify: true,
  }),
  build({
    ...options,
    entryPoints: {
      mcp: "packages/mcp/index.ts",
      cli: "packages/cli/index.ts",
      sdk: "packages/sdk/index.ts",
    },
    platform: "node",
    outdir: "dist",
    outExtension: { ".js": ".mjs" },
    packages: "external",
  }),
  build({
    ...options,
    entryPoints: {
      app: "apps/web/index.tsx",
      oauth: "apps/web/sources/callback.ts",
    },
    outdir: "dist/web",
    jsx: "automatic",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
  }),
  ...["index.html", "oauth.html", "_headers"].map((file) =>
    copyFile("apps/web/" + file, "dist/web/" + file),
  ),
]);

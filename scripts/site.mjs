import { build, context } from "esbuild";
import { cp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { renderSitePages } from "./site-pages.mjs";

const src = fileURLToPath(new URL("../apps/site", import.meta.url));
const outdir = fileURLToPath(new URL("../dist/site", import.meta.url));
const serve = process.argv.includes("--serve");
const options = {
  entryPoints: [src + "/site.ts", src + "/entry.ts", src + "/site.css"],
  outdir,
  bundle: true,
  minify: true,
  target: "es2022",
  external: ["./assets/*"],
};

// Keep the public site independent from the authenticated mailbox Worker.
if (!serve) await rm(outdir, { recursive: true, force: true });
await cp(src + "/assets", outdir + "/assets", { recursive: true });
await cp(new URL("../apps/brand", import.meta.url), outdir + "/assets", {
  recursive: true,
});
await cp(src + "/_headers", outdir + "/_headers");
await renderSitePages(src, outdir);

if (serve) {
  const ctx = await context(options);
  const { port } = await ctx.serve({
    host: "127.0.0.1",
    port: Number(process.env.PORT || 8824),
    servedir: outdir,
  });
  console.log("Agent Mailroom site · http://127.0.0.1:" + port);
} else {
  await build(options);
}

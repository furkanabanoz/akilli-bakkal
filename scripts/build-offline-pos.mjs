import { build } from "esbuild";
import { createRequire } from "node:module";
import { readFile, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";

await build({
  entryPoints: ["src/offline-entry.tsx"],
  outfile: "public/offline-pos.js",
  bundle: true,
  minify: true,
  platform: "browser",
  format: "iife",
  target: "es2022",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  legalComments: "eof",
  plugins: [{ name: "offline-server-boundaries", setup(builder) {
    builder.onResolve({ filter: /^(next\/navigation|next\/link)$/ }, (args) => ({ path: args.path, namespace: "offline-boundary" }));
    builder.onResolve({ filter: /^\.\/(actions|pos-tools-actions)$/ }, (args) =>
      args.importer.replaceAll("\\", "/").includes("/sales/")
        ? { path: args.path, namespace: "offline-boundary" } : undefined);
    builder.onLoad({ filter: /.*/, namespace: "offline-boundary" }, (args) => ({
      resolveDir: process.cwd(), loader: "js",
      contents: args.path === "next/navigation"
        ? 'const router={refresh(){}}; export const useRouter=()=>router;'
        : args.path === "next/link"
          ? 'import React from "react"; export default function Link(props){return React.createElement("a",props,props.children);}'
          : 'const unavailable=async()=>{throw Error("Bu işlem yalnızca normal online ekranda yapılabilir.")}; export {unavailable as completeSale, unavailable as savePosFavorites, unavailable as collectPosCustomerPayment};',
    }));
  } }],
});

// Reuse the installed Tailwind compiler and the application's stylesheet.
// No external CDN, Next development runtime, or second POS implementation is needed.
const require = createRequire(import.meta.url);
const tailwindRequire = createRequire(require.resolve("@tailwindcss/turbopack"));
const { compile } = tailwindRequire("@tailwindcss/node");
const { Scanner } = tailwindRequire("@tailwindcss/oxide");
const stylesheet = resolve("src/app/globals.css");
const compiler = await compile(await readFile(stylesheet, "utf8"), {
  base: dirname(stylesheet), from: stylesheet, onDependency() {},
});
const scanner = new Scanner({ sources: [{ base: resolve("src"), pattern: "**/*.{ts,tsx}", negated: false }, ...compiler.sources] });
await writeFile("public/offline-pos.css", compiler.build(scanner.scan()) + "\n:root { --font-geist-sans: system-ui, sans-serif; --font-geist-mono: monospace; }\n");

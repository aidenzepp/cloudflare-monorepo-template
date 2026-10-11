import { readFileSync } from "node:fs";
import { createSnippetProvider, defineFernManifest } from "astro-fern";
import { defineFernCollections } from "astro-fern/collections";
import { forgeExtension } from "fern-forge";

/**
 * SDK method addresses read from Forge's generated client instead of guessed names.
 */
const sdkMap = JSON.parse(readFileSync(new URL("../sdk-map.json", import.meta.url), "utf-8"));

/**
 * Generates calling examples for the template's parameter-free GET endpoints.
 */
const snippets = createSnippetProvider({
  cli: {
    label: "CLI preview",
    render: ({ op }) => {
      const entry = Object.values(sdkMap).find(
        (candidate) =>
          candidate.path === op.path && candidate.httpMethod.toLowerCase() === op.method,
      );

      return entry
        ? `bun generated/forge/cli/template.mjs ${entry.accessor.join(" ")} ${entry.method} --base-url http://localhost:8787`
        : null;
    },
    syntax: "bash",
  },
  curl: {
    label: "HTTP",
    render: ({ op }) => `curl -i "http://localhost:8787${op.path}"`,
    syntax: "bash",
  },
  typescript: {
    label: "TypeScript SDK",
    render: ({ op }) => {
      const entry = Object.values(sdkMap).find(
        (candidate) =>
          candidate.path === op.path && candidate.httpMethod.toLowerCase() === op.method,
      );

      return entry
        ? `import { CloudflareApiClient } from './sdk/index.ts';\n\nconst client = new CloudflareApiClient({ environment: 'http://localhost:8787' });\nawait client.${[...entry.accessor, entry.method].join(".")}();`
        : null;
    },
    syntax: "typescript",
  },
});

/**
 * Forge's docs loader generates catalogs, operation artifacts, Markdown, and indexes.
 *
 * @see https://github.com/cloudflare/forge/blob/a4ee81ef8ab7ca7760960d93640cebe5e04ed4ba/packages/astro-fern/README.md
 */
export const collections = defineFernCollections({
  extensions: [forgeExtension()],
  manifest: (_source, { discoverProducts }) =>
    defineFernManifest({
      products: discoverProducts(),
      targets: [
        { id: "curl", kind: "http", label: "HTTP", language: "bash" },
        { id: "typescript", kind: "sdk", label: "TypeScript SDK", language: "typescript" },
        { id: "cli", kind: "cli", label: "CLI preview", language: "bash" },
      ],
    }),
  snippets,
  source: new URL("../openapi.json", import.meta.url),
});

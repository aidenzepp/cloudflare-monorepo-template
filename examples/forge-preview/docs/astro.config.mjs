import cloudflare from "@astrojs/cloudflare";
import astroFern from "astro-fern";
import { defineConfig } from "astro/config";

export default defineConfig({
  adapter: cloudflare({ prerenderEnvironment: "node" }),
  integrations: [astroFern({ routing: { base: "/api", target: "path" } })],
  output: "server",
  server: { host: "127.0.0.1", port: 4327 },
  vite: { cacheDir: ".vite" },
});

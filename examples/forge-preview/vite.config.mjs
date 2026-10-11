import { defineConfig } from "vite-plus";
import core from "ultracite/oxlint/core";
import antiSlop from "ultracite/oxlint/anti-slop";

export default defineConfig({
  lint: {
    extends: [core, antiSlop],
    jsPlugins: ["../../tools/lint-plugin.mjs"],
    rules: { "workspace/no-built-in-try-catch": "error" },
  },
});

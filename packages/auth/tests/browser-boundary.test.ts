import { expect, test } from "bun:test";

/**
 * Server authority must never enter either public browser entry point.
 */
const forbiddenInput =
  /(?:apps\/auth\/|@alchemy\.run\/|\/alchemy\/|\/kysely\/|\/drizzle(?:-orm)?\/|better-auth\/dist\/(?:api|db|adapters|auth)\/)/u;

test("public auth exports bundle for browsers without server or database authority", async () => {
  const result = await Bun.build({
    entrypoints: ["./packages/auth/src/client.ts", "./packages/auth/src/contracts.ts"],
    metafile: true,
    target: "browser",
  });
  expect(result.success).toBe(true);
  expect(result.logs).toEqual([]);
  expect(result.metafile).toBeDefined();

  const inputs = Object.keys(result.metafile?.inputs ?? {});
  expect(inputs.length).toBeGreaterThan(10);
  expect(inputs.some((path) => path.includes("better-auth/dist/client/"))).toBe(true);
  expect(inputs.some((path) => path.includes("effect/dist/"))).toBe(true);
  expect(inputs.filter((path) => forbiddenInput.test(path))).toEqual([]);
  await Promise.all(
    result.outputs.map(async (output) => {
      const code = await output.text();
      expect(code).not.toContain("CloudflareD1");
      expect(code).not.toContain("AuthDb");
    }),
  );
});

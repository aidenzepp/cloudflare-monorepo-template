import { expect } from "bun:test";
import * as Schema from "effect/Schema";

/**
 * Decodes the actual emitted native source-map inventory without source grep.
 */
const SourceMap = Schema.Struct({ sources: Schema.Array(Schema.String) });

/**
 * Asserts isolation from generated provider state and the actual consumer bundle.
 * The caller reads these artifacts immediately after its isolated deployment,
 * preventing a stale bundle from becoming evidence for the current stack.
 *
 * @param consumerState - The native local provider's saved consumer resource state.
 * @param authState - The native local provider's saved auth resource state.
 * @param bundleMap - The source map emitted by Alchemy's actual Worker bundler.
 */
export const assertBindingIsolation = (
  consumerState: string,
  authState: string,
  bundleMap: string,
) => {
  const consumer = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown))(consumerState);
  const auth = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown))(authState);
  const map = Schema.decodeUnknownSync(Schema.fromJsonString(SourceMap))(bundleMap);
  const consumerJson = JSON.stringify(consumer);
  expect(consumerJson).toContain("AuthServiceBindingName");
  expect(consumerJson).toContain("AuthServiceOrigin");
  expect(consumerJson).not.toContain('"type":"d1"');
  expect(consumerJson).toContain('"type":"service"');
  expect(JSON.stringify(auth)).toContain('"type":"d1"');
  expect(JSON.stringify(auth)).toContain("BetterAuthSecret_text");
  expect(consumerJson).not.toContain("BetterAuthSecret");
  expect(JSON.stringify(auth)).toContain("AUTH_ORIGIN");
  expect(map.sources.some((source) => source.includes("packages/auth/src/cloudflare.ts"))).toBe(
    true,
  );
  expect(
    map.sources.filter(
      (source) =>
        source.includes("apps/auth/src/") &&
        !source.endsWith("apps/auth/src/app/worker-resource.ts"),
    ),
  ).toEqual([]);
  expect(map.sources.some((source) => source.includes("@alchemy.run/better-auth"))).toBe(false);
  expect(map.sources.some((source) => source.includes("better-auth/dist/api"))).toBe(false);
};

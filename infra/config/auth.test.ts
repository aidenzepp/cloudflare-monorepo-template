import { expect, test } from "bun:test";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import { authCookieConfig } from "@infra/config/auth";

/**
 * Parses stage-specific cookies from isolated deployment settings.
 *
 * @param stage - The Alchemy stage under test.
 * @param values - Explicit settings without host environment mutation.
 * @returns Decoded cookie scope or its configuration failure.
 */
const decode = (stage: string, values: Record<string, string> = {}) =>
  authCookieConfig(stage).parse(ConfigProvider.fromUnknown(values));

test.each(["dev", "pr-12", "pr-13", "test-auth-u5"])(
  "%s defaults to isolated host-only cookies",
  (stage) => {
    expect(Effect.runSync(decode(stage))).toEqual({
      cookieDomain: "",
      cookiePrefix: `template-auth-${stage}`,
    });
  },
);

test.each(["dev", "pr-12", "test-auth-u5"])(
  "%s rejects inherited production cookie settings",
  (stage) => {
    expect(
      Effect.runSync(Effect.isFailure(decode(stage, { AUTH_COOKIE_DOMAIN: "example.com" }))),
    ).toBe(true);
    expect(
      Effect.runSync(Effect.isFailure(decode(stage, { AUTH_COOKIE_PREFIX: "production-auth" }))),
    ).toBe(true);
  },
);

test("production remains host-only until an explicit parent domain is configured", () => {
  expect(Effect.runSync(decode("prod"))).toEqual({
    cookieDomain: "",
    cookiePrefix: "template-auth-prod",
  });
  expect(
    Effect.runSync(
      decode("prod", { AUTH_COOKIE_DOMAIN: "example.com", AUTH_COOKIE_PREFIX: "company-auth" }),
    ),
  ).toEqual({ cookieDomain: "example.com", cookiePrefix: "company-auth" });
});

test.each(["*.example.com", ".example.com", "com", "EXAMPLE.com"])(
  "rejects invalid parent domain %s",
  (domain) => {
    expect(Effect.runSync(Effect.isFailure(decode("prod", { AUTH_COOKIE_DOMAIN: domain })))).toBe(
      true,
    );
  },
);

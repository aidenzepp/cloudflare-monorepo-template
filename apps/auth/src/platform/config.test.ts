import { expect, test } from "bun:test";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import { makeAuthOptions } from "@auth/app/auth";
import { authRuntimeConfig } from "@auth/platform/config";

/**
 * Decodes isolated auth configuration without mutating the process environment.
 *
 * @param input - The Worker settings to decode.
 * @returns The validated settings or a configuration failure.
 */
const decode = (input: Record<string, string | readonly string[] | undefined>) =>
  authRuntimeConfig("test-u1").parse(ConfigProvider.fromUnknown(input));

test("local defaults use host-only stage-isolated cookies and no sign-in provider", () => {
  const config = Effect.runSync(decode({}));
  const options = makeAuthOptions(config);
  expect(config.cookiePrefix).toBe("template-auth-test-u1");
  expect(options.advanced).not.toHaveProperty("crossSubDomainCookies");
  expect(options).not.toHaveProperty("emailAndPassword");
  expect(options).not.toHaveProperty("socialProviders");
});

test("explicit HTTPS sibling origins can share cookies", () => {
  const config = Effect.runSync(
    authRuntimeConfig("prod").parse(
      ConfigProvider.fromUnknown({
        AUTH_COOKIE_DOMAIN: "example.com",
        AUTH_ORIGIN: "https://auth.example.com",
        AUTH_TRUSTED_ORIGINS: ["https://app.example.com", "https://api.example.com"],
      }),
    ),
  );
  expect(makeAuthOptions(config).advanced.crossSubDomainCookies).toEqual({
    domain: "example.com",
    enabled: true,
  });
});

test.each([
  { AUTH_ORIGIN: "not-an-origin" },
  { AUTH_ORIGIN: "https://auth.example.com/path" },
  { AUTH_ORIGIN: "https://user:password@auth.example.com" },
  { AUTH_ORIGIN: "http://auth.example.com" },
  { AUTH_TRUSTED_ORIGINS: ["https://*.example.com"] },
  { AUTH_COOKIE_PREFIX: "with;delimiter" },
  { AUTH_COOKIE_DOMAIN: "example.com" },
  { AUTH_COOKIE_DOMAIN: "com", AUTH_ORIGIN: "https://auth.example.com" },
  { AUTH_COOKIE_DOMAIN: "other.com", AUTH_ORIGIN: "https://auth.example.com" },
  { AUTH_COOKIE_DOMAIN: ".example.com", AUTH_ORIGIN: "https://auth.example.com" },
  { AUTH_COOKIE_DOMAIN: "*.example.com", AUTH_ORIGIN: "https://auth.example.com" },
  {
    AUTH_COOKIE_DOMAIN: "example.com",
    AUTH_ORIGIN: "https://auth.example.com",
    AUTH_TRUSTED_ORIGINS: ["https://untrusted.other.com"],
  },
])("unsafe supplied auth settings fail rather than fall back: %j", (input) => {
  expect(Effect.runSync(Effect.isFailure(decode(input)))).toBe(true);
});

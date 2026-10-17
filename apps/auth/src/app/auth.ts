import { BetterAuth } from "@alchemy.run/better-auth";
import type { BetterAuthProps } from "@alchemy.run/better-auth";
import { Stage } from "alchemy";
import * as Output from "alchemy/Output";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { authRuntimeConfig } from "@auth/platform/config";
import type { AuthRuntimeConfig } from "@auth/platform/config";

/**
 * Constructs provider-neutral Better Auth options without exposing persistence.
 * Native Alchemy owns the stable signing secret and deploy-only D1 migration
 * Action. CSRF and origin validation retain Better Auth's secure defaults.
 *
 * @param config - Validated Worker configuration for origin and cookie boundaries.
 * @returns Options shared by auth construction and native migration tests.
 * @see https://alchemy.run/better-auth/tutorial/part-1/
 */
export const makeAuthOptions = (config: AuthRuntimeConfig) => {
  const advanced: NonNullable<BetterAuthProps["advanced"]> = {
    cookiePrefix: config.cookiePrefix,
  };

  if (config.cookieDomain !== "") {
    advanced.crossSubDomainCookies = { domain: config.cookieDomain, enabled: true };
  }

  return {
    advanced,
    basePath: "/api/auth",
    baseURL: config.origin.origin,
    telemetry: { enabled: false },
    trustedOrigins: config.trustedOrigins.map((origin) => origin.origin),
  };
};

/**
 * Creates the native authority once during Worker construction.
 */
const makeAuth = Effect.gen(function* makeAuth() {
  // Stage is a deployment service; Output binds its resolved value into the Worker.
  const stageValue = yield* Output.fromEffect(Stage);
  const stage = yield* stageValue;
  const config = yield* authRuntimeConfig(stage);

  return yield* BetterAuth(makeAuthOptions(config));
});

/**
 * Provides the native Effect Better Auth service inside the auth Worker only.
 */
export class Auth extends Context.Service<Auth, Effect.Success<typeof makeAuth>>()(
  "auth/app/Auth",
) {
  static readonly layer = Layer.effect(Auth, makeAuth);
}

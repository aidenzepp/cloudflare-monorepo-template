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
 * Stage is a deployment service carried through a named scalar binding.
 * Output's default binding key includes the Effect's printed source, which
 * changes in the runtime bundle; an explicit name preserves the lookup key.
 *
 * @see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.81/alchemy/src/Output.ts
 */
const makeAuth = Effect.gen(function* makeAuth() {
  const stageValue = yield* Output.named(Output.fromEffect(Stage), "AuthStage");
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

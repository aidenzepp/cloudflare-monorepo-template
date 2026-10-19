import { BetterAuth } from "@alchemy.run/better-auth";
import { oAuthProxy } from "better-auth/plugins";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import { AuthConfig } from "@auth/app/config";
import { AuthEnvironment } from "@auth/features/auth/config";

/**
 * Enables email/password and GitHub authentication beneath /api/auth.
 * Resolve configuration during layer construction so Alchemy discovers its bindings.
 * The host supplies the database; Alchemy provisions the signing secret.
 * Trusted environments share a separate proxy secret, while their databases and
 * signing secrets stay independent. Never share the proxy secret with untrusted previews.
 *
 * @see https://alchemy.run/better-auth/tutorial/part-5/#enable-github
 * @see https://alchemy.run/better-auth/tutorial/part-6/#configure-the-production-origin
 * @see https://better-auth.com/docs/plugins/oauth-proxy
 */
const makeAuth = Effect.gen(function* makeAuth() {
  const config = yield* AuthEnvironment;
  const trustedOrigins = [config.betterAuth.productionURL, ...AuthConfig.trustedOrigins];

  return yield* BetterAuth({
    basePath: AuthConfig.basePath,
    baseURL: {
      allowedHosts: trustedOrigins.map((origin) => new URL(origin).host),
      fallback: config.betterAuth.productionURL,
      protocol: "auto",
    },
    emailAndPassword: { enabled: true },
    plugins: [
      oAuthProxy({
        productionURL: config.betterAuth.productionURL,
        secret: Redacted.value(config.betterAuth.oauthProxy.secret),
      }),
    ],
    socialProviders: {
      github: {
        clientId: config.providers.github.clientId,
        clientSecret: Redacted.value(config.providers.github.clientSecret),
      },
    },
    trustedOrigins,
  });
});

/**
 * Makes the configured Better Auth instance available to handlers and middleware.
 *
 * @see https://alchemy.run/better-auth/tutorial/part-1/#expose-an-effect-service
 */
export class Auth extends Context.Service<Auth, Effect.Success<typeof makeAuth>>()("app/Auth") {
  static readonly layer = Layer.effect(Auth, makeAuth);
}

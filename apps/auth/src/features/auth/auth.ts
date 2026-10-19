import { BetterAuth } from "@alchemy.run/better-auth";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import { AuthConfig } from "@auth/app/config";

/**
 * Enables email/password and GitHub authentication beneath /api/auth.
 * Resolve configuration during layer construction so Alchemy binds both values.
 * The host supplies the database; Alchemy provisions the signing secret.
 *
 * @see https://alchemy.run/better-auth/tutorial/part-5/#enable-github
 */
const makeAuth = Effect.gen(function* makeAuth() {
  const clientId = yield* Config.String("GITHUB_CLIENT_ID");
  const clientSecret = yield* Config.Redacted("GITHUB_CLIENT_SECRET");

  return yield* BetterAuth({
    basePath: AuthConfig.basePath,
    emailAndPassword: { enabled: true },
    socialProviders: {
      github: {
        clientId,
        clientSecret: Redacted.value(clientSecret),
      },
    },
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

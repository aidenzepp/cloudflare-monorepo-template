import { BetterAuth } from "@alchemy.run/better-auth";
import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { AuthConfig } from "@auth/app/config";

/**
 * Enables email/password authentication beneath /api/auth.
 * The host supplies the database; Alchemy provisions the signing secret.
 *
 * @see https://alchemy.run/better-auth/tutorial/part-1/#choose-the-authentication-method
 */
const makeAuth = BetterAuth({
  basePath: AuthConfig.basePath,
  emailAndPassword: { enabled: true },
});

/**
 * Makes the configured Better Auth instance available to handlers and middleware.
 *
 * @see https://alchemy.run/better-auth/tutorial/part-1/#expose-an-effect-service
 */
export class Auth extends Context.Service<Auth, Effect.Success<typeof makeAuth>>()("app/Auth") {
  static readonly layer = Layer.effect(Auth, makeAuth);
}

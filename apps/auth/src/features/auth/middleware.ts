/* oxlint-disable unicorn/throw-new-error -- Schema.TaggedError is a schema class factory. */
import { RuntimeContext } from "alchemy";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as HttpApiMiddleware from "effect/http-api/HttpApiMiddleware";
import { CurrentUser } from "@auth/features/auth/current-user";
import { Auth } from "@auth/features/auth/auth";

/**
 * Reports that the request has no authenticated session.
 */
export class Unauthorized extends Schema.TaggedError<Unauthorized>()(
  "Unauthorized",
  {},
  { httpApiStatus: 401 },
) {}

/**
 * Reports a session lookup failure without exposing database or credential details.
 */
export class AuthenticationUnavailable extends Schema.TaggedError<AuthenticationUnavailable>()(
  "AuthenticationUnavailable",
  {},
  { httpApiStatus: 503 },
) {}

/**
 * Supplies CurrentUser only after a successful session lookup for this request.
 * The Auth service is captured during construction; cookies are read per request.
 * RuntimeContext.phantom adapts the runtime-only service requirement at the
 * middleware boundary while Alchemy supplies the real request context.
 *
 * @see https://alchemy.run/better-auth/tutorial/part-4/#implement-session-authentication
 */
export class Authentication extends HttpApiMiddleware.Service<
  Authentication,
  { provides: CurrentUser }
>()("app/Authentication", { error: [Unauthorized, AuthenticationUnavailable] }) {
  static readonly layer = Layer.effect(
    Authentication,
    Effect.gen(function* makeAuthentication() {
      const auth = yield* Auth;

      return (httpEffect) =>
        Effect.gen(function* authenticateRequest() {
          const session = yield* auth.getSession().pipe(
            Effect.mapError(() => new AuthenticationUnavailable()),
            Effect.catchDefect(() => Effect.fail(new AuthenticationUnavailable())),
            Effect.withSpan("auth.getSession"),
          );

          if (session === null) {
            return yield* Effect.fail(new Unauthorized());
          }

          return yield* Effect.provideService(httpEffect, CurrentUser, {
            email: session.user.email,
            id: session.user.id,
            name: session.user.name,
          });
        }).pipe(Effect.provide(RuntimeContext.phantom));
    }),
  );
}

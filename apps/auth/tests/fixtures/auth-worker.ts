import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Random from "alchemy/Random";
import * as Effect from "effect/Effect";
import * as Clock from "effect/Clock";
import * as Redacted from "effect/Redacted";
import AuthWorkerLive from "@auth/app/worker";
import { AuthWorker } from "@auth/app/worker-resource";
import { AuthDb } from "@auth/platform/database";
import ConsumerWorker from "@auth/../tests/fixtures/consumer-worker";
import { sessionCookie } from "@auth/../tests/fixtures/session-data";

/**
 * Seeds native migrated D1 during deployment without any writable HTTP endpoint.
 */
const Seed = Alchemy.Action(
  "SeedSessionBoundary",
  Effect.gen(function* prepareSeed() {
    const db = yield* Cloudflare.D1.QueryDatabase(yield* AuthDb);

    return Effect.fn("auth.test.seedSessions")(function* seed(input: {
      authUrl: string | undefined;
      secret: Redacted.Redacted;
    }) {
      const now = yield* Clock.currentTimeMillis;
      for (const id of ["alice", "bob", "expired", "revoked", "renew", "renew-error", "signout"]) {
        yield* db
          .prepare(
            'INSERT INTO "user" (id,name,email,"emailVerified","createdAt","updatedAt") VALUES (?,?,?,?,?,?)',
          )
          .bind(id, id, `${id}@example.com`, 1, now, now)
          .run();
        if (id !== "revoked") {
          let expiresAt = now + 604_800_000;
          if (id === "expired") {
            expiresAt = now - 60_000;
          } else if (id.startsWith("renew")) {
            expiresAt = now + 60_000;
          }

          yield* db
            .prepare(
              'INSERT INTO "session" (id,token,"userId","expiresAt","createdAt","updatedAt") VALUES (?,?,?,?,?,?)',
            )
            .bind(
              `session-${id}`,
              `token-${id}`,
              id,
              expiresAt,
              now - 172_800_000,
              now - 172_800_000,
            )
            .run();
        }
      }
      const cookies: Record<string, string> = {};
      for (const id of ["alice", "bob", "expired", "revoked", "renew", "renew-error", "signout"]) {
        cookies[id] = yield* sessionCookie(
          `token-${id}`,
          Redacted.value(input.secret),
          "template-auth-test-auth-u6",
        );
      }

      return cookies;
    });
  }).pipe(Effect.provide(Cloudflare.D1.QueryDatabaseLocal)),
);

/**
 * Runs the unchanged production auth and consumer assembly in one local stack.
 */
export const sessionStack = Alchemy.Stack(
  "template-auth-session-boundary",
  {
    providers: Cloudflare.providers(),
    state: Alchemy.localState(),
  },
  Effect.gen(function* declareSessionStack() {
    const auth = yield* AuthWorker;
    const consumer = yield* ConsumerWorker;
    const secret = yield* Random.Random("BetterAuthSecret");
    const cookies = yield* Seed("Seed", { authUrl: auth.url, secret: secret.text });

    return { authUrl: auth.url, consumerUrl: consumer.url, cookies };
  }).pipe(Effect.provide(AuthWorkerLive)),
);

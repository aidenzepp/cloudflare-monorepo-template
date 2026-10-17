/* oxlint-disable unicorn/throw-new-error -- Schema.TaggedError is a schema class factory. */
import { describe, expect, test } from "bun:test";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { HttpRouter, HttpServer } from "effect/http";
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import { Principal } from "@auth-client/contracts";
import { Authentication, authenticationLayer } from "@auth-client/effect/middleware";
import { CurrentPrincipal } from "@auth-client/effect/principal";
import { AuthServiceUnavailable, RemoteSessions } from "@auth-client/effect/sessions";

/**
 * The two independent Better Auth cookie updates forwarded by the auth authority.
 */
const cookieHeaders = [
  "better-auth.session_token=renewed-secret; Expires=Sun, 01 Nov 2026 00:00:00 GMT; Path=/; HttpOnly; Secure; SameSite=Lax",
  "better-auth.session_data=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax",
];

/**
 * A downstream application error whose encoding occurs outside auth middleware.
 */
class ProjectForbidden extends Schema.TaggedError<ProjectForbidden>()(
  "ProjectForbidden",
  { message: Schema.String },
  { httpApiStatus: 403 },
) {}

/**
 * A downstream application failure must retain auth renewal cookies too.
 */
class ProjectUnavailable extends Schema.TaggedError<ProjectUnavailable>()(
  "ProjectUnavailable",
  { message: Schema.String },
  { httpApiStatus: 500 },
) {}

/**
 * The public fixture intentionally has no authentication middleware.
 */
const publicGroup = HttpApiGroup.make("public").add(
  HttpApiEndpoint.get("health", "/health", { success: Schema.String }),
);

/**
 * The fixture exercises identity injection and native downstream error encoding.
 */
const fixtureApi = HttpApi.make("auth-test").add(
  publicGroup,
  HttpApiGroup.make("private")
    .add(
      HttpApiEndpoint.get("identity", "/identity", { success: Principal }),
      HttpApiEndpoint.get("forbidden", "/forbidden", { error: ProjectForbidden }),
      HttpApiEndpoint.get("unavailable", "/unavailable", { error: ProjectUnavailable }),
    )
    .middleware(Authentication),
);

/**
 * The public handler remains independent of auth transport and principal services.
 */
const publicHandlers = HttpApiBuilder.group(fixtureApi, "public", (group) =>
  group.handle("health", () => Effect.succeed("healthy")),
);

/**
 * Runs an in-memory native HttpApi fixture with scoped handler disposal.
 *
 * @param lookup - The remote validation behavior used by protected endpoints.
 * @param use - The HTTP assertions made while the handler is alive.
 * @returns Completion after assertions and native handler cleanup.
 */
const withFixture = (
  lookup: RemoteSessions["Service"]["lookup"],
  use: (handler: (request: Request) => Promise<Response>) => Promise<void>,
) => {
  const protectedHandlers = HttpApiBuilder.group(fixtureApi, "private", (group) =>
    group
      .handle("identity", () => CurrentPrincipal)
      .handle("forbidden", () => Effect.fail(new ProjectForbidden({ message: "Access denied." })))
      .handle("unavailable", () =>
        Effect.fail(new ProjectUnavailable({ message: "Project service is unavailable." })),
      ),
  ).pipe(
    Layer.provide(
      authenticationLayer.pipe(Layer.provide(Layer.succeed(RemoteSessions, { lookup }))),
    ),
  );

  return Effect.runPromise(
    Effect.acquireUseRelease(
      Effect.sync(() =>
        HttpRouter.toWebHandler(
          HttpApiBuilder.layer(fixtureApi).pipe(
            Layer.provide([publicHandlers, protectedHandlers, HttpServer.layerServices]),
          ),
          { disableLogger: true },
        ),
      ),
      (app) => Effect.tryPromise(() => use(app.handler)),
      (app) => Effect.promise(() => app.dispose()),
    ),
  );
};

/**
 * Constructs an authenticated lookup using the caller's cookie as its user ID.
 *
 * @param headers - Request headers scoped to this lookup.
 * @returns The request's identity and independent response cookie updates.
 */
const lookupIdentity: RemoteSessions["Service"]["lookup"] = (headers) =>
  Effect.succeed({
    principal:
      headers.cookie === undefined
        ? null
        : new Principal({ sessionId: `session-${headers.cookie}`, userId: headers.cookie }),
    setCookie: cookieHeaders,
  });

/**
 * Asserts cookie multiplicity and security attributes on the final native response.
 *
 * @param response - The response produced after native API error encoding.
 */
const expectCookies = (response: Response) => {
  const cookies = response.headers.getSetCookie();
  expect(cookies).toHaveLength(2);
  expect(cookies[0]).toContain("better-auth.session_token=renewed-secret");
  expect(cookies[0]).toContain("HttpOnly");
  expect(cookies[0]).toContain("Secure");
  expect(cookies[0]).toContain("Expires=Sun, 01 Nov 2026");
  expect(cookies[1]).toContain("better-auth.session_data=");
  expect(cookies[1]).toContain("Max-Age=0");
};

describe("request-local authentication middleware", () => {
  test("a public-only API runs without any authentication dependency", async () => {
    const api = HttpApi.make("public-only").add(publicGroup);
    const handlers = HttpApiBuilder.group(api, "public", (group) =>
      group.handle("health", () => Effect.succeed("healthy")),
    );
    await Effect.runPromise(
      Effect.acquireUseRelease(
        Effect.sync(() =>
          HttpRouter.toWebHandler(
            HttpApiBuilder.layer(api).pipe(Layer.provide([handlers, HttpServer.layerServices])),
            { disableLogger: true },
          ),
        ),
        (app) =>
          Effect.tryPromise(async () => {
            const response = await app.handler(new Request("https://api.example.com/health"));
            expect(response.status).toBe(200);
            expect(Schema.decodeUnknownSync(Schema.Json)(await response.json())).toBe("healthy");
          }),
        (app) => Effect.promise(() => app.dispose()),
      ),
    );
  });

  test("public routes never invoke validation", async () => {
    await withFixture(
      () => Effect.die("Public route must not look up sessions"),
      async (handler) => {
        const response = await handler(new Request("https://api.example.com/health"));
        expect(response.status).toBe(200);
        expect(response.headers.getSetCookie()).toEqual([]);
      },
    );
  });

  test("authenticated responses expose only principal IDs and retain renewal cookies", async () => {
    await withFixture(lookupIdentity, async (handler) => {
      const response = await handler(
        new Request("https://api.example.com/identity", { headers: { cookie: "alice" } }),
      );
      expect(response.status).toBe(200);
      expect(Schema.decodeUnknownSync(Schema.Json)(await response.json())).toEqual({
        sessionId: "session-alice",
        userId: "alice",
      });
      expectCookies(response);
    });
  });

  test("anonymous sessions return 401 with clearing cookies", async () => {
    await withFixture(lookupIdentity, async (handler) => {
      const response = await handler(new Request("https://api.example.com/identity"));
      expect(response.status).toBe(401);
      expect(Schema.decodeUnknownSync(Schema.Json)(await response.json())).toEqual({
        _tag: "Unauthenticated",
        message: "Authentication is required.",
      });
      expectCookies(response);
    });
  });

  test("unavailable auth returns 503 and cookies without private state", async () => {
    await withFixture(
      () => Effect.fail(new AuthServiceUnavailable({ reason: "Decode", setCookie: cookieHeaders })),
      async (handler) => {
        const response = await handler(new Request("https://api.example.com/identity"));
        expect(response.status).toBe(503);
        expect(Schema.decodeUnknownSync(Schema.Json)(await response.json())).toEqual({
          _tag: "AuthServiceUnavailable",
          message: "Authentication service is unavailable.",
          reason: "Decode",
        });
        expectCookies(response);
      },
    );
  });

  test("downstream typed errors retain renewal and clearing cookies", async () => {
    await withFixture(lookupIdentity, async (handler) => {
      const response = await handler(
        new Request("https://api.example.com/forbidden", { headers: { cookie: "alice" } }),
      );
      expect(response.status).toBe(403);
      expect(Schema.decodeUnknownSync(Schema.Json)(await response.json())).toEqual({
        _tag: "ProjectForbidden",
        message: "Access denied.",
      });
      expectCookies(response);
    });
  });

  test("downstream typed 500 responses also retain cookie updates", async () => {
    await withFixture(lookupIdentity, async (handler) => {
      const response = await handler(
        new Request("https://api.example.com/unavailable", { headers: { cookie: "alice" } }),
      );
      expect(response.status).toBe(500);
      expect(Schema.decodeUnknownSync(Schema.Json)(await response.json())).toEqual({
        _tag: "ProjectUnavailable",
        message: "Project service is unavailable.",
      });
      expectCookies(response);
    });
  });

  test("concurrent and sequential requests cannot reuse another request's identity", async () => {
    const arrived = Deferred.makeUnsafe<null>();
    let lookups = 0;
    await withFixture(
      Effect.fnUntraced(function* lookup(headers) {
        lookups += 1;
        if (lookups <= 2) {
          if (lookups === 2) {
            yield* Deferred.succeed(arrived, null);
          }

          yield* Deferred.await(arrived);
        }

        return yield* lookupIdentity(headers);
      }),
      async (handler) => {
        const responses = await Promise.all(
          ["alice", "bob"].map((cookie) =>
            handler(new Request("https://api.example.com/identity", { headers: { cookie } })),
          ),
        );
        expect(Schema.decodeUnknownSync(Schema.Json)(await responses[0].json())).toEqual({
          sessionId: "session-alice",
          userId: "alice",
        });
        expect(Schema.decodeUnknownSync(Schema.Json)(await responses[1].json())).toEqual({
          sessionId: "session-bob",
          userId: "bob",
        });

        const anonymous = await handler(new Request("https://api.example.com/identity"));
        expect(anonymous.status).toBe(401);

        const later = await handler(
          new Request("https://api.example.com/identity", { headers: { cookie: "charlie" } }),
        );
        expect(Schema.decodeUnknownSync(Schema.Json)(await later.json())).toEqual({
          sessionId: "session-charlie",
          userId: "charlie",
        });
      },
    );
  });

  test("cancellation interrupts lookup and leaves the next request independent", async () => {
    const started = Deferred.makeUnsafe<null>();
    const interrupted = Deferred.makeUnsafe<null>();
    await withFixture(
      (headers) =>
        headers.cookie === "cancel"
          ? Deferred.succeed(started, null).pipe(
              Effect.andThen(Effect.never),
              Effect.onInterrupt(() => Deferred.succeed(interrupted, null)),
            )
          : lookupIdentity(headers),
      async (handler) => {
        const controller = new AbortController();
        const pending = handler(
          new Request("https://api.example.com/identity", {
            headers: { cookie: "cancel" },
            signal: controller.signal,
          }),
        );
        await Effect.runPromise(Deferred.await(started));
        controller.abort();
        await Effect.runPromise(Deferred.await(interrupted));
        const cancelled = await pending;
        expect(cancelled.status).toBe(499);

        const next = await handler(
          new Request("https://api.example.com/identity", { headers: { cookie: "bob" } }),
        );
        expect(Schema.decodeUnknownSync(Schema.Json)(await next.json())).toEqual({
          sessionId: "session-bob",
          userId: "bob",
        });
      },
    );
  });
});

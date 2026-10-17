import { expect, test } from "bun:test";
import * as Effect from "effect/Effect";
import { Headers, HttpServerResponse } from "effect/http";
import { remoteSessionsFromFetcher } from "@auth-client/cloudflare";
import { RemoteSessions } from "@auth-client/effect/sessions";

test("native fetch bridge forwards request cookies and preserves separate renewal cookies", async () => {
  const seen: string[] = [];
  const layer = remoteSessionsFromFetcher(
    {
      fetch: (request) => {
        seen.push(request.originalUrl, request.headers.cookie ?? "");

        const headers = new globalThis.Headers({ "content-type": "application/json" });
        headers.append("set-cookie", "session=renewed; Path=/; HttpOnly; Secure");
        headers.append("set-cookie", "session_data=updated; Path=/; HttpOnly; Secure");

        return Effect.succeed(HttpServerResponse.fromWeb(new Response("null", { headers })));
      },
    },
    { baseURL: "https://auth.example.com" },
  );
  const result = await Effect.runPromise(
    Effect.gen(function* lookup() {
      const sessions = yield* RemoteSessions;

      return yield* sessions.lookup(Headers.fromInput({ cookie: "session=current" }));
    }).pipe(Effect.provide(layer)),
  );
  expect(seen).toEqual(["https://auth.example.com/api/auth/get-session", "session=current"]);
  expect(result.principal).toBeNull();
  expect(result.setCookie).toHaveLength(2);
  expect(result.setCookie[0]).toContain("session=renewed");
  expect(result.setCookie[1]).toContain("session_data=updated");
});

test("native fetch bridge preserves clearing cookies on an unavailable auth response", async () => {
  const layer = remoteSessionsFromFetcher(
    {
      fetch: () =>
        Effect.succeed(
          HttpServerResponse.fromWeb(
            new Response("unavailable", {
              headers: { "set-cookie": "session=; Path=/; Max-Age=0; HttpOnly" },
              status: 503,
            }),
          ),
        ),
    },
    { baseURL: "https://auth.example.com" },
  );
  const failure = await Effect.runPromise(
    Effect.gen(function* lookup() {
      const sessions = yield* RemoteSessions;

      return yield* sessions.lookup(Headers.empty).pipe(Effect.flip);
    }).pipe(Effect.provide(layer)),
  );
  expect(failure.reason).toBe("Status");
  expect(failure.setCookie).toHaveLength(1);
  expect(failure.setCookie[0]).toContain("Max-Age=0");
});

test("native fetch bridge converts rejected transport into typed unavailability", async () => {
  const layer = remoteSessionsFromFetcher(
    {
      fetch: () => Effect.die(new Error("binding unavailable")),
    },
    { baseURL: "https://auth.example.com" },
  );
  const failure = await Effect.runPromise(
    Effect.gen(function* lookup() {
      const sessions = yield* RemoteSessions;

      return yield* sessions.lookup(Headers.empty).pipe(Effect.flip);
    }).pipe(Effect.provide(layer)),
  );
  expect(failure.reason).toBe("Transport");
});

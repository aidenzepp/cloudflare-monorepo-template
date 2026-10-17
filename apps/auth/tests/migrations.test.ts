import { expect } from "bun:test";
import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Test from "alchemy/Test/Bun";
import { makeSignature } from "better-auth/crypto";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { migrationSecret, migrationStack } from "@auth/../tests/fixtures/migration-auth";
import { testMode } from "@test/config";

/**
 * Rejects cloud-mode overrides before installing any lifecycle hooks.
 */
const dev = Effect.runSync(testMode(true).parse(ConfigProvider.fromEnv()));

/**
 * Owns one local simulator and native deployment state through every revision.
 */
const { test, deploy, destroy, afterAll } = Test.make({
  dev,
  providers: Cloudflare.providers(),
  stage: "test-auth-migrations-u7",
  state: Alchemy.localState(),
});

afterAll(destroy(migrationStack("baseline")));

test(
  "native migration evolution preserves populated D1 identities and refuses unsafe required fields",
  Effect.gen(function* proveMigrationPreservation() {
    const signature = yield* Effect.promise(() =>
      makeSignature("preserved-live-session-token", migrationSecret),
    );
    const cookie = `better-auth.session_token=${encodeURIComponent(`preserved-live-session-token.${signature}`)}`;
    const baseline = yield* deploy(migrationStack("baseline", true));
    expect(baseline.databaseId.startsWith("dev:")).toBe(true);
    expect(baseline.witness.migration.tablesCreated).toBeGreaterThanOrEqual(4);
    expect(baseline.witness.users).toHaveLength(1);
    expect(baseline.witness.sessions).toHaveLength(1);

    const baselineSession = yield* Test.executeWhenReady(
      HttpClientRequest.get(`${baseline.url}/api/auth/get-session?disableRefresh=true`).pipe(
        HttpClientRequest.setHeader("cookie", cookie),
      ),
      { times: 5 },
    );
    expect(yield* baselineSession.json).toMatchObject({
      session: { id: "preserved-session", token: "preserved-live-session-token" },
      user: { id: "preserved-user" },
    });

    const evolved = yield* deploy(migrationStack("additive"));
    expect(evolved.databaseId).toBe(baseline.databaseId);
    expect(evolved.fingerprint).not.toEqual(baseline.fingerprint);
    expect(evolved.witness.users).toEqual(baseline.witness.users);
    expect(evolved.witness.sessions).toEqual(baseline.witness.sessions);
    expect(evolved.witness.columns.map((column) => column.name)).toContain("timezone");
    expect(evolved.witness.schema).toContainEqual({ name: "migrationWitness", type: "table" });
    expect(evolved.witness.schema).toContainEqual({
      name: "migration_witness_label",
      type: "index",
    });
    expect(evolved.witness.migration.tablesCreated).toBe(1);
    expect(evolved.witness.migration.tablesAltered).toBe(1);

    const migratedSession = yield* HttpClient.execute(
      HttpClientRequest.get(`${evolved.url}/api/auth/get-session?disableRefresh=true`).pipe(
        HttpClientRequest.setHeader("cookie", cookie),
      ),
    );
    expect(yield* migratedSession.json).toMatchObject({
      session: { id: "preserved-session", token: "preserved-live-session-token" },
      user: { id: "preserved-user" },
    });

    const repeat = yield* deploy(migrationStack("additive"));
    expect(repeat.databaseId).toBe(baseline.databaseId);
    expect(repeat.fingerprint).toEqual(evolved.fingerprint);
    expect(repeat.witness).toEqual(evolved.witness);

    const forced = yield* deploy(migrationStack("additive"), { force: true });
    expect(forced.witness.migration).toEqual({
      indexesCreated: 0,
      tablesAltered: 0,
      tablesCreated: 0,
    });
    expect(forced.witness.users).toEqual(baseline.witness.users);
    expect(forced.witness.sessions).toEqual(baseline.witness.sessions);

    for (const force of [false, true]) {
      const unsafe = yield* deploy(migrationStack("incompatible"), { force }).pipe(Effect.exit);
      expect(Exit.isFailure(unsafe)).toBe(true);
      if (Exit.isFailure(unsafe)) {
        expect(String(unsafe.cause)).toContain("mandatoryLabel");
      }

      const restored = yield* deploy(migrationStack("additive"), { force: true });
      expect(restored.databaseId).toBe(baseline.databaseId);
      expect(restored.witness.users).toEqual(baseline.witness.users);
      expect(restored.witness.sessions).toEqual(baseline.witness.sessions);
      expect(restored.witness.columns.map((column) => column.name)).not.toContain("mandatoryLabel");
    }
  }),
  { timeout: 120_000 },
);

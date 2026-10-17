import { BetterAuth } from "@alchemy.run/better-auth";
import { CloudflareD1 } from "@alchemy.run/better-auth/CloudflareD1";
import type { MigrateOutput } from "@alchemy.run/better-auth/Migrate";
import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Output from "alchemy/Output";
import type { ResourceLike } from "alchemy/Resource";
import * as Schema from "effect/Schema";
import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth";
import * as Effect from "effect/Effect";

/**
 * Signs only the local fixture session; production never imports this secret.
 */
export const migrationSecret = "test-only-migration-witness-secret-at-least-32-characters";

/**
 * Identifies the sequential configurations applied to one preserved local D1.
 */
export type MigrationVersion = "baseline" | "additive" | "incompatible";

/**
 * Adds a test-only plugin table and a named index through Better Auth's schema.
 */
const migrationPlugin = {
  id: "migration-witness",
  schema: {
    migrationWitness: {
      fields: { label: { required: true, type: "string" } },
      indexes: [{ fields: ["label"], name: "migration_witness_label" }],
    },
  },
} satisfies BetterAuthPlugin;

/**
 * Constructs schema evolution without enabling a production identity provider.
 *
 * @param version - The schema revision deployed to the same resource identity.
 * @returns Better Auth options interpreted by the installed native migrator.
 */
const migrationOptions = (version: MigrationVersion): BetterAuthOptions => {
  const options: BetterAuthOptions = { secret: migrationSecret, telemetry: { enabled: false } };
  if (version === "baseline") {
    return options;
  }

  const additionalFields: NonNullable<NonNullable<BetterAuthOptions["user"]>["additionalFields"]> =
    {
      timezone: { required: false, type: "string" },
    };
  if (version === "incompatible") {
    additionalFields.mandatoryLabel = { required: true, type: "string" };
  }

  options.plugins = [migrationPlugin];
  options.user = { additionalFields };

  return options;
};

/**
 * Constructs the native auth host with stable Worker and D1 identities.
 * Runtime uses the baseline schema subset; only deploy-time migration options
 * evolve, so this fixture does not expose a schema-editing HTTP endpoint.
 *
 * @param version - The configuration evaluated during stack construction.
 * @returns A native Worker whose migration output gates deployment.
 */
const migrationWorker = (version: MigrationVersion) =>
  Cloudflare.Worker(
    "MigrationAuth",
    { compatibility: { flags: ["nodejs_compat"] }, main: import.meta.url },
    Effect.gen(function* constructMigrationAuth() {
      const auth = yield* BetterAuth(migrationOptions(version));

      return { fetch: auth.fetch };
    }).pipe(Effect.provide(CloudflareD1(Cloudflare.D1.Database("AuthMigrationDb")))),
  );

/**
 * Provides the bundle entry point without exposing fixture writes over HTTP.
 */
export default migrationWorker("baseline");

/**
 * Declares the same stack, stage, database, and migration Action for every revision.
 * The native BetterAuth API intentionally hides its migration result. This test
 * reads the registered Action and uses Alchemy's own Output expression, exactly as
 * Action.ts does, to order fixture DML and expose native change counts. It does
 * not implement migration SQL or replace the installed native migration runner.
 *
 * @param version - The schema revision applied without changing resource identity.
 * @param seed - Whether this first deployment inserts the preservation witness.
 * @returns A local stack exposing database identity, native counts, and saved data.
 * @see https://alchemy.run/better-auth/guides/migrations/
 */
export const migrationStack = (version: MigrationVersion, seed = false) =>
  Alchemy.Stack(
    "cloudflare-monorepo-template-auth-migration-tests",
    { providers: Cloudflare.providers(), state: Alchemy.localState() },
    Effect.gen(function* declareMigrationWitness() {
      const worker = yield* migrationWorker(version);
      const db = yield* Cloudflare.D1.Database("AuthMigrationDb");
      const stack = yield* Alchemy.Stack;
      const action = Object.values(stack.actions).find(
        (item) => item.Type === "BetterAuth.Migrate",
      );
      if (action === undefined) {
        return yield* Effect.die(new Error("Native BetterAuth.Migrate action was not registered"));
      }

      // SAFETY: beta.81 Action.ts itself uses Output.of(action), whose public
      // signature only admits ResourceLike. The selected native action resolves
      // exactly MigrateOutput; no execution or schema mutation is replaced here.
      // oxlint-disable-next-line anti-slop/no-chained-type-assertions, typescript/no-unsafe-type-assertion
      const source = action as unknown as ResourceLike;
      const migration = new Output.ResourceExpr<MigrateOutput>(source);
      const fingerprint = yield* Schema.decodeUnknownEffect(
        Schema.Struct({
          provider: Schema.String,
          schema: Schema.String,
        }),
      )(action.Input).pipe(Effect.orDie);

      const Inspect = Alchemy.Action(
        "InspectMigrationWitness",
        Effect.gen(function* prepareWitnessInspection() {
          const query = yield* Cloudflare.D1.QueryDatabase(db);

          return Effect.fn("auth.test.inspectMigration")(function* inspectMigration(input: {
            migration: MigrateOutput;
            seed: boolean;
            version: MigrationVersion;
          }) {
            if (input.seed) {
              yield* query
                .prepare(
                  'INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?)',
                )
                .bind(
                  "preserved-user",
                  "Preserved User",
                  "preserved@example.com",
                  1,
                  1_780_000_000_000,
                  1_780_000_000_000,
                )
                .run();
              yield* query
                .prepare(
                  'INSERT INTO "session" (id, token, "userId", "expiresAt", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?)',
                )
                .bind(
                  "preserved-session",
                  "preserved-live-session-token",
                  "preserved-user",
                  4_102_444_800_000,
                  1_780_000_000_000,
                  1_780_000_000_000,
                )
                .run();
            }

            const users = yield* query
              .prepare('SELECT id, name, email FROM "user" ORDER BY id')
              .all();
            const sessions = yield* query
              .prepare('SELECT id, token, "userId", "expiresAt" FROM "session" ORDER BY id')
              .all();
            const columns = yield* query
              .prepare('PRAGMA table_info("user")')
              .all<{ name: string }>();
            const schema = yield* query
              .prepare(
                "SELECT type, name FROM sqlite_master WHERE type IN ('table', 'index') ORDER BY name",
              )
              .all<{ type: string; name: string }>();

            return {
              columns: columns.results,
              migration: input.migration,
              schema: schema.results,
              sessions: sessions.results,
              users: users.results,
            };
          });
        }).pipe(Effect.provide(Cloudflare.D1.QueryDatabaseLocal)),
      );
      const witness = yield* Inspect("Witness", { migration, seed, version });

      return { databaseId: db.databaseId, fingerprint, url: worker.url, witness };
    }),
  );

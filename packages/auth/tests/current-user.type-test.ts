import * as Effect from "effect/Effect";
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import { Principal } from "@auth-client/contracts";
import { Authentication } from "@auth-client/effect/middleware";
import { CurrentUser } from "@auth-client/effect/current-user";

/**
 * A protected domain operation requires a validated identity in its environment.
 */
const protectedOperation = CurrentUser.pipe(Effect.map((principal) => principal.userId));

// @ts-expect-error A protected operation cannot run without CurrentUser.
const environmentFree: Effect.Effect<string> = protectedOperation;

void environmentFree;

/**
 * The correctly declared dependency preserves type-safe operation composition.
 */
const requiresCurrentUser: Effect.Effect<string, never, CurrentUser> = protectedOperation;

void requiresCurrentUser;

/**
 * Native middleware declares the principal it supplies to protected handlers.
 */
const api = HttpApi.make("current-user-type-witness").add(
  HttpApiGroup.make("private")
    .add(HttpApiEndpoint.get("identity", "/identity", { success: Principal }))
    .middleware(Authentication),
);

/**
 * Handler construction accepts CurrentUser through native middleware metadata.
 */
const handlers = HttpApiBuilder.group(api, "private", (group) =>
  group.handle("identity", () => CurrentUser),
);

void handlers;

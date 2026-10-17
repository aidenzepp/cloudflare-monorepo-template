import * as Effect from "effect/Effect";
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import { Principal } from "@auth-client/contracts";
import { Authentication } from "@auth-client/effect/middleware";
import { CurrentPrincipal } from "@auth-client/effect/principal";

/**
 * A protected domain operation requires a validated identity in its environment.
 */
const protectedOperation = CurrentPrincipal.pipe(Effect.map((principal) => principal.userId));

// @ts-expect-error A protected operation cannot run without CurrentPrincipal.
const environmentFree: Effect.Effect<string> = protectedOperation;

void environmentFree;

/**
 * The correctly declared dependency preserves type-safe operation composition.
 */
const requiresPrincipal: Effect.Effect<string, never, CurrentPrincipal> = protectedOperation;

void requiresPrincipal;

/**
 * Native middleware declares the principal it supplies to protected handlers.
 */
const api = HttpApi.make("principal-type-witness").add(
  HttpApiGroup.make("private")
    .add(HttpApiEndpoint.get("identity", "/identity", { success: Principal }))
    .middleware(Authentication),
);

/**
 * Handler construction accepts CurrentPrincipal through native middleware metadata.
 */
const handlers = HttpApiBuilder.group(api, "private", (group) =>
  group.handle("identity", () => CurrentPrincipal),
);

void handlers;

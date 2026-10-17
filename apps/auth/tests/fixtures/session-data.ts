import * as Effect from "effect/Effect";
import { makeSignature } from "better-auth/crypto";

/**
 * Signs fixture tokens using the actual deployed auth authority's secret.
 *
 * @param token - The token inserted only by the deploy-time fixture action.
 * @param secret - The native random secret from this isolated test stack.
 * @param prefix - The stage-isolated cookie prefix used by the auth Worker.
 * @returns The wire cookie accepted by Better Auth's real session handler.
 */
export const sessionCookie = (token: string, secret: string, prefix: string) =>
  Effect.promise(
    async () =>
      `${prefix}.session_token=${encodeURIComponent(`${token}.${await makeSignature(token, secret)}`)}`,
  );

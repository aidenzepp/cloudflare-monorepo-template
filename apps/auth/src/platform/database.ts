import * as Cloudflare from "alchemy/Cloudflare";

/**
 * Owns the identity database, bound only to the auth Worker.
 * Better Auth's native migration Action owns its schema; application databases
 * reference user identities by value instead of sharing this binding.
 *
 * @see https://alchemy.run/better-auth/databases/cloudflare-d1/
 */
export const AuthDb = Cloudflare.D1.Database("AuthDb");

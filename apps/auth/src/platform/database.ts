import * as Cloudflare from "alchemy/Cloudflare";

/**
 * Stores Better Auth's users, sessions, accounts, and verification records.
 * Alchemy's Better Auth integration owns the schema migrations.
 *
 * @see https://alchemy.run/better-auth/tutorial/part-1/#declare-the-database
 */
export const AuthDb = Cloudflare.D1.Database("AuthDb");

import { createAuthClient } from "better-auth/client";

/**
 * Calls Better Auth on the page's origin using the default /api/auth base path.
 * Browser code receives no database credentials or server signing secret.
 *
 * @see https://alchemy.run/better-auth/tutorial/part-3/#create-the-client
 */
export const authClient = createAuthClient();

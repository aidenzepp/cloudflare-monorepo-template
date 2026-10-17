import { createAuthClient as createBetterAuthClient } from "better-auth/client";

/**
 * Constructs the stock browser SDK for the shared auth authority.
 * All normal Better Auth operations and inferred response types remain available;
 * availability of a sign-in method is determined by the server configuration.
 *
 * @param options - The public connection settings for the auth authority.
 * @param options.baseURL - The canonical auth origin, such as https://auth.example.com.
 * @returns The framework-neutral SDK with cross-origin credentials included.
 * @see https://alchemy.run/better-auth/tutorial/part-3/
 */
export const createAuthClient = (options: { readonly baseURL: string }) =>
  createBetterAuthClient({
    baseURL: options.baseURL,
    fetchOptions: { credentials: "include" },
  });

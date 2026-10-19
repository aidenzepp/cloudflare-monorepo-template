/**
 * Owns auth configuration shared by service initialization and HTTP routing.
 */
export const AuthConfig = {
  basePath: "/api/auth",
  trustedOrigins: ["http://localhost:1337"],
} as const;

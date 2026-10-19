# Auth

A standalone authentication application with an `AuthApi` Worker, D1 `AuthDb`, and an Effect `Auth` service with email/password enabled. The Worker currently returns `Ready`; the auth HTTP endpoints are not mounted yet.

Run from the repository root:

```sh
bun run dev:auth
```

Use the URL printed by Alchemy and verify it with `curl`. The command selects `infra/stacks/auth.ts` and stage `dev`. The stack name derives from the shared project identity as `${Project.stackName}-auth`. This stack uses `Alchemy.localState()`; preserve `.alchemy/` to retain resource identities and the signing secret. It is separate from the root API stack and its deployment workflow.

| Responsibility       | Location                     |
| -------------------- | ---------------------------- |
| D1 database          | `src/platform/database.ts`   |
| Auth service         | `src/features/auth/auth.ts`  |
| Worker assembly      | `src/app/worker.ts`          |
| Infrastructure stack | `../../infra/stacks/auth.ts` |

The `@auth/*` alias follows the template's import conventions. The Better Auth integration matches the pinned Alchemy release, and the Worker compatibility date matches the template's local workerd support. Alchemy owns the D1 binding, signing secret, and schema migrations; no custom adapter or auth tables are needed.

`bun test apps/auth` provisions the real Worker and D1 in local emulation, checks the readiness response, and destroys the test resources. Its stack and stage are separate from development state.

Based on [Alchemy's Better Auth guide, Part 1](https://alchemy.run/better-auth/tutorial/part-1/).

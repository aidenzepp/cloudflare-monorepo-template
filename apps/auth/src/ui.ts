/* oxlint-disable typescript/no-non-null-assertion -- public/index.html defines these required elements before loading this module. */
/* oxlint-disable promise/prefer-await-to-then -- Tutorial event handlers catch rejected promises; built-in try/catch is prohibited here. */
import { authClient } from "@auth/client";
import * as Schema from "effect/Schema";

/**
 * Decodes the text fields provided by the sign-in form.
 */
const Credentials = Schema.Struct({
  email: Schema.String,
  name: Schema.String,
  password: Schema.String,
});

/**
 * Reads credentials from the form owned by public/index.html.
 */
const form = document.querySelector<HTMLFormElement>("#auth-form")!;

/**
 * Announces auth results as text rather than interpreting server messages as HTML.
 */
const status = document.querySelector<HTMLParagraphElement>("#status")!;

/**
 * Displays the result of the latest auth operation.
 *
 * @param message - The user-facing status returned by an auth action.
 */
const show = (message: string) => {
  status.textContent = message;
};

/**
 * Reads the entered credentials when an action starts.
 *
 * @returns The name, email, and password currently entered in the form.
 */
const credentials = () =>
  Schema.decodeUnknownSync(Credentials)(Object.fromEntries(new FormData(form)));

/**
 * Creates an account after validating the form and requiring a nonblank name.
 *
 * @returns Completion after displaying the account or Better Auth's error.
 */
const signUp = async () => {
  if (!form.reportValidity()) {
    return;
  }

  const input = credentials();

  if (!input.name.trim()) {
    show("Enter a name to create an account.");

    return;
  }

  const { data, error } = await authClient.signUp.email(input);
  show(error ? (error.message ?? "Sign-up failed") : `Created ${data.user.email}`);
};

/**
 * Signs in with the email and password entered in the form.
 *
 * @returns Completion after displaying the signed-in account or auth error.
 */
const signIn = async () => {
  const { email, password } = credentials();
  const { data, error } = await authClient.signIn.email({ email, password });
  show(error ? (error.message ?? "Sign-in failed") : `Signed in as ${data.user.email}`);
};

/**
 * Reads the server-authoritative session using the browser's session cookie.
 *
 * @returns Completion after displaying the account, signed-out state, or error.
 */
const readSession = async () => {
  const { data, error } = await authClient.getSession();
  if (error) {
    show(error.message ?? "Session lookup failed");

    return;
  }

  show(data ? `Signed in as ${data.user.email}` : "Signed out");
};

/**
 * Revokes the server session and clears its browser cookie through Better Auth.
 *
 * @returns Completion after displaying the signed-out state or auth error.
 */
const signOut = async () => {
  const { error } = await authClient.signOut();
  show(error ? (error.message ?? "Sign-out failed") : "Signed out");
};

document.querySelector("#sign-up")!.addEventListener("click", () => {
  void signUp().catch(() => {
    show("Unable to reach the server.");
  });
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void signIn().catch(() => {
    show("Unable to reach the server.");
  });
});

document.querySelector("#session")!.addEventListener("click", () => {
  void readSession().catch(() => {
    show("Unable to reach the server.");
  });
});

document.querySelector("#sign-out")!.addEventListener("click", () => {
  void signOut().catch(() => {
    show("Unable to reach the server.");
  });
});

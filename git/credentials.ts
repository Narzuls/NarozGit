import { execFile } from "node:child_process";

export type BrowserProviderId = "github" | "gitlab" | "azure" | "bitbucket";
export type StoredCredential = { username: string; password: string };

const HOSTS: Record<BrowserProviderId, string> = {
  github: "github.com",
  gitlab: "gitlab.com",
  azure: "dev.azure.com",
  bitbucket: "bitbucket.org",
};
const SIGN_IN_TIMEOUT_MILLISECONDS = 300_000;
const STATUS_TIMEOUT_MILLISECONDS = 15_000;

/** Passed per call only: the user's own git configuration is never changed. */
const BROWSER_SIGN_IN_SETTINGS = [
  "-c", "credential.gitHubAuthModes=browser",
  "-c", "credential.gitLabAuthModes=browser",
  "-c", "credential.bitbucketAuthModes=oauth",
  "-c", "credential.azreposCredentialType=oauth",
];

export function hostnameOf(provider: BrowserProviderId): string {
  return HOSTS[provider];
}

/** The text git's credential protocol expects on stdin. Azure DevOps logins are kept per organization. */
export function credentialInput(provider: BrowserProviderId, organization: string): string {
  const lines = [
    "protocol=https",
    `host=${HOSTS[provider]}`,
    ...(provider === "azure" && organization !== "" ? [`path=${organization}`] : []),
  ];
  return `${lines.join("\n")}\n\n`;
}

export function parseCredentialOutput(output: string): StoredCredential | null {
  const values = new Map<string, string>();
  for (const line of output.split("\n")) {
    const separator = line.indexOf("=");
    if (separator > 0) values.set(line.slice(0, separator), line.slice(separator + 1).replace(/\r$/, ""));
  }
  const password = values.get("password") ?? "";
  return password === "" ? null : { username: values.get("username") ?? "", password };
}

/** The header git itself sends after a credential-manager login. */
export function authorizationHeaderFor(credential: StoredCredential): string {
  return `Basic ${Buffer.from(`${credential.username}:${credential.password}`).toString("base64")}`;
}

type CredentialResult = { exitCode: number; stdout: string; stderr: string };

function runCredential(subcommand: "fill" | "approve" | "reject", input: string, isInteractive: boolean, helperArguments: string[]): Promise<CredentialResult> {
  return new Promise((resolve) => {
    const child = execFile(
      "git",
      [...helperArguments, ...BROWSER_SIGN_IN_SETTINGS, "credential", subcommand],
      {
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: isInteractive ? "auto" : "0" },
        timeout: isInteractive ? SIGN_IN_TIMEOUT_MILLISECONDS : STATUS_TIMEOUT_MILLISECONDS,
        windowsHide: false,
      },
      (error, stdout, stderr) => {
        const exitCode = error === null ? 0 : typeof error.code === "number" ? error.code : -1;
        resolve({ exitCode, stdout, stderr: stderr || error?.message || "" });
      },
    );
    child.stdin?.end(input);
  });
}

function withCredential(input: string, credential: StoredCredential): string {
  return `${input.trimEnd()}\nusername=${credential.username}\npassword=${credential.password}\n\n`;
}

/**
 * Silent. Null means "not signed in", or no credential manager on this machine.
 * `helperArguments` exists so tests can swap in a fake credential helper; real calls pass none.
 */
export async function readStoredCredential(
  provider: BrowserProviderId,
  organization: string,
  helperArguments: string[] = [],
): Promise<StoredCredential | null> {
  const result = await runCredential("fill", credentialInput(provider, organization), false, helperArguments);
  return result.exitCode === 0 ? parseCredentialOutput(result.stdout) : null;
}

/** Opens the browser sign-in, then stores the login so later calls are silent. */
export async function signIn(
  provider: BrowserProviderId,
  organization: string,
  helperArguments: string[] = [],
): Promise<StoredCredential> {
  const input = credentialInput(provider, organization);
  const filled = await runCredential("fill", input, true, helperArguments);
  const credential = filled.exitCode === 0 ? parseCredentialOutput(filled.stdout) : null;
  if (credential === null) {
    throw new Error(filled.stderr.trim().slice(0, 300) || "The sign-in was cancelled or did not finish.");
  }
  await runCredential("approve", withCredential(input, credential), false, helperArguments);
  return credential;
}

export async function signOut(provider: BrowserProviderId, organization: string, helperArguments: string[] = []): Promise<void> {
  const credential = await readStoredCredential(provider, organization, helperArguments);
  if (credential === null) return;
  await runCredential("reject", withCredential(credentialInput(provider, organization), credential), false, helperArguments);
}

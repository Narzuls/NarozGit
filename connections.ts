import { randomBytes } from "node:crypto";
import type { Connection, ProviderId } from "./providers/types.ts";

const PROVIDER_IDS: ProviderId[] = ["github", "gitlab", "azure", "bitbucket", "bitbucketserver"];

export type NewConnection = {
  provider: ProviderId;
  label: string;
  baseUrl: string;
  organization: string;
  token: string;
  /** Bitbucket.org only. */
  username?: string;
};

export type ConnectionSummary = Pick<Connection, "id" | "provider" | "label" | "baseUrl" | "organization">;

export function withoutToken(connection: Connection): ConnectionSummary {
  return {
    id: connection.id,
    provider: connection.provider,
    label: connection.label,
    baseUrl: connection.baseUrl,
    organization: connection.organization,
  };
}

function isConnection(value: unknown): value is Connection {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    PROVIDER_IDS.includes(record.provider as ProviderId) &&
    typeof record.label === "string" &&
    typeof record.baseUrl === "string" &&
    typeof record.organization === "string" &&
    typeof record.token === "string"
  );
}

/** The saved list lives in one secret setting as JSON. Anything unreadable counts as "no accounts". */
export function parseConnections(stored: string | undefined): Connection[] {
  if (stored === undefined || stored === "") return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed.filter(isConnection) : [];
  } catch {
    return [];
  }
}

export function serializeConnections(connections: Connection[]): string {
  return JSON.stringify(connections);
}

/** Checks what the user typed and returns the account to save. Throws a message the user can read. */
export function createConnection(input: NewConnection): Connection {
  const label = input.label.trim();
  const token = input.token.trim();
  if (label === "") throw new Error("Give the account a name.");
  if (token === "") throw new Error("Paste a personal access token.");
  let baseUrl = "";
  let organization = "";
  let username = "";
  if (input.provider === "azure") {
    organization = input.organization.trim();
    if (organization === "") throw new Error("Azure DevOps needs the organization name.");
  } else if (input.provider === "bitbucket") {
    username = (input.username ?? "").trim();
    if (username === "") throw new Error("Bitbucket.org needs your user name.");
  } else if (input.provider === "bitbucketserver" && input.baseUrl.trim() === "") {
    throw new Error("Bitbucket Data Center needs the server address.");
  } else if (input.baseUrl.trim() !== "") {
    let url: URL;
    try {
      url = new URL(input.baseUrl.trim());
    } catch {
      throw new Error("The base URL is not a valid address.");
    }
    if (url.protocol !== "https:") throw new Error("The base URL must start with https://, so the token is never sent in clear text.");
    baseUrl = `${url.origin}${url.pathname}`.replace(/\/+$/, "");
  }
  return {
    id: `conn_${randomBytes(4).toString("hex")}`,
    provider: input.provider,
    label,
    baseUrl,
    organization,
    token,
    ...(username === "" ? {} : { username }),
  };
}

/** A clone URL must be https, carry no credentials and sit on the account's own host. */
export function isCloneUrlAllowed(cloneUrl: string, allowedHostname: string): boolean {
  let url: URL;
  try {
    url = new URL(cloneUrl);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.username === "" &&
    url.password === "" &&
    url.hostname.toLowerCase() === allowedHostname.toLowerCase()
  );
}

/** Plain clone addresses: https, http or ssh only. Never "ext::" helpers or anything that looks like an option. */
export function isPlainCloneUrlAllowed(cloneUrl: string): boolean {
  if (cloneUrl.startsWith("-") || cloneUrl.includes("::")) return false;
  if (/^[\w.-]+@[\w.-]+:[^/]/.test(cloneUrl)) return true;
  try {
    return ["https:", "http:", "ssh:"].includes(new URL(cloneUrl).protocol);
  } catch {
    return false;
  }
}

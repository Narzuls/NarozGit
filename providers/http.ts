import type { FetchFunction } from "./types.ts";

/** 20 pages of 100 repositories. A larger account can still be found through the filter box. */
export const MAX_PAGES = 20;
export const PAGE_SIZE = 100;

export function basicAuthorization(userName: string, password: string): string {
  return `Basic ${Buffer.from(`${userName}:${password}`).toString("base64")}`;
}

export function withoutTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

/** Reads one JSON response and turns a failure into a message the user can act on. */
export async function fetchJson(
  fetchFunction: FetchFunction,
  providerLabel: string,
  url: string,
  headers: Record<string, string>,
): Promise<{ body: unknown; headers: Headers }> {
  let response: Response;
  try {
    response = await fetchFunction(url, { headers: { Accept: "application/json", ...headers } });
  } catch (error) {
    throw new Error(`Could not reach ${providerLabel}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error(`${providerLabel} rejected the token (HTTP ${response.status}). Check that it is valid and has the scopes listed in the README.`);
  }
  if (!response.ok) {
    const text = (await response.text()).slice(0, 200);
    throw new Error(`${providerLabel} returned HTTP ${response.status}: ${text}`);
  }
  try {
    return { body: await response.json(), headers: response.headers };
  } catch {
    throw new Error(`${providerLabel} did not return JSON. Check the base URL.`);
  }
}

/** Clone addresses from some providers carry "user@" in front of the host; git must not see a user name in the URL. */
export function withoutUserInfo(address: string): string {
  const url = new URL(address);
  url.username = "";
  url.password = "";
  return url.toString();
}

export function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

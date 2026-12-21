import { asText, basicAuthorization, fetchJson, MAX_PAGES, PAGE_SIZE, withoutTrailingSlash } from "./http.ts";
import type { Connection, RemoteRepository, RepositoryProvider } from "./types.ts";

const LABEL = "GitHub";

function apiBase(connection: Connection): string {
  return connection.baseUrl === "" ? "https://api.github.com" : `${withoutTrailingSlash(connection.baseUrl)}/api/v3`;
}

function nextPageUrl(linkHeader: string | null): string | null {
  const match = linkHeader?.match(/<([^>]+)>;\s*rel="next"/);
  return match ? match[1] : null;
}

function toRepository(item: Record<string, unknown>): RemoteRepository {
  return {
    id: String(item.id),
    fullName: asText(item.full_name),
    description: asText(item.description),
    cloneUrl: asText(item.clone_url),
    isPrivate: item.private === true,
    defaultBranch: asText(item.default_branch),
    updatedAt: asText(item.pushed_at) || asText(item.updated_at),
  };
}

export const githubProvider: RepositoryProvider = {
  id: "github",
  label: LABEL,
  async listRepositories(connection, fetchFunction) {
    const repositories: RemoteRepository[] = [];
    let url: string | null =
      `${apiBase(connection)}/user/repos?per_page=${PAGE_SIZE}&sort=updated&affiliation=owner,collaborator,organization_member`;
    for (let page = 0; url !== null && page < MAX_PAGES; page++) {
      const { body, headers } = await fetchJson(fetchFunction, LABEL, url, {
        Authorization: `Bearer ${connection.token}`,
        "X-GitHub-Api-Version": "2022-11-28",
      });
      if (!Array.isArray(body)) throw new Error("GitHub returned an unexpected answer. Check the base URL.");
      repositories.push(...body.map((item) => toRepository(item as Record<string, unknown>)));
      url = nextPageUrl(headers.get("link"));
    }
    return repositories;
  },
  gitAuthorizationHeader: (connection) => basicAuthorization("x-access-token", connection.token),
  allowedHostname: (connection) => (connection.baseUrl === "" ? "github.com" : new URL(connection.baseUrl).hostname),
};

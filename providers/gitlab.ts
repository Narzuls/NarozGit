import { asText, basicAuthorization, fetchJson, MAX_PAGES, PAGE_SIZE, withoutTrailingSlash } from "./http.ts";
import type { Connection, RemoteRepository, RepositoryProvider } from "./types.ts";

const LABEL = "GitLab";

function siteBase(connection: Connection): string {
  return connection.baseUrl === "" ? "https://gitlab.com" : withoutTrailingSlash(connection.baseUrl);
}

function toRepository(item: Record<string, unknown>): RemoteRepository {
  return {
    id: String(item.id),
    fullName: asText(item.path_with_namespace),
    description: asText(item.description),
    cloneUrl: asText(item.http_url_to_repo),
    isPrivate: item.visibility !== "public",
    defaultBranch: asText(item.default_branch),
    updatedAt: asText(item.last_activity_at),
  };
}

export const gitlabProvider: RepositoryProvider = {
  id: "gitlab",
  label: LABEL,
  async listRepositories(connection, fetchFunction) {
    const repositories: RemoteRepository[] = [];
    let page = 1;
    while (page > 0 && page <= MAX_PAGES) {
      const url = `${siteBase(connection)}/api/v4/projects?membership=true&archived=false&per_page=${PAGE_SIZE}&order_by=last_activity_at&page=${page}`;
      const { body, headers } = await fetchJson(fetchFunction, LABEL, url, connection.tokenKind === "oauth" ? { Authorization: `Bearer ${connection.token}` } : { "PRIVATE-TOKEN": connection.token });
      if (!Array.isArray(body)) throw new Error("GitLab returned an unexpected answer. Check the base URL.");
      repositories.push(...body.map((item) => toRepository(item as Record<string, unknown>)));
      page = Number(headers.get("x-next-page")) || 0;
    }
    return repositories;
  },
  gitAuthorizationHeader: (connection) => basicAuthorization("oauth2", connection.token),
  allowedHostname: (connection) => new URL(siteBase(connection)).hostname,
};

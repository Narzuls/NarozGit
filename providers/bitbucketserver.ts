import { asText, fetchJson, MAX_PAGES, PAGE_SIZE, withoutTrailingSlash, withoutUserInfo } from "./http.ts";
import type { Connection, RemoteRepository, RepositoryProvider } from "./types.ts";

const LABEL = "Bitbucket Data Center";

/** The server address may include a context path such as https://host/bitbucket. */
function serverBase(connection: Connection): string {
  return withoutTrailingSlash(connection.baseUrl);
}

function toRepository(item: Record<string, unknown>): RemoteRepository {
  const project = (item.project ?? {}) as Record<string, unknown>;
  const links = (item.links ?? {}) as { clone?: { name?: string; href?: string }[] };
  const httpLink = links.clone?.find((link) => link.name === "http")?.href ?? "";
  return {
    id: String(item.id),
    fullName: `${asText(project.key)}/${asText(item.slug)}`,
    description: asText(item.description),
    cloneUrl: httpLink === "" ? "" : withoutUserInfo(httpLink),
    isPrivate: item.public !== true,
    defaultBranch: "",
    updatedAt: "",
  };
}

export const bitbucketServerProvider: RepositoryProvider = {
  id: "bitbucketserver",
  label: LABEL,
  async listRepositories(connection, fetchFunction) {
    const repositories: RemoteRepository[] = [];
    let start = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      const url = `${serverBase(connection)}/rest/api/1.0/repos?limit=${PAGE_SIZE}&start=${start}`;
      const { body } = await fetchJson(fetchFunction, LABEL, url, { Authorization: `Bearer ${connection.token}` });
      const record = body as { values?: unknown; isLastPage?: unknown; nextPageStart?: unknown };
      if (!Array.isArray(record.values)) throw new Error("Bitbucket Data Center returned an unexpected answer. Check the server address.");
      repositories.push(...record.values.map((item) => toRepository(item as Record<string, unknown>)).filter((item) => item.cloneUrl !== ""));
      if (record.isLastPage !== false || typeof record.nextPageStart !== "number") break;
      start = record.nextPageStart;
    }
    return repositories;
  },
  gitAuthorizationHeader: (connection) => `Bearer ${connection.token}`,
  allowedHostname: (connection) => new URL(connection.baseUrl).hostname,
};

import { asText, basicAuthorization, fetchJson, MAX_PAGES, withoutUserInfo } from "./http.ts";
import type { Connection, RemoteRepository, RepositoryProvider } from "./types.ts";

const LABEL = "Bitbucket";
const HOSTNAME = "bitbucket.org";

function toRepository(item: Record<string, unknown>): RemoteRepository {
  const links = (item.links ?? {}) as { clone?: { name?: string; href?: string }[] };
  const httpsLink = links.clone?.find((link) => link.name === "https")?.href ?? "";
  const mainBranch = (item.mainbranch ?? {}) as Record<string, unknown>;
  return {
    id: asText(item.uuid),
    fullName: asText(item.full_name),
    description: asText(item.description),
    cloneUrl: httpsLink === "" ? "" : withoutUserInfo(httpsLink),
    isPrivate: item.is_private === true,
    defaultBranch: asText(mainBranch.name),
    updatedAt: asText(item.updated_on),
  };
}

function authorization(connection: Connection): string {
  return connection.tokenKind === "oauth"
    ? `Bearer ${connection.token}`
    : basicAuthorization(connection.username ?? "", connection.token);
}

export const bitbucketProvider: RepositoryProvider = {
  id: "bitbucket",
  label: LABEL,
  async listRepositories(connection, fetchFunction) {
    const repositories: RemoteRepository[] = [];
    let url: string | null = `https://api.${HOSTNAME}/2.0/repositories?role=member&pagelen=100&sort=-updated_on`;
    for (let page = 0; url !== null && page < MAX_PAGES; page++) {
      const { body } = await fetchJson(fetchFunction, LABEL, url, { Authorization: authorization(connection) });
      const values = (body as { values?: unknown }).values;
      if (!Array.isArray(values)) throw new Error("Bitbucket returned an unexpected answer.");
      repositories.push(...values.map((item) => toRepository(item as Record<string, unknown>)).filter((item) => item.cloneUrl !== ""));
      const next = (body as { next?: unknown }).next;
      url = typeof next === "string" && next !== "" ? next : null;
    }
    return repositories;
  },
  gitAuthorizationHeader: (connection) => basicAuthorization(connection.username ?? "", connection.token),
  allowedHostname: () => HOSTNAME,
};

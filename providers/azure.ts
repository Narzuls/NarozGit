import { asText, basicAuthorization, fetchJson, withoutUserInfo } from "./http.ts";
import type { Connection, RemoteRepository, RepositoryProvider } from "./types.ts";

const LABEL = "Azure DevOps";
const HOSTNAME = "dev.azure.com";

function toRepository(item: Record<string, unknown>): RemoteRepository {
  const project = (item.project ?? {}) as Record<string, unknown>;
  return {
    id: asText(item.id),
    fullName: `${asText(project.name)}/${asText(item.name)}`,
    description: "",
    cloneUrl: withoutUserInfo(asText(item.remoteUrl)),
    isPrivate: project.visibility !== "public",
    defaultBranch: asText(item.defaultBranch).replace(/^refs\/heads\//, ""),
    updatedAt: "",
  };
}

export const azureProvider: RepositoryProvider = {
  id: "azure",
  label: LABEL,
  async listRepositories(connection: Connection, fetchFunction) {
    const url = `https://${HOSTNAME}/${encodeURIComponent(connection.organization)}/_apis/git/repositories?api-version=7.1`;
    const { body } = await fetchJson(fetchFunction, LABEL, url, {
      Authorization: connection.tokenKind === "oauth" ? `Bearer ${connection.token}` : basicAuthorization("", connection.token),
    });
    const items = (body as { value?: unknown }).value;
    if (!Array.isArray(items)) throw new Error("Azure DevOps returned an unexpected answer. Check the organization name.");
    return items
      .map((item) => item as Record<string, unknown>)
      .filter((item) => item.isDisabled !== true)
      .map(toRepository);
  },
  gitAuthorizationHeader: (connection) => basicAuthorization("", connection.token),
  allowedHostname: () => HOSTNAME,
};

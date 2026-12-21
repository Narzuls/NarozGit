export type ProviderId = "github" | "gitlab" | "azure" | "bitbucket" | "bitbucketserver";

/** A saved account. The token never leaves the server. */
export type Connection = {
  id: string;
  provider: ProviderId;
  /** What the user sees in dropdowns. */
  label: string;
  /** Empty means the provider's public site. Self-hosted GitLab and GitHub Enterprise set it. */
  baseUrl: string;
  /** Azure DevOps organization. Empty for the other providers. */
  organization: string;
  token: string;
  /** "oauth" for a browser sign-in; anything else (or missing) is a personal access token. */
  tokenKind?: "pat" | "oauth";
  /** Bitbucket.org token accounts need a user name. Empty for the others. */
  username?: string;
};

export type RemoteRepository = {
  /** Stable key for the dropdown. */
  id: string;
  /** "owner/name", or "project/name" on Azure DevOps. */
  fullName: string;
  description: string;
  /** Always https, without credentials in it. */
  cloneUrl: string;
  isPrivate: boolean;
  defaultBranch: string;
  /** ISO date, or an empty string when the provider does not say. */
  updatedAt: string;
};

export type FetchFunction = (url: string, init: { headers: Record<string, string> }) => Promise<Response>;

export type RepositoryProvider = {
  id: ProviderId;
  label: string;
  /** Lists the repositories the account can reach, following pagination up to a cap. */
  listRepositories(connection: Connection, fetchFunction: FetchFunction): Promise<RemoteRepository[]>;
  /** The Authorization header value git sends in place of a password prompt. */
  gitAuthorizationHeader(connection: Connection): string;
  /** The only host name a clone URL may have, so the token is never sent anywhere else. */
  allowedHostname(connection: Connection): string;
};

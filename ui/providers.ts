import type { ConnectionSummary } from "../contract";

export type ProviderKind = ConnectionSummary["provider"];

/** What the clone dialog may use to fetch a repository. */
export type CloneAccount =
  | { type: "token"; connectionId: string }
  | { type: "browser"; provider: "github" | "gitlab" | "azure" | "bitbucket"; organization: string }
  | { type: "none" };

export type ProviderEntry = {
  id: string;
  label: string;
  /** Null for "Clone with URL", which has no account. */
  provider: ProviderKind | null;
  /** none: no account. browser: Connect opens the browser. server-token: Connect asks for a server address and a token. */
  signIn: "none" | "browser" | "server-token";
  serverUrlHint: string;
  tokenHint: string;
};

/** The provider list, in the order the clone dialog shows it. */
export const PROVIDER_ENTRIES: ProviderEntry[] = [
  { id: "url", label: "Clone with URL", provider: null, signIn: "none", serverUrlHint: "", tokenHint: "" },
  { id: "github", label: "GitHub.com", provider: "github", signIn: "browser", serverUrlHint: "", tokenHint: "" },
  { id: "github-enterprise", label: "GitHub Enterprise Server", provider: "github", signIn: "server-token", serverUrlHint: "https://github.example.com", tokenHint: "Personal access token with the repo scope." },
  { id: "gitlab", label: "GitLab.com", provider: "gitlab", signIn: "browser", serverUrlHint: "", tokenHint: "" },
  { id: "gitlab-self-managed", label: "GitLab (Self-Managed)", provider: "gitlab", signIn: "server-token", serverUrlHint: "https://gitlab.example.com", tokenHint: "Personal access token with read_api and read_repository." },
  { id: "bitbucket", label: "Bitbucket.org", provider: "bitbucket", signIn: "browser", serverUrlHint: "", tokenHint: "" },
  { id: "bitbucket-data-center", label: "Bitbucket Data Center", provider: "bitbucketserver", signIn: "server-token", serverUrlHint: "https://bitbucket.example.com", tokenHint: "HTTP access token with project and repository read permission." },
  { id: "azure", label: "Azure DevOps", provider: "azure", signIn: "browser", serverUrlHint: "", tokenHint: "" },
];

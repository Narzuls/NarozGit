import { azureProvider } from "./azure.ts";
import { bitbucketProvider } from "./bitbucket.ts";
import { bitbucketServerProvider } from "./bitbucketserver.ts";
import { githubProvider } from "./github.ts";
import { gitlabProvider } from "./gitlab.ts";
import type { ProviderId, RepositoryProvider } from "./types.ts";

/** Adding a provider means one new file, one line here and one id in ProviderId. */
export const providers: Record<ProviderId, RepositoryProvider> = {
  github: githubProvider,
  gitlab: gitlabProvider,
  azure: azureProvider,
  bitbucket: bitbucketProvider,
  bitbucketserver: bitbucketServerProvider,
};

import { experimental_defineHostEntry } from "@get-bb/plugin-sdk/host";
import { hostContract } from "./contract.js";
import { providers } from "./providers/index.js";
import { authorizationHeaderFor, readStoredCredential, signIn, signOut, type StoredCredential } from "./git/credentials.js";
import { cloneRepository, ensureComposeFolder, readCommitContext, readCommitDetails, readDiff, readHistory, readOverview, readPatch, runAction } from "./git/git.js";

export default experimental_defineHostEntry({
  contract: hostContract,
  handlers: {
    overview: ({ repositoryPath }) => readOverview(repositoryPath),
    history: ({ repositoryPath, limit, onlyRef }) => readHistory(repositoryPath, limit, onlyRef),
    patch: ({ repositoryPath, hash }) => readPatch(repositoryPath, hash),
    commitDetails: ({ repositoryPath, hash }) => readCommitDetails(repositoryPath, hash),
    diff: ({ repositoryPath, source, path, previousPath }) => readDiff(repositoryPath, source, path, previousPath),
    runAction: ({ repositoryPath, action }) => runAction(repositoryPath, action),
    readCommitContext: ({ repositoryPath, isAmend }) => readCommitContext(repositoryPath, isAmend),
    composeFolder: () => ({ path: ensureComposeFolder() }),
    accountStatus: async ({ provider, organization }) => statusOf(await readStoredCredential(provider, organization)),
    signIn: async ({ provider, organization }) => statusOf(await signIn(provider, organization)),
    signOut: async ({ provider, organization }) => {
      await signOut(provider, organization);
      return null;
    },
    listBrowserRepositories: async ({ provider, organization }) => {
      const credential = await readStoredCredential(provider, organization);
      if (credential === null) throw new Error("Not connected. Use Connect first.");
      const connection = {
        id: "browser",
        provider,
        label: "",
        baseUrl: "",
        organization,
        token: credential.password,
        tokenKind: "oauth" as const,
      };
      return providers[provider].listRepositories(connection, fetch);
    },
    cloneRepository: async ({ cloneUrl, destination, account }) => {
      if (account.type === "none") return cloneRepository(cloneUrl, destination, "");
      if (account.type === "header") return cloneRepository(cloneUrl, destination, account.authorizationHeader);
      const credential = await readStoredCredential(account.provider, account.organization);
      if (credential === null) throw new Error("Not connected. Use Connect first.");
      return cloneRepository(cloneUrl, destination, authorizationHeaderFor(credential));
    },
  },
});

function statusOf(credential: StoredCredential | null) {
  return { isConnected: credential !== null, username: credential?.username ?? "" };
}

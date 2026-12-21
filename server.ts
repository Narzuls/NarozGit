import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { buildCommitPrompt, cleanCommitMessage } from "./commit-message.js";
import { buildConflictPrompt, conflictedPaths } from "./conflicts.js";
import {
  createConnection,
  isCloneUrlAllowed,
  isPlainCloneUrlAllowed,
  parseConnections,
  serializeConnections,
  withoutToken,
} from "./connections.js";
import { hostContract, rpcContract } from "./contract.js";
import { providers } from "./providers/index.js";

type BrowserProvider = "github" | "gitlab" | "azure" | "bitbucket";

export { rpcContract } from "./contract.js";

/** Longer than git's own 5 minute limit, so git's error arrives instead of a host timeout. */
const ACTION_TIMEOUT_MILLISECONDS = 330_000;

/** How long the helper agent may take to write one commit message. */
const COMPOSE_TIMEOUT_MILLISECONDS = 120_000;

/** Quick calls to a machine (status, sign-out). Signing in waits for a person, so it uses the long limit. */
const STATUS_TIMEOUT_MILLISECONDS = 20_000;

/** The folder that holds a path, whichever separator the machine uses. */
function parentFolder(folderPath: string): string {
  const lastSeparator = Math.max(folderPath.lastIndexOf("/"), folderPath.lastIndexOf("\\"));
  return lastSeparator > 0 ? folderPath.slice(0, lastSeparator) : "";
}

export default async function plugin(bb: BbPluginApi) {
  const host = bb.hosts.experimental_client({ contract: hostContract });
  const settings = bb.settings.define({
    connections: { type: "string", label: "Connections (managed by Git View)", secret: true },
  });

  async function readConnections() {
    return parseConnections((await settings.get()).connections);
  }

  async function findConnection(connectionId: string) {
    const connection = (await readConnections()).find((candidate) => candidate.id === connectionId);
    if (connection === undefined) throw new Error("Unknown account. It may have been removed.");
    return connection;
  }

  /**
   * Decides what the machine may use to clone. Every kind checks the address first, so a saved
   * login is never sent to a host other than its own.
   */
  async function resolveCloneAccount(
    account: { type: "token"; connectionId: string } | { type: "browser"; provider: BrowserProvider; organization: string } | { type: "none" },
    cloneUrl: string,
  ) {
    if (account.type === "none") {
      if (!isPlainCloneUrlAllowed(cloneUrl)) throw new Error("This address is not supported. Use https://, ssh:// or git@host:path.");
      return { type: "none" as const };
    }
    if (account.type === "token") {
      const connection = await findConnection(account.connectionId);
      const provider = providers[connection.provider];
      if (!isCloneUrlAllowed(cloneUrl, provider.allowedHostname(connection))) {
        throw new Error("The clone address does not belong to this account.");
      }
      return { type: "header" as const, authorizationHeader: provider.gitAuthorizationHeader(connection) };
    }
    const hostname = providers[account.provider].allowedHostname({
      id: "browser", provider: account.provider, label: "", baseUrl: "", organization: account.organization, token: "",
    });
    if (!isCloneUrlAllowed(cloneUrl, hostname)) throw new Error("The clone address does not belong to this account.");
    return { type: "browser" as const, provider: account.provider, organization: account.organization };
  }

  /** The browser only sends a project id, so it can never point git at an arbitrary folder. */
  async function findRepository(projectId: string) {
    const projects = await bb.sdk.projects.list();
    const sources = projects.find((project) => project.id === projectId)?.sources ?? [];
    const localSources = sources.filter((source) => source.type === "local_path");
    const source = localSources.find((candidate) => candidate.isDefault) ?? localSources[0];
    if (source === undefined) throw new Error("This project has no local folder.");
    return { repositoryPath: source.path, target: { hostId: source.hostId } };
  }

  bb.rpc.register(rpcContract, {
    async projects() {
      const projects = await bb.sdk.projects.list();
      return projects
        .filter((project) => project.sources.some((source) => source.type === "local_path"))
        .map((project) => ({ id: project.id, name: project.name }));
    },
    async overview({ projectId }) {
      const { repositoryPath, target } = await findRepository(projectId);
      return host.call("overview", { repositoryPath }, target);
    },
    async history({ projectId, limit, onlyRef }) {
      const { repositoryPath, target } = await findRepository(projectId);
      return host.call("history", { repositoryPath, limit, onlyRef }, target);
    },
    async patch({ projectId, hash }) {
      const { repositoryPath, target } = await findRepository(projectId);
      return host.call("patch", { repositoryPath, hash }, target);
    },
    async commitDetails({ projectId, hash }) {
      const { repositoryPath, target } = await findRepository(projectId);
      return host.call("commitDetails", { repositoryPath, hash }, target);
    },
    async diff({ projectId, source, path, previousPath }) {
      const { repositoryPath, target } = await findRepository(projectId);
      return host.call("diff", { repositoryPath, source, path, previousPath }, target);
    },
    async runAction({ projectId, action }) {
      const { repositoryPath, target } = await findRepository(projectId);
      return host.call("runAction", { repositoryPath, action }, { ...target, timeoutMs: ACTION_TIMEOUT_MILLISECONDS });
    },

    async connections() {
      return (await readConnections()).map(withoutToken);
    },
    async addConnection(input) {
      const connection = createConnection(input);
      // One real call proves the token works before it is saved.
      await providers[connection.provider].listRepositories(connection, fetch);
      await settings.experimental_set({ connections: serializeConnections([...(await readConnections()), connection]) });
      return withoutToken(connection);
    },
    async removeConnection({ connectionId }) {
      const remaining = (await readConnections()).filter((connection) => connection.id !== connectionId);
      await settings.experimental_set({ connections: serializeConnections(remaining) });
      return null;
    },
    async listRepositories(input) {
      if ("connectionId" in input) {
        const connection = await findConnection(input.connectionId);
        return providers[connection.provider].listRepositories(connection, fetch);
      }
      // A browser sign-in lives on the machine: that machine reads the login and lists the repositories.
      const { machineId, provider, organization } = input;
      return host.call("listBrowserRepositories", { provider, organization }, { hostId: machineId, timeoutMs: STATUS_TIMEOUT_MILLISECONDS });
    },
    async accountStatus({ machineId, provider, organization }) {
      return host.call("accountStatus", { provider, organization }, { hostId: machineId, timeoutMs: STATUS_TIMEOUT_MILLISECONDS });
    },
    async signIn({ machineId, provider, organization }) {
      return host.call("signIn", { provider, organization }, { hostId: machineId, timeoutMs: ACTION_TIMEOUT_MILLISECONDS });
    },
    async signOut({ machineId, provider, organization }) {
      await host.call("signOut", { provider, organization }, { hostId: machineId, timeoutMs: STATUS_TIMEOUT_MILLISECONDS });
      return null;
    },
    async machines() {
      const [hosts, projects] = await Promise.all([bb.sdk.hosts.list(), bb.sdk.projects.list()]);
      return hosts
        .filter((candidate) => candidate.status === "connected")
        .map((candidate) => {
          const knownSource = projects
            .flatMap((project) => project.sources)
            .find((source) => source.type === "local_path" && source.hostId === candidate.id);
          return {
            id: candidate.id,
            name: candidate.name,
            defaultCloneFolder: knownSource === undefined ? "" : parentFolder(knownSource.path),
          };
        });
    },
    async cloneRepository({ account, cloneUrl, machineId, repositoryName, destination, addAsProject }) {
      const result = await host.call(
        "cloneRepository",
        { cloneUrl, destination, account: await resolveCloneAccount(account, cloneUrl) },
        { hostId: machineId, timeoutMs: ACTION_TIMEOUT_MILLISECONDS },
      );
      if (!result.ok || !addAsProject) return { ...result, projectId: "" };
      try {
        const project = await bb.sdk.projects.create({
          name: repositoryName,
          source: { type: "local_path", hostId: machineId, path: result.path },
        });
        return { ...result, projectId: project.id };
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        return { ...result, message: `Cloned, but it could not be added as a bb project: ${reason}`, projectId: "" };
      }
    },

    async resolveConflicts({ projectId, selection, instructions }) {
      const { repositoryPath, target } = await findRepository(projectId);
      const overview = await host.call("overview", { repositoryPath }, target);
      if (conflictedPaths(overview).length === 0) throw new Error("There are no conflicted files.");
      const thread = await bb.sdk.threads.spawn({
        projectId,
        environment: {
          type: "host",
          hostId: target.hostId,
          workspace: { type: "unmanaged", path: repositoryPath },
        },
        prompt: buildConflictPrompt(overview, instructions),
        title: `Resolve conflicts on ${overview.currentBranch || "HEAD"}`,
        providerId: selection.providerId,
        model: selection.model,
        reasoningLevel: selection.reasoningLevel,
        ...(selection.serviceTier === undefined ? {} : { serviceTier: selection.serviceTier }),
        executionInputSources: { providerId: "explicit", model: "explicit", reasoningLevel: "explicit" },
        pluginMetadata: { source: "git-view", kind: "resolve-conflicts" },
      });
      return { threadId: thread.id };
    },

    async composeCommitMessage({ projectId, selection, isAmend }) {
      const { repositoryPath, target } = await findRepository(projectId);
      const context = await host.call("readCommitContext", { repositoryPath, isAmend }, target);
      // The helper works in an empty folder: the diff is in its prompt, so it never needs the repository.
      const { path: composeFolder } = await host.call("composeFolder", null, target);
      const thread = await bb.sdk.threads.spawn({
        projectId,
        environment: { type: "host", hostId: target.hostId, workspace: { type: "unmanaged", path: composeFolder } },
        prompt: buildCommitPrompt(context),
        title: "Compose commit message",
        visibility: "hidden",
        providerId: selection.providerId,
        model: selection.model,
        reasoningLevel: selection.reasoningLevel,
        ...(selection.serviceTier === undefined ? {} : { serviceTier: selection.serviceTier }),
        executionInputSources: { providerId: "explicit", model: "explicit", reasoningLevel: "explicit" },
        pluginMetadata: { source: "git-view", kind: "compose-commit-message" },
      });
      try {
        await bb.sdk.threads.wait({ threadId: thread.id, status: "idle", timeoutMs: COMPOSE_TIMEOUT_MILLISECONDS });
        const { output } = await bb.sdk.threads.output({ threadId: thread.id });
        const message = cleanCommitMessage(output ?? "");
        if (message === "") throw new Error("The model returned no message. Try again or pick another model.");
        return { message };
      } finally {
        // The helper thread is always removed, also when the model failed or took too long.
        await bb.sdk.threads.stop({ threadId: thread.id }).catch(() => undefined);
        await bb.sdk.threads.delete({ threadId: thread.id, childThreadsConfirmed: false }).catch(() => undefined);
      }
    },
  });
}

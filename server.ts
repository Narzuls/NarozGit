import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { hostContract, rpcContract } from "./contract.js";

export { rpcContract } from "./contract.js";

export default async function plugin(bb: BbPluginApi) {
  const host = bb.hosts.experimental_client({ contract: hostContract });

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
      // Longer than git's own 5 minute limit, so git's error arrives instead of a host timeout.
      return host.call("runAction", { repositoryPath, action }, { ...target, timeoutMs: 330_000 });
    },
  });
}

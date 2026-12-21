import { experimental_defineHostEntry } from "@get-bb/plugin-sdk/host";
import { hostContract } from "./contract.js";
import { readCommitDetails, readDiff, readHistory, readOverview, readPatch, runAction } from "./git/git.js";

export default experimental_defineHostEntry({
  contract: hostContract,
  handlers: {
    overview: ({ repositoryPath }) => readOverview(repositoryPath),
    history: ({ repositoryPath, limit, onlyRef }) => readHistory(repositoryPath, limit, onlyRef),
    patch: ({ repositoryPath, hash }) => readPatch(repositoryPath, hash),
    commitDetails: ({ repositoryPath, hash }) => readCommitDetails(repositoryPath, hash),
    diff: ({ repositoryPath, source, path, previousPath }) => readDiff(repositoryPath, source, path, previousPath),
    runAction: ({ repositoryPath, action }) => runAction(repositoryPath, action),
  },
});

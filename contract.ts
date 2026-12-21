import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

const hash = z.string().regex(/^[0-9a-f]{4,40}$/);
const refName = z
  .string()
  .min(1)
  .max(256)
  .refine((name) => !name.startsWith("-"), "A name cannot start with a dash.");
const filePath = z.string().min(1).max(4096);
const stashIndex = z.number().int().min(0);

export const gitActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("stage"), paths: z.array(filePath).min(1) }),
  z.object({ type: z.literal("unstage"), paths: z.array(filePath).min(1) }),
  z.object({ type: z.literal("stageAll") }),
  z.object({ type: z.literal("unstageAll") }),
  z.object({ type: z.literal("discard"), path: filePath, isUntracked: z.boolean() }),
  z.object({ type: z.literal("commit"), message: z.string().min(1).max(20000), amend: z.boolean() }),
  z.object({ type: z.literal("checkout"), ref: refName }),
  z.object({ type: z.literal("checkoutRemote"), branch: refName }),
  z.object({ type: z.literal("createBranch"), name: refName, startPoint: refName }),
  z.object({ type: z.literal("renameBranch"), name: refName, newName: refName }),
  z.object({ type: z.literal("deleteBranch"), name: refName, force: z.boolean() }),
  z.object({ type: z.literal("createTag"), name: refName, startPoint: refName }),
  z.object({ type: z.literal("createAnnotatedTag"), name: refName, startPoint: refName, message: z.string().min(1).max(5000) }),
  z.object({ type: z.literal("createWorktree"), folder: z.string().min(1).max(1024), newBranch: refName, startPoint: refName }),
  z.object({ type: z.literal("deleteRemoteBranch"), remote: refName, branch: refName }),
  z.object({ type: z.literal("deleteTag"), name: refName }),
  z.object({ type: z.literal("fetch") }),
  z.object({ type: z.literal("pull") }),
  z.object({ type: z.literal("push"), force: z.boolean() }),
  z.object({ type: z.literal("stashSave"), message: z.string().max(500), includeUntracked: z.boolean() }),
  z.object({ type: z.literal("stashApply"), index: stashIndex }),
  z.object({ type: z.literal("stashPop"), index: stashIndex }),
  z.object({ type: z.literal("stashDrop"), index: stashIndex }),
  z.object({ type: z.literal("merge"), ref: refName }),
  z.object({ type: z.literal("rebase"), onto: refName }),
  z.object({ type: z.literal("cherryPick"), hash }),
  z.object({ type: z.literal("revert"), hash }),
  z.object({ type: z.literal("reset"), hash, mode: z.enum(["soft", "mixed", "hard"]) }),
  z.object({ type: z.literal("continueOperation") }),
  z.object({ type: z.literal("abortOperation") }),
]);

const changeSchema = z.object({
  path: z.string(),
  previousPath: z.string().nullable(),
  indexStatus: z.string(),
  worktreeStatus: z.string(),
});

const overviewSchema = z.object({
  currentBranch: z.string(),
  headHash: z.string(),
  operation: z.enum(["none", "merge", "rebase", "cherry-pick", "revert"]),
  branches: z.array(
    z.object({ name: z.string(), hash: z.string(), upstream: z.string(), tracking: z.string(), isCurrent: z.boolean() }),
  ),
  remoteBranches: z.array(z.object({ name: z.string(), hash: z.string() })),
  tags: z.array(z.object({ name: z.string(), hash: z.string() })),
  stashes: z.array(z.object({ index: z.number(), hash: z.string(), message: z.string() })),
  worktrees: z.array(z.object({ path: z.string(), branch: z.string() })),
  remotes: z.array(z.object({ name: z.string(), url: z.string() })),
  changes: z.array(changeSchema),
});

const commitSchema = z.object({
  hash: z.string(),
  parents: z.array(z.string()),
  authorName: z.string(),
  authoredAt: z.number(),
  refs: z.array(z.string()),
  subject: z.string(),
});

const commitFileSchema = z.object({ status: z.string(), path: z.string(), previousPath: z.string().nullable() });

const commitDetailsSchema = z.object({
  hash: z.string(),
  parents: z.array(z.string()),
  authorName: z.string(),
  authorEmail: z.string(),
  authoredAt: z.number(),
  message: z.string(),
  files: z.array(commitFileSchema),
});

const diffSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("commit"), hash }),
  z.object({ kind: z.literal("staged") }),
  z.object({ kind: z.literal("unstaged") }),
  z.object({ kind: z.literal("untracked") }),
]);

const historyShape = { limit: z.number().int().min(1).max(2000), onlyRef: refName.nullable() };
const commitShape = { hash };
const diffShape = { source: diffSourceSchema, path: filePath, previousPath: filePath.nullable() };
const actionShape = { action: gitActionSchema };

const historyResult = z.object({ commits: z.array(commitSchema), hasMore: z.boolean() });
const diffResult = z.object({ patch: z.string(), isTruncated: z.boolean() });
const actionResult = z.object({ ok: z.boolean(), message: z.string() });
const patchResult = z.object({ fileName: z.string(), patch: z.string() });

/** Frontend to server: repositories are addressed by bb project id. */
function forProject<Shape extends z.ZodRawShape>(shape: Shape) {
  return z.object({ projectId: z.string().min(1), ...shape });
}

/** Server to host: repositories are addressed by folder path. */
function forRepository<Shape extends z.ZodRawShape>(shape: Shape) {
  return z.object({ repositoryPath: z.string().min(1), ...shape });
}

const providerId = z.enum(["github", "gitlab", "azure", "bitbucket", "bitbucketserver"]);
/** The providers that can sign in through the machine's Git Credential Manager. */
const browserProviderId = z.enum(["github", "gitlab", "azure", "bitbucket"]);
const browserAccountShape = { provider: browserProviderId, organization: z.string().max(100) };
const accountStatusSchema = z.object({ isConnected: z.boolean(), username: z.string() });

const connectionSummarySchema = z.object({
  id: z.string(),
  provider: providerId,
  label: z.string(),
  baseUrl: z.string(),
  organization: z.string(),
});

const newConnectionSchema = z.object({
  provider: providerId,
  label: z.string().min(1).max(80),
  baseUrl: z.string().max(300),
  organization: z.string().max(100),
  token: z.string().min(1).max(500),
  username: z.string().max(100).optional(),
});

const remoteRepositorySchema = z.object({
  id: z.string(),
  fullName: z.string(),
  description: z.string(),
  cloneUrl: z.string(),
  isPrivate: z.boolean(),
  defaultBranch: z.string(),
  updatedAt: z.string(),
});

const machineSchema = z.object({ id: z.string(), name: z.string(), defaultCloneFolder: z.string() });

const destinationShape = { destination: z.string().min(1).max(1024) };
const cloneResult = z.object({ ok: z.boolean(), message: z.string(), path: z.string() });

const modelSelectionSchema = z.object({
  providerId: z.string().min(1),
  model: z.string().min(1),
  reasoningLevel: z.string(),
  serviceTier: z.string().optional(),
});

const composeShape = { isAmend: z.boolean() };

export const rpcContract = defineRpcContract({
  projects: { input: z.null(), output: z.array(z.object({ id: z.string(), name: z.string() })) },
  overview: { input: forProject({}), output: overviewSchema },
  history: { input: forProject(historyShape), output: historyResult },
  commitDetails: { input: forProject(commitShape), output: commitDetailsSchema },
  diff: { input: forProject(diffShape), output: diffResult },
  runAction: { input: forProject(actionShape), output: actionResult },
  patch: { input: forProject(commitShape), output: patchResult },
  connections: { input: z.null(), output: z.array(connectionSummarySchema) },
  addConnection: { input: newConnectionSchema, output: connectionSummarySchema },
  removeConnection: { input: z.object({ connectionId: z.string().min(1) }), output: z.null() },
  listRepositories: {
    input: z.union([
      z.object({ connectionId: z.string().min(1) }),
      z.object({ machineId: z.string().min(1), ...browserAccountShape }),
    ]),
    output: z.array(remoteRepositorySchema),
  },
  accountStatus: { input: z.object({ machineId: z.string().min(1), ...browserAccountShape }), output: accountStatusSchema },
  signIn: { input: z.object({ machineId: z.string().min(1), ...browserAccountShape }), output: accountStatusSchema },
  signOut: { input: z.object({ machineId: z.string().min(1), ...browserAccountShape }), output: z.null() },
  machines: { input: z.null(), output: z.array(machineSchema) },
  cloneRepository: {
    input: z.object({
      account: z.discriminatedUnion("type", [
        z.object({ type: z.literal("token"), connectionId: z.string().min(1) }),
        z.object({ type: z.literal("browser"), ...browserAccountShape }),
        z.object({ type: z.literal("none") }),
      ]),
      cloneUrl: z.string().min(1).max(2000),
      machineId: z.string().min(1),
      repositoryName: z.string().min(1).max(200),
      addAsProject: z.boolean(),
      ...destinationShape,
    }),
    output: cloneResult.extend({ projectId: z.string() }),
  },
  resolveConflicts: {
    input: forProject({ selection: modelSelectionSchema, instructions: z.string().max(4000) }),
    output: z.object({ threadId: z.string() }),
  },
  composeCommitMessage: {
    input: forProject({ selection: modelSelectionSchema, ...composeShape }),
    output: z.object({ message: z.string() }),
  },
});

export const hostContract = defineRpcContract({
  overview: { input: forRepository({}), output: overviewSchema },
  history: { input: forRepository(historyShape), output: historyResult },
  commitDetails: { input: forRepository(commitShape), output: commitDetailsSchema },
  diff: { input: forRepository(diffShape), output: diffResult },
  runAction: { input: forRepository(actionShape), output: actionResult },
  patch: { input: forRepository(commitShape), output: patchResult },
  readCommitContext: {
    input: forRepository(composeShape),
    output: z.object({
      stat: z.string(),
      diff: z.string(),
      isTruncated: z.boolean(),
      recentSubjects: z.array(z.string()),
      isAmend: z.boolean(),
    }),
  },
  composeFolder: { input: z.null(), output: z.object({ path: z.string() }) },
  accountStatus: { input: z.object(browserAccountShape), output: accountStatusSchema },
  signIn: { input: z.object(browserAccountShape), output: accountStatusSchema },
  signOut: { input: z.object(browserAccountShape), output: z.null() },
  listBrowserRepositories: { input: z.object(browserAccountShape), output: z.array(remoteRepositorySchema) },
  cloneRepository: {
    input: z.object({
      cloneUrl: z.string().min(1).max(2000),
      account: z.discriminatedUnion("type", [
        z.object({ type: z.literal("header"), authorizationHeader: z.string() }),
        z.object({ type: z.literal("browser"), ...browserAccountShape }),
        z.object({ type: z.literal("none") }),
      ]),
      ...destinationShape,
    }),
    output: cloneResult,
  },
});

export type GitAction = z.infer<typeof gitActionSchema>;
export type Overview = z.infer<typeof overviewSchema>;
export type Change = z.infer<typeof changeSchema>;
export type Commit = z.infer<typeof commitSchema>;
export type CommitDetails = z.infer<typeof commitDetailsSchema>;
export type DiffSource = z.infer<typeof diffSourceSchema>;
export type Project = { id: string; name: string };
export type ConnectionSummary = z.infer<typeof connectionSummarySchema>;
export type NewConnectionInput = z.infer<typeof newConnectionSchema>;
export type RemoteRepositoryItem = z.infer<typeof remoteRepositorySchema>;
export type Machine = z.infer<typeof machineSchema>;
export type AccountStatus = z.infer<typeof accountStatusSchema>;
export type BrowserAccount = { provider: z.infer<typeof browserProviderId>; organization: string };
export type ModelSelection = z.infer<typeof modelSelectionSchema>;

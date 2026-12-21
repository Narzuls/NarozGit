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

export const rpcContract = defineRpcContract({
  projects: { input: z.null(), output: z.array(z.object({ id: z.string(), name: z.string() })) },
  overview: { input: forProject({}), output: overviewSchema },
  history: { input: forProject(historyShape), output: historyResult },
  commitDetails: { input: forProject(commitShape), output: commitDetailsSchema },
  diff: { input: forProject(diffShape), output: diffResult },
  runAction: { input: forProject(actionShape), output: actionResult },
  patch: { input: forProject(commitShape), output: patchResult },
});

export const hostContract = defineRpcContract({
  overview: { input: forRepository({}), output: overviewSchema },
  history: { input: forRepository(historyShape), output: historyResult },
  commitDetails: { input: forRepository(commitShape), output: commitDetailsSchema },
  diff: { input: forRepository(diffShape), output: diffResult },
  runAction: { input: forRepository(actionShape), output: actionResult },
  patch: { input: forRepository(commitShape), output: patchResult },
});

export type GitAction = z.infer<typeof gitActionSchema>;
export type Overview = z.infer<typeof overviewSchema>;
export type Change = z.infer<typeof changeSchema>;
export type Commit = z.infer<typeof commitSchema>;
export type CommitDetails = z.infer<typeof commitDetailsSchema>;
export type DiffSource = z.infer<typeof diffSourceSchema>;
export type Project = { id: string; name: string };

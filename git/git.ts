import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { CommitContext } from "../commit-message.js";
import type { Change, Commit, CommitDetails, DiffSource, GitAction, Overview } from "../contract.js";

const FIELD = "\x1f";
const RECORD = "\x1e";
const MAX_PATCH_CHARACTERS = 1_000_000;
const MAX_PATCH_FILE_CHARACTERS = 5_000_000;
const READ_TIMEOUT_MILLISECONDS = 25_000;
/** Pushing or creating a worktree of a large repository takes longer than a read. */
const ACTION_TIMEOUT_MILLISECONDS = 300_000;

type GitResult = { exitCode: number; stdout: string; stderr: string };

/**
 * Runs git with an argument list and no shell. --literal-pathspecs matters:
 * folders such as [Gamemode] would otherwise be read as glob patterns. Stash
 * takes no paths here, and with the flag it leaves untracked files behind.
 */
function runGit(repositoryPath: string, args: string[], timeout = READ_TIMEOUT_MILLISECONDS): Promise<GitResult> {
  return new Promise((resolve) => {
    execFile(
      "git",
      [...(args[0] === "stash" ? [] : ["--literal-pathspecs"]), "-c", "core.quotepath=false", ...args],
      {
        cwd: repositoryPath,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_EDITOR: "true", GIT_OPTIONAL_LOCKS: "0" },
        maxBuffer: 32 * 1024 * 1024,
        timeout,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        const exitCode = error === null ? 0 : typeof error.code === "number" ? error.code : -1;
        resolve({ exitCode, stdout, stderr: stderr || error?.message || "" });
      },
    );
  });
}

async function readGit(repositoryPath: string, args: string[]): Promise<string> {
  const result = await runGit(repositoryPath, args);
  if (result.exitCode !== 0) {
    throw new Error(result.stderr.trim());
  }
  return result.stdout;
}

function lines(output: string): string[] {
  return output.split("\n").filter((line) => line !== "");
}

function parseChanges(output: string): Change[] {
  const entries = output.split("\0");
  const changes: Change[] = [];
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index];
    if (entry === "") continue;
    const indexStatus = entry[0];
    const worktreeStatus = entry[1];
    const isRename = indexStatus === "R" || indexStatus === "C";
    changes.push({
      path: entry.slice(3),
      previousPath: isRename ? entries[++index] : null,
      indexStatus,
      worktreeStatus,
    });
  }
  return changes;
}

async function readOperation(repositoryPath: string): Promise<Overview["operation"]> {
  const gitDirectory = (await readGit(repositoryPath, ["rev-parse", "--absolute-git-dir"])).trim();
  const has = (name: string) => existsSync(path.join(gitDirectory, name));
  if (has("rebase-merge") || has("rebase-apply")) return "rebase";
  if (has("MERGE_HEAD")) return "merge";
  if (has("CHERRY_PICK_HEAD")) return "cherry-pick";
  if (has("REVERT_HEAD")) return "revert";
  return "none";
}

async function readRefs(repositoryPath: string) {
  const format = ["%(refname)", "%(objectname)", "%(*objectname)", "%(upstream:short)", "%(upstream:track,nobracket)", "%(HEAD)"].join("%1f");
  const output = await readGit(repositoryPath, ["for-each-ref", `--format=${format}`, "refs/heads", "refs/remotes", "refs/tags"]);
  const refs: Pick<Overview, "branches" | "remoteBranches" | "tags"> = { branches: [], remoteBranches: [], tags: [] };
  for (const line of lines(output)) {
    const [fullName, objectHash, peeledHash, upstream, tracking, head] = line.split(FIELD);
    const hash = peeledHash || objectHash;
    if (fullName.startsWith("refs/heads/")) {
      refs.branches.push({ name: fullName.slice("refs/heads/".length), hash, upstream, tracking, isCurrent: head === "*" });
    } else if (fullName.startsWith("refs/remotes/")) {
      if (!fullName.endsWith("/HEAD")) refs.remoteBranches.push({ name: fullName.slice("refs/remotes/".length), hash });
    } else {
      refs.tags.push({ name: fullName.slice("refs/tags/".length), hash });
    }
  }
  return refs;
}

async function readStashes(repositoryPath: string): Promise<Overview["stashes"]> {
  const output = await readGit(repositoryPath, ["stash", "list", `--format=%H${FIELD}%gs`]);
  return lines(output).map((line, index) => {
    const [hash, message] = line.split(FIELD);
    return { index, hash, message };
  });
}

async function readWorktrees(repositoryPath: string): Promise<Overview["worktrees"]> {
  const output = await readGit(repositoryPath, ["worktree", "list", "--porcelain"]);
  return output
    .split(/\n\n/)
    .filter((block) => block.startsWith("worktree "))
    .map((block) => {
      const blockLines = block.split("\n");
      const branchLine = blockLines.find((line) => line.startsWith("branch "));
      return {
        path: blockLines[0].slice("worktree ".length),
        branch: branchLine ? branchLine.slice("branch refs/heads/".length) : "detached",
      };
    });
}

async function readRemotes(repositoryPath: string): Promise<Overview["remotes"]> {
  const output = await readGit(repositoryPath, ["remote", "-v"]);
  return lines(output)
    .filter((line) => line.endsWith(" (fetch)"))
    .map((line) => {
      const [name, url] = line.slice(0, -" (fetch)".length).split("\t");
      return { name, url };
    });
}

export async function readOverview(repositoryPath: string): Promise<Overview> {
  const [head, currentBranch, operation, refs, stashes, worktrees, status, remotes] = await Promise.all([
    runGit(repositoryPath, ["rev-parse", "--verify", "-q", "HEAD"]),
    runGit(repositoryPath, ["branch", "--show-current"]),
    readOperation(repositoryPath),
    readRefs(repositoryPath),
    readStashes(repositoryPath),
    readWorktrees(repositoryPath),
    readGit(repositoryPath, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]),
    readRemotes(repositoryPath),
  ]);
  return {
    headHash: head.stdout.trim(),
    currentBranch: currentBranch.stdout.trim(),
    operation,
    ...refs,
    stashes,
    worktrees,
    remotes,
    changes: parseChanges(status),
  };
}

export async function readHistory(
  repositoryPath: string,
  limit: number,
  onlyRef: string | null,
): Promise<{ commits: Commit[]; hasMore: boolean }> {
  const head = await runGit(repositoryPath, ["rev-parse", "--verify", "-q", "HEAD"]);
  if (head.exitCode !== 0) return { commits: [], hasMore: false };
  const format = ["%H", "%P", "%an", "%at", "%D", "%s"].join("%x1f") + "%x1e";
  const output = await readGit(repositoryPath, [
    "log", "--topo-order", "--decorate=full", `--max-count=${limit + 1}`, `--format=${format}`,
    ...(onlyRef === null ? ["--branches", "--remotes", "--tags", "HEAD"] : [onlyRef]),
    "--",
  ]);
  const commits = output
    .split(RECORD)
    .map((record) => record.replace(/^\n/, ""))
    .filter((record) => record !== "")
    .map((record) => {
      const [hash, parents, authorName, authoredAt, refs, subject] = record.split(FIELD);
      return {
        hash,
        parents: parents === "" ? [] : parents.split(" "),
        authorName,
        authoredAt: Number(authoredAt),
        refs: refs === "" ? [] : refs.split(", "),
        subject,
      };
    });
  return { commits: commits.slice(0, limit), hasMore: commits.length > limit };
}

export async function readCommitDetails(repositoryPath: string, commitHash: string): Promise<CommitDetails> {
  const format = ["%H", "%P", "%an", "%ae", "%at", "%B"].join("%x1f");
  const [header, names] = await Promise.all([
    readGit(repositoryPath, ["show", "--no-patch", `--format=${format}`, commitHash]),
    readGit(repositoryPath, ["show", "--format=", "--name-status", "-z", "-M", "--diff-merges=first-parent", commitHash]),
  ]);
  const [hash, parents, authorName, authorEmail, authoredAt, message] = header.split(FIELD);
  const entries = names.split("\0").filter((entry) => entry !== "");
  const files: CommitDetails["files"] = [];
  for (let index = 0; index < entries.length; index++) {
    const status = entries[index][0];
    const isRename = status === "R" || status === "C";
    const previousPath = isRename ? entries[++index] : null;
    files.push({ status, previousPath, path: entries[++index] });
  }
  return {
    hash,
    parents: parents === "" ? [] : parents.split(" "),
    authorName,
    authorEmail,
    authoredAt: Number(authoredAt),
    message: message.trim(),
    files,
  };
}

function assertInsideRepository(repositoryPath: string, filePath: string): void {
  const relative = path.relative(repositoryPath, path.resolve(repositoryPath, filePath));
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("The file is outside the repository.");
  }
}

export async function readDiff(
  repositoryPath: string,
  source: DiffSource,
  filePath: string,
  previousPath: string | null,
): Promise<{ patch: string; isTruncated: boolean }> {
  assertInsideRepository(repositoryPath, filePath);
  const paths = previousPath === null ? [filePath] : [previousPath, filePath];
  let output: string;
  if (source.kind === "commit") {
    output = await readGit(repositoryPath, ["show", "--format=", "--patch", "-M", "--diff-merges=first-parent", source.hash, "--", ...paths]);
  } else if (source.kind === "staged") {
    output = await readGit(repositoryPath, ["diff", "--cached", "-M", "--", ...paths]);
  } else if (source.kind === "unstaged") {
    output = await readGit(repositoryPath, ["diff", "-M", "--", ...paths]);
  } else {
    // --no-index exits with 1 when the files differ, which is the normal case here.
    output = (await runGit(repositoryPath, ["diff", "--no-index", "--", "/dev/null", filePath])).stdout;
  }
  return { patch: output.slice(0, MAX_PATCH_CHARACTERS), isTruncated: output.length > MAX_PATCH_CHARACTERS };
}

export async function readPatch(repositoryPath: string, commitHash: string): Promise<{ fileName: string; patch: string }> {
  const patch = await readGit(repositoryPath, [
    "show", "--pretty=email", "--patch-with-stat", "--binary", "--diff-merges=first-parent", commitHash,
  ]);
  if (patch.length > MAX_PATCH_FILE_CHARACTERS) {
    throw new Error("This commit is too large to export here. Use git format-patch in a terminal.");
  }
  return { fileName: `${commitHash.slice(0, 7)}.patch`, patch };
}

type SimpleAction = Exclude<GitAction, { type: "push" | "continueOperation" | "abortOperation" }>;

/** The git arguments for every action that needs no knowledge of the repository. */
export function toGitArguments(action: SimpleAction): string[] {
  switch (action.type) {
    case "stage": return ["add", "-A", "--", ...action.paths];
    case "unstage": return ["reset", "-q", "--", ...action.paths];
    case "stageAll": return ["add", "-A"];
    case "unstageAll": return ["reset", "-q"];
    case "discard": return action.isUntracked ? ["clean", "-f", "--", action.path] : ["restore", "--", action.path];
    case "commit": return ["commit", "-m", action.message, ...(action.amend ? ["--amend"] : [])];
    case "checkout": return ["checkout", action.ref, "--"];
    case "checkoutRemote": return ["checkout", "--track", action.branch];
    case "createBranch": return ["checkout", "-b", action.name, action.startPoint];
    case "renameBranch": return ["branch", "-m", action.name, action.newName];
    case "deleteBranch": return ["branch", action.force ? "-D" : "-d", action.name];
    case "createTag": return ["tag", action.name, action.startPoint];
    case "deleteTag": return ["tag", "-d", action.name];
    case "createAnnotatedTag": return ["tag", "-a", action.name, "-m", action.message, action.startPoint];
    case "createWorktree": return ["worktree", "add", "-b", action.newBranch, "--", action.folder, action.startPoint];
    case "deleteRemoteBranch": return ["push", action.remote, "--delete", action.branch];
    case "fetch": return ["fetch", "--all", "--prune"];
    case "pull": return ["pull", "--ff-only"];
    case "stashSave": return [
      "stash", "push",
      ...(action.includeUntracked ? ["--include-untracked"] : []),
      ...(action.message === "" ? [] : ["-m", action.message]),
    ];
    case "stashApply": return ["stash", "apply", `stash@{${action.index}}`];
    case "stashPop": return ["stash", "pop", `stash@{${action.index}}`];
    case "stashDrop": return ["stash", "drop", `stash@{${action.index}}`];
    case "merge": return ["merge", "--no-edit", action.ref];
    case "rebase": return ["rebase", action.onto];
    case "cherryPick": return ["cherry-pick", action.hash];
    case "revert": return ["revert", "--no-edit", action.hash];
    case "reset": return ["reset", `--${action.mode}`, action.hash];
  }
}

async function argumentsFor(repositoryPath: string, action: GitAction): Promise<string[]> {
  if (action.type === "continueOperation" || action.type === "abortOperation") {
    const operation = await readOperation(repositoryPath);
    if (operation === "none") throw new Error("No merge, rebase, cherry-pick or revert is in progress.");
    return [operation, action.type === "continueOperation" ? "--continue" : "--abort"];
  }
  if (action.type === "push") {
    const force = action.force ? ["--force-with-lease"] : [];
    const upstream = await runGit(repositoryPath, ["rev-parse", "--abbrev-ref", "@{upstream}"]);
    if (upstream.exitCode === 0) return ["push", ...force];
    const branch = (await readGit(repositoryPath, ["branch", "--show-current"])).trim();
    return ["push", ...force, "--set-upstream", "origin", branch];
  }
  if (action.type === "cherryPick" || action.type === "revert") {
    // A merge commit has two parents; git needs to be told which side is the base.
    const secondParent = await runGit(repositoryPath, ["rev-parse", "--verify", "-q", `${action.hash}^2`]);
    const [command, ...rest] = toGitArguments(action);
    return secondParent.exitCode === 0 ? [command, "-m", "1", ...rest] : [command, ...rest];
  }
  return toGitArguments(action);
}

export async function runAction(repositoryPath: string, action: GitAction): Promise<{ ok: boolean; message: string }> {
  if (action.type === "discard") assertInsideRepository(repositoryPath, action.path);
  const result = await runGit(repositoryPath, await argumentsFor(repositoryPath, action), ACTION_TIMEOUT_MILLISECONDS);
  const message = [result.stdout, result.stderr].map((text) => text.trim()).filter(Boolean).join("\n");
  return { ok: result.exitCode === 0, message: message.slice(0, 4000) };
}

/**
 * Clones into a new or empty folder. The token goes in through git's environment
 * configuration, so it is not on the command line and is not written to .git/config.
 * The machine's own credential helper is switched off, so git never opens its own sign-in
 * window: the account saved in Git View is the only login used.
 * An empty header means "Clone with URL": no account, so git uses its normal login and may
 * open its own sign-in window for a private repository.
 */
export async function cloneRepository(
  cloneUrl: string,
  destination: string,
  authorizationHeader: string,
): Promise<{ ok: boolean; message: string; path: string }> {
  if (!path.isAbsolute(destination)) throw new Error("Choose an absolute destination folder.");
  if (existsSync(destination) && readdirSync(destination).length > 0) throw new Error("The destination folder is not empty.");
  mkdirSync(path.dirname(destination), { recursive: true });
  const hasAccount = authorizationHeader !== "";
  const result = await new Promise<GitResult>((resolve) => {
    execFile(
      "git",
      hasAccount ? ["-c", "credential.helper=", "clone", "--", cloneUrl, destination] : ["clone", "--", cloneUrl, destination],
      {
        env: hasAccount
          ? {
              ...process.env,
              GIT_TERMINAL_PROMPT: "0",
              GCM_INTERACTIVE: "never",
              GIT_CONFIG_COUNT: "1",
              GIT_CONFIG_KEY_0: "http.extraHeader",
              GIT_CONFIG_VALUE_0: `Authorization: ${authorizationHeader}`,
            }
          : { ...process.env, GIT_TERMINAL_PROMPT: "0" },
        maxBuffer: 32 * 1024 * 1024,
        timeout: ACTION_TIMEOUT_MILLISECONDS,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        const exitCode = error === null ? 0 : typeof error.code === "number" ? error.code : -1;
        resolve({ exitCode, stdout, stderr: stderr || error?.message || "" });
      },
    );
  });
  const secret = authorizationHeader.replace(/^(Basic|Bearer)\s+/, "");
  const readableOutput = [result.stdout, result.stderr].map((text) => text.trim()).filter(Boolean).join("\n");
  const message = hasAccount ? readableOutput.replaceAll(authorizationHeader, "***").replaceAll(secret, "***") : readableOutput;
  return { ok: result.exitCode === 0, message: message.slice(0, 4000), path: destination };
}

const MAX_COMMIT_CONTEXT_CHARACTERS = 60_000;

/** What the AI needs to write a message: the staged diff, or when amending, the whole commit as it will be. */
export async function readCommitContext(repositoryPath: string, isAmend: boolean): Promise<CommitContext> {
  const baseCommit = isAmend ? "HEAD^" : "HEAD";
  const base = await runGit(repositoryPath, ["rev-parse", "--verify", "-q", baseCommit]);
  // Before the first commit (or when amending it) the base is git's empty tree. Git computes its id,
  // which differs between SHA-1 and SHA-256 repositories.
  const baseArgument = base.exitCode === 0 ? baseCommit : (await readGit(repositoryPath, ["hash-object", "-t", "tree", "/dev/null"])).trim();
  const [stat, diff, subjects] = await Promise.all([
    readGit(repositoryPath, ["diff", "--cached", "--stat", "-M", baseArgument]),
    readGit(repositoryPath, ["diff", "--cached", "-M", baseArgument]),
    runGit(repositoryPath, ["log", "-10", "--format=%s"]),
  ]);
  if (diff.trim() === "") throw new Error("Nothing is staged. Stage the files to describe first.");
  return {
    stat,
    diff: diff.slice(0, MAX_COMMIT_CONTEXT_CHARACTERS),
    isTruncated: diff.length > MAX_COMMIT_CONTEXT_CHARACTERS,
    recentSubjects: subjects.exitCode === 0 ? lines(subjects.stdout) : [],
    isAmend,
  };
}

/** An empty folder for the helper agent, so it never works inside the repository. */
export function ensureComposeFolder(): string {
  const folder = path.join(os.tmpdir(), "git-view-compose");
  mkdirSync(folder, { recursive: true });
  return folder;
}

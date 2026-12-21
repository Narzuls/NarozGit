import type { Change, Overview } from "./contract.js";

/** Git's porcelain codes for a file with an unresolved conflict. */
const CONFLICT_CODES = new Set(["UU", "AA", "DD", "AU", "UA", "DU", "UD"]);

export function isConflicted(change: Change): boolean {
  return CONFLICT_CODES.has(change.indexStatus + change.worktreeStatus);
}

export function conflictedPaths(overview: Overview): string[] {
  return overview.changes.filter(isConflicted).map((change) => change.path);
}

/** The instructions the agent receives. The file list comes from git, never from the browser. */
export function buildConflictPrompt(overview: Overview, extraInstructions: string): string {
  const operation = overview.operation === "none" ? "a stash apply" : `a ${overview.operation}`;
  const files = conflictedPaths(overview).map((path) => `- ${path}`).join("\n");
  const extra = extraInstructions.trim();
  return [
    `This repository has merge conflicts from ${operation} on branch "${overview.currentBranch || "(detached HEAD)"}".`,
    "Conflicted files:",
    files,
    "",
    "Resolve every conflict: open each file, understand what both sides intended, remove all <<<<<<<, =======, >>>>>>> markers and keep the behaviour of both sides where possible.",
    "After a file is resolved, run `git add -- <file>` on it.",
    "Do NOT run git commit, git merge --continue, git rebase --continue, git cherry-pick --continue, git revert --continue, git reset, git checkout, git stash drop or git push. Do NOT abort the operation. The user reviews the result and continues it.",
    "If the project has an obvious quick build or test command, run it to check the result.",
    "When you are done, reply with a short summary: for each file, what you kept from each side and anything you are unsure about.",
    ...(extra === "" ? [] : ["", "Extra instructions from the user:", extra]),
  ].join("\n");
}

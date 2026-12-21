import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { buildConflictPrompt, conflictedPaths } from "../conflicts.ts";
import { readOverview, runAction } from "../git/git.ts";

function conflictedRepository() {
  const repository = mkdtempSync(path.join(os.tmpdir(), "git-view-conflict-"));
  const git = (...args) => execFileSync("git", args, { cwd: repository, stdio: "pipe" });
  git("init", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  writeFileSync(path.join(repository, "a.txt"), "base\n");
  git("add", "-A");
  git("commit", "-m", "base");
  git("checkout", "-b", "feature");
  writeFileSync(path.join(repository, "a.txt"), "feature\n");
  git("commit", "-am", "feature change");
  git("checkout", "main");
  writeFileSync(path.join(repository, "a.txt"), "main\n");
  git("commit", "-am", "main change");
  return { repository, git };
}

test("a merge conflict is listed and the prompt names the file and forbids committing", async () => {
  const { repository } = conflictedRepository();
  const merge = await runAction(repository, { type: "merge", ref: "feature" });
  assert.equal(merge.ok, false);
  const overview = await readOverview(repository);
  assert.deepEqual(conflictedPaths(overview), ["a.txt"]);
  const prompt = buildConflictPrompt(overview, "");
  assert.match(prompt, /- a\.txt/);
  assert.match(prompt, /a merge/);
  assert.match(prompt, /Do NOT run git commit/);
  assert.doesNotMatch(prompt, /Extra instructions/);
  assert.match(buildConflictPrompt(overview, "  keep ours  "), /Extra instructions from the user:\nkeep ours$/);
});

test("a stash pop conflict is found even though no merge is in progress", async () => {
  const { repository, git } = conflictedRepository();
  writeFileSync(path.join(repository, "a.txt"), "stashed\n");
  git("stash", "push", "-m", "work");
  writeFileSync(path.join(repository, "a.txt"), "changed after\n");
  git("commit", "-am", "later change");
  await runAction(repository, { type: "stashPop", index: 0 });
  const overview = await readOverview(repository);
  assert.equal(overview.operation, "none");
  assert.deepEqual(conflictedPaths(overview), ["a.txt"]);
  assert.match(buildConflictPrompt(overview, ""), /a stash apply/);
});

test("a clean repository has no conflicted files", async () => {
  const { repository } = conflictedRepository();
  assert.deepEqual(conflictedPaths(await readOverview(repository)), []);
});

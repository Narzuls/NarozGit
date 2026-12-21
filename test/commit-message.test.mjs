import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { buildCommitPrompt, cleanCommitMessage } from "../commit-message.ts";
import { ensureComposeFolder, readCommitContext } from "../git/git.ts";

const baseContext = { stat: " a.txt | 1 +\n", diff: "+hello\n", isTruncated: false, recentSubjects: ["feat: first"], isAmend: false };

function newRepository() {
  const repository = mkdtempSync(path.join(os.tmpdir(), "git-view-compose-"));
  const git = (...args) => execFileSync("git", args, { cwd: repository, stdio: "pipe" });
  git("init", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  return { repository, git, write: (name, text) => writeFileSync(path.join(repository, name), text) };
}

test("the prompt carries the rules, the files, the recent subjects and the diff", () => {
  const prompt = buildCommitPrompt(baseContext);
  assert.match(prompt, /at most 72 characters/);
  assert.match(prompt, /Reply with the commit message only/);
  assert.match(prompt, /- feat: first/);
  assert.match(prompt, /a\.txt \| 1 \+/);
  assert.match(prompt, /\nDiff:\n\+hello/);
  assert.doesNotMatch(prompt, /cut because it is large/);
  assert.doesNotMatch(prompt, /after the amend/);
});

test("the prompt says when the diff was cut and when the message replaces the last commit's", () => {
  const prompt = buildCommitPrompt({ ...baseContext, isTruncated: true, isAmend: true, recentSubjects: [] });
  assert.match(prompt, /cut because it is large/);
  assert.match(prompt, /after the amend/);
  assert.match(prompt, /\(none yet\)/);
});

test("cleanCommitMessage strips fences, quotes and labels but keeps a normal message", () => {
  assert.equal(cleanCommitMessage("```\nFix login\n\nBody line\n```"), "Fix login\n\nBody line");
  assert.equal(cleanCommitMessage('"Fix login"'), "Fix login");
  assert.equal(cleanCommitMessage("Commit message: Fix login"), "Fix login");
  assert.equal(cleanCommitMessage("  Fix login\n\nWhy it changed.\n"), "Fix login\n\nWhy it changed.");
  assert.equal(cleanCommitMessage("   "), "");
});

test("readCommitContext describes the staged change and the recent subjects", async () => {
  const { repository, git, write } = newRepository();
  write("a.txt", "one\n");
  git("add", "-A");
  git("commit", "-m", "feat: first");
  write("a.txt", "one\ntwo\n");
  git("add", "-A");
  const context = await readCommitContext(repository, false);
  assert.match(context.diff, /\+two/);
  assert.match(context.stat, /a\.txt/);
  assert.deepEqual(context.recentSubjects, ["feat: first"]);
  assert.equal(context.isTruncated, false);
});

test("readCommitContext refuses when nothing is staged", async () => {
  const { repository, git, write } = newRepository();
  write("a.txt", "one\n");
  git("add", "-A");
  git("commit", "-m", "first");
  write("a.txt", "changed\n");
  await assert.rejects(readCommitContext(repository, false), /Nothing is staged/);
});

test("readCommitContext works before the first commit and for amending the first commit", async () => {
  const { repository, git, write } = newRepository();
  write("a.txt", "one\n");
  git("add", "-A");
  const beforeCommit = await readCommitContext(repository, false);
  assert.match(beforeCommit.diff, /\+one/);
  assert.deepEqual(beforeCommit.recentSubjects, []);
  git("commit", "-m", "first");
  const amended = await readCommitContext(repository, true);
  assert.match(amended.diff, /\+one/);
  assert.equal(amended.isAmend, true);
});

test("amend describes the last commit together with what is staged now", async () => {
  const { repository, git, write } = newRepository();
  write("a.txt", "one\n");
  git("add", "-A");
  git("commit", "-m", "first");
  write("b.txt", "bee\n");
  git("add", "-A");
  git("commit", "-m", "second");
  write("c.txt", "see\n");
  git("add", "-A");
  const amended = await readCommitContext(repository, true);
  assert.match(amended.diff, /\+bee/);
  assert.match(amended.diff, /\+see/);
  assert.doesNotMatch(amended.diff, /\+one/);
});

test("a very large diff is cut and flagged", async () => {
  const { repository, git, write } = newRepository();
  write("big.txt", "x".repeat(100_000) + "\n");
  git("add", "-A");
  const context = await readCommitContext(repository, false);
  assert.equal(context.isTruncated, true);
  assert.equal(context.diff.length, 60_000);
});

test("the compose folder is an existing, empty-purpose folder outside any repository", () => {
  const folder = ensureComposeFolder();
  assert.equal(folder, path.join(os.tmpdir(), "git-view-compose"));
});

test("toModelSelection leaves out a missing service tier so the request is valid JSON", async () => {
  const { toModelSelection } = await import("../ui/model-selection.ts");
  const withoutTier = toModelSelection({ providerId: "p", model: "m", reasoningLevel: "low", serviceTier: undefined });
  assert.equal("serviceTier" in withoutTier, false);
  assert.deepEqual(JSON.parse(JSON.stringify(withoutTier)), withoutTier);
  assert.equal(toModelSelection({ providerId: "p", model: "m", reasoningLevel: "low", serviceTier: "fast" }).serviceTier, "fast");
});

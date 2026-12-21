import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { cloneRepository, readCommitDetails, readDiff, readHistory, readOverview, readPatch, runAction } from "../git/git.ts";
import http from "node:http";
import { layoutGraph } from "../ui/graph-layout.ts";

let repository;
const git = (...args) => execFileSync("git", args, { cwd: repository });
const write = (name, text) => writeFileSync(path.join(repository, name), text);

before(() => {
  repository = mkdtempSync(path.join(os.tmpdir(), "git-view-"));
  git("init", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  mkdirSync(path.join(repository, "[core]"));
  write("[core]/a.txt", "one\n");
});

after(() => rmSync(repository, { recursive: true, force: true }));

test("stages and commits a file inside a bracketed folder", async () => {
  assert.equal((await runAction(repository, { type: "stage", paths: ["[core]/a.txt"] })).ok, true);
  assert.equal((await runAction(repository, { type: "commit", message: "first", amend: false })).ok, true);
  const { commits } = await readHistory(repository, 10, null);
  const details = await readCommitDetails(repository, commits[0].hash);
  assert.deepEqual(details.files.map((file) => file.path), ["[core]/a.txt"]);
});

test("shows changes and their diffs, then discards them", async () => {
  write("[core]/a.txt", "two\n");
  write("new.txt", "new\n");
  const { changes } = await readOverview(repository);
  assert.equal(changes.length, 2);
  assert.match((await readDiff(repository, { kind: "unstaged" }, "[core]/a.txt", null)).patch, /\+two/);
  assert.match((await readDiff(repository, { kind: "untracked" }, "new.txt", null)).patch, /\+new/);
  await runAction(repository, { type: "discard", path: "[core]/a.txt", isUntracked: false });
  await runAction(repository, { type: "discard", path: "new.txt", isUntracked: true });
  assert.equal((await readOverview(repository)).changes.length, 0);
});

test("stashes tracked and untracked files and brings them back", async () => {
  write("[core]/a.txt", "stashed\n");
  write("loose.txt", "loose\n");
  assert.equal((await runAction(repository, { type: "stashSave", message: "wip", includeUntracked: true })).ok, true);
  const stashed = await readOverview(repository);
  assert.equal(stashed.changes.length, 0);
  assert.equal(stashed.stashes.length, 1);
  assert.equal((await runAction(repository, { type: "stashPop", index: 0 })).ok, true);
  assert.equal((await readOverview(repository)).changes.length, 2);
  git("checkout", "--", ".");
  rmSync(path.join(repository, "loose.txt"));
});

test("reports a merge conflict and aborts it", async () => {
  await runAction(repository, { type: "createBranch", name: "other", startPoint: "main" });
  write("[core]/a.txt", "other\n");
  git("commit", "-am", "other");
  git("checkout", "main");
  write("[core]/a.txt", "main\n");
  git("commit", "-am", "main");
  assert.equal((await runAction(repository, { type: "merge", ref: "other" })).ok, false);
  assert.equal((await readOverview(repository)).operation, "merge");
  assert.equal((await runAction(repository, { type: "abortOperation" })).ok, true);
  assert.equal((await readOverview(repository)).operation, "none");
});

test("reverts a merge commit, exports a patch and adds an annotated tag", async () => {
  git("checkout", "-b", "side");
  write("side.txt", "side\n");
  git("add", "-A");
  git("commit", "-m", "side");
  git("checkout", "main");
  git("merge", "--no-ff", "-m", "merge side", "side");
  const { commits } = await readHistory(repository, 10, "main");
  assert.match((await readPatch(repository, commits[0].hash)).patch, /side\.txt/);
  assert.equal((await runAction(repository, { type: "createAnnotatedTag", name: "v1", message: "one", startPoint: "main" })).ok, true);
  assert.equal((await runAction(repository, { type: "revert", hash: commits[0].hash })).ok, true);
});

test("creates a worktree and deletes a remote branch", async () => {
  const outside = mkdtempSync(path.join(os.tmpdir(), "git-view-extra-"));
  const remote = path.join(outside, "remote.git");
  execFileSync("git", ["init", "--bare", remote]);
  git("remote", "add", "origin", remote);
  git("push", "origin", "side");
  assert.equal((await runAction(repository, { type: "deleteRemoteBranch", remote: "origin", branch: "side" })).ok, true);
  const folder = path.join(outside, "tree");
  assert.equal((await runAction(repository, { type: "createWorktree", folder, newBranch: "tree", startPoint: "main" })).ok, true);
  const overview = await readOverview(repository);
  assert.equal(overview.worktrees.length, 2);
  assert.deepEqual(overview.remotes.map((entry) => entry.name), ["origin"]);
  rmSync(outside, { recursive: true, force: true });
});

test("refuses files outside the repository", async () => {
  await assert.rejects(readDiff(repository, { kind: "untracked" }, "../secret.txt", null), /outside/);
});

test("lays a merge out on two lanes", () => {
  const rows = layoutGraph([
    { hash: "merge", parents: ["left", "right"] },
    { hash: "left", parents: ["base"] },
    { hash: "right", parents: ["base"] },
    { hash: "base", parents: [] },
  ]);
  assert.deepEqual(rows.map((row) => row.column), [0, 0, 1, 0]);
  assert.equal(rows[3].topEdges.length, 2);
});

test("clones into a new folder and refuses a non-empty or relative destination", async () => {
  const parent = mkdtempSync(path.join(os.tmpdir(), "git-view-clone-"));
  const destination = path.join(parent, "nested", "copy");
  const result = await cloneRepository(repository, destination, "Basic c2VjcmV0");
  assert.equal(result.ok, true);
  assert.equal(result.path, destination);
  assert.ok(existsSync(path.join(destination, ".git")));
  await assert.rejects(cloneRepository(repository, destination, "Basic c2VjcmV0"), /not empty/);
  await assert.rejects(cloneRepository(repository, "relative/folder", "Basic c2VjcmV0"), /absolute/);
  rmSync(parent, { recursive: true, force: true });
});

test("a failed clone reports the error and never echoes the authorization header", async () => {
  const parent = mkdtempSync(path.join(os.tmpdir(), "git-view-clone-"));
  const result = await cloneRepository(path.join(parent, "missing-repository"), path.join(parent, "copy"), "Basic c2VjcmV0");
  assert.equal(result.ok, false);
  assert.notEqual(result.message, "");
  assert.doesNotMatch(result.message, /c2VjcmV0/);
  rmSync(parent, { recursive: true, force: true });
});

test("a clone sends the saved token on every request and never falls back to the machine's own login", async () => {
  const requests = [];
  const server = http.createServer((request, response) => {
    requests.push(request.headers.authorization ?? "none");
    response.statusCode = 401;
    response.setHeader("WWW-Authenticate", 'Basic realm="test"');
    response.end("denied");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const parent = mkdtempSync(path.join(os.tmpdir(), "git-view-clone-"));
  const result = await cloneRepository(`http://127.0.0.1:${server.address().port}/r.git`, path.join(parent, "copy"), "Basic dG9rZW4=");
  server.close();
  rmSync(parent, { recursive: true, force: true });
  assert.equal(result.ok, false);
  assert.ok(requests.length > 0);
  assert.deepEqual([...new Set(requests)], ["Basic dG9rZW4="]);
});

test("Clone with URL (empty header) clones without any account", async () => {
  const parent = mkdtempSync(path.join(os.tmpdir(), "git-view-clone-"));
  const destination = path.join(parent, "plain");
  const result = await cloneRepository(repository, destination, "");
  assert.equal(result.ok, true);
  assert.ok(existsSync(path.join(destination, ".git")));
  rmSync(parent, { recursive: true, force: true });
});

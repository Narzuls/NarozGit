import assert from "node:assert/strict";
import { test } from "node:test";
import { buildMenu } from "../ui/menu.ts";

const overview = {
  currentBranch: "feature",
  headHash: "aaaaaaa1",
  branches: [
    { name: "feature", hash: "aaaaaaa1", upstream: "origin/feature", tracking: "", isCurrent: true },
    { name: "main", hash: "bbbbbbb2", upstream: "origin/main", tracking: "", isCurrent: false },
  ],
  remoteBranches: [{ name: "origin/main", hash: "bbbbbbb2" }],
  tags: [],
  stashes: [],
  worktrees: [{ path: "C:/repo", branch: "feature" }],
  remotes: [{ name: "origin", url: "https://github.com/owner/name.git" }],
};

function labelsFor(kind, value, commands = {}) {
  return buildMenu(kind, value, overview, [], commands).filter((entry) => entry.type !== "separator");
}

test("offers to merge another branch into the current one", () => {
  const labels = labelsFor("branch", "main").map((entry) => entry.label);
  assert.ok(labels.includes("Merge main into feature"));
  assert.ok(labels.includes("Rebase feature onto main"));
  assert.ok(labels.includes("Delete main"));
});

test("never offers to merge or delete the current branch", () => {
  const labels = labelsFor("branch", "feature").map((entry) => entry.label);
  assert.ok(!labels.some((label) => label.startsWith("Merge ")));
  assert.ok(!labels.includes("Delete feature"));
});

test("opens a GitHub pull request for a remote branch", () => {
  let opened = "";
  const entries = labelsFor("remote", "origin/main", { openUrl: (url) => (opened = url) });
  entries.find((entry) => entry.label.startsWith("Start a pull request")).select();
  assert.equal(opened, "https://github.com/owner/name/compare/main...feature?expand=1");
});

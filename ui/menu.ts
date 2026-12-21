import type { Commit, GitAction, Overview } from "../contract";
import type { DialogRequest } from "./ActionDialog";

export type RefKind = "branch" | "remote" | "tag";
export type MenuRef = { kind: RefKind; name: string };
export type MenuTargetKind = "commit" | RefKind | "stash" | "worktree";

export type MenuEntry =
  | { type: "item"; label: string; isDestructive?: boolean; select: () => void }
  | { type: "submenu"; label: string; entries: MenuEntry[] }
  | { type: "separator" };

export type MenuCommands = {
  run: (action: GitAction) => void;
  ask: (request: DialogRequest) => void;
  copy: (text: string) => void;
  openUrl: (url: string) => void;
  savePatch: (hash: string) => void;
  solo: (refName: string) => void;
};

/** Turns a git log decoration such as "HEAD -> refs/heads/main" into a ref. */
export function parseRef(decoration: string): MenuRef | null {
  const name = decoration.replace("HEAD -> ", "").replace("tag: ", "");
  if (name.endsWith("/HEAD")) return null;
  if (name.startsWith("refs/heads/")) return { kind: "branch", name: name.slice("refs/heads/".length) };
  if (name.startsWith("refs/remotes/")) return { kind: "remote", name: name.slice("refs/remotes/".length) };
  if (name.startsWith("refs/tags/")) return { kind: "tag", name: name.slice("refs/tags/".length) };
  return null;
}

export function githubUrlOf(remoteUrl: string): string | null {
  const match = remoteUrl.match(/github\.com[:/]+(.+?)(\.git)?\/?$/);
  return match ? `https://github.com/${match[1]}` : null;
}

function encodeBranch(name: string): string {
  return name.split("/").map(encodeURIComponent).join("/");
}

function item(label: string, select: () => void, isDestructive = false): MenuEntry {
  return { type: "item", label, select, isDestructive };
}

function submenu(label: string, entries: MenuEntry[]): MenuEntry {
  return { type: "submenu", label, entries };
}

function joinGroups(groups: MenuEntry[][]): MenuEntry[] {
  return groups
    .filter((group) => group.length > 0)
    .flatMap((group, index) => (index === 0 ? group : [{ type: "separator" as const }, ...group]));
}

function confirmation(title: string, description: string, confirmLabel: string, action: GitAction, isDestructive = false): DialogRequest {
  return { title, description, confirmLabel, isDestructive, buildAction: () => action };
}

export function buildCommitMenu(hash: string, refs: MenuRef[], overview: Overview, commands: MenuCommands): MenuEntry[] {
  const { run, ask, copy } = commands;
  const current = overview.currentBranch;
  const currentName = current || "HEAD";
  const shortHash = hash.slice(0, 7);
  const isHead = hash === overview.headHash;
  const branchRefs = refs.filter((ref) => ref.kind !== "tag" && !(ref.kind === "branch" && ref.name === current));
  const branchPartOf = (remoteName: string) => {
    const remote = overview.remotes.find((candidate) => remoteName.startsWith(`${candidate.name}/`));
    return { remote: remote?.name ?? "", branch: remoteName.slice((remote?.name.length ?? -1) + 1) };
  };

  const sources = branchRefs.map((ref) => ({ value: ref.name, label: ref.name }));
  const integrationSources = sources.length > 0 || isHead ? sources : [{ value: hash, label: shortHash }];
  const integrate = integrationSources.flatMap((source) => [
    item(`Merge ${source.label} into ${currentName}`, () =>
      ask(confirmation(`Merge ${source.label}`, `Merges ${source.label} into ${currentName}.`, "Merge", { type: "merge", ref: source.value }))),
    item(`Rebase ${currentName} onto ${source.label}`, () =>
      ask(confirmation(`Rebase onto ${source.label}`, `Replays the commits of ${currentName} on top of ${source.label}. This rewrites history.`, "Rebase", { type: "rebase", onto: source.value }, true))),
  ]);

  const checkoutByLabel = new Map<string, MenuEntry>();
  for (const ref of branchRefs) {
    const localName = ref.kind === "remote" ? branchPartOf(ref.name).branch : ref.name;
    if (localName === current) continue;
    const hasLocal = overview.branches.some((branch) => branch.name === localName);
    const label = hasLocal ? localName : `${ref.name} as a local branch`;
    const action: GitAction = hasLocal ? { type: "checkout", ref: localName } : { type: "checkoutRemote", branch: ref.name };
    checkoutByLabel.set(label, item(label, () => run(action)));
  }
  const checkout = submenu("Checkout", [
    ...checkoutByLabel.values(),
    item("This commit (detached HEAD)", () => run({ type: "checkout", ref: hash })),
  ]);

  const mainFolder = overview.worktrees[0]?.path ?? "";
  const worktree = submenu(
    "Create worktree from",
    [...sources, { value: hash, label: `commit ${shortHash}` }].map((source) =>
      item(source.label, () =>
        ask({
          title: `Create worktree from ${source.label}`,
          description: "A second folder with its own new branch.",
          confirmLabel: "Create",
          inputs: [
            { label: "New branch name", initialValue: "" },
            { label: "Folder", initialValue: `${mainFolder}-worktree` },
          ],
          buildAction: ([newBranch, folder]) => ({ type: "createWorktree", newBranch, folder, startPoint: source.value }),
        }))),
  );

  const resetItem = (mode: "soft" | "mixed" | "hard", label: string, description: string) =>
    item(label, () =>
      ask(confirmation(`Reset (${mode}) to ${shortHash}`, description, "Reset", { type: "reset", hash, mode }, true)), mode === "hard");

  const commitActions: MenuEntry[] = [
    item("Create branch here", () =>
      ask({
        title: `Branch from ${shortHash}`,
        description: "Creates the branch and switches to it.",
        confirmLabel: "Create",
        inputs: [{ label: "Branch name", initialValue: "" }],
        buildAction: ([name]) => ({ type: "createBranch", name, startPoint: hash }),
      })),
    ...(isHead ? [] : [item("Cherry pick commit", () =>
      ask(confirmation(`Cherry pick ${shortHash}`, `Copies this commit onto ${currentName}.`, "Cherry pick", { type: "cherryPick", hash })))]),
    submenu(`Reset ${currentName} to this commit`, [
      resetItem("soft", "Soft: keep changes staged", "Moves the branch here and keeps the later changes staged."),
      resetItem("mixed", "Mixed: keep changes unstaged", "Moves the branch here and keeps the later changes unstaged."),
      resetItem("hard", "Hard: discard all changes", "Moves the branch here and permanently deletes uncommitted changes."),
    ]),
    item("Revert commit", () =>
      ask(confirmation(`Revert ${shortHash}`, "Adds a new commit that undoes this one.", "Revert", { type: "revert", hash }))),
  ];

  const origin = overview.remotes.find((remote) => remote.name === "origin") ?? overview.remotes[0];
  const githubUrl = origin ? githubUrlOf(origin.url) : null;
  const githubRefs = refs.filter((ref) => ref.kind === "remote" && branchPartOf(ref.name).remote === origin?.name);
  const upstream = overview.branches.find((branch) => branch.isCurrent)?.upstream ?? "";

  const pullRequests = githubUrl === null || upstream === "" ? [] : githubRefs
    .filter((ref) => ref.name !== upstream)
    .map((ref) => item(`Start a pull request to ${ref.name} from ${upstream}`, () =>
      commands.openUrl(`${githubUrl}/compare/${encodeBranch(branchPartOf(ref.name).branch)}...${encodeBranch(branchPartOf(upstream).branch)}?expand=1`)));

  const manage = refs.flatMap((ref): MenuEntry[] => {
    if (ref.kind === "tag") {
      return [item(`Delete tag ${ref.name}`, () =>
        ask(confirmation(`Delete tag ${ref.name}`, "Deletes the local tag only.", "Delete", { type: "deleteTag", name: ref.name }, true)), true)];
    }
    if (ref.kind === "remote") {
      const { remote, branch } = branchPartOf(ref.name);
      return [item(`Delete ${ref.name}`, () =>
        ask(confirmation(`Delete ${ref.name}`, `Deletes the branch ${branch} on ${remote}, for everyone using that repository.`, "Delete on remote", { type: "deleteRemoteBranch", remote, branch }, true)), true)];
    }
    const rename = item(`Rename ${ref.name}`, () =>
      ask({
        title: `Rename ${ref.name}`,
        description: "Choose the new branch name.",
        confirmLabel: "Rename",
        inputs: [{ label: "New name", initialValue: ref.name }],
        buildAction: ([newName]) => ({ type: "renameBranch", name: ref.name, newName }),
      }));
    if (ref.name === current) return [rename];
    return [
      rename,
      item(`Delete ${ref.name}`, () =>
        ask(confirmation(`Delete ${ref.name}`, "Git refuses if the branch has unmerged commits.", "Delete", { type: "deleteBranch", name: ref.name, force: false }, true)), true),
      item(`Force delete ${ref.name}`, () =>
        ask(confirmation(`Force delete ${ref.name}`, "Unmerged commits on this branch can be lost.", "Force delete", { type: "deleteBranch", name: ref.name, force: true }, true)), true),
    ];
  });

  const copies: MenuEntry[] = [
    ...refs.map((ref) => item(refs.length === 1 ? `Copy ${ref.kind === "tag" ? "tag" : "branch"} name` : `Copy name: ${ref.name}`, () => copy(ref.name))),
    item("Copy commit sha", () => copy(hash)),
    ...(githubUrl === null ? [] : [
      ...githubRefs.map((ref) => item(`Copy link to branch: ${ref.name}`, () => copy(`${githubUrl}/tree/${encodeBranch(branchPartOf(ref.name).branch)}`))),
      item(`Copy link to this commit on remote: ${origin.name}`, () => copy(`${githubUrl}/commit/${hash}`)),
    ]),
    item("Create patch from commit", () => commands.savePatch(hash)),
  ];

  const solo = refs.map((ref) => item(`Solo ${ref.name}`, () => commands.solo(ref.name)));

  const tags: MenuEntry[] = [
    item("Create tag here", () =>
      ask({
        title: `Tag ${shortHash}`,
        description: "Creates a local tag.",
        confirmLabel: "Create",
        inputs: [{ label: "Tag name", initialValue: "" }],
        buildAction: ([name]) => ({ type: "createTag", name, startPoint: hash }),
      })),
    item("Create annotated tag here", () =>
      ask({
        title: `Annotated tag ${shortHash}`,
        description: "Creates a local tag with a message.",
        confirmLabel: "Create",
        inputs: [{ label: "Tag name", initialValue: "" }, { label: "Message", initialValue: "" }],
        buildAction: ([name, message]) => ({ type: "createAnnotatedTag", name, message, startPoint: hash }),
      })),
  ];

  return joinGroups([integrate, [checkout], [worktree], commitActions, pullRequests, manage, copies, solo, tags]);
}

/** The menu for whatever was right-clicked; an empty list means no menu. */
export function buildMenu(
  kind: MenuTargetKind,
  value: string,
  overview: Overview,
  commits: Commit[],
  commands: MenuCommands,
): MenuEntry[] {
  if (kind === "commit") {
    const decorations = commits.find((commit) => commit.hash === value)?.refs ?? [];
    const refs = decorations.map(parseRef).filter((ref) => ref !== null);
    return buildCommitMenu(value, refs, overview, commands);
  }
  if (kind === "stash") {
    const stash = overview.stashes.find((candidate) => candidate.hash === value);
    if (stash === undefined) return [];
    return joinGroups([
      [
        item("Apply stash", () => commands.run({ type: "stashApply", index: stash.index })),
        item("Pop stash", () => commands.run({ type: "stashPop", index: stash.index })),
      ],
      [item("Drop stash", () => commands.ask(confirmation("Drop stash", stash.message, "Drop", { type: "stashDrop", index: stash.index }, true)), true)],
    ]);
  }
  if (kind === "worktree") {
    return [item("Copy folder path", () => commands.copy(value))];
  }
  const refsOfKind = { branch: overview.branches, remote: overview.remoteBranches, tag: overview.tags }[kind];
  const found = refsOfKind.find((ref) => ref.name === value);
  return found === undefined ? [] : buildCommitMenu(found.hash, [{ kind, name: value }], overview, commands);
}

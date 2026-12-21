import type { ReactNode } from "react";
import type { Overview } from "../contract";
import type { MenuTargetKind } from "./menu";

export function RefSidebar(props: { overview: Overview; onSelectCommit: (hash: string) => void }) {
  const { overview } = props;

  const row = (kind: MenuTargetKind, value: string, label: string, hash: string | null, isCurrent = false) => (
    <button
      key={`${kind}:${value}`}
      type="button"
      title={label}
      data-menu-kind={kind}
      data-menu-value={value}
      className={`block w-full truncate rounded px-2 py-1 text-left text-xs hover:bg-muted ${isCurrent ? "font-semibold" : ""}`}
      onClick={() => {
        if (hash !== null) props.onSelectCommit(hash);
      }}
    >
      {label}
    </button>
  );

  const section = (title: string, children: ReactNode[]) => (
    <details open className="mb-2">
      <summary className="cursor-pointer px-2 py-1 text-xs font-semibold text-muted-foreground">
        {title} ({children.length})
      </summary>
      {children}
    </details>
  );

  return (
    <nav className="w-56 shrink-0 overflow-y-auto border-r border-border p-2">
      {section("Branches", overview.branches.map((branch) =>
        row("branch", branch.name, branch.tracking ? `${branch.name} (${branch.tracking})` : branch.name, branch.hash, branch.isCurrent)))}
      {section("Remote branches", overview.remoteBranches.map((branch) => row("remote", branch.name, branch.name, branch.hash)))}
      {section("Tags", overview.tags.map((tag) => row("tag", tag.name, tag.name, tag.hash)))}
      {section("Stashes", overview.stashes.map((stash) => row("stash", stash.hash, stash.message, stash.hash)))}
      {section("Worktrees", overview.worktrees.map((worktree) =>
        row("worktree", worktree.path, `${worktree.branch}: ${worktree.path}`, null)))}
    </nav>
  );
}

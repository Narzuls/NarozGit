import { useState } from "react";
import type { Change, DiffSource, GitAction } from "../contract";
import type { DialogRequest } from "./ActionDialog";
import { ActionButton, FileRow } from "./shared";

export function ChangesPanel(props: {
  changes: Change[];
  selectedPath: string | null;
  isBusy: boolean;
  onSelectFile: (source: DiffSource, path: string, previousPath: string | null) => void;
  onRun: (action: GitAction) => Promise<boolean>;
  onAsk: (request: DialogRequest) => void;
}) {
  const [message, setMessage] = useState("");
  const [amend, setAmend] = useState(false);
  const staged = props.changes.filter((change) => change.indexStatus !== " " && change.indexStatus !== "?");
  const unstaged = props.changes.filter((change) => change.worktreeStatus !== " ");
  const pathsOf = (change: Change) => (change.previousPath === null ? [change.path] : [change.previousPath, change.path]);

  async function commit() {
    const succeeded = await props.onRun({ type: "commit", message: message.trim(), amend });
    if (succeeded) {
      setMessage("");
      setAmend(false);
    }
  }

  return (
    <div className="space-y-3">
      <section>
        <header className="flex items-center justify-between">
          <h3 className="text-xs font-semibold">Unstaged ({unstaged.length})</h3>
          <ActionButton disabled={unstaged.length === 0} onClick={() => void props.onRun({ type: "stageAll" })}>Stage all</ActionButton>
        </header>
        {unstaged.map((change) => {
          const isUntracked = change.worktreeStatus === "?";
          return (
            <FileRow
              key={change.path}
              status={change.worktreeStatus}
              path={change.path}
              isSelected={props.selectedPath === change.path}
              onSelect={() => props.onSelectFile({ kind: isUntracked ? "untracked" : "unstaged" }, change.path, null)}
              actions={
                <>
                  <ActionButton onClick={() => void props.onRun({ type: "stage", paths: [change.path] })}>Stage</ActionButton>
                  <ActionButton
                    isDestructive
                    onClick={() => props.onAsk({ title: "Discard changes", description: `${change.path} will lose its unstaged changes permanently.`, confirmLabel: "Discard", isDestructive: true, buildAction: () => ({ type: "discard", path: change.path, isUntracked }) })}
                  >
                    Discard
                  </ActionButton>
                </>
              }
            />
          );
        })}
      </section>
      <section>
        <header className="flex items-center justify-between">
          <h3 className="text-xs font-semibold">Staged ({staged.length})</h3>
          <ActionButton disabled={staged.length === 0} onClick={() => void props.onRun({ type: "unstageAll" })}>Unstage all</ActionButton>
        </header>
        {staged.map((change) => (
          <FileRow
            key={change.path}
            status={change.indexStatus}
            path={change.path}
            isSelected={props.selectedPath === change.path}
            onSelect={() => props.onSelectFile({ kind: "staged" }, change.path, change.previousPath)}
            actions={<ActionButton onClick={() => void props.onRun({ type: "unstage", paths: pathsOf(change) })}>Unstage</ActionButton>}
          />
        ))}
      </section>
      <section className="space-y-2">
        <textarea
          className="h-24 w-full rounded-md border border-border bg-background p-2 text-xs"
          placeholder="Commit message"
          value={message}
          onChange={(event) => setMessage(event.target.value)}
        />
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={amend} onChange={(event) => setAmend(event.target.checked)} />
          Amend the last commit
        </label>
        <ActionButton disabled={props.isBusy || message.trim() === "" || (staged.length === 0 && !amend)} onClick={() => void commit()}>
          Commit
        </ActionButton>
      </section>
    </div>
  );
}

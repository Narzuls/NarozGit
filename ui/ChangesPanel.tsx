import {
  experimental_ProviderModelPicker as ProviderModelPicker,
  experimental_useProviders as useProviders,
  useRpc,
} from "@get-bb/plugin-sdk/app";
import { useState } from "react";
import type { Change, DiffSource, GitAction, ModelSelection } from "../contract";
import type { rpcContract } from "../server";
import type { DialogRequest } from "./ActionDialog";
import { readStoredSelection, toModelSelection, writeStoredSelection } from "./model-selection";
import { ActionButton, FileRow } from "./shared";

const COMPOSE_MODEL_KEY = "git-view.compose-model";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function ChangesPanel(props: {
  projectId: string;
  changes: Change[];
  selectedPath: string | null;
  isBusy: boolean;
  onSelectFile: (source: DiffSource, path: string, previousPath: string | null) => void;
  onRun: (action: GitAction) => Promise<boolean>;
  onAsk: (request: DialogRequest) => void;
}) {
  const [message, setMessage] = useState("");
  const [amend, setAmend] = useState(false);
  const rpc = useRpc<typeof rpcContract>();
  const providers = useProviders();
  const [composeSelection, setComposeSelection] = useState<ModelSelection | null>(() => readStoredSelection(COMPOSE_MODEL_KEY));
  const [isComposing, setIsComposing] = useState(false);
  const [composeError, setComposeError] = useState("");
  const [previousMessage, setPreviousMessage] = useState<string | null>(null);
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

  function chooseComposeModel(next: { providerId: string; model: string; reasoningLevel: string; serviceTier?: string }) {
    const selection = toModelSelection(next);
    setComposeSelection(selection);
    writeStoredSelection(COMPOSE_MODEL_KEY, selection);
  }

  /** Writes the message from the staged changes. What was typed before stays available through Undo. */
  async function compose() {
    if (composeSelection === null) return;
    setIsComposing(true);
    setComposeError("");
    try {
      const result = await rpc.call("composeCommitMessage", { projectId: props.projectId, selection: composeSelection, isAmend: amend });
      setPreviousMessage(message);
      setMessage(result.message);
    } catch (error) {
      setComposeError(errorText(error));
    } finally {
      setIsComposing(false);
    }
  }

  function undoCompose() {
    if (previousMessage === null) return;
    setMessage(previousMessage);
    setPreviousMessage(null);
  }

  const nothingToDescribe = staged.length === 0 && !amend;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <section className="flex min-h-0 max-h-max flex-1 basis-0 flex-col">
        <header className="flex shrink-0 items-center justify-between">
          <h3 className="text-xs font-semibold">Unstaged ({unstaged.length})</h3>
          <ActionButton disabled={unstaged.length === 0} onClick={() => void props.onRun({ type: "stageAll" })}>Stage all</ActionButton>
        </header>
        <div className="min-h-16 flex-1 overflow-y-auto rounded-md border border-border">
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
        </div>
      </section>
      <section className="flex min-h-0 max-h-max flex-1 basis-0 flex-col">
        <header className="flex shrink-0 items-center justify-between">
          <h3 className="text-xs font-semibold">Staged ({staged.length})</h3>
          <ActionButton disabled={staged.length === 0} onClick={() => void props.onRun({ type: "unstageAll" })}>Unstage all</ActionButton>
        </header>
        <div className="min-h-16 flex-1 overflow-y-auto rounded-md border border-border">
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
        </div>
      </section>
      <section className="shrink-0 space-y-2">
        <textarea
          className="h-24 w-full rounded-md border border-border bg-background p-2 text-xs"
          placeholder="Commit message"
          value={message}
          onChange={(event) => setMessage(event.target.value)}
        />
        <div className="flex flex-wrap items-center gap-2">
          <ActionButton
            disabled={props.isBusy || isComposing || composeSelection === null || nothingToDescribe}
            title={composeSelection === null ? "Choose a model first" : nothingToDescribe ? "Stage files first" : "Write the message from the staged changes"}
            onClick={() => void compose()}
          >
            {isComposing ? "Composing…" : "✨ Compose with AI"}
          </ActionButton>
          <ProviderModelPicker
            value={composeSelection ?? { providerId: providers.providers[0]?.id ?? "", model: "", reasoningLevel: "" }}
            mixed={composeSelection === null}
            routing={{ kind: "project", projectId: props.projectId }}
            disabled={isComposing}
            onChange={chooseComposeModel}
          />
          {previousMessage !== null && !isComposing && <ActionButton onClick={undoCompose}>Undo</ActionButton>}
        </div>
        {composeError !== "" && <p className="text-xs text-destructive">{composeError}</p>}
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

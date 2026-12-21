import {
  experimental_ProviderModelPicker as ProviderModelPicker,
  experimental_useProviders as useProviders,
  useBbNavigate,
  useRpc,
} from "@get-bb/plugin-sdk/app";
import { useState } from "react";
import type { ModelSelection } from "../contract";
import type { rpcContract } from "../server";
import { readStoredSelection, toModelSelection, writeStoredSelection } from "./model-selection";
import { ActionButton } from "./shared";

const STORED_SELECTION_KEY = "git-view.conflict-model";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function ResolveConflictsDialog(props: { projectId: string; paths: string[]; onClose: () => void }) {
  const rpc = useRpc<typeof rpcContract>();
  const navigate = useBbNavigate();
  const providers = useProviders();
  const [selection, setSelection] = useState<ModelSelection | null>(() => readStoredSelection(STORED_SELECTION_KEY));
  const [instructions, setInstructions] = useState("");
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState("");

  const seedProviderId = selection?.providerId ?? providers.providers[0]?.id ?? "";

  async function start() {
    if (selection === null) return;
    setIsStarting(true);
    setError("");
    try {
      writeStoredSelection(STORED_SELECTION_KEY, selection);
      const { threadId } = await rpc.call("resolveConflicts", { projectId: props.projectId, selection, instructions });
      navigate.toThread(threadId, { split: true });
      props.onClose();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setIsStarting(false);
    }
  }

  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/80">
      <form
        className="max-h-full w-[30rem] space-y-3 overflow-y-auto rounded-lg border border-border bg-card p-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (selection !== null && !isStarting) void start();
        }}
      >
        <h2 className="text-sm font-semibold">Resolve conflicts with AI</h2>
        <p className="text-xs text-muted-foreground">
          An agent resolves and stages the {props.paths.length} conflicted file(s). It does not commit or continue: you review the result here, then press Continue.
        </p>
        <ul className="max-h-24 overflow-auto font-mono text-xs">
          {props.paths.map((path) => <li key={path} className="truncate">{path}</li>)}
        </ul>

        <div className="space-y-1 text-xs">
          <span>Model</span>
          <div>
            <ProviderModelPicker
              value={selection ?? { providerId: seedProviderId, model: "", reasoningLevel: "" }}
              mixed={selection === null}
              routing={{ kind: "project", projectId: props.projectId }}
              onChange={(next) => setSelection(toModelSelection(next))}
            />
          </div>
          {selection === null && <p className="text-muted-foreground">Choose the provider and model first.</p>}
        </div>

        <label className="block text-xs">
          Extra instructions (optional)
          <textarea
            className="mt-1 h-20 w-full rounded-md border border-border bg-background px-2 py-1"
            value={instructions}
            placeholder="For example: prefer the incoming change in generated files."
            onChange={(event) => setInstructions(event.target.value)}
          />
        </label>

        {error !== "" && <p className="text-xs text-destructive">{error}</p>}

        <div className="flex justify-end gap-2">
          <ActionButton onClick={props.onClose} disabled={isStarting}>Cancel</ActionButton>
          <button type="submit" disabled={selection === null || isStarting} className="rounded-md border border-border bg-muted px-2 py-1 text-xs disabled:opacity-50">
            {isStarting ? "Starting…" : "Resolve with AI"}
          </button>
        </div>
      </form>
    </div>
  );
}

import { useRpc } from "@get-bb/plugin-sdk/app";
import { useEffect, useMemo, useState } from "react";
import type { ConnectionSummary, Machine, RemoteRepositoryItem } from "../contract";
import type { rpcContract } from "../server";
import { AccountPanel } from "./AccountPanel";
import { type CloneAccount, PROVIDER_ENTRIES } from "./providers";
import { ActionButton } from "./shared";

const FIELD_CLASS = "mt-1 w-full rounded-md border border-border bg-background px-2 py-1";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function repositoryName(fullName: string): string {
  return fullName.split("/").pop() ?? fullName;
}

/** "https://host/owner/repo.git" and "git@host:owner/repo.git" both give "repo". */
function nameFromUrl(address: string): string {
  const lastPart = address.trim().replace(/\/+$/, "").split(/[/:]/).pop() ?? "";
  return lastPart.replace(/\.git$/, "");
}

/** Joins a folder and a name with the separator the folder already uses. */
function joinPath(folder: string, name: string): string {
  if (folder === "" || name === "") return "";
  const separator = folder.includes("\\") ? "\\" : "/";
  return folder.replace(/[\\/]+$/, "") + separator + name;
}

export function CloneDialog(props: { onClose: () => void; onCloned: (projectId: string) => void }) {
  const rpc = useRpc<typeof rpcContract>();
  const [connections, setConnections] = useState<ConnectionSummary[]>([]);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [entryId, setEntryId] = useState("github");
  const [machineId, setMachineId] = useState("");
  const [account, setAccount] = useState<CloneAccount | null>(null);
  const [repositories, setRepositories] = useState<RemoteRepositoryItem[]>([]);
  const [repositoryId, setRepositoryId] = useState("");
  const [filter, setFilter] = useState("");
  const [typedUrl, setTypedUrl] = useState("");
  const [destination, setDestination] = useState("");
  const [isDestinationEdited, setIsDestinationEdited] = useState(false);
  const [addAsProject, setAddAsProject] = useState(true);
  const [isLoadingRepositories, setIsLoadingRepositories] = useState(false);
  const [isCloning, setIsCloning] = useState(false);
  const [error, setError] = useState("");

  const entry = PROVIDER_ENTRIES.find((candidate) => candidate.id === entryId) ?? PROVIDER_ENTRIES[0];
  const isUrlClone = entry.signIn === "none";
  const repository = repositories.find((candidate) => candidate.id === repositoryId) ?? null;
  const machine = machines.find((candidate) => candidate.id === machineId) ?? null;
  const cloneUrl = isUrlClone ? typedUrl.trim() : (repository?.cloneUrl ?? "");
  const cloneName = isUrlClone ? nameFromUrl(typedUrl) : repositoryName(repository?.fullName ?? "");

  const visibleRepositories = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return needle === ""
      ? repositories
      : repositories.filter((candidate) => `${candidate.fullName} ${candidate.description}`.toLowerCase().includes(needle));
  }, [repositories, filter]);

  function loadConnections() {
    rpc.call("connections").then(setConnections, (failure) => setError(errorText(failure)));
  }

  useEffect(() => {
    loadConnections();
    rpc.call("machines").then((found) => {
      setMachines(found);
      setMachineId((current) => current || (found[0]?.id ?? ""));
    }, (failure) => setError(errorText(failure)));
  }, []);

  /** The repository dropdown is filled again whenever the account (or the machine holding the login) changes. */
  const accountKey = account === null || account.type === "none" ? "" : JSON.stringify([account, machineId]);
  useEffect(() => {
    setRepositories([]);
    setRepositoryId("");
    setFilter("");
    if (account === null || account.type === "none") return;
    let isCurrent = true;
    setIsLoadingRepositories(true);
    setError("");
    const request =
      account.type === "token"
        ? rpc.call("listRepositories", { connectionId: account.connectionId })
        : rpc.call("listRepositories", { machineId, provider: account.provider, organization: account.organization });
    request
      .then(
        (found) => {
          if (!isCurrent) return;
          setRepositories(found);
          setRepositoryId(found[0]?.id ?? "");
        },
        (failure) => isCurrent && setError(errorText(failure)),
      )
      .finally(() => isCurrent && setIsLoadingRepositories(false));
    return () => {
      isCurrent = false;
    };
  }, [accountKey]);

  /** The destination follows the repository and machine until the user types their own. */
  useEffect(() => {
    if (isDestinationEdited || machine === null) return;
    setDestination(joinPath(machine.defaultCloneFolder, cloneName));
  }, [cloneName, machine, isDestinationEdited]);

  async function clone() {
    if (account === null || cloneUrl === "") return;
    setIsCloning(true);
    setError("");
    try {
      const result = await rpc.call("cloneRepository", {
        account,
        cloneUrl,
        machineId,
        repositoryName: cloneName,
        destination: destination.trim(),
        addAsProject,
      });
      if (result.ok) props.onCloned(result.projectId);
      else setError(result.message || "The clone failed.");
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setIsCloning(false);
    }
  }

  const canClone = account !== null && cloneUrl !== "" && cloneName !== "" && machineId !== "" && destination.trim() !== "" && !isCloning;

  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-background/80">
      <form
        className="max-h-full w-[30rem] space-y-3 overflow-y-auto rounded-lg border border-border bg-card p-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (canClone) void clone();
        }}
      >
        <h2 className="text-sm font-semibold">Clone a repository</h2>

        <label className="block text-xs">
          Machine
          <select className={FIELD_CLASS} value={machineId} onChange={(event) => { setMachineId(event.target.value); setIsDestinationEdited(false); }}>
            {machines.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
          </select>
        </label>

        <label className="block text-xs">
          Provider
          <select className={FIELD_CLASS} value={entryId} onChange={(event) => { setEntryId(event.target.value); setAccount(null); setError(""); }}>
            {PROVIDER_ENTRIES.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.label}</option>)}
          </select>
        </label>

        <AccountPanel
          entry={entry}
          machineId={machineId}
          connections={connections}
          onConnectionsChanged={loadConnections}
          onAccountChange={setAccount}
        />

        {isUrlClone ? (
          <label className="block text-xs">
            Repository URL
            <input
              className={FIELD_CLASS}
              value={typedUrl}
              placeholder="https://host/owner/repository.git"
              onChange={(event) => setTypedUrl(event.target.value)}
            />
            <span className="text-muted-foreground">Uses your normal git login. Git may open its own sign-in window for a private repository.</span>
          </label>
        ) : (
          account !== null && (
            <div className="text-xs">
              <label className="block">
                Repository
                <input className={FIELD_CLASS} value={filter} placeholder="Filter…" disabled={isLoadingRepositories} onChange={(event) => setFilter(event.target.value)} />
              </label>
              <select
                className={FIELD_CLASS}
                value={visibleRepositories.some((candidate) => candidate.id === repositoryId) ? repositoryId : ""}
                disabled={isLoadingRepositories || visibleRepositories.length === 0}
                onChange={(event) => setRepositoryId(event.target.value)}
              >
                {isLoadingRepositories && <option value="">Loading repositories…</option>}
                {!isLoadingRepositories && visibleRepositories.length === 0 && <option value="">No repositories found</option>}
                {visibleRepositories.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>{candidate.isPrivate ? "🔒 " : ""}{candidate.fullName}</option>
                ))}
              </select>
              {repository !== null && repository.description !== "" && <p className="mt-1 text-muted-foreground">{repository.description}</p>}
            </div>
          )
        )}

        <label className="block text-xs">
          Destination folder
          <input
            className={FIELD_CLASS}
            value={destination}
            onChange={(event) => { setDestination(event.target.value); setIsDestinationEdited(true); }}
          />
        </label>

        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={addAsProject} onChange={(event) => setAddAsProject(event.target.checked)} />
          Add as a bb project
        </label>

        {error !== "" && <pre className="max-h-32 overflow-auto whitespace-pre-wrap text-xs text-destructive">{error}</pre>}

        <div className="flex justify-end gap-2">
          <ActionButton onClick={props.onClose} disabled={isCloning}>Cancel</ActionButton>
          <button type="submit" disabled={!canClone} className="rounded-md border border-border bg-muted px-2 py-1 text-xs disabled:opacity-50">
            {isCloning ? "Cloning…" : "Clone"}
          </button>
        </div>
      </form>
    </div>
  );
}

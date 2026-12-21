import { experimental_Diff as Diff, useBbNavigate, useRpc } from "@get-bb/plugin-sdk/app";
import { useCallback, useEffect, useRef, useState } from "react";
import { conflictedPaths } from "../conflicts";
import type { Commit, CommitDetails, DiffSource, GitAction, Overview, Project } from "../contract";
import type { rpcContract } from "../server";
import { ActionDialog, type DialogRequest } from "./ActionDialog";
import { ChangesPanel } from "./ChangesPanel";
import { CommitList } from "./CommitList";
import { CloneDialog } from "./CloneDialog";
import { CommitPanel } from "./CommitPanel";
import { GitContextMenu } from "./GitContextMenu";
import { buildMenu, type MenuCommands, type MenuTargetKind } from "./menu";
import { RefSidebar } from "./RefSidebar";
import { ResolveConflictsDialog } from "./ResolveConflictsDialog";
import { ActionButton } from "./shared";

const PAGE_SIZE = 200;
const REFRESH_MILLISECONDS = 5000;
const LAST_PROJECT_KEY = "git-view.last-project";

type SelectedDiff = { path: string; patch: string; isTruncated: boolean };

function readLastProject(): string {
  try {
    return localStorage.getItem(LAST_PROJECT_KEY) ?? "";
  } catch {
    return "";
  }
}

function writeLastProject(projectId: string): void {
  try {
    localStorage.setItem(LAST_PROJECT_KEY, projectId);
  } catch {
    // The first project is simply used next time.
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function GitViewPage() {
  const rpc = useRpc<typeof rpcContract>();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [commits, setCommits] = useState<Commit[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [selectedHash, setSelectedHash] = useState<string | null>(null);
  const [details, setDetails] = useState<CommitDetails | null>(null);
  const [diff, setDiff] = useState<SelectedDiff | null>(null);
  const [dialog, setDialog] = useState<DialogRequest | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [soloRef, setSoloRef] = useState<string | null>(null);
  const [isCloneOpen, setIsCloneOpen] = useState(false);
  const [isResolveOpen, setIsResolveOpen] = useState(false);
  const navigate = useBbNavigate();
  const historyKey = useRef("");

  const fail = useCallback((error: unknown) => setNotice({ ok: false, message: errorText(error) }), []);

  /** Loads the project list; `selectId` picks a project that was just added, such as a fresh clone. */
  const reloadProjects = useCallback((selectId?: string) => {
    rpc.call("projects").then((found) => {
      setProjects(found);
      const remembered = readLastProject();
      const rememberedIsStillThere = found.some((project) => project.id === remembered);
      setProjectId((current) => selectId || current || (rememberedIsStillThere ? remembered : (found[0]?.id ?? "")));
    }, fail);
  }, []);

  useEffect(() => reloadProjects(), []);

  /** History is only read again when a ref moved or more commits were asked for. */
  const refresh = useCallback(async () => {
    if (projectId === "") return;
    try {
      const next = await rpc.call("overview", { projectId });
      setOverview(next);
      const key = JSON.stringify([projectId, limit, soloRef, next.headHash, next.branches, next.remoteBranches, next.tags]);
      if (key !== historyKey.current) {
        const history = await rpc.call("history", { projectId, limit, onlyRef: soloRef });
        setCommits(history.commits);
        setHasMore(history.hasMore);
        historyKey.current = key;
      }
    } catch (error) {
      fail(error);
    }
  }, [projectId, limit, soloRef]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, REFRESH_MILLISECONDS);
    return () => clearInterval(timer);
  }, [refresh]);

  function selectProject(id: string) {
    writeLastProject(id);
    historyKey.current = "";
    setSoloRef(null);
    setProjectId(id);
    setOverview(null);
    setCommits([]);
    setSelectedHash(null);
    setDetails(null);
    setDiff(null);
    setNotice(null);
  }

  function selectCommit(hash: string) {
    setSelectedHash(hash);
    setDetails(null);
    setDiff(null);
    rpc.call("commitDetails", { projectId, hash }).then(setDetails, fail);
  }

  function selectChanges() {
    setSelectedHash(null);
    setDetails(null);
    setDiff(null);
  }

  function selectFile(source: DiffSource, path: string, previousPath: string | null) {
    rpc.call("diff", { projectId, source, path, previousPath }).then((result) => setDiff({ path, ...result }), fail);
  }

  async function run(action: GitAction): Promise<boolean> {
    setDialog(null);
    setDiff(null);
    setIsBusy(true);
    try {
      const result = await rpc.call("runAction", { projectId, action });
      setNotice(result);
      return result.ok;
    } catch (error) {
      fail(error);
      return false;
    } finally {
      setIsBusy(false);
      await refresh();
    }
  }

  async function savePatch(hash: string) {
    try {
      const { fileName, patch } = await rpc.call("patch", { projectId, hash });
      const url = URL.createObjectURL(new Blob([patch], { type: "text/x-patch" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      fail(error);
    }
  }

  const menuCommands: MenuCommands = {
    run: (action) => void run(action),
    ask: setDialog,
    copy: (text) => {
      navigator.clipboard.writeText(text).then(() => setNotice({ ok: true, message: `Copied: ${text}` }), fail);
    },
    openUrl: (url) => void navigate.openUrl(url),
    savePatch: (hash) => void savePatch(hash),
    solo: (refName) => {
      setDiff(null);
      setSoloRef(refName);
    },
  };

  const menuEntries = (kind: MenuTargetKind, value: string) =>
    overview === null || isBusy ? [] : buildMenu(kind, value, overview, commits, menuCommands);

  const toolbarButton = (label: string, action: GitAction) => (
    <ActionButton disabled={isBusy} onClick={() => void run(action)}>{label}</ActionButton>
  );

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-background text-foreground">
      <header className="flex flex-wrap items-center gap-2 border-b border-border p-2">
        <select className="rounded-md border border-border bg-card px-2 py-1 text-xs" value={projectId} onChange={(event) => selectProject(event.target.value)}>
          {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
        <span className="text-xs font-semibold">{overview ? overview.currentBranch || "Detached HEAD" : "Loading…"}</span>
        {toolbarButton("Fetch", { type: "fetch" })}
        {toolbarButton("Pull", { type: "pull" })}
        {toolbarButton("Push", { type: "push", force: false })}
        <ActionButton
          isDestructive
          disabled={isBusy}
          onClick={() => setDialog({ title: "Force push", description: "Overwrites the remote branch. Uses --force-with-lease, so it stops if the remote changed since your last fetch.", confirmLabel: "Force push", isDestructive: true, buildAction: () => ({ type: "push", force: true }) })}
        >
          Force push
        </ActionButton>
        <ActionButton
          disabled={isBusy}
          onClick={() => setDialog({ title: "Stash changes", description: "Saves all changes, including untracked files.", confirmLabel: "Stash", inputs: [{ label: "Message", initialValue: "Work in progress" }], buildAction: ([message]) => ({ type: "stashSave", message, includeUntracked: true }) })}
        >
          Stash
        </ActionButton>
        <ActionButton disabled={isBusy} onClick={() => void refresh()}>Refresh</ActionButton>
        <ActionButton disabled={isBusy} onClick={() => setIsCloneOpen(true)}>Clone…</ActionButton>
      </header>

      {overview && (overview.operation !== "none" || conflictedPaths(overview).length > 0) && (
        <div className="flex items-center gap-2 border-b border-border bg-muted p-2 text-xs">
          {overview.operation !== "none" ? `A ${overview.operation} is in progress. ` : ""}
          {conflictedPaths(overview).length > 0
            ? `${conflictedPaths(overview).length} file(s) have conflicts. Resolve them with AI or in your editor, stage the files, then continue.`
            : "Stage the resolved files, then continue."}
          {conflictedPaths(overview).length > 0 && (
            <ActionButton disabled={isBusy} onClick={() => setIsResolveOpen(true)}>Resolve with AI…</ActionButton>
          )}
          {overview.operation !== "none" && toolbarButton("Continue", { type: "continueOperation" })}
          {overview.operation !== "none" && toolbarButton("Abort", { type: "abortOperation" })}
        </div>
      )}

      {soloRef !== null && (
        <div className="flex items-center gap-2 border-b border-border bg-muted p-2 text-xs">
          Showing only {soloRef}.
          <ActionButton onClick={() => setSoloRef(null)}>Show all</ActionButton>
        </div>
      )}

      {notice && (
        <div className={`flex items-start gap-2 border-b border-border p-2 text-xs ${notice.ok ? "text-muted-foreground" : "text-destructive"}`}>
          <pre className="max-h-24 flex-1 overflow-auto whitespace-pre-wrap">{notice.message || "Done."}</pre>
          <ActionButton onClick={() => setNotice(null)}>Dismiss</ActionButton>
        </div>
      )}

      {overview && (
        <div className="flex min-h-0 flex-1">
          <GitContextMenu className="flex min-h-0" entriesFor={menuEntries}>
            <RefSidebar overview={overview} onSelectCommit={selectCommit} />
          </GitContextMenu>
          <main className="flex min-w-0 flex-1 flex-col">
            {diff ? (
              <div className="min-h-0 flex-1 overflow-auto">
                <header className="flex items-center justify-between gap-2 border-b border-border p-2 text-xs">
                  <span className="truncate">{diff.path}{diff.isTruncated ? " (diff truncated)" : ""}</span>
                  <ActionButton onClick={() => setDiff(null)}>Back to graph</ActionButton>
                </header>
                <Diff patch={diff.patch} path={diff.path} />
              </div>
            ) : (
              <GitContextMenu className="flex min-h-0 flex-1 flex-col" entriesFor={menuEntries}>
                <CommitList
                  commits={commits}
                  hasMore={hasMore}
                  changeCount={overview.changes.length}
                  selectedHash={selectedHash}
                  onSelectCommit={selectCommit}
                  onSelectChanges={selectChanges}
                  onLoadMore={() => setLimit((current) => Math.min(current + PAGE_SIZE, 2000))}
                />
              </GitContextMenu>
            )}
          </main>
          <aside className="flex w-96 shrink-0 flex-col overflow-y-auto border-l border-border p-2">
            {selectedHash === null ? (
              <ChangesPanel projectId={projectId} changes={overview.changes} selectedPath={diff?.path ?? null} isBusy={isBusy} onSelectFile={selectFile} onRun={run} onAsk={setDialog} />
            ) : details ? (
              <CommitPanel
                details={details}
                selectedPath={diff?.path ?? null}
                onSelectFile={(path, previousPath) => selectFile({ kind: "commit", hash: details.hash }, path, previousPath)}
              />
            ) : (
              <p className="text-xs text-muted-foreground">Loading commit…</p>
            )}
          </aside>
        </div>
      )}

      {isCloneOpen && (
        <CloneDialog
          onClose={() => setIsCloneOpen(false)}
          onCloned={(newProjectId) => {
            setIsCloneOpen(false);
            if (newProjectId !== "") selectProject(newProjectId);
            reloadProjects(newProjectId);
          }}
        />
      )}
      {isResolveOpen && overview && (
        <ResolveConflictsDialog projectId={projectId} paths={conflictedPaths(overview)} onClose={() => setIsResolveOpen(false)} />
      )}
      {dialog && <ActionDialog request={dialog} onCancel={() => setDialog(null)} onConfirm={(action) => void run(action)} />}
    </div>
  );
}

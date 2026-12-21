import { useRpc } from "@get-bb/plugin-sdk/app";
import { useEffect, useState } from "react";
import type { AccountStatus, ConnectionSummary } from "../contract";
import type { rpcContract } from "../server";
import type { CloneAccount, ProviderEntry } from "./providers";
import { ActionButton } from "./shared";

const ORGANIZATION_KEY = "git-view.azure-organization";
const FIELD_CLASS = "mt-1 w-full rounded-md border border-border bg-background px-2 py-1";
const CONNECT_BUTTON_CLASS = "rounded-md border border-border bg-muted px-3 py-1.5 text-xs disabled:opacity-50";

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readStoredOrganization(): string {
  try {
    return localStorage.getItem(ORGANIZATION_KEY) ?? "";
  } catch {
    return "";
  }
}

/**
 * The part of the clone dialog that answers "which account?". It reports the account to use, or
 * null when there is none yet, and shows the Connect button for the chosen provider.
 */
export function AccountPanel(props: {
  entry: ProviderEntry;
  machineId: string;
  connections: ConnectionSummary[];
  onConnectionsChanged: () => void;
  onAccountChange: (account: CloneAccount | null) => void;
}) {
  const rpc = useRpc<typeof rpcContract>();
  const { entry } = props;
  const provider = entry.provider;
  const [status, setStatus] = useState<AccountStatus | null>(null);
  const [organization, setOrganization] = useState(readStoredOrganization);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [legacyConnectionId, setLegacyConnectionId] = useState("");
  const [savedConnectionId, setSavedConnectionId] = useState("");
  const [isAddingServer, setIsAddingServer] = useState(false);
  const [serverUrl, setServerUrl] = useState("");
  const [token, setToken] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");

  const needsOrganization = provider === "azure";
  const accountOrganization = needsOrganization ? organization.trim() : "";
  const browserProvider = entry.signIn === "browser" && provider !== null && provider !== "bitbucketserver" ? provider : null;

  /** Token accounts saved before browser sign-in existed, still usable for the public sites. */
  const legacyConnections = props.connections.filter((connection) => connection.provider === provider && connection.baseUrl === "");
  const savedServers = props.connections.filter((connection) => connection.provider === provider && connection.baseUrl !== "");

  useEffect(() => {
    setStatus(null);
    setError("");
    setLegacyConnectionId("");
    setSavedConnectionId("");
    setIsAddingServer(false);
  }, [entry.id]);

  /** Asks the machine whether it already holds a login (silent, no window). Azure waits for an organization. */
  useEffect(() => {
    if (browserProvider === null || props.machineId === "" || (needsOrganization && accountOrganization === "")) {
      setStatus(null);
      return;
    }
    let isCurrent = true;
    const timer = setTimeout(() => {
      rpc.call("accountStatus", { machineId: props.machineId, provider: browserProvider, organization: accountOrganization }).then(
        (found) => isCurrent && setStatus(found),
        (failure) => isCurrent && setError(errorText(failure)),
      );
    }, 300);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [entry.id, props.machineId, accountOrganization]);

  useEffect(() => {
    if (savedConnectionId === "" && savedServers.length > 0) setSavedConnectionId(savedServers[0].id);
  }, [savedServers.length, entry.id]);

  useEffect(() => {
    if (entry.signIn === "none") {
      props.onAccountChange({ type: "none" });
    } else if (entry.signIn === "browser") {
      if (legacyConnectionId !== "") props.onAccountChange({ type: "token", connectionId: legacyConnectionId });
      else if (browserProvider !== null && status?.isConnected) props.onAccountChange({ type: "browser", provider: browserProvider, organization: accountOrganization });
      else props.onAccountChange(null);
    } else {
      const isUsable = savedConnectionId !== "" && !isAddingServer && savedServers.some((connection) => connection.id === savedConnectionId);
      props.onAccountChange(isUsable ? { type: "token", connectionId: savedConnectionId } : null);
    }
  }, [entry.id, status, legacyConnectionId, savedConnectionId, isAddingServer, accountOrganization, props.connections]);

  async function connectWithBrowser() {
    if (browserProvider === null) return;
    setIsSigningIn(true);
    setError("");
    try {
      if (needsOrganization) localStorage.setItem(ORGANIZATION_KEY, accountOrganization);
      setStatus(await rpc.call("signIn", { machineId: props.machineId, provider: browserProvider, organization: accountOrganization }));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setIsSigningIn(false);
    }
  }

  async function disconnect() {
    if (browserProvider === null) return;
    setError("");
    try {
      await rpc.call("signOut", { machineId: props.machineId, provider: browserProvider, organization: accountOrganization });
      setStatus({ isConnected: false, username: "" });
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  async function removeSavedServer(connectionId: string) {
    setError("");
    try {
      await rpc.call("removeConnection", { connectionId });
      setSavedConnectionId("");
      props.onConnectionsChanged();
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  /** Signs the stored login out, then opens the browser so another account can be chosen. */
  async function switchAccount() {
    if (browserProvider === null) return;
    setIsSigningIn(true);
    setError("");
    try {
      await rpc.call("signOut", { machineId: props.machineId, provider: browserProvider, organization: accountOrganization });
      setStatus({ isConnected: false, username: "" });
      setStatus(await rpc.call("signIn", { machineId: props.machineId, provider: browserProvider, organization: accountOrganization }));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setIsSigningIn(false);
    }
  }

  async function connectToServer() {
    if (provider === null) return;
    setIsSaving(true);
    setError("");
    try {
      const saved = await rpc.call("addConnection", { provider, label: `${entry.label} (${serverUrl.trim()})`, baseUrl: serverUrl, organization: "", token });
      setToken("");
      setServerUrl("");
      setIsAddingServer(false);
      setSavedConnectionId(saved.id);
      props.onConnectionsChanged();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setIsSaving(false);
    }
  }

  if (entry.signIn === "none") return null;

  const errorLine = error !== "" && <p className="text-xs text-destructive">{error}</p>;

  if (entry.signIn === "browser") {
    return (
      <div className="space-y-2">
        {legacyConnections.length > 0 && (
          <label className="block text-xs">
            Sign-in
            <select className={FIELD_CLASS} value={legacyConnectionId} onChange={(event) => setLegacyConnectionId(event.target.value)}>
              <option value="">Browser login</option>
              {legacyConnections.map((connection) => <option key={connection.id} value={connection.id}>{connection.label} (saved token)</option>)}
            </select>
          </label>
        )}
        {legacyConnectionId === "" && (
          <div className="flex flex-col items-center gap-2 py-3 text-xs">
            {needsOrganization && (
              <input className={`${FIELD_CLASS} max-w-xs`} placeholder="Azure DevOps organization" value={organization} onChange={(event) => setOrganization(event.target.value)} />
            )}
            {status?.isConnected ? (
              <div className="flex flex-col items-center gap-2">
                <span>
                  Connected{status.username === "" ? "" : ` as ${status.username}`}
                  <span className="text-muted-foreground"> (git login on this machine)</span>
                </span>
                <div className="flex gap-2">
                  <ActionButton
                    disabled={isSigningIn}
                    onClick={() => void switchAccount()}
                    title="Signs this login out on this machine, then opens the browser to choose an account"
                  >
                    {isSigningIn ? "Finish signing in in your browser…" : "Switch account"}
                  </ActionButton>
                  <ActionButton
                    disabled={isSigningIn}
                    onClick={() => void disconnect()}
                    title="Removes this login from Git Credential Manager, so it is removed for all your git tools on this machine"
                  >
                    Disconnect
                  </ActionButton>
                </div>
              </div>
            ) : (
              <>
                <span>{entry.label} is not connected</span>
                <button
                  type="button"
                  className={CONNECT_BUTTON_CLASS}
                  disabled={isSigningIn || props.machineId === "" || (needsOrganization && accountOrganization === "")}
                  onClick={() => void connectWithBrowser()}
                >
                  {isSigningIn ? "Finish signing in in your browser…" : `Connect to ${entry.label}`}
                </button>
              </>
            )}
          </div>
        )}
        {errorLine}
      </div>
    );
  }

  const showForm = isAddingServer || savedServers.length === 0;
  return (
    <div className="space-y-2">
      {savedServers.length > 0 && (
        <label className="block text-xs">
          Server
          <span className="flex items-center gap-2">
            <select
              className={FIELD_CLASS}
              value={isAddingServer ? "__new__" : savedConnectionId}
              onChange={(event) => {
                const isNew = event.target.value === "__new__";
                setIsAddingServer(isNew);
                if (!isNew) setSavedConnectionId(event.target.value);
              }}
            >
              {savedServers.map((connection) => <option key={connection.id} value={connection.id}>{connection.baseUrl}</option>)}
              <option value="__new__">Connect another server…</option>
            </select>
            {!isAddingServer && (
              <ActionButton isDestructive onClick={() => void removeSavedServer(savedConnectionId)} title="Forgets the saved token for this server">Remove</ActionButton>
            )}
          </span>
        </label>
      )}
      {showForm && (
        <div className="flex flex-col gap-2 py-2 text-xs">
          <span className="text-center">{entry.label} is not connected</span>
          <label className="block">
            Server address
            <input className={FIELD_CLASS} value={serverUrl} placeholder={entry.serverUrlHint} onChange={(event) => setServerUrl(event.target.value)} />
          </label>
          <label className="block">
            Token
            <input className={FIELD_CLASS} type="password" autoComplete="off" value={token} onChange={(event) => setToken(event.target.value)} />
            <span className="text-muted-foreground">{entry.tokenHint}</span>
          </label>
          <button
            type="button"
            className={`${CONNECT_BUTTON_CLASS} self-center`}
            disabled={isSaving || serverUrl.trim() === "" || token.trim() === ""}
            onClick={() => void connectToServer()}
          >
            {isSaving ? "Checking…" : `Connect to ${entry.label}`}
          </button>
        </div>
      )}
      {errorLine}
    </div>
  );
}

import type { ReactNode } from "react";

export function ActionButton(props: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  isDestructive?: boolean;
  title?: string;
}) {
  const tone = props.isDestructive ? "text-destructive" : "text-foreground";
  return (
    <button
      type="button"
      title={props.title}
      disabled={props.disabled}
      onClick={props.onClick}
      className={`rounded-md border border-border bg-card px-2 py-1 text-xs hover:bg-muted disabled:opacity-50 ${tone}`}
    >
      {props.children}
    </button>
  );
}

export function FileRow(props: { status: string; path: string; isSelected: boolean; onSelect: () => void; actions?: ReactNode }) {
  return (
    <div className={`flex items-center gap-2 rounded px-2 py-1 text-xs hover:bg-muted ${props.isSelected ? "bg-muted" : ""}`}>
      <span className="w-3 font-mono text-muted-foreground">{props.status}</span>
      <button type="button" className="min-w-0 flex-1 truncate text-left" title={props.path} onClick={props.onSelect}>
        {props.path}
      </button>
      {props.actions}
    </div>
  );
}

export function formatDate(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

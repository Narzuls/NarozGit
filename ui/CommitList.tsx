import { useMemo } from "react";
import type { Commit } from "../contract";
import { layoutGraph, type GraphRow } from "./graph-layout";
import { parseRef } from "./menu";
import { ActionButton } from "./shared";

const LANE_WIDTH = 14;
const ROW_HEIGHT = 28;
const MAX_DRAWN_LANES = 12;
const LANE_COLORS = ["text-sky-500", "text-emerald-500", "text-amber-500", "text-fuchsia-500", "text-rose-500", "text-indigo-500"];

function laneColor(lane: number): string {
  return LANE_COLORS[lane % LANE_COLORS.length];
}

function laneCentre(lane: number): number {
  return Math.min(lane, MAX_DRAWN_LANES - 1) * LANE_WIDTH + LANE_WIDTH / 2;
}

function GraphCell({ row }: { row: GraphRow }) {
  const middle = ROW_HEIGHT / 2;
  return (
    <svg width={Math.min(row.width, MAX_DRAWN_LANES) * LANE_WIDTH} height={ROW_HEIGHT} className="shrink-0">
      {row.topEdges.map((edge) => (
        <line key={`top-${edge.from}-${edge.to}`} x1={laneCentre(edge.from)} y1={0} x2={laneCentre(edge.to)} y2={middle} stroke="currentColor" strokeWidth={2} className={laneColor(edge.from)} />
      ))}
      {row.bottomEdges.map((edge) => (
        <line key={`bottom-${edge.from}-${edge.to}`} x1={laneCentre(edge.from)} y1={middle} x2={laneCentre(edge.to)} y2={ROW_HEIGHT} stroke="currentColor" strokeWidth={2} className={laneColor(edge.to)} />
      ))}
      <circle cx={laneCentre(row.column)} cy={middle} r={4} fill="currentColor" className={laneColor(row.column)} />
    </svg>
  );
}

export function CommitList(props: {
  commits: Commit[];
  hasMore: boolean;
  changeCount: number;
  selectedHash: string | null;
  onSelectCommit: (hash: string) => void;
  onSelectChanges: () => void;
  onLoadMore: () => void;
}) {
  const rows = useMemo(() => layoutGraph(props.commits), [props.commits]);
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <button
        type="button"
        onClick={props.onSelectChanges}
        className={`block w-full px-3 py-1.5 text-left text-xs hover:bg-muted ${props.selectedHash === null ? "bg-muted" : ""}`}
      >
        Uncommitted changes ({props.changeCount})
      </button>
      {props.commits.map((commit, index) => (
        <button
          type="button"
          key={commit.hash}
          data-menu-kind="commit"
          data-menu-value={commit.hash}
          onClick={() => props.onSelectCommit(commit.hash)}
          className={`flex w-full items-center gap-2 px-2 text-left text-xs hover:bg-muted ${props.selectedHash === commit.hash ? "bg-muted" : ""}`}
        >
          <GraphCell row={rows[index]} />
          {commit.refs.filter((ref) => !ref.endsWith("/HEAD")).map((ref) => {
            const parsed = parseRef(ref);
            return (
              <span
                key={ref}
                data-menu-kind={parsed?.kind}
                data-menu-value={parsed?.name}
                className="max-w-44 shrink truncate rounded border border-border px-1 text-muted-foreground"
              >
                {parsed?.name ?? ref}
              </span>
            );
          })}
          <span className="min-w-40 flex-1 truncate">{commit.subject}</span>
          <span className="w-24 shrink-0 truncate text-muted-foreground">{commit.authorName}</span>
          <span className="w-20 shrink-0 text-muted-foreground">{new Date(commit.authoredAt * 1000).toLocaleDateString()}</span>
        </button>
      ))}
      {props.hasMore && (
        <div className="p-2">
          <ActionButton onClick={props.onLoadMore}>Load more commits</ActionButton>
        </div>
      )}
    </div>
  );
}

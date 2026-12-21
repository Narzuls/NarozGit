export type Edge = { from: number; to: number };
export type GraphRow = { column: number; width: number; topEdges: Edge[]; bottomEdges: Edge[] };

/**
 * Assigns each commit a lane. A lane holds the hash of the commit it is
 * waiting for. Commits must arrive children first (git log --topo-order).
 */
export function layoutGraph(commits: { hash: string; parents: string[] }[]): GraphRow[] {
  const lanes: (string | null)[] = [];
  const claimLane = (hash: string) => {
    const free = lanes.indexOf(null);
    const lane = free === -1 ? lanes.length : free;
    lanes[lane] = hash;
    return lane;
  };

  return commits.map((commit) => {
    const incoming = [...lanes];
    const waiting = lanes.indexOf(commit.hash);
    const column = waiting === -1 ? claimLane(commit.hash) : waiting;

    const topEdges: Edge[] = [];
    const bottomEdges: Edge[] = [];
    incoming.forEach((hash, lane) => {
      if (hash === null) return;
      if (hash === commit.hash) {
        topEdges.push({ from: lane, to: column });
      } else {
        topEdges.push({ from: lane, to: lane });
        bottomEdges.push({ from: lane, to: lane });
      }
    });

    lanes.forEach((hash, lane) => {
      if (hash === commit.hash) lanes[lane] = null;
    });
    commit.parents.forEach((parent, index) => {
      let lane = lanes.indexOf(parent);
      if (index === 0) {
        lane = column;
        lanes[column] = parent;
      } else if (lane === -1) {
        lane = claimLane(parent);
      }
      bottomEdges.push({ from: column, to: lane });
    });

    const width = Math.max(column, ...topEdges.map((edge) => edge.from), ...bottomEdges.map((edge) => edge.to)) + 1;
    return { column, width, topEdges, bottomEdges };
  });
}

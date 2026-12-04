/**
 * ground/routing — taxiway graph routing (GROUND_MOVEMENT_SPEC G1).
 * A* over the normalized adjacency. Candidates: shortest, low-occupancy,
 * via-constraint. Candidates are frozen into routes at grant time (G1 freeze).
 */

import type { NormalizedAirport, TaxiEdge } from "../data/airport.js";

export interface OccupancyCost {
  /** node id -> extra penalty when occupied (λ in G1) */
  nodePenalty(nodeId: string): number;
  /** edge id -> multiplier >1 for congested edges */
  edgeFactor(edgeId: string): number;
}

export const freeOccupancy: OccupancyCost = {
  nodePenalty: () => 0,
  edgeFactor: () => 1,
};

/** time-proxy cost: distance / speed limit (seconds), plus junction penalty. */
const JUNCTION_PENALTY_S = 5;

function edgeCost(edge: TaxiEdge, distanceM: number, occ: OccupancyCost): number {
  const timeS = distanceM / (edge.speedLimitKt * 0.514444);
  return timeS * occ.edgeFactor(edge.id);
}

export interface RouteCandidate {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  nodes: readonly string[];
  edges: readonly string[];
  costBreakdown: { travelTimeS: number; penalties: number };
}

interface SearchOpts {
  airport: NormalizedAirport;
  occ: OccupancyCost;
  /** hard constraint: path must pass through these node ids in order */
  via?: readonly string[];
  /** size class filter (maxWakeClass semantics reused for codes C/D/E as H/M/L proxy) */
  allowEdge: (e: TaxiEdge) => boolean;
}

/** A* with admissible heuristic = straight-line min time at max speed limit. */
function aStar(opts: SearchOpts, startId: string, goalId: string): { nodes: string[]; edges: string[]; travelTimeS: number; penalties: number } | null {
  const { airport, occ } = opts;

  // heuristic: distance / fastest possible speed in the graph
  let maxSpeedMs = 0;
  for (const e of airport.data.edges) {
    maxSpeedMs = Math.max(maxSpeedMs, e.speedLimitKt * 0.514444);
  }
  const h = (nodeId: string): number => {
    const a = airport.nodeById.get(nodeId);
    const b = airport.nodeById.get(goalId);
    if (!a || !b) return 0;
    return Math.hypot(b.eastingM - a.eastingM, b.northingM - a.northingM) / maxSpeedMs;
  };

  interface Node { id: string; f: number }
  const gScore = new Map<string, number>([[startId, 0]]);
  const cameFrom = new Map<string, { nodeId: string; edgeId: string }>();
  const open: Node[] = [{ id: startId, f: h(startId) }];
  const closed = new Set<string>();

  while (open.length > 0) {
    // pick lowest f (small graphs: linear scan is fine and deterministic)
    let bi = 0;
    for (let i = 1; i < open.length; i++) {
      if ((open[i]?.f ?? Infinity) < (open[bi]?.f ?? Infinity)) bi = i;
    }
    const current = open.splice(bi, 1)[0];
    if (!current) break;
    if (current.id === goalId) {
      // reconstruct
      const nodes: string[] = [goalId];
      const edges: string[] = [];
      let cur = goalId;
      while (cur !== startId) {
        const prev = cameFrom.get(cur);
        if (!prev) return null;
        edges.push(prev.edgeId);
        nodes.push(prev.nodeId);
        cur = prev.nodeId;
      }
      nodes.reverse();
      edges.reverse();
      const travelTimeS = gScore.get(goalId) ?? Infinity;
      return { nodes, edges, travelTimeS, penalties: 0 };
    }
    closed.add(current.id);
    for (const a of airport.adjacency.get(current.id) ?? []) {
      if (!opts.allowEdge(a.edge)) continue;
      if (closed.has(a.toNodeId)) continue;
      const base = edgeCost(a.edge, a.distanceM, occ);
      const junctionPenalty =
        (airport.nodeById.get(a.toNodeId)?.type === "junction" || airport.nodeById.get(a.toNodeId)?.type === "hold-short") &&
        (a.edge.requiresCrossingOf !== undefined)
          ? JUNCTION_PENALTY_S
          : 0;
      const penalty = occ.nodePenalty(a.toNodeId);
      const tentative = (gScore.get(current.id) ?? Infinity) + base + junctionPenalty + penalty;
      if (tentative < (gScore.get(a.toNodeId) ?? Infinity)) {
        cameFrom.set(a.toNodeId, { nodeId: current.id, edgeId: a.edge.id });
        gScore.set(a.toNodeId, tentative);
        const existing = open.find((n) => n.id === a.toNodeId);
        const f = tentative + h(a.toNodeId);
        if (existing) existing.f = f;
        else open.push({ id: a.toNodeId, f });
      }
    }
  }
  return null;
}

export function routeCandidates(
  airport: NormalizedAirport,
  fromNodeId: string,
  toNodeId: string,
  opts: { occ?: OccupancyCost; via?: readonly string[]; allowEdge?: (e: TaxiEdge) => boolean } = {},
): RouteCandidate[] {
  const occ = opts.occ ?? freeOccupancy;
  const allowEdge = opts.allowEdge ?? (() => true);
  const out: RouteCandidate[] = [];

  const base = { airport, occ, allowEdge };

  if (opts.via && opts.via.length > 0) {
    // concatenated legs through via nodes in order
    const waypoints = [fromNodeId, ...opts.via, toNodeId];
    let nodes: string[] = [];
    let edges: string[] = [];
    let timeS = 0;
    let penalties = 0;
    for (let i = 0; i < waypoints.length - 1; i++) {
      const from = waypoints[i];
      const to = waypoints[i + 1];
      if (!from || !to) return [];
      const leg = aStar(base, from, to);
      if (!leg) return [];
      if (i > 0) leg.nodes.shift(); // drop duplicated joint node
      nodes = nodes.concat(leg.nodes);
      edges = edges.concat(leg.edges);
      timeS += leg.travelTimeS;
      penalties += leg.penalties;
    }
    out.push({ id: `route-via-${String(out.length)}`, fromNodeId, toNodeId, nodes, edges, costBreakdown: { travelTimeS: timeS, penalties } });
    return out;
  }

  // candidate 1: shortest (free occupancy)
  const s = aStar({ ...base, occ: freeOccupancy }, fromNodeId, toNodeId);
  if (s) {
    out.push({ id: "route-shortest", fromNodeId, toNodeId, nodes: s.nodes, edges: s.edges, costBreakdown: { travelTimeS: s.travelTimeS, penalties: s.penalties } });
  }

  // candidate 2: congestion-aware (only when occupancy info present)
  if (occ !== freeOccupancy) {
    const c = aStar(base, fromNodeId, toNodeId);
    if (c && JSON.stringify(c.nodes) !== JSON.stringify(s?.nodes ?? [])) {
      out.push({ id: "route-lowcongestion", fromNodeId, toNodeId, nodes: c.nodes, edges: c.edges, costBreakdown: { travelTimeS: c.travelTimeS, penalties: c.penalties } });
    }
  }

  return out;
}

/** Validate a player/plan-provided node path against the graph (T-CMD route valid). */
export function validateRoute(airport: NormalizedAirport, nodes: readonly string[]): { ok: true; edges: string[] } | { ok: false; reason: "UNKNOWN_NODE" | "NO_EDGE" } {
  const edges: string[] = [];
  for (let i = 0; i < nodes.length - 1; i++) {
    const fromId = nodes[i];
    const toId = nodes[i + 1];
    if (!fromId || !toId) return { ok: false, reason: "UNKNOWN_NODE" };
    const a = airport.adjacency.get(fromId);
    if (!a) return { ok: false, reason: "UNKNOWN_NODE" };
    const link = a.find((x) => x.toNodeId === toId);
    if (!link) return { ok: false, reason: "NO_EDGE" };
    edges.push(link.edge.id);
  }
  return { ok: true, edges };
}

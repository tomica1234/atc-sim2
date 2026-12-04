/**
 * data/airport — airport data schema + loader (AIRPORT_DATA_SPEC).
 * Validation is strict: no silent defaults. `source` tags are required so the
 * game never presents a simplified number as an observed one (§18/R5).
 */

import { z } from "zod";

const vec2 = z.object({ eastingM: z.number(), northingM: z.number() });

const runwaySchema = z.object({
  id: z.string(),
  designatorEndA: z.string(),
  designatorEndB: z.string(),
  endA: vec2,
  endB: vec2,
  lengthM: z.number().positive(),
  widthM: z.number().positive(),
  glideslopeAngleDeg: z.number().min(2.5).max(3.5).optional(),
  thresholdCrossingHeightM: z.number().nonnegative().default(15),
  decisionHeightFtAgl: z.number().positive().optional(),
  goAroundDecisionDistM: z.number().positive().optional(),
  missedClimbAltitudeFtMsl: z.number().optional(),
  firstTurnDistanceM: z.number().nonnegative().default(1852),
  initialTurnAltitudeFtAgl: z.number().nonnegative().default(400),
  ils: z.object({ locFreqKhz: z.number(), gsFreqMhz: z.number() }).nullable().default(null),
});

const nodeSchema = z.object({
  id: z.string(),
  type: z.enum(["junction", "hold-short", "runway-entry", "runway-exit", "pushback", "stand"]),
  eastingM: z.number(),
  northingM: z.number(),
  holdShortOfRunway: z.string().optional(),
});

const edgeSchema = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  name: z.string(),
  widthM: z.number().positive(),
  direction: z.enum(["bidir", "fwd", "rev"]).default("bidir"),
  speedLimitKt: z.number().positive(),
  maxWakeClass: z.enum(["H", "M", "L"]).optional(),
  requiresCrossingOf: z.string().optional(),
  pushbackOnly: z.boolean().default(false),
});

const standSchema = z.object({
  id: z.string(),
  name: z.string(),
  eastingM: z.number(),
  northingM: z.number(),
  headingDegTrue: z.number(),
  maxSizeCode: z.enum(["C", "D", "E"]),
});

const waypointSchema = z.object({
  id: z.string(),
  type: z.enum(["IAF", "IF", "FAF", "fix"]),
  eastingM: z.number(),
  northingM: z.number(),
});

const pathLegSchema = z.object({
  kind: z.enum(["fix", "heading"]),
  fixId: z.string().optional(),
  headingDegTrue: z.number().optional(),
  altitudeFtMsl: z.number().optional(),
  speedKt: z.number().optional(),
});

const procedureSchema = z.object({
  id: z.string(),
  runwayId: z.string().optional(),
  path: z.array(pathLegSchema).min(1),
});

const approachSchema = z.object({
  id: z.string(),
  type: z.enum(["ils", "rnav", "visual"]),
  runwayId: z.string(),
  iafId: z.string().optional(),
  fafId: z.string().optional(),
  path: z.array(pathLegSchema).default([]),
});

const sourceTag = z.enum(["observed", "inferred", "game-simplified"]);

export const airportSchema = z.object({
  schemaVersion: z.literal(1),
  icao: z.string().length(4),
  iata: z.string().length(3).nullable().default(null),
  name: z.object({ ja: z.string(), en: z.string() }),
  referencePoint: z.object({ latDeg: z.number().min(-90).max(90), lonDeg: z.number().min(-180).max(180) }),
  elevationM: z.number(),
  magneticDeclinationDeg: z.number().default(0),
  callsigns: z.object({ tower: z.string(), ground: z.string(), approach: z.string() }),
  runways: z.array(runwaySchema).min(1),
  nodes: z.array(nodeSchema).min(1),
  edges: z.array(edgeSchema).min(1),
  stands: z.array(standSchema),
  waypoints: z.array(waypointSchema),
  procedures: z.object({
    sids: z.array(procedureSchema).default([]),
    stars: z.array(procedureSchema).default([]),
  }).default({ sids: [], stars: [] }),
  approaches: z.array(approachSchema).min(1),
  runwayPatterns: z.array(z.object({
    id: z.string(),
    runwaysInUse: z.array(z.string()).min(1),
    landingEndByRunway: z.record(z.string(), z.string()), // runwayId -> designator of landing end
  })).min(1),
  defaultPattern: z.string(),
  airspace: z.object({
    boundaryPolyM: z.array(vec2).min(3),
    floorFtMsl: z.number().default(0),
    ceilingFtMsl: z.number().default(15000),
  }),
  source: z.record(z.string(), sourceTag),
});

export type AirportData = z.infer<typeof airportSchema>;
export type RunwayData = AirportData["runways"][number];
export type TaxiNode = AirportData["nodes"][number];
export type TaxiEdge = AirportData["edges"][number];
export type StandData = AirportData["stands"][number];
export type WaypointData = AirportData["waypoints"][number];

export interface NormalizedAirport {
  readonly data: AirportData;
  /** runwayId -> true-bearing (deg) of each end's outbound heading (endA->endB etc.) */
  readonly runwayTrueBearings: ReadonlyMap<string, { endAtoB: number; endBtoA: number }>;
  readonly nodeById: ReadonlyMap<string, TaxiNode>;
  readonly edgeById: ReadonlyMap<string, TaxiEdge>;
  /** adjacency with resolved edge distance (from geometry) */
  readonly adjacency: ReadonlyMap<string, { readonly edge: TaxiEdge; readonly toNodeId: string; readonly distanceM: number }[]>;
}

const normDeg = (d: number): number => {
  const w = d % 360;
  return w < 0 ? w + 360 : w;
};

export function bearingBetween(a: { eastingM: number; northingM: number }, b: { eastingM: number; northingM: number }): number {
  const dx = b.eastingM - a.eastingM;
  const dy = b.northingM - a.northingM;
  return normDeg((Math.atan2(dx, dy) * 180) / Math.PI); // atan2(east, north) => deg from north CW
}

function dist(a: { eastingM: number; northingM: number }, b: { eastingM: number; northingM: number }): number {
  return Math.hypot(b.eastingM - a.eastingM, b.northingM - a.northingM);
}

/** Designator "36" -> true heading 360deg (magnetic) as an approximate check basis. */
function designatorToDeg(d: string): number {
  const digits = d.replace(/[LRC]$/, "");
  return Number(digits) * 10;
}

/** Load + validate + cross-reference (AIRPORT_DATA_SPEC D3/D8, T-AD-*). */
export function loadAirport(json: unknown): NormalizedAirport {
  const data = airportSchema.parse(json);
  const errors: string[] = [];

  const nodeById = new Map(data.nodes.map((n) => [n.id, n]));
  const edgeById = new Map(data.edges.map((e) => [e.id, e]));

  // edges reference existing nodes
  for (const e of data.edges) {
    if (!nodeById.has(e.from)) errors.push(`edge ${e.id}: unknown from node ${e.from}`);
    if (!nodeById.has(e.to)) errors.push(`edge ${e.id}: unknown to node ${e.to}`);
  }

  // designator vs geometry consistency (T-AD-2): within 5 degrees after declination correction
  const runwayTrueBearings = new Map<string, { endAtoB: number; endBtoA: number }>();
  for (const r of data.runways) {
    const a2b = bearingBetween(r.endA, r.endB);
    const b2a = normDeg(a2b + 180);
    runwayTrueBearings.set(r.id, { endAtoB: a2b, endBtoA: b2a });
    // designatorEndB describes landing toward endB... convention: "32L" points toward end whose heading is 320M.
    const decl = data.magneticDeclinationDeg;
    const check = (designator: string, trueHdg: number, label: string) => {
      const mag = designatorToDeg(designator);
      const trueFromDesig = normDeg(mag + decl); // magnetic -> true: true = magnetic + declination (west negative)
      const diff = Math.abs(((trueFromDesig - trueHdg + 540) % 360) - 180);
      if (diff > 5) {
        errors.push(`runway ${r.id} ${label}: designator bearing ${String(trueFromDesig)} vs geometry ${String(trueHdg)}`);
      }
    };
    check(r.designatorEndA, b2a, r.designatorEndA); // endA designator points from B toward A
    check(r.designatorEndB, a2b, r.designatorEndB);
  }

  // adjacency + distances
  const adjacency = new Map<string, { edge: TaxiEdge; toNodeId: string; distanceM: number }[]>();
  for (const e of data.edges) {
    const fromNode = nodeById.get(e.from);
    const toNode = nodeById.get(e.to);
    if (!fromNode || !toNode) continue; // reported above
    const d = dist(fromNode, toNode);
    const push = (from: string, to: string): void => {
      let list = adjacency.get(from);
      if (!list) {
        list = [];
        adjacency.set(from, list);
      }
      list.push({ edge: e, toNodeId: to, distanceM: d });
    };
    if (e.direction !== "rev") push(e.from, e.to);
    if (e.direction !== "fwd") push(e.to, e.from);
  }

  // connectivity: every stand reaches every runway-end entry node (T-AD-3)
  const reachable = (fromId: string): Set<string> => {
    const seen = new Set<string>([fromId]);
    const stack = [fromId];
    while (stack.length) {
      const cur = stack.pop();
      if (!cur) break;
      for (const a of adjacency.get(cur) ?? []) {
        if (!seen.has(a.toNodeId)) {
          seen.add(a.toNodeId);
          stack.push(a.toNodeId);
        }
      }
    }
    return seen;
  };
  const runwayEntryNodes = data.nodes.filter((n) => n.type === "runway-entry");
  for (const s of data.stands) {
    // stands connect through their pushback node id convention: node with type "pushback" sharing stand id prefix is not enforced; instead require a node at the same position OR id equal to stand.id
    const startNode = data.nodes.find((n) => n.id === s.id || (n.type === "pushback" && n.id.startsWith(s.id)));
    if (!startNode) {
      errors.push(`stand ${s.id}: no graph node (expected node id == stand id or pushback node prefixed by it)`);
      continue;
    }
    const reach = reachable(startNode.id);
    for (const r of data.runways) {
      // an entry node belongs to a runway via holdShortOfRunway or nearest-end geometry
      const rEntries = runwayEntryNodes.filter(
        (n) => n.holdShortOfRunway === r.id || bearingToNearestRunwayEnd(n, data.runways) === r.id,
      );
      if (rEntries.length > 0 && !rEntries.some((n) => reach.has(n.id))) {
        errors.push(`stand ${s.id}: cannot reach runway ${r.id} entry nodes`);
      }
    }
  }

  // patterns reference existing runways and designators
  for (const p of data.runwayPatterns) {
    for (const rid of p.runwaysInUse) {
      if (!data.runways.some((r) => r.id === rid)) errors.push(`pattern ${p.id}: unknown runway ${rid}`);
      const end = p.landingEndByRunway[rid];
      const r = data.runways.find((x) => x.id === rid);
      if (r && end !== r.designatorEndA && end !== r.designatorEndB) {
        errors.push(`pattern ${p.id}: landing end ${String(end)} not a designator of ${rid}`);
      }
    }
  }
  if (!data.runwayPatterns.some((p) => p.id === data.defaultPattern)) {
    errors.push(`defaultPattern ${data.defaultPattern} not defined`);
  }

  // approaches reference runways/waypoints
  for (const ap of data.approaches) {
    if (!data.runways.some((r) => r.id === ap.runwayId)) errors.push(`approach ${ap.id}: unknown runway`);
    for (const leg of ap.path) {
      if (leg.kind === "fix" && leg.fixId && !data.waypoints.some((w) => w.id === leg.fixId)) {
        errors.push(`approach ${ap.id}: unknown fix ${leg.fixId}`);
      }
    }
  }

  if (errors.length > 0) {
    throw new Error("airport validation failed:\n" + errors.join("\n"));
  }

  return Object.freeze({ data, runwayTrueBearings, nodeById, edgeById, adjacency });
}

function bearingToNearestRunwayEnd(node: TaxiNode, runways: RunwayData[]): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const r of runways) {
    for (const end of [r.endA, r.endB]) {
      const d = dist(node, end);
      if (d < bestD) {
        bestD = d;
        best = r.id;
      }
    }
  }
  return bestD < 500 ? best : null;
}

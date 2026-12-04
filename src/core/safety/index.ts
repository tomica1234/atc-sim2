/**
 * safety — separation & runway-in-trail checks (SAFETY_SPEC S1/S2, wake data-only until Phase 7).
 * Pure predicates over WorldState; the engine calls these before granting
 * takeoff/landing clearances (decision points) and each tick for alerts.
 */

import type { Entity, WorldState } from "../sim/world.js";

export interface WakeSeparationTable {
  /** [preceding][following] -> minimum distance M (final approach / departure trail) */
  inTrailM: Record<"H" | "M" | "L", Record<"H" | "M" | "L", number>>;
}

/** ICAO final-approach wake minima (NM→m). Data present, enforcement off until Phase 7 (G13 decision). */
export const WAKE_TABLE_NM: WakeSeparationTable = {
  inTrailM: {
    H: { H: 4 * 1852, M: 5 * 1852, L: 6 * 1852 },
    M: { H: 3 * 1852, M: 4 * 1852, L: 5 * 1852 },
    L: { H: 2 * 1852, M: 2 * 1852, L: 2 * 1852 },
  },
};

export interface RunwayTrailCheck {
  ok: boolean;
  reason?: "RUNWAY_OCCUPIED" | "TRAIL_TOO_SHORT" | "WAKE_TABLE";
  requiredGapM?: number;
}

const MIN_IN_TRAIL_M = 3000; // MVP non-wake minimum (game-simplified, SAFETY tag)

/** Can `candidate` enter/line up on runway rwyId given current traffic? */
export function canEnterRunway(w: WorldState, candidate: Entity, rwyId: string, wakeEnforced: boolean): RunwayTrailCheck {
  for (const e of w.entities.values()) {
    if (e.id === candidate.id) continue;
    if (isOnRunway(e, rwyId)) return { ok: false, reason: "RUNWAY_OCCUPIED" };
  }
  const prev = lastRunwayUser(w, rwyId, candidate.id);
  if (prev) {
    const gap = alongGap(prev, candidate, w, rwyId);
    const required = wakeEnforced ? WAKE_TABLE_NM.inTrailM[prev.wakeInfo.wake][candidate.wakeInfo.wake] : MIN_IN_TRAIL_M;
    if (gap < required) return { ok: false, reason: wakeEnforced ? "WAKE_TABLE" : "TRAIL_TOO_SHORT", requiredGapM: required };
  }
  return { ok: true };
}

function isOnRunway(e: Entity, rwyId: string): boolean {
  if (e.phase === "TAKEOFF_ROLL") return true;
  if (e.kind === "arrival" && e.phase === "TAXI_IN" && e.groundRoute?.[0]?.endsWith(":THLD")) return true; // rollout on runway
  rwyId;
  return false;
}

function lastRunwayUser(w: WorldState, rwyId: string, exceptId: string): Entity | null {
  let best: Entity | null = null;
  for (const e of w.entities.values()) {
    if (e.id === exceptId) continue;
    const uses =
      (e.kind === "arrival" && e.assignedRunwayId === rwyId && (e.phase === "ARRIVING_LANDING" || isOnRunway(e, rwyId))) ||
      (e.clearance.takeoffRunwayId === rwyId && (isOnRunway(e, rwyId) || e.phase === "LINE_UP"));
    if (!uses) continue;
    if (!best) best = e;
    else if (progressAlong(best, w, rwyId) < progressAlong(e, w, rwyId)) best = e;
  }
  return best;
}

/** signed along-axis progress: 0 at far end, 1 at threshold (landing direction) */
function progressAlong(e: Entity, w: WorldState, rwyId: string): number {
  const rwy = w.airport.data.runways.find((r) => r.id === rwyId);
  if (!rwy) return -Infinity;
  const pattern = w.airport.data.runwayPatterns.find((p) => p.id === w.activePatternId);
  const designator = pattern?.landingEndByRunway[rwyId];
  const towardB = designator === rwy.designatorEndB;
  const thr = towardB ? rwy.endB : rwy.endA;
  const far = towardB ? rwy.endA : rwy.endB;
  const pos = entityPos(e);
  if (!pos) return -Infinity;
  const ax = thr.eastingM - far.eastingM;
  const ay = thr.northingM - far.northingM;
  const len2 = ax * ax + ay * ay;
  if (len2 === 0) return -Infinity;
  return ((pos.eastingM - far.eastingM) * ax + (pos.northingM - far.northingM) * ay) / len2;
}

function alongGap(prev: Entity, cand: Entity, w: WorldState, rwyId: string): number {
  const p1 = progressAlong(prev, w, rwyId);
  const p2 = progressAlong(cand, w, rwyId);
  const rwy = w.airport.data.runways.find((r) => r.id === rwyId);
  if (!rwy || !Number.isFinite(p1) || !Number.isFinite(p2)) return Infinity;
  const len = Math.hypot(rwy.endB.eastingM - rwy.endA.eastingM, rwy.endB.northingM - rwy.endA.northingM);
  return (p1 - p2) * len;
}

function entityPos(e: Entity): { eastingM: number; northingM: number } | null {
  if (e.air) return { eastingM: e.air.eastingM, northingM: e.air.northingM };
  if (e.ground && e.groundGeom) {
    const geom = e.groundGeom;
    for (let i = geom.cumM.length - 1; i >= 0; i--) {
      if ((geom.cumM[i] ?? 0) <= e.ground.pathDistanceM) return geom.points[i] ?? null;
    }
    return geom.points[0] ?? null;
  }
  return null;
}

/** radar separation (en-route): closest airborne pair within similar altitude band */
export function minRadarSeparationM(w: WorldState): { pair: [string, string]; distM: number } | null {
  const air = [...w.entities.values()].filter((e) => e.air && (e.phase === "AIRBORNE" || e.phase === "ARRIVING_LANDING"));
  let worst: { pair: [string, string]; distM: number } | null = null;
  for (let i = 0; i < air.length; i++) {
    for (let j = i + 1; j < air.length; j++) {
      const a = air[i]?.air;
      const b = air[j]?.air;
      if (!a || !b) continue;
      const d = Math.hypot(a.eastingM - b.eastingM, a.northingM - b.northingM);
      if (Math.abs(a.altitudeM - b.altitudeM) < 250 && (!worst || d < worst.distM)) {
        worst = { pair: [air[i]?.id ?? "", air[j]?.id ?? ""], distM: d };
      }
    }
  }
  return worst;
}

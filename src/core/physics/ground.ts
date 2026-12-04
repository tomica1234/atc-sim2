/**
 * physics/ground — taxi/pushback kinematics (FLIGHT_MODEL F9, GROUND_MOVEMENT_SPEC G2).
 * Path-parameterized motion along a polyline route with speed limits from edges,
 * gaps to preceding aircraft, and stop points. No graph logic here: routes are
 * frozen node lists supplied by routing.
 */

import { clamp } from "../math/index.js";

export interface GroundKinematics {
  /** distance already travelled along the route polyline (m) */
  pathDistanceM: number;
  speedMs: number;
  headingDeg: number; // derived from current segment, for render/consistency
}

export interface RouteGeometry {
  /** cumulative distances per node index (0-based), same length as points */
  cumM: readonly number[];
  points: { readonly eastingM: number; readonly northingM: number }[];
  /** per-segment speed limit m/s (length = points-1) */
  segSpeedLimitMs: readonly number[];
}

export interface GroundStepInput {
  maxSpeedMs: number; // type limit
  /** distance to a stop point along the path, Infinity if none (hold-short / hold cmd / stand) */
  stopDistanceM: number;
  /** gap control: distance to rear of preceding aircraft on same path (Infinity if none) */
  aheadGapM: number;
  accelMs2?: number;
  decelMs2?: number;
}

const TAXI_ACCEL = 0.8; // m/s^2 taxi acceleration envelope (game-simplified, SAFETY tag at use site)
const TAXI_DECEL = 1.5;

/** distance remaining to a stop such that we can brake in time */
function brakeDistance(vMs: number, decel: number): number {
  return (vMs * vMs) / (2 * decel);
}

export function stepGround(
  k: GroundKinematics,
  route: RouteGeometry,
  input: GroundStepInput,
  dtS: number,
): { kin: GroundKinematics; stopped: boolean } {
  const accel = input.accelMs2 ?? TAXI_ACCEL;
  const decel = input.decelMs2 ?? TAXI_DECEL;
  const totalM = route.cumM[route.cumM.length - 1] ?? 0;

  // current-segment limit + look-ahead: if the next segment is slower and we are
  // within braking distance of its start, decelerate to it now (no overshoot).
  const startSeg = Math.min(route.points.length - 2, findSegment(route, k.pathDistanceM));
  let edgeLimit = Math.min(input.maxSpeedMs, route.segSpeedLimitMs[startSeg] ?? input.maxSpeedMs);
  const nextSeg = startSeg + 1;
  if (nextSeg < route.segSpeedLimitMs.length) {
    const nextLimit = route.segSpeedLimitMs[nextSeg] ?? Infinity;
    if (nextLimit < edgeLimit) {
      const distToNext = (route.cumM[startSeg + 1] ?? Infinity) - k.pathDistanceM;
      if (distToNext <= brakeDistance(k.speedMs, decel)) edgeLimit = Math.min(edgeLimit, nextLimit);
    }
  }

  // gap + stop constraints
  const stopDist = Math.min(input.stopDistanceM, totalM - k.pathDistanceM, input.aheadGapM);
  // cap the braking speed by what can actually be traversed this tick (dtS),
  // so a one-tick move can never cross the stop point.
  const rawBraking = stopDist <= 0 ? 0 : Math.sqrt(Math.max(0, 2 * decel * stopDist));
  let vByBraking = rawBraking;
  // exact one-tick arrest: if the current speed would cross the stop within this tick
  if (stopDist < k.speedMs * dtS) {
    vByBraking = Math.min(vByBraking, Math.max(0, stopDist / dtS));
  }

  let targetSpeed = Math.min(input.maxSpeedMs, edgeLimit);
  // A hard constraint (gap/stop within braking distance) must not be relaxed by a
  // higher edge limit: cap the target at the current speed while constrained.
  if (stopDist <= brakeDistance(k.speedMs, decel)) {
    targetSpeed = Math.min(targetSpeed, k.speedMs);
  }
  if (vByBraking < targetSpeed) {
    // approaching a stop: decelerate only — never speed up toward it
    targetSpeed = vByBraking;
  }
  // final hard guard: never cross the stop this tick
  if (stopDist < targetSpeed * dtS) {
    targetSpeed = Math.max(0, stopDist / dtS);
  }
  const err = targetSpeed - k.speedMs;
  const a = err > 0 ? accel : -decel;
  let speed = k.speedMs + a * dtS;
  if ((err > 0 && speed > targetSpeed) || (err < 0 && speed < targetSpeed)) speed = targetSpeed;
  speed = Math.max(0, speed);
  // final hard guard: never cross the stop this tick
  if (stopDist < speed * dtS) {
    speed = Math.max(0, stopDist / dtS);
  }

  // movement = speed*dt, capped at prev speed for continuity (no teleport)
  const moved = Math.min(speed * dtS, k.speedMs * dtS);
  const pathDistanceM = Math.min(totalM, k.pathDistanceM + moved);
  const stopped = speed <= 1e-6 || pathDistanceM >= totalM - 1e-9;

  return { kin: { ...k, pathDistanceM, speedMs: stopped ? 0 : speed, headingDeg: segmentHeading(route, startSeg) }, stopped };
}

function findSegment(route: RouteGeometry, distM: number): number {
  // binary search over cumulative distances
  let lo = 0;
  let hi = route.cumM.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((route.cumM[mid] ?? 0) <= distM) lo = mid;
    else hi = mid - 1;
  }
  return clamp(lo, 0, Math.max(0, route.points.length - 2));
}

function segmentHeading(route: RouteGeometry, segIdx: number): number {
  const a = route.points[segIdx];
  const b = route.points[segIdx + 1] ?? a;
  if (!a || !b) return 0;
  const d = (Math.atan2(b.eastingM - a.eastingM, b.northingM - a.northingM) * 180) / Math.PI;
  return d < 0 ? d + 360 : d;
}

/** Convert a node-id route to geometry using airport node positions (pure helper). */
export function buildRouteGeometry(
  nodePos: ReadonlyMap<string, { eastingM: number; northingM: number }>,
  nodes: readonly string[],
  edgeLimitsMs: readonly number[],
): RouteGeometry {
  const points = nodes.map((id) => {
    const p = nodePos.get(id);
    if (!p) throw new Error("route geometry: unknown node " + id);
    return { eastingM: p.eastingM, northingM: p.northingM };
  });
  const cumM: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] ?? { eastingM: 0, northingM: 0 };
    const b = points[i] ?? a;
    cumM.push((cumM[i - 1] ?? 0) + Math.hypot(b.eastingM - a.eastingM, b.northingM - a.northingM));
  }
  return { cumM, points, segSpeedLimitMs: edgeLimitsMs };
}

/** distance along path of the first node id in `stopNodeIds` after current position */
export function nextStopDistance(route: RouteGeometry, pathDistanceM: number, stopNodeIds: ReadonlySet<string>, nodes: readonly string[]): number {
  let best = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    const id = nodes[i];
    if (!id) continue;
    const d = route.cumM[i] ?? Infinity;
    if (stopNodeIds.has(id) && d > pathDistanceM + 0.5) best = Math.min(best, d - pathDistanceM);
  }
  return best;
}

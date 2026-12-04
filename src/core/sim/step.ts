/**
 * sim/step — one deterministic tick of the world (SIMULATION_SPEC S1).
 * Order: ground motion -> runway state machine -> air motion -> separation-free
 * (safety checks live in SAFETY module later). Pure function.
 */

import { TICK_S } from "../clock/index.js";
import { canEnterRunway } from "../safety/index.js";
import { stepAir } from "../physics/aircraft.js";
import { buildRouteGeometry, stepGround } from "../physics/ground.js";
import { routeCandidates } from "../ground/routing.js";
import type { AircraftKinematics, AirTargets } from "../physics/aircraft.js";
import { landingGuidance } from "./landing.js";
import type { RouteGeometry } from "../physics/ground.js";
import type { Entity, WorldState } from "./world.js";

export interface StepResult {
  world: WorldState;
  events: SimEvent[];
}

export type SimEvent =
  | { kind: "TAKEOFF_ROLL_START"; entityId: string; runwayId: string }
  | { kind: "AIRBORNE"; entityId: string; runwayId: string }
  | { kind: "LANDED"; entityId: string; runwayId: string }
  | { kind: "STOPPED"; entityId: string }
  | { kind: "PARKED"; entityId: string };

const TAKEOFF_ROTATE_SPEED_MS = 62; // ~120kt rotation proxy (game-simplified)

export function stepWorld(w: WorldState): StepResult {
  const events: SimEvent[] = [];
  const entities = new Map(w.entities);
  const runwayOccupancy = new Map(w.runwayOccupancy);

  for (const [id, e0] of w.entities) {
    let e = e0;

    // ---- ground phases
    if (e.ground && e.groundGeom && e.groundRoute) {
      const stopDist = stopDistanceFor(e, w);
      const gap = Infinity; // gap control wired in Phase 3
      const r = stepGround(e.ground, e.groundGeom, { maxSpeedMs: typeLimit(e), stopDistanceM: stopDist, aheadGapM: gap }, TICK_S);
      e = { ...e, ground: r.kin };
      if (r.stopped && !wasStopped(e0)) events.push({ kind: "STOPPED", entityId: id });
    }

    // ---- phase transitions driven by position + clearances
    e = advancePhases(e, w, runwayOccupancy, events);

    // ---- air phases
    if (e.phase === "AIRBORNE" || e.phase === "ARRIVING_LANDING" || e.phase === "TAKEOFF_ROLL") {
      const air = e.air ?? groundToAir(e);
      if (air) {
        let targets = guidanceTargets(e, w);
        // departures follow a departure procedure once airborne (altitude protection)
        if (e.kind === "departure" && e.phase === "AIRBORNE" && targets.altitudeM === undefined && targets.glideslope === undefined) {
          targets.altitudeM = 1500; // initial climb target until clearance overrides (SID wiring later)
        }
        // arrivals: automatic final-approach guidance (FLIGHT_MODEL F5)
        if (e.kind === "arrival" && e.phase === "ARRIVING_LANDING") {
          targets = landingGuidance(e, w.airport).targets;
        }
        const r = stepAir(air, targets, e.perf, TICK_S);
        // re-attach with kind narrowing so arrival's non-null `air` stays satisfied
        let nextAir = r.kin;
        // touchdown detection for arrivals (F6): at/above-threshold altitude reached while past capture
        if (e.kind === "arrival" && e.phase === "ARRIVING_LANDING") {
          const landed = checkTouchdown(e, nextAir, w);
          if (landed) {
            events.push({ kind: "LANDED", entityId: id, runwayId: landed });
            const rwyData = w.airport.data.runways.find((rr) => rr.id === landed);
            const bearings = w.airport.runwayTrueBearings.get(landed);
            if (rwyData && bearings) {
              // freeze a ground route along the runway: threshold -> far end, then stop (exit wiring in Phase 3)
              const dA = Math.hypot(nextAir.eastingM - rwyData.endA.eastingM, nextAir.northingM - rwyData.endA.northingM);
              const dB = Math.hypot(nextAir.eastingM - rwyData.endB.eastingM, nextAir.northingM - rwyData.endB.northingM);
              const startEnd = dA <= dB ? rwyData.endA : rwyData.endB;
              const endEnd = dA <= dB ? rwyData.endB : rwyData.endA;
              const geom: RouteGeometry = {
                cumM: [0, rwyData.lengthM],
                points: [{ eastingM: startEnd.eastingM, northingM: startEnd.northingM }, { eastingM: endEnd.eastingM, northingM: endEnd.northingM }],
                segSpeedLimitMs: [30 * 0.514444], // landing rollout limit (game-simplified)
              };
              nextAir = { ...nextAir, altitudeM: 0, vsMs: 0, headingDeg: dA <= dB ? bearings.endAtoB : bearings.endBtoA };
              e = {
                ...e,
                phase: "TAXI_IN",
                air: null,
                ground: { pathDistanceM: 0, speedMs: nextAir.speedMs, headingDeg: nextAir.headingDeg },
                groundGeom: geom,
                groundRoute: [rwyData.id + ":THLD", rwyData.id + ":END"],
              }
            }
          } else {
            e = { ...e, air: nextAir };
          }
        } else {
          e = { ...e, air: nextAir };
        }
      }
    }

    entities.set(id, e);
  }

  return { world: { ...w, entities, runwayOccupancy }, events };
}

function wasStopped(e: Entity): boolean {
  return e.ground !== null && e.ground.speedMs <= 1e-6;
}

function typeLimit(e: Entity): number {
  // taxi type limit by wake class (game-simplified SAFETY-tagged constant)
  return e.wakeInfo.wake === "H" ? 30 * 0.514444 : 25 * 0.514444;
}

/** where the aircraft must stop, along its frozen route */
function stopDistanceFor(e: Entity, _w: WorldState): number {
  if (!e.ground || !e.groundGeom) return Infinity;
  switch (e.phase) {
    case "PUSHBACK":
    case "TAXI_OUT": {
      // hold short of the assigned runway entry node unless cleared onto it
      // find first hold-short node ahead
      const stopNodeIds = new Set<string>();
      for (const nodeId of e.groundRoute ?? []) {
        const node = _w.airport.nodeById.get(nodeId);
        if (node?.type === "hold-short") stopNodeIds.add(nodeId);
      }
      let best = Infinity;
      const geom = e.groundGeom;
      for (let i = 0; i < (e.groundRoute?.length ?? 0); i++) {
        const idn = e.groundRoute?.[i];
        if (!idn) continue;
        if (!stopNodeIds.has(idn)) continue;
        const d = geom.cumM[i] ?? Infinity;
        if (d > e.ground.pathDistanceM + 0.5) best = Math.min(best, d - e.ground.pathDistanceM);
      }
      return best;
    }
    case "LINE_UP":
    case "TAKEOFF_ROLL":
      return Infinity;
    case "TAXI_IN": {
      // stop at stand node (end of route)
      const total = e.groundGeom.cumM[e.groundGeom.cumM.length - 1] ?? Infinity;
      return Math.max(0, total - e.ground.pathDistanceM);
    }
    default:
      return Infinity;
  }
}

function advancePhases(e: Entity, w: WorldState, occupancy: Map<string, string | null>, events: SimEvent[]): Entity {
  if (!e.ground || !e.groundGeom) return e;
  const total = e.groundGeom.cumM[e.groundGeom.cumM.length - 1] ?? 0;

  switch (e.phase) {
    case "PUSHBACK":
      if (e.ground.pathDistanceM >= total - 0.5 && e.ground.speedMs <= 1e-6) {
        return { ...e, phase: "TAXI_OUT" };
      }
      return e;
    case "TAXI_OUT": {
      // reached the runway entry node? (last node of route is a runway-entry)
      const lastId = e.groundRoute?.[e.groundRoute.length - 1];
      const atEnd = e.ground.pathDistanceM >= total - 0.5;
      if (atEnd && lastId && w.airport.nodeById.get(lastId)?.type === "runway-entry") {
        const rwy = runwayForEntry(w, lastId);
        if (!rwy) return e;
        const trail = canEnterRunway(w, e, rwy, false); // SAFETY layer 1/2 gate (wake off until P7)
        if (e.clearance.takeoffRunwayId === rwy && occupancy.get(rwy) === null && trail.ok) {
          occupancy.set(rwy, e.id);
          events.push({ kind: "TAKEOFF_ROLL_START", entityId: e.id, runwayId: rwy });
          const t: AirTargets = { ...e.targets };
          delete t.speedMs;
          const air = groundToAir(e);
          if (!air) return e;
          // only departures roll; arrivals use ARRIVING_LANDING (Phase 4 wiring)
          if (e.kind !== "departure") return e;
          // align to the takeoff runway end heading (the end we entered from -> toward the far end)
          const rwyData = w.airport.data.runways.find((r) => r.id === rwy);
          const bearings = w.airport.runwayTrueBearings.get(rwy);
          if (rwyData && bearings) {
            // choose the end nearest our position, roll toward the other end
            const dA = Math.hypot(air.eastingM - rwyData.endA.eastingM, air.northingM - rwyData.endA.northingM);
            const dB = Math.hypot(air.eastingM - rwyData.endB.eastingM, air.northingM - rwyData.endB.northingM);
            air.headingDeg = dA <= dB ? bearings.endAtoB : bearings.endBtoA;
          }
          return { ...e, phase: "TAKEOFF_ROLL", air, targets: t };
        }
      }
      return e;
    }
    case "LINE_UP":
      return e;
    case "TAKEOFF_ROLL": {
      const rwy = runwayForEntity(w, e);
      if (!rwy) return e;
      const air = e.air ?? groundToAir(e);
      if (air && air.speedMs >= TAKEOFF_ROTATE_SPEED_MS) {
        events.push({ kind: "AIRBORNE", entityId: e.id, runwayId: rwy });
        return { ...e, phase: "AIRBORNE", air };
      }
      return e;
    }
    case "TAXI_IN": {
      const isRunwayRollout = e.groundRoute?.[0]?.endsWith(":THLD");
      if (isRunwayRollout) {
        // rollout finished? build a real taxi route from the runway exit to a stand
        if (e.ground.pathDistanceM >= total - 0.5 && e.ground.speedMs <= 1e-6) {
          const rwyId = e.groundRoute?.[0]?.split(":")[0];
          const route = arrivalTaxiRoute(w, e, rwyId ?? "");
          if (route) {
            return { ...e, groundRoute: route.nodes, groundGeom: route.geom, ground: { pathDistanceM: 0, speedMs: 0, headingDeg: e.ground.headingDeg } };
          }
          events.push({ kind: "PARKED", entityId: e.id }); // no stand available: hold on runway end (MVP fallback)
          return { ...e, phase: "PARKED" };
        }
        return e;
      }
      if (e.ground.pathDistanceM >= total - 0.5 && e.ground.speedMs <= 1e-6) {
        events.push({ kind: "PARKED", entityId: e.id });
        return { ...e, phase: "PARKED" };
      }
      return e;
    }
    default:
      return e;
  }
}

/** arrival is at/under threshold height near a runway end => landed there */
function checkTouchdown(e: Entity, air: AircraftKinematics, w: WorldState): string | null {
  if (e.kind !== "arrival" || !e.assignedRunwayId) return null;
  const rwy = w.airport.data.runways.find((r) => r.id === e.assignedRunwayId);
  if (!rwy) return null;
  if (air.altitudeM > rwy.thresholdCrossingHeightM + 1) return null;
  for (const end of [rwy.endA, rwy.endB]) {
    if (Math.hypot(air.eastingM - end.eastingM, air.northingM - end.northingM) <= 800) return rwy.id;
  }
  // also allow anywhere along the runway strip once at ground level
  const dA = Math.hypot(air.eastingM - rwy.endA.eastingM, air.northingM - rwy.endA.northingM);
  const dB = Math.hypot(air.eastingM - rwy.endB.eastingM, air.northingM - rwy.endB.northingM);
  return dA + dB <= rwy.lengthM + 100 ? rwy.id : null;
}

/** find a stand not occupied by another parked/present entity */
function freeStand(w: WorldState): string | null {
  const used = new Set<string>();
  for (const ent of w.entities.values()) {
    if (ent.kind === "departure" && ent.standId && ent.phase !== "GONE") used.add(ent.standId);
    if (ent.phase === "PARKED" && ent.groundRoute?.length) used.add(ent.groundRoute[0] ?? "");
  }
  for (const st of w.airport.data.stands) {
    if (!used.has(st.id)) return st.id;
  }
  return null;
}

function arrivalTaxiRoute(w: WorldState, e: Entity, rwyId: string): { nodes: string[]; geom: RouteGeometry } | null {
  const ap = w.airport;
  const standId = freeStand(w);
  if (!standId) return null;
  // nearest runway-exit node to our position on the rollout route end
  const pos = e.groundGeom?.points[e.groundGeom.points.length - 1];
  if (!pos) return null;
  const exits = ap.data.nodes.filter((n) => n.type === "runway-exit");
  let bestExit: (typeof exits)[number] | undefined;
  let bestD = Infinity;
  for (const x of exits) {
    const d = Math.hypot(x.eastingM - pos.eastingM, x.northingM - pos.northingM);
    if (d < bestD) {
      bestD = d;
      bestExit = x;
    }
  }
  if (!bestExit) return null;
  rwyId;
  const cands = routeCandidates(ap, bestExit.id, standId, {});
  const route = cands[0];
  if (!route) return null;
  const nodePos = new Map(ap.data.nodes.map((n) => [n.id, { eastingM: n.eastingM, northingM: n.northingM }]));
  const limits = route.edges.map((eid) => (ap.edgeById.get(eid)?.speedLimitKt ?? 15) * 0.514444);
  return { nodes: [...route.nodes], geom: buildRouteGeometry(nodePos, route.nodes, limits) };
}

function runwayForEntry(w: WorldState, entryNodeId: string): string | null {
  const node = w.airport.nodeById.get(entryNodeId);
  if (!node) return null;
  if (node.holdShortOfRunway) return node.holdShortOfRunway;
  // nearest runway by geometry
  let best: string | null = null;
  let bestD = Infinity;
  for (const r of w.airport.data.runways) {
    for (const end of [r.endA, r.endB]) {
      const d = Math.hypot(end.eastingM - node.eastingM, end.northingM - node.northingM);
      if (d < bestD) {
        bestD = d;
        best = r.id;
      }
    }
  }
  return bestD < 600 ? best : null;
}

function runwayForEntity(w: WorldState, e: Entity): string | null {
  if (e.clearance.takeoffRunwayId) return e.clearance.takeoffRunwayId;
  const lastId = e.groundRoute?.[e.groundRoute.length - 1];
  return lastId ? runwayForEntry(w, lastId) : null;
}

function groundToAir(e: Entity): AircraftKinematics | null {
  if (!e.ground || !e.groundGeom) return null;
  const p = pointAlong(e.groundGeom, e.ground.pathDistanceM);
  return {
    eastingM: p.eastingM,
    northingM: p.northingM,
    altitudeM: e.air?.altitudeM ?? 0, // ground elevation handled by spawn wiring
    headingDeg: e.ground.headingDeg,
    speedMs: e.ground.speedMs,
    vsMs: 0,
    bankDeg: 0,
    pitchDeg: 0,
  };
}

function pointAlong(geom: RouteGeometry, d: number): { eastingM: number; northingM: number } {
  for (let i = 1; i < geom.points.length; i++) {
    const segEnd = geom.cumM[i] ?? Infinity;
    if (d <= segEnd) {
      const a = geom.points[i - 1];
      const b = geom.points[i];
      if (!a || !b) break;
      const segStart = geom.cumM[i - 1] ?? 0;
      const t = Math.max(0, Math.min(1, (d - segStart) / Math.max(1e-9, segEnd - segStart)));
      return { eastingM: a.eastingM + (b.eastingM - a.eastingM) * t, northingM: a.northingM + (b.northingM - a.northingM) * t };
    }
  }
  const last = geom.points[geom.points.length - 1];
  return last ? { eastingM: last.eastingM, northingM: last.northingM } : { eastingM: 0, northingM: 0 };
}

function guidanceTargets(e: Entity, _w: WorldState) {
  const t = { ...e.targets };
  if (e.phase === "TAKEOFF_ROLL") {
    t.speedMs = 90; // accelerate through rotation (game-simplified target speed)
  }
  if (e.phase === "AIRBORNE" || e.phase === "ARRIVING_LANDING") {
    if (e.clearance.headingDeg !== undefined) t.headingDeg = e.clearance.headingDeg;
    if (e.clearance.speedMs !== undefined) t.speedMs = e.clearance.speedMs;
    if (e.clearance.altitudeM !== undefined) t.altitudeM = e.clearance.altitudeM;
  }
  return t;
}



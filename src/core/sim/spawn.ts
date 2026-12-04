/**
 * sim/spawn — scenario-driven entity creation (SCENARIO_SPEC S1/S3).
 * Spawn decisions use the seeded `scenario.spawn` stream so replays are exact.
 */

import { readFileSync } from "node:fs";

import { loadAirport, type NormalizedAirport } from "../data/airport.js";
import { createRng } from "../math/index.js";
import type { AirPerformance } from "../physics/aircraft.js";
import { buildRouteGeometry } from "../physics/ground.js";
import { routeCandidates } from "../ground/routing.js";
import type { ArrivalEntity, DepartureEntity, WorldState } from "./world.js";

export interface FleetType {
  readonly typeCode: string;
  readonly wake: "H" | "M" | "L";
  readonly perf: AirPerformance;
}

/** MVP fleet (GAME_DESIGN G13 ramp: 3 classes + turboprop at MVP). */
export const FLEET: readonly FleetType[] = [
  { typeCode: "A320", wake: "M", perf: { limits: { maxBankDeg: 25, maxRateDps: 3, minTurnRadiusM: 2200 } as never, accelMs2: 1.6, decelMs2: 3.0, rocMaxMs: 12, rodMaxMs: 10 } },
  { typeCode: "B744", wake: "H", perf: { limits: { maxBankDeg: 25, maxRateDps: 2.5, minTurnRadiusM: 2800 } as never, accelMs2: 1.3, decelMs2: 2.6, rocMaxMs: 10, rodMaxMs: 9 } },
  { typeCode: "C150", wake: "L", perf: { limits: { maxBankDeg: 22, maxRateDps: 3, minTurnRadiusM: 1200 } as never, accelMs2: 1.0, decelMs2: 2.0, rocMaxMs: 4, rodMaxMs: 4 } },
];

export function loadAirportFile(path: string): NormalizedAirport {
  return loadAirport(JSON.parse(readFileSync(path, "utf8")) as unknown);
}

/** deterministic callsign from stream; sequence derived from world state (no module globals) */
function nextCallsign(rng: () => number, w: WorldState): string {
  const airlines = ["SKY", "AIR", "JAM", "FAKE"];
  const a = airlines[Math.floor(rng() * airlines.length)] ?? "SKY";
  const n = 100 + (w.entities.size % 900);
  return a + String(n);
}

export interface DeparturePlan {
  standId: string;
  typeIndex: number;
}

export function spawnDeparture(w: WorldState, plan: DeparturePlan, rngSeed: () => number): { world: WorldState; entity: DepartureEntity } {
  const ap = w.airport;
  const pattern = ap.data.runwayPatterns.find((p) => p.id === w.activePatternId);
  if (!pattern) throw new Error("no active pattern");
  // takeoff runway ends: the OPPOSITE of landing end (single runway MVP)
  const stand = ap.data.stands.find((s) => s.id === plan.standId);
  if (!stand) throw new Error("unknown stand " + plan.standId);
  const fleet = FLEET[plan.typeIndex % FLEET.length] ?? FLEET[0];
  if (!fleet) throw new Error("empty fleet");

  // route to a runway-entry node for the active departure end
  const rwy = ap.data.runways.find((r) => r.id === pattern.runwaysInUse[0]);
  if (!rwy) throw new Error("pattern runway missing");
  // departures take off toward the pattern landing end's opposite; entry-node
  // selection by proximity covers both directions for a single runway.
  const entryNodes = ap.data.nodes.filter((n) => n.type === "runway-entry" && (n.holdShortOfRunway ?? nearestRunway(ap, n.eastingM, n.northingM)) === rwy.id);
  // choose the entry node matching takeoff direction: nearest to stand first for simplicity (single runway both ends valid)
  const candidates = routeCandidates(ap, stand.id, pickEntry(entryNodes, stand), {});
  if (candidates.length === 0) throw new Error("no taxi route from " + stand.id);
  const route = candidates[0];
  if (!route) throw new Error("no route");

  const nodePos = new Map(ap.data.nodes.map((n) => [n.id, { eastingM: n.eastingM, northingM: n.northingM }]));
  const limits = route.edges.map((eid) => {
    const e = ap.edgeById.get(eid);
    return (e?.speedLimitKt ?? 15) * 0.514444;
  });
  const geom = buildRouteGeometry(nodePos, route.nodes, limits);

  const entity: DepartureEntity = {
    kind: "departure",
    id: "D-" + stand.id + "-" + String(w.entities.size),
    callsign: nextCallsign(rngSeed, w),
    wakeInfo: { wake: fleet.wake, typeCode: fleet.typeCode },
    phase: "TAXI_OUT",
    standId: stand.id,
    groundRoute: route.nodes,
    groundGeom: geom,
    ground: { pathDistanceM: 0, speedMs: 0, headingDeg: 0 },
    air: null,
    perf: fleet.perf,
    targets: {},
    clearance: {},
  };
  return { world: addEntityLocal(w, entity), entity };
}

function addEntityLocal(w: WorldState, e: DepartureEntity): WorldState {
  const entities = new Map(w.entities);
  entities.set(e.id, e);
  return { ...w, entities };
}

function pickEntry(entries: NormalizedAirport["data"]["nodes"], stand: { eastingM: number; northingM: number }): string {
  let best = entries[0];
  let bestD = Infinity;
  for (const e of entries) {
    const d = Math.hypot(e.eastingM - stand.eastingM, e.northingM - stand.northingM);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  if (!best) throw new Error("no runway entry nodes");
  return best.id;
}

function nearestRunway(ap: NormalizedAirport, x: number, y: number): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const r of ap.data.runways) {
    for (const end of [r.endA, r.endB]) {
      const d = Math.hypot(end.eastingM - x, end.northingM - y);
      if (d < bestD) {
        bestD = d;
        best = r.id;
      }
    }
  }
  return bestD < 600 ? best : null;
}

export interface ArrivalPlan {
  iafId: string;
  typeIndex: number;
  inboundHeadingDeg: number; // heading flown when crossing the IAF (toward field)
  altitudeM: number;
  speedMs: number;
}

export function spawnArrival(w: WorldState, plan: ArrivalPlan, rngSeed: () => number): { world: WorldState; entity: ArrivalEntity } {
  const ap = w.airport;
  const wp = ap.data.waypoints.find((x) => x.id === plan.iafId);
  if (!wp) throw new Error("unknown IAF " + plan.iafId);
  const fleet = FLEET[plan.typeIndex % FLEET.length] ?? FLEET[0];
  if (!fleet) throw new Error("empty fleet");
  const pattern = ap.data.runwayPatterns.find((p) => p.id === w.activePatternId);
  const rwy = ap.data.runways.find((r) => r.id === pattern?.runwaysInUse[0]);
  if (!rwy || !pattern) throw new Error("no active landing runway");

  const entity: ArrivalEntity = {
    kind: "arrival",
    id: "A" + String(w.entities.size + 1),
    callsign: nextCallsign(rngSeed, w),
    wakeInfo: { wake: fleet.wake, typeCode: fleet.typeCode },
    phase: "ARRIVING_LANDING",
    groundRoute: null,
    groundGeom: null,
    ground: null,
    air: {
      eastingM: wp.eastingM,
      northingM: wp.northingM,
      altitudeM: plan.altitudeM,
      headingDeg: plan.inboundHeadingDeg,
      speedMs: plan.speedMs,
      vsMs: 0,
      bankDeg: 0,
      pitchDeg: 0,
    },
    perf: fleet.perf,
    targets: { headingDeg: fieldHeading(wp, ap) },
    clearance: {},
    assignedRunwayId: rwy.id,
  };
  const entities = new Map(w.entities);
  entities.set(entity.id, entity);
  return { world: { ...w, entities }, entity };
}

function fieldHeading(from: { eastingM: number; northingM: number }, _ap: NormalizedAirport): number {
  // fly toward the airport reference (0,0 in local frame)
  const d = (Math.atan2(0 - from.eastingM, 0 - from.northingM) * 180) / Math.PI;
  return d < 0 ? d + 360 : d;
}

/** deterministic rng helper for scenario wiring (uses the named spawn stream) */
export function scenarioRng(seed: number): () => number {
  const rng = createRng(seed);
  return () => rng.next("scenario.spawn");
}

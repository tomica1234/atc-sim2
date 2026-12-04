/**
 * sim/commands — ATC command application (ATC_COMMAND_SPEC C1/C3).
 * Commands mutate only entity clearance/targets; validation & rejection codes
 * mirror the spec. Radio/comms layer wraps this later (Phase 4 UI).
 */

import { normDeg360 } from "../units/index.js";
import { canEnterRunway } from "../safety/index.js";
import type { WorldState, Entity } from "./world.js";

export type CmdResult = { ok: true; world: WorldState } | { ok: false; code: RejectCode };

export type RejectCode =
  | "UNKNOWN_AIRCRAFT"
  | "BAD_VALUE"
  | "INVALID_PHASE"
  | "RUNWAY_NOT_ACTIVE"
  | "TRAIL_BLOCKED";

export interface HeadingCmd { aircraftId: string; headingDeg: number }
export interface SpeedCmd { aircraftId: string; speedKt: number }
export interface AltitudeCmd { aircraftId: string; altitudeFtMsl: number }
export interface TakeoffCmd { aircraftId: string; runwayId: string }
export interface LandCmd { aircraftId: string; runwayId: string }
export interface TaxiRouteCmd { aircraftId: string; nodes: readonly string[] }

const KT = 0.514444;

function withEntity(w: WorldState, e: Entity): WorldState {
  const m = new Map(w.entities);
  m.set(e.id, e);
  return { ...w, entities: m };
}

function find(w: WorldState, id: string): Entity | undefined {
  return w.entities.get(id);
}

export function cmdHeading(w: WorldState, c: HeadingCmd): CmdResult {
  const e = find(w, c.aircraftId);
  if (!e) return { ok: false, code: "UNKNOWN_AIRCRAFT" };
  if (e.phase !== "AIRBORNE" && e.phase !== "ARRIVING_LANDING") return { ok: false, code: "INVALID_PHASE" };
  const h = normDeg360(c.headingDeg);
  if (!Number.isFinite(h)) return { ok: false, code: "BAD_VALUE" };
  return { ok: true, world: withEntity(w, { ...e, clearance: { ...e.clearance, headingDeg: h } }) };
}

export function cmdSpeed(w: WorldState, c: SpeedCmd): CmdResult {
  const e = find(w, c.aircraftId);
  if (!e) return { ok: false, code: "UNKNOWN_AIRCRAFT" };
  if (c.speedKt <= 0 || c.speedKt > 600) return { ok: false, code: "BAD_VALUE" };
  return { ok: true, world: withEntity(w, { ...e, clearance: { ...e.clearance, speedMs: c.speedKt * KT } }) };
}

export function cmdAltitude(w: WorldState, c: AltitudeCmd): CmdResult {
  const e = find(w, c.aircraftId);
  if (!e) return { ok: false, code: "UNKNOWN_AIRCRAFT" };
  if (c.altitudeFtMsl < -1000 || c.altitudeFtMsl > 45000) return { ok: false, code: "BAD_VALUE" };
  const m = c.altitudeFtMsl * 0.3048;
  return { ok: true, world: withEntity(w, { ...e, clearance: { ...e.clearance, altitudeM: m } }) };
}

export function cmdTakeoff(w: WorldState, c: TakeoffCmd, wakeEnforced = false): CmdResult {
  const e = find(w, c.aircraftId);
  if (!e) return { ok: false, code: "UNKNOWN_AIRCRAFT" };
  if (e.kind !== "departure") return { ok: false, code: "INVALID_PHASE" };
  if (e.phase !== "TAXI_OUT" && e.phase !== "LINE_UP") return { ok: false, code: "INVALID_PHASE" };
  const pattern = w.airport.data.runwayPatterns.find((p) => p.id === w.activePatternId);
  if (!pattern?.runwaysInUse.includes(c.runwayId)) return { ok: false, code: "RUNWAY_NOT_ACTIVE" };
  const trail = canEnterRunway(w, e, c.runwayId, wakeEnforced);
  if (!trail.ok) return { ok: false, code: "TRAIL_BLOCKED" };
  return { ok: true, world: withEntity(w, { ...e, clearance: { ...e.clearance, takeoffRunwayId: c.runwayId } }) };
}

export function cmdLand(w: WorldState, c: LandCmd): CmdResult {
  const e = find(w, c.aircraftId);
  if (!e) return { ok: false, code: "UNKNOWN_AIRCRAFT" };
  if (e.kind !== "arrival") return { ok: false, code: "INVALID_PHASE" };
  const pattern = w.airport.data.runwayPatterns.find((p) => p.id === w.activePatternId);
  const landingEnd = pattern?.landingEndByRunway[c.runwayId];
  if (!landingEnd) return { ok: false, code: "RUNWAY_NOT_ACTIVE" };
  const clr = { ...e.clearance };
  delete clr.approachId;
  return { ok: true, world: withEntity(w, { ...e, clearance: clr, assignedRunwayId: c.runwayId }) };
}

export function cmdSetPattern(w: WorldState, patternId: string): CmdResult {
  if (!w.airport.data.runwayPatterns.some((p) => p.id === patternId)) return { ok: false, code: "BAD_VALUE" };
  return { ok: true, world: { ...w, activePatternId: patternId } };
}

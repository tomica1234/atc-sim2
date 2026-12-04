/**
 * sim/world — simulation world state (ARCHITECTURE A2/A3).
 * The engine is pure: WorldState is data; step() returns a new state.
 * No renderer, no DOM, no wall-clock here. Entities carry their own phase +
 * guidance targets; physics modules integrate them per tick.
 */

import type { NormalizedAirport } from "../data/airport.js";
import type { AircraftKinematics, AirPerformance, AirTargets } from "../physics/aircraft.js";
import type { GroundKinematics, RouteGeometry } from "../physics/ground.js";

export type Phase = "PUSHBACK" | "TAXI_OUT" | "LINE_UP" | "TAKEOFF_ROLL" | "AIRBORNE" | "ARRIVING_LANDING" | "TAXI_IN" | "PARKED" | "GONE";

/** Common entity fields; the union stays narrow, shared access goes through this. */
export interface EntityBase {
  readonly id: string;
  readonly callsign: string;
  readonly wakeInfo: WakeClass;
  phase: Phase;
  air: AircraftKinematics | null;
  perf: AirPerformance;
  targets: AirTargets;
  ground: GroundKinematics | null;
  groundGeom: RouteGeometry | null;
  groundRoute: readonly string[] | null;
}

export interface WakeClass {
  readonly wake: "H" | "M" | "L";
  readonly typeCode: string;
}

export interface Clearance {
  headingDeg?: number;
  speedMs?: number;
  altitudeM?: number;
  route?: readonly string[];
  takeoffRunwayId?: string;
  approachId?: string;
}

export interface DepartureEntity extends EntityBase {
  readonly kind: "departure";
  standId: string | null;
  /** controller-issued clearances (ATC_COMMAND_SPEC), consumed by guidance */
  clearance: Clearance;
}

export interface ArrivalEntity extends EntityBase {
  readonly kind: "arrival";
  // airborne until touchdown; after LANDING the entity transitions to ground rollout
  // (we keep `air` nullable like the base and assert non-null while in air phases)
  clearance: Clearance;
  assignedRunwayId: string | null;
}

export type Entity = DepartureEntity | ArrivalEntity;

export interface WorldState {
  readonly airport: NormalizedAirport;
  /** pattern id currently active (RUNWAY_SPEC) */
  activePatternId: string;
  readonly entities: ReadonlyMap<string, Entity>;
  /** runway occupancy bookkeeping: runwayId -> entity id occupying or null */
  readonly runwayOccupancy: ReadonlyMap<string, string | null>;
}

export function createWorld(airport: NormalizedAirport): WorldState {
  return {
    airport,
    activePatternId: airport.data.defaultPattern,
    entities: new Map(),
    runwayOccupancy: new Map(airport.data.runways.map((r) => [r.id, null])),
  };
}

export function addEntity(w: WorldState, e: Entity): WorldState {
  const entities = new Map(w.entities);
  entities.set(e.id, e);
  return { ...w, entities };
}

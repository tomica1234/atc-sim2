import { describe, expect, it } from "vitest";

import { loadAirport, type NormalizedAirport } from "../src/core/data/airport.js";
import { stepWorld } from "../src/core/sim/step.js";
import { addEntity, createWorld, type DepartureEntity } from "../src/core/sim/world.js";
import type { AirPerformance } from "../src/core/physics/aircraft.js";
import type { GroundKinematics } from "../src/core/physics/ground.js";

// Reuse the grid fixture (same as routing tests) for a departure rollout.
function airport(): NormalizedAirport {
  const nodes = [0, 1, 2, 3, 4, 5].map((i) => ({
    id: "N" + String(i),
    type: i === 0 ? "stand" : i === 5 ? "runway-entry" : "junction",
    eastingM: (i % 3) * 500,
    northingM: i < 3 ? 500 : -500,
    ...(i === 5 ? { holdShortOfRunway: "RWY" } : {}),
  })) as never;
  const mk = (id: string, from: string, to: string, kt: number) => ({ id, from, to, name: "T", widthM: 45, speedLimitKt: kt });
  return loadAirport({
    schemaVersion: 1, icao: "XXXX", iata: null, name: { ja: "g", en: "g" },
    referencePoint: { latDeg: 34.786, lonDeg: 135.439 }, elevationM: 0, magneticDeclinationDeg: 0,
    callsigns: { tower: "T", ground: "G", approach: "A" },
    runways: [{ id: "RWY", designatorEndA: "27", designatorEndB: "09", endA: { eastingM: -1500, northingM: 0 }, endB: { eastingM: 1500, northingM: 0 }, lengthM: 3000, widthM: 45 }],
    nodes,
    edges: [mk("E1", "N0", "N1", 10), mk("E2", "N1", "N2", 10), mk("E3", "N0", "N3", 15), mk("E4", "N2", "N5", 15), mk("E5", "N3", "N4", 25), mk("E6", "N4", "N5", 25)],
    stands: [{ id: "N0", name: "s", eastingM: 0, northingM: 500, headingDegTrue: 0, maxSizeCode: "C" }],
    waypoints: [], procedures: { sids: [], stars: [] },
    approaches: [{ id: "VIS-27", type: "visual", runwayId: "RWY" }],
    runwayPatterns: [{ id: "P", runwaysInUse: ["RWY"], landingEndByRunway: { RWY: "27" } }],
    defaultPattern: "P",
    airspace: { boundaryPolyM: [{ eastingM: -5000, northingM: -5000 }, { eastingM: 5000, northingM: -5000 }, { eastingM: 5000, northingM: 5000 }, { eastingM: -5000, northingM: 5000 }] },
    source: { all: "game-simplified" },
  });
}

const perf: AirPerformance = { limits: { maxBankDeg: 25, maxRateDps: 3, minTurnRadiusM: 2000 } as never, accelMs2: 1.5, decelMs2: 2.5, rocMaxMs: 12, rodMaxMs: 10 };

function makeDep(ap: NormalizedAirport): DepartureEntity {
  const route = ["N0", "N3", "N4", "N5"];
  const pos = new Map(route.map((id) => {
    const p = ap.nodeById.get(id);
    if (!p) throw new Error("unknown node " + id);
    return [id, p];
  }));
  const cumM = [0];
  for (let i = 1; i < route.length; i++) {
    const a = pos.get(route[i - 1] ?? "");
    const b = pos.get(route[i] ?? "");
    if (!a || !b) throw new Error("route node missing");
    cumM.push((cumM[i - 1] ?? 0) + Math.hypot(b.eastingM - a.eastingM, b.northingM - a.northingM));
  }
  const ground: GroundKinematics = { pathDistanceM: 0, speedMs: 0, headingDeg: 0 };
  return {
    kind: "departure", id: "D1", callsign: "TEST123", wakeInfo: { wake: "M", typeCode: "A320" },
    phase: "TAXI_OUT", standId: "N0", groundRoute: route,
    groundGeom: { cumM, points: route.map((id) => {
      const p = pos.get(id);
      if (!p) throw new Error("route node missing");
      return { eastingM: p.eastingM, northingM: p.northingM };
    }), segSpeedLimitMs: [15, 25, 25].map((kt) => kt * 0.514444) },
    ground, air: null, perf, targets: {}, clearance: {},
  };
}

describe("engine step (SIMULATION_SPEC S1)", () => {
  it("taxi to hold-short then takeoff roll -> airborne with events", () => {
    const ap = airport();
    let w = createWorld(ap);
    w = addEntity(w, makeDep(ap));

    // no takeoff clearance: must stop at the entry/hold-short end of route (N5 is runway-entry)
    let stopped = false;
    for (let i = 0; i < 4000 && !stopped; i++) {
      const r = stepWorld(w);
      w = r.world;
      stopped = r.events.some((e) => e.kind === "STOPPED");
    }
    const dep = w.entities.get("D1");
    expect(dep?.phase).toBe("TAXI_OUT"); // no clearance -> never enters takeoff roll
    if (dep?.kind !== "departure") throw new Error("expected departure entity");

    // grant takeoff clearance: proceeds onto runway and rolls to airborne
    const withClr = { ...dep, clearance: { ...dep.clearance, takeoffRunwayId: "RWY" } };
    w = addEntity(w, withClr);
    let events: string[] = [];
    for (let i = 0; i < 6000; i++) {
      const r = stepWorld(w);
      w = r.world;
      events = events.concat(r.events.filter((e) => e.kind === "AIRBORNE" || e.kind === "TAKEOFF_ROLL_START").map((e) => e.kind));
      if (events.includes("AIRBORNE")) break;
    }
    expect(events).toContain("TAKEOFF_ROLL_START");
    expect(events).toContain("AIRBORNE");
    const air = w.entities.get("D1")?.air;
    expect(air).not.toBeNull();
    expect((air?.altitudeM ?? 0)).toBeGreaterThan(0); // climbing after rotation
  });

  it("runway occupancy blocks a second departure", () => {
    const ap = airport();
    let w = createWorld(ap);
    const d1 = makeDep(ap);
    const d2: DepartureEntity = { ...d1, id: "D2", callsign: "TEST456" };
    w = addEntity(w, { ...d1, clearance: { takeoffRunwayId: "RWY" } });
    w = addEntity(w, { ...d2, clearance: { takeoffRunwayId: "RWY" } });
    for (let i = 0; i < 8000; i++) w = stepWorld(w).world;
    const p1 = w.entities.get("D1")?.phase;
    const p2 = w.entities.get("D2")?.phase;
    // one airborne, the other must still be waiting (not both on runway)
    expect([p1, p2].filter((p) => p === "AIRBORNE" || p === "TAKEOFF_ROLL").length).toBeLessThanOrEqual(1);
  });

  it("stepWorld is pure: same input -> identical output", () => {
    const ap = airport();
    const w0 = addEntity(createWorld(ap), makeDep(ap));
    const a = stepWorld(w0);
    const b = stepWorld(w0);
    expect(JSON.stringify(a.world.entities)).toBe(JSON.stringify(b.world.entities));
    expect(a.events).toEqual(b.events);
  });
});

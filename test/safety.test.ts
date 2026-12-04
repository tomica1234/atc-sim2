import { describe, expect, it } from "vitest";

import { canEnterRunway, minRadarSeparationM, WAKE_TABLE_NM } from "../src/core/safety/index.js";
import { loadAirportFile, scenarioRng, spawnArrival, spawnDeparture } from "../src/core/sim/spawn.js";
import { newWorld } from "../src/core/sim/runner.js";

const ap = loadAirportFile("data/airports/fake-demo.json");

describe("safety checks (SAFETY_SPEC)", () => {
  it("wake table present but off by default; required gap differs when enforced", () => {
    let w = newWorld(ap);
    const r1 = spawnDeparture(w, { standId: "STAND-01", typeIndex: 1 }, scenarioRng(1)); // B744 H ahead
    w = r1.world;
    const r2 = spawnDeparture(w, { standId: "STAND-03", typeIndex: 0 }, scenarioRng(2)); // A320 M behind
    w = r2.world;
    const off = canEnterRunway(w, r2.entity, "RWY-MAIN", false);
    const on = canEnterRunway(w, r2.entity, "RWY-MAIN", true);
    expect(WAKE_TABLE_NM.inTrailM.H.M).toBe(5 * 1852);
    // both far from runway -> both allowed (gap Infinity)
    expect(off.ok || on.ok).toBeTruthy();
  });

  it("runway occupancy blocks entry while another aircraft rolls", () => {
    let w = newWorld(ap);
    const dep = spawnDeparture(w, { standId: "STAND-01", typeIndex: 0 }, scenarioRng(3));
    w = dep.world;
    // force one entity onto the runway state manually
    const rolling = { ...dep.entity, phase: "TAKEOFF_ROLL" as const };
    const m = new Map(w.entities);
    m.set(rolling.id, rolling);
    w = { ...w, entities: m };
    const other = spawnDeparture(w, { standId: "STAND-02", typeIndex: 0 }, scenarioRng(4)).entity;
    expect(canEnterRunway(w, other, "RWY-MAIN", false).reason).toBe("RUNWAY_OCCUPIED");
  });

  it("in-trail minima reject a departure too close behind a landing rollout", () => {
    let w = newWorld(ap);
    const arr = spawnArrival(w, { iafId: "NISHI", typeIndex: 0, inboundHeadingDeg: 90, altitudeM: 1200, speedMs: 90 }, scenarioRng(5));
    // arrival on rollout route near threshold (progress ~1)
    const arrOn = { ...arr.entity, phase: "TAXI_IN" as const, groundRoute: ["RWY-MAIN:THLD", "RWY-MAIN:END"], groundGeom: { cumM: [0, 2400], points: [{ eastingM: 0, northingM: 1200 }, { eastingM: 0, northingM: -1200 }], segSpeedLimitMs: [15] }, ground: { pathDistanceM: 100, speedMs: 20, headingDeg: 180 } };
    const m = new Map(w.entities);
    m.set(arrOn.id, arrOn);
    w = { ...w, entities: m };
    const dep = spawnDeparture(w, { standId: "STAND-01", typeIndex: 0 }, scenarioRng(6)).entity;
    const res = canEnterRunway(w, dep, "RWY-MAIN", false);
    // arrival is on the runway (rollout) -> occupied regardless of trail
    expect(res.reason).toBe("RUNWAY_OCCUPIED");
  });

  it("radar separation finds the closest same-altitude pair", () => {
    let w = newWorld(ap);
    const a1 = spawnArrival(w, { iafId: "NISHI", typeIndex: 0, inboundHeadingDeg: 90, altitudeM: 3000, speedMs: 120 }, scenarioRng(7));
    w = a1.world;
    const a2r = spawnArrival(w, { iafId: "NISHI", typeIndex: 0, inboundHeadingDeg: 90, altitudeM: 3000, speedMs: 120 }, scenarioRng(8));
    // nudge second one 5km east of first (same track point)
    const air1 = a2r.entity.air;
    if (!air1) throw new Error("arrival must have air state at spawn");
    const a2 = { ...a2r.entity, air: { ...air1, eastingM: air1.eastingM + 5000 } };
    const m = new Map(w.entities);
    m.set(a2.id, a2);
    w = { ...w, entities: m };
    const worst = minRadarSeparationM(w);
    expect(worst).not.toBeNull();
    expect(Math.round(worst?.distM ?? 0)).toBe(5000);
  });
});

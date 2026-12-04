import { describe, expect, it } from "vitest";

import { cmdAltitude, cmdHeading, cmdLand, cmdSetPattern, cmdSpeed, cmdTakeoff } from "../src/core/sim/commands.js";
import { loadAirportFile, scenarioRng, spawnArrival, spawnDeparture } from "../src/core/sim/spawn.js";
import { newWorld } from "../src/core/sim/runner.js";

const ap = loadAirportFile("data/airports/fake-demo.json");

describe("ATC commands (ATC_COMMAND_SPEC)", () => {
  it("heading/speed/altitude set clearances on airborne aircraft", () => {
    let w = newWorld(ap);
    const r = spawnArrival(w, { iafId: "NISHI", typeIndex: 0, inboundHeadingDeg: 90, altitudeM: 3000, speedMs: 120 }, scenarioRng(1));
    w = r.world;
    const id = r.entity.id;
    let res = cmdHeading(w, { aircraftId: id, headingDeg: 45 });
    expect(res.ok).toBe(true);
    if (res.ok) w = res.world;
    res = cmdSpeed(w, { aircraftId: id, speedKt: 160 });
    expect(res.ok).toBe(true);
    if (res.ok) w = res.world;
    res = cmdAltitude(w, { aircraftId: id, altitudeFtMsl: 4000 });
    expect(res.ok).toBe(true);
    if (res.ok) w = res.world;
    const e = w.entities.get(id);
    expect(e?.clearance.headingDeg).toBe(45);
    expect(Math.round((e?.clearance.speedMs ?? 0) / 0.514444)).toBe(160);
    expect(Math.round((e?.clearance.altitudeM ?? 0) / 0.3048)).toBe(4000);
  });

  it("rejects bad values and wrong phases", () => {
    let w = newWorld(ap);
    const dep = spawnDeparture(w, { standId: "STAND-01", typeIndex: 0 }, scenarioRng(2));
    w = dep.world;
    expect(cmdHeading(w, { aircraftId: dep.entity.id, headingDeg: 90 }).ok).toBe(false); // ground phase
    const arr = spawnArrival(w, { iafId: "NISHI", typeIndex: 0, inboundHeadingDeg: 90, altitudeM: 3000, speedMs: 120 }, scenarioRng(3));
    w = arr.world;
    expect(cmdSpeed(w, { aircraftId: arr.entity.id, speedKt: -5 }).ok).toBe(false);
    expect(cmdAltitude(w, { aircraftId: arr.entity.id, altitudeFtMsl: 99999 }).ok).toBe(false);
    expect(cmdHeading(w, { aircraftId: "nope", headingDeg: 1 }).ok).toBe(false);
  });

  it("takeoff only on active pattern runway; TRAIL_BLOCKED when occupied", () => {
    let w = newWorld(ap);
    const dep = spawnDeparture(w, { standId: "STAND-01", typeIndex: 0 }, scenarioRng(4));
    w = dep.world;
    // RWY-MAIN is in both patterns -> allowed when clear
    const res = cmdTakeoff(w, { aircraftId: dep.entity.id, runwayId: "RWY-MAIN" });
    expect(res.ok).toBe(true);
    if (res.ok) w = res.world;
    // force occupancy
    const rolling = { ...dep.entity, phase: "TAKEOFF_ROLL" as const };
    const m = new Map(w.entities);
    m.set(rolling.id, rolling);
    w = { ...w, entities: m };
    const dep2 = spawnDeparture(w, { standId: "STAND-02", typeIndex: 0 }, scenarioRng(5));
    w = dep2.world;
    const blocked = cmdTakeoff(w, { aircraftId: dep2.entity.id, runwayId: "RWY-MAIN" });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.code).toBe("TRAIL_BLOCKED");
  });

  it("pattern switch command updates active pattern (RUNWAY_SPEC / pattern-switch scenario)", () => {
    const w = newWorld(ap);
    const res = cmdSetPattern(w, "P-18");
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.world.activePatternId).toBe("P-18");
    expect(cmdSetPattern(w, "P-99").ok).toBe(false);
  });

  it("landing command assigns runway on active pattern", () => {
    let w = newWorld(ap);
    const arr = spawnArrival(w, { iafId: "NISHI", typeIndex: 0, inboundHeadingDeg: 90, altitudeM: 3000, speedMs: 120 }, scenarioRng(6));
    w = arr.world;
    const res = cmdLand(w, { aircraftId: arr.entity.id, runwayId: "RWY-MAIN" });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const e = res.world.entities.get(arr.entity.id);
      expect(e?.kind).toBe("arrival");
      if (e?.kind === "arrival") expect(e.assignedRunwayId).toBe("RWY-MAIN");
    }
  });
});

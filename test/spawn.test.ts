import { describe, expect, it } from "vitest";

import { createClock } from "../src/core/clock/index.js";
import { loadAirportFile } from "../src/core/sim/spawn.js";
import { scenarioRng, spawnArrival, spawnDeparture } from "../src/core/sim/spawn.js";
import { stepWorld } from "../src/core/sim/step.js";
import { createWorld } from "../src/core/sim/world.js";

const ap = loadAirportFile("data/airports/fake-demo.json");

describe("spawn wiring (SCENARIO_SPEC)", () => {
  it("departure spawns at stand with a frozen valid taxi route to a runway entry", () => {
    let w = createWorld(ap);
    const rng = scenarioRng(42);
    const r = spawnDeparture(w, { standId: "STAND-01", typeIndex: 0 }, rng);
    w = r.world;
    expect(r.entity.phase).toBe("TAXI_OUT");
    const route = r.entity.groundRoute ?? [];
    expect(route[0]).toBe("STAND-01");
    const last = ap.nodeById.get(route[route.length - 1] ?? "");
    expect(last?.type).toBe("runway-entry");
    // callsign deterministic per seed
    expect(r.entity.callsign).toMatch(/^(SKY|AIR|JAM|FAKE)\d{3}$/);
  });

  it("same seed produces identical entities (determinism)", () => {
    const a = spawnDeparture(createWorld(ap), { standId: "STAND-02", typeIndex: 1 }, scenarioRng(7)).entity;
    const b = spawnDeparture(createWorld(ap), { standId: "STAND-02", typeIndex: 1 }, scenarioRng(7)).entity;
    expect(a.callsign).toBe(b.callsign);
    expect(JSON.stringify(a.groundRoute)).toBe(JSON.stringify(b.groundRoute));
  });

  it("arrival spawns at IAF flying toward field and integrates without crash", () => {
    let w = createWorld(ap);
    const rng = scenarioRng(1);
    const r = spawnArrival(w, { iafId: "NISHI", typeIndex: 0, inboundHeadingDeg: 90, altitudeM: 3000, speedMs: 120 }, rng);
    w = r.world;
    const clock = createClock(1);
    for (let t = 0; t < 600; t++) {
      clock.advance(0.1);
      w = stepWorld(w).world;
    }
    const a = w.entities.get(r.entity.id);
    expect(a?.air).toBeDefined();
    // flew toward field (west of field -> east progress)
    expect((a?.air?.eastingM ?? -99999)).toBeGreaterThan(-24000);
  });

  it("departure reaches hold-short and stops without takeoff clearance", () => {
    let w = createWorld(ap);
    const r = spawnDeparture(w, { standId: "STAND-01", typeIndex: 0 }, scenarioRng(3));
    w = r.world;
    const clock = createClock(1);
    let stoppedAt = -1;
    for (let t = 0; t < 20000 && stoppedAt < 0; t++) {
      clock.advance(0.1);
      const sr = stepWorld(w);
      w = sr.world;
      if (sr.events.some((e) => e.kind === "STOPPED" && e.entityId === r.entity.id)) stoppedAt = t;
    }
    expect(stoppedAt).toBeGreaterThan(0);
    const dep = w.entities.get(r.entity.id);
    const geom = dep?.groundGeom;
    const total = geom?.cumM[geom.cumM.length - 1] ?? 0;
    // stopped at the route end (the runway entry, behind hold-short semantics in MVP)
    expect((dep?.ground?.pathDistanceM ?? 0)).toBeCloseTo(total, 0);
  });
});

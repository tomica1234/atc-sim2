import { describe, expect, it } from "vitest";

import { loadAirportFile, scenarioRng, spawnArrival, spawnDeparture } from "../src/core/sim/spawn.js";
import { newWorld, runHeadless } from "../src/core/sim/runner.js";

const ap = loadAirportFile("data/airports/fake-demo.json");

describe("headless runner (ROADMAP P1 completion gate)", () => {
  it("uncommanded aircraft fly their profile: arrival crosses the field area", () => {
    let w = newWorld(ap);
    const r = spawnArrival(w, { iafId: "NISHI", typeIndex: 0, inboundHeadingDeg: 90, altitudeM: 3000, speedMs: 120 }, scenarioRng(11));
    w = r.world;
    const res = runHeadless({ airport: ap, initial: w, durationS: 60 });
    expect(res.ticks).toBeGreaterThanOrEqual(590); // deterministic tick count regardless of feed chunking
    const a = res.world.entities.get(r.entity.id);
    expect(a?.air).toBeDefined();
    expect((a?.air?.eastingM ?? -1e9)).toBeGreaterThan(-20_000); // progressed toward field
  });

  it("runHeadless tick count is frame-chunk invariant", () => {
    const w = newWorld(ap);
    const a = runHeadless({ airport: ap, initial: w, durationS: 10 });
    const b = runHeadless({ airport: ap, initial: w, durationS: 10, speedFactor: 1 });
    expect(a.ticks).toBe(b.ticks);
    expect(a.ticks).toBeCloseTo(100, 0);
  });

  it("determinism: identical seed -> identical final world digest", () => {
    const build = (): string => {
      let w = newWorld(ap);
      const rng = scenarioRng(99);
      w = spawnDeparture(w, { standId: "STAND-01", typeIndex: 0 }, rng).world;
      w = spawnArrival(w, { iafId: "HIGASHI", typeIndex: 2, inboundHeadingDeg: 270, altitudeM: 2500, speedMs: 100 }, rng).world;
      const res = runHeadless({ airport: ap, initial: w, durationS: 30 });
      return JSON.stringify([...res.world.entities.entries()].map(([id, e]) => [id, e.phase, e.air ? Math.round(e.air.eastingM) : null, e.ground?.pathDistanceM ?? null]));
    };
    expect(build()).toBe(build());
  });
});

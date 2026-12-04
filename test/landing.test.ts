import { describe, expect, it } from "vitest";

import { loadAirportFile, scenarioRng, spawnArrival } from "../src/core/sim/spawn.js";
import { newWorld, runHeadless } from "../src/core/sim/runner.js";

const ap = loadAirportFile("data/airports/fake-demo.json");

describe("arrival landing flow (FLIGHT_MODEL F5/F6)", () => {
  it("IAF inbound on final course captures GS, lands on RWY-MAIN at the pattern end", () => {
    let w = newWorld(ap);
    // pattern P-36: designatorEndB "36" -> threshold endB (north), aircraft approaches from south flying north.
    // Approach path: south of field, heading 0 (north). Spawn at a fix-like point on the extended centerline.
    const rng = scenarioRng(5);
    const r = spawnArrival(w, { iafId: "NISHI", typeIndex: 0, inboundHeadingDeg: 90, altitudeM: 1200, speedMs: 90 }, rng);
    w = r.world;

    // steer it manually onto the extended centerline south of endB via clearance heading/altitude
    const ent = { ...r.entity, air: { ...r.entity.air!, eastingM: 0, northingM: -6000, altitudeM: 12.2 + 7200 * Math.tan((3 * Math.PI) / 180), headingDeg: 0 } };
    w = (() => { const m = new Map(w.entities); m.set(ent.id, ent); return { ...w, entities: m }; })();

    let landedRunway: string | null = null;
    for (let t = 0; t < 12000 && !landedRunway; t++) {
      const sr = runHeadless({ airport: ap, initial: w, durationS: 0.5 });
      w = sr.world;
      const l = sr.events.find((e) => e.kind === "LANDED");
      if (l && l.kind === "LANDED") landedRunway = l.runwayId;
    }
    expect(landedRunway).toBe("RWY-MAIN");
    const a = w.entities.get(r.entity.id);
    expect(a?.phase).toBe("TAXI_IN"); // rollout on runway
    expect(a?.ground).not.toBeNull();
  });

  it("runway rollout decelerates and stops (no reverse, bounded)", () => {
    let w = newWorld(ap);
    const rng = scenarioRng(5);
    const r = spawnArrival(w, { iafId: "NISHI", typeIndex: 0, inboundHeadingDeg: 90, altitudeM: 1200, speedMs: 90 }, rng);
    const ent = { ...r.entity, air: { ...r.entity.air!, eastingM: 0, northingM: -6000, altitudeM: 12.2 + 7200 * Math.tan((3 * Math.PI) / 180), headingDeg: 0 } };
    const m = new Map(r.world.entities);
    m.set(ent.id, ent);
    w = { ...r.world, entities: m };
    const res = runHeadless({ airport: ap, initial: w, durationS: 120 });
    const a = res.world.entities.get(r.entity.id);
    expect(a?.ground?.speedMs).toBe(0); // stopped within the rollout window
    if (a?.kind === "arrival" && a.groundGeom) {
      const total = a.groundGeom.cumM[a.groundGeom.cumM.length - 1] ?? 0;
      expect((a.ground?.pathDistanceM ?? 0)).toBeLessThanOrEqual(total + 0.5); // never past runway end
    }
  });

  it("full arrival flow: land -> rollout -> taxi to a stand -> PARKED (ROADMAP P3 gate)", () => {
    let w = newWorld(ap);
    const r = spawnArrival(w, { iafId: "NISHI", typeIndex: 0, inboundHeadingDeg: 90, altitudeM: 1200, speedMs: 90 }, scenarioRng(5));
    const ent = { ...r.entity, air: { ...r.entity.air!, eastingM: 0, northingM: -6000, altitudeM: 12.2 + 7200 * Math.tan((3 * Math.PI) / 180), headingDeg: 0 } };
    const m = new Map(r.world.entities);
    m.set(ent.id, ent);
    w = { ...r.world, entities: m };
    let parkedAt = -1;
    for (let t = 0; t < 60_000 && parkedAt < 0; t++) {
      const sr = runHeadless({ airport: ap, initial: w, durationS: 0.5 });
      w = sr.world;
      if (sr.events.some((e) => e.kind === "PARKED")) parkedAt = t;
    }
    expect(parkedAt).toBeGreaterThan(0);
    const a = w.entities.get(r.entity.id);
    expect(a?.phase).toBe("PARKED");
    // taxi route must end at a real stand node
    const lastNode = a?.groundRoute?.[a.groundRoute.length - 1];
    expect(ap.nodeById.get(lastNode ?? "")?.type).toBe("stand");
  });

  it("no uncommanded go-around: arrival stays on profile without clearances (T-FM boundary later)", () => {
    let w = newWorld(ap);
    const r = spawnArrival(w, { iafId: "NISHI", typeIndex: 0, inboundHeadingDeg: 90, altitudeM: 1200, speedMs: 90 }, scenarioRng(5));
    const ent = { ...r.entity, air: { ...r.entity.air!, eastingM: 300, northingM: -6000, altitudeM: 12.2 + 7200 * Math.tan((3 * Math.PI) / 180), headingDeg: 0 } };
    const m = new Map(r.world.entities);
    m.set(ent.id, ent);
    w = { ...r.world, entities: m };
    const res = runHeadless({ airport: ap, initial: w, durationS: 120 });
    // lateral offset 300m: alignment within 15deg at 10NM => still lands (bounded capture)
    expect(res.events.some((e) => e.kind === "LANDED")).toBe(true);
  });
});

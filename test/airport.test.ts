import { describe, expect, it } from "vitest";

import { loadAirport } from "../src/core/data/airport.js";

// Minimal fixture exercising the FAKE-DEMO layout contract (AIRPORT_DATA_SPEC D6).
type Mutable = Record<string, unknown>;
function fixture(): Mutable {
  return {
    schemaVersion: 1,
    icao: "XXXX",
    iata: null,
    name: { ja: "テスト空港", en: "Test Airport" },
    referencePoint: { latDeg: 34.786, lonDeg: 135.439 },
    elevationM: 12,
    magneticDeclinationDeg: 0, // fixture geometry is exactly true N-S; declination checked by dedicated tests
    callsigns: { tower: "Test Tower", ground: "Test Ground", approach: "Test Approach" },
    runways: [
      {
        id: "RWY-MAIN",
        // designator 18/36 with declination -7: true bearings must be ~177/~357
        designatorEndA: "18",
        designatorEndB: "36",
        endA: { eastingM: 0, northingM: -1200 },
        endB: { eastingM: 0, northingM: 1200 },
        lengthM: 2400,
        widthM: 45,
        glideslopeAngleDeg: 3.0,
        ils: { locFreqKhz: 110.3, gsFreqMhz: 334.0 },
      },
    ],
    nodes: [
      { id: "STAND-01", type: "stand", eastingM: -200, northingM: -400 },
      { id: "A1", type: "junction", eastingM: -150, northingM: -300 },
      { id: "A2", type: "junction", eastingM: -150, northingM: 300 },
      { id: "HS-36", type: "hold-short", eastingM: -30, northingM: 1150, holdShortOfRunway: "RWY-MAIN" },
      { id: "RE-36", type: "runway-entry", eastingM: 0, northingM: 1200, holdShortOfRunway: "RWY-MAIN" },
      { id: "HS-18", type: "hold-short", eastingM: -30, northingM: -1150, holdShortOfRunway: "RWY-MAIN" },
      { id: "RE-18", type: "runway-entry", eastingM: 0, northingM: -1200, holdShortOfRunway: "RWY-MAIN" },
    ],
    edges: [
      { id: "E-S1A1", from: "STAND-01", to: "A1", name: "APRON", widthM: 25, speedLimitKt: 15 },
      { id: "E-A1A2", from: "A1", to: "A2", name: "A", widthM: 45, speedLimitKt: 25 },
      { id: "E-A2HS36", from: "A2", to: "HS-36", name: "A2", widthM: 45, speedLimitKt: 20 },
      { id: "E-HS36RE36", from: "HS-36", to: "RE-36", name: "A2", widthM: 45, speedLimitKt: 20, requiresCrossingOf: "RWY-MAIN" },
      { id: "E-A1HS18", from: "A1", to: "HS-18", name: "A1", widthM: 45, speedLimitKt: 20 },
      { id: "E-HS18RE18", from: "HS-18", to: "RE-18", name: "A1", widthM: 45, speedLimitKt: 20, requiresCrossingOf: "RWY-MAIN" },
    ],
    stands: [
      { id: "STAND-01", name: "Ramp 1", eastingM: -200, northingM: -400, headingDegTrue: 0, maxSizeCode: "C" },
    ],
    waypoints: [{ id: "NISHI", type: "IAF", eastingM: -20000, northingM: 5000 }],
    procedures: { sids: [], stars: [] },
    approaches: [
      { id: "ILS-36", type: "ils", runwayId: "RWY-MAIN", iafId: "NISHI" },
      { id: "VIS-18", type: "visual", runwayId: "RWY-MAIN" },
    ],
    runwayPatterns: [
      { id: "P-36", runwaysInUse: ["RWY-MAIN"], landingEndByRunway: { "RWY-MAIN": "36" } },
      { id: "P-18", runwaysInUse: ["RWY-MAIN"], landingEndByRunway: { "RWY-MAIN": "18" } },
    ],
    defaultPattern: "P-36",
    airspace: { boundaryPolyM: [{ eastingM: -25000, northingM: -25000 }, { eastingM: 25000, northingM: -25000 }, { eastingM: 25000, northingM: 25000 }, { eastingM: -25000, northingM: 25000 }] },
    source: { runways: "game-simplified", taxiway: "game-simplified" },
  };
}

describe("airport loader (T-AD-*)", () => {
  it("accepts a valid fixture and builds adjacency + bearings", () => {
    const ap = loadAirport(fixture());
    const adj = ap.adjacency.get("STAND-01");
    expect(adj).toBeDefined();
    expect(adj?.length).toBe(1);
    // geometry: endA is south of endB -> bearing B->A = 180; designator "18" with -7 declination
    // gives true 173 — within the 5° tolerance.
    const bearings = ap.runwayTrueBearings.get("RWY-MAIN");
    expect(bearings).toBeDefined();
    expect(Math.abs((bearings?.endBtoA ?? NaN) - 180)).toBeLessThan(0.001);
  });

  it("accepts magnetic designators when declination explains the offset", () => {
    const f = fixture() as Mutable & { runways: Mutable[]; edges: Mutable[] };
    f.magneticDeclinationDeg = -7; // true = mag + decl -> "18" => true 173.
    // Bearing from endB toward endA must be 173: place endA at bearing 173 from center, endB opposite.
    const th = (173 * Math.PI) / 180;
    const rwy = f.runways[0];
    if (rwy) {
      rwy.endA = { eastingM: Math.sin(th) * 1200, northingM: Math.cos(th) * 1200 };
      rwy.endB = { eastingM: -Math.sin(th) * 1200, northingM: -Math.cos(th) * 1200 };
    }
    expect(() => loadAirport(f)).not.toThrow();
  });

  it("T-AD-2: rejects designator/geometry mismatch", () => {
    const f = fixture() as Mutable & { runways: Mutable[]; edges: Mutable[] };
    (f.runways[0] as { endB: unknown }).endB = { eastingM: 1200, northingM: 0 }; // now east-west
    expect(() => loadAirport(f)).toThrow(/designator bearing/);
  });

  it("T-AD-3: rejects stand that cannot reach a runway entry", () => {
    const f = fixture() as Mutable & { runways: Mutable[]; edges: Mutable[] };
    (f.edges as unknown[]).splice(1, 1); // remove A1-A2 connector; RE-36 side unreachable from STAND-01? still RE-18 reachable — so also cut HS18 leg
    (f.edges as unknown[]).splice(3, 1);
    expect(() => loadAirport(f)).toThrow(/cannot reach runway/);
  });

  it("rejects edges referencing unknown nodes", () => {
    const f = fixture() as Mutable & { runways: Mutable[]; edges: Mutable[] };
    f.edges.push({ id: "E-BAD", from: "A1", to: "NOPE", name: "X", widthM: 20, speedLimitKt: 15 });
    expect(() => loadAirport(f)).toThrow(/unknown to node NOPE/);
  });

  it("rejects unknown pattern / approach refs", () => {
    const f = fixture() as Mutable & { runways: Mutable[]; edges: Mutable[] };
    f.defaultPattern = "P-99";
    expect(() => loadAirport(f)).toThrow(/defaultPattern P-99 not defined/);
  });

  it("rejects missing source tags (no silent defaults)", () => {
    const f = fixture() as Mutable & { runways: Mutable[]; edges: Mutable[] };
    delete (f as Record<string, unknown>).source;
    expect(() => loadAirport(f)).toThrow();
  });
});

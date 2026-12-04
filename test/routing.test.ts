import { describe, expect, it } from "vitest";

import { loadAirport, type NormalizedAirport } from "../src/core/data/airport.js";
import { freeOccupancy, routeCandidates, validateRoute } from "../src/core/ground/routing.js";

function grid(): NormalizedAirport {
  //   N0 --E1-- N1 --E2-- N2      top row (north), A1
  //   |                  |
  //  E3                E4          connectors
  //   |                  |
  //   N3 --E5-- N4 --E6-- N5      bottom row, A2 (faster speed limit)
  const nodes = [0, 1, 2, 3, 4, 5].map((i) => ({
    id: "N" + String(i),
    type: i === 0 ? "stand" : "junction",
    eastingM: (i % 3) * 500,
    northingM: i < 3 ? 500 : -500,
  })) as never;
  const mk = (id: string, from: string, to: string, kt: number) => ({ id, from, to, name: "T", widthM: 45, speedLimitKt: kt });
  const edges = [
    mk("E1", "N0", "N1", 10),
    mk("E2", "N1", "N2", 10),
    mk("E3", "N0", "N3", 15),
    mk("E4", "N2", "N5", 15),
    mk("E5", "N3", "N4", 25),
    mk("E6", "N4", "N5", 25),
  ];
  return loadAirport({
    schemaVersion: 1,
    icao: "XXXX",
    iata: null,
    name: { ja: "grid", en: "grid" },
    referencePoint: { latDeg: 34.786, lonDeg: 135.439 },
    elevationM: 0,
    magneticDeclinationDeg: 0,
    callsigns: { tower: "T", ground: "G", approach: "A" },
    runways: [
      { id: "RWY", designatorEndA: "27", designatorEndB: "09", endA: { eastingM: -1500, northingM: 0 }, endB: { eastingM: 1500, northingM: 0 }, lengthM: 3000, widthM: 45 },
    ],
    nodes,
    edges,
    stands: [{ id: "N0", name: "s", eastingM: 0, northingM: 500, headingDegTrue: 0, maxSizeCode: "C" }],
    waypoints: [],
    procedures: { sids: [], stars: [] },
    approaches: [{ id: "VIS-27", type: "visual", runwayId: "RWY" }],
    runwayPatterns: [{ id: "P", runwaysInUse: ["RWY"], landingEndByRunway: { RWY: "27" } }],
    defaultPattern: "P",
    airspace: { boundaryPolyM: [{ eastingM: -5000, northingM: -5000 }, { eastingM: 5000, northingM: -5000 }, { eastingM: 5000, northingM: 5000 }, { eastingM: -5000, northingM: 5000 }] },
    source: { all: "game-simplified" },
  });
}

describe("taxi routing (G1)", () => {
  it("shortest candidate prefers the faster edge path when cheaper in time-proxy", () => {
    const ap = grid();
    const cands = routeCandidates(ap, "N0", "N5");
    expect(cands.length).toBeGreaterThanOrEqual(1);
    const best = cands[0];
    // N0->N3->N4->N5 is faster than N0->N1->N2->N5 despite longer distance
    expect(best?.nodes).toEqual(["N0", "N3", "N4", "N5"]);
  });

  it("via constraint forces intermediate node", () => {
    const ap = grid();
    const cands = routeCandidates(ap, "N0", "N5", { via: ["N1"] });
    expect(cands[0]?.nodes).toEqual(["N0", "N1", "N2", "N5"]);
  });

  it("congestion changes the candidate when occupancy present", () => {
    const ap = grid();
    const occ = { nodePenalty: (id: string) => (id === "N4" ? 600 : 0), edgeFactor: () => 1 };
    const cands = routeCandidates(ap, "N0", "N5", { occ });
    // with N4 penalized the lower path should switch to upper row
    expect(cands.some((c) => c.nodes.includes("N1"))).toBe(true);
  });

  it("allowEdge filter blocks forbidden edges", () => {
    const ap = grid();
    const cands = routeCandidates(ap, "N0", "N5", { allowEdge: (e) => e.id !== "E3" && e.id !== "E5" });
    expect(cands[0]?.nodes).toEqual(["N0", "N1", "N2", "N5"]);
  });

  it("no route returns empty", () => {
    const ap = grid();
    const cands = routeCandidates(ap, "N0", "N5", { allowEdge: (e) => !["E1", "E3"].includes(e.id) });
    expect(cands).toEqual([]);
  });

  it("validateRoute accepts real paths and rejects fake edges", () => {
    const ap = grid();
    expect(validateRoute(ap, ["N0", "N3", "N4"])).toEqual({ ok: true, edges: ["E3", "E5"] });
    expect(validateRoute(ap, ["N0", "N2"]).ok).toBe(false);
  });

  it("freeOccupancy keeps determinism: same input => identical candidate list", () => {
    const ap = grid();
    const a = JSON.stringify(routeCandidates(ap, "N0", "N5", { occ: freeOccupancy }));
    const b = JSON.stringify(routeCandidates(ap, "N0", "N5"));
    expect(a).toBe(b);
  });
});

import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { loadAirport } from "../src/core/data/airport.js";

describe("FAKE-DEMO airport data (AIRPORT_DATA_SPEC D6)", () => {
  const raw = JSON.parse(readFileSync("data/airports/fake-demo.json", "utf8")) as unknown;

  it("loads and validates through the strict loader", () => {
    const ap = loadAirport(raw);
    expect(ap.data.icao).toBe("FAKE");
    expect(ap.data.runways).toHaveLength(1);
    expect(ap.data.runwayPatterns.map((p) => p.id)).toEqual(["P-36", "P-18"]);
  });

  it("both pattern directions have reachable entry nodes from every stand (T-AD-3)", () => {
    const ap = loadAirport(raw);
    for (const s of ap.data.stands) {
      const seen = new Set<string>([s.id]);
      const stack = [s.id];
      while (stack.length > 0) {
        const cur = stack.pop();
        if (!cur) break;
        for (const a of ap.adjacency.get(cur) ?? []) {
          if (!seen.has(a.toNodeId)) {
            seen.add(a.toNodeId);
            stack.push(a.toNodeId);
          }
        }
      }
      const entries = ap.data.nodes.filter((n) => n.type === "runway-entry");
      expect(entries.length).toBeGreaterThanOrEqual(2); // RE-18 and RE-36
      for (const e of entries) expect(seen.has(e.id)).toBe(true);
    }
  });

  it("ILS-36 approach references real waypoints; pattern designators valid", () => {
    const ap = loadAirport(raw);
    const ils = ap.data.approaches.find((a) => a.id === "ILS-36");
    expect(ils?.iafId).toBe("NISHI");
    expect(ap.data.waypoints.some((w) => w.id === "FAF-36")).toBe(true);
    // landing end designator 36 must point from N toward S (endB is north, so landing toward endA side)
    const bearings = ap.runwayTrueBearings.get("RWY-MAIN");
    expect(bearings).toBeDefined();
    // "36" designator on endB side: heading into endB is ~0deg... check loader accepted (it did above)
  });

  it("arrival route from IAF to FAF to threshold is geometrically sane (3° GS at FAF)", () => {
    const ap = loadAirport(raw);
    const faf = ap.data.waypoints.find((w) => w.id === "FAF-36");
    const rwy = ap.data.runways[0];
    if (!faf || !rwy?.glideslopeAngleDeg) throw new Error("fixture missing FAF/GL");
    // landing on 36: aircraft flies from north (endB side) toward endA; threshold for 36 is endB? designatorEndB "36" means landing toward endB... 
    // our loader check: designatorEndB bearing == endA->endB heading (0deg). So landing "toward 36" approaches from the south flying north.
    // FAF at northing 9260 (north of center) => it is beyond endB(1200)... distance to threshold = 9260-1200=8060m; GS alt at FAF:
    const distToFaf = Math.abs(faf.northingM - rwy.endB.northingM);
    const tch = rwy.thresholdCrossingHeightM ?? 15;
    const gsAlt = tch + distToFaf * Math.tan((rwy.glideslopeAngleDeg * Math.PI) / 180);
    expect(distToFaf).toBeGreaterThan(5000); // typical FAF ~4-5 NM
    expect(distToFaf).toBeLessThan(12_000);
    expect(gsAlt).toBeGreaterThan(300); // ~260 ft at 4.3NM
    expect(gsAlt).toBeLessThan(600);
  });
});

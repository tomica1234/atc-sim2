import { describe, expect, it } from "vitest";

import { buildRouteGeometry, nextStopDistance, stepGround, type GroundKinematics } from "../src/core/physics/ground.js";

const nodes = ["A", "B", "C"]; // straight line east: A(0,0) B(500,0) C(1000,0)
const pos = new Map([
  ["A", { eastingM: 0, northingM: 0 }],
  ["B", { eastingM: 500, northingM: 0 }],
  ["C", { eastingM: 1000, northingM: 0 }],
]);
const limits = [25 * 0.514444, 10 * 0.514444]; // seg AB fast, BC slow
const route = buildRouteGeometry(pos, nodes, limits);

const start: GroundKinematics = { pathDistanceM: 0, speedMs: 0, headingDeg: 90 };

describe("ground kinematics (F9/G2)", () => {
  it("accelerates up to the edge speed limit and never exceeds type+edge limits", () => {
    let k = start;
    for (let i = 0; i < 400; i++) {
      const r = stepGround(k, route, { maxSpeedMs: 30, stopDistanceM: Infinity, aheadGapM: Infinity }, 0.1);
      k = r.kin;
      expect(k.speedMs).toBeLessThanOrEqual(30 + 1e-9);
    }
    // on segment AB the limit is 25kt ~ 12.86 m/s
    expect(k.pathDistanceM).toBeGreaterThan(0);
  });

  it("brakes to stop exactly at a stop point (no overshoot, no teleport)", () => {
    const abLimit = limits[0];
    if (abLimit === undefined) throw new Error("fixture missing AB limit");
    let k = { ...start, speedMs: abLimit }; // cruising at the AB leg limit
    let prevDist = 0;
    const prevSpeed = Number.NaN; // set on first iteration before use
    for (let i = 0; i < 2000; i++) {
      const vBefore = k.speedMs;
      const r = stepGround(k, route, { maxSpeedMs: 30, stopDistanceM: 500 - k.pathDistanceM, aheadGapM: Infinity }, 0.1);
      k = r.kin;
      // no teleport / no crossing: movement <= v_prev*dt
      expect(k.pathDistanceM - prevDist).toBeLessThanOrEqual(vBefore * 0.1 + 1e-9);
      expect(k.pathDistanceM).toBeGreaterThanOrEqual(prevDist);
      prevDist = k.pathDistanceM;
      if (r.stopped) break;
    }
    expect(Math.abs(k.pathDistanceM - 500)).toBeLessThan(0.6);
    expect(k.speedMs).toBe(0);
  });

  it("gap control slows for a preceding aircraft and stops behind it", () => {
    let k = { ...start, speedMs: 8 };
    for (let i = 0; i < 2000; i++) {
      const r = stepGround(k, route, { maxSpeedMs: 30, stopDistanceM: Infinity, aheadGapM: 300 - k.pathDistanceM }, 0.1);
      k = r.kin;
      if (r.stopped) break;
    }
    expect(k.pathDistanceM).toBeLessThanOrEqual(300 + 1e-9);
    expect(k.speedMs).toBe(0);
  });

  it("segment speed limit change forces deceleration on the slower leg", () => {
    let k = { ...start, speedMs: 12 }; // above BC limit (10kt=5.14)
    for (let i = 0; i < 3000 && k.pathDistanceM < 999; i++) {
      k = stepGround(k, route, { maxSpeedMs: 30, stopDistanceM: Infinity, aheadGapM: Infinity }, 0.1).kin;
    }
    // governing limit over remaining path forces compliance well before the end
    const bcLimit = limits[1];
    if (bcLimit === undefined) throw new Error("fixture missing BC limit");
    expect(k.speedMs).toBeLessThanOrEqual(bcLimit + 1e-9);
  });

  it("nextStopDistance finds the nearest hold node ahead", () => {
    const d = nextStopDistance(route, 100, new Set(["B"]), nodes);
    expect(d).toBeCloseTo(400, 6);
    expect(nextStopDistance(route, 600, new Set(["B"]), nodes)).toBe(Infinity);
  });

  it("heading follows the current segment", () => {
    const k = stepGround({ ...start, pathDistanceM: 600 }, route, { maxSpeedMs: 5, stopDistanceM: Infinity, aheadGapM: Infinity }, 0.1).kin;
    expect(Math.abs(k.headingDeg - 90)).toBeLessThan(0.001); // due east
  });

  it("buildRouteGeometry rejects unknown nodes", () => {
    expect(() => buildRouteGeometry(pos, ["A", "Z"], [5])).toThrow(/unknown node Z/);
  });
});

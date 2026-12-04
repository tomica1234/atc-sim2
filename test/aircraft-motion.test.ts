import { describe, expect, it } from "vitest";

import { TICK_S } from "../src/core/clock/index.js";
import { requiredDecelDistance, stepAir, type AircraftKinematics, type AirPerformance } from "../src/core/physics/aircraft.js";
import type { BankDeg, RateDegPerSec } from "../src/core/units/index.js";

const perf: AirPerformance = {
  limits: { maxBankDeg: 25 as BankDeg, maxRateDps: 3 as RateDegPerSec, minTurnRadiusM: 2000 },
  accelMs2: 1.5,
  decelMs2: 2.5,
  rocMaxMs: 12, // ~2400 fpm
  rodMaxMs: 10,
};

const kin = (over: Partial<AircraftKinematics> = {}): AircraftKinematics => ({
  eastingM: 0,
  northingM: 0,
  altitudeM: 3000,
  headingDeg: 0,
  speedMs: 120,
  vsMs: 0,
  bankDeg: 0,
  pitchDeg: 0,
  ...over,
});

describe("air kinematics (FLIGHT_MODEL F1-F5)", () => {
  it("T-D4 continuity: per-tick position/heading/speed deltas stay within bounds", () => {
    let k = kin();
    const targets = { headingDeg: 90, speedMs: 200, altitudeM: 6000 };
    for (let i = 0; i < 3000; i++) {
      const before = { ...k };
      k = stepAir(k, targets, perf, TICK_S).kin;
      const dPos = Math.hypot(k.eastingM - before.eastingM, k.northingM - before.northingM);
      expect(dPos).toBeLessThanOrEqual(Math.max(before.speedMs, k.speedMs) * TICK_S + 1e-6);
      let dh = Math.abs(k.headingDeg - before.headingDeg) % 360;
      if (dh > 180) dh = 360 - dh;
      expect(dh).toBeLessThanOrEqual(3 * TICK_S + 1e-9);
      expect(Math.abs(k.speedMs - before.speedMs)).toBeLessThanOrEqual(perf.accelMs2 * TICK_S + 1e-9);
    }
    // converged
    expect(Math.abs(k.headingDeg - 90)).toBeLessThan(0.5);
    expect(Math.abs(k.speedMs - 200)).toBeLessThan(0.01);
    expect(Math.abs(k.altitudeM - 6000)).toBeLessThan(1);
  });

  it("velocity vector always matches heading (no sideslip teleport)", () => {
    let k = kin({ headingDeg: 45 });
    for (let i = 0; i < 100; i++) {
      const before = { ...k };
      k = stepAir(k, {}, perf, TICK_S).kin;
      const dx = k.eastingM - before.eastingM;
      const dy = k.northingM - before.northingM;
      const movedHdg = (Math.atan2(dx, dy) * 180) / Math.PI;
      const diff = Math.abs(((movedHdg - before.headingDeg + 540) % 360) - 180);
      expect(diff).toBeLessThan(0.5);
    }
  });

  it("glideslope capture holds the 3° slope through intercept", () => {
    const gs = { thresholdEastingM: 0, thresholdNorthingM: 0, thresholdAltitudeM: 15, angleDeg: 3.0 };
    // start on the slope north of the threshold, inbound southbound (heading 180).
    const tan3 = Math.tan((3 * Math.PI) / 180);
    let k = kin({ northingM: 25_000, altitudeM: 15 + 25_000 * tan3, headingDeg: 180, speedMs: 70 });
    let maxDeviation = 0;
    for (let i = 0; i < 4000 && k.northingM > 200; i++) {
      k = stepAir(k, { glideslope: gs }, perf, TICK_S).kin;
      const targetAlt = gs.thresholdAltitudeM + Math.hypot(k.eastingM, k.northingM) * Math.tan((3 * Math.PI) / 180);
      // measure steady-state tracking after the capture transient (first 2 km)
      if (k.northingM < 23_000) maxDeviation = Math.max(maxDeviation, Math.abs(k.altitudeM - targetAlt));
    }
    expect(maxDeviation).toBeLessThan(60); // stays on the slope through the approach
    // loop exits when north < 200: altitude must sit at TCH, not touch down early (F5 phase gate)
    expect(k.northingM).toBeLessThanOrEqual(200);
    expect(Math.abs(k.altitudeM - gs.thresholdAltitudeM)).toBeLessThan(30);
  });

  it("altitude acquisition never overshoots more than 50 ft", () => {
    let k = kin({ altitudeM: 1000 });
    let worstOver = 0;
    for (let i = 0; i < 3000; i++) {
      const r = stepAir(k, { altitudeM: 5000 }, perf, TICK_S);
      k = r.kin;
      worstOver = Math.max(worstOver, k.altitudeM - 5000);
      if (r.altReached) break;
    }
    expect(worstOver).toBeLessThan(16); // 50 ft in meters
  });

  it("requiredDecelDistance matches kinematics", () => {
    const d = requiredDecelDistance(77, 51, 3);
    expect(d).toBeCloseTo((77 * 77 - 51 * 51) / (2 * 3), 6);
  });

  it("attitude bank/pitch are computed by the engine, not the renderer (F10)", () => {
    const k = stepAir(kin({ headingDeg: 0 }), { headingDeg: 90 }, perf, TICK_S).kin;
    expect(Math.abs(k.bankDeg)).toBeGreaterThan(1); // turning => bank set by physics
    expect(Math.abs(k.bankDeg)).toBeLessThanOrEqual(25);
  });
});

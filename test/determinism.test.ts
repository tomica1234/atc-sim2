import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { createClock, TICK_S } from "../src/core/clock/index.js";
import { createRng } from "../src/core/math/index.js";
import {
  bankForRate,
  maxRateAtSpeed,
  stepHeading,
  speedChangeDistance,
  turnRadius,
  turnRateForBank,
  type TurnLimits,
} from "../src/core/physics/index.js";
import { angDiffDeg, degToRad, normDeg360, type BankDeg, type RateDegPerSec } from "../src/core/units/index.js";

const digest = (s: string) => createHash("sha256").update(s).digest("hex");

describe("clock / fixed timestep (SIMULATION_SPEC S1)", () => {
  it("frame-rate invariance: same real time + speed => same sim time regardless of frame chunking", () => {
    // exact-millisecond chunks only (the engine contract): physics state, not
    // input quantization, must be invariant. 60Hz jitter is handled by the app
    // layer passing accumulated ms as integers.
    const a = createClock(3);
    for (let i = 0; i < 600; i++) a.advance(0.015); // 600 * 15ms real
    const b = createClock(3);
    for (let i = 0; i < 9; i++) b.advance(1.0); // same total real time, different chunking
    expect(b.simTimeMs).toBe(a.simTimeMs);
    expect(Number(a.simTimeMs)).toBe(27_000); // 9s real * 3x speed
  });

  it("speed factor scales ticks only", () => {
    const slow = createClock(1);
    for (let i = 0; i < 300; i++) slow.advance(0.1); // 30s real -> 30s sim
    const fast = createClock(10);
    for (let i = 0; i < 300; i++) fast.advance(0.1); // 30s real -> 300s sim
    expect(Number(fast.simTimeMs)).toBeCloseTo(Number(slow.simTimeMs) * 10, 0);
  });

  it("pause does not advance", () => {
    const c = createClock(0);
    for (let i = 0; i < 60; i++) c.advance(1 / 60);
    expect(c.simTimeMs).toBe(0);
  });

  it("excess real time is dropped, not silently accumulated forever", () => {
    const c = createClock(1);
    c.advance(3600); // 1h in one call
    expect(Number(c.simTimeMs)).toBeLessThanOrEqual(600 * 100);
    expect(c.droppedMs).toBeGreaterThan(0);
  });
});

describe("seeded PRNG streams (S5)", () => {
  it("same seed => identical stream", () => {
    const r1 = createRng(42);
    const r2 = createRng(42);
    const s1 = Array.from({ length: 50 }, () => r1.next("scenario.spawn"));
    const s2 = Array.from({ length: 50 }, () => r2.next("scenario.spawn"));
    expect(digest(s1.join(","))).toBe(digest(s2.join(",")));
  });
  it("streams are independent", () => {
    const r = createRng(42);
    const a = r.next("comms");
    const b = r.next("controller.ai");
    expect(a).not.toBe(b);
  });
});

describe("coordinated turn model (FLIGHT_MODEL F3)", () => {
  const limits: TurnLimits = { maxBankDeg: 25 as BankDeg, maxRateDps: 3 as RateDegPerSec, minTurnRadiusM: 400 };

  it("matches the standard formula r = v^2/(g tan phi)", () => {
    const v = ktToMsLocal(180);
    const bank = 25;
    const expected = (v * v) / (9.80665 * Math.tan(degToRad(bank)));
    expect(turnRadius(v, bank)).toBeCloseTo(expected, 3);
  });

  it("rate-one turn at 180kt needs >25° bank, so the bank limit caps the rate below 3°/s", () => {
    const v = ktToMsLocal(180);
    expect(bankForRate(v, 3)).toBeGreaterThan(25); // ICAO: 25° or 3°/s whichever smaller
    expect(maxRateAtSpeed(v, limits)).toBeLessThan(3);
  });

  it("low speeds are bounded by minTurnRadius, not by division blowup", () => {
    const v = ktToMsLocal(10);
    const rate = maxRateAtSpeed(v, limits);
    expect(rate).toBeLessThanOrEqual(limits.maxRateDps);
    expect(Number.isFinite(rate)).toBe(true);
  });

  it("heading step never exceeds the rate limit and converges (no unreachable angle)", () => {
    let hdg = 0;
    const target = 275;
    for (let i = 0; i < 2000; i++) {
      const prev = hdg;
      const r = stepHeading(hdg, target, ktToMsLocal(160), TICK_S, limits);
      // signed progress toward the target must never exceed the rate limit
      const moved = angDiffDeg(r.hdg, prev);
      expect(Math.abs(moved)).toBeLessThanOrEqual(limits.maxRateDps * TICK_S + 1e-9);
      hdg = r.hdg;
      if (!r.turning) break;
    }
    expect(Math.abs(angDiffDeg(hdg, target))).toBeLessThan(0.1);
  });

  it("overshoot guard: converges without crossing the target by more than 5°", () => {
    let hdg = 350;
    let worstOvershoot = 0;
    for (let i = 0; i < 2000; i++) {
      const r = stepHeading(hdg, 10, ktToMsLocal(250), TICK_S, limits);
      // overshoot = signed error flipped to the other side of the target
      const errNow = angDiffDeg(r.hdg, 10);
      if (errNow > 0) worstOvershoot = Math.max(worstOvershoot, errNow); // started at -10deg side
      hdg = r.hdg;
      if (!r.turning) break;
    }
    expect(Math.abs(angDiffDeg(hdg, 10))).toBeLessThan(0.1);
    expect(worstOvershoot).toBeLessThan(5); // T-FM-3: no overshoot past target beyond tolerance
  });

  it("turn rate for bank agrees with omega = g tan(phi)/v", () => {
    const v = ktToMsLocal(120);
    const expected = radToDegLocal((9.80665 * Math.tan(degToRad(20))) / v);
    expect(turnRateForBank(v, 20)).toBeCloseTo(expected, 6);
  });
});

describe("speed planning (FLIGHT_MODEL F4)", () => {
  it("deceleration distance is finite and positive", () => {
    const d = speedChangeDistance(77, 51, 2, 3); // ~150kt -> 100kt at 3 m/s^2
    expect(d).toBeGreaterThan(0);
    expect(Number.isFinite(d)).toBe(true);
  });
});

describe("unit angle helpers (COORDINATE_SYSTEM C5)", () => {
  it("normDeg360 and angDiff are consistent across the wrap", () => {
    expect(normDeg360(-90)).toBe(270);
    expect(angDiffDeg(1, 359)).toBeCloseTo(2);
    expect(angDiffDeg(359, 1)).toBeCloseTo(-2);
    expect(Math.abs(angDiffDeg(123.4, 567.8))).toBeLessThanOrEqual(180);
  });
});

// local helpers to keep units import minimal in tests
const ktToMsLocal = (kt: number): number => kt * 0.514444;
const radToDegLocal = (r: number): number => r * (180 / Math.PI);

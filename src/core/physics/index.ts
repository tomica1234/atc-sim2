/**
 * physics — motion integration and the coordinated-turn model.
 * FLIGHT_MODEL F1–F4 (air part). Pure functions of state + targets; no I/O.
 */

import {
  type MetersPerSecond,
  type Degrees,
  type BankDeg,
  type RateDegPerSec,
  G_MS2,
  degToRad,
  radToDeg,
} from "../units/index.js";
import { clamp, headingDiff, normHdg } from "../math/index.js";

export interface TurnLimits {
  maxBankDeg: BankDeg; // phase-specific (<=25 enroute/terminal)
  maxRateDps: RateDegPerSec; // <=3 deg/s
  minTurnRadiusM: number; // ground-limited minimum radius for low speeds
}

/** Coordinated turn: omega = g*tan(phi)/v, r = v^2/(g*tan phi). FLIGHT_MODEL F3. */
export function turnRateForBank(speedMs: number, bankDeg: number): number {
  if (speedMs <= 0) return 0;
  const tan = Math.tan(degToRad(clamp(bankDeg, -89, 89)));
  return (radToDeg((G_MS2 * tan) / speedMs));
}

export function bankForRate(speedMs: number, rateDps: number): number {
  if (speedMs <= 0) return 0;
  return radToDeg(Math.atan((degToRad(rateDps) * speedMs) / G_MS2));
}

export function turnRadius(speedMs: number, bankDeg: number): number {
  const tan = Math.tan(degToRad(clamp(bankDeg, -89, 89)));
  if (Math.abs(tan) < 1e-9) return Infinity;
  return (speedMs * speedMs) / (G_MS2 * tan);
}

/**
 * Achievable turn rate at a given speed under phase limits, with the low-speed
 * clamp via minTurnRadius (avoids division instability, F3).
 */
export function maxRateAtSpeed(speedMs: number, limits: TurnLimits): number {
  const byBank = Math.abs(turnRateForBank(speedMs, limits.maxBankDeg));
  const byRadius = speedMs > 0 ? speedMs / limits.minTurnRadiusM : 0; // omega=v/r (rad/s)
  return Math.min(limits.maxRateDps, byBank, radToDeg(byRadius));
}

/**
 * Achievable heading-change rate toward a target `errDeg` away.
 * The minTurnRadius constraint is a *continuous-turn* limit (ground/steering
 * bound). When intercepting a finite angle, we may use the full bank/rate for
 * the first half and unwind in the second half; the arc stays inside rMin as
 * long as err >= 2*arcsin(v/(2*rMin))... For smaller errors the radius limit
 * does not bind at all. (FLIGHT_MODEL F3.)
 */
export function maxRateForTurn(speedMs: number, errDeg: number, limits: TurnLimits): number {
  const byBank = Math.abs(turnRateForBank(speedMs, limits.maxBankDeg));
  const rateCap = Math.min(limits.maxRateDps, byBank);
  if (speedMs <= 0) return 0;
  // minimum arc angle at which the radius limit binds for a turn-and-unwind plan
  const minBindingErrRad = 2 * Math.asin(Math.min(1, speedMs / (2 * limits.minTurnRadiusM)));
  if (degToRad(Math.abs(errDeg)) < minBindingErrRad) return rateCap;
  return Math.min(rateCap, maxRateAtSpeed(speedMs, limits));
}

export function stepHeading(
  hdg: number,
  targetHdg: number,
  speedMs: number,
  dtS: number,
  limits: TurnLimits,
): { hdg: Degrees; turning: boolean } {
  const err = headingDiff(targetHdg, hdg);
  if (Math.abs(err) < 0.1) return { hdg: normHdg(hdg) as Degrees, turning: false };
  const rate = maxRateForTurn(speedMs, Math.abs(err), limits);
  // Braking arc (F3): required turn rate to arrive at the target with zero
  // remaining error after one more tick is |err| / dt. Never exceed that and
  // never exceed the performance rate — this structurally prevents overshoot.
  const effRate = Math.min(rate, Math.abs(err) / dtS);
  const step = clamp(err, -effRate * dtS, effRate * dtS);
  return { hdg: normHdg(hdg + step) as Degrees, turning: true };
}

/** Speed approach with acceleration envelope (F4): trapezoidal planning — if the
 * distance to a speed change target is short, cap the current target so we can
 * decelerate in time. Returns new speed and whether still accelerating. */
export function stepSpeed(
  speedMs: number,
  targetMs: number,
  accelMs2: number,
  decelMs2: number,
  dtS: number,
): { speedMs: MetersPerSecond; reached: boolean } {
  const err = targetMs - speedMs;
  if (Math.abs(err) < 1e-4) return { speedMs: targetMs as MetersPerSecond, reached: true };
  const a = err > 0 ? accelMs2 : -decelMs2;
  const next = speedMs + a * dtS;
  if ((err > 0 && next >= targetMs) || (err < 0 && next <= targetMs)) {
    return { speedMs: targetMs as MetersPerSecond, reached: true };
  }
  return { speedMs: next as MetersPerSecond, reached: false };
}

/** Distance needed to change speed from v0 to v1 at given accel/decel (m). */
export function speedChangeDistance(v0: number, v1: number, accelMs2: number, decelMs2: number): number {
  // distance magnitude: |v1^2 - v0^2| / (2 * |a|), sign of a chosen by direction
  const a = v1 > v0 ? accelMs2 : decelMs2;
  if (a <= 0) return Infinity;
  return Math.abs(v1 * v1 - v0 * v0) / (2 * a);
}

/** Vertical rate limited by performance band for the phase (F5). */
export function stepVertical(
  altM: number,
  targetAltM: number,
  rocMaxMs: number,
  dtS: number,
): { altM: number; vsMs: number } {
  const err = targetAltM - altM;
  if (Math.abs(err) < 0.05) return { altM: targetAltM, vsMs: 0 };
  // altitude acquisition: reduce rate near the target to avoid overshoot
  const leadS = 8;
  const dist = Math.abs(err);
  const capByLead = dist / leadS;
  const vs = Math.sign(err) * Math.min(rocMaxMs, Math.max(capByLead, 0.5));
  const next = altM + vs * dtS;
  if ((err > 0 && next >= targetAltM) || (err < 0 && next <= targetAltM)) {
    return { altM: targetAltM, vsMs: 0 };
  }
  return { altM: next, vsMs: vs };
}

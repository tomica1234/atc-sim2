/**
 * units — the single boundary between "bare number" and physical quantities.
 * See docs/COORDINATE_SYSTEM.md C1–C3. Branded primitives make unit mix-ups
 * compile errors. Conversion constants live ONLY here.
 */

declare const brand: unique symbol;
type Brand<T, B extends string> = T & { readonly [brand]: B };

// --- scalar physical quantities ---------------------------------------------
export type Meters = Brand<number, "m">;
export type NauticalMiles = Brand<number, "nm">;
export type Feet = Brand<number, "ft">; // generic ft (use specific aliases below at boundaries)
export type Knots = Brand<number, "kt">; // airspeed / speed in kt
export type MetersPerSecond = Brand<number, "m/s">;
export type FeetPerMinute = Brand<number, "fpm">;
export type Seconds = Brand<number, "s">;
export type Degrees = Brand<number, "deg">; // generic angle magnitude

// --- semantic aliases (same representation, different meaning) ---------------
export type AltitudeFtMsl = Brand<number, "ft-msl">;
export type HeightFtAgl = Brand<number, "ft-agl">;
export type ElevationM = Brand<number, "elev-m">;
export type HeadingDegTrue = Brand<number, "hdg-true">;
export type BearingDegTrue = Brand<number, "brg-true">;
export type BankDeg = Brand<number, "bank">;
export type PitchDeg = Brand<number, "pitch">;
export type RateDegPerSec = Brand<number, "deg/s">;

// --- conversion constants (the only definitions in the codebase) ------------
export const M_PER_NM = 1852 as const;
export const M_PER_FT = 0.3048 as const;
export const KT_TO_MS = 0.514444 as const; // 1 kt in m/s (international knot)
export const FPM_TO_MS = 0.00508 as const;
export const G_MS2 = 9.80665 as const; // standard gravity (FLIGHT_MODEL F3)

// --- conversions -------------------------------------------------------------
export const nmToM = (v: NauticalMiles): Meters => (v * M_PER_NM) as Meters;
export const mToNm = (v: Meters): NauticalMiles => (v / M_PER_NM) as NauticalMiles;
export const ftToM = (v: Feet): Meters => (v * M_PER_FT) as Meters;
export const mToFt = (v: Meters): Feet => (v / M_PER_FT) as Feet;
export const ktToMs = (v: Knots): MetersPerSecond => (v * KT_TO_MS) as MetersPerSecond;
export const msToKt = (v: MetersPerSecond): Knots => (v / KT_TO_MS) as Knots;
export const fpmToMs = (v: FeetPerMinute): MetersPerSecond => (v * FPM_TO_MS) as MetersPerSecond;
export const msToFpm = (v: MetersPerSecond): FeetPerMinute => (v / FPM_TO_MS) as FeetPerMinute;

// altitude reference conversions (explicit — never implicit addition)
export const mslToAglM = (msl: AltitudeFtMsl, refElevM: ElevationM): Meters =>
  (ftToM(msl as unknown as Feet) - refElevM) as Meters;
export const aglMToMsl = (aglM: Meters, refElevM: ElevationM): AltitudeFtMsl =>
  mToFt((aglM + refElevM) as Meters) as unknown as AltitudeFtMsl;

// meters <-> ft shorthand used by altitude internals
export const mToAltitudeFtMsl = (v: Meters): AltitudeFtMsl => mToFt(v) as unknown as AltitudeFtMsl;
export const altitudeFtMslToM = (v: AltitudeFtMsl): Meters => ftToM(v as unknown as Feet);

// degrees <-> radians
export const DEG_PER_RAD = 180 / Math.PI;
export const radToDeg = (r: number): Degrees => (r * DEG_PER_RAD) as Degrees;
export const degToRad = (d: number): number => d / DEG_PER_RAD;

/** Wrap any value into [0, 360). */
export const normDeg360 = (d: number): number => {
  const w = d % 360;
  return w < 0 ? w + 360 : w;
};

/** Signed smallest difference a - b in (-180, 180]. */
export const angDiffDeg = (a: number, b: number): number => {
  let d = normDeg360(a) - normDeg360(b);
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
};

// --- world position types (ENU meters, COORDINATE_SYSTEM C1) -----------------
export interface WorldPos {
  readonly eastingM: Meters;
  readonly northingM: Meters;
  readonly altitudeM: Meters; // MSL
}
export interface WorldPoint2D {
  readonly eastingM: Meters;
  readonly northingM: Meters;
}

/** Screen-space types — must never reach the engine (C8). */
export type ScreenX = Brand<number, "px-x">;
export type ScreenY = Brand<number, "px-y">;
export interface ScreenPoint {
  readonly x: ScreenX;
  readonly y: ScreenY;
}

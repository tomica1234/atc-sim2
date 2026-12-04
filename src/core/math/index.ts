/**
 * math — seeded PRNG and small numeric helpers used by the engine.
 * No DOM, no Date, no Math.random (SIMULATION_SPEC S5).
 */

export type RngStreamName = "scenario.spawn" | "controller.ai" | "comms";

/** sfc32 — fast, well-tested 32-bit PRNG. Deterministic across engines. */
function sfc32(a: number, b: number, c: number, d: number): () => number {
  return () => {
    a |= 0;
    b |= 0;
    c |= 0;
    d |= 0;
    const t = (a + b | 0) + d | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
}

/** SplitMix-style seed expansion for a numeric seed + stream name. */
function hashSeed(seed: number, stream: string): [number, number, number, number] {
  const h = seed >>> 0;
  const mix = (x: number) => {
    x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
    x = Math.imul(x ^ (x >>> 13), 0x45d9f3b);
    return (x ^ (x >>> 16)) >>> 0;
  };
  let s = mix(h);
  for (let i = 0; i < stream.length; i++) s = mix(s ^ stream.charCodeAt(i));
  return [s, mix(s + 0x9e3779b9), mix(s + 0x85ebca6b), mix(s + 0xc2b2ae35)];
}

export interface SimRng {
  next(stream: RngStreamName): number; // [0,1)
  range(stream: RngStreamName, min: number, max: number): number;
  int(stream: RngStreamName, minIncl: number, maxIncl: number): number;
}

export function createRng(seed: number): SimRng {
  const gens = new Map<RngStreamName, () => number>();
  const gen = (stream: RngStreamName) => {
    let g = gens.get(stream);
    if (!g) {
      const [a, b, c, d] = hashSeed(seed, stream);
      g = sfc32(a, b, c, d);
      gens.set(stream, g);
    }
    return g;
  };
  return {
    next: (stream) => gen(stream)(),
    range: (stream, min, max) => min + (max - min) * gen(stream)(),
    int: (stream, minIncl, maxIncl) => Math.floor(minIncl + (maxIncl - minIncl + 1) * gen(stream)()),
  };
}

export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Move `current` toward `target` by at most `maxDelta`. */
export const approach = (current: number, target: number, maxDelta: number): number => {
  const d = target - current;
  if (Math.abs(d) <= maxDelta) return target;
  return current + Math.sign(d) * maxDelta;
};

/** Heading helpers operate on degrees in [0,360). */
export const headingDiff = (target: number, current: number): number => {
  let d = (target - current) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
};

export const normHdg = (h: number): number => {
  const w = h % 360;
  return w < 0 ? w + 360 : w;
};

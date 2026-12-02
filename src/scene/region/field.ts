import type { FastFn, FastState } from '../../lang/eval';
import type { Inputs } from '../../levels/inputs';
import type { CompiledLevel, Formula } from '../../levels/level';
import { tilesNear, tileState, type TileWindow } from '../../levels/tiles';
import { RISE, RISE_OVERSHOOT, WAVE_END, WAVE_SPREAD } from '../../motion';
import { SLAB_H } from '../constants';
import { popIn, smoothstep } from '../easing';
import { sceneNow } from '../sceneTime';
import { SETTLE_POWER } from './glsl';
import { landSquash } from './landBounce';

type Rise = (x: number, y: number) => number;

export type Spot = readonly [x: number, y: number];

export interface Moved {
  rising: Spot[];
  sinking: Spot[];
}

const NONE: Moved = { rising: [], sinking: [] };

export const waveDelay = (x: number, y: number, cx: number, cy: number, reach: number) => Math.min(Math.hypot(x - cx, y - cy) / reach, 1) * WAVE_SPREAD;

interface Wave {
  level: CompiledLevel | null;
  region: FastFn | null;
  inputs: Inputs;
  from: Rise | null;
  t0: number;
  cx: number;
  cy: number;
  reach: number;
}

const still: Wave = { level: null, region: null, inputs: {}, from: null, t0: -Infinity, cx: 0, cy: 0, reach: 1 };

function target(w: Wave, x: number, y: number): number {
  if (!w.level) return 0;
  const s = tileState(w.level, x, y, w.inputs);
  return w.level.fast.planeReq(s) === true && w.region?.(s) === true ? 1 : 0;
}

function riseAt(w: Wave, x: number, y: number, t: number): number {
  const to = target(w, x, y);
  if (!w.from) return to;
  const a = (t - w.t0 - waveDelay(x, y, w.cx, w.cy, w.reach)) / RISE;
  if (a >= 1) return to;
  const from = w.from(x, y);
  if (a <= 0) return from;
  return from + (to - from) * (to > from ? popIn(a, RISE_OVERSHOOT) : smoothstep(a));
}

class RegionField {
  level: CompiledLevel | null = null;
  inputs: Inputs = {};
  region: Formula | null = null;
  before: Formula | null = null;
  private wave: Wave = still;

  reset() {
    this.level = null;
    this.region = null;
    this.before = null;
    this.wave = still;
  }

  show(level: CompiledLevel, region: Formula | null) {
    this.before = level === this.level ? this.region : null;
    this.level = level;
    this.region = region;
  }

  begin(level: CompiledLevel | null, region: Formula | null, inputs: Inputs, t: number, cx: number, cy: number, reach: number) {
    const was = this.wave;
    const from: Rise = was.level !== level ? () => 0 : !was.from || t >= was.t0 + WAVE_END ? (x, y) => target(was, x, y) : (x, y) => riseAt(was, x, y, t);
    this.wave = { level, region: region?.fast ?? null, inputs, from, t0: t, cx, cy, reach };
  }

  heightAt(x: number, y: number): number {
    return Math.max(0, riseAt(this.wave, Math.round(x), Math.round(y), sceneNow())) ** SETTLE_POWER;
  }

  planeMovedNear(near: TileWindow, before: Inputs): Moved {
    const level = this.level;
    if (!level) return NONE;
    const on = (inputs: Inputs) =>
      new Map(tilesNear(level, inputs, near, (s, x, y) => (level.fast.planeReq(s) === true && this.region?.fast(s) === true ? ([`${x},${y}`, [x, y]] as const) : undefined)));
    const now = on(this.inputs);
    const was = on(before);
    const leaving = (from: Map<string, Spot>, to: Map<string, Spot>) => [...from].filter(([k]) => !to.has(k)).map(([, at]) => at);
    return { rising: leaving(now, was), sinking: leaving(was, now) };
  }

  groundAt(x: number, y: number): number {
    return this.heightAt(x, y) * SLAB_H * (1 - landSquash(Math.round(x), Math.round(y), sceneNow()));
  }

  movedNear(near: TileWindow): Moved {
    const level = this.level;
    if (!level) return NONE;
    const covers = (f: Formula | null, s: FastState) => (f?.fast(s) === true ? 1 : 0);
    const moved = tilesNear(level, this.inputs, near, (s, x, y) => {
      const by = level.fast.planeReq(s) === true ? covers(this.region, s) - covers(this.before, s) : 0;
      return by ? { by, at: [x, y] as const } : undefined;
    });
    return { rising: moved.filter((m) => m.by > 0).map((m) => m.at), sinking: moved.filter((m) => m.by < 0).map((m) => m.at) };
  }
}

export const field = new RegionField();

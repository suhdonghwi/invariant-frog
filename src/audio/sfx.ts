import { create } from 'zustand';
import { RISE } from '../motion';
import { storage } from '../storage';

const MUTE_KEY = 'invariant-frog:muted';

export const useSound = create<{ muted: boolean }>(() => ({ muted: storage.get(MUTE_KEY) === '1' }));

export function setMuted(muted: boolean) {
  useSound.setState({ muted });
  storage.set(MUTE_KEY, muted ? '1' : null);
  if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : VOLUME, ctx.currentTime, 0.02);
  syncRunning();
}

const VOLUME = 0.6;
const TICK_GAIN = 0.05;
const TICK_BASE = 1000;

const URLS = import.meta.glob('../assets/sfx/*.m4a', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

type Role = 'hop' | 'land' | 'hatch' | 'slab' | 'seeThrough' | 'landing' | 'ruleHolds' | 'fail' | 'cleared' | 'goal' | 'error' | 'button' | 'home' | 'hover';

const GAIN_DB: Record<Role, number> = {
  hop: -8,
  land: -5.2,
  hatch: 1,
  slab: 3,
  seeThrough: -16,
  landing: -19.5,
  ruleHolds: -19,
  fail: -4,
  cleared: -6.5,
  goal: -8,
  error: -10,
  button: 1.5,
  home: 0.5,
  hover: 2,
};

const sounds = new Map<string, AudioBuffer[]>();
const roleOf = (path: string) => path.slice(path.lastIndexOf('/') + 1, -'.m4a'.length).replace(/-\d+$/, '');

let ctx: AudioContext | null = null;
let master: GainNode | null = null;

export function prepareSound() {
  if (!ctx) {
    const c = new AudioContext();
    ctx = c;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.ratio.value = 6;
    master = c.createGain();
    master.gain.value = useSound.getState().muted ? 0 : VOLUME;
    master.connect(comp).connect(c.destination);
    for (const [path, url] of Object.entries(URLS)) {
      fetch(url)
        .then((r) => r.arrayBuffer())
        .then((b) => c.decodeAudioData(b))
        .then((buf) => sounds.set(roleOf(path), [...(sounds.get(roleOf(path)) ?? []), buf]))
        .catch(() => {});
    }
  }
}

let suspendTimer = 0;
function syncRunning() {
  if (!ctx) return;
  clearTimeout(suspendTimer);
  if (!useSound.getState().muted && !document.hidden) {
    if (ctx.state !== 'running') void ctx.resume();
  } else {
    suspendTimer = window.setTimeout(() => void ctx?.suspend(), 300);
  }
}

function start() {
  prepareSound();
  syncRunning();
}

function live(): AudioContext | null {
  return ctx && ctx.state === 'running' && !useSound.getState().muted ? ctx : null;
}

function play(role: Role, { gain = 1, rate = 1, at = 0 }: { gain?: number; rate?: number; at?: number } = {}): AudioBufferSourceNode | null {
  const c = live();
  const bufs = sounds.get(role);
  if (!c || !bufs) return null;
  const buf = bufs[Math.floor(Math.random() * bufs.length)];
  const src = c.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;
  const g = c.createGain();
  g.gain.value = 10 ** (GAIN_DB[role] / 20) * gain;
  src.connect(g).connect(master!);
  src.start(c.currentTime + at);
  return src;
}

function blip(c: AudioContext, freq: number, at: number, gain: number, attack: number, decay: number, length: number) {
  const osc = c.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = freq;
  const g = c.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + decay);
  osc.connect(g).connect(master!);
  osc.start(at);
  osc.stop(at + length);
}

const wobble = (amount = 0.06) => 1 + (Math.random() * 2 - 1) * amount;
const semitones = (semis: number) => 2 ** (semis / 12);
const PENTA = [0, 2, 4, 7, 9];
const ladder = (step: number) => PENTA[step % 5] + 12 * Math.floor(step / 5);

const lastAt = new Map<string, number>();
function gap(key: string, ms: number): boolean {
  const now = performance.now();
  if (now - (lastAt.get(key) ?? -Infinity) < ms) return false;
  lastAt.set(key, now);
  return true;
}

const GRAIN_STEP = 0.03;
const GRAIN_TOP = 6;
const GRAIN_CENTER = 4;
const RISE_HIT = 0.4 * RISE;
const SINK_HIT = 0.7 * RISE;

function wave(delays: readonly number[], up: boolean) {
  const rings = new Map<number, number>();
  for (const d of delays) {
    const ring = Math.round(d / GRAIN_STEP);
    rings.set(ring, (rings.get(ring) ?? 0) + 1);
  }
  const spread = Math.min(1, GRAIN_TOP / Math.max(1, rings.size - 1));
  [...rings]
    .sort(([a], [b]) => a - b)
    .forEach(([ring, count], i) => {
      const step = ladder(Math.round(i * spread)) - GRAIN_CENTER;
      play('slab', {
        gain: Math.min(1, 0.5 + Math.sqrt(count) / 6),
        rate: semitones(up ? step : -step) * wobble(0.02),
        at: (up ? RISE_HIT : SINK_HIT) + ring * GRAIN_STEP,
      });
    });
}

const TOP_STEP = 7;
let hopStep = 0;
let lastHop = -Infinity;

const HOLDS_DELAY = 0.05;
let holds: AudioBufferSourceNode | null = null;

export const sfx = {
  hop(count: number) {
    const now = performance.now();
    hopStep = now - lastHop > 1300 ? 0 : Math.min(hopStep + 1, TOP_STEP);
    lastHop = now;
    play('hop', { gain: 1 + Math.min(Math.log2(count), 4) * 0.1, rate: semitones(ladder(hopStep)) });
  },

  land() {
    play('land', { rate: wobble() });
  },

  hatch() {
    if (!gap('hatch', 40)) return;
    play('hatch', { at: 0.2 });
  },

  slabs(rising: readonly number[], sinking: readonly number[]) {
    if ((!rising.length && !sinking.length) || !gap('slabs', 120)) return;
    const up = rising.length > 0;
    wave(up ? rising : sinking, up);
  },

  fail() {
    play('fail');
  },

  ruleHolds() {
    holds = play('ruleHolds', { at: HOLDS_DELAY });
  },

  cleared() {
    holds?.stop();
    holds = null;
    play('cleared');
  },

  goal() {
    play('goal');
  },

  error() {
    play('error');
  },

  home() {
    if (gap('home', 120)) play('home');
  },

  hover() {
    if (gap('hover', 40)) play('hover');
  },

  ticks(offsets: readonly number[]) {
    const c = live();
    if (!c) return;
    offsets.forEach((offset, step) => {
      const freq = TICK_BASE * semitones(ladder(step));
      blip(c, freq, c.currentTime + Math.max(0, offset), TICK_GAIN, 0.004, 0.07, 0.08);
    });
  },

  landing() {
    if (gap('landing', 120)) play('landing');
  },

  seeThrough() {
    if (gap('seeThrough', 700)) play('seeThrough', { at: 0.02 });
  },
};

if (typeof window !== 'undefined') {
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
    window.addEventListener(type, start, { capture: true });
  }
  document.addEventListener('visibilitychange', syncRunning);
  document.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('button')) play('button');
  });
}

import { sfx } from '../audio/sfx';
import { useSolver } from '../checker/solverStatus';
import { RULES, type Rule } from '../checker/types';
import { stepFrogs } from '../director/controls';
import { hatch, HATCHED_MS, placeFrog, sendFrogsHome, testEggs } from '../director/frogs';
import { playProof, previewHop } from '../director/seeThrough';
import { eggOutline, endingsOutline, joinOutlines } from '../director/outlines';
import { resetFrogs } from '../director/reset';
import type { Token } from '../director/sequence';
import { useGame, type Reveal } from '../game/store';
import { t } from '../i18n/i18n';
import type { Tile } from '../scene/cameraRig';
import { frogWorld } from '../scene/frogs/frogWorld';
import { sceneNow, sleep } from '../scene/sceneTime';
import { EXIT, HOLD, LONG, ms, SHORT, TICK } from '../motion';
import { allow, ask, beat, demo, say, sayWaiting, stage, waitEvent, waitStore, type StageOptions } from './script';

export const st = (i: number, n: number) => ({ i: BigInt(i), n: BigInt(n) });
const realFrogsStopped = () => frogWorld.frogs.filter((f) => f.kind === 'real').every((f) => f.stopped);

export interface Scene {
  example?: boolean;
  reveal: Partial<Reveal>;
  frogs?: [number, number][];
  tags?: boolean;
  formula?: string | 'learner';
  focus?: readonly Tile[];
  labels?: readonly Tile[];
  loop?: boolean;
}

interface Step {
  scene: Scene;
  run: (gen: Token) => Promise<void>;
}

export let learnerFormula = '';
const witnessed = new Set<Rule>();
const tried = new Set<string>();
const sameFormula = (f: string) => f.replace(/\s+/g, '');
let weakRegion = '';

export function resetProgress() {
  learnerFormula = '';
  witnessed.clear();
  tried.clear();
  weakRegion = '';
}

const upTo = (r: Rule): Rule[] => RULES.slice(0, RULES.indexOf(r) + 1);

const SHOW_AXES = { axes: true } as const;
const SHOW_CODE = { ...SHOW_AXES, code: true } as const;
const SHOW_STEP = { ...SHOW_CODE, step: true } as const;
const SHOW_RUN = { ...SHOW_STEP, run: true } as const;
const SHOW_STOPS = { ...SHOW_RUN, stop: true, hover: true } as const;
const SHOW_EGGS = { ...SHOW_STOPS, eggs: true } as const;
const WORLD = { ...SHOW_EGGS, goals: true } as const;
const DRAW = { ...WORLD, formula: true, region: true, lights: RULES };
const AWAKE_INITIALIZATION = { ...DRAW, awake: upTo('initialization') };
const AWAKE_MAINTENANCE = { ...DRAW, awake: upTo('maintenance') };
const AWAKE_ALL = { ...DRAW, awake: RULES };
export const BOARD: Tile[] = [[0, 0], [0, 4], [4, 4]];

const EXAMPLE = { axes: true, stop: true, hover: true, eggs: true, goals: true } as const;
const EXAMPLE_REGION = '0 <= x <= 4';
const EXAMPLE_DRAWN = { ...EXAMPLE, region: true } as const;
const EXAMPLE_BOARD: Tile[] = [[0, 0], [0, 4], [5, 0], [5, 4]];

const TESTED = Array.from({ length: 10 }, (_, n): [number, number] => [n, n]);

const T = () => t().tutorial;
const holds = () => t().verdicts.holdsTag;

const mine = () => `\`${useGame.getState().formulaText.trim()}\``;

async function passStage(gen: Token, rule: Rule, o: Omit<StageOptions, 'rules'>) {
  const passed = await stage(gen, {
    ...o,
    rules: upTo(rule),
    onFail: (r) => {
      witnessed.add(r);
      o.onFail?.(r);
    },
    onCheck: (f) => tried.add(sameFormula(f)),
  });
  learnerFormula = useGame.getState().formulaText;
  if (!passed) return;
  const text = { initialization: T().passedInitialization, maintenance: T().passedMaintenance, exit: T().passedExit }[rule];
  await beat(gen, text, { spot: 'lights', tone: 'success', keep: true });
  void sendFrogsHome('seeThrough');
}

async function witness(gen: Token, rule: Rule, pitfall: string, o: { question: string; afterDemo?: string; afterOwn?: string; seeThrough?: string }) {
  if (useSolver.getState().status === 'failed') return;
  if (!witnessed.has(rule) && !tried.has(sameFormula(pitfall))) {
    const mine = useGame.getState().formulaText;
    useGame.getState().setFormula(pitfall);
    const yes = await ask(gen, T().whatIf(pitfall, o.question));
    gen.guard();
    await demo(gen, pitfall, upTo(rule), { seeThroughExtra: o.seeThrough, restore: mine, guessedRight: !yes });
    gen.guard();
    if (o.afterDemo) await beat(gen, o.afterDemo, { spot: 'lights' });
  } else if (o.afterOwn) {
    await beat(gen, o.afterOwn, { spot: 'lights' });
  }
}

export const STEPS: Step[] = [
  {
    scene: { reveal: {} },
    run: (gen) => beat(gen, useSolver.getState().status === 'failed' ? `${T().hello}\n\n${t().home.checkerUnavailable}` : T().hello, { label: T().letsGo, settle: 0 }),
  },
  {
    scene: { reveal: {}, labels: [[0, 4]] },
    run: (gen) =>
      beat(gen, T().frog, {
        prepare: async () => {
          useGame.getState().setReveal(SHOW_AXES);
          useGame.setState({ frogTags: true });
          hatch(st(0, 4));
          await sleep(HATCHED_MS);
        },
      }),
  },
  {
    scene: { reveal: SHOW_AXES, frogs: [[0, 4]], tags: true, labels: [[0, 4]] },
    run: (gen) =>
      beat(gen, T().program, {
        spot: 'code',
        prepare: () => useGame.getState().setReveal(SHOW_CODE),
      }),
  },
  {
    scene: { reveal: SHOW_CODE, frogs: [[0, 4]], tags: true, labels: [[0, 4], [4, 4]] },
    run: async (gen) => {
      useGame.getState().setReveal(SHOW_STEP);
      allow({ step: true });
      say(T().pressStep, 'step');
      await waitEvent(gen, ['stepped']);
      useGame.getState().setReveal(SHOW_RUN);
      allow({ step: true, run: true });
      say(T().pressRun, 'run');
      await waitEvent(gen, ['stepped', 'runDone'], realFrogsStopped);
      allow({});
    },
  },
  {
    scene: { reveal: SHOW_RUN, frogs: [[4, 4]], tags: true, labels: [[4, 4]] },
    run: (gen) =>
      beat(gen, T().stops, {
        prepare: () => useGame.getState().setReveal(SHOW_STOPS),
        settle: ms(HOLD),
        callouts: [{ x: 4, y: 4, text: T().stopsTag, tone: 'info' }],
      }),
  },
  {
    scene: { reveal: SHOW_STOPS, frogs: [[4, 4]], tags: true, focus: [[0, 0], [0, 4], [4, 4]] },
    run: (gen) =>
      beat(gen, T().eggs, {
        lines: [2, 4],
        callouts: [{ x: 0, y: 2, text: T().eggsTag, tone: 'info' }],
        prepare: () => {
          resetFrogs();
          useGame.setState({ frogTags: false });
          useGame.getState().setReveal(SHOW_EGGS);
        },
        settle: ms(HOLD),
      }),
  },
  {
    scene: { reveal: SHOW_EGGS, frogs: [[4, 4]], focus: BOARD },
    run: (gen) =>
      beat(gen, T().goals, {
        lines: [9],
        callouts: [{ x: 4, y: 4, text: T().goalsTag, tone: 'good' }],
        prepare: () => {
          if (!frogWorld.frogs.some((f) => f.kind === 'real')) placeFrog(st(4, 4));
          useGame.getState().setReveal(WORLD);
        },
        settle: ms(HOLD),
      }),
  },
  {
    scene: { reveal: WORLD, frogs: [[4, 4]], focus: [...BOARD, [3, 1]] },
    run: async (gen) => {
      await beat(gen, T().bug, {
        prepare: () => useGame.setState({ failMark: { x: 3, y: 1, label: T().bugTag, t0: sceneNow() } }),
        settle: ms(HOLD),
      });
      useGame.setState({ failMark: null });
    },
  },
  {
    scene: { reveal: WORLD, focus: BOARD },
    run: async (gen) => {
      await beat(gen, T().testTen, { label: T().hatchTen });
      say(T().testTen);
      void testEggs();
      await waitEvent(gen, ['runDone'], realFrogsStopped);
      await beat(gen, T().allTen);
    },
  },
  {
    scene: { reveal: WORLD, frogs: TESTED, focus: [[0, 0], [9, 9], [0, 18]] },
    run: async (gen) => {
      await beat(gen, T().endless, {
        callouts: [
          { x: 9, y: 9, text: T().testedTag, tone: 'good' },
          { x: 0, y: 18, text: T().endlessTag, tone: 'info' },
        ],
        prepare: () => allow({ eggs: true, step: true, run: true }),
      });
      allow({});
    },
  },
  {
    scene: { reveal: WORLD, focus: BOARD },
    run: (gen) => beat(gen, T().detour, { prepare: resetFrogs }),
  },

  {
    scene: { example: true, reveal: EXAMPLE, loop: true, focus: EXAMPLE_BOARD },
    run: (gen) => beat(gen, T().exWorld, { settle: ms(HOLD) }),
  },
  {
    scene: { example: true, reveal: EXAMPLE, loop: true, focus: EXAMPLE_BOARD },
    run: (gen) =>
      beat(gen, T().exRegion, {
        prepare: () => {
          useGame.getState().setFormula(EXAMPLE_REGION);
          useGame.getState().setReveal(EXAMPLE_DRAWN);
        },
        settle: ms(HOLD),
      }),
  },
  {
    scene: { example: true, reveal: EXAMPLE_DRAWN, formula: EXAMPLE_REGION, focus: [...EXAMPLE_BOARD, [6, 0], [6, 3]] },
    run: (gen) =>
      beat(gen, T().exWhy, {
        callouts: [
          { x: 6, y: 3, text: T().exBadTag, tone: 'fail' },
          { x: 6, y: 0, text: T().exBadTag, tone: 'fail' },
        ],
        prepare: resetFrogs,
      }),
  },
  {
    scene: { example: true, reveal: EXAMPLE_DRAWN, formula: EXAMPLE_REGION, focus: EXAMPLE_BOARD },
    run: (gen) =>
      beat(gen, T().exEndings, {
        outline: endingsOutline('good'),
        callouts: [{ x: 4, y: 3, text: T().exEndingTag, tone: 'good' }],
      }),
  },
  {
    scene: { example: true, reveal: EXAMPLE_DRAWN, formula: EXAMPLE_REGION, focus: EXAMPLE_BOARD },
    run: (gen) =>
      beat(gen, T().exRules, {
        label: T().backToOurs,
        outline: joinOutlines('eggs-endings', eggOutline('good'), endingsOutline('good')),
        callouts: [
          { x: 0, y: 2, text: holds().initialization, tone: 'good' },
          { x: 4, y: 3, text: holds().exit, tone: 'good' },
        ],
        prepare: async () => {
          await sleep(ms(LONG));
          gen.guard();
          sfx.seeThrough();
          const f = previewHop({ x: 1n, y: 0n });
          useGame.setState((g) => ({ callouts: [...g.callouts, { x: f.x, y: f.y, frog: f.id, text: holds().maintenance, tone: 'good' }] }));
        },
      }),
  },

  {
    scene: { reveal: WORLD, focus: BOARD },
    run: async (gen) => {
      useGame.getState().setReveal(DRAW);
      allow({ formula: true });
      sayWaiting(T().draw, 'formula');
      await waitStore(gen, (g) => g.valid !== null && g.formulaText.trim() !== '');
      await sleep(ms(HOLD));
      gen.guard();
      await beat(gen, T().draw, { spot: 'formula' });
      allow({});
      learnerFormula = useGame.getState().formulaText;
    },
  },

  {
    scene: { reveal: DRAW, formula: 'learner', focus: BOARD },
    run: async (gen) => {
      useGame.getState().setReveal(AWAKE_INITIALIZATION);
      await passStage(gen, 'initialization', {
        ask: T().askInitialization,
        outline: eggOutline('info'),
        nudge: T().nudgeInitialization,
      });
    },
  },
  {
    scene: { reveal: AWAKE_INITIALIZATION, formula: 'learner', focus: BOARD },
    run: (gen) =>
      witness(gen, 'initialization', 'i == n', {
        question: T().questionInitialization,
        afterDemo: T().afterDemoInitialization(mine()),
        afterOwn: T().afterOwnInitialization(mine()),
      }),
  },
  {
    scene: { reveal: AWAKE_INITIALIZATION, formula: 'learner', focus: BOARD },
    run: async (gen) => {
      useGame.getState().setReveal(AWAKE_MAINTENANCE);
      await beat(gen, T().ruleMaintenance);
      await passStage(gen, 'maintenance', {
        ask: T().askMaintenance,
        nudge: T().nudgeMaintenance,
        seeThrough: { maintenance: T().seeThroughMaintenance },
      });
    },
  },
  {
    scene: { reveal: AWAKE_MAINTENANCE, formula: 'learner', focus: BOARD },
    run: (gen) =>
      witness(gen, 'maintenance', 'i == 0 || i == n', {
        question: T().questionMaintenance,
      }),
  },
  {
    scene: { reveal: AWAKE_MAINTENANCE, formula: 'learner', focus: [[0, 4], [4, 4]], labels: [[0, 4], [4, 4]] },
    run: async (gen) => {
      await beat(gen, T().together, {
        prepare: async () => {
          resetFrogs();
          const f = hatch(st(0, 4));
          await sleep(HATCHED_MS);
          gen.guard();
          useGame.setState({ callouts: [{ x: f.x, y: f.y, frog: f.id, text: T().stillOnTag, tone: 'good' }] });
          for (let k = 0; k < 6 && !f.stopped; k++) {
            await stepFrogs(true);
            gen.guard();
            await sleep(ms(LONG));
            gen.guard();
          }
        },
        settle: ms(SHORT),
      });
    },
  },
  {
    scene: { reveal: AWAKE_MAINTENANCE, formula: 'learner', focus: BOARD },
    run: async (gen) => {
      await beat(gen, T().leadExit, {
        outline: endingsOutline('info'),
        prepare: resetFrogs,
      });
      useGame.getState().setReveal(AWAKE_ALL);
      weakRegion = '';
      await passStage(gen, 'exit', {
        ask: T().askExit,
        nudge: T().nudgeExit,
        seeThrough: { maintenance: T().seeThroughMaintenance, exit: T().objection },
        onFail: (r) => {
          if (r === 'exit' && !weakRegion) weakRegion = mine();
        },
      });
    },
  },
  {
    scene: { reveal: AWAKE_ALL, formula: 'learner', focus: BOARD },
    run: (gen) =>
      witness(gen, 'exit', 'i >= 0', {
        question: T().questionExit,
        afterDemo: T().afterDemoExit(mine()),
        afterOwn: T().afterOwnExit(weakRegion || '`i >= 0`', mine()),
        seeThrough: T().objectionDemo,
      }),
  },
  {
    scene: { reveal: AWAKE_ALL, formula: 'learner', focus: BOARD },
    run: (gen) =>
      beat(gen, T().twoWays, { spot: 'lights' }),
  },
  {
    scene: { reveal: AWAKE_ALL, formula: 'learner', focus: BOARD },
    run: async (gen) => {
      await beat(gen, T().wrapUp(mine()), { label: T().finish, prepare: () => playProof() });
      useGame.setState({ showRules: true });
      await waitStore(gen, (g) => !g.showRules);
      await sleep(ms(EXIT + TICK));
    },
  },
];

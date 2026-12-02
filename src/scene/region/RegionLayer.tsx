import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useEffectEvent, useRef } from 'react';
import { sfx } from '../../audio/sfx';
import { planeKey, type Inputs } from '../../levels/inputs';
import type { CompiledLevel, Formula } from '../../levels/level';
import { cameraRig } from '../cameraRig';
import { sceneNow } from '../sceneTime';
import { goalEvents, landEvents } from '../tileEvents';
import { Eggs } from './Eggs';
import { field, waveDelay, type Moved } from './field';
import { GoalColumns } from './GoalColumns';
import { regionMask, MASK_REACH } from './mask';
import { Slabs } from './Slabs';

interface RegionLayerProps {
  level: CompiledLevel;
  inputs: Inputs;
  region: Formula | null;
  dim: boolean;
  showStop: boolean;
  showGoal: boolean;
  showEggs: boolean;
  silent?: boolean;
}

const HEARD_WITHIN = 12;

function hear({ rising, sinking }: Moved, cx: number, cy: number) {
  const reach = cameraRig.reachFrom(cx, cy, MASK_REACH);
  const delays = (spots: Moved['rising']) => spots.map(([x, y]) => waveDelay(x, y, cx, cy, reach));
  sfx.slabs(delays(rising), delays(sinking));
}

function useRegion(level: CompiledLevel, inputs: Inputs, region: Formula | null, silent: boolean) {
  const gl = useThree((s) => s.gl);
  const showRegion = useEffectEvent(() => {
    field.inputs = inputs;
    field.show(level, region);
    regionMask.show(level, region?.expr ?? null, region);
    if (silent) return;
    const t = cameraRig.target();
    hear(field.movedNear({ cx: Math.round(t.x), cy: Math.round(-t.z), R: HEARD_WITHIN }), t.x, -t.z);
  });
  useEffect(() => showRegion(), [level, region]);
  useEffect(
    () => () => {
      field.reset();
      regionMask.clear();
    },
    [],
  );
  const shown = useRef({ level, inputs });
  useFrame(() => {
    field.inputs = inputs;
    const t = cameraRig.target();
    const was = shown.current;
    shown.current = { level, inputs };
    if (!silent && was.level === level && planeKey(was.inputs) !== planeKey(inputs)) {
      hear(field.planeMovedNear({ cx: Math.round(t.x), cy: Math.round(-t.z), R: HEARD_WITHIN }, was.inputs), t.x, -t.z);
    }
    goalEvents.sync(planeKey(inputs));
    landEvents.sync(planeKey(inputs));
    const now = sceneNow();
    const reach = cameraRig.reachFrom(t.x, -t.z, MASK_REACH);
    if (regionMask.draw(gl, t.x, -t.z, level, inputs, now, reach)) field.begin(regionMask.level, regionMask.tag as Formula | null, inputs, now, t.x, -t.z, reach);
  }, -1);
}

export function RegionLayer({ level, inputs, region, dim, showStop, showGoal, showEggs, silent = false }: RegionLayerProps) {
  useRegion(level, inputs, region, silent);
  return (
    <group>
      <Slabs level={level} dim={dim} showStop={showStop} showGoal={showGoal} />
      {showEggs && <Eggs />}
      {showGoal && <GoalColumns />}
    </group>
  );
}

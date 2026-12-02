import { Fragment, useEffect } from 'react';
import { clickTile, tileClickable } from '../../director/controls';
import { useGame } from '../../game/store';
import { RegionLayer } from '../region/RegionLayer';
import { cameraRig } from '../cameraRig';
import { Floor } from '../floor/Floor';
import { Frogs } from '../frogs/Frogs';
import { FrogTrail } from '../frogs/FrogTrail';
import { HatchShells } from '../frogs/Hatch';
import { HopArcs } from '../frogs/HopArcs';
import { Callouts, FailMarker } from '../labels/Callouts';
import { FrogTags } from '../labels/FrogTags';
import { TileOutline } from '../labels/Outline';
import { HoverPreview } from './HoverPreview';
import { useKeyboardCursor } from './keyboardCursor';

export function LevelScene() {
  const level = useGame((s) => s.level)!;
  const inputs = useGame((s) => s.inputs);
  const reveal = useGame((s) => s.reveal);
  useKeyboardCursor();
  const valid = useGame((s) => s.valid);
  const formula = useGame((s) => s.formula);
  useEffect(() => {
    if (useGame.getState().mode === 'tutorial') cameraRig.resetAngle();
    else cameraRig.opening(level, false);
  }, [level]);

  return (
    <>
      <Floor
        key={level.id}
        level={level}
        inputs={inputs}
        interactive
        showStop={reveal.stop}
        showGoal={reveal.goals}
        showAxes={reveal.axes}
        onTile={clickTile}
        clickable={tileClickable}
      />
      <RegionLayer
        level={level}
        inputs={inputs}
        region={reveal.region ? valid : null}
        dim={formula !== null && !formula.ok}
        showStop={reveal.stop}
        showGoal={reveal.goals}
        showEggs={reveal.eggs}
      />
      <FrogTrail />
      <Frogs />
      <HatchShells />
      <HopArcs />
      {reveal.hover && <HoverPreview />}
      <Fragment key={`labels:${level.id}`}>
        <FrogTags />
        <FailMarker />
        <TileOutline />
        <Callouts />
      </Fragment>
    </>
  );
}

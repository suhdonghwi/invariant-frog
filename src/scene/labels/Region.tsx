import { useFrame } from '@react-three/fiber';
import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import * as THREE from 'three';
import { useGame, type Region } from '../../game/store';
import { useExitFade, useLingering } from '../../hooks/presence';
import { areaMask } from '../area/mask';
import { GLSL_HEIGHT, instanced } from '../area/glsl';
import { AtOrigin } from '../AtOrigin';
import { wake } from '../awake';
import { SLAB_H } from '../constants';
import { origin } from '../origin';
import { sceneNow, TIME_UNIFORM } from '../sceneTime';
import { sfx } from '../../audio/sfx';
import { LINGER, SHORT } from '../../motion';
import { FADE_UNIFORMS, GLSL_FADE } from '../shaders/fade';
import { RING_ALPHA, RING_COLORS, ringGeometry, WASH_ALPHA, WASH_COLORS, washGeometry } from './markStyle';
import { useTileWindow } from './useTileWindow';

export const APPEAR = SHORT;

const RING_POP = { from: 0.6, cubic: 2.2, square: 1.2 };

export function ringPop(a: number): { scale: number; alpha: number } {
  const s = a <= 0 ? RING_POP.from : 1 + RING_POP.cubic * (a - 1) ** 3 + RING_POP.square * (a - 1) ** 2;
  return { scale: RING_POP.from + (1 - RING_POP.from) * s, alpha: a * (2 - a) };
}

const glslFloat = (v: number) => v.toFixed(2);
export const GLSL_RING_POP = /* glsl */ `
float ringPopScale(float a) {
  float s = a <= 0.0 ? ${glslFloat(RING_POP.from)} : 1.0 + ${glslFloat(RING_POP.cubic)} * (a - 1.0) * (a - 1.0) * (a - 1.0) + ${glslFloat(RING_POP.square)} * (a - 1.0) * (a - 1.0);
  return ${glslFloat(RING_POP.from)} + ${glslFloat(1 - RING_POP.from)} * s;
}
float ringPopAlpha(float a) {
  return a * (2.0 - a);
}
`;

const vertex = /* glsl */ `
${GLSL_HEIGHT}
${GLSL_RING_POP}
attribute vec3 aColor;
uniform float uT0;
varying vec3 vColor;
varying vec3 vWorld;
varying float vA;
void main() {
  float a = clamp((uTime - uT0) / ${APPEAR.toFixed(2)}, 0.0, 1.0);
  float s = ringPopScale(a);
  vec2 tile = tileAt();
  vec4 w = vec4(position * vec3(s, 1.0, s) + vec3(tile.x, heightNow() * ${SLAB_H.toFixed(3)} + 0.012, -tile.y), 1.0);
  vWorld = w.xyz;
  vColor = aColor;
  vA = ringPopAlpha(a);
  gl_Position = projectionMatrix * modelViewMatrix * w;
}
`;

const fragment = /* glsl */ `
uniform float uAlpha;
uniform float uOut;
varying vec3 vColor;
varying vec3 vWorld;
varying float vA;
${GLSL_FADE}
void main() {
  float far = smoothstep(uFade.x, uFade.y, length(vWorld.xz - uCenter));
  gl_FragColor = vec4(applyFade(vColor, vWorld), uAlpha * vA * uOut * (1.0 - far));
  #include <colorspace_fragment>
}
`;

function regionMaterial(alpha: number) {
  return new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: TIME_UNIFORM, uT0: { value: 0 }, uOut: { value: 1 }, uAlpha: { value: alpha }, uTileShift: { value: new THREE.Vector2() }, ...FADE_UNIFORMS, ...areaMask.uniforms },
  });
}

const POP = 0.11;

function useDing(region: Region | null, t0: number) {
  const play = useEffectEvent(() => {
    if (!region) return;
    wake(LINGER);
    if (region.tick) sfx.ding(POP - (sceneNow() - t0));
  });
  useEffect(() => play(), [region]);
}

const colors = (tones: Record<string, string>) => Object.fromEntries(Object.entries(tones).map(([k, v]) => [k, new THREE.Color(v)]));
const RING = colors(RING_COLORS);
const WASH = colors(WASH_COLORS);

export function OutlineRegion() {
  const { value: region, leaving } = useLingering(useGame((s) => s.region));
  const win = useTileWindow();
  const ring = useMemo(() => regionMaterial(RING_ALPHA), []);
  const wash = useMemo(() => regionMaterial(WASH_ALPHA), []);
  useEffect(() => () => (ring.dispose(), wash.dispose()), [ring, wash]);
  const exit = useExitFade(leaving);
  const [shown, setShown] = useState<{ id: string; t0: number } | null>(null);
  if (region && region.id !== shown?.id) setShown({ id: region.id, t0: sceneNow() });
  if (!region && shown) setShown(null);
  const t0 = shown?.t0 ?? 0;
  const plan = useMemo(() => {
    if (!region) return null;
    const tiles = region.tiles(win);
    return { tiles };
  }, [region, win]);
  useDing(region, t0);
  const geoms = useMemo(() => {
    if (!plan) return null;
    const { tiles } = plan;
    const n = tiles.length;
    const tile = new Float32Array(n * 2);
    const ringColor = new Float32Array(n * 3);
    const washColor = new Float32Array(n * 3);
    tiles.forEach((t, i) => {
      tile.set([t.x - origin.x, t.y - origin.y], i * 2);
      const [r, w] = [RING[t.tone], WASH[t.tone]];
      ringColor.set([r.r, r.g, r.b], i * 3);
      washColor.set([w.r, w.g, w.b], i * 3);
    });
    const attrs = (color: Float32Array) => ({ aTile: [tile, 2], aColor: [color, 3] }) as const;
    return { ring: instanced(ringGeometry, n, attrs(ringColor)), wash: instanced(washGeometry, n, attrs(washColor)), at: { x: origin.x, y: origin.y } };
  }, [plan]);
  useEffect(() => () => (geoms?.ring.dispose(), geoms?.wash.dispose()), [geoms]);

  useFrame(() => {
    const out = exit();
    for (const m of [ring, wash]) {
      m.uniforms.uT0.value = t0;
      m.uniforms.uOut.value = out;
      if (geoms) (m.uniforms.uTileShift.value as THREE.Vector2).set(geoms.at.x - origin.x, geoms.at.y - origin.y);
    }
  });

  if (!geoms) return null;
  return (
    <AtOrigin>
      <mesh geometry={geoms.wash} material={wash} frustumCulled={false} renderOrder={8} />
      <mesh geometry={geoms.ring} material={ring} frustumCulled={false} renderOrder={9} />
    </AtOrigin>
  );
}

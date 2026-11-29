import { ArrowLeft, Check, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { openLevel } from '../../game/actions';
import { resetCleared, useProgress } from '../../game/progress';
import { useGame } from '../../game/store';
import { useT } from '../../i18n/i18n';
import { GROUPS, levelNumber, levels } from '../../levels/catalog';
import { groupName, localizeLevel } from '../../levels/localize';
import { BUTTON, button } from '../classes';
import { Overlay } from '../Dialog';

export function LevelPicker({ open }: { open: boolean }) {
  const tr = useT();
  const cleared = useProgress((s) => s.cleared);
  const done = levels.filter((l) => cleared.includes(l.id)).length;
  const close = () => useGame.setState({ menuView: 'home' });
  return (
    <Overlay open={open} onClose={close} label={tr.home.levels} card="flex max-w-110 flex-col border border-line bg-card backdrop-blur-lg">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center px-4 pt-3.5 pb-1.5">
        <button className={`${button('quiet')} justify-self-start`} onClick={close}>
          <ArrowLeft size={16} strokeWidth={2.4} /> {tr.home.back}
        </button>
        <h2 className="font-display text-lg font-semibold">{tr.home.levels}</h2>
        <span className="justify-self-end pr-1 font-mono text-sm text-muted" title={tr.home.clearedCount(done, levels.length)}>
          {done}/{levels.length}
        </span>
      </div>
      <div className="overflow-y-auto px-4 pt-1 pb-5">
        {GROUPS.map((g) => (
          <section key={g.name}>
            <h3 className="mt-4 mb-2 flex items-baseline justify-between px-1 font-display text-md font-semibold">
              {groupName(g.name)}
              <span className="font-mono text-xs font-normal text-muted">
                {g.levels.filter((l) => cleared.includes(l.id)).length}/{g.levels.length}
              </span>
            </h3>
            <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
              {g.levels.map((l) => {
                const isCleared = cleared.includes(l.id);
                return (
                  <button
                    key={l.id}
                    className="flex w-full cursor-pointer items-center gap-3 py-2 pr-4 pl-2.5 text-left transition-colors duration-150 hover:bg-sky"
                    onClick={() => openLevel(l)}
                  >
                    <span
                      className={`grid size-7 shrink-0 place-items-center rounded-lg font-display text-sm font-semibold tabular-nums ${
                        isCleared ? 'bg-pass-soft text-pass' : 'bg-brand-soft text-brand'
                      }`}
                    >
                      {levelNumber(l.id)}
                    </span>
                    <span className="flex-1 font-display text-md font-semibold">{localizeLevel(l).title}</span>
                    {isCleared && <Check size={16} strokeWidth={2.8} className="shrink-0 text-pass" aria-label={tr.home.cleared} />}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      <div className="flex justify-center border-t border-line px-4 py-2.5">
        <ResetProgress any={done > 0} />
      </div>
    </Overlay>
  );
}

const CONFIRM_MS = 3000;

function ResetProgress({ any }: { any: boolean }) {
  const tr = useT();
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), CONFIRM_MS);
    return () => clearTimeout(t);
  }, [confirming]);
  return (
    <button
      className={`${BUTTON} border border-transparent px-3.5 py-1.5 text-sm font-medium ${confirming ? 'bg-fail text-white' : 'text-muted enabled:hover:bg-shade/6 enabled:hover:text-ink'}`}
      disabled={!any}
      title={tr.home.resetTitle}
      onClick={() => {
        if (!confirming) return setConfirming(true);
        resetCleared();
        setConfirming(false);
      }}
    >
      <RotateCcw size={14} strokeWidth={2.4} aria-hidden />
      {confirming ? tr.home.resetConfirm : tr.home.reset}
    </button>
  );
}

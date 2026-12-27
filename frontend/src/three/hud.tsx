// Controls shared by both 3D views (Live simulation and the map pages): narrow-layout
// detection, the compass, the wind chip, the toolbar button style and the lost-graphics notice.
import { forwardRef, useEffect, useState, type ReactNode, type RefObject } from 'react';
import { ArrowUp, Navigation } from 'lucide-react';
import { C } from '../theme';

export const HUD_BTN = 'btn !bg-s1/95 !min-h-8 !px-2.5 text-[12px]';

/** True when the 3D area is narrow: the toolbar then shows icons only. */
export function useCompact(ref: RefObject<HTMLElement | null>, below = 760) {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setCompact(el.clientWidth < below));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, below]);
  return compact;
}

/** Clock chip and compass. The scene rotates the inner element through `ref` as the camera turns. */
export const ClockCompass = forwardRef<HTMLDivElement, { clock: string; className: string; /** the picture stays in daylight whatever the clock says */ day?: boolean }>(function ClockCompass({ clock, className, day }, ref) {
  return (
    <div className={`absolute ${className} right-3 z-10 flex items-center gap-2`} data-solid>
      {clock && <span className="chip !bg-s1/95 font-mono text-[11px]" title={`India Standard Time in the simulation${day ? '. The map is drawn in daylight at every hour' : ''}`}>{clock}</span>}
      <div className="w-9 h-9 rounded-full border border-line bg-s1/95 grid place-items-center" title="Compass: the arrow points north">
        <div ref={ref} className="flex flex-col items-center leading-none">
          <Navigation size={13} style={{ color: C.red }} fill={C.red} />
          <span className="text-[8px] font-semibold text-ink">N</span>
        </div>
      </div>
    </div>
  );
});

/** What the film camera shows at the moment, like the caption under a film. */
export function FilmCaption({ text }: { text: string }) {
  return (
    <div className="absolute inset-x-3 bottom-12 z-10 flex justify-center !pointer-events-none" data-solid>
      <p key={text.replace(/\d+/g, '')} className="film-caption">{text}</p>
    </div>
  );
}

/** What a run says that has been started before its map is there (sim/stage.ts). */
const WAITS = 'The simulation waits until it has loaded';

/** While the landscape loads; the 2D map stays visible behind it. run: a simulation waits for it. */
export function Loading3D({ done, run = false }: { done: number; run?: boolean }) {
  return (
    <div className="absolute grid place-items-center p-6 pointer-events-none" style={{ inset: 'var(--free-inset, 0px)' }} role="status">
      <div className="float-card px-5 py-4 w-[min(300px,100%)] text-center">
        <p className="text-[14px] font-semibold">Loading the 3D landscape</p>
        <p className="text-[12.5px] text-mute">{run ? WAITS : 'Terrain, forest, animals and fire'}</p>
        <div className="mt-3 h-1.5 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-accent rounded-full transition-[width] duration-200" style={{ width: `${Math.round(done * 100)}%` }} /></div>
      </div>
    </div>
  );
}

/** The same for the 2D map. It is there within a second or two, so it is only said to somebody who has started a simulation. */
export function LoadingMap() {
  return (
    <div className="absolute inset-0 grid place-items-center p-6 !pointer-events-none" role="status">
      <div className="float-card px-5 py-4 w-[min(300px,100%)] text-center">
        <p className="text-[14px] font-semibold">Loading the 2D map</p>
        <p className="text-[12.5px] text-mute">{WAITS}</p>
      </div>
    </div>
  );
}

/** Sources of the realistic landscape. Their licences ask for this line. */
export const LANDSCAPE_SOURCES = 'Copernicus DEM, Sentinel-2, ESA WorldCover, © OpenStreetMap contributors';

/** Shown over a 3D view whose graphics context the browser took away (after a graphics driver reset, for example). */
export function ContextLost({ onRestart }: { onRestart: () => void }) {
  return (
    <div role="alert" className="absolute inset-0 z-20 bg-bg/90">
      <FreeAreaNote title="The 3D view stopped drawing">
        The browser took its graphics context away, for example after a graphics driver reset. The rest of the page is not affected.
        <button className={`${HUD_BTN} mt-3 mx-auto flex`} onClick={onRestart}>Restart the 3D view</button>
      </FreeAreaNote>
    </div>
  );
}

/** A centred note in the part of the 3D area that no panel covers. */
export function FreeAreaNote({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="absolute grid place-items-center p-6 text-center" style={{ inset: 'var(--free-inset, 0px)' }}>
      <div className="max-w-sm">
        <p className="text-[14px] text-ink font-semibold">{title}</p>
        <div className="text-[12px] text-mute mt-1">{children}</div>
      </div>
    </div>
  );
}

/** Wind speed and direction; the arrow is turned through `ref` relative to the camera. */
export const WindChip = forwardRef<HTMLSpanElement, { speed: number; fromDeg: number; className: string; note?: string }>(function WindChip({ speed, fromDeg, className, note }, ref) {
  return (
    <div className={`absolute ${className} right-3 z-10 chip !bg-s1/95 text-[11px] gap-1.5 normal-case`} data-solid title="Wind: the arrow shows where the wind blows, as seen from the camera">
      <span ref={ref} className="inline-flex"><ArrowUp size={13} style={{ color: C.mist }} /></span>
      {speed.toFixed(1)} m/s from {Math.round(fromDeg)}°{note ? `, ${note}` : ''}
    </div>
  );
});

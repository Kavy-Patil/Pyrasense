// Keeps a run from playing while the map it is shown on is still loading, in 3D or in 2D. On a first visit the 3D landscape takes a
// while to arrive, and a run that played meanwhile would be nearly over before anybody saw it. The simulation itself knows nothing of
// this: it only decides when the next step is shown.

/** Milliseconds after which a run plays all the same when nothing more of the map arrives: a lost connection must not hold it for ever. */
export const STALL = 45_000;
/** How often a waiting run looks again, milliseconds. */
const LOOK = 120;

export class Stage {
  private heard: number | null = null; private held = false;

  /** A map begins to load. */
  loading(now = performance.now()) { this.heard = now; }
  /** A part of it has arrived. A run that has given up waiting is not stopped again. */
  more(now = performance.now()) { if (this.waits(now)) this.heard = now; }
  /** It is there, could not be opened, or nobody wants it any more. */
  ready() { this.heard = null; }
  /** Does a run have to wait? */
  waits(now = performance.now()) { return this.heard !== null && now - this.heard < STALL; }

  /** What the clock of a run does at a beat: take a step or not, and in how many milliseconds it asks again. pace: how long a step lasts. After waiting, the first picture gets its full time before the run moves on. */
  beat(pace: number, now = performance.now()): { step: boolean; after: number } {
    const wait = this.waits(now), step = !wait && !this.held;
    this.held = wait;
    return { step, after: wait ? LOOK : pace };
  }
}

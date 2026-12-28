// The minute that a picture of a run shows. The simulation goes in steps of ten minutes; the picture glides from one to the next instead
// of jumping. Sometimes it waits (for the first water, see Flights.until) and is behind afterwards: it catches up without a rush, or the
// fire would run away under water that is still falling.
export class Glide {
  /** the minute on the picture, and the one the simulation has reached */
  shown = 0; goal = 0;
  /** minutes that pass on the picture in one second; and how many the run plays in one second, 0 while it stands still */
  pace = 0; private plays = 0; private told = 0;

  /** At once to another minute. */
  jump(minute: number) { this.shown = this.goal = minute; this.pace = this.plays = 0; }
  /** The simulation has gone on. now: seconds. */
  follow(minute: number, now: number) {
    const secs = Math.min(2.4, Math.max(0.05, now - this.told));
    this.plays = (minute - this.goal) / secs;
    this.goal = minute;
    this.pace = Math.min((minute - this.shown) / secs, this.plays * CATCH);
    this.told = now;
  }
  /** A new step has been seen at this second: the next one counts from here. */
  mark(now: number) { this.told = now; }
  /** Minutes by which the picture is behind the simulation. */
  get behind() { return this.goal - this.shown; }
  /** Moves on by dt seconds, but not past the minute `wait`. pours: water is falling: the picture nearly stands still, unless it is far behind. */
  step(dt: number, now: number, wait = Infinity, pours = false): number {
    const left = this.goal - this.shown, go = Math.min(this.pace, pours && left < BEHIND ? SLOW : Infinity) * dt;
    this.shown = Math.max(this.shown, Math.min(wait, left <= go ? this.goal : this.shown + go));
    if (left <= 0) this.pace = 0;
    if (now - this.told > PAUSE) this.plays = 0;
    return this.shown;
  }
  /** The minute that the picture will show in so many seconds, if the run goes on as it does; the last `falls` seconds of them water is falling. */
  in(secs: number, falls = 0, wait = Infinity): number {
    const far = this.goal - this.shown, pace = far > this.plays * 3 ? this.plays * CATCH : this.plays, slow = far < BEHIND ? Math.min(pace, SLOW) : pace;
    return Math.max(this.shown, Math.min(wait, this.shown + pace * Math.max(0, secs - falls) + slow * Math.min(secs, falls)));
  }
}
/** How much faster than the run the picture goes when it is behind; and seconds without a new step after which the run stands still. */
const CATCH = 1.7, PAUSE = 4;
/** Seconds for which the picture keeps the fire it has while water is falling, at most. */
export const KEEPS = 7;
/** Minutes a second at most while water is falling, and minutes behind the simulation from which on the picture does not wait any more. */
const SLOW = 0.6, BEHIND = 75;

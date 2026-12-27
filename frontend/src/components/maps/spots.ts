// Places the Fire button of the maps goes to. Pure functions; placetest.ts checks them.
import type { AircraftView } from '../../sim/types';
import type { FireObservation, WildlifeAnomaly } from '../../types';

export interface Spot { row: number; col: number; text: string; /** cells across */ reach: number }

/**
 * Separate fires that still burn, the largest first. reached: cells a fire has got to, burning or burnt out; those that touch,
 * corners included, are one fire. burns: the ones burning now. The place is the middle of the whole fire, not of a part of its front.
 */
export function burningSpots(reached: (k: number) => boolean, burns: (k: number) => boolean, rows: number, cols: number): Spot[] {
  const seen = new Uint8Array(rows * cols), out: (Spot & { n: number })[] = [];
  for (let start = 0; start < rows * cols; start++) {
    if (seen[start] || !reached(start)) continue;
    const todo = [start];
    let n = 0, r0 = rows, r1 = 0, c0 = cols, c1 = 0;
    seen[start] = 1;
    while (todo.length) {
      const k = todo.pop()!, r = Math.floor(k / cols), c = k % cols;
      if (burns(k)) n++;
      r0 = Math.min(r0, r); r1 = Math.max(r1, r); c0 = Math.min(c0, c); c1 = Math.max(c1, c);
      for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++) for (let x = Math.max(0, c - 1); x <= Math.min(cols - 1, c + 1); x++) {
        const q = y * cols + x;
        if (!seen[q] && reached(q)) { seen[q] = 1; todo.push(q); }
      }
    }
    if (n) out.push({ row: (r0 + r1) / 2, col: (c0 + c1) / 2, reach: Math.max(r1 - r0, c1 - c0) + 1, text: n === 1 ? 'Fire, 1 cell burning' : `Fire, ${n} cells burning`, n });
  }
  return out.sort((a, b) => b.n - a.n).map(({ row, col, reach, text }) => ({ row, col, reach, text }));
}

/**
 * Places the Aircraft button goes to, those at work first: the cell an aircraft brings its water to, or the reservoir it waits at.
 * Aircraft at their base are left out: it lies beyond the map. doing: its state in words.
 */
export function airSpots(list: readonly AircraftView[], doing: (a: AircraftView) => string): (Spot & { id: string })[] {
  return list.flatMap((a) => {
    const text = `${a.name}, ${doing(a).toLowerCase()}, ${a.drops === 1 ? '1 load' : `${a.drops} loads`} so far`;
    if (a.target) return [{ id: a.id, row: a.target[0], col: a.target[1], reach: 7, text, first: 0 }];
    if (a.phase === 'watching') return [{ id: a.id, row: a.row, col: a.col, reach: 9, text, first: 0 }];
    return a.phase === 'waiting' || a.phase === 'refuel' ? [{ id: a.id, row: a.row, col: a.col, reach: 16, text, first: 1 }] : [];
  }).sort((a, b) => a.first - b.first).map(({ id, row, col, reach, text }) => ({ id, row, col, reach, text }));
}

/** Where a fire is possible on pages without a running fire: events an operator should look at first, then satellite detections by confidence. */
export function possibleFires(detections: readonly FireObservation[], anomalies: readonly WildlifeAnomaly[]): Spot[] {
  const rank = { verified_incident: 0, potential_fire: 1 } as Record<string, number>;
  return [
    ...anomalies.filter((a) => a.state in rank).sort((a, b) => rank[a.state] - rank[b.state]).map((a) => ({ row: a.location.row, col: a.location.col, reach: 6, text: `${a.id}, ${a.state === 'verified_incident' ? 'verified incident' : 'potential fire'}` })),
    ...[...detections].sort((a, b) => b.confidence_pct - a.confidence_pct).map((d) => ({ row: d.row, col: d.col, reach: 10, text: `Satellite detection, ${d.confidence_pct}% confidence` })),
  ];
}

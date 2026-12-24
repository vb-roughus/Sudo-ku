// Sudoku-Engine: Löser, Bewertung nach Lösungstechniken und Generator.
// Kein DOM – läuft im Browser, im Web Worker und unter Node (Tests).
//
// Ein Gitter ist ein Array aus 81 Zahlen (0 = leer), zeilenweise von oben links.

// ---------------------------------------------------------------------------
// Schwierigkeitsstufen
// ---------------------------------------------------------------------------
//
// Technik-Stufen ("Tier") des Logik-Lösers:
//   1  Versteckte Einer (eine Ziffer passt in einer Zeile/Spalte/Box nur an einen Ort)
//   2  Nackte Einer (in ein Feld passt nur noch eine Ziffer)
//   3  Block-Linien-Logik (Locked Candidates: Pointing und Claiming)
//   4  Paare und Drillinge (nackt und versteckt)
//   5  Vierlinge, X-Wing, XY-Wing, Schwertfisch
//   6  alles darüber (Ketten, Färben, Ausprobieren)
//
// `clues`   – angestrebte Zahl der Vorgaben (fehlt = so weit ausdünnen wie möglich)
// `maxTier` – schwerste Technik, die das Rätsel verlangen darf
// `minTier` – schwerste Technik, die das Rätsel mindestens verlangen muss

export const TIER_BEYOND = 6;

export const LEVELS = [
  { id: 1, name: 'Einsteiger', clues: 50, maxTier: 1, minTier: 0,
    hint: 'Rund 50 Vorgaben. Jede Ziffer findet sich durch einfaches Absuchen.' },
  { id: 2, name: 'Sehr leicht', clues: 45, maxTier: 1, minTier: 0,
    hint: 'Rund 45 Vorgaben. Absuchen von Zeilen, Spalten und Boxen genügt.' },
  { id: 3, name: 'Leicht', clues: 40, maxTier: 1, minTier: 0,
    hint: 'Rund 40 Vorgaben. Weiterhin nur einfaches Absuchen.' },
  { id: 4, name: 'Locker', clues: 36, maxTier: 1, minTier: 0,
    hint: 'Rund 36 Vorgaben. Man muss schon etwas länger suchen.' },
  { id: 5, name: 'Mittel', clues: 32, maxTier: 2, minTier: 0,
    hint: 'Rund 32 Vorgaben. Manchmal hilft es zu zählen, was in ein Feld noch passt.' },
  { id: 6, name: 'Knifflig', clues: 28, maxTier: 2, minTier: 2,
    hint: 'Unter 30 Vorgaben. Ohne Abzählen der Kandidaten geht es nicht mehr.' },
  { id: 7, name: 'Schwer', maxTier: 3, minTier: 3,
    hint: 'Verlangt Block-Linien-Logik: Kandidaten, die in einer Box auf einer Linie liegen.' },
  { id: 8, name: 'Sehr schwer', maxTier: 4, minTier: 4,
    hint: 'Verlangt Paare und Drillinge. Notizen sind jetzt Pflicht.' },
  { id: 9, name: 'Experte', maxTier: 5, minTier: 5,
    hint: 'Verlangt X-Wing, XY-Wing, Schwertfisch oder Vierlinge.' },
  { id: 10, name: 'Teuflisch', maxTier: TIER_BEYOND, minTier: TIER_BEYOND,
    hint: 'Geht über die Standardtechniken hinaus: Ketten, Färben und starke Nerven.' },
];

export const MIN_LEVEL = 1;
export const MAX_LEVEL = LEVELS.length;

export function clampLevel(level) {
  const n = Math.round(Number(level));
  if (!Number.isFinite(n)) return MIN_LEVEL;
  return Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, n));
}

// ---------------------------------------------------------------------------
// Geometrie
// ---------------------------------------------------------------------------

const ALL = 0x1ff;

const ROW_OF = new Uint8Array(81);
const COL_OF = new Uint8Array(81);
const BOX_OF = new Uint8Array(81);

/** 27 Einheiten zu je 9 Feldern: Zeilen 0–8, Spalten 9–17, Boxen 18–26. */
export const UNITS = [];
/** Für jedes Feld die 20 Felder, die es "sieht" (gleiche Zeile, Spalte oder Box). */
export const PEERS = [];

const SEES = new Uint8Array(81 * 81);

for (let i = 0; i < 81; i++) {
  ROW_OF[i] = (i / 9) | 0;
  COL_OF[i] = i % 9;
  BOX_OF[i] = ((ROW_OF[i] / 3) | 0) * 3 + ((COL_OF[i] / 3) | 0);
}
for (let u = 0; u < 27; u++) UNITS.push([]);
for (let i = 0; i < 81; i++) {
  UNITS[ROW_OF[i]].push(i);
  UNITS[9 + COL_OF[i]].push(i);
  UNITS[18 + BOX_OF[i]].push(i);
}
for (let i = 0; i < 81; i++) {
  const peers = [];
  for (let j = 0; j < 81; j++) {
    if (i === j) continue;
    if (ROW_OF[i] === ROW_OF[j] || COL_OF[i] === COL_OF[j] || BOX_OF[i] === BOX_OF[j]) {
      peers.push(j);
      SEES[i * 81 + j] = 1;
    }
  }
  PEERS.push(peers);
}

const POP = new Uint8Array(512);
for (let m = 1; m < 512; m++) POP[m] = POP[m >> 1] + (m & 1);

const bitOf = (digit) => 1 << (digit - 1);
/** Ziffer zum niedrigsten gesetzten Bit einer Maske. */
const lowDigit = (mask) => 32 - Math.clz32(mask & -mask);

/** Alle k-elementigen Auswahlen aus 0..n-1 (zwischengespeichert). */
const comboCache = new Map();
function combos(n, k) {
  const key = n * 16 + k;
  let list = comboCache.get(key);
  if (list) return list;
  list = [];
  const pick = [];
  const walk = (start) => {
    if (pick.length === k) {
      list.push(pick.slice());
      return;
    }
    for (let i = start; i <= n - (k - pick.length); i++) {
      pick.push(i);
      walk(i + 1);
      pick.pop();
    }
  };
  walk(0);
  comboCache.set(key, list);
  return list;
}

// ---------------------------------------------------------------------------
// Hilfen
// ---------------------------------------------------------------------------

/** Zufallsgenerator mit festem Startwert (für reproduzierbare Tests). */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(list, rng) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = list[i];
    list[i] = list[j];
    list[j] = tmp;
  }
  return list;
}

/** "530070000…" → [5, 3, 0, …]. Alles ausser 1–9 gilt als leer. */
export function parseGrid(text) {
  const grid = new Array(81).fill(0);
  const chars = String(text);
  for (let i = 0; i < 81 && i < chars.length; i++) {
    const code = chars.charCodeAt(i) - 48;
    grid[i] = code >= 1 && code <= 9 ? code : 0;
  }
  return grid;
}

export function gridToString(grid) {
  return Array.from(grid, (v) => (v >= 1 && v <= 9 ? v : 0)).join('');
}

export function countClues(grid) {
  let n = 0;
  for (let i = 0; i < 81; i++) if (grid[i]) n++;
  return n;
}

/** Stimmt das Gitter mit den Regeln überein (keine doppelte Ziffer in einer Einheit)? */
export function isConsistent(grid) {
  for (const unit of UNITS) {
    let seen = 0;
    for (const i of unit) {
      const d = grid[i];
      if (!d) continue;
      const b = bitOf(d);
      if (seen & b) return false;
      seen |= b;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Schneller Löser (Backtracking mit Bitmasken, kleinstes Feld zuerst)
// ---------------------------------------------------------------------------

function search(grid, limit, rng) {
  const g = Array.from(grid);
  const rowM = new Uint16Array(9);
  const colM = new Uint16Array(9);
  const boxM = new Uint16Array(9);
  for (let i = 0; i < 81; i++) {
    const d = g[i];
    if (!d) continue;
    const b = bitOf(d);
    if ((rowM[ROW_OF[i]] | colM[COL_OF[i]] | boxM[BOX_OF[i]]) & b) {
      return { count: 0, solution: null };
    }
    rowM[ROW_OF[i]] |= b;
    colM[COL_OF[i]] |= b;
    boxM[BOX_OF[i]] |= b;
  }

  let count = 0;
  let solution = null;

  const step = () => {
    let best = -1;
    let bestMask = 0;
    let bestN = 10;
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      const m = ALL & ~(rowM[ROW_OF[i]] | colM[COL_OF[i]] | boxM[BOX_OF[i]]);
      const n = POP[m];
      if (n === 0) return;
      if (n < bestN) {
        best = i;
        bestMask = m;
        bestN = n;
        if (n === 1) break;
      }
    }
    if (best < 0) {
      count++;
      if (!solution) solution = g.slice();
      return;
    }
    const r = ROW_OF[best];
    const c = COL_OF[best];
    const x = BOX_OF[best];
    const digits = [];
    for (let m = bestMask; m; m &= m - 1) digits.push(lowDigit(m));
    if (rng) shuffle(digits, rng);
    for (const d of digits) {
      const b = bitOf(d);
      g[best] = d;
      rowM[r] |= b;
      colM[c] |= b;
      boxM[x] |= b;
      step();
      g[best] = 0;
      rowM[r] &= ~b;
      colM[c] &= ~b;
      boxM[x] &= ~b;
      if (count >= limit) return;
    }
  };

  step();
  return { count, solution };
}

/** Zählt Lösungen, hört bei `limit` auf. 1 = eindeutig lösbar. */
export function countSolutions(grid, limit = 2) {
  return search(grid, limit, null).count;
}

/** Liefert eine Lösung oder null. */
export function solve(grid) {
  return search(grid, 1, null).solution;
}

/** Ein zufälliges, vollständig ausgefülltes Gitter. */
export function randomSolution(rng = Math.random) {
  return search(new Array(81).fill(0), 1, rng).solution;
}

// ---------------------------------------------------------------------------
// Logik-Löser: löst wie ein Mensch und merkt sich die schwerste Technik
// ---------------------------------------------------------------------------

class Logic {
  constructor(grid) {
    this.g = Array.from(grid);
    this.cand = new Uint16Array(81);
    this.left = 0;
    this.broken = false;
    for (let i = 0; i < 81; i++) {
      if (this.g[i]) continue;
      let used = 0;
      for (const p of PEERS[i]) if (this.g[p]) used |= bitOf(this.g[p]);
      this.cand[i] = ALL & ~used;
      if (!this.cand[i]) this.broken = true;
      this.left++;
    }
  }

  place(i, d) {
    const b = bitOf(d);
    this.g[i] = d;
    this.cand[i] = 0;
    this.left--;
    for (const p of PEERS[i]) {
      if (this.cand[p] & b) {
        this.cand[p] &= ~b;
        if (!this.cand[p] && !this.g[p]) this.broken = true;
      }
    }
  }

  hiddenSingle() {
    const { g, cand } = this;
    for (const unit of UNITS) {
      let once = 0;
      let multi = 0;
      for (const i of unit) {
        if (g[i]) continue;
        multi |= once & cand[i];
        once |= cand[i];
      }
      const singles = once & ~multi;
      if (!singles) continue;
      for (const i of unit) {
        if (!g[i] && cand[i] & singles) {
          this.place(i, lowDigit(cand[i] & singles));
          return true;
        }
      }
    }
    return false;
  }

  nakedSingle() {
    const { g, cand } = this;
    for (let i = 0; i < 81; i++) {
      if (!g[i] && POP[cand[i]] === 1) {
        this.place(i, lowDigit(cand[i]));
        return true;
      }
    }
    return false;
  }

  /** Pointing und Claiming: liegen alle Kandidaten einer Ziffer einer Einheit in einer zweiten, wird der Rest der zweiten bereinigt. */
  locked() {
    const { g, cand } = this;
    for (let u = 0; u < 27; u++) {
      const unit = UNITS[u];
      for (let d = 1; d <= 9; d++) {
        const b = bitOf(d);
        let n = 0;
        let row = -1;
        let col = -1;
        let box = -1;
        for (const i of unit) {
          if (g[i] || !(cand[i] & b)) continue;
          if (n === 0) {
            row = ROW_OF[i];
            col = COL_OF[i];
            box = BOX_OF[i];
          } else {
            if (row !== ROW_OF[i]) row = -1;
            if (col !== COL_OF[i]) col = -1;
            if (box !== BOX_OF[i]) box = -1;
          }
          n++;
        }
        if (n < 2) continue;
        const targets = [];
        if (u >= 18) {
          if (row >= 0) targets.push(row);
          if (col >= 0) targets.push(9 + col);
        } else if (box >= 0) {
          targets.push(18 + box);
        }
        for (const t of targets) {
          let changed = false;
          for (const i of UNITS[t]) {
            if (g[i] || !(cand[i] & b)) continue;
            const inSource = u < 9 ? ROW_OF[i] === u : u < 18 ? COL_OF[i] === u - 9 : BOX_OF[i] === u - 18;
            if (inSource) continue;
            cand[i] &= ~b;
            changed = true;
          }
          if (changed) return true;
        }
      }
    }
    return false;
  }

  /** k Felder einer Einheit teilen sich genau k Kandidaten. */
  nakedSubset(k) {
    const { g, cand } = this;
    for (const unit of UNITS) {
      const cells = [];
      let open = 0;
      for (const i of unit) {
        if (g[i]) continue;
        open++;
        if (POP[cand[i]] <= k) cells.push(i);
      }
      if (cells.length < k || open <= k) continue;
      for (const combo of combos(cells.length, k)) {
        let union = 0;
        for (const c of combo) union |= cand[cells[c]];
        if (POP[union] !== k) continue;
        let changed = false;
        for (const i of unit) {
          if (g[i] || !(cand[i] & union)) continue;
          let inCombo = false;
          for (const c of combo) if (cells[c] === i) inCombo = true;
          if (inCombo) continue;
          cand[i] &= ~union;
          changed = true;
        }
        if (changed) return true;
      }
    }
    return false;
  }

  /** k Ziffern einer Einheit kommen nur in denselben k Feldern vor. */
  hiddenSubset(k) {
    const { g, cand } = this;
    const pos = new Uint16Array(10);
    for (const unit of UNITS) {
      pos.fill(0);
      for (let p = 0; p < 9; p++) {
        const i = unit[p];
        if (g[i]) continue;
        for (let m = cand[i]; m; m &= m - 1) pos[lowDigit(m)] |= 1 << p;
      }
      const digits = [];
      for (let d = 1; d <= 9; d++) {
        const n = POP[pos[d]];
        if (n >= 1 && n <= k) digits.push(d);
      }
      if (digits.length < k) continue;
      for (const combo of combos(digits.length, k)) {
        let where = 0;
        let keep = 0;
        for (const c of combo) {
          where |= pos[digits[c]];
          keep |= bitOf(digits[c]);
        }
        if (POP[where] !== k) continue;
        let changed = false;
        for (let p = 0; p < 9; p++) {
          if (!(where & (1 << p))) continue;
          const i = unit[p];
          if (cand[i] & ~keep) {
            cand[i] &= keep;
            changed = true;
          }
        }
        if (changed) return true;
      }
    }
    return false;
  }

  /** X-Wing (n = 2) und Schwertfisch (n = 3), zeilen- und spaltenweise. */
  fish(n) {
    const { g, cand } = this;
    const lines = new Uint16Array(9);
    for (let d = 1; d <= 9; d++) {
      const b = bitOf(d);
      for (let byCols = 0; byCols < 2; byCols++) {
        const index = byCols ? (line, cross) => cross * 9 + line : (line, cross) => line * 9 + cross;
        const eligible = [];
        for (let line = 0; line < 9; line++) {
          let mask = 0;
          for (let cross = 0; cross < 9; cross++) {
            const i = index(line, cross);
            if (!g[i] && cand[i] & b) mask |= 1 << cross;
          }
          lines[line] = mask;
          if (POP[mask] >= 2 && POP[mask] <= n) eligible.push(line);
        }
        if (eligible.length < n) continue;
        for (const combo of combos(eligible.length, n)) {
          let cover = 0;
          let inSet = 0;
          for (const c of combo) {
            cover |= lines[eligible[c]];
            inSet |= 1 << eligible[c];
          }
          if (POP[cover] !== n) continue;
          let changed = false;
          for (let line = 0; line < 9; line++) {
            if (inSet & (1 << line)) continue;
            for (let cross = 0; cross < 9; cross++) {
              if (!(cover & (1 << cross))) continue;
              const i = index(line, cross);
              if (!g[i] && cand[i] & b) {
                cand[i] &= ~b;
                changed = true;
              }
            }
          }
          if (changed) return true;
        }
      }
    }
    return false;
  }

  /** XY-Wing: Drehpunkt {x,y} mit zwei Flügeln {x,z} und {y,z}. */
  xyWing() {
    const { g, cand } = this;
    for (let pivot = 0; pivot < 81; pivot++) {
      const a = cand[pivot];
      if (g[pivot] || POP[a] !== 2) continue;
      const wings = [];
      for (const p of PEERS[pivot]) {
        if (!g[p] && POP[cand[p]] === 2 && POP[cand[p] & a] === 1) wings.push(p);
      }
      for (let s = 0; s < wings.length; s++) {
        for (let t = s + 1; t < wings.length; t++) {
          const w1 = wings[s];
          const w2 = wings[t];
          const z = cand[w1] & cand[w2];
          if (POP[z] !== 1 || z & a) continue;
          if (((cand[w1] | cand[w2]) & a) !== a) continue;
          let changed = false;
          for (const i of PEERS[w1]) {
            if (i === pivot || i === w2 || g[i] || !(cand[i] & z)) continue;
            if (!SEES[i * 81 + w2]) continue;
            cand[i] &= ~z;
            changed = true;
          }
          if (changed) return true;
        }
      }
    }
    return false;
  }
}

const TECHNIQUES = [
  [1, (s) => s.hiddenSingle()],
  [2, (s) => s.nakedSingle()],
  [3, (s) => s.locked()],
  [4, (s) => s.nakedSubset(2)],
  [4, (s) => s.hiddenSubset(2)],
  [4, (s) => s.nakedSubset(3)],
  [4, (s) => s.hiddenSubset(3)],
  [5, (s) => s.fish(2)],
  [5, (s) => s.xyWing()],
  [5, (s) => s.nakedSubset(4)],
  [5, (s) => s.hiddenSubset(4)],
  [5, (s) => s.fish(3)],
];

/**
 * Löst so weit wie möglich mit Techniken bis `maxTier`.
 * Es wird immer die einfachste anwendbare Technik genommen; `tier` ist deshalb
 * die schwerste Technik, die das Rätsel wirklich verlangt.
 */
export function logicSolve(grid, maxTier = TIER_BEYOND - 1) {
  const s = new Logic(grid);
  let tier = 0;
  outer: while (s.left > 0 && !s.broken) {
    for (const [t, apply] of TECHNIQUES) {
      if (t > maxTier) break;
      if (apply(s)) {
        if (t > tier) tier = t;
        continue outer;
      }
    }
    break;
  }
  return { solved: s.left === 0 && !s.broken, tier, grid: s.g, candidates: s.cand };
}

/** Schwerste nötige Technik (1–5) oder 6, wenn die Standardtechniken nicht reichen. */
export function rate(grid) {
  const result = logicSolve(grid);
  return result.solved ? result.tier : TIER_BEYOND;
}

// ---------------------------------------------------------------------------
// Generator
// ---------------------------------------------------------------------------

function dig(solution, spec, rng) {
  const puzzle = solution.slice();
  let clues = 81;
  const target = spec.clues ?? 0;
  const stillFine =
    spec.maxTier >= TIER_BEYOND
      ? (p) => countSolutions(p, 2) === 1
      : (p) => logicSolve(p, spec.maxTier).solved;

  // Erst punktsymmetrische Paare entfernen (sieht gedruckt aus) …
  const half = shuffle(Array.from({ length: 41 }, (_, i) => i), rng);
  for (const i of half) {
    const j = 80 - i;
    const size = i === j ? 1 : 2;
    if (clues - size < target) continue;
    const a = puzzle[i];
    const b = puzzle[j];
    puzzle[i] = 0;
    puzzle[j] = 0;
    if (stillFine(puzzle)) {
      clues -= size;
    } else {
      puzzle[i] = a;
      puzzle[j] = b;
    }
  }

  // … dann einzelne Felder, bis das Ziel erreicht ist oder nichts mehr geht.
  if (clues > target) {
    const all = shuffle(Array.from({ length: 81 }, (_, i) => i), rng);
    for (const i of all) {
      if (clues <= target) break;
      if (!puzzle[i]) continue;
      const a = puzzle[i];
      puzzle[i] = 0;
      if (stillFine(puzzle)) clues--;
      else puzzle[i] = a;
    }
  }
  return puzzle;
}

/** 0 = passt genau zur Stufe; je grösser, desto weiter daneben. */
function mismatch(spec, tier, clues) {
  let score = 0;
  if (tier > spec.maxTier) score += 100 * (tier - spec.maxTier);
  if (tier < spec.minTier) score += 10 * (spec.minTier - tier);
  if (spec.clues) score += Math.max(0, clues - spec.clues - 1);
  return score;
}

/**
 * Erzeugt ein eindeutig lösbares Rätsel für die Stufe 1–10.
 * Findet sich innerhalb von `timeBudgetMs` kein genau passendes, kommt das beste bisherige zurück.
 */
export function generate(level, { rng = Math.random, timeBudgetMs = 2500, now = Date.now } = {}) {
  const spec = LEVELS[clampLevel(level) - 1];
  const deadline = now() + timeBudgetMs;
  let best = null;
  let attempts = 0;
  do {
    attempts++;
    const solution = randomSolution(rng);
    const puzzle = dig(solution, spec, rng);
    const tier = rate(puzzle);
    const clues = countClues(puzzle);
    const score = mismatch(spec, tier, clues);
    if (!best || score < best.score) best = { puzzle, solution, tier, clues, score };
  } while (best.score > 0 && now() < deadline);

  return {
    level: spec.id,
    puzzle: gridToString(best.puzzle),
    solution: gridToString(best.solution),
    tier: best.tier,
    clues: best.clues,
    exact: best.score === 0,
    attempts,
  };
}

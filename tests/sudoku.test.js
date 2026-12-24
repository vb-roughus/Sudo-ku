import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LEVELS,
  MAX_LEVEL,
  PEERS,
  TIER_BEYOND,
  UNITS,
  clampLevel,
  countClues,
  countSolutions,
  generate,
  gridToString,
  isConsistent,
  logicSolve,
  parseGrid,
  randomSolution,
  rate,
  seededRandom,
  solve,
} from '../app/src/main/assets/www/js/sudoku.js';

const CLASSIC =
  '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
const CLASSIC_SOLVED =
  '534678912672195348198342567859761423426853791713924856961537284287419635345286179';

test('Geometrie: 27 Einheiten, 20 Nachbarn pro Feld', () => {
  assert.equal(UNITS.length, 27);
  for (const unit of UNITS) assert.equal(new Set(unit).size, 9);
  assert.equal(PEERS.length, 81);
  for (let i = 0; i < 81; i++) {
    assert.equal(PEERS[i].length, 20);
    assert.ok(!PEERS[i].includes(i));
  }
});

test('parseGrid und gridToString sind umkehrbar', () => {
  assert.equal(gridToString(parseGrid(CLASSIC)), CLASSIC);
  assert.equal(gridToString(parseGrid(CLASSIC.replaceAll('0', '.'))), CLASSIC);
  assert.equal(parseGrid('12').length, 81);
});

test('clampLevel hält die Stufe im gültigen Bereich', () => {
  assert.equal(clampLevel(0), 1);
  assert.equal(clampLevel(99), MAX_LEVEL);
  assert.equal(clampLevel('4'), 4);
  assert.equal(clampLevel(undefined), 1);
  assert.equal(clampLevel(3.4), 3);
});

test('solve löst ein bekanntes Rätsel', () => {
  assert.equal(gridToString(solve(parseGrid(CLASSIC))), CLASSIC_SOLVED);
  assert.equal(countSolutions(parseGrid(CLASSIC)), 1);
});

test('countSolutions erkennt mehrdeutige und unlösbare Gitter', () => {
  assert.equal(countSolutions(new Array(81).fill(0), 2), 2);
  const clash = parseGrid(CLASSIC);
  clash[2] = 5; // zweite 5 in der ersten Zeile
  assert.equal(countSolutions(clash), 0);
  assert.equal(isConsistent(clash), false);
  assert.equal(solve(clash), null);
});

test('randomSolution liefert ein vollständiges, regelkonformes Gitter', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const grid = randomSolution(seededRandom(seed));
    assert.equal(countClues(grid), 81);
    assert.ok(isConsistent(grid));
  }
});

test('gleicher Startwert, gleiches Rätsel', () => {
  const a = generate(7, { rng: seededRandom(42) });
  const b = generate(7, { rng: seededRandom(42) });
  assert.equal(a.puzzle, b.puzzle);
  assert.equal(a.solution, b.solution);
});

test('Logik-Löser löst das bekannte Rätsel nur mit Einern', () => {
  const result = logicSolve(parseGrid(CLASSIC));
  assert.ok(result.solved);
  assert.equal(gridToString(result.grid), CLASSIC_SOLVED);
  assert.ok(result.tier <= 2);
});

for (const spec of LEVELS) {
  test(`Stufe ${spec.id} (${spec.name}): eindeutig lösbar und passend schwer`, () => {
    for (let run = 0; run < 12; run++) {
      const made = generate(spec.id, { rng: seededRandom(spec.id * 7919 + run), timeBudgetMs: 20000 });
      const puzzle = parseGrid(made.puzzle);

      assert.equal(made.level, spec.id);
      assert.equal(countSolutions(puzzle, 2), 1, 'genau eine Lösung');
      assert.equal(gridToString(solve(puzzle)), made.solution);
      assert.equal(made.clues, countClues(puzzle));
      assert.ok(made.exact, 'passt genau zur Stufe');

      // Vorgaben stehen an denselben Stellen wie in der Lösung.
      for (let i = 0; i < 81; i++) {
        if (puzzle[i]) assert.equal(String(puzzle[i]), made.solution[i]);
      }

      const tier = rate(puzzle);
      assert.equal(tier, made.tier);
      assert.ok(tier <= spec.maxTier, `höchstens Technik ${spec.maxTier}, war ${tier}`);
      assert.ok(tier >= spec.minTier, `mindestens Technik ${spec.minTier}, war ${tier}`);
      if (spec.clues) {
        assert.ok(made.clues >= spec.clues && made.clues <= spec.clues + 1, `Vorgaben: ${made.clues}`);
      }
      if (spec.minTier > 1 && spec.minTier < TIER_BEYOND) {
        assert.equal(logicSolve(puzzle, spec.minTier - 1).solved, false, 'leichtere Techniken reichen nicht');
        assert.equal(logicSolve(puzzle, spec.maxTier).solved, true);
      }
    }
  });
}

test('Schwierigkeit steigt mit der Stufe', () => {
  const clues = LEVELS.filter((l) => l.clues).map((l) => l.clues);
  assert.deepEqual(clues, [...clues].sort((a, b) => b - a));
  for (let i = 1; i < LEVELS.length; i++) {
    assert.ok(LEVELS[i].maxTier >= LEVELS[i - 1].maxTier);
    assert.ok(LEVELS[i].minTier >= LEVELS[i - 1].minTier);
  }
});

test('Logik-Löser schliesst nie die richtige Ziffer aus', () => {
  // Auch wenn er stecken bleibt, muss alles bisher Abgeleitete zur Lösung passen.
  for (let run = 0; run < 60; run++) {
    const made = generate(10, { rng: seededRandom(5000 + run) });
    const result = logicSolve(parseGrid(made.puzzle));
    for (let i = 0; i < 81; i++) {
      const right = Number(made.solution[i]);
      if (result.grid[i]) assert.equal(result.grid[i], right);
      else assert.ok(result.candidates[i] & (1 << (right - 1)), `Feld ${i} verlor die ${right}`);
    }
  }
});

// Sudo-ku – Oberfläche und Spielablauf.

import { LEVELS, MAX_LEVEL, PEERS, clampLevel, generate, parseGrid } from './sudoku.js';

const STORAGE_KEY = 'sudo-ku:v1';
const HISTORY_LIMIT = 400;

const $ = (id) => document.getElementById(id);
const ui = {
  app: $('app'),
  board: $('board'),
  toast: $('toast'),
  timer: $('timer'),
  levelButton: $('level-button'),
  levelText: $('level-text'),
  practice: $('practice'),
  digitFirst: $('digit-first'),
  undo: $('undo'),
  erase: $('erase'),
  notes: $('notes'),
  newGame: $('new'),
  pad: $('pad'),
  newDialog: $('new-dialog'),
  newForm: $('new-form'),
  levelOptions: $('level-options'),
  levelName: $('level-name'),
  levelHint: $('level-hint'),
  auto: $('auto'),
  newWarn: $('new-warn'),
  newCancel: $('new-cancel'),
  wonDialog: $('won-dialog'),
  wonSummary: $('won-summary'),
  wonNext: $('won-next'),
  wonOther: $('won-other'),
  wonStay: $('won-stay'),
  wonGo: $('won-go'),
};

// ---------------------------------------------------------------------------
// Zustand
// ---------------------------------------------------------------------------

const state = {
  level: 1, // Stufe für das nächste neue Spiel
  auto: true, // nach jedem gelösten Rätsel eine Stufe höher
  practice: false, // Übungsmodus: Einträge grün/rot hinterlegen
  digitFirst: false, // Eingabe: erst die Ziffer wählen, dann die Felder antippen
  solved: 0, // gelöste Rätsel insgesamt
  game: null,
};

/** "Ziffer zuerst": Der Radiergummi lässt sich wie eine zehnte Ziffer in die Hand nehmen. */
const ERASER = 10;

let selected = -1;
let armed = 0; // bei "Ziffer zuerst": gewählte Ziffer 1–9, ERASER oder 0 für nichts
let notesMode = false;
let loading = true;
let popCell = -1;
let toastTimer = 0;
let lastTick = Date.now();

const cells = [];
const digitButtons = [];
const peerOf = PEERS.map((list) => new Set(list));

const levelLabel = (level) => `${level} · ${LEVELS[level - 1].name}`;
const bit = (digit) => 1 << (digit - 1);

function newGameState(level, made) {
  return {
    level,
    puzzle: made.puzzle,
    solution: made.solution,
    values: parseGrid(made.puzzle),
    notes: new Array(81).fill(0),
    elapsed: 0, // Millisekunden
    solved: false,
    history: [],
  };
}

function isGiven(i) {
  return state.game.puzzle[i] !== '0';
}

function hasProgress() {
  const g = state.game;
  if (!g || g.solved) return false;
  for (let i = 0; i < 81; i++) {
    if (g.notes[i] || (g.values[i] && !isGiven(i))) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Speichern und Laden
// ---------------------------------------------------------------------------

// In der Android-App legt die native Hülle den Spielstand zusätzlich in den App-Einstellungen ab.
// Das übersteht auch ein hartes Beenden; localStorage bleibt als zweite Ablage (und für den Browser).
const nativeStore = window.SudokuStore;

// Leichtes Tippgefühl: in der App über die native Hülle (folgt der Systemeinstellung für
// Berührungs-Feedback), im Browser per Vibration, wo es die gibt.
const nativeHaptics = window.SudokuHaptics;

function haptic() {
  try {
    if (nativeHaptics) nativeHaptics.tick();
    else navigator.vibrate?.(8);
  } catch {
    // Ohne Haptik geht es auch.
  }
}

function save() {
  const json = JSON.stringify(state);
  try {
    nativeStore?.save(json);
  } catch {
    // dann eben nur localStorage
  }
  try {
    localStorage.setItem(STORAGE_KEY, json);
  } catch {
    // Ohne Speicher läuft das Spiel trotzdem, nur eben nicht über einen Neustart hinweg.
  }
}

function readSaved() {
  try {
    const json = nativeStore?.load();
    if (json) return JSON.parse(json);
  } catch {
    // weiter mit localStorage
  }
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
  } catch {
    return null;
  }
}

function validGame(g) {
  const digits = /^[0-9]{81}$/;
  return (
    g &&
    typeof g === 'object' &&
    digits.test(g.puzzle) &&
    /^[1-9]{81}$/.test(g.solution) &&
    Array.isArray(g.values) &&
    g.values.length === 81 &&
    g.values.every((v) => Number.isInteger(v) && v >= 0 && v <= 9) &&
    Array.isArray(g.notes) &&
    g.notes.length === 81 &&
    g.notes.every((n) => Number.isInteger(n) && n >= 0 && n < 512) &&
    Array.isArray(g.history)
  );
}

function load() {
  const saved = readSaved();
  if (!saved || typeof saved !== 'object') return;
  state.level = clampLevel(saved.level);
  state.auto = saved.auto !== false;
  state.practice = saved.practice === true;
  state.digitFirst = saved.digitFirst === true;
  state.solved = Number.isInteger(saved.solved) && saved.solved > 0 ? saved.solved : 0;
  if (validGame(saved.game)) {
    const g = saved.game;
    state.game = {
      level: clampLevel(g.level),
      puzzle: g.puzzle,
      solution: g.solution,
      values: g.values.map((v, i) => (g.puzzle[i] !== '0' ? Number(g.puzzle[i]) : v)),
      notes: g.notes.slice(),
      elapsed: Number.isFinite(g.elapsed) && g.elapsed > 0 ? g.elapsed : 0,
      solved: g.solved === true,
      history: g.history.filter((entry) => Array.isArray(entry) && entry.length % 3 === 0).slice(-HISTORY_LIMIT),
    };
  }
}

// ---------------------------------------------------------------------------
// Aufbau der Oberfläche
// ---------------------------------------------------------------------------

function buildBoard() {
  for (let i = 0; i < 81; i++) {
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'cell';
    const row = Math.floor(i / 9);
    const col = i % 9;
    cell.style.setProperty('--r', row);
    cell.style.setProperty('--c', col);
    // Jede Handschrift kippt ein wenig – pro Feld immer gleich.
    cell.style.setProperty('--tilt', `${((i * 37) % 9) - 4}deg`);
    cell.addEventListener('click', () => tapCell(i));
    ui.board.append(cell);
    cells.push(cell);
  }
}

function buildPad() {
  for (let d = 1; d <= 9; d++) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'digit';
    const digit = document.createElement('span');
    digit.className = 'd';
    digit.textContent = d;
    const left = document.createElement('span');
    left.className = 'left';
    button.append(digit, left);
    button.addEventListener('click', () => tapDigit(d));
    ui.pad.append(button);
    digitButtons.push(button);
  }
}

function buildLevelOptions() {
  for (const level of LEVELS) {
    const label = document.createElement('label');
    label.className = 'lv';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'level';
    radio.value = level.id;
    radio.id = `level-${level.id}`;
    radio.setAttribute('aria-label', `Stufe ${level.id}, ${level.name}`);
    radio.addEventListener('change', () => showLevelInfo(level.id));
    const face = document.createElement('span');
    face.textContent = level.id;
    label.append(radio, face);
    ui.levelOptions.append(label);
  }
}

function showLevelInfo(level) {
  ui.levelName.textContent = `Stufe ${levelLabel(level)}`;
  ui.levelHint.textContent = LEVELS[level - 1].hint;
}

// ---------------------------------------------------------------------------
// Darstellung
// ---------------------------------------------------------------------------

function formatTime(ms) {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function describeCell(i, value, notes, given, mark) {
  const where = `Zeile ${Math.floor(i / 9) + 1}, Spalte ${(i % 9) + 1}`;
  if (given) return `${where}: Vorgabe ${value}`;
  if (value) return `${where}: Eintrag ${value}${mark ? `, ${mark}` : ''}`;
  if (notes) {
    const list = [];
    for (let d = 1; d <= 9; d++) if (notes & bit(d)) list.push(d);
    return `${where}: Notizen ${list.join(', ')}`;
  }
  return `${where}: leer`;
}

function fillCell(cell, value, notes, pop, hit) {
  cell.textContent = '';
  if (value) {
    const span = document.createElement('span');
    span.className = pop ? 'val pop' : 'val';
    span.textContent = value;
    cell.append(span);
  } else if (notes) {
    const grid = document.createElement('span');
    grid.className = 'notes';
    for (let d = 1; d <= 9; d++) {
      const mark = document.createElement('span');
      if (notes & bit(d)) mark.textContent = d;
      if (d === hit) mark.className = 'hit';
      grid.append(mark);
    }
    cell.append(grid);
  }
}

function render() {
  const g = state.game;
  const active = Boolean(g) && !loading;
  ui.app.classList.toggle('is-loading', !active);
  ui.app.classList.toggle('notes-on', notesMode);
  ui.app.classList.toggle('digit-first', state.digitFirst);
  ui.board.classList.toggle('won', active && g.solved);

  const shownLevel = active ? g.level : state.level;
  ui.levelText.textContent = levelLabel(shownLevel);
  ui.levelButton.setAttribute(
    'aria-label',
    `Stufe ${shownLevel}, ${LEVELS[shownLevel - 1].name}. Schwierigkeit ändern`,
  );
  ui.timer.textContent = formatTime(active ? g.elapsed : 0);

  // Die Ziffer, um die es gerade geht: die gewählte ("Ziffer zuerst") oder die im gewählten Feld.
  const armedDigit = active && armed >= 1 && armed <= 9 ? armed : 0;
  const focusDigit = armedDigit || (active && selected >= 0 ? g.values[selected] : 0);
  const counts = new Array(10).fill(0);

  for (let i = 0; i < 81; i++) {
    const cell = cells[i];
    const value = active ? g.values[i] : 0;
    const notes = active ? g.notes[i] : 0;
    const given = active && isGiven(i);
    if (value) counts[value]++;

    const hit = focusDigit && notes & bit(focusDigit) ? focusDigit : 0;
    const key = `${given ? 'g' : 'u'}${value}:${notes}:${hit}`;
    if (cell.dataset.key !== key) {
      fillCell(cell, value, notes, i === popCell, hit);
      cell.dataset.key = key;
    }

    let mark = '';
    let cls = 'cell';
    if (given) cls += ' given';
    else if (value) cls += ' user';
    if (i === selected) cls += ' sel';
    else if (selected >= 0 && peerOf[selected].has(i)) cls += ' peer';
    if (focusDigit && value === focusDigit && i !== selected) cls += ' same';
    if (state.practice && value && !given) {
      const right = String(value) === g.solution[i];
      cls += right ? ' ok' : ' bad';
      mark = right ? 'richtig' : 'falsch';
    }
    cell.className = cls;
    cell.tabIndex = i === (selected >= 0 ? selected : 0) ? 0 : -1;
    cell.setAttribute('aria-label', describeCell(i, value, notes, given, mark));
    if (i === selected) cell.setAttribute('aria-current', 'true');
    else cell.removeAttribute('aria-current');
  }
  popCell = -1;

  for (let d = 1; d <= 9; d++) {
    const button = digitButtons[d - 1];
    const left = Math.max(0, 9 - counts[d]);
    button.classList.toggle('done', active && left === 0);
    button.classList.toggle('armed', armedDigit === d);
    button.lastElementChild.textContent = active ? left : '';
    button.setAttribute('aria-label', notesMode ? `Notiz ${d}` : `${d}, noch ${left} offen`);
    if (state.digitFirst) button.setAttribute('aria-pressed', String(armedDigit === d));
    else button.removeAttribute('aria-pressed');
  }

  const playing = active && !g.solved;
  const editable = playing && selected >= 0 && !isGiven(selected);
  ui.undo.disabled = !playing || g.history.length === 0;
  if (state.digitFirst) {
    ui.erase.disabled = !playing;
    ui.erase.setAttribute('aria-pressed', String(playing && armed === ERASER));
  } else {
    ui.erase.disabled = !editable || (!g.values[selected] && !g.notes[selected]);
    ui.erase.removeAttribute('aria-pressed');
  }
  ui.notes.disabled = !playing;
  ui.notes.setAttribute('aria-pressed', String(notesMode));

  ui.practice.checked = state.practice;
  ui.digitFirst.checked = state.digitFirst;
}

function toast(message) {
  clearTimeout(toastTimer);
  ui.toast.textContent = message;
  ui.toast.classList.add('show');
  toastTimer = setTimeout(hideToast, 4200);
}

function hideToast() {
  clearTimeout(toastTimer);
  ui.toast.classList.remove('show');
}

// ---------------------------------------------------------------------------
// Spielzüge
// ---------------------------------------------------------------------------

/** Tipp auf ein Feld: wählt es aus – oder trägt bei "Ziffer zuerst" gleich die gewählte Ziffer ein. */
function tapCell(i) {
  const g = state.game;
  if (!g || loading) return;
  if (state.digitFirst && armed && !g.solved) {
    if (armed === ERASER) wipe(i);
    else write(i, armed);
    return;
  }
  selected = i;
  render();
}

/** Tipp auf eine Ziffer: trägt sie ins gewählte Feld ein – oder nimmt sie bei "Ziffer zuerst" in die Hand. */
function tapDigit(digit) {
  const g = state.game;
  if (!g || loading || g.solved) return;
  if (state.digitFirst) {
    armed = armed === digit ? 0 : digit;
    selected = -1;
    haptic();
    hideToast();
    render();
    return;
  }
  if (selected < 0) {
    toast('Tippe zuerst auf ein Feld.');
    return;
  }
  write(selected, digit);
}

function tapErase() {
  const g = state.game;
  if (!g || loading || g.solved) return;
  if (state.digitFirst) {
    armed = armed === ERASER ? 0 : ERASER;
    selected = -1;
    hideToast();
    render();
    return;
  }
  if (selected >= 0) wipe(selected);
}

function move(key) {
  if (!state.game || loading) return;
  let row = selected >= 0 ? Math.floor(selected / 9) : 4;
  let col = selected >= 0 ? selected % 9 : 4;
  if (selected >= 0) {
    if (key === 'ArrowUp') row = (row + 8) % 9;
    if (key === 'ArrowDown') row = (row + 1) % 9;
    if (key === 'ArrowLeft') col = (col + 8) % 9;
    if (key === 'ArrowRight') col = (col + 1) % 9;
  }
  selected = row * 9 + col;
  render();
  cells[selected].focus();
}

/** Merkt sich den alten Stand eines Felds für "Rückgängig". */
function remember(entry, i) {
  const g = state.game;
  entry.push(i, g.values[i], g.notes[i]);
}

function commit(entry) {
  const g = state.game;
  g.history.push(entry);
  if (g.history.length > HISTORY_LIMIT) g.history.shift();
  hideToast();
  save();
  render();
}

/** Trägt eine Ziffer ein (oder nimmt sie wieder weg) bzw. schaltet im Notizmodus eine Notiz um. */
function write(i, digit) {
  const g = state.game;
  if (isGiven(i)) return;

  const entry = [];
  const asNote = notesMode;
  if (asNote) {
    if (g.values[i]) return;
    remember(entry, i);
    g.notes[i] ^= bit(digit);
  } else {
    remember(entry, i);
    if (g.values[i] === digit) {
      g.values[i] = 0;
    } else {
      g.values[i] = digit;
      g.notes[i] = 0;
      popCell = i;
      // Die Ziffer steht jetzt fest – Notizen dazu in Zeile, Spalte und Box sind überholt.
      for (const p of PEERS[i]) {
        if (g.notes[p] & bit(digit)) {
          remember(entry, p);
          g.notes[p] &= ~bit(digit);
        }
      }
    }
  }
  haptic();
  commit(entry);
  if (!asNote) checkFinished();
}

/** Radiert Eintrag und Notizen eines Felds. */
function wipe(i) {
  const g = state.game;
  if (isGiven(i) || (!g.values[i] && !g.notes[i])) return;
  const entry = [];
  remember(entry, i);
  g.values[i] = 0;
  g.notes[i] = 0;
  commit(entry);
}

function undo() {
  const g = state.game;
  if (!g || loading || g.solved || g.history.length === 0) return;
  const entry = g.history.pop();
  for (let k = entry.length - 3; k >= 0; k -= 3) {
    const i = entry[k];
    g.values[i] = entry[k + 1];
    g.notes[i] = entry[k + 2];
  }
  selected = state.digitFirst && armed ? -1 : entry[0];
  hideToast();
  save();
  render();
}

function toggleNotes() {
  if (!state.game || loading || state.game.solved) return;
  notesMode = !notesMode;
  render();
}

function setPractice(on) {
  state.practice = on;
  save();
  render();
  if (on) toast('Übungsmodus an: Richtige Einträge sind grün hinterlegt, falsche rot.');
  else hideToast();
}

function setDigitFirst(on) {
  state.digitFirst = on;
  armed = 0;
  selected = -1;
  save();
  render();
  toast(
    on
      ? 'Ziffer zuerst: Wähle unten eine Ziffer und tippe dann die Felder an.'
      : 'Feld zuerst: Tippe ein Feld an und dann die Ziffer.',
  );
}

function checkFinished() {
  const g = state.game;
  if (g.values.includes(0)) return;
  const wrong = g.values.filter((v, i) => String(v) !== g.solution[i]).length;
  if (wrong === 0) {
    win();
  } else if (state.practice) {
    toast('Noch nicht gelöst. Die rot hinterlegten Einträge stimmen nicht.');
  } else {
    toast('Noch nicht gelöst – irgendwo steckt ein Fehler. Der Übungsmodus zeigt dir, wo.');
  }
}

function win() {
  const g = state.game;
  g.solved = true;
  g.history = [];
  state.solved++;
  state.level = state.auto ? Math.min(MAX_LEVEL, g.level + 1) : g.level;
  notesMode = false;
  selected = -1;
  armed = 0;
  save();
  render();
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  setTimeout(openWonDialog, calm ? 150 : 1300);
}

// ---------------------------------------------------------------------------
// Neues Spiel
// ---------------------------------------------------------------------------

function startGame(level) {
  level = clampLevel(level);
  state.level = level;
  state.game = null;
  selected = -1;
  armed = 0;
  notesMode = false;
  loading = true;
  hideToast();
  save();
  render();
  // Erst zeichnen lassen, dann rechnen: schwere Rätsel brauchen einen Moment.
  setTimeout(() => {
    try {
      state.game = newGameState(level, generate(level));
    } catch (error) {
      console.error(error);
      toast('Das Rätsel konnte nicht erstellt werden. Tippe auf «Neues Spiel».');
    }
    loading = false;
    lastTick = Date.now();
    save();
    render();
  }, 30);
}

function openNewDialog() {
  if (ui.wonDialog.open) ui.wonDialog.close();
  const level = state.game && !state.game.solved ? state.game.level : state.level;
  for (const radio of ui.levelOptions.querySelectorAll('input')) {
    radio.checked = Number(radio.value) === level;
  }
  showLevelInfo(level);
  ui.auto.checked = state.auto;
  ui.newWarn.hidden = !hasProgress();
  if (!ui.newDialog.open) ui.newDialog.showModal();
}

function openWonDialog() {
  const g = state.game;
  if (!g || !g.solved || ui.wonDialog.open || ui.newDialog.open) return;
  const next = state.level;
  ui.wonSummary.textContent = `Stufe ${levelLabel(g.level)} in ${formatTime(g.elapsed)}.`;
  if (next > g.level) {
    ui.wonNext.textContent = `Als Nächstes kommt Stufe ${levelLabel(next)}.`;
    ui.wonGo.textContent = `Weiter mit Stufe ${next}`;
    ui.wonStay.textContent = `Nochmal Stufe ${g.level}`;
    ui.wonStay.hidden = false;
  } else {
    ui.wonNext.textContent =
      g.level === MAX_LEVEL && state.auto
        ? 'Höher geht es nicht: Du bist auf der obersten Stufe.'
        : 'Die Stufe bleibt gleich, weil das automatische Steigern aus ist.';
    ui.wonGo.textContent = 'Nächstes Rätsel';
    ui.wonStay.hidden = true;
  }
  ui.wonDialog.showModal();
}

// ---------------------------------------------------------------------------
// Uhr
// ---------------------------------------------------------------------------

function clockRuns() {
  const g = state.game;
  return (
    g && !loading && !g.solved && document.visibilityState === 'visible' && !ui.newDialog.open
  );
}

function tick() {
  const now = Date.now();
  const passed = now - lastTick;
  lastTick = now;
  if (!clockRuns()) return;
  // Sprünge (Gerät schlief, Tab war eingefroren) zählen nicht als Spielzeit.
  if (passed > 0 && passed < 5000) state.game.elapsed += passed;
  ui.timer.textContent = formatTime(state.game.elapsed);
}

// ---------------------------------------------------------------------------
// Ereignisse
// ---------------------------------------------------------------------------

function wireEvents() {
  ui.practice.addEventListener('change', () => setPractice(ui.practice.checked));
  ui.digitFirst.addEventListener('change', () => setDigitFirst(ui.digitFirst.checked));
  ui.undo.addEventListener('click', undo);
  ui.erase.addEventListener('click', tapErase);
  ui.notes.addEventListener('click', toggleNotes);
  ui.newGame.addEventListener('click', openNewDialog);
  ui.levelButton.addEventListener('click', openNewDialog);

  ui.newCancel.addEventListener('click', () => ui.newDialog.close());
  ui.newForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const picked = ui.levelOptions.querySelector('input:checked');
    state.auto = ui.auto.checked;
    ui.newDialog.close();
    startGame(picked ? Number(picked.value) : state.level);
  });
  ui.newDialog.addEventListener('close', () => {
    lastTick = Date.now();
  });

  ui.wonGo.addEventListener('click', () => {
    ui.wonDialog.close();
    startGame(state.level);
  });
  ui.wonStay.addEventListener('click', () => {
    ui.wonDialog.close();
    startGame(state.game ? state.game.level : state.level);
  });
  ui.wonOther.addEventListener('click', openNewDialog);

  document.addEventListener('keydown', (event) => {
    if (document.querySelector('dialog[open]') || event.altKey) return;
    const key = event.key;
    const command = event.ctrlKey || event.metaKey;
    if (command) {
      if (key.toLowerCase() === 'z') {
        event.preventDefault();
        undo();
      }
      return;
    }
    if (key >= '1' && key <= '9') tapDigit(Number(key));
    else if (key === 'Backspace' || key === 'Delete' || key === '0') tapErase();
    else if (key.startsWith('Arrow')) move(key);
    else if (key === 'n' || key === 'N') toggleNotes();
    else if (key === 'u' || key === 'U') undo();
    else if (key === 'p' || key === 'P') setPractice(!state.practice);
    else return;
    event.preventDefault();
  });

  document.addEventListener('visibilitychange', () => {
    tick();
    if (document.visibilityState === 'hidden') save();
  });
  window.addEventListener('pagehide', save);
  setInterval(tick, 1000);
  setInterval(() => {
    if (clockRuns()) save();
  }, 10000);
}

// Die Android-Hülle fragt hier nach, ob die Zurück-Taste nur einen Dialog schliessen soll.
window.sudokuBack = () => {
  const open = document.querySelector('dialog[open]');
  if (!open) return false;
  open.close();
  return true;
};

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

buildBoard();
buildPad();
buildLevelOptions();
wireEvents();
load();

if (state.game) {
  loading = false;
  render();
  if (state.game.solved) openWonDialog();
} else {
  startGame(state.level);
}

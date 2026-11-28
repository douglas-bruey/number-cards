import { cardValue, renderDots } from "./cards.js";
import { findStackDots, partitionRows } from "./partitions.js";

const DEFAULT_TIME_SEC = 3;
const MIN_TIME_SEC = 1;
const MAX_TIME_SEC = 12;
const TIME_PARAM = "time";
const TIMER_PARAM = "timer";
const SLOTS = ["a", "b", "sum"];

/**
 * Target groups. 8.1 is listed before 8.2 so only 4+4 shows the 8.2 pattern.
 * @type {string[][]}
 */
const TARGET_GROUPS = [
  ["2.2"],
  ["3.2"],
  ["4.2"],
  ["5.1"],
  ["6.1"],
  ["7.1"],
  ["8.1", "8.2"],
  ["9.1"],
];

const els = {
  cardMount: document.getElementById("card-mount"),
  equation: document.getElementById("equation"),
  timerBar: document.getElementById("timer-bar"),
  timerTrack: document.getElementById("timer-track"),
  feedback: document.getElementById("feedback"),
  answerPad: document.getElementById("answer-pad"),
  remaining: document.getElementById("remaining-count"),
  progressList: document.getElementById("progress-list"),
  startScreen: document.getElementById("start-screen"),
  playScreen: document.getElementById("play-screen"),
  winScreen: document.getElementById("win-screen"),
  startBtn: document.getElementById("start-btn"),
  againBtn: document.getElementById("again-btn"),
  timeInputs: [...document.querySelectorAll(".time-control__input")],
  timeLabels: [...document.querySelectorAll("[data-time-label]")],
  timeDecBtns: [...document.querySelectorAll("[data-time-dec]")],
  timeIncBtns: [...document.querySelectorAll("[data-time-inc]")],
  timerToggles: [...document.querySelectorAll("[data-timer-toggle]")],
};

/**
 * @typedef {{
 *   key: string,
 *   values: [number, number],
 *   target: string,
 *   dots: Record<string, string>,
 * }} Stack
 * @typedef {{ id: string, stack: Stack, missing: "a" | "b" | "sum" }} Round
 */

/** @type {Stack[]} */
const STACKS = TARGET_GROUPS.flatMap((group) =>
  partitionRows(group).map((row) => ({
    key: `${row.values[0]}+${row.values[1]}`,
    values: row.values,
    target: row.target,
    dots: findStackDots(row.values[0], row.values[1], row.target) ?? {},
  })),
);

/** @type {Round[]} */
const ALL_ROUNDS = STACKS.flatMap((stack) =>
  SLOTS.map((missing) => ({
    id: `${stack.key}:${missing}`,
    stack,
    missing,
  })),
);

/** @type {Map<string, number>} */
let clearedByStack = new Map();
/** @type {Round[]} */
let remaining = [];
/** @type {Round | null} */
let current = null;
/** @type {number | null} */
let roundStartedAt = null;
let roundLimitMs = DEFAULT_TIME_SEC * 1000;
/** @type {number | null} */
let rafId = null;
let locked = false;
let timeLimitSec = DEFAULT_TIME_SEC;
let timerEnabled = true;

function clampTime(seconds) {
  const n = Number(seconds);
  if (!Number.isFinite(n)) {
    return DEFAULT_TIME_SEC;
  }
  return Math.min(MAX_TIME_SEC, Math.max(MIN_TIME_SEC, Math.round(n)));
}

function readTimeFromUrl() {
  const raw = new URLSearchParams(window.location.search).get(TIME_PARAM);
  return raw === null ? DEFAULT_TIME_SEC : clampTime(raw);
}

function readTimerEnabledFromUrl() {
  const raw = new URLSearchParams(window.location.search).get(TIMER_PARAM);
  return !(raw === "off" || raw === "0" || raw === "false");
}

function writeSettingsToUrl() {
  const url = new URL(window.location.href);
  if (timeLimitSec === DEFAULT_TIME_SEC) {
    url.searchParams.delete(TIME_PARAM);
  } else {
    url.searchParams.set(TIME_PARAM, String(timeLimitSec));
  }
  if (timerEnabled) {
    url.searchParams.delete(TIMER_PARAM);
  } else {
    url.searchParams.set(TIMER_PARAM, "off");
  }
  window.history.replaceState(null, "", url);
}

function setTimeLimit(seconds, { syncUrl = true } = {}) {
  timeLimitSec = clampTime(seconds);
  for (const input of els.timeInputs) {
    input.value = String(timeLimitSec);
    input.setAttribute("aria-valuetext", `${timeLimitSec} seconds`);
  }
  for (const label of els.timeLabels) {
    label.textContent = String(timeLimitSec);
  }
  els.timerTrack.setAttribute("aria-valuemax", String(timeLimitSec));
  refreshTimeControls();
  if (syncUrl) {
    writeSettingsToUrl();
  }
}

function refreshTimeControls() {
  for (const toggle of els.timerToggles) {
    toggle.checked = timerEnabled;
  }
  for (const input of els.timeInputs) {
    input.disabled = !timerEnabled;
  }
  for (const btn of els.timeDecBtns) {
    btn.disabled = !timerEnabled || timeLimitSec <= MIN_TIME_SEC;
  }
  for (const btn of els.timeIncBtns) {
    btn.disabled = !timerEnabled || timeLimitSec >= MAX_TIME_SEC;
  }
  els.timerTrack.dataset.disabled = timerEnabled ? "false" : "true";
}

function setTimerEnabled(enabled, { syncUrl = true } = {}) {
  timerEnabled = Boolean(enabled);
  refreshTimeControls();
  if (syncUrl) {
    writeSettingsToUrl();
  }
  if (current && !locked) {
    startRoundTimer();
  }
}

function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function showScreen(name) {
  els.startScreen.hidden = name !== "start";
  els.playScreen.hidden = name !== "play";
  els.winScreen.hidden = name !== "win";
}

/** @param {Round} round */
function answerFor(round) {
  const [a, b] = round.stack.values;
  if (round.missing === "a") {
    return a;
  }
  if (round.missing === "b") {
    return b;
  }
  return a + b;
}

function makeTerm(value, isMissing) {
  const term = document.createElement("span");
  if (isMissing) {
    term.className = "flash-equation__term flash-equation__blank";
    term.setAttribute("aria-label", "Missing number");
  } else {
    term.className = "flash-equation__term";
    term.textContent = String(value);
  }
  return term;
}

function makeOp(symbol) {
  const op = document.createElement("span");
  op.className = "equation-op";
  op.textContent = symbol;
  op.setAttribute("aria-hidden", "true");
  return op;
}

/** @param {Round} round */
function renderEquation(round) {
  const [a, b] = round.stack.values;
  els.equation.replaceChildren(
    makeTerm(a, round.missing === "a"),
    makeOp("+"),
    makeTerm(b, round.missing === "b"),
    makeOp("="),
    makeTerm(a + b, round.missing === "sum"),
  );
  els.equation.setAttribute(
    "aria-label",
    `Equation with the ${round.missing === "sum" ? "total" : "addend"} missing`,
  );
}

function revealBlank(state) {
  const blank = els.equation.querySelector(".flash-equation__blank");
  if (!blank || !current) {
    return;
  }
  blank.textContent = String(answerFor(current));
  blank.dataset.state = state;
}

function updateHud() {
  els.remaining.textContent = String(remaining.length);

  els.progressList.replaceChildren();
  for (const stack of STACKS) {
    const count = clearedByStack.get(stack.key) ?? 0;
    const li = document.createElement("li");
    li.className = "progress-chip";
    li.dataset.value = String(stack.values[0] + stack.values[1]);
    if (count >= SLOTS.length) {
      li.dataset.state = "eliminated";
    } else if (current && current.stack.key === stack.key) {
      li.dataset.state = "active";
    }
    li.title = `${stack.key}: ${count}/${SLOTS.length}`;
    li.innerHTML = `<span class="progress-chip__name">${stack.key}</span><span class="progress-chip__wins" aria-hidden="true">${"●".repeat(count)}${"○".repeat(SLOTS.length - count)}</span>`;
    els.progressList.appendChild(li);
  }
}

function stopTimer() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  roundStartedAt = null;
}

function tickTimer() {
  if (roundStartedAt === null) {
    return;
  }
  const elapsed = performance.now() - roundStartedAt;
  const left = Math.max(0, 1 - elapsed / roundLimitMs);
  els.timerBar.style.transform = `scaleX(${left})`;

  if (elapsed >= roundLimitMs) {
    handleTimeout();
    return;
  }
  rafId = requestAnimationFrame(tickTimer);
}

function startRoundTimer() {
  stopTimer();
  roundLimitMs = timeLimitSec * 1000;
  els.timerBar.style.transform = "scaleX(1)";
  if (!timerEnabled) {
    els.timerTrack.dataset.state = "";
    return;
  }
  els.timerTrack.dataset.state = "running";
  roundStartedAt = performance.now();
  rafId = requestAnimationFrame(tickTimer);
}

function setFeedback(message, state) {
  els.feedback.textContent = message;
  els.feedback.dataset.state = state;
}

function resetGame() {
  clearedByStack = new Map(STACKS.map((stack) => [stack.key, 0]));
  remaining = shuffle(ALL_ROUNDS);
  current = null;
  locked = false;
  stopTimer();
  updateHud();
  els.feedback.textContent = "";
  els.feedback.dataset.state = "";
  els.cardMount.replaceChildren();
  els.equation.replaceChildren();
  els.timerBar.style.transform = "scaleX(1)";
  els.timerTrack.dataset.state = "";
}

function pickNextRound() {
  if (remaining.length <= 1) {
    return remaining[0] ?? null;
  }
  const pool = current
    ? remaining.filter((round) => round.id !== current.id)
    : remaining;
  return pool[Math.floor(Math.random() * pool.length)];
}

function presentNextRound() {
  if (remaining.length === 0) {
    current = null;
    stopTimer();
    updateHud();
    showScreen("win");
    return;
  }

  locked = false;
  current = pickNextRound();
  els.cardMount.replaceChildren(
    renderDots(current.stack.dots, {
      className: "play-card",
      label: `Stack of ${current.stack.key} making ${cardValue(current.stack.target)}`,
    }),
  );
  els.cardMount.classList.remove("is-shake", "is-pop");
  void els.cardMount.offsetWidth;
  els.cardMount.classList.add("is-deal");
  renderEquation(current);
  setFeedback("What number is missing?", "");
  updateHud();
  startRoundTimer();
}

function handleTimeout() {
  if (locked || !current) {
    return;
  }
  locked = true;
  stopTimer();
  els.timerTrack.dataset.state = "miss";
  els.cardMount.classList.add("is-shake");
  revealBlank("miss");
  setFeedback("Too slow — it comes back later", "miss");
  window.setTimeout(presentNextRound, 900);
}

function handleAnswer(answer) {
  if (locked || !current) {
    return;
  }

  const elapsed =
    roundStartedAt === null ? 0 : performance.now() - roundStartedAt;
  const expected = answerFor(current);
  const correct = answer === expected;
  const inTime = elapsed <= roundLimitMs;

  locked = true;
  stopTimer();

  if (correct && inTime) {
    const finished = current;
    remaining = remaining.filter((round) => round.id !== finished.id);
    clearedByStack.set(
      finished.stack.key,
      (clearedByStack.get(finished.stack.key) ?? 0) + 1,
    );
    els.timerTrack.dataset.state = "hit";
    els.cardMount.classList.add("is-pop");
    revealBlank("hit");
    setFeedback("Correct", "hit");
  } else if (!correct) {
    els.timerTrack.dataset.state = "miss";
    els.cardMount.classList.add("is-shake");
    revealBlank("miss");
    setFeedback(`That was ${expected} — it comes back later`, "miss");
  } else {
    els.timerTrack.dataset.state = "miss";
    els.cardMount.classList.add("is-shake");
    revealBlank("miss");
    setFeedback("Too slow — it comes back later", "miss");
  }

  updateHud();
  window.setTimeout(presentNextRound, 800);
}

function buildAnswerPad() {
  els.answerPad.replaceChildren();
  for (let n = 0; n <= 9; n += 1) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "answer-btn";
    btn.textContent = String(n);
    btn.setAttribute("aria-label", `Answer ${n}`);
    btn.addEventListener("click", () => handleAnswer(n));
    els.answerPad.appendChild(btn);
  }
}

function startGame() {
  resetGame();
  showScreen("play");
  presentNextRound();
}

function bindTimeControls() {
  for (const toggle of els.timerToggles) {
    toggle.addEventListener("change", () => {
      setTimerEnabled(toggle.checked);
    });
  }
  for (const input of els.timeInputs) {
    input.addEventListener("input", () => {
      setTimeLimit(input.value);
    });
  }
  for (const btn of els.timeDecBtns) {
    btn.addEventListener("click", () => {
      setTimeLimit(timeLimitSec - 1);
    });
  }
  for (const btn of els.timeIncBtns) {
    btn.addEventListener("click", () => {
      setTimeLimit(timeLimitSec + 1);
    });
  }
}

timerEnabled = readTimerEnabledFromUrl();
setTimeLimit(readTimeFromUrl(), { syncUrl: true });
bindTimeControls();
buildAnswerPad();
showScreen("start");
els.startBtn.addEventListener("click", startGame);
els.againBtn.addEventListener("click", startGame);

document.addEventListener("keydown", (event) => {
  if (els.playScreen.hidden || locked) {
    return;
  }
  if (event.key >= "0" && event.key <= "9") {
    handleAnswer(Number(event.key));
  }
});

/**
 * Stack flashcard games that share the Addend / Equation Flashcards deck:
 * - total: name the total number of dots
 * - inside: name either addend
 * - both: name both addends (with per-addend feedback)
 */

import { cardValue, renderDots } from "./cards.js";
import { STACKS } from "./addendstacks.js";

const DEFAULT_TIME_SEC = 9;
const MIN_TIME_SEC = 1;
const MAX_TIME_SEC = 12;
const TIME_PARAM = "time";
const TIMER_PARAM = "timer";

/** @typedef {"total" | "inside" | "both"} StackFlashMode */

/**
 * @param {StackFlashMode} mode
 */
export function bootStackFlash(mode) {
  const copy = copyFor(mode);

  const els = {
    cardMount: document.getElementById("card-mount"),
    foundMount: document.getElementById("found-mount"),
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

  /** @type {import("./addendstacks.js").Stack[]} */
  let remaining = [];
  /** @type {import("./addendstacks.js").Stack | null} */
  let current = null;
  /** @type {number | null} */
  let roundStartedAt = null;
  let roundLimitMs = DEFAULT_TIME_SEC * 1000;
  /** @type {number | null} */
  let rafId = null;
  let locked = false;
  let timeLimitSec = DEFAULT_TIME_SEC;
  let timerEnabled = true;
  /** @type {number[]} indices of addends already found in "both" mode */
  let foundIndices = [];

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
    const copyItems = [...items];
    for (let i = copyItems.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copyItems[i], copyItems[j]] = [copyItems[j], copyItems[i]];
    }
    return copyItems;
  }

  function showScreen(name) {
    els.startScreen.hidden = name !== "start";
    els.playScreen.hidden = name !== "play";
    els.winScreen.hidden = name !== "win";
  }

  function updateHud() {
    els.remaining.textContent = String(remaining.length);
    els.progressList.replaceChildren();
    for (const stack of STACKS) {
      const cleared = !remaining.some((item) => item.key === stack.key);
      const li = document.createElement("li");
      li.className = "progress-chip";
      li.dataset.value = String(stack.values[0] + stack.values[1]);
      if (cleared && current?.key !== stack.key) {
        li.dataset.state = "eliminated";
      } else if (current && current.key === stack.key) {
        li.dataset.state = "active";
      }
      li.title = stack.key;
      li.innerHTML = `<span class="progress-chip__name">${stack.key}</span>`;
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

  function clearFoundMount() {
    if (!els.foundMount) {
      return;
    }
    els.foundMount.replaceChildren();
    els.foundMount.hidden = mode !== "both";
  }

  function renderFoundChips() {
    if (!els.foundMount || mode !== "both" || !current) {
      return;
    }
    els.foundMount.hidden = false;
    els.foundMount.replaceChildren();
    const [a, b] = current.values;
    for (const [index, value] of [
      [0, a],
      [1, b],
    ]) {
      const chip = document.createElement("span");
      chip.className = "found-chip";
      if (foundIndices.includes(index)) {
        chip.dataset.state = "hit";
        chip.textContent = String(value);
      } else {
        chip.dataset.state = "open";
        chip.textContent = "?";
      }
      els.foundMount.appendChild(chip);
      if (index === 0) {
        const plus = document.createElement("span");
        plus.className = "found-chip__op";
        plus.textContent = "+";
        plus.setAttribute("aria-hidden", "true");
        els.foundMount.appendChild(plus);
      }
    }
  }

  /** @param {0 | 1} addendIndex */
  function bumpAddendDots(addendIndex) {
    if (!current) {
      return;
    }
    const letters =
      addendIndex === 0 ? current.lettersA : current.lettersB;
    for (const letter of letters) {
      const dot = els.cardMount.querySelector(
        `.card-dot--filled[data-letter="${letter}"]`,
      );
      if (!dot) {
        continue;
      }
      const cx = dot.getAttribute("cx");
      const cy = dot.getAttribute("cy");
      dot.classList.remove("is-bump");
      dot.style.transformBox = "view-box";
      dot.style.transformOrigin = `${cx}px ${cy}px`;
      void dot.getBoundingClientRect();
      dot.classList.add("is-bump");
    }
  }

  function resetAnswerButtons() {
    for (const btn of els.answerPad.querySelectorAll(".answer-btn")) {
      btn.dataset.state = "";
      btn.disabled = false;
    }
  }

  function markAnswerFound(value) {
    const btn = els.answerPad.querySelector(
      `.answer-btn[data-value="${value}"]`,
    );
    if (btn) {
      btn.dataset.state = "found";
    }
  }

  function resetGame() {
    remaining = shuffle(STACKS);
    current = null;
    locked = false;
    foundIndices = [];
    stopTimer();
    updateHud();
    setFeedback("", "");
    els.cardMount.replaceChildren();
    clearFoundMount();
    els.timerBar.style.transform = "scaleX(1)";
    els.timerTrack.dataset.state = "";
    resetAnswerButtons();
  }

  function pickNextStack() {
    if (remaining.length <= 1) {
      return remaining[0] ?? null;
    }
    const pool = current
      ? remaining.filter((stack) => stack.key !== current.key)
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
    foundIndices = [];
    current = pickNextStack();
    resetAnswerButtons();
    els.cardMount.replaceChildren(
      renderDots(current.dots, {
        className: "play-card",
        label: `Stack of ${current.key} making ${cardValue(current.target)}`,
      }),
    );
    els.cardMount.classList.remove("is-shake", "is-pop");
    void els.cardMount.offsetWidth;
    els.cardMount.classList.add("is-deal");
    renderFoundChips();
    setFeedback(copy.prompt, "");
    updateHud();
    startRoundTimer();
  }

  function finishMiss(message) {
    locked = true;
    stopTimer();
    els.timerTrack.dataset.state = "miss";
    els.cardMount.classList.add("is-shake");
    setFeedback(message, "miss");
    updateHud();
    window.setTimeout(presentNextRound, 900);
  }

  function finishHit(message) {
    locked = true;
    stopTimer();
    const finished = current;
    remaining = remaining.filter((stack) => stack.key !== finished.key);
    els.timerTrack.dataset.state = "hit";
    els.cardMount.classList.add("is-pop");
    setFeedback(message, "hit");
    updateHud();
    window.setTimeout(presentNextRound, 800);
  }

  function handleTimeout() {
    if (locked || !current) {
      return;
    }
    finishMiss(copy.timeoutMessage);
  }

  /** @param {number} answer */
  function handleAnswer(answer) {
    if (locked || !current) {
      return;
    }

    const elapsed =
      roundStartedAt === null ? 0 : performance.now() - roundStartedAt;
    const inTime = elapsed <= roundLimitMs;
    if (!inTime) {
      finishMiss(copy.timeoutMessage);
      return;
    }

    const [a, b] = current.values;

    if (mode === "total") {
      if (answer === a + b) {
        finishHit("Correct");
      } else {
        finishMiss(`That was ${a + b} — it comes back later`);
      }
      return;
    }

    if (mode === "inside") {
      if (answer === a || answer === b) {
        /** @type {0 | 1} */
        let addendIndex;
        if (a === b) {
          addendIndex = Math.random() < 0.5 ? 0 : 1;
        } else {
          addendIndex = answer === a ? 0 : 1;
        }
        bumpAddendDots(addendIndex);
        finishHit(a === b ? "Correct" : `Yes — ${answer}`);
      } else {
        finishMiss(`Look for ${a} or ${b} — it comes back later`);
      }
      return;
    }

    // both
    const openIndices = [0, 1].filter((index) => !foundIndices.includes(index));
    const matchingIndices = openIndices.filter(
      (index) => current.values[index] === answer,
    );
    if (matchingIndices.length === 0) {
      finishMiss(`Need ${a} and ${b} — it comes back later`);
      return;
    }
    // Equal addends: randomly choose which open card to bump first; the
    // second hit gets the remaining one.
    const matchIndex =
      matchingIndices[
        Math.floor(Math.random() * matchingIndices.length)
      ];

    foundIndices = [...foundIndices, matchIndex];
    bumpAddendDots(/** @type {0 | 1} */ (matchIndex));
    markAnswerFound(answer);
    renderFoundChips();

    if (foundIndices.length < 2) {
      setFeedback("Nice bump — one more!", "hit");
      return;
    }

    finishHit("Both addends!");
  }

  function buildAnswerPad() {
    els.answerPad.replaceChildren();
    for (let n = 0; n <= 9; n += 1) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "answer-btn";
      btn.dataset.value = String(n);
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
  clearFoundMount();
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
}

/** @param {StackFlashMode} mode */
function copyFor(mode) {
  if (mode === "total") {
    return {
      prompt: "How many dots in all?",
      timeoutMessage: "Too slow — it comes back later",
    };
  }
  if (mode === "inside") {
    return {
      prompt: "Name one of the addends",
      timeoutMessage: "Too slow — it comes back later",
    };
  }
  return {
    prompt: "Name both addends",
    timeoutMessage: "Too slow — it comes back later",
  };
}

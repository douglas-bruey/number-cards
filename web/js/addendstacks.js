/**
 * Shared addend-stack deck used by the stack flashcard games.
 * Target groups prefer 8.1 over 8.2 except for 4+4, which only fits 8.2.
 */

import { findStackDots, partitionRows } from "./partitions.js";

/** @type {string[][]} */
export const TARGET_GROUPS = [
  ["2.2"],
  ["3.2"],
  ["4.2"],
  ["5.1"],
  ["6.1"],
  ["7.1"],
  ["8.1", "8.2"],
  ["9.1"],
];

/**
 * @typedef {{
 *   key: string,
 *   values: [number, number],
 *   target: string,
 *   dots: Record<string, string>,
 *   lettersA: string[],
 *   lettersB: string[],
 * }} Stack
 */

/** @type {Stack[]} */
export const STACKS = TARGET_GROUPS.flatMap((group) =>
  partitionRows(group).map((row) => {
    const parts = findStackDots(row.values[0], row.values[1], row.target);
    return {
      key: `${row.values[0]}+${row.values[1]}`,
      values: row.values,
      target: row.target,
      dots: parts?.dots ?? {},
      lettersA: parts?.lettersA ?? [],
      lettersB: parts?.lettersB ?? [],
    };
  }),
);

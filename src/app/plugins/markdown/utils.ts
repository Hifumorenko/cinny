/*
Cinny Project
Copyright 2021-present Ajay Bura
SPDX-License-Identifier: AGPL-3.0-only
https://cinny.in

Please see LICENSE file in root of repository for full details.
*/

import { findAndReplace } from '../../utils/findAndReplace';
import { ESC_BLOCK_SEQ, UN_ESC_BLOCK_SEQ } from './block/rules';
import { EscapeRule, CAP_INLINE_SEQ } from './inline/rules';
import { runInlineRule } from './inline/runner';
import { replaceMatch } from './internal';

/**
 * Removes escape sequences from markdown inline elements in the given plain-text.
 * This function unescapes characters that are escaped with backslashes (e.g., `\*`, `\_`)
 * in markdown syntax, returning the original plain-text with markdown characters in effect.
 *
 * @param text - The input markdown plain-text containing escape characters (e.g., `"some \*italic\*"`)
 * @returns The plain-text with markdown escape sequences removed (e.g., `"some *italic*"`)
 */
export const unescapeMarkdownInlineSequences = (text: string): string =>
  runInlineRule(text, EscapeRule, (t) => {
    if (t === '') return t;
    return unescapeMarkdownInlineSequences(t);
  }) ?? text;

/**
 * Recovers the markdown escape sequences in the given plain-text.
 * This function adds backslashes (`\`) before markdown characters that may need escaping
 * (e.g., `*`, `_`) to ensure they are treated as literal characters and not part of markdown formatting.
 *
 * @param text - The input plain-text that may contain markdown sequences (e.g., `"some *italic*"`)
 * @returns The plain-text with markdown escape sequences added (e.g., `"some \*italic\*"`)
 */
export const escapeMarkdownInlineSequences = (text: string): string => {
  const regex = new RegExp(`(${CAP_INLINE_SEQ})`, 'g');
  const parts = findAndReplace(
    text,
    regex,
    (match) => {
      const [, g1] = match;
      return `\\${g1}`;
    },
    (t) => t
  );

  return parts.join('');
};

/**
 * Removes escape sequences from markdown block elements in the given plain-text.
 * This function unescapes characters that are escaped with backslashes (e.g., `\>`, `\#`)
 * in markdown syntax, returning the original plain-text with markdown characters in effect.
 *
 * @param {string} text - The input markdown plain-text containing escape characters (e.g., `\> block quote`).
 * @param {function} processPart - It takes the plain-text as input and returns a modified version of it.
 * @returns {string} The plain-text with markdown escape sequences removed and markdown formatting applied.
 */
export const unescapeMarkdownBlockSequences = (
  text: string,
  processPart: (text: string) => string
): string => {
  const match = text.match(ESC_BLOCK_SEQ);

  if (!match) return processPart(text);

  const [, g1] = match;
  return replaceMatch(text, match, g1, (t) => [processPart(t)]).join('');
};

/**
 * Escapes markdown block elements by adding backslashes before markdown characters
 * (e.g., `\>`, `\#`) that are normally interpreted as markdown syntax.
 *
 * @param {string} text - The input markdown plain-text that may contain markdown elements (e.g., `> block quote`).
 * @param {function} processPart - It takes the plain-text as input and returns a modified version of it.
 * @returns {string} The plain-text with markdown escape sequences added, preventing markdown formatting.
 */
export const escapeMarkdownBlockSequences = (
  text: string,
  processPart: (text: string) => string
): string => {
  const match = text.match(UN_ESC_BLOCK_SEQ);

  if (!match) return processPart(text);

  const [, g1] = match;
  return replaceMatch(text, match, `\\${g1}`, (t) => [processPart(t)]).join('');
};

// Opening fence: a line starting with a run of 3 or more backticks.
const FENCE_OPEN_REG = /^(`{3,})(?!`)/;
// Closing fence: a line of nothing but backticks (and trailing whitespace).
const FENCE_CLOSE_REG = /^(`{3,})\s*$/;

/**
 * Strips inline code spans from a single line of plain-text.
 *
 * A span is opened by a run of backticks and closed by a run of exactly the
 * same length on the same line; an unclosed run is literal text. The span,
 * delimiters included, is replaced with a single space so surrounding text is
 * not glued together.
 */
const stripInlineCodeSpans = (line: string): string => {
  let stripped = '';
  let index = 0;

  while (index < line.length) {
    if (line[index] !== '`') {
      stripped += line[index];
      index += 1;
    } else {
      // Length of the opening run of backticks.
      let runEnd = index;
      while (line[runEnd] === '`') runEnd += 1;
      const runLength = runEnd - index;

      // Find the closing run of exactly the same length, if any.
      let closeEnd = -1;
      let cursor = runEnd;
      while (cursor < line.length && closeEnd === -1) {
        if (line[cursor] !== '`') {
          cursor += 1;
        } else {
          let closingRunEnd = cursor;
          while (line[closingRunEnd] === '`') closingRunEnd += 1;
          if (closingRunEnd - cursor === runLength) closeEnd = closingRunEnd;
          else cursor = closingRunEnd;
        }
      }

      if (closeEnd === -1) {
        // No closing run — the backticks are literal text.
        stripped += line.slice(index, runEnd);
        index = runEnd;
      } else {
        stripped += ' ';
        index = closeEnd;
      }
    }
  }

  return stripped;
};

/**
 * Strips markdown code segments — fenced code blocks and inline code spans —
 * from the given plain-text, leaving everything else untouched.
 *
 * Fenced blocks: a line opening with 3 or more backticks is a code fence,
 * closed by a later line of at least that many backticks. An unclosed fence
 * runs to the end of the text, same as markdown. Inline code spans are
 * backtick runs closed by a run of the same length on the same line.
 * Backslash escapes are not interpreted: every backtick run counts as a
 * delimiter.
 *
 * @param {string} text - The markdown plain-text to strip code segments from.
 * @returns {string} The text with every fenced code block and inline code span removed.
 */
export const stripMarkdownCode = (text: string): string => {
  if (!text.includes('`')) return text;

  const keptLines: string[] = [];
  let openFence: string | null = null;
  const lines = text.split('\n');

  for (let i = 0; i < lines.length; i += 1) {
    if (openFence !== null) {
      const closingFence = lines[i].match(FENCE_CLOSE_REG);
      if (closingFence && closingFence[1].length >= openFence.length) openFence = null;
    } else {
      const openingFence = lines[i].match(FENCE_OPEN_REG);
      if (openingFence) {
        const [, fence] = openingFence;
        openFence = fence;
      } else {
        keptLines.push(lines[i]);
      }
    }
  }

  return keptLines.map(stripInlineCodeSpans).join('\n');
};

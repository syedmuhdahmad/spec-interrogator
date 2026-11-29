/**
 * Helpers for text that is shown whole on one line of the timeline.
 * Plain code with no imports.
 */

/** Model-written text can hold line breaks and runs of spaces. A timeline line must stay one line. */
export function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Cuts text to at most `max` characters, the last of them "…". Never leaves half of a surrogate pair. */
export function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  let kept = text.slice(0, Math.max(0, max - 1));
  const last = kept.charCodeAt(kept.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) kept = kept.slice(0, -1);
  return `${kept.trimEnd()}…`;
}

/**
 * Like `shorten`, but the cut falls between two words, so the text never ends
 * in half a word. Text with no space to cut at (one very long word) is cut
 * where the limit falls, because there is nowhere better.
 */
export function shortenAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const room = Math.max(0, max - 1);
  let kept = text.slice(0, room);
  if (!/\s/.test(text.charAt(room))) {
    // The limit falls inside a word: go back to the space before that word.
    const lastSpace = kept.search(/\s\S*$/);
    if (lastSpace <= 0) return shorten(text, max);
    kept = kept.slice(0, lastSpace);
  }
  // Punctuation left hanging before the "…" reads as a mistake.
  const bare = kept.replace(/[\s.,;:]+$/, "");
  return bare ? `${bare}…` : shorten(text, max);
}

/**
 * Puts sentences on one line of at most `max` characters. When they do not all
 * fit, whole ones are kept from the start and the rest are counted:
 * `First problem. (and 2 more)`. When not even the first one fits, it is cut
 * between words and ends in "…".
 */
export function joinWithin(sentences: string[], max: number): string {
  const tidy = sentences.map(oneLine).filter(Boolean);
  const all = tidy.join(" ");
  if (all.length <= max) return all;

  for (let kept = tidy.length - 1; kept > 0; kept--) {
    const line = `${tidy.slice(0, kept).join(" ")} (and ${tidy.length - kept} more)`;
    if (line.length <= max) return line;
  }
  const tail = tidy.length > 1 ? ` (and ${tidy.length - 1} more)` : "";
  return `${shortenAtWord(tidy[0], max - tail.length)}${tail}`;
}

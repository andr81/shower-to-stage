import type { Word } from "./song.ts";

/** A word may start this much later than it is sung, pixels (a quarter of a second): a small shift reads better than a jump to the other row. */
const SHIFT = 40;
const GAP = 7;

export interface PlacedWord extends Word {
  /** Distance from the start of the song to the left and right edges, pixels. */
  left: number; right: number;
  /** 0 - the row right above the notes, 1 - the one above it for words that did not fit. */
  row: 0 | 1;
}

/** Puts the words in a straight line over their notes, so that they never overlap. The places do not depend on the current moment: words must not jump while the song moves. */
export function placeWords(words: Word[], pixelsPerSecond: number, width: (text: string) => number): PlacedWord[] {
  const ends = [-Infinity, -Infinity] as [number, number];
  return [...words].sort((a, b) => a.start - b.start).map((word) => {
    const wanted = word.start * pixelsPerSecond, late = ends.map((end) => Math.max(0, end + GAP - wanted)) as [number, number];
    const row = late[0] <= SHIFT || late[0] <= late[1] ? 0 : 1, left = wanted + late[row], right = left + width(word.text);
    ends[row] = right;
    return { ...word, left, right, row };
  });
}

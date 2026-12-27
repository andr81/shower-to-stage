// The words above the notes: they stand near their notes, never overlap and do not jump to the other row without need.
import assert from "node:assert/strict";
import { placeWords } from "../src/words.ts";

const word = (text, start) => ({ text, start, end: start + 0.2, voices: [0] });
const place = (...words) => placeWords(words, 100, (text) => text.length * 10);
const rows = (...words) => place(...words).map(({ row }) => row);

assert.deepEqual(place(word("one", 0), word("two", 1)).map(({ left, right, row }) => [left, right, row]), [[0, 30, 0], [100, 130, 0]]);
// A little late: the word moves right and stays in the row.
const [, late] = place(word("long", 0), word("word", 0.2));
assert.equal(late.row, 0);
assert.ok(late.left > 40 && late.left < 60);
// Too late for the row: up, and the next one is back down.
assert.deepEqual(rows(word("very-long-word", 0), word("a", 0.5), word("b", 1.6)), [0, 1, 0]);
// Two singers at once.
assert.deepEqual(rows(word("together", 0), word("together", 0)), [0, 1]);
// Fast singing: still no overlaps.
const fast = place(...Array.from({ length: 60 }, (_, i) => word("word".slice(i % 3), i * 0.15)));
for (const row of [0, 1]) {
  const line = fast.filter((placed) => placed.row === row);
  line.slice(1).forEach((placed, i) => assert.ok(placed.left > line[i].right, `${row}: ${i}`));
}
console.log("OK");

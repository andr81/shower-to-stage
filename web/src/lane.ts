import { t as translate } from "./i18n";
import { isHit, type Judged } from "./take";
import { noteName, pitchRange, type Song } from "./song";
import { placeWords, type PlacedWord } from "./words";

const PIXELS_PER_SECOND = 170;
const PLAYHEAD = 0.3;
const WORD_FONT = "600 19px 'Avenir Next', 'Segoe UI', system-ui, sans-serif";
/** The strip with the words above the notes, and the height of a row in it. */
const WORDS_HEIGHT = 56, ROW_HEIGHT = 24;
/** The singer may drift this far from the middle of the note within it, semitones. */
const SAME_NOTE = 2;
/** Shorter misses are slides between notes and slips of the pitch detector, not worth showing, seconds. */
const SHORTEST_MISS = 0.05;
/** Voice points further apart than this are not connected: nobody sang between them. */
const MAX_GAP_SECONDS = 0.05;

/** Voice color; a word sung together gets the color of regular text. */
export const voiceColor = (voices: number[]) => css(voices.length === 1 ? ["--voice", "--voice2"][voices[0]!] ?? "--text" : "--text");

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Fits the canvas to its size on the screen and returns the context in CSS pixels. */
function prepare(canvas: HTMLCanvasElement) {
  const ratio = devicePixelRatio || 1;
  const { clientWidth: width, clientHeight: height } = canvas;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

/** What to show about the person's voice: what was sung, the live point and a hint where to move. */
export interface Singer {
  /** Which voice's part they sing. */
  voice: number;
  line: (Judged | null)[];
  /** Pitch right now; null - silent. */
  midi: number | null;
  /** Difference from the singer right now, semitones; null - nothing to compare with. */
  off: number | null;
}

export class Lane {
  private readonly range: [number, number];
  private readonly words: PlacedWord[];
  private readonly colors = {
    grid: css("--grid"), text: css("--text"), dim: css("--dim"), past: css("--past"), hit: css("--hit"), miss: css("--miss"),
  };

  constructor(private readonly canvas: HTMLCanvasElement, private readonly song: Song) {
    this.range = pitchRange(song);
    const ctx = canvas.getContext("2d")!;
    ctx.font = WORD_FONT;
    this.words = placeWords(song.lines.flatMap((line) => line.words), PIXELS_PER_SECOND, (text) => ctx.measureText(text).width);
  }

  /** How many seconds of the song are visible to the left and right of the cursor. */
  visible(now: number): [number, number] {
    const width = this.canvas.clientWidth;
    return [now - (width * PLAYHEAD) / PIXELS_PER_SECOND, now + (width * (1 - PLAYHEAD)) / PIXELS_PER_SECOND];
  }

  draw(now: number, singer: Singer | null): void {
    const { ctx, width, height } = prepare(this.canvas);
    const { song, colors } = this;
    const [low, high] = this.range;
    const top = WORDS_HEIGHT + 14, bottom = 16;
    const step = (height - top - bottom) / (high - low);
    const head = width * PLAYHEAD;
    const x = (t: number) => head + (t - now) * PIXELS_PER_SECOND;
    const y = (m: number) => height - bottom - (Math.max(low, Math.min(high, m)) - low) * step;
    const [from, to] = this.visible(now);

    ctx.font = "12px system-ui, sans-serif";
    ctx.textBaseline = "middle";
    for (let m = Math.ceil(low); m <= high; m++) {
      const natural = ![1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
      if (!natural) continue;
      ctx.fillStyle = colors.grid;
      ctx.fillRect(0, y(m), width, m % 12 === 0 ? 2 : 1);
      ctx.fillStyle = colors.dim;
      if (step * 2 > 13 || m % 12 === 0) ctx.fillText(noteName(m), 8, y(m) - 8);
    }

    // Bars stand exactly on the semitones: small deviations of the singer only get in the way of reading the melody.
    const barHeight = Math.max(5, Math.min(16, step * 0.8));
    // The part being sung goes last: in a low window the bars of a duet may touch.
    const order = song.voices.map((_, n) => n).sort((a, b) => Number(a === singer?.voice) - Number(b === singer?.voice));
    for (const n of order) {
      const voice = song.voices[n]!;
      const color = voiceColor([n]);
      // The second singer's part recedes into the background when singing the first one's.
      const weight = singer && singer.voice !== n ? 0.35 : 1;
      for (const note of voice.notes) {
        if (note.end < from || note.start > to) continue;
        const left = x(note.start), width = Math.max(5, (note.end - note.start) * PIXELS_PER_SECOND - 2), barY = y(Math.round(note.midi)) - barHeight / 2;
        const past = note.end < now, active = note.start <= now && !past;
        ctx.beginPath();
        ctx.roundRect(left, barY, width, barHeight, Math.min(width, barHeight) / 2);
        ctx.fillStyle = past ? colors.past : color;
        ctx.globalAlpha = (active ? 1 : past ? 0.45 : 0.7) * (note.sure ? 1 : 0.5) * weight;
        ctx.fill();
        if (singer?.voice !== n) continue;
        // What was hit fills the bar. A late end of the previous note also counts as a hit, but it does not belong to this bar.
        const hits = stretches(singer.line, ({ time, midi, off }) =>
          off !== null && isHit(off) && time >= note.start && time <= note.end && Math.abs(midi - off - note.midi) <= SAME_NOTE ? 1 : null);
        ctx.save();
        ctx.clip();
        ctx.globalAlpha = 1;
        ctx.fillStyle = colors.hit;
        for (const [start, end] of hits) ctx.fillRect(x(start), barY, x(end) - x(start), barHeight);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }

    ctx.fillStyle = colors.grid;
    ctx.fillRect(0, WORDS_HEIGHT, width, 1);
    ctx.font = WORD_FONT;
    const shift = head - now * PIXELS_PER_SECOND;
    for (const word of this.words) {
      if (word.right + shift < 0 || word.left + shift > width) continue;
      ctx.fillStyle = word.end < now ? colors.past : word.start <= now || song.voices.length > 1 ? voiceColor(word.voices) : colors.text;
      ctx.fillText(word.text, word.left + shift, WORDS_HEIGHT - 16 - word.row * ROW_HEIGHT);
    }

    ctx.fillStyle = colors.text;
    ctx.globalAlpha = 0.35;
    ctx.fillRect(head - 1, 0, 2, height);
    ctx.globalAlpha = 1;
    if (singer) this.drawSinger(ctx, singer, x, y, head);
  }

  private drawSinger(ctx: CanvasRenderingContext2D, singer: Singer, x: (t: number) => number, y: (m: number) => number, head: number): void {
    const { colors } = this;
    const color = (off: number | null) => (off === null ? colors.dim : isHit(off) ? colors.hit : colors.miss);
    // Hits are already on the bars. Misses are thin dashes on the semitones actually sung: they differ from the bars without relying on color.
    ctx.fillStyle = colors.miss;
    for (const [start, end, midi] of stretches(singer.line, ({ off, midi }) => (off === null || isHit(off) ? null : Math.round(midi)))) {
      if (end - start < SHORTEST_MISS) continue;
      ctx.beginPath();
      ctx.roundRect(x(start), y(midi) - 2, (end - start) * PIXELS_PER_SECOND, 4, 2);
      ctx.fill();
    }
    if (singer.midi === null) return;
    ctx.fillStyle = color(singer.off);
    ctx.strokeStyle = colors.text;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(head, y(singer.midi), 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (singer.off === null || isHit(singer.off)) return;
    ctx.font = "700 17px 'Avenir Next', 'Segoe UI', system-ui, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(translate(singer.off < 0 ? "▲ higher" : "▼ lower"), head - 20, y(singer.midi));
    ctx.textAlign = "left";
  }
}

/** Stretches of time when `value` of the person's voice stays the same; null breaks a stretch. */
function stretches(line: (Judged | null)[], value: (point: Judged) => number | null): [start: number, end: number, value: number][] {
  const found: [number, number, number][] = [];
  let last: [number, number, number] | null = null;
  for (const point of line) {
    const now = point && value(point);
    if (!point || now === null) { last = null; continue; }
    if (last && last[2] === now && point.time - last[1] <= MAX_GAP_SECONDS) last[1] = point.time;
    else found.push(last = [point.time, point.time, now]);
  }
  return found;
}

/** The whole song as one strip: it shows the choruses and is handy for seeking. */
export function drawOverview(canvas: HTMLCanvasElement, song: Song, now: number): void {
  const { ctx, width, height } = prepare(canvas);
  const [low, high] = pitchRange(song);
  const x = (t: number) => (t / song.duration) * width;
  const y = (m: number) => height - 5 - ((Math.max(low, Math.min(high, m)) - low) / (high - low)) * (height - 10);
  song.voices.forEach((voice, n) => {
    const color = voiceColor([n]), past = css("--past");
    for (const note of voice.notes) {
      ctx.fillStyle = note.end < now ? past : color;
      ctx.fillRect(x(note.start), y(note.midi) - 1.5, Math.max(1, x(note.end) - x(note.start)), 3);
    }
  });
  ctx.fillStyle = css("--text");
  ctx.fillRect(x(now) - 1, 0, 2, height);
}

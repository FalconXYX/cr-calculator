/* Reading the words off a picture of a stat block.

   The pictures this is for are screenshots — Homebrewery, D&D Beyond, a
   post — rather than photographs of a book. That matters: clean pixels at a
   known size are what OCR is good at, and the perspective, shadow and page
   curl that make photographs hard are simply not there.

   Everything here is fetched when somebody first uses it and never before.
   The recogniser and its training data together are several megabytes, which
   has no business in the first load of a calculator. */

/** How far along, nought to one. Nothing about which part it is up to. */
export type OcrProgress = (fraction: number) => void;

type Worker = {
  recognize: (image: Blob) => Promise<{ data: { text: string } }>;
  setParameters: (params: Record<string, string>) => Promise<unknown>;
};

let worker: Promise<Worker> | null = null;

/* Where the current picture's progress goes. Held apart from the worker
   because the logger is attached once, when the worker is built, and the
   worker outlives the picture that happened to start it — closing over the
   first caller's callback would send the second picture's progress to a
   listener nobody is watching any more. */
let listener: OcrProgress | null = null;

/* Setting up is a download and an initialisation; recognising is the work.
   The recogniser reports each phase from nought to one on its own, so a bar
   fed the raw number would fill and reset four times over. This splits one
   bar between them, and only the first picture of a session sees the first
   part move at all. */
const SETUP_SHARE = 0.3;
let furthest = 0;

/* Which column is being read, out of how many. A two-column page is two
   passes, and without this the bar would fill, drop to nothing and fill
   again — which reads as the first attempt having failed. */
let piece = 0;
let pieces = 1;

function report(status: string, p: number): void {
  const overall = status === 'recognizing text'
    ? SETUP_SHARE + ((piece + p) / pieces) * (1 - SETUP_SHARE)
    : p * SETUP_SHARE;
  /* Never backwards. Phases can arrive out of order, and a bar that retreats
     reads as something having gone wrong. */
  furthest = Math.max(furthest, Math.min(1, overall));
  listener?.(furthest);
}

/**
 * One recogniser, started once and kept.
 *
 * Starting it costs the download and a second or two of setting up, so a
 * second picture should not pay for it again.
 */
function recogniser(): Promise<Worker> {
  worker ??= import('tesseract.js')
    /* Safari and Firefox remember a failed import, so asking again takes a new page. */
    .catch(() => {
      throw new Error('The picture reader could not be fetched. Check your connection, then reload the page.');
    })
    .then((t) => t.createWorker('eng', 1, {
      logger: (m: { status?: string; progress?: number }) => {
        if (typeof m.progress === 'number') report(m.status ?? '', m.progress);
      },
    }) as unknown as Promise<Worker>)
    .then(async (w) => {
      /* Tesseract's own answer to a dark image is to run the whole page a
         second time inverted and keep whichever read better, which doubles
         the wait on precisely the screenshots this tool sees most — the ones
         taken of a stat block on a dark background. `prepare` turns those the
         right way up before they get here, so the second pass is usually a
         second pass for nothing; `readImage` turns it back on for the pages
         where the brightness was too near the middle to call. */
      await w.setParameters({ tessedit_do_invert: '0' });
      return w;
    })
    /* A recogniser that could not be fetched is not kept: holding on to the
       failure meant every later picture failed too, even once the network
       was back, until the page was reloaded. */
    .catch((e: unknown) => {
      worker = null;
      throw e;
    });
  return worker;
}

/**
 * Start fetching the recogniser before there is anything to read.
 *
 * Called when a picture looks likely — a file being dragged over the box, the
 * file picker being opened — rather than when the section opens, because it
 * is several megabytes and most visits to this section are a text paste that
 * will never want it. Safe to call as often as you like; it is the same
 * promise every time, and it swallows its own failure so that a warm-up going
 * wrong is not an error nobody asked for. Reading a picture will raise it
 * again properly if it is still broken by then.
 */
export function warmUp(): void {
  void recogniser().catch(() => { worker = null; });
}

/** The longest side we will hand the recogniser, and the shortest we want. */
const MAX_SIDE = 2000;
const MIN_SIDE = 1000;
/**
 * The narrowest a page may be made, however tall it is.
 *
 * Capping the LONGEST side is the wrong handle for a stat block, which is
 * tall and narrow: a one-column export is about a thousand pixels across and
 * several thousand down, so the cap only ever fires on the height and the
 * only thing it takes away is the width, which is the dimension the letters
 * live in. A phone screenshot came out at 760px across and stopped being
 * legible. The floor applies to the downscale alone — the upscale branch
 * exists for a small crop and must stay free to double it.
 */
const MIN_WIDTH = 1200;

/**
 * The narrowest picture worth reading as it is.
 *
 * A screenshot taken at 100% on an ordinary display draws letters a dozen
 * pixels tall, and the recogniser reads those as noise: "15(+2)" came back
 * "1542)" and "11(+0)" as "ME)". Drawn at twice the size — what a high
 * density display would have captured — the same picture reads cleanly. The
 * pixel cap keeps a long one-column page from becoming a slow one.
 */
const MIN_READ_WIDTH = 1600;
const MAX_PIXELS = 6_000_000;

/** The pixels of a picture, or of a part of one: red, green, blue and alpha. */
interface Frame { width: number; height: number; data: Uint8ClampedArray | number[] }

/**
 * Where the page divides into two columns, or nothing if it does not.
 *
 * This is the whole reason a two-column stat block came back as nonsense.
 * Tesseract reads a page in lines, and on a block printed in two columns a
 * line runs clean through both: "Armor Class 16 Arcane Lance. Ranged Attack
 * Roll: +8, range 150 ft." — the armour class welded to an action. Nothing
 * downstream can unpick that, and it was wrecking every header line while
 * leaving the traits at the bottom intact, because that is the one stretch
 * where the right column has already run out.
 *
 * So the columns are separated before the recogniser ever sees them: count
 * the dark pixels in each vertical line of the picture and look for a tall
 * empty band down the middle. A gutter is the one place on a page of text
 * where nothing is written for the full height, which makes it easy to find
 * and hard to mistake for anything else.
 */
export function gutter(frame: Frame): { start: number; end: number } | null {
  const { width, height, data } = frame;
  const ink = new Int32Array(width);
  /* Every fourth row. A letter is many rows tall, so nothing is missed, and
     it is a quarter of the work on a picture this size. */
  for (let y = 0; y < height; y += 4) {
    const row = y * width * 4;
    const dark: number[] = [];
    for (let x = 0; x < width; x++) {
      const i = row + x * 4;
      if ((data[i]! + data[i + 1]! + data[i + 2]!) / 3 < 160) dark.push(x);
    }
    /* A row that is dark most of the way across is a rule, not writing. One
       rule drawn under a title spans both columns, and counted as ink it puts
       something in every single vertical line of the page — which leaves no
       empty band anywhere and hides the gutter completely. That is one line
       of a picture standing between a stat block being read and not. */
    if (dark.length > width * 0.5) continue;
    for (const x of dark) ink[x]! += 1;
  }

  let peak = 0;
  let total = 0;
  for (const v of ink) { if (v > peak) peak = v; total += v; }
  if (!peak) return null;

  /* Not quite zero: a stray speck or a hairline rule should not disqualify a
     gap that is plainly a gutter. */
  const quiet = peak * 0.02;
  const narrowest = Math.max(4, Math.round(width * 0.012));
  const firstLine = linesIn(frame, 0, width)[0] ?? 0;
  let best: { start: number; end: number; lines: number } | null = null;
  let run = -1;
  for (let x = 0; x <= width; x++) {
    const empty = x < width && ink[x]! <= quiet;
    if (empty && run < 0) run = x;
    if (!empty && run >= 0) {
      const middle = (run + x) / 2;
      /* Only the middle of the page. The margins are empty too, and they are
         not somewhere to cut. */
      if (x - run >= narrowest && middle > width * 0.3 && middle < width * 0.7) {
        /* A column has six lines or more that start against its edge, or
           fewer from the top of the page down. The gap inside an ability
           table can be wider, but only the table's own rows start there. */
        const lines = linesIn(frame, x, Math.min(width, x + Math.ceil(width * 0.03)));
        const isColumn = lines.length >= 6 || (lines[0] ?? height) <= firstLine + height * 0.1
          || (lines.length >= 3 && x - run >= width * 0.025
            && !isLevel(lines, linesIn(frame, 0, run), width));
        const isBetter = !best || lines.length > best.lines
          || (lines.length === best.lines && x - run > best.end - best.start);
        if (isColumn && isBetter) best = { start: run, end: x, lines: lines.length };
      }
      run = -1;
    }
  }
  if (!best) return null;

  /* Both sides have to be carrying text. Otherwise this is one column that
     happens to have a quiet strip down it, and splitting would invent a
     second column out of white space.

     Asymmetric, because this app's own two-column export is lopsided by
     design: the name, the defences, the ability table and the traits are all
     pinned into the left column, so a small creature leaves the right one
     thin and a plain 15-to-85 band refused to split one export in six. The
     floor is what keeps a scrollbar, a page-number rail or a margin note
     from being promoted to a column, and it does not move. */
  let leftInk = 0;
  for (let x = 0; x < best.start; x++) leftInk += ink[x]!;
  const share = leftInk / total;
  const minor = Math.min(share, 1 - share);
  if (minor < MINOR_INK) return null;
  if (share > 0.15 && share < 0.85) return best;
  /* Lopsided, so the gap has to be unarguable: blank nearly all the way
     down, not merely blank on balance. */
  let blank = 0;
  let rows = 0;
  for (let y = 0; y < height; y += 4) {
    rows++;
    let found = false;
    for (let x = best.start; x < best.end && !found; x++) {
      const i = (y * width + x) * 4;
      if ((data[i]! + data[i + 1]! + data[i + 2]!) / 3 < 160) found = true;
    }
    if (!found) blank++;
  }
  return rows > 0 && blank / rows >= 0.95 ? best : null;
}

/** The least share of the ink a strip may hold and still be a column. */
const MINOR_INK = 0.08;

/**
 * Every place the page divides, up to three cuts.
 *
 * The first is found exactly as it always was, in the middle half of the
 * page, so nothing that reads as one column today starts being split. Only
 * once a page has proved it is in columns do the later cuts look further out,
 * which is what finds a third column and a sidebar.
 */
export function gutters(frame: Frame): { start: number; end: number }[] {
  const first = gutter(frame);
  if (!first) return [];
  const cuts = [first];
  for (let more = 0; more < 2; more++) {
    /* In order across the page. A cut found left of an earlier one used to
       leave the edges out of order, so the same strip was searched again and
       the same cut added twice — and the picture between them was read twice
       over, once as a column of negative width. */
    const ordered = [...cuts].sort((a, b) => a.start - b.start);
    const edges = [0, ...ordered.flatMap((c) => [c.start, c.end]), frame.width];
    let added: { start: number; end: number } | null = null;
    for (let i = 0; i < edges.length - 1 && !added; i += 2) {
      const from = edges[i]!;
      const to = edges[i + 1]!;
      if (to - from < frame.width * 0.2) continue;
      const piece = slice(frame, from, to);
      const found = gutter(piece);
      /* A short column has word gaps that line up from top to bottom, and cutting at one splits a line in two. */
      if (found && linesIn(frame, from, from + found.start).length >= 6
        && linesIn(frame, from + found.end, to).length >= 6) {
        added = { start: from + found.start, end: from + found.end };
      }
    }
    if (!added) break;
    cuts.push(added);
  }
  return cuts.sort((a, b) => a.start - b.start);
}

/** One vertical strip of a frame, as its own frame. */
function slice(frame: Frame, from: number, to: number): Frame {
  const width = to - from;
  const data = new Array<number>(width * frame.height * 4);
  for (let y = 0; y < frame.height; y++) {
    for (let x = 0; x < width; x++) {
      const src = (y * frame.width + from + x) * 4;
      const dst = (y * width + x) * 4;
      data[dst] = frame.data[src]!;
      data[dst + 1] = frame.data[src + 1]!;
      data[dst + 2] = frame.data[src + 2]!;
      data[dst + 3] = frame.data[src + 3]!;
    }
  }
  return { width, height: frame.height, data };
}

/** Whether every line on the right stands beside one on the left, as the rows of a table do. */
const isLevel = (right: readonly number[], left: readonly number[], width: number): boolean =>
  right.every((y) => left.some((other) => Math.abs(other - y) <= width * 0.004));

/** Where each line of text in one vertical strip starts: runs of rows with ink, three or more tall. */
function linesIn(frame: Frame, from: number, to: number): number[] {
  const { width, height, data } = frame;
  const lines: number[] = [];
  let run = 0;
  for (let y = 0; y <= height; y++) {
    let ink = false;
    for (let x = from; y < height && x < to && !ink; x++) {
      const i = (y * width + x) * 4;
      ink = (data[i]! + data[i + 1]! + data[i + 2]!) / 3 < 160;
    }
    if (ink) run++;
    else { if (run >= 3) lines.push(y - run); run = 0; }
  }
  return lines;
}

type Colour = readonly [red: number, green: number, blue: number];

/** How far apart two colours are, by the channel that differs most. */
const distance = (a: Colour, b: Colour): number =>
  Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

/** How bright a colour looks. */
const brightness = (red: number, green: number, blue: number): number =>
  0.299 * red + 0.587 * green + 0.114 * blue;

/** Whether a colour so far from the paper's looks light, though one channel is far off: yellow on white. */
function isMarker(red: number, green: number, blue: number): boolean {
  const furthest = Math.max(Math.abs(red), Math.abs(green), Math.abs(blue));
  return furthest > 60 && Math.abs(brightness(red, green, blue)) < Math.min(100, 0.65 * furthest);
}

/** Whether a highlighter was used on a page. A JPEG has specks of such colours, but no flat patch of one. */
function hasMarker([red, green, blue]: Colour, { width, data }: Frame): boolean {
  const isFlat = (i: number): boolean => [-8, 8, -8 * width, 8 * width].every((step) =>
    [i, i + 1, i + 2].every((at) => Math.abs((data[at + step] ?? 0) - data[at]!) <= 8));
  let flat = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (isMarker(data[i]! - red, data[i + 1]! - green, data[i + 2]! - blue) && isFlat(i)) flat += 1;
  }
  return flat > data.length / 40_000;
}

/** The commonest colour in every so many pixels of a picture, which is the paper. */
function paper(data: Uint8ClampedArray | number[], step = 37): Colour {
  const counts = new Map<number, number>();
  for (let i = 0; i < data.length; i += 4 * step) {
    const key = ((data[i]! >> 3) << 10) | ((data[i + 1]! >> 3) << 5) | (data[i + 2]! >> 3);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let key = 0;
  let most = 0;
  for (const [k, n] of counts) if (n > most) { most = n; key = k; }
  return [((key >> 10) & 31) * 8 + 4, ((key >> 5) & 31) * 8 + 4, (key & 31) * 8 + 4];
}

/** A part of a picture. Its right and bottom edges are just outside it. */
interface Box { left: number; right: number; top: number; bottom: number }

/** A picture being cleaned: whether it is highlighted, which pixels are ink, and the grey of each. */
interface Page { width: number; height: number; isMarked: boolean; ink: Uint8Array; grey: Uint8ClampedArray }

/** Works out the ink and the greys of one part, against the colour it is printed on. */
function readAgainst(colour: Colour, { data }: Frame, page: Page, box: Box): void {
  for (let y = box.top; y < box.bottom; y++) {
    for (let at = y * page.width + box.left; at < y * page.width + box.right; at++) {
      const i = at * 4;
      const red = data[i]! - colour[0];
      const green = data[i + 1]! - colour[1];
      const blue = data[i + 2]! - colour[2];
      page.ink[at] = Math.abs(red) + Math.abs(green) + Math.abs(blue) > 90 ? 1 : 0;
      /* Taken for how bright it looks, a highlighter stays light around its writing. */
      const contrast = page.isMarked && isMarker(red, green, blue)
        ? Math.abs(brightness(red, green, blue))
        : Math.max(Math.abs(red), Math.abs(green), Math.abs(blue));
      page.grey[at] = 255 - Math.min(255, Math.round((255 * contrast) / 200));
    }
  }
}

/** Ink without a break along one row of pixels. */
interface Run { y: number; from: number; to: number }

function* runsOfInk({ width, height, ink }: Page, shortest: number): Generator<Run> {
  for (let y = 0; y < height; y++) {
    let length = 0;
    for (let x = 0; x <= width; x++) {
      if (x < width && ink[y * width + x]) { length++; continue; }
      if (length >= shortest) yield { y, from: x - length, to: x };
      length = 0;
    }
  }
}

/** Whether the strip around a run is more of the same. Around a divider it is paper. */
function isShaded({ width, height, ink }: Page, { y, from, to }: Run, reach: number): boolean {
  let inked = 0;
  let seen = 0;
  for (let row = Math.max(0, y - reach); row <= Math.min(height - 1, y + reach); row += 2) {
    for (let x = from; x < to; x += Math.ceil((to - from) / 32)) {
      seen++;
      inked += ink[row * width + x]!;
    }
  }
  return inked >= seen * 0.7;
}

const colourAt = ({ width, data }: Frame, x: number, y: number): Colour => {
  const at = (y * width + x) * 4;
  return [data[at]!, data[at + 1]!, data[at + 2]!];
};

/**
 * Whether a run is one more row of a box above it.
 *
 * White writing breaks a dark bar's rows, so its next whole one may be a line
 * of text further down. At one edge or the other its colour goes on between
 * them. Under a stripe there is paper, or another bar.
 */
function goesOnFrom(frame: Frame, { left, right, bottom }: Box, { y, from, to }: Run): boolean {
  const start = Math.max(left, from);
  const end = Math.min(right, to);
  if (y - bottom > frame.width * 0.06 || end - start <= (to - from) / 2) return false;
  return [start + 2, end - 3].some((x) => {
    const colour = colourAt(frame, x, bottom - 1);
    for (let row = bottom; row <= y; row++) if (distance(colourAt(frame, x, row), colour) > 32) return false;
    return true;
  });
}

/** Shaded runs put together into the title bars and cells they are the rows of. */
function shadedBoxes(frame: Frame, page: Page, shortest: number, reach: number): Box[] {
  const boxes: Box[] = [];
  for (const run of runsOfInk(page, shortest)) {
    if (!isShaded(page, run, reach)) continue;
    const { y, from, to } = run;
    const box = boxes.find((above) => goesOnFrom(frame, above, run));
    if (box) {
      box.left = Math.min(box.left, from);
      box.right = Math.max(box.right, to);
      box.bottom = y + 1;
    } else boxes.push({ left: from, right: to, top: y, bottom: y + 1 });
  }
  return boxes;
}

/** The main colour of a box, and how much of the box it fills. */
function fillOf({ width, data }: Frame, box: Box): { colour: Colour; share: number } {
  const sample: number[] = [];
  for (let y = box.top; y < box.bottom; y += 2) {
    for (let x = box.left; x < box.right; x += 3) {
      const at = (y * width + x) * 4;
      sample.push(data[at]!, data[at + 1]!, data[at + 2]!, 255);
    }
  }
  const colour = paper(sample, 1);
  let filled = 0;
  for (let at = 0; at < sample.length; at += 4) {
    if (distance([sample[at]!, sample[at + 1]!, sample[at + 2]!], colour) <= 32) filled += 4;
  }
  return { colour, share: filled / sample.length };
}

const whiten = ({ width, height, grey }: Page, { left, right, top, bottom }: Box): void => {
  for (let y = Math.max(0, top); y < Math.min(height, bottom); y++) {
    grey.fill(255, y * width + left, y * width + right);
  }
};

/**
 * Evens out the light on a photograph with one side or its corners in shadow.
 *
 * It is cut into squares, and each is brightened by as much as its paper is
 * darker than the brightest. A big step from one square to those near it is the
 * edge of a panel, not a shadow, and then nothing is changed.
 */
function evenLight(frame: Frame): void {
  const { width, height, data } = frame;
  const side = Math.ceil(width / 23);
  const papers: (number | null)[][] = [];
  for (let top = 0; top < height; top += side) {
    const row: (number | null)[] = [];
    for (let left = 0; left < width; left += side) {
      const [right, bottom] = [Math.min(width, left + side), Math.min(height, top + side)];
      const { colour, share } = fillOf(frame, { left, right, top, bottom });
      row.push(share < 0.5 ? null : brightness(...colour));
    }
    papers.push(row);
  }
  const around = <T>(rows: readonly T[][], down: number, across: number): T[] =>
    rows.slice(Math.max(0, down - 2), down + 3)
      .flatMap((row) => row.slice(Math.max(0, across - 2), across + 3));
  /* The middle one of a square and those around it, so that a bar or a drawing changes nothing. */
  const lights = papers.map((row, down) => row.map((_, across) => {
    const near = around(papers, down, across).filter((light) => light !== null).sort((a, b) => a - b);
    return near[near.length >> 1] ?? brightness(...paper(data));
  }));
  const all = lights.flat();
  const brightest = Math.max(...all);
  const isStep = lights.some((row, down) => row.some((light, across) =>
    around(lights, down, across).some((other) => Math.abs(other - light) > 64)));
  /* A title band is a small part of the page, and a dark panel starts at once. */
  if (isStep || all.filter((light) => light < brightest - 40).length < all.length / 10) return;
  for (let i = 0; i < data.length; i++) {
    const [x, y] = [(i >> 2) % width, Math.floor(i / 4 / width)];
    data[i] = Math.min(255, (data[i]! * brightest) / lights[Math.floor(y / side)]![Math.floor(x / side)]!);
  }
}

/**
 * Black ink on white, with the dividers erased and every shaded band read
 * against its own colour.
 *
 * A divider swallows the line under it, and a fixed grey read tinted paper as
 * ink and hid the gutter. A title bar or a shaded cell is a long run of ink
 * too, row after row, and erasing that took the writing on it.
 */
export function inkOnly(frame: Frame): void {
  evenLight(frame);
  const { width, height, data } = frame;
  const background = paper(data);
  const pixels = width * height;
  const isMarked = hasMarker(background, frame);
  const page = { width, height, isMarked, ink: new Uint8Array(pixels), grey: new Uint8ClampedArray(pixels) };
  readAgainst(background, frame, page, { left: 0, right: width, top: 0, bottom: height });

  /* No word is this long, even in a small crop whose letters run together. */
  const divider = Math.max(160, Math.round(width * 0.2));
  const reach = Math.max(6, Math.round(width * 0.01));
  /* Bands first, or a divider drawn along the edge of one is taken for part of it. */
  for (const box of shadedBoxes(frame, page, width / 10, reach)) {
    const { colour, share } = fillOf(frame, box);
    /* Small letters leave little of a highlighter showing. A dark box is often letters that touch. */
    const least = brightness(...colour) > brightness(...background) - 100 ? 0.3 : 0.5;
    /* Bold letters that touch look shaded too, but not this deep, or not in a colour of their own. */
    if (share < least || box.bottom - box.top < reach * 1.5 || distance(colour, background) <= 16) continue;
    readAgainst(colour, frame, page, box);
    whiten(page, { ...box, top: box.top - (reach >> 1), bottom: box.top });
    whiten(page, { ...box, top: box.bottom, bottom: box.bottom + (reach >> 1) });
  }
  /* With the faint rows either side that antialiasing leaves. */
  for (const { y, from, to } of runsOfInk(page, divider)) {
    whiten(page, { left: from, right: to, top: y - 2, bottom: y + 3 });
  }
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = page.grey[i / 4]!;
}

/**
 * The picture, at a size worth spending time on, the right way up, and in
 * reading order.
 *
 * Recognition cost goes with the pixel count, and a screenshot from a modern
 * display is mostly pixels nobody needs: text two or three times larger than
 * the recogniser can use. Coming down to 2000 across is most of the saving
 * and costs no accuracy. Small crops go the other way — under 1000 the
 * letters are too few pixels to tell apart, and doubling them reads better
 * even though it is slower.
 *
 * A dark background is inverted here rather than left to Tesseract, which
 * would otherwise find out the expensive way. See `recogniser`.
 *
 * Returns one picture, or two when the page is in columns — left then right,
 * which is the order they are meant to be read in.
 */
async function prepare(image: Blob): Promise<{ parts: Blob[]; unsure: boolean }> {
  const bitmap = await createImageBitmap(image);
  const longest = Math.max(bitmap.width, bitmap.height);
  const up = bitmap.width < MIN_READ_WIDTH
    ? Math.max(1, Math.min(2, MIN_READ_WIDTH / bitmap.width,
      Math.sqrt(MAX_PIXELS / (bitmap.width * bitmap.height))))
    : 1;
  const scale = up > 1 ? up
    : longest > MAX_SIDE
      ? Math.max(MAX_SIDE / longest, Math.min(1, MIN_WIDTH / bitmap.width))
      : longest < MIN_SIDE ? Math.min(2, MIN_SIDE / longest)
        : 1;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  /* No `willReadFrequently`: that asks for a canvas backed by the processor,
     which is the right trade for many small readbacks and the wrong one here,
     where a single large picture is scaled once and read once. */
  const ctx = canvas.getContext('2d');
  if (!ctx) return { parts: [image], unsure: false };
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = frame.data;
  /* Mean brightness off a sample rather than every pixel. Every fiftieth is
     tens of thousands of readings on any picture worth reading, which settles
     light against dark long before the answer could change. */
  let sum = 0;
  let seen = 0;
  for (let i = 0; i < px.length; i += 4 * 50) {
    sum += (px[i]! + px[i + 1]! + px[i + 2]!) / 3;
    seen++;
  }
  const brightness = seen > 0 ? sum / seen : 255;
  /* How close the call was. A stat block on a card, on a page of a different
     tone, averages out somewhere in the middle and the answer is a coin
     flip — so where it is close the recogniser is allowed to try both and
     keep whichever read better. Where it is not close, it is told not to
     bother, which is what makes a plainly dark screenshot fast. */
  const unsure = Math.abs(brightness - 110) < 40;
  if (seen > 0 && brightness < 110) {
    for (let i = 0; i < px.length; i += 4) {
      px[i] = 255 - px[i]!;
      px[i + 1] = 255 - px[i + 1]!;
      px[i + 2] = 255 - px[i + 2]!;
    }
  }
  inkOnly(frame);
  ctx.putImageData(frame, 0, 0);

  const split = gutters(frame);
  const cuts: (readonly [number, number])[] = [];
  let from = 0;
  for (const cut of split) { cuts.push([from, cut.start]); from = cut.end; }
  cuts.push([from, canvas.width]);

  const parts = await Promise.all(cuts.map(([from, to]) => {
    if (from === 0 && to === canvas.width) return toBlob(canvas, image);
    const part = document.createElement('canvas');
    part.width = to - from;
    part.height = canvas.height;
    const pctx = part.getContext('2d');
    if (!pctx) return toBlob(canvas, image);
    pctx.drawImage(canvas, from, 0, part.width, part.height, 0, 0, part.width, part.height);
    return toBlob(part, image);
  }));
  return { parts, unsure };
}

function toBlob(canvas: HTMLCanvasElement, fallback: Blob): Promise<Blob> {
  return new Promise<Blob>((resolve) => {
    canvas.toBlob((blob) => resolve(blob ?? fallback), 'image/png');
  });
}

/* ---------------- What recognition gets wrong ---------------- */

/** A one drawn as a plain stroke, as recognition hands it back. */
const strokesToOnes = (text: string): string => text.replace(/[|[\]!lI]/g, '1');

/** A plus read as a four is out by forty, and no bonus in the game reaches forty. */
const plus = (whole: string, before: string, digits: string, after = ''): string =>
  (Number(digits) <= 25 ? `${before}+${digits}${after}` : whole);

/** "Attack Roll: 49" is +9, and so is "49 to hit". */
const ATTACK_ROLL = /((?:Attack Roll|MWA|RWA|MSA|RSA):?[ \t]*)4(\d{1,2})(?!\d)/g;
const TO_HIT = /(?<![\d+\-])4(\d{1,2})([ \t]+to hit)/g;
/** "Skills Perception 46" is +6. */
const BONUS_LINE = /^[ \t]*(?:Saving Throws|Saves|Skills)\b.*$/gim;
const LISTED_BONUS = /([A-Za-z][ \t]+)4(\d{1,2})(?!\d)/g;
/** A row of scores with their modifiers in brackets, where "(45" is "(+5" and "(4+0)" is "(+0)".
    Elsewhere "(40 ft.)" is forty feet. */
const BRACKETED_ROW = /^(?=(?:.*?\d[ \t]*\(){3}).*$/gm;
/** A row of scores with modifiers and saves, where "Con2|" is 21 and "+|" is +1. */
const SIGNED_ROW = /^.*\b(?:Str|Dex|Con|Int|Wis|Cha).*(?:[+\-\u2212\u2013\u2014=].*){2}$/gim;
/** A number standing on its own, with letters in it. */
const LONE_NUMBER = /(?<![A-Za-z0-9|[\]!])(?=[|[\]!lIoO]*\d)[0-9|[\]!lIoO]{1,4}(?![A-Za-z0-9|[\]!])/g;
/** An armour class, hit points or a rating that is all strokes. */
const ALL_STROKES = new RegExp(
  '^([ \\t]*(?:Armor Class|AC|Hit Points|HP|Challenge|CR)[ \\t]*:?[ \\t]*)([|[\\]!lI]{1,3})'
  + '(?=[ \\t]*\\(|[ \\t]*$)', 'gim',
);
/** "Hit: l Piercing damage", and a score that is all strokes in front of its bracket. */
const ONE_DAMAGE = /(Hit:[ \t]*)[|[\]!lI](?=[ \t]+(?:\(|[A-Z][a-z]+[ \t]+damage))/g;
const SCORE_OF_STROKES = /(^|[ \t])([|[\]!lI]{1,2})(?=[ \t]?\([+\-\u2212\u2013]?\d{1,2}\))/gm;
/** Dice with letters in them: "l0d10", or "1d\u00e9" for 1d6. */
const DICE = /(\(|\b)([0-9|[\]!lI]{1,2})[ \t]?d[ \t]?([0-9|[\]!lI\u00e9]{1,3})(?=[ \t]*[)+\-\u2013\u2212])/g;
/** An entry's name with its full stop read as a comma: "Dreadful Glare, Wisdom Saving Throw: DC 17". */
const NAME_THEN_COMMA = new RegExp(
  "^([ \\t]*[A-Z][A-Za-z'\u2019-]*"
  + "(?:[ \\t]+(?:[A-Z][A-Za-z'\u2019-]*|of|the|and|or|a|an|in|on|to|from|with|for)){0,4}"
  + '(?:[ \\t]*\\([^)]{1,40}\\))?),(?=[ \\t]+(?:Melee|Ranged|Trigger|'
  + '(?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)[ \\t]+Saving[ \\t]+Throw)\\b)', 'gm',
);

/** What a stat block's own shape puts right in recognised text. In a paste a table's bars would be ones. */
export function repairMisreads(text: string): string {
  return text
    .replace(ATTACK_ROLL, (whole, before: string, digits: string) => plus(whole, before, digits))
    .replace(TO_HIT, (whole, digits: string, after: string) => plus(whole, '', digits, after))
    .replace(BONUS_LINE, (line) =>
      line.replace(LISTED_BONUS, (whole, before: string, digits: string) => plus(whole, before, digits)))
    .replace(BRACKETED_ROW, (row) =>
      row.replace(/\(4(?=[+\-\u2212\u2013]\d)/g, '(').replace(/\(4(\d)(?=[)\s]|$)/g, '(+$1'))
    .replace(LONE_NUMBER, (number) => strokesToOnes(number).replace(/[oO]/g, '0'))
    .replace(ALL_STROKES, (_, label: string, strokes: string) => label + strokesToOnes(strokes))
    .replace(SIGNED_ROW, (row) =>
      row.replace(/(?<=[A-Za-z\d+\-\u2212\u2013\u2014=])[|[\]!]+/g, strokesToOnes))
    .replace(ONE_DAMAGE, '$11')
    .replace(DICE, (whole, before: string, count: string, die: string) => {
      const sides = die.replace(/\u00e9(?=\d)/g, '').replace(/\u00e9/g, '6');
      return /\d/.test(count + die) ? `${before}${strokesToOnes(count)}d${strokesToOnes(sides)}` : whole;
    })
    .replace(NAME_THEN_COMMA, '$1.')
    .replace(SCORE_OF_STROKES, (_, before: string, strokes: string) => before + strokesToOnes(strokes));
}

/**
 * Whatever text is in the picture.
 *
 * Two columns are left to the recogniser's own page analysis. It is right
 * often enough on a screenshot, and when it is wrong the reader downstream
 * still finds the header lines — which is where the numbers that matter are.
 */
export async function readImage(image: Blob, onProgress: OcrProgress): Promise<string> {
  listener = onProgress;
  furthest = 0;
  onProgress(0);
  try {
    /* Preparing the picture is an optimisation, not a requirement. A format
       the canvas will not decode should cost the saving, not the reading. */
    const [engine, ready] = await Promise.all([
      recogniser(),
      prepare(image).catch(() => ({ parts: [image], unsure: true })),
    ]);
    const { parts, unsure } = ready;
    await engine.setParameters({ tessedit_do_invert: unsure ? '1' : '0' });
    const out: string[] = [];
    pieces = parts.length;
    for (const [i, part] of parts.entries()) {
      piece = i;
      const { data } = await engine.recognize(part);
      out.push(data.text.trim());
    }
    /* A blank line between the columns, which is what tells the reader
       downstream that the right column starts a new thing rather than
       continuing the last sentence of the left one. */
    return repairMisreads(out.filter(Boolean).join('\n\n'));
  } finally {
    /* Only if it is still this read's. A second picture chosen while this one
       was reading has its own listener by now, and clearing that would freeze
       its progress bar until it finished. */
    if (listener === onProgress) {
      listener = null;
      piece = 0;
      pieces = 1;
    }
  }
}

/** The first image on a clipboard or in a drop, if there is one. */
export function imageFrom(source: DataTransfer | null | undefined): File | null {
  for (const file of source?.files ?? []) {
    if (file.type.startsWith('image/')) return file;
  }
  return null;
}

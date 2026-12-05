export interface FitColumn {
  id: string;
  /** Text gives way: it is cut with «…» down to `floor`. Every other kind keeps its natural width. */
  text: boolean;
  /** Widest cell or footer of the column, in px, without padding. */
  natural: number;
  /** Width of the header, which never wraps or gets cut. */
  header: number;
  /** Never hidden to make room (the main text, the status, the row actions, a column the reader chose). */
  keep: boolean;
  /** Narrowest this text may be cut to, when it should hold more than the others (the row's main text). */
  floor?: number;
}

export interface Fit {
  /** Width of each shown text column's content, in px. */
  widths: Record<string, number>;
  /** Columns left out because the table would otherwise scroll sideways, rightmost first. */
  hidden: string[];
  /** False when even the kept columns at their narrowest are wider than the room, so the table scrolls. */
  fits: boolean;
}

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

/**
 * Lays a table out in `room` px with one line per row: text columns shrink toward `floor`, then the rightmost
 * column that may go is hidden, until everything fits. Spare room goes back to text that was capped.
 */
export function fitColumns(cols: FitColumn[], room: number, pad: number, floor = 96, cap = 360): Fit {
  const shown = [...cols];
  const hidden: string[] = [];
  for (;;) {
    const text = shown.filter((c) => c.text);
    const space = room - sum(shown.map((c) => (c.text ? 0 : Math.max(c.natural, c.header)) + pad));
    const want = text.map((c) => Math.max(c.header, Math.min(c.natural, cap)));
    const low = text.map((c, i) => Math.min(want[i]!, Math.max(c.header, c.floor ?? floor)));
    let drop = shown.length - 1;
    while (drop >= 0 && shown[drop]!.keep) drop--;
    if (sum(low) <= space || drop < 0) {
      let widths: number[];
      if (sum(want) <= space) {
        // Only text cut at the cap waits for room. A column whose header is wider than its values («Dự án»: 06, 07) has
        // natural < want; counted as negative it turned the share negative and stretched that column 3-5× past the box.
        const short = text.map((c, i) => Math.max(0, c.natural - want[i]!));
        const k = sum(short) ? Math.min(1, (space - sum(want)) / sum(short)) : 0;
        widths = want.map((w, i) => w + short[i]! * k);
      } else {
        const k = Math.max(0, (space - sum(low)) / (sum(want) - sum(low)));
        widths = low.map((l, i) => l + (want[i]! - l) * k);
      }
      return { widths: Object.fromEntries(text.map((c, i) => [c.id, Math.floor(widths[i]!)])), hidden, fits: sum(low) <= space };
    }
    hidden.push(shown[drop]!.id);
    shown.splice(drop, 1);
  }
}

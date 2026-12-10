// Reads the text out of Word (.docx) and PDF files, on this device.
// Each Line is one paragraph, or one table row with its cells.
import { strFromU8, unzipSync } from 'fflate';

export interface Line {
  text: string;
  cells?: string[];
  heading?: boolean;
}

const decode = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');

const clean = (s: string) => s.replace(/[ \t ]+/g, ' ').trim();

/** Paragraphs and table rows from the main part of a Word document. A short paragraph set all in bold counts as a heading. */
export function xmlLines(xml: string): Line[] {
  const out: Line[] = [];
  const re = /<(\/?)w:(tbl|tr|tc|p|pPr|r|t|tab|br|cr|pStyle|rStyle|b)\b([^>]*?)(\/?)>/g;
  let depth = 0;
  let cells: string[] = [];
  let cell: string[] = [];
  let para = '';
  let heading = false;
  let inPPr = false;
  let inRun = false;
  let runBold = false;
  let boldChars = 0;
  let plainChars = 0;
  const endPara = () => {
    const text = clean(para);
    const strong = boldChars > 0 && plainChars === 0 && text.length <= 80;
    if (depth > 0) text && cell.push(text);
    else if (text) out.push({ text, ...(heading || strong ? { heading: true } : {}) });
    para = '';
    heading = false;
    boldChars = plainChars = 0;
  };
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const [, close, tag, attrs, selfClose] = m;
    if (tag === 't') {
      if (close || selfClose) continue;
      const end = xml.indexOf('</w:t>', re.lastIndex);
      if (end < 0) break;
      const t = decode(xml.slice(re.lastIndex, end));
      para += t;
      const n = t.trim().length;
      if (inRun && runBold) boldChars += n;
      else plainChars += n;
      re.lastIndex = end;
    } else if (tag === 'tab') para += ' ';
    else if (tag === 'br' || tag === 'cr') {
      if (depth > 0) para += ' ';
      else endPara();
    } else if (tag === 'pStyle') heading = /w:val="(Heading|Title|Subtitle)/i.test(attrs);
    else if (tag === 'pPr') inPPr = !close && !selfClose;
    else if (tag === 'r') {
      inRun = !close && !selfClose;
      runBold = false;
    } else if (tag === 'b') {
      // <w:b/> in a run's properties; the one in a paragraph's own properties only marks the pilcrow.
      if (inRun && !inPPr) runBold = !/w:val="(0|false|off)"/i.test(attrs);
    } else if (tag === 'rStyle') {
      if (inRun && /w:val="(Strong|Bold)/i.test(attrs)) runBold = true;
    } else if (tag === 'p') {
      if (close || selfClose) endPara();
    } else if (tag === 'tbl') depth += close ? -1 : 1;
    else if (depth === 1 && close) {
      if (tag === 'tc') {
        cells.push(cell.join(' '));
        cell = [];
      } else if (tag === 'tr') {
        if (cells.some((c) => c)) out.push({ text: cells.filter((c) => c).join(' '), cells });
        cells = [];
      }
    }
  }
  endPara();
  return out;
}

const unmark = (s: string) =>
  s
    .replace(/\*\*(\S(?:.*?\S)?)\*\*/g, '$1')
    .replace(/(^|[\s(])__(\S(?:.*?\S)?)__(?=$|[\s.,;:)])/g, '$1$2')
    .replace(/^\*\*\s*|\s*\*\*$/g, '')
    .trim();

/**
 * Text pasted in from a chat assistant keeps its markdown: "### Name" and "**Name**" headings,
 * and bold marks inside the prose. Turn the headings into headings and drop the marks.
 * A bold heading that Word broke in two ("**Ha", then "rrington Felix**") is mended.
 */
export function tidyLines(lines: Line[]): Line[] {
  const out: Line[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.cells) {
      const cells = l.cells.map(unmark);
      out.push({ text: cells.filter(Boolean).join(' '), cells });
      continue;
    }
    let t = l.text;
    let heading = !!l.heading;
    const next = lines[i + 1];
    if (next && !next.cells && /^\*\*(?!.*\*\*)/.test(t) && /^(?!.*\*\*.*\*\*).+\*\*$/.test(next.text) && t.length + next.text.length < 70) {
      t += (/^\p{Ll}/u.test(next.text) ? '' : ' ') + next.text;
      i++;
    }
    const hash = t.match(/^#{1,6}\s+(.*?)[\s#]*$/);
    if (hash) {
      t = hash[1];
      heading = true;
    }
    const bold = t.match(/^(\*\*|__)(.+?)\1\s*:?$/);
    if (bold && !/\*\*|__/.test(bold[2]) && bold[2].length <= 80) {
      t = bold[2];
      heading = true;
    }
    t = unmark(t);
    if (t) out.push({ text: t, ...(heading ? { heading: true } : {}) });
  }
  return out;
}

export function docxLines(buf: Uint8Array): Line[] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(buf, { filter: (f) => f.name === 'word/document.xml' });
  } catch {
    throw new Error('it is not a readable Word document');
  }
  const xml = files['word/document.xml'];
  if (!xml) throw new Error('it is not a Word document (.docx)');
  return tidyLines(xmlLines(strFromU8(xml)));
}

export interface Item {
  str: string;
  x: number;
  y: number; // baseline, measured up from the bottom of the page
  w: number;
  h: number;
}

interface Run {
  text: string;
  x0: number;
  x1: number;
  y: number;
  h: number;
}

/** Text items from one PDF page, grouped into lines and then paragraphs. */
export function pageLines(items: Item[]): Line[] {
  const its = items.filter((i) => i.str.trim() && i.h > 0).sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Item[][] = [];
  for (const it of its) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].y - it.y) < 0.5 * Math.max(row[0].h, it.h)) row.push(it);
    else rows.push([it]);
  }
  const runs: Run[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    // Wide gaps split a row into chunks (a strip of grades, say); short chunks stand as their own lines.
    const chunks: Run[] = [];
    for (const it of row) {
      const c = chunks[chunks.length - 1];
      const gap = c ? it.x - c.x1 : 0;
      if (c && gap <= 4 * it.h) {
        c.text += (gap > 0.12 * it.h && !/\s$/.test(c.text) && !/^\s/.test(it.str) ? ' ' : '') + it.str;
        c.x1 = it.x + it.w;
        c.h = Math.max(c.h, it.h);
      } else chunks.push({ text: it.str, x0: it.x, x1: it.x + it.w, y: it.y, h: it.h });
    }
    if (chunks.length > 1 && chunks.every((c) => c.text.length < 40)) runs.push(...chunks);
    else runs.push({ text: chunks.map((c) => c.text).join(' '), x0: chunks[0].x0, x1: chunks[chunks.length - 1].x1, y: row[0].y, h: Math.max(...chunks.map((c) => c.h)) });
  }
  if (!runs.length) return [];
  const hs = runs.map((r) => r.h).sort((a, b) => a - b);
  const body = hs[Math.floor(hs.length / 2)];
  const left = Math.min(...runs.map((r) => r.x0));
  const right = Math.max(...runs.map((r) => r.x1));
  const out: Line[] = [];
  let prev: Run | null = null;
  for (const r of runs) {
    const text = clean(r.text);
    if (!text) continue;
    const joins =
      prev &&
      prev.y !== r.y &&
      Math.abs(prev.h - r.h) < 0.1 * r.h &&
      prev.y - r.y < 1.6 * r.h &&
      prev.x1 > left + 0.75 * (right - left);
    if (joins) {
      const last = out[out.length - 1];
      last.text += (last.text.endsWith('-') && /^[a-z]/.test(text) ? '' : ' ') + text;
    } else out.push({ text, ...(r.h > 1.15 * body ? { heading: true } : {}) });
    prev = r;
  }
  return out;
}

/** Drop running headers, footers and page numbers: short lines repeated at the edge of most pages. */
export function dropRepeats(pages: Line[][]): Line[] {
  const norm = (s: string) => s.toLowerCase().replace(/\d+/g, '#');
  const seen = new Map<string, number>();
  const depth = (p: Line[]) => (p.length >= 8 ? 2 : 1);
  const edge = (p: Line[]) => [...new Set([...p.slice(0, depth(p)), ...p.slice(-depth(p))].map((l) => norm(l.text)))];
  for (const p of pages) for (const k of edge(p)) seen.set(k, (seen.get(k) ?? 0) + 1);
  const repeated = new Set([...seen].filter(([, n]) => pages.length >= 3 && n >= 3 && n > pages.length / 2).map(([k]) => k));
  return pages.flatMap((p) =>
    p.filter((l, i) => {
      if (/^(page\s*)?\d+(\s*(of|\/)\s*\d+)?$/i.test(l.text)) return false;
      return !((i < depth(p) || i >= p.length - depth(p)) && l.text.length < 80 && repeated.has(norm(l.text)));
    }),
  );
}

export async function pdfLines(buf: Uint8Array): Promise<Line[]> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const task = pdfjs.getDocument({ data: buf, disableFontFace: true, useSystemFonts: false });
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    throw new Error(/password/i.test(String(e)) ? 'it is protected by a password' : 'it is not a readable PDF');
  }
  const pages: Line[][] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const items: Item[] = [];
    for (const it of content.items) {
      if (!('str' in it)) continue;
      const t = it.transform as number[];
      items.push({ str: it.str, x: t[4], y: t[5], w: it.width, h: it.height || Math.hypot(t[2], t[3]) });
    }
    pages.push(pageLines(items));
  }
  await task.destroy();
  return tidyLines(dropRepeats(pages));
}

export const isDocument = (name: string) => /\.(docx|docm|doc|pdf)$/i.test(name);

export async function readDocument(file: File): Promise<Line[]> {
  if (/\.doc$/i.test(file.name)) throw new Error('it is in the old Word format (.doc). Open it in Word and save it as .docx or PDF first');
  const buf = new Uint8Array(await file.arrayBuffer());
  const lines = /\.pdf$/i.test(file.name) ? await pdfLines(buf) : docxLines(buf);
  if (!lines.length)
    throw new Error(/\.pdf$/i.test(file.name)
      ? 'it has no text in it; it is probably a scan. Export the reports from iSAMS as a PDF instead of scanning a print-out'
      : 'there is no text in it');
  return lines;
}

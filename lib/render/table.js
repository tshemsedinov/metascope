'use strict';

const { paint, bandAnsi, BG } = require('../theme.js');
const { visibleWidth, wrapLine } = require('../wrap.js');
const { PAD_X, PAD_Y } = require('./block.js');

const TABLE_BG = {
  head: BG.h2,
  row: BG.code,
  rowAlt: '48;2;26;26;32',
  rule: BG.codeHead,
};

// Allow three text columns plus a space inside and outside the header band.
const MIN_TEXT = 3;
const CELL_PAD = 4;
const MIN_CELL = MIN_TEXT + CELL_PAD;

const rowBg = (index) => (index % 2 ? TABLE_BG.rowAlt : TABLE_BG.row);

const splitRawCells = (line) => {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  const cells = [];
  let cur = '';
  let inCode = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '`') {
      inCode = !inCode;
      cur += ch;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
};

const isTableSepLine = (line) => {
  if (!line.includes('|')) return false;
  const cells = splitRawCells(line);
  if (cells.length < 1) return false;
  return cells.every((c) => /^:?-{1,}:?$/.test(c.replace(/\s/g, '')));
};

const looksLikeTableRow = (line) => {
  const t = line.trim();
  if (!t.includes('|')) return false;
  if (/^[-*+] /.test(t) || /^\d+[.)] /.test(t)) return false;
  return splitRawCells(t).length >= 1;
};

const parseAlign = (cell) => {
  const t = cell.replace(/\s/g, '');
  const left = t.startsWith(':');
  const right = t.endsWith(':');
  if (left && right) return 'center';
  if (right) return 'right';
  return 'left';
};

const parseAligns = (sepLine) => {
  const cells = splitRawCells(sepLine);
  return cells.map(parseAlign);
};

const padCell = (text, width, align) => {
  const gap = width - visibleWidth(text);
  if (align === 'right') return ' '.repeat(gap) + text;
  if (align === 'center') {
    const L = Math.floor(gap / 2);
    return ' '.repeat(L) + text + ' '.repeat(gap - L);
  }
  return text + ' '.repeat(gap);
};

const ruleLine = (widths, left, mid, right) =>
  left + widths.map((w) => '─'.repeat(w)).join(mid) + right;

const columnWidths = (header, rows, available) => {
  const widths = header.map((cell, c) => {
    let width = visibleWidth(cell);
    for (const row of rows) width = Math.max(width, visibleWidth(row[c]));
    return Math.max(MIN_TEXT, width) + CELL_PAD;
  });

  if (widths.reduce((sum, w) => sum + w, 0) <= available) return widths;

  // Fit short columns first, sharing the remaining space among wider ones.
  const order = widths.map((_, c) => c).sort((a, b) => widths[a] - widths[b]);
  let remaining = available;
  for (const [i, c] of order.entries()) {
    const share = Math.floor(remaining / (widths.length - i));
    widths[c] = Math.min(widths[c], share);
    remaining -= widths[c];
  }
  return widths;
};

const frameTable = (headerCells, aligns, bodyRows, options = {}) => {
  const width = options.width ?? 80;
  const padTo = width > 0 ? width : 0;
  const cols = headerCells.length;
  const room = padTo ? padTo - cols - 1 : Infinity;
  // If even one wide glyph per column won't fit, wrap each row without a box.
  if (room < 2 * cols) {
    return [headerCells, ...bodyRows].flatMap((cells, i) => {
      const bg = i === 0 ? TABLE_BG.head : rowBg(i - 1);
      return wrapLine(cells.join(' │ '), padTo).map((s) =>
        bandAnsi(s, bg, padTo),
      );
    });
  }

  const indent = room >= MIN_CELL * cols + PAD_X * 2 ? ' '.repeat(PAD_X) : '';
  const widths = columnWidths(headerCells, bodyRows, room - indent.length * 2);
  const outer = room >= (MIN_TEXT + 2) * cols ? ' ' : '';
  const bar = paint('tableRule', '│');
  const out = [];
  const paintRule = (s) =>
    bandAnsi(paint('tableRule', s), TABLE_BG.rule, padTo);

  const pushRow = (cells, bg, head = false) => {
    const inner = head && room >= MIN_CELL * cols ? ' ' : '';
    const padding = (outer.length + inner.length) * 2;
    const columns = widths.map((w, c) => wrapLine(cells[c] || '', w - padding));
    const height = Math.max(...columns.map((lines) => lines.length));
    for (let y = 0; y < height; y++) {
      let row = indent + bar;
      for (let c = 0; c < cols; c++) {
        const part = columns[c][y] || '';
        const text = padCell(part, widths[c] - padding, aligns[c]);
        const cell = head
          ? bandAnsi(inner + text + inner, TABLE_BG.head, 0)
          : text;
        row += outer + cell + outer + bar;
      }
      out.push(bandAnsi(row, bg, padTo));
    }
  };

  for (let y = 0; y < PAD_Y; y++) {
    out.push(bandAnsi('', TABLE_BG.row, padTo));
  }

  out.push(paintRule(indent + ruleLine(widths, '┌', '┬', '┐')));
  pushRow(headerCells, TABLE_BG.row, true);
  out.push(paintRule(indent + ruleLine(widths, '├', '┼', '┤')));

  for (const [i, cells] of bodyRows.entries()) pushRow(cells, rowBg(i));

  out.push(paintRule(indent + ruleLine(widths, '└', '┴', '┘')));

  for (let y = 0; y < PAD_Y; y++) {
    out.push(bandAnsi('', TABLE_BG.row, padTo));
  }

  return out;
};

const startsTable = (lines, i) => {
  if (i + 1 >= lines.length) return false;
  if (!looksLikeTableRow(lines[i])) return false;
  return isTableSepLine(lines[i + 1]);
};

const consumeTable = (lines, i, inline, width) => {
  if (!startsTable(lines, i)) return null;

  const rawHeader = splitRawCells(lines[i]);
  const header = rawHeader.map((c) => inline(c, 'tableHead'));
  const aligns = parseAligns(lines[i + 1]);
  const cols = header.length;
  const body = [];
  let j = i + 2;
  while (j < lines.length) {
    if (!looksLikeTableRow(lines[j])) break;
    if (isTableSepLine(lines[j])) break;
    const cells = splitRawCells(lines[j]);
    while (cells.length < cols) cells.push('');
    const row = cells.slice(0, cols).map((c) => inline(c));
    body.push(row);
    j++;
  }

  const framed = frameTable(header, aligns, body, { width });
  return { next: j, lines: framed };
};

module.exports = {
  isTableSepLine,
  looksLikeTableRow,
  startsTable,
  frameTable,
  consumeTable,
};

'use strict';

const { test } = require('node:test');
const assert = require('node:assert');

const table = require('../lib/render/table.js');
const { isTableSepLine, looksLikeTableRow, startsTable } = table;
const { frameTable, consumeTable } = table;
const { stripAnsi, visibleWidth, hrefAtCol } = require('../lib/wrap.js');
const { inline } = require('../lib/render/markdown.js');

test('isTableSepLine accepts markdown alignment rows', () => {
  assert.strictEqual(isTableSepLine('| --- | :---: | ---: |'), true);
  assert.strictEqual(isTableSepLine('| --- |'), true);
  assert.strictEqual(isTableSepLine('| abc | def |'), false);
  assert.strictEqual(isTableSepLine('no pipes'), false);
});

test('looksLikeTableRow rejects lists that happen to have pipes', () => {
  assert.strictEqual(looksLikeTableRow('| a | b |'), true);
  assert.strictEqual(looksLikeTableRow('- item | x'), false);
  assert.strictEqual(looksLikeTableRow('1. item | x'), false);
});

test('startsTable requires a separator on the next line', () => {
  const rows = ['| A | B |', '| --- | --- |', '| 1 | 2 |'];
  assert.strictEqual(startsTable(rows, 0), true);
  assert.strictEqual(startsTable(['| not a table'], 0), false);
  const flags = ['            | Qt.WindowType.FramelessWindowHint'];
  assert.strictEqual(startsTable(flags, 0), false);
});

test('frameTable draws a box with header text', () => {
  const lines = frameTable(['Name', 'N'], ['left', 'right'], [['Ada', '1']], {
    width: 40,
  });
  const plain = lines.map(stripAnsi).join('\n');
  assert.ok(plain.includes('Name'));
  assert.ok(plain.includes('Ada'));
  assert.ok(plain.includes('┌'));
  assert.ok(plain.includes('└'));
});

test('frameTable wraps headers and values within their columns', () => {
  const header = ['Item name', 'Qty'];
  const body = [
    ['red green blue', '12'],
    ['end', '123456789'],
  ];
  const lines = frameTable(header, ['left', 'right'], body, { width: 27 });
  for (const line of lines) assert.strictEqual(visibleWidth(line), 27);
  const rows = lines.map(stripAnsi).filter((line) => line.includes('│'));
  assert.deepStrictEqual(
    rows.map((row) => row.trim()),
    [
      '│  Item    │     Qty  │',
      '│  name    │          │',
      '│ red      │       12 │',
      '│ green    │          │',
      '│ blue     │          │',
      '│ end      │ 12345678 │',
      '│          │        9 │',
    ],
  );
});

test('wrapped wide characters keep their link on each line', () => {
  const src = ['| 名字 |', '| :---: |', '| [你好世界你好](https://x) |'];
  const { lines } = consumeTable(src, 0, inline, 15);
  const linked = lines.filter((line) => line.includes('https://x'));
  assert.strictEqual(linked.length, 2);
  for (const line of linked) {
    assert.strictEqual(visibleWidth(line), 15);
    assert.strictEqual(hrefAtCol(line, 6), 'https://x');
    assert.strictEqual(hrefAtCol(line, 11), null);
  }
  const text = linked.map((line) => stripAnsi(line).split('│')[1].trim());
  assert.strictEqual(text.join(''), '你好世界你好');
});

test('narrow tables keep the last column visible beside a long value', () => {
  const header = ['A', 'B', 'C', 'D'];
  const long = 'abcdefghijklmnopqrstuvwxyz'.repeat(3);
  const body = [[long, '2', '3', '4']];
  for (const width of [40, 26, 18, 10]) {
    const lines = frameTable(header, [], body, { width });
    for (const line of lines) assert.strictEqual(visibleWidth(line), width);
    const text = lines.map(stripAnsi).join('');
    assert.strictEqual(text.replace(/[^a-z]/g, ''), long);
    assert.ok(text.includes('4'));
  }
});

test('consumeTable reads header, sep, and body', () => {
  const src = ['| A | B |', '| --- | --- |', '| 1 | 2 |', '', 'after'];
  const identity = (cell) => cell;
  const taken = consumeTable(src, 0, identity, 40);
  assert.ok(taken);
  assert.strictEqual(taken.next, 3);
  const plain = taken.lines.map(stripAnsi).join('\n');
  assert.ok(plain.includes('A'));
  assert.ok(plain.includes('1'));
});

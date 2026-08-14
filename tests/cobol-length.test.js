import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  parseCobolLength,
  calculateRecordLength,
  analyzeCopybook,
  getDisplayNumericLength,
  getPackedDecimalLength
} from '../lib/cobol-length.js';

test('calculateRecordLength handles simple numeric and alphanumeric fields', () => {
  const lines = [
    '01 REC.',
    '   03 A PIC X(3).',
    '   03 B PIC 9(4).',
    '   03 C PIC S9(5) COMP-3.'
  ];

  const result = calculateRecordLength(lines);

  assert.equal(result.totalBytes, 3 + 4 + 3);
  assert.equal(result.items.length, 3);
});

test('parseCobolLength resolves COPY blocks with group items in full-source mode', () => {
  const source = [
    '01 MAIN-REC.',
    '   03 V1 PIC X(2).',
    '   COPY SUBREC.',
    '   03 V3 PIC 9(4).'
  ];

  const copybook = [
    '01 SUBREC.',
    '   03 SUB-A PIC X(5).',
    '   03 SUB-B PIC 9(4) COMP-3.'
  ];

  const result = parseCobolLength({ source, copybook, mode: 'with-main' });
  assert.equal(result.totalBytes, 2 + 5 + 2 + 4);
  assert.equal(result.copyEntries.length, 1);
});

test('parseCobolLength ignores the COBOL main body and calculates only the copybook length', () => {
  const source = [
    '01 MAIN-REC.',
    '   03 V1 PIC X(2).',
    '   COPY SUBREC.',
    '   03 V3 PIC 9(4).'
  ];

  const copybook = [
    '01 SUBREC.',
    '   03 SUB-A PIC X(5).',
    '   03 SUB-B PIC 9(4) COMP-3.'
  ];

  const result = parseCobolLength({ source, copybook, mode: 'copybook-only' });
  assert.equal(result.totalBytes, 5 + 2);
  assert.equal(result.items.length, 2);
  assert.equal(result.copyEntries.length, 0);
});

test('getDisplayNumericLength treats signed numeric as one extra byte', () => {
  assert.equal(getDisplayNumericLength('S9(5)'), 6);
  assert.equal(getDisplayNumericLength('9(4)'), 4);
});

test('getPackedDecimalLength follows COMP-3 sizing rules', () => {
  assert.equal(getPackedDecimalLength('S9(5) COMP-3'), 3);
  assert.equal(getPackedDecimalLength('9(4) COMP-3'), 2);
});

test('RDBM091 matches the provided COBOL record-size expectation', () => {
  const source = readFileSync(new URL('../RDBM091', import.meta.url), 'utf8');
  const result = calculateRecordLength(source.split(/\r?\n/));
  assert.equal(result.totalBytes, 680);
});

test('analyzeCopybook exposes start positions for each field', () => {
  const lines = [
    '01 REC.',
    '   03 A PIC X(3).',
    '   03 B PIC 9(4).',
    '   03 C PIC S9(5) COMP-3.'
  ];

  const result = analyzeCopybook(lines);
  assert.deepEqual(result.map((item) => ({ name: item.name, start: item.start, size: item.size })), [
    { name: 'A', start: 0, size: 3 },
    { name: 'B', start: 3, size: 4 },
    { name: 'C', start: 7, size: 3 }
  ]);
});

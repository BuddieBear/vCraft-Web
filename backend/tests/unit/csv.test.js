import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { csvRow } from '../../src/services/csv.js';

describe('csvRow', () => {
  it('prefixes and quotes text after a leading LF', () => {
    assert.equal(csvRow(['\nNhãn']), `"'\nNhãn"`);
  });
  it('prefixes and quotes text after a leading CR', () => {
    assert.equal(csvRow(['\rNhãn']), `"'\rNhãn"`);
  });
  it('prefixes text after a leading tab', () => {
    assert.equal(csvRow(['\tNhãn']), "'\tNhãn");
  });
  it('prefixes a label with spaces before @', () => {
    assert.equal(csvRow(['  @nhãn']), "'  @nhãn");
  });
  it('prefixes a label with spaces before =', () => {
    assert.equal(csvRow(['  =nhãn']), "'  =nhãn");
  });
  it('preserves NFD Vietnamese text', () => {
    assert.equal(csvRow(['Vi\u0065\u0323t']), 'Vi\u0065\u0323t');
  });
  it('preserves negative numbers', () => {
    assert.equal(csvRow([-42]), '-42');
  });
  it('preserves zero', () => {
    assert.equal(csvRow([0]), '0');
  });
  it('escapes quotes and commas', () => {
    assert.equal(csvRow(['a"b,c']), '"a""b,c"');
  });
  it('prefixes non-numeric strings starting with minus', () => {
     assert.equal(csvRow(['-abc']), "'-abc");
  });
  it('prefixes non-numeric strings starting with plus', () => {
     assert.equal(csvRow(['+abc']), "'+abc");
  });
  it('handles unicode correctly', () => {
    assert.equal(csvRow(['café']), 'café');
  });
  it('handles multiline text', () => {
    assert.equal(csvRow(['line1\nline2']), '"line1\nline2"');
  });
  it('handles null and undefined', () => {
    assert.equal(csvRow([null, undefined]), ',');
  });
  it('does not mutate input arrays', () => {
    const input = ['a', 'b'];
    const copy = [...input];
    csvRow(input);
    assert.deepEqual(input, copy);
  });
});

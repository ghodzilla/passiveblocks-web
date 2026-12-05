import assert from 'node:assert/strict';
import test from 'node:test';
import { formatFigure, tweenableFigure } from './figure';
import { bootFormat } from './countScript';

const SAMPLES = [
  'US$1,004.77',
  '+$4.77',
  '-$12.30',
  '+0.5%',
  '-1.2%',
  '0.0%',
  '0%',
  '100%',
  '19%',
  '$58,140.50',
  '$59,319',
  '$71.01',
  '$1,623.65',
  '$0.00',
];

test('the boot script lands on the same strings as the page formatter', () => {
  for (const text of SAMPLES) {
    const figure = tweenableFigure(text);
    assert.ok(figure, text);
    assert.equal(bootFormat(text, 0), formatFigure(figure, 0));
    assert.equal(bootFormat(text, 0.5), formatFigure(figure, Math.abs(figure.value) * 0.5));
    assert.equal(bootFormat(text, 1), text);
  }
});

test('the boot script refuses labels that must not count', () => {
  assert.equal(bootFormat('<1%', 0.4), null);
  assert.equal(bootFormat('High', 0.4), null);
  assert.equal(bootFormat('—', 0.4), null);
});

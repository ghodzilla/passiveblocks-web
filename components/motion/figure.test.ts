import assert from 'node:assert/strict';
import test from 'node:test';
import { formatFigure, tweenableFigure } from './figure';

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

test('desk figures round-trip and keep their fraction digits at zero', () => {
  for (const text of SAMPLES) {
    const figure = tweenableFigure(text);
    assert.ok(figure, text);
    assert.equal(formatFigure(figure, Math.abs(figure.value)), text);
    const start = formatFigure(figure, 0);
    assert.equal(start.includes('<'), false);
    if (figure.digits > 0) {
      assert.match(start, new RegExp(`\\.${'0'.repeat(figure.digits)}([^0-9]|$)`));
    }
  }
});

test('words and the under-one-percent label are not tweened', () => {
  assert.equal(tweenableFigure('<1%'), null);
  assert.equal(tweenableFigure('—'), null);
  assert.equal(tweenableFigure('High'), null);
  assert.equal(tweenableFigure('price delayed'), null);
});

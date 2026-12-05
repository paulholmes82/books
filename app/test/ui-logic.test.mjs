// Plain logic behind the Material 3 overhaul and the barcode scanner.
import test from 'node:test';
import assert from 'node:assert/strict';
import { schemeFromPalette, blend, withAlpha } from '../src/lib/m3.ts';
import { bookIsbnFromBarcode } from '../src/lib/isbn.ts';

// A fake Material You palette: every group and shade, with a recognisable value.
function palette() {
  const p = {};
  const groups = { accent1: 'A1', accent2: 'A2', accent3: 'A3', neutral1: 'N1', neutral2: 'N2' };
  for (const [g, tag] of Object.entries(groups)) {
    for (const shade of [0, 10, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]) {
      // e.g. accent1 shade 600 → #A1 06 00 style marker, kept as valid hex
      p[`${g}_${shade}`] = `#${tag}${String(shade / 10).padStart(4, '0')}`.slice(0, 7).replace(/[^#0-9A-F]/gi, '0');
    }
  }
  return p;
}

test('light scheme uses the standard Material You tones', () => {
  const p = palette();
  const c = schemeFromPalette(p, false);
  assert.equal(c.primary, p.accent1_600);          // tone 40
  assert.equal(c.onPrimary, p.accent1_0);          // tone 100
  assert.equal(c.primaryContainer, p.accent1_100); // tone 90
  assert.equal(c.secondaryContainer, p.accent2_100);
  assert.equal(c.tertiary, p.accent3_600);
  assert.equal(c.surface, p.neutral1_10);          // tone 99
  assert.equal(c.onSurface, p.neutral1_900);       // tone 10
  assert.equal(c.outline, p.neutral2_500);
  assert.equal(c.error, '#B3261E');
  assert.equal(c.elevation.level0, 'transparent');
  assert.match(c.elevation.level2, /^rgb\(/);
});

test('dark scheme', () => {
  const p = palette();
  const c = schemeFromPalette(p, true);
  assert.equal(c.primary, p.accent1_200);          // tone 80
  assert.equal(c.onPrimary, p.accent1_800);        // tone 20
  assert.equal(c.surface, p.neutral1_900);         // tone 10
  assert.equal(c.onSurface, p.neutral1_100);       // tone 90
  assert.equal(c.error, '#F2B8B5');
});

test('no palette or an incomplete one falls back (null)', () => {
  assert.equal(schemeFromPalette(null, false), null);
  const p = palette();
  delete p.accent1_600;
  assert.equal(schemeFromPalette(p, false), null);
});

test('colour helpers', () => {
  assert.equal(withAlpha('#FF0000', 0.5), 'rgba(255, 0, 0, 0.5)');
  assert.equal(blend('#000000', '#FFFFFF', 0.5), 'rgb(128, 128, 128)');
});

test('only valid book barcodes are accepted', () => {
  assert.equal(bookIsbnFromBarcode('9780441013593'), '9780441013593'); // Dune
  assert.equal(bookIsbnFromBarcode('9791032305690'), '9791032305690'); // 979 prefix
  assert.equal(bookIsbnFromBarcode('9780441013594'), null);            // bad check digit
  assert.equal(bookIsbnFromBarcode('5000159484695'), null);            // a chocolate bar
  assert.equal(bookIsbnFromBarcode('978044101359'), null);             // too short
});

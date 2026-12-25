// A guard on the one thing axe caught that a unit test can hold: the quiet grey must stay
// readable. WCAG AA wants 4.5:1 for text this size; this reads the real colours out of the
// stylesheet, so a later tidy-up that lightens them fails here instead of in a review.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const css = fs.readFileSync(path.join(process.cwd(), 'src', 'styles.css'), 'utf8');

function colourOf(selector, fallback) {
  const rule = new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css);
  const found = rule && /color:\s*(#[0-9a-fA-F]{6})/.exec(rule[1]);
  return found ? found[1] : fallback;
}

function luminance(hex) {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = v.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('quiet text stays readable', () => {
  it('the muted grey passes AA on the page, on a card and on the thumbnail grey', () => {
    const muted = colourOf('.muted', '#000000');
    for (const bg of ['#ffffff', '#f6f7f9', '#eceff3']) {
      expect(ratio(muted, bg), `${muted} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('the thumbnail placeholder text and the step labels pass AA on their own backgrounds', () => {
    expect(ratio(colourOf('.thumb', '#000000'), '#eceff3')).toBeGreaterThanOrEqual(4.5);
    expect(ratio(colourOf('.steps li', '#000000'), '#e4e7ec')).toBeGreaterThanOrEqual(4.5);
  });

  it('a link inside a sentence is underlined, so colour is not the only cue', () => {
    expect(css).toMatch(/p a[^{]*\{[^}]*text-decoration:\s*underline/);
  });
});

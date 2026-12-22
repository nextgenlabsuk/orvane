// 0.70.0 Display & Accessibility: every size in the app's CSS must scale with Settings › Display & Accessibility.
// Font sizes / line heights use var(--fpx), padding / margin / gap use var(--spx), widths / heights / positions use var(--px),
// e.g. `padding: calc(12 * var(--spx))`. Borders, radii, shadows, outlines, transforms, media queries, env() and 1–2px
// hairlines stay px. At the default each unit is exactly 1px, so writing sizes this way changes nothing on screen.
// Run: node tests/css_units_test.mjs
import fs from 'node:fs';
let pass = 0, fail = 0; const ok = (n, c, d = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '\n' + d}`); };
const SPACE = /^(padding|margin|gap|row-gap|column-gap|grid-gap|scroll-padding|scroll-margin)(-.*)?$/;
const SIZE = new Set(['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'top', 'right', 'bottom', 'left', 'inset', 'flex', 'flex-basis', 'grid-template-columns', 'grid-template-rows', 'grid-auto-rows', 'grid-auto-columns']);
const FONT = new Set(['font-size', 'line-height', 'font']);
function offenders(css) {
  // 0.96.0: blanking keeps line breaks, so the reported line numbers match the file. A block fenced with
  // `/* css-units: fixed-px start — <why> */` … `/* css-units: fixed-px end */` is skipped on purpose (the 0.91.0 one-row header).
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  const masked = css.replace(/\/\* css-units: fixed-px start[\s\S]*?\/\* css-units: fixed-px end \*\//g, blank)
    .replace(/\/\*[\s\S]*?\*\//g, blank).replace(/@(media|supports|container)[^{]*/g, blank);
  const bad = []; const re = /(?<=[{;])\s*(-{0,2}[a-zA-Z][\w-]*)\s*:\s*([^;{}]*)/g; let m;
  while ((m = re.exec(masked))) {
    const prop = m[1].toLowerCase(); const k = FONT.has(prop) ? 'font' : SPACE.test(prop) ? 'space' : SIZE.has(prop) ? 'size' : '';
    if (!k) continue;
    // a px floor inside max() is an intentional minimum (e.g. inputs never below 16px, tap targets never below 32px)
    const val = m[2].replace(/max\(\s*\d+(\.\d+)?px/g, 'max(').replace(/env\([^)]*\)/g, '');
    for (const x of val.matchAll(/(?<![\w.-])(-?\d*\.?\d+)(px|rem)\b/g)) {
      const n = Math.abs(parseFloat(x[1])) * (x[2] === 'rem' ? 16 : 1);
      if (n === 0 || (k === 'size' && n <= 2)) continue;
      const line = masked.slice(0, m.index).split('\n').length;
      bad.push(`  line ${line}: ${prop}: ${m[2].trim().slice(0, 80)}   → use calc(${x[1]} * var(${k === 'font' ? '--fpx' : k === 'space' ? '--spx' : '--px'}))`);
    }
  }
  return bad;
}
for (const f of ['styles.css', 'assistant.css']) {
  const bad = offenders(fs.readFileSync(new URL(`../app/${f}`, import.meta.url), 'utf8'));
  ok(`app/${f}: sizes use the display-scaling units (${bad.length} fixed px)`, !bad.length, bad.slice(0, 25).join('\n'));
}
const root = fs.readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
ok('the units are defined once in :root, all 1 by default', /--ui: 1; --ui-text: 1; --ui-space: 1;/.test(root) && /--px: calc\(1px \* var\(--ui\)\)/.test(root) && /--fpx: calc\(var\(--px\) \* var\(--ui-text\)\)/.test(root) && /--spx: calc\(var\(--px\) \* var\(--ui-space\)\)/.test(root));
ok('no transform/zoom scaling of the whole app', !/(html|body|#app)\s*\{[^}]*(zoom|transform:\s*scale)/.test(root));
// the checker itself catches a fixed size
ok('checker spots a fixed px size', offenders('.x { padding: 12px; font-size: 14px; width: 30px; border: 1px solid; }').length === 3);
ok('a fenced fixed-px block is skipped, and only that block', offenders('/* css-units: fixed-px start — test */\n.a { width: 30px; }\n/* css-units: fixed-px end */\n.b { width: 30px; }').length === 1);
const fences = (root.match(/css-units: fixed-px start/g) || []).length;
ok('fixed-px fences are paired and few (each one says why)', fences === (root.match(/css-units: fixed-px end/g) || []).length && fences <= 3 && /css-units: fixed-px start — \S/.test(root) === (fences > 0));
console.log(`${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);

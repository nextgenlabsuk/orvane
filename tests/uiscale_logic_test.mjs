// 0.70.0 Display & Accessibility: the pure settings logic (app/js/uiscale.js) + the before-first-paint script in index.html
// agree on every value.   Run: node tests/uiscale_logic_test.mjs
import * as U from '../app/js/uiscale.js';
import fs from 'node:fs';
let pass = 0, fail = 0; const ok = (n, c, d = '') => { c ? pass++ : fail++; if (!c || process.env.VERBOSE) console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  <- ' + d}`); };
const J = JSON.stringify;
ok('defaults: 100%, default text, not compact', J(U.clean(null)) === J({ size: 100, text: 'm', compact: false }) && U.isDefault(null));
ok('size snaps to 5% steps', U.clean({ size: 112 }).size === 110 && U.clean({ size: 113 }).size === 115 && U.clean({ size: '95' }).size === 95);
ok('size is kept within 80–130', U.clean({ size: 10 }).size === 80 && U.clean({ size: 500 }).size === 130 && U.clean({ size: 'big' }).size === 100 && U.clean({ size: NaN }).size === 100);
ok('text size: only the four choices', U.clean({ text: 'xl' }).text === 'xl' && U.clean({ text: 'huge' }).text === 'm' && U.TEXT_SIZES.map(([k]) => k).join() === 's,m,l,xl');
ok('compact only when exactly true', U.clean({ compact: true }).compact && !U.clean({ compact: 'yes' }).compact && !U.clean({ compact: 1 }).compact);
ok('vars at the default are all 1 (pixel-identical app)', J(U.vars(null)) === J({ '--ui': '1', '--ui-text': '1', '--ui-space': '1' }));
ok('vars: 130% + extra large text + compact', J(U.vars({ size: 130, text: 'xl', compact: true })) === J({ '--ui': '1.3', '--ui-text': '1.3', '--ui-space': '0.75' }));
ok('narrow screens: the layout keeps ≥ 300 points (390px at 130% is the limit, 320px caps at 106.7%)', U.effectiveSize(130, 390) === 130 && Math.abs(U.effectiveSize(130, 320) - 106.667) < 0.01 && U.effectiveSize(90, 320) === 90 && U.effectiveSize(130, 1280) === 130 && U.vars({ size: 130 }, 320)['--ui'] === '1.067');
ok('desktop: the sidebar layout keeps ≥ 900 points (1024px window → ~114%, 1280px → full 130%)', Math.abs(U.effectiveSize(130, 1024) - 113.78) < 0.01 && U.effectiveSize(130, 1280) === 130 && U.effectiveSize(110, 1024) === 110);
ok('a phone narrower than 300px never goes below 100% because of the cap', U.effectiveSize(110, 280) === 100);
ok('small-phone layouts follow the width the layout really has', U.narrowFlags({ size: 100 }, 390).join() === '' && U.narrowFlags({ size: 110 }, 390).join() === '380,360' && U.narrowFlags({ size: 130 }, 390).join() === '380,360,340' && U.narrowFlags({ size: 100 }, 360).join() === '380,360' && U.narrowFlags({ size: 100 }, 1280).join() === '');
ok('“big” (rows wrap or scroll) from display × text ≥ 115%', !U.isBig(null, 390) && U.isBig({ size: 115 }, 390) && U.isBig({ text: 'l' }, 390) && !U.isBig({ size: 110 }, 390) && !U.isBig({ size: 130, text: 's' }, 320));
ok('vars: 80% + smaller text', J(U.vars({ size: 80, text: 's' })) === J({ '--ui': '0.8', '--ui-text': '0.9', '--ui-space': '1' }));
ok('every supported size gives a clean factor', [80, 85, 90, 95, 100, 105, 110, 115, 120, 125, 130].every((s) => U.vars({ size: s })['--ui'] === String(s / 100)));
ok('summary for the Settings row', U.summary(null) === '100%' && U.summary({ size: 120, text: 'l', compact: true }) === '120% · Larger text · Compact');
ok('not free-text: a bad stored value can’t inject CSS', !/[;:{}]/.test(Object.values(U.vars({ size: '1;}body{display:none', text: 'x;' })).join('')));
// the inline script in index.html must give the same numbers (it runs before the modules load)
const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
const src = html.slice(html.indexOf('/* 0.70.0 Display & Accessibility before first paint'), html.indexOf('</script>', html.indexOf('/* 0.70.0 Display & Accessibility before first paint')));
ok('index.html has the before-first-paint script', src.length > 100);
const run = (stored, width = 390) => {
  const props = {}, data = {};
  const document = { documentElement: { style: { setProperty: (k, v) => { props[k] = v; } }, dataset: data } };
  const localStorage = { getItem: () => (stored === undefined ? null : JSON.stringify(stored)) };
  new Function('document', 'localStorage', 'window', src.replace(/^\/\*[^*]*\*\//, ''))(document, localStorage, { innerWidth: width });
  return { props, data };
};
for (const w of [390, 320, 360, 899, 900, 1024, 1280])
  for (const s of [{ size: 130, text: 'xl', compact: true }, { size: 85, text: 's' }, { size: 112, text: 'nope', compact: 'yes' }, { size: 'x' }, { size: 999, text: 'l' }, { size: 115 }]) {
    const r = run(s, w), want = U.vars(s, w), flags = U.narrowFlags(s, w);
    ok(`pre-paint = uiscale.js for ${J(s)} at ${w}px`, J(r.props) === J(want) && r.data.uiSize === String(U.clean(s).size) && r.data.uiText === U.clean(s).text && ('compact' in r.data) === U.clean(s).compact
      && ('uiBig' in r.data) === U.isBig(s, w) && U.NARROW.every((n) => (`uiLt${n}` in r.data) === flags.includes(n)), J(r));
  }
ok('pre-paint: nothing stored → nothing set (CSS defaults apply)', J(run(undefined).props) === '{}');
console.log(`${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);

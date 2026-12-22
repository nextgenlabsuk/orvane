// Regression checks for notification toast contrast and Web Push copy.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const css = read('app/styles.css');
const sw = read('app/service-worker.js');
const edge = read('supabase/functions/send-due-notifications/index.ts');
let pass = 0, fail = 0;
const ok = (name, condition, detail = '') => {
  if (condition) pass++; else fail++;
  console.log((condition ? 'PASS' : 'FAIL') + ' | ' + name + (condition ? '' : ' | ' + detail));
};

const bentoToast = css.match(/:root\[data-palette="bento"\] \.toast\s*\{([^}]+)\}/);
ok('Bento toast has an explicit readable surface', !!bentoToast && /background:\s*var\(--toast-bg\)/.test(bentoToast[1]));
ok('Bento toast keeps white text against its dark surface', !!bentoToast && /color:\s*#fff/.test(bentoToast[1]));
ok('light theme defines a dark toast surface', /:root\[data-theme="light"\][\s\S]{0,1800}--toast-bg:\s*rgba\(9, 18, 55, 0\.92\)/.test(css));

ok('push sender labels tasks clearly', /case "task": return \{ title: "Task due", body: joined \}/.test(edge));
ok('push sender labels appointments clearly', /case "appointment": return \{ title: "Appointment coming up", body: joined \}/.test(edge));
ok('push sender labels bills and reminders clearly', /case "bill": return \{ title: "Bill reminder", body: joined \}[\s\S]*case "reminder": return \{ title: "Reminder", body: joined \}/.test(edge));
ok('push body includes both the item name and its due detail', /const joined = \[item, detail\]\.filter\(Boolean\)\.join\(" · "\)/.test(edge));
ok('push payload preserves notification and source identifiers', /id: notificationId,[\s\S]*sourceType: c\.source_type,[\s\S]*sourceId: c\.source_id/.test(edge));
ok('service worker gives incomplete pushes a useful fallback body', /Open Hivora to see what needs your attention\./.test(sw));
ok('service worker uses a meaningful fallback title', /data\.title \|\| 'Hivora reminder'/.test(sw));

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);

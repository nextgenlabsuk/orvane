// Paywall plans: node tests/billing_plans_test.mjs
import { PLANS, pickPackage, PRICE_LABEL, ANNUAL_PRICE_LABEL, TRIAL_DAYS, describePlan } from '../app/js/billing.js';
let pass = 0, fail = 0; const ok = (n, c, d = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  <- ' + d}`); };

ok('prices: £2.99 monthly, £24.99 yearly, 7-day trial', PRICE_LABEL === '£2.99' && ANNUAL_PRICE_LABEL === '£24.99' && TRIAL_DAYS === 7);
ok('yearly saves about 30% on 12 months', Math.round((1 - 24.99 / (2.99 * 12)) * 100) === 30);
ok('two plans, yearly button mentions the trial, monthly the price', Object.keys(PLANS).join() === 'annual,monthly' && /7-day free trial/.test(PLANS.annual.cta) && /£2\.99\/month/.test(PLANS.monthly.cta));
const web = { monthly: { id: 'm' }, annual: { id: 'a' }, availablePackages: [{ id: 'm' }, { id: 'a' }] };
ok('web offering: picks the shortcut package for each plan', pickPackage(web, 'annual').id === 'a' && pickPackage(web, 'monthly').id === 'm');
const nat = { availablePackages: [{ identifier: '$rc_monthly', packageType: 'MONTHLY' }, { identifier: '$rc_annual', packageType: 'ANNUAL' }] };
ok('native offering without shortcuts: finds by package type', pickPackage(nat, 'annual').identifier === '$rc_annual' && pickPackage(nat, 'monthly').identifier === '$rc_monthly');
ok('missing yearly product → null (never silently buys monthly instead)', pickPackage({ monthly: { id: 'm' }, availablePackages: [{ id: 'm', packageType: 'MONTHLY' }] }, 'annual') === null);
ok('no offering → null', pickPackage(null, 'monthly') === null);

// 0.100.6 gifted Premium (source 'manual')
{
  const acc = (plan, e) => ({ entitlement: e, getPlan: () => plan, sharedPremium: () => false, circle: null });
  const g = describePlan(acc('premium', { plan: 'premium', source: 'manual', status: 'active', currentPeriodEnd: '2027-03-24T12:00:00Z', willRenew: false }), new Date('2026-12-24T12:00:00Z'));
  ok('gift: says it’s a gift and when it ends; nothing to manage in a store', g.premium && g.gift && g.canManage === false && /gift from Hivora, until 24 March 2027/.test(g.line), JSON.stringify(g));
  const over = describePlan(acc('free', { plan: 'premium', source: 'manual', status: 'active', currentPeriodEnd: '2026-12-01T12:00:00Z' }), new Date('2026-12-24T12:00:00Z'));
  ok('gift over: says the gift ended', !over.premium && /gifted Premium has ended/.test(over.line), JSON.stringify(over));
}
console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);

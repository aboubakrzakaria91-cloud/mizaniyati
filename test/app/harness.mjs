// Boots the built page in jsdom with frozen time and seeded randomness, so every render is repeatable.
import { JSDOM, VirtualConsole } from 'jsdom';
import { renderPage } from '../../scripts/build.mjs';
import { prettyHtml } from '../helpers/snapshot.mjs';
import { FIXED_NOW } from './fixture.mjs';

let cachedPage;
const page = () => (cachedPage ??= renderPage());

// mulberry32: small deterministic PRNG so generated ids are the same on every run.
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function openApp(data, { now = FIXED_NOW } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => errors.push(e.message || String(e)));

  const dom = new JSDOM(page(), {
    url: 'https://mizaniyati.test/',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      const RealDate = window.Date;
      const fixed = new RealDate(now).getTime();
      class FrozenDate extends RealDate {
        constructor(...args) { super(...(args.length ? args : [fixed])); }
        static now() { return fixed; }
      }
      window.Date = FrozenDate;
      window.Math.random = seededRandom(42);
      window.scrollTo = () => {};
      window.confirm = () => true;
      window.addEventListener('error', (e) => errors.push(e.message));
      if (data) window.localStorage.setItem('mizaniyati.v2', JSON.stringify(data));
    },
  });

  const { window } = dom;
  const { document } = window;
  const settle = () => new Promise((resolve) => window.setTimeout(resolve, 0));
  await settle();

  return {
    window,
    document,
    errors,
    async click(selector) {
      const el = document.querySelector(selector);
      if (!el) throw new Error('No element matches ' + selector);
      el.click();
      await settle();
    },
    tab(name) {
      return prettyHtml(document.querySelector('section[data-tab="' + name + '"]').innerHTML);
    },
    header() {
      return prettyHtml(document.querySelector('header.top').outerHTML);
    },
    sheet() {
      return prettyHtml(document.querySelector('#sheet').innerHTML);
    },
    close() {
      window.close();
    },
  };
}

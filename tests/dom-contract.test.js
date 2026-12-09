'use strict';

// TEST-3 required-DOM contract (contracts/required-dom.md section 5): the registry in
// tests/fixtures/dom-contract.js, app/index.html and the lookups in app/ must agree.

const fs = require('fs');
const path = require('path');
const { MIGRATED, REQUIRED, RUNTIME, OPTIONAL, DYNAMIC } = require('./fixtures/dom-contract.js');

const ROOT = path.resolve(__dirname, '..');
const APP_DIR = path.join(ROOT, 'app');
const REASONS = ['boot-probe', 'state-dependent', 'focus-fallback', 'optional-ui'];

const LITERAL_CALL = /\b(requireEl|optionalEl|getElementById)\s*\(\s*(['"`])([A-Za-z][\w:.-]*)\2\s*\)/g;
const ANY_CALL = /\b(requireEl|optionalEl|getElementById)\s*\(/g;
const HASH_SELECTOR = /querySelector(?:All)?\(\s*(['"`])#([A-Za-z][\w-]*)/g;

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(ROOT, full).split(path.sep).join('/');
    if (entry.isDirectory()) {
      if (rel === 'app/physics' || rel === 'app/data') continue;
      out.push(...walk(full));
    } else if (/\.(js|ts)$/.test(entry.name) && !entry.name.endsWith('.d.ts')
      && rel !== 'app/dom.js' && rel !== 'app/sw.js') {
      out.push(rel);
    }
  }
  return out.sort();
}

const files = walk(APP_DIR);
const source = Object.fromEntries(files.map(f => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]));
const doc = new DOMParser().parseFromString(fs.readFileSync(path.join(APP_DIR, 'index.html'), 'utf8'), 'text/html');
const idCount = id => doc.querySelectorAll(`[id="${id}"]`).length;

const literalCalls = (src, fn) => [...src.matchAll(LITERAL_CALL)].filter(m => m[1] === fn).map(m => m[3]);
const hashSelectors = src => [...src.matchAll(HASH_SELECTOR)].map(m => m[2]);
const sorted = keys => JSON.stringify(keys) === JSON.stringify([...keys].sort());
const pending = files.filter(f => !MIGRATED.includes(f));
const knownElsewhere = id => idCount(id) > 0 || id in RUNTIME || id in OPTIONAL;

describe('required-DOM contract (TEST-3)', () => {
  test('1. required IDs exist exactly once in index.html, runtime IDs do not, and the registry is well formed', () => {
    const problems = [];
    const dynamicRequired = Object.values(DYNAMIC).flat()
      .filter(d => d.kind === 'required')
      .flatMap(d => d.ids ?? []);
    for (const id of [...Object.keys(REQUIRED), ...dynamicRequired.filter(i => !(i in RUNTIME))]) {
      const n = idCount(id);
      if (n !== 1) problems.push(`#${id} appears ${n} times in app/index.html (expected exactly 1)`);
    }
    for (const [id, { createdIn }] of Object.entries(RUNTIME)) {
      if (idCount(id) > 0) problems.push(`RUNTIME #${id} is in app/index.html`);
      const src = source[createdIn] ?? '';
      if (!new RegExp(`['"\`]${id}['"\`]`).test(src)) {
        problems.push(`RUNTIME #${id} is not a quoted literal in ${createdIn}`);
      }
    }
    for (const [id, entry] of Object.entries(OPTIONAL)) {
      if (!REASONS.includes(entry.reason)) problems.push(`OPTIONAL #${id} has unknown reason "${entry.reason}"`);
      if (!entry.note || !String(entry.note).trim()) problems.push(`OPTIONAL #${id} has no note`);
    }
    for (const [file, entries] of Object.entries(DYNAMIC)) {
      entries.forEach((d, i) => {
        const where = `DYNAMIC ${file}[${i}]`;
        if (d.kind !== 'required' && d.kind !== 'optional') problems.push(`${where} has unknown kind "${d.kind}"`);
        if (d.kind === 'optional') {
          if (!REASONS.includes(d.reason)) problems.push(`${where} has unknown reason "${d.reason}"`);
          if (!d.note || !String(d.note).trim()) problems.push(`${where} has no note`);
        }
      });
    }
    for (const [name, obj] of [['REQUIRED', REQUIRED], ['RUNTIME', RUNTIME], ['OPTIONAL', OPTIONAL]]) {
      if (!sorted(Object.keys(obj))) problems.push(`${name} keys are not sorted`);
    }
    expect(problems).toEqual([]);
  });

  test('2. every lookup in app/ is classified (drift fails CI)', () => {
    const problems = [];

    for (const f of MIGRATED.filter(m => m in source)) {
      const src = source[f];
      const literal = [...src.matchAll(LITERAL_CALL)];
      if (/\bgetElementById\b/.test(src)) problems.push(`${f}: contains a getElementById token`);
      const importRe = /^import\s*\{([^}]*)\}\s*from\s*['"][^'"]*\/dom\.js['"];?/m;
      const noImport = src.replace(importRe, '');
      if (/\bas\b/.test(src.match(importRe)?.[1] ?? '')) {
        problems.push(`${f}: renames an import from app/dom.js (aliases are forbidden)`);
      }
      if (/\b(requireEl|optionalEl)\b(?!\s*\()/.test(noImport)) {
        problems.push(`${f}: references requireEl/optionalEl without calling it (aliases are forbidden)`);
      }
      for (const id of literalCalls(src, 'requireEl')) {
        if (!(REQUIRED[id]?.includes(f) || id in RUNTIME)) {
          problems.push(`${f}: requireEl('${id}') is not in REQUIRED (listing this file) or RUNTIME`);
        }
      }
      for (const id of literalCalls(src, 'optionalEl')) {
        if (!OPTIONAL[id]?.in.includes(f)) problems.push(`${f}: optionalEl('${id}') is not in OPTIONAL (listing this file)`);
      }
      for (const [id, files_] of Object.entries(REQUIRED)) {
        if (files_.includes(f) && !literalCalls(src, 'requireEl').includes(id)) {
          problems.push(`${f}: REQUIRED #${id} lists this file but it has no requireEl('${id}')`);
        }
      }
      for (const [id, entry] of Object.entries(OPTIONAL)) {
        if (entry.in.includes(f) && !literalCalls(src, 'optionalEl').includes(id)) {
          problems.push(`${f}: OPTIONAL #${id} lists this file but it has no optionalEl('${id}')`);
        }
      }
      const dynamicSites = [...noImport.matchAll(ANY_CALL)].length - literal.length;
      const declared = (DYNAMIC[f] ?? []).length;
      if (dynamicSites !== declared) {
        problems.push(`${f}: ${dynamicSites} dynamic lookups in source, ${declared} declared in DYNAMIC`);
      }
      if (/\brequireEl\s*\([^)]*\)\s*\?\./.test(src)) problems.push(`${f}: uses ?. on a requireEl result`);
      for (const id of hashSelectors(src)) {
        if (!knownElsewhere(id)) problems.push(`${f}: selector #${id} is not in index.html, RUNTIME or OPTIONAL`);
      }
    }

    for (const f of pending) {
      const src = source[f];
      for (const id of [...literalCalls(src, 'getElementById'), ...hashSelectors(src)]) {
        if (!knownElsewhere(id)) problems.push(`${f}: lookup of #${id} is not in index.html, RUNTIME or OPTIONAL`);
      }
    }

    for (const f of MIGRATED) {
      if (!fs.existsSync(path.join(ROOT, f))) problems.push(`MIGRATED path ${f} does not exist`);
    }
    const listed = [
      ...Object.values(REQUIRED).flat(),
      ...Object.values(RUNTIME).map(r => r.createdIn),
      ...Object.values(OPTIONAL).flatMap(o => o.in),
      ...Object.keys(DYNAMIC),
    ];
    for (const f of new Set(listed)) {
      if (!fs.existsSync(path.join(ROOT, f))) problems.push(`registry path ${f} does not exist`);
    }
    for (const [id, files_] of Object.entries(REQUIRED)) {
      if (!files_.length) problems.push(`REQUIRED #${id} lists no module`);
      for (const f of files_) if (!MIGRATED.includes(f)) problems.push(`REQUIRED #${id} lists ${f}, which is not in MIGRATED`);
    }

    expect(problems).toEqual([]);
  });

  // Phase 5 end state (section 5.2): every module that looks anything up is migrated, so
  // document.getElementById appears only in app/dom.js.
  test('3. end state: no pending modules, and getElementById only in app/dom.js', () => {
    const lookingUp = pending.filter(f => /\bgetElementById\b/.test(source[f]) || hashSelectors(source[f]).length > 0
      || [...source[f].matchAll(ANY_CALL)].length > 0
      || /\b(requireEl|optionalEl)\b/.test(source[f])
      || /from\s*['"][^'"]*\/dom\.js['"]/.test(source[f]));
    expect(lookingUp).toEqual([]);

    const allSources = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return allSources(full);
      return /\.(js|ts|mjs|cjs)$/.test(entry.name) ? [full] : [];
    });
    const offenders = allSources(APP_DIR)
      .map(full => path.relative(ROOT, full).split(path.sep).join('/'))
      .filter(rel => rel !== 'app/dom.js' && /\bgetElementById\b/.test(fs.readFileSync(path.join(ROOT, rel), 'utf8')));
    expect(offenders).toEqual([]);
  });
});

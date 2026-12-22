#!/usr/bin/env node
// i18n guard (IMPLEMENTATION_PLAN.md, U7). Runs as part of `npm run lint`.
//
// Fails on user-facing English that bypasses Transloco:
// 1. Templates: literal text, literal text around interpolations, literal
//    user-facing attributes (aria-label, placeholder, matTooltip, ...) and
//    string literals that a binding displays (`[matTooltip]="x ? 'A' : 'B'"`).
//    Angular's `number`, `date`, `percent` and `currency` pipes and `toFixed`
//    also fail: they stay English after a language switch.
//    Templates are parsed with Angular's own compiler, so control flow,
//    structural directives and inline `template:` strings are all covered.
// 2. TypeScript: string literals passed straight to the snackbar, the error
//    handler or a confirm dialog's title/message.
// 3. Translation files: every language has the same keys and the same
//    `{{ params }}`, plural objects have `other`, and every key the code names
//    literally exists.
//
// `--list` prints every parsed template, for checking the scan's coverage.

import {
  parseTemplate,
  TmplAstBoundAttribute,
  TmplAstBoundText,
  TmplAstElement,
  TmplAstText,
  TmplAstTextAttribute,
  ASTWithSource,
  Binary,
  BindingPipe,
  Call,
  Conditional,
  Interpolation,
  LiteralArray,
  LiteralMap,
  LiteralPrimitive,
  ParenthesizedExpression,
  PropertyRead,
  SafeCall,
  TemplateLiteral,
} from '@angular/compiler';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const APP = join(root, 'src/app');

/** Attributes and component inputs whose value a user reads or hears. */
const TEXT_ATTRS = new Set([
  'aria-label',
  'aria-description',
  'placeholder',
  'title',
  'alt',
  'label',
  'message',
  'matTooltip',
  'matBadgeDescription',
]);
/** Object keys in bound literals (`[actions]="[{ label: '…' }]"`) that are shown. */
const TEXT_KEYS = new Set(['label', 'title', 'message', 'tooltip']);

/**
 * Text that is the same in every language: the brand, unit symbols and
 * example values. Keep this short; anything with a word in it belongs in i18n.
 */
const ALLOWED = new Set([
  'PantryPal',
  'kg',
  'g',
  'ml',
  'L',
  'oz',
  'lb',
  'kcal',
  'mg',
  'https://example.com/recipe',
  'your@email.com',
]);

/** Strips the punctuation around a value, so "(kcal)" and "kcal ·" count as the unit. */
const bare = s => s.trim().replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
const hasWords = s => /\p{L}{2,}/u.test(s) && !ALLOWED.has(bare(s));

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------
function collectTemplates(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) collectTemplates(path, out);
    else if (path.endsWith('.component.html') || path.endsWith('.dialog.html') || path.endsWith('.html')) {
      out.push({ file: path, source: readFileSync(path, 'utf8'), offset: 0 });
    } else if (path.endsWith('.ts') && !path.endsWith('.spec.ts')) {
      const ts = readFileSync(path, 'utf8');
      const m = /template:\s*`([\s\S]*?)`/.exec(ts);
      if (m) {
        const offset = ts.slice(0, m.index + m[0].indexOf('`') + 1).split('\n').length - 1;
        out.push({ file: path, source: m[1], offset });
      }
    }
  }
  return out;
}

/** True for `t('key')`, `t(cond ? 'a' : 'b')` and `'key' | transloco`: their strings are keys. */
function isTranslation(ast) {
  if (ast instanceof Call || ast instanceof SafeCall) {
    return ast.receiver instanceof PropertyRead && ast.receiver.name === 't';
  }
  return ast instanceof BindingPipe && ast.name === 'transloco';
}

/** String literals the expression can evaluate to, i.e. the text it shows. */
function shownLiterals(ast, found = []) {
  if (ast instanceof ASTWithSource) return shownLiterals(ast.ast, found);
  if (isTranslation(ast)) return found;
  if (ast instanceof LiteralPrimitive) {
    if (typeof ast.value === 'string' && hasWords(ast.value)) found.push(ast.value);
  } else if (ast instanceof Conditional) {
    shownLiterals(ast.trueExp, found);
    shownLiterals(ast.falseExp, found);
  } else if (ast instanceof Binary && ['+', '??', '||', '&&'].includes(ast.operation)) {
    shownLiterals(ast.left, found);
    shownLiterals(ast.right, found);
  } else if (ast instanceof ParenthesizedExpression) {
    shownLiterals(ast.expression, found);
  } else if (ast instanceof TemplateLiteral) {
    for (const el of ast.elements) if (hasWords(el.text)) found.push(el.text);
    for (const e of ast.expressions) shownLiterals(e, found);
  } else if (ast instanceof Interpolation) {
    for (const s of ast.strings) if (hasWords(s)) found.push(s.trim());
    for (const e of ast.expressions) shownLiterals(e, found);
  } else if (ast instanceof LiteralArray) {
    for (const e of ast.expressions) shownLiterals(e, found);
  } else if (ast instanceof LiteralMap) {
    ast.keys.forEach((k, i) => {
      if (TEXT_KEYS.has(k.key)) shownLiterals(ast.values[i], found);
    });
  }
  return found;
}

function checkTemplate({ file, source, offset }, report) {
  const { nodes, errors } = parseTemplate(source, file, { preserveWhitespaces: false });
  for (const e of errors ?? []) report(file, offset + e.span.start.line + 1, 'parse error', e.msg);

  // LOCALE_ID is fixed at start-up, so these format as English in every language.
  for (const m of source.matchAll(/(?<!\|)\|\s*(number|date|percent|currency)\b|\.toFixed\(/g)) {
    const line = offset + source.slice(0, m.index).split('\n').length;
    report(file, line, 'English-only format, use ppNumber, ppQuantity or ppDateTime', m[0]);
  }

  const at = span => offset + span.start.line + 1;
  const visit = (list, inIcon) => {
    for (const node of list ?? []) {
      // Icon ligatures (`<mat-icon>delete</mat-icon>`) are names, not text.
      const icon = inIcon || (node instanceof TmplAstElement && node.name === 'mat-icon');
      if (!icon && node instanceof TmplAstText && hasWords(node.value)) {
        report(file, at(node.sourceSpan), 'text', node.value);
      }
      if (!icon && node instanceof TmplAstBoundText) {
        for (const s of shownLiterals(node.value)) report(file, at(node.sourceSpan), 'text', s);
      }
      for (const a of node.attributes ?? []) {
        if (a instanceof TmplAstTextAttribute && TEXT_ATTRS.has(a.name) && hasWords(a.value)) {
          report(file, at(a.sourceSpan), a.name, a.value);
        }
      }
      for (const input of node.inputs ?? []) {
        if (!(input instanceof TmplAstBoundAttribute)) continue;
        const name = input.name.replace(/^attr\./, '');
        const ast = input.value instanceof ASTWithSource ? input.value.ast : input.value;
        // Other inputs only count for shown keys of object literals: `[actions]="[{ label: '…' }]"`.
        const shown = TEXT_ATTRS.has(name)
          ? shownLiterals(ast)
          : ast instanceof LiteralArray
            ? ast.expressions.filter(e => e instanceof LiteralMap).flatMap(e => shownLiterals(e))
            : [];
        for (const s of shown) report(file, at(input.sourceSpan), `[${input.name}]`, s);
      }
      visit(node.children, icon);
      for (const b of node.branches ?? []) visit(b.children, icon);
      for (const c of node.cases ?? []) visit(c.children, icon);
      for (const block of [node.empty, node.placeholder, node.loading, node.error]) visit(block?.children, icon);
    }
  };
  visit(nodes, false);
}

// ---------------------------------------------------------------------------
// TypeScript
// ---------------------------------------------------------------------------
/** A single-, double- or back-quoted string literal; the text lands in group `str`. */
const STR = String.raw`(?:'(?<s1>[^'\n]*)'|"(?<s2>[^"\n]*)"|\`(?<s3>[^\`]*)\`)`;
/** A Transloco key: dotted words, no spaces ("titles.signIn"). */
const KEY = /^[a-z][\w-]*(?:\.[\w-]+)+$/i;
const TS_CHECKS = [
  { what: 'snackbar', re: new RegExp(String.raw`\bsnackbar\??\.(?:success|error|warning|info)\(\s*${STR}`, 'g') },
  {
    what: 'error handler',
    re: new RegExp(String.raw`\berrorHandler\??\.handle(?:WithMessage)?\([^,()]*(?:\([^()]*\))?,\s*${STR}`, 'g'),
  },
  {
    what: 'dialog text',
    re: new RegExp(String.raw`\b(?:title|message|confirmLabel|cancelLabel|requireText):\s*${STR}`, 'g'),
  },
];

function checkTypeScript(dir, report) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      checkTypeScript(path, report);
      continue;
    }
    if (!path.endsWith('.ts') || path.endsWith('.spec.ts')) continue;
    const ts = readFileSync(path, 'utf8');
    // Material's datepicker labels ("Open calendar", "Previous month") are English.
    // A component that shows a datepicker provides the translated ones itself:
    // providing them at the root would pull the datepicker into the initial bundle.
    const datepicker = /^import\s*\{[^}]*\b(?:MatDatepickerModule|MatDatepickerToggle|MatDatepicker|MatDateRangePicker)\b[^}]*\}\s*from\s*'@angular\/material\/datepicker'/m.exec(ts);
    if (datepicker && ts.includes('@Component(')) {
      const line = ts.slice(0, datepicker.index).split('\n').length;
      if (!ts.includes('provideDatepickerIntl()')) {
        report(path, line, 'datepicker', 'add providers: [provideDatepickerIntl()] so the datepicker labels are translated');
      }
      if (!/imports:\s*\[[^\]]*\bPhoneDatepickerDirective\b/.test(ts)) {
        report(path, line, 'datepicker', 'add PhoneDatepickerDirective to imports so the calendar fits a phone');
      }
    }
    for (const { what, re } of TS_CHECKS) {
      for (const m of ts.matchAll(re)) {
        const text = m.groups.s1 ?? m.groups.s2 ?? m.groups.s3;
        // Route titles are keys that TranslocoTitleStrategy translates.
        if (path.endsWith('.routes.ts') && KEY.test(text)) continue;
        if (hasWords(text)) report(path, ts.slice(0, m.index).split('\n').length, what, text);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Translation files
// ---------------------------------------------------------------------------
const PLURAL_CATEGORIES = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);
const LANGS = ['en', 'it'];
const translations = Object.fromEntries(
  LANGS.map(lang => [lang, JSON.parse(readFileSync(join(root, `src/assets/i18n/${lang}.json`), 'utf8'))])
);

function flatten(tree, prefix = '', out = new Map()) {
  for (const [key, value] of Object.entries(tree)) {
    if (value && typeof value === 'object') flatten(value, `${prefix}${key}.`, out);
    else out.set(`${prefix}${key}`, String(value));
  }
  return out;
}

/** Plural objects ({ one, other }) need `other`: PluralService falls back to it. */
function checkPluralShape(tree, path, lang, report) {
  for (const [key, value] of Object.entries(tree)) {
    if (!value || typeof value !== 'object') continue;
    const keys = Object.keys(value);
    if (keys.some(k => PLURAL_CATEGORIES.has(k)) && keys.every(k => PLURAL_CATEGORIES.has(k)) && !keys.includes('other')) {
      report(lang, 0, 'plural without "other"', `${path}${key}`);
    }
    checkPluralShape(value, `${path}${key}.`, lang, report);
  }
}

const params = text => [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map(m => m[1]).sort().join(',');

/** Every language has the same keys, and each message takes the same `{{ params }}`. */
function checkTranslationFiles(report) {
  const [base, ...others] = LANGS.map(lang => ({ lang, flat: flatten(translations[lang]) }));
  for (const { lang, flat } of others) {
    const file = `src/assets/i18n/${lang}.json`;
    for (const key of base.flat.keys()) if (!flat.has(key)) report(file, 0, 'missing key', key);
    for (const key of flat.keys()) if (!base.flat.has(key)) report(file, 0, `key not in ${base.lang}.json`, key);
    for (const [key, text] of flat) {
      // A plural's `one` may spell the number out ("1 item"), so only `other` must match.
      if (/\.(zero|one|two|few|many)$/.test(key)) continue;
      if (base.flat.has(key) && params(text) !== params(base.flat.get(key))) {
        report(file, 0, `params differ from ${base.lang}.json`, `${key}: {{ ${params(text)} }} vs {{ ${params(base.flat.get(key))} }}`);
      }
    }
  }
  for (const lang of LANGS) checkPluralShape(translations[lang], '', `src/assets/i18n/${lang}.json`, report);
  return base.flat;
}

/**
 * Every key the code names literally exists. A key-shaped string ("auth.signIn")
 * whose first part is a section of en.json counts; dynamic keys
 * (`'mealPlan.' + type`) cannot be checked here. A plural key names its object,
 * so `key.other` counts as the key. `this.t('x')` helpers that add a section
 * prefix (`translate(\`export.${key}\`)`) are followed.
 */
function checkUsedKeys(flat, report) {
  const sections = new Set(Object.keys(translations.en));
  const exists = key => flat.has(key) || flat.has(`${key}.other`);
  const literal = /(['"])([a-z][\w-]*(?:\.[\w-]+)+)\1/gi;
  let checked = 0;
  const scan = dir => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        scan(path);
        continue;
      }
      if (path.endsWith('.spec.ts') || !(path.endsWith('.ts') || path.endsWith('.html'))) continue;
      const source = readFileSync(path, 'utf8');
      const line = index => source.slice(0, index).split('\n').length;
      for (const m of source.matchAll(literal)) {
        const key = m[2];
        if (!sections.has(key.split('.')[0])) continue;
        checked++;
        if (!exists(key)) report(path, line(m.index), 'unknown key', key);
      }
      const prefix = /translate\(`(\w+)\.\$\{key\}`/.exec(source)?.[1];
      if (prefix) {
        for (const m of source.matchAll(/\bthis\.t\(\s*'(\w+)'/g)) {
          checked++;
          if (!exists(`${prefix}.${m[1]}`)) report(path, line(m.index), 'unknown key', `${prefix}.${m[1]}`);
        }
      }
    }
  };
  scan(APP);
  return checked;
}

// ---------------------------------------------------------------------------
const problems = [];
const report = (file, line, kind, text) =>
  problems.push(`${relative(root, file)}:${line}  ${kind}: ${JSON.stringify(text.replace(/\s+/g, ' ').trim())}`);

const templates = collectTemplates(APP);
if (process.argv.includes('--list')) {
  for (const t of templates) console.log(relative(root, t.file) + (t.offset ? ` (inline, line ${t.offset + 1})` : ''));
}
templates.forEach(t => checkTemplate(t, report));
checkTypeScript(APP, report);
const flat = checkTranslationFiles(report);
const usedKeys = checkUsedKeys(flat, report);

if (problems.length) {
  console.error(`i18n check: ${problems.length} problem(s). Use a Transloco key that exists in every language:\n`);
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(
  `i18n check passed: ${templates.length} templates, no untranslated text; ` +
    `${flat.size} keys in ${LANGS.join(' and ')}; ${usedKeys} key references resolve.`
);

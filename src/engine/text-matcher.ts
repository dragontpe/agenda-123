// Agenda 123 — text matching
// Source: SPEC.md §3.1
//
// Phase 0 operators: ; , ! ~ ? * ( )
// Phase 0 defers:    "skip text" operator, ^ (no-op without suffix stripping),
//                    and suffix stripping itself.

import type { Category, Initiative } from './types.js';

// ─── AST ───────────────────────────────────────────────────────────────────

type Atom =
  | { kind: 'word'; value: string; caseSensitive: boolean; hasWildcards: boolean }
  | { kind: 'phrase'; words: string[]; caseSensitive: boolean };

interface Term {
  atom: Atom;
  negated: boolean;
}

interface AndGroup {
  terms: Term[];
}

interface Pattern {
  groups: AndGroup[]; // OR of groups
}

// ─── Parser ────────────────────────────────────────────────────────────────

function splitTop(input: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (c === sep && depth === 0) {
      parts.push(input.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(input.slice(start));
  return parts;
}

function parseTerm(input: string): Term | null {
  let s = input.trim();
  if (s.length === 0) return null;

  let negated = false;
  let caseSensitive = false;

  // Prefix modifiers: ! and ~, in any order
  while (s.length > 0 && (s[0] === '!' || s[0] === '~')) {
    if (s[0] === '!') negated = true;
    else caseSensitive = true;
    s = s.slice(1).trimStart();
  }

  if (s.length === 0) return null;

  // Phrase: ( ... )
  if (s.startsWith('(') && s.endsWith(')')) {
    const inner = s.slice(1, -1).trim();
    const words = inner.split(/\s+/).filter((w) => w.length > 0);
    if (words.length === 0) return null;
    return { atom: { kind: 'phrase', words, caseSensitive }, negated };
  }

  return {
    atom: {
      kind: 'word',
      value: s,
      caseSensitive,
      hasWildcards: s.includes('?') || s.includes('*'),
    },
    negated,
  };
}

function parsePattern(input: string): Pattern {
  const groups: AndGroup[] = [];
  for (const orPart of splitTop(input, ';')) {
    const terms: Term[] = [];
    for (const andPart of splitTop(orPart, ',')) {
      const term = parseTerm(andPart);
      if (term) terms.push(term);
    }
    if (terms.length > 0) groups.push({ terms });
  }
  return { groups };
}

// ─── Tokenizer ─────────────────────────────────────────────────────────────

const TRIM_PUNCT = /^[.,!?;:"'`(){}[\]]+|[.,!?;:"'`(){}[\]]+$/g;

function tokenize(text: string): string[] {
  return text
    .split(/\s+/)
    .map((t) => t.replace(TRIM_PUNCT, ''))
    .filter((t) => t.length > 0);
}

// ─── Atom matching ─────────────────────────────────────────────────────────

function wildcardRegex(pattern: string, caseSensitive: boolean): RegExp {
  let regex = '';
  for (const c of pattern) {
    if (c === '?') regex += '.';
    else if (c === '*') regex += '.*';
    else regex += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + regex + '$', caseSensitive ? '' : 'i');
}

function atomMatches(atom: Atom, tokens: string[]): boolean {
  if (atom.kind === 'word') {
    if (atom.hasWildcards) {
      const re = wildcardRegex(atom.value, atom.caseSensitive);
      return tokens.some((t) => re.test(t));
    }
    const needle = atom.caseSensitive ? atom.value : atom.value.toLowerCase();
    return tokens.some(
      (t) => (atom.caseSensitive ? t : t.toLowerCase()) === needle
    );
  }

  // Phrase: adjacent tokens in order
  const needle = atom.caseSensitive
    ? atom.words
    : atom.words.map((w) => w.toLowerCase());
  const hay = atom.caseSensitive ? tokens : tokens.map((t) => t.toLowerCase());

  outer: for (let i = 0; i <= hay.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (hay[i + j] !== needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

// ─── Group evaluation with Initiative ──────────────────────────────────────

function initiativeThreshold(initiative: Initiative, n: number): number {
  switch (initiative) {
    case 'exact':
      return n;
    case 'partial':
      return Math.ceil(n / 2);
    case 'minimal':
      return 1;
  }
}

function groupMatches(
  group: AndGroup,
  tokens: string[],
  initiative: Initiative
): boolean {
  const positives: Term[] = [];
  const negatives: Term[] = [];
  for (const t of group.terms) {
    (t.negated ? negatives : positives).push(t);
  }

  // All negatives must fail to match — any hit kills the group
  for (const t of negatives) {
    if (atomMatches(t.atom, tokens)) return false;
  }

  // If only negatives, group matches iff all passed
  if (positives.length === 0) return negatives.length > 0;

  let matched = 0;
  for (const t of positives) {
    if (atomMatches(t.atom, tokens)) matched++;
  }

  return matched >= initiativeThreshold(initiative, positives.length);
}

// ─── Public API ────────────────────────────────────────────────────────────

export function evaluateTextMatch(
  text: string,
  pattern: string,
  initiative: Initiative
): boolean {
  const ast = parsePattern(pattern);
  if (ast.groups.length === 0) return false;

  const tokens = tokenize(text);

  // OR: any group matches
  for (const g of ast.groups) {
    if (groupMatches(g, tokens, initiative)) return true;
  }
  return false;
}

/**
 * Compose a category's effective text-match pattern by joining its enabled
 * match fields with `;` (OR). Returns null when no fields are enabled.
 */
export function buildCategoryPattern(cat: Category): string | null {
  const parts: string[] = [];
  if (cat.match_name && cat.name) parts.push(cat.name);
  if (cat.match_short && cat.short_name) parts.push(cat.short_name);
  if (cat.also_match) parts.push(cat.also_match);
  if (parts.length === 0) return null;
  return parts.join(';');
}

/** Resolve the initiative level for a category (override → default). */
export function resolveInitiative(
  cat: Category,
  defaultInitiative: Initiative
): Initiative {
  return cat.initiative_override ?? defaultInitiative;
}

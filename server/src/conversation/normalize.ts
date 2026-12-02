import type { CatalogueVocabulary } from './vocabulary';

/**
 * Deterministic, catalogue-aware clean-up of speech transcripts (English pivot text).
 *
 * Speech recognisers mishear shop vocabulary ("laser jacket", "genes", "Excel size").
 * This layer proposes corrections using (1) a small table of known mishearings,
 * each active only when its target exists in the live catalogue, and (2) edit-
 * distance matching against catalogue words. It never touches digits, quantities
 * or prices, and it never applies a correction it is not sure of: those come back
 * as `ambiguous` so the conversation can ask the customer to confirm.
 */

export type CorrectionKind = 'product' | 'material' | 'colour' | 'size';
export interface Correction {
  from: string;
  to: string;
  kind: CorrectionKind;
  confidence: 'high' | 'ambiguous';
  /** All plausible readings, for ambiguous corrections. */
  candidates: string[];
}

export interface NormalisedTranscript {
  original: string;
  /** Text with only the high-confidence corrections applied. */
  text: string;
  corrections: Correction[];
  ambiguous: Correction[];
}

interface Alias {
  pattern: RegExp;
  kind: CorrectionKind;
  confidence: 'high' | 'ambiguous';
  /** Replacement for a match; ambiguous aliases list every candidate. */
  to: (m: RegExpExecArray) => string[];
  /** Only active when the catalogue actually has the target. */
  requires?: (v: CatalogueVocabulary) => boolean;
}

const hasWord = (w: string) => (v: CatalogueVocabulary) => v.nameWords.has(w);
const hasCategory = (c: string) => (v: CatalogueVocabulary) => [...v.categories.values()].includes(c);
const hasColour = (c: string) => (v: CatalogueVocabulary) => v.colours.has(c);
const plural = (m: RegExpExecArray, i: number) => (/s$/i.test(m[i] ?? '') ? 's' : '');
const CATEGORY_WORDS = String.raw`(?:shirts?|t-shirts?|jackets?|trousers?|pants|jeans|kurtas?|kurtis?|sarees?|saris?)`;

const ALIASES: Alias[] = [
  // Materials, only next to "jacket" where the catalogue sells leather jackets.
  { pattern: /\b(laser|lazer|leisure|lather|leader|lether|letter)(\s+)(jackets?)\b/gi, kind: 'material', confidence: 'high', to: (m) => [`leather${m[2]}${m[3]}`], requires: hasWord('leather') },
  // Category homophones.
  { pattern: /\b(genes|jeens|jeanz|jeanse)\b/gi, kind: 'product', confidence: 'high', to: () => ['jeans'], requires: hasCategory('jeans') },
  { pattern: /\b(tea|ti)[\s-]+(shirts?)\b/gi, kind: 'product', confidence: 'high', to: (m) => [`t-shirt${plural(m, 2)}`], requires: hasCategory('t-shirt') },
  { pattern: /\b(kurtha|curta|kurtaa)(s?)\b/gi, kind: 'product', confidence: 'high', to: (m) => [`kurta${m[2]}`], requires: hasCategory('kurta') },
  { pattern: /\b(kurthi|curti|kurtee)(s?)\b/gi, kind: 'product', confidence: 'high', to: (m) => [`kurti${m[2]}`], requires: hasCategory('kurti') },
  { pattern: /\b(sharee|saaree|saari)(s?)\b/gi, kind: 'product', confidence: 'high', to: (m) => [`saree${m[2]}`], requires: hasCategory('saree') },
  // Colour homophones, only directly before a product word.
  { pattern: new RegExp(String.raw`\b(blew)(\s+)(${CATEGORY_WORDS})\b`, 'gi'), kind: 'colour', confidence: 'high', to: (m) => [`blue${m[2]}${m[3]}`], requires: hasColour('blue') },
  { pattern: new RegExp(String.raw`\b(read)(\s+)(${CATEGORY_WORDS})\b`, 'gi'), kind: 'colour', confidence: 'high', to: (m) => [`red${m[2]}${m[3]}`], requires: hasColour('red') },
  { pattern: /\b(brawn|broun)\b/gi, kind: 'colour', confidence: 'high', to: () => ['brown'], requires: hasColour('brown') },
  { pattern: /\b(mehroon|marun|meroon)\b/gi, kind: 'colour', confidence: 'high', to: () => ['maroon'], requires: hasColour('maroon') },
  // Sizes. "Excel" is only read as XL when the word "size" makes that clear.
  { pattern: /\b(?:excel|xcel|ex\s?el|ex\s?l)\s+size\b/gi, kind: 'size', confidence: 'high', to: () => ['XL size'] },
  { pattern: /\bsize\s+(?:excel|xcel|ex\s?el|ex\s?l)\b/gi, kind: 'size', confidence: 'high', to: () => ['size XL'] },
  // "two excel" could be 2 × XL or XXL: a quantity, so never guessed.
  { pattern: /\b(?:two|2)\s+(?:excels?|xcels?)\b/gi, kind: 'size', confidence: 'ambiguous', to: () => ['XXL', '2 XL'] },
  { pattern: /\bdouble\s+(?:excel|xcel|x\s?l)\b/gi, kind: 'size', confidence: 'high', to: () => ['XXL'] },
  { pattern: /\b(?:excel|xcel)\b/gi, kind: 'size', confidence: 'ambiguous', to: () => ['XL'] },
];

/** Ordinary words that sit close to catalogue words and must never be "corrected". */
const COMMON_WORDS = new Set(`
a about above after again all also am an and any anything are as at back bag bags be because been before best better big bill black blue
both brown but buy by can cheap cheaper colour color come could day did different discount do does dont done each else even every find
fine for from gift give go going good got great green grey had has have hello help her here hi him his how i if in into is it its
just keep kind know large last leather less let like little long look looking lot made make many may me medium more most much must my
need new nice no not now of off offer ok okay old on one only or order other our out over pack pair pay please price red right same
say see shall shirt shirts short show size sizes small so some something stock such sure take tell than thank thanks that the their them then
there these they thing this those to today too two under up us very want was way we wear well were what when where which white who
why will with within would yes yet you your
best blank block blouse coat colours dress fresh shoe shoes skirt sock socks sweater sweet top tops
`.trim().split(/\s+/));

function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  }
  return d[a.length]![b.length]!;
}

function fuzzyTargets(v: CatalogueVocabulary): Map<string, CorrectionKind> {
  const targets = new Map<string, CorrectionKind>();
  for (const form of v.categories.keys()) if (/^[a-z]+$/.test(form)) targets.set(form, 'product');
  for (const c of v.colours) targets.set(c, 'colour');
  for (const w of v.nameWords) if (/^[a-z]+$/.test(w)) targets.set(w, 'material');
  for (const key of v.materials.keys()) for (const w of key.split(' ')) if (/^[a-z]{3,}$/.test(w)) targets.set(w, 'material');
  return targets;
}

/** Proposes corrections for one transcript. Pure: the vocabulary comes from the caller. */
export function normaliseTranscript(input: string, vocab: CatalogueVocabulary): NormalisedTranscript {
  const corrections: Correction[] = [];
  const ambiguous: Correction[] = [];
  let text = input;

  for (const alias of ALIASES) {
    if (alias.requires && !alias.requires(vocab)) continue;
    alias.pattern.lastIndex = 0;
    text = text.replace(alias.pattern, (...args) => {
      const match = args[0] as string;
      const groups = args.slice(0, -2) as string[];
      const exec = Object.assign([...groups], { index: 0, input: text }) as unknown as RegExpExecArray;
      const candidates = alias.to(exec);
      const correction: Correction = { from: match, to: candidates[0]!, kind: alias.kind, confidence: alias.confidence, candidates };
      if (alias.confidence === 'high') { corrections.push(correction); return correction.to; }
      ambiguous.push(correction);
      return match; // never applied without confirmation
    });
  }

  // Catalogue fuzzy matching for words the recogniser nearly got right ("jaket", "kurt").
  const targets = fuzzyTargets(vocab);
  const seen = new Set<string>();
  for (const m of text.matchAll(/[A-Za-z]{4,}/g)) {
    const word = m[0].toLowerCase();
    if (seen.has(word) || targets.has(word) || COMMON_WORDS.has(word)) continue;
    seen.add(word);
    let best = Infinity;
    let found: [string, CorrectionKind][] = [];
    for (const [target, kind] of targets) {
      if (Math.abs(target.length - word.length) > 2) continue;
      const dist = editDistance(word, target);
      if (dist < best) { best = dist; found = [[target, kind]]; } else if (dist === best) found.push([target, kind]);
    }
    if (best > 2 || best / Math.max(word.length, found[0]?.[0].length ?? 1) > 0.25) continue;
    const candidates = found.map(([t]) => t);
    const certain = found.length === 1 && best === 1 && word.length >= 5;
    const correction: Correction = { from: m[0], to: candidates[0]!, kind: found[0]![1], confidence: certain ? 'high' : 'ambiguous', candidates };
    if (certain) {
      corrections.push(correction);
      text = text.replace(new RegExp(`\\b${m[0]}\\b`, 'g'), correction.to);
    } else {
      ambiguous.push(correction);
    }
  }

  return { original: input, text, corrections, ambiguous };
}

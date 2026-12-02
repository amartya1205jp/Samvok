import type { Db } from '../db/connection';
import type { LanguageCode, Product } from '../../../shared/types';
import { formatPaise } from '../../../shared/money';
import { listProducts, localisedName } from '../services/inventory';
import { fillTemplate, VOCAB, type TemplateKey } from './templates';
import { groupStyles as groupByStyle, requested, satisfies, type Constraints, type Relaxed, type Style as SearchStyle } from './search';

/**
 * Deterministic, explainable product recommender. It reads the products table
 * and nothing else: no LLM, no network, no invented products, prices or sizes.
 * Every point in a score maps to a named criterion with a human-readable reason.
 *
 * Hard filters decide what is a recommendation: active, in stock, and every requirement
 * the customer stated (category, budget, colour, size, recorded material). Soft criteria
 * only rank those: stock depth, how far below the budget the price is, and the occasion.
 * When nothing passes, real alternatives that miss exactly one requirement are returned
 * separately, and their explanations say which requirement they miss.
 */

export const USE_CASES = ['formal', 'casual', 'wedding', 'festive', 'winter'] as const;
export type UseCase = (typeof USE_CASES)[number];
export const isUseCase = (v: unknown): v is UseCase => (USE_CASES as readonly string[]).includes(v as string);

export interface Preferences {
  category?: string;
  maxPricePaise?: number;
  colour?: string;
  size?: string;
  /** Normalised material key; only a recorded material can satisfy it. */
  material?: string;
  use?: UseCase;
}

export type Criterion = 'category' | 'budget' | 'colour' | 'size' | 'material' | 'stock' | 'use';

export interface Reason {
  criterion: Criterion;
  key: TemplateKey;
  points: number;
  max: number;
  params: {
    category?: string; colour?: string; wanted?: string; use?: string; size?: string; sizes?: string[]; price?: number; budget?: number; n?: number;
    /** Material key and the owner's wording; wantedMaterial is the key the customer asked for. */
    material?: string; materialDisplay?: string | null; wantedMaterial?: string;
  };
}

export interface Recommendation {
  category: string;
  colour: string;
  material: string | null;
  materialKey: string | null;
  /** Product name of the style (e.g. "Black Leather Jacket"). */
  name: string;
  /** Variants that are active, in stock and (when a budget is set) within it. */
  variants: Product[];
  fromPricePaise: number;
  toPricePaise: number;
  sizesInStock: string[];
  stock: number;
  /** 0–100, normalised over the criteria the customer actually specified. */
  score: number;
  reasons: Reason[];
  /** English explanation, generated from `reasons`. */
  explanation: string;
}

export type NoMatchReason =
  | 'category_out_of_stock' | 'over_budget' | 'no_use_match' | 'nothing_in_stock'
  | 'colour_unavailable' | 'size_unavailable' | 'material_unavailable' | 'material_unrecorded'
  /** Several requirements would each have to be relaxed. */
  | 'no_exact_match';

export interface RecommendationResult {
  recommendations: Recommendation[];
  /** How many styles matched all hard requirements (before the limit). */
  totalMatches: number;
  /** Only set when `recommendations` is empty. */
  noMatch?: { reason: NoMatchReason; category?: string; cheapestPaise?: number; budgetPaise?: number; use?: UseCase };
  /** Real in-stock products to suggest when nothing fits. Each misses one requirement and its explanation says which. */
  alternatives: Recommendation[];
}

/** Points per criterion. Only criteria the customer specified (plus stock) count toward the total. */
export const WEIGHTS: Record<Criterion, number> = { category: 30, budget: 20, colour: 15, size: 15, material: 15, stock: 10, use: 10 };

const USE_BY_CATEGORY: Record<string, UseCase[]> = {
  shirt: ['formal', 'casual'],
  trousers: ['formal', 'casual'],
  jeans: ['casual'],
  kurta: ['festive', 'wedding', 'casual'],
  kurti: ['casual', 'festive'],
  saree: ['wedding', 'festive'],
  't-shirt': ['casual'],
  jacket: ['winter', 'casual'],
};

/** Intended uses derived from the category and product name. No separate tag data is stored. */
export function usesFor(p: Pick<Product, 'category' | 'name'>): UseCase[] {
  const uses = new Set(USE_BY_CATEGORY[p.category] ?? []);
  const name = p.name.toLowerCase();
  if (/\bformal\b/.test(name)) { uses.delete('casual'); uses.add('formal'); }
  if (/\bsilk\b/.test(name)) { uses.add('wedding'); uses.add('festive'); }
  return [...uses];
}

interface Style extends SearchStyle { name: string }

function groupStyles(products: Product[]): Style[] {
  return groupByStyle(products).map((s) => ({ ...s, name: s.variants[0]!.name }));
}

const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'Free Size'];
const sizeRank = (s: string) => { const i = SIZE_ORDER.indexOf(s); return i === -1 ? 99 : i; };

function stockPoints(units: number): number {
  const full = WEIGHTS.stock;
  if (units >= 10) return full;
  if (units >= 5) return Math.round(full * 0.8);
  if (units >= 2) return Math.round(full * 0.5);
  return Math.round(full * 0.2);
}

function scoreStyle(style: Style, prefs: Preferences): Recommendation {
  const variants = [...style.variants].sort((a, b) => sizeRank(a.size) - sizeRank(b.size));
  const prices = variants.map((v) => v.pricePaise);
  const from = Math.min(...prices);
  const to = Math.max(...prices);
  const sizes = variants.map((v) => v.size);
  const units = variants.reduce((n, v) => n + v.stock, 0);
  const reasons: Reason[] = [];
  const add = (criterion: Criterion, key: TemplateKey, points: number, params: Reason['params']) =>
    reasons.push({ criterion, key, points, max: WEIGHTS[criterion], params });

  if (prefs.category) add('category', 'why_category', WEIGHTS.category, { category: style.category });
  if (prefs.maxPricePaise !== undefined) {
    // Within budget earns half the points at the budget itself, rising to all of them as the price falls.
    if (from <= prefs.maxPricePaise) add('budget', 'why_budget', Math.round(WEIGHTS.budget * (1 - 0.5 * (from / prefs.maxPricePaise))), { price: from, budget: prefs.maxPricePaise });
    else add('budget', 'why_budget_over', 0, { price: from, budget: prefs.maxPricePaise });
  }
  if (prefs.colour) {
    if (style.colour === prefs.colour) add('colour', 'why_colour', WEIGHTS.colour, { colour: style.colour });
    else add('colour', 'why_colour_other', 0, { colour: style.colour, wanted: prefs.colour });
  }
  if (prefs.size) {
    if (sizes.some((s) => s.toLowerCase() === prefs.size!.toLowerCase())) add('size', 'why_size', WEIGHTS.size, { size: prefs.size });
    else add('size', 'why_size_other', 0, { size: prefs.size, sizes });
  }
  if (prefs.material) {
    if (style.materialKey === prefs.material) add('material', 'why_material', WEIGHTS.material, { material: style.materialKey, materialDisplay: style.material });
    else if (style.materialKey === null) add('material', 'why_material_unknown', 0, {});
    else add('material', 'why_material_other', 0, { material: style.materialKey, materialDisplay: style.material, wantedMaterial: prefs.material });
  }
  if (prefs.use) {
    const uses = usesFor({ category: style.category, name: style.name });
    if (uses.includes(prefs.use)) add('use', 'why_use', WEIGHTS.use, { use: prefs.use });
    else add('use', 'why_use_other', 0, { use: prefs.use });
  }
  add('stock', 'why_stock', stockPoints(units), { n: units });

  const earned = reasons.reduce((n, r) => n + r.points, 0);
  const possible = reasons.reduce((n, r) => n + r.max, 0);
  const rec: Recommendation = {
    category: style.category, colour: style.colour, material: style.material, materialKey: style.materialKey, name: style.name, variants,
    fromPricePaise: from, toPricePaise: to, sizesInStock: sizes, stock: units,
    score: Math.round((100 * earned) / possible), reasons, explanation: '',
  };
  rec.explanation = explain(rec, 'en-IN');
  return rec;
}

const byScore = (a: Recommendation, b: Recommendation) =>
  b.score - a.score || a.fromPricePaise - b.fromPricePaise || a.name.localeCompare(b.name);

const word = (map: Partial<Record<LanguageCode, string>> | undefined, lang: LanguageCode, fallback: string) => map?.[lang] ?? map?.['en-IN'] ?? fallback;

/** One reason as a sentence fragment in `lang`, from the hand-written templates. */
const materialWord = (key: string, lang: LanguageCode, display?: string | null) =>
  (lang === 'en-IN' ? display ?? key : VOCAB.material[key]?.[lang] ?? display ?? key);

export function renderReason(r: Reason, lang: LanguageCode): string {
  const p = r.params;
  return fillTemplate(r.key, lang, {
    category: p.category ? word(VOCAB.category[p.category], lang, p.category) : '',
    colour: p.colour ? word(VOCAB.colour[p.colour], lang, p.colour) : '',
    material: p.material ? materialWord(p.material, lang, p.materialDisplay) : '',
    wanted: p.wantedMaterial ? materialWord(p.wantedMaterial, lang) : p.wanted ? word(VOCAB.colour[p.wanted], lang, p.wanted) : '',
    use: p.use ? word(VOCAB.use[p.use], lang, p.use) : '',
    size: p.size ?? '',
    sizes: (p.sizes ?? []).join(', '),
    price: p.price !== undefined ? formatPaise(p.price) : '',
    budget: p.budget !== undefined ? formatPaise(p.budget) : '',
    n: p.n ?? 0,
  });
}

export function explain(rec: Recommendation, lang: LanguageCode): string {
  return rec.reasons.map((r) => renderReason(r, lang)).join(', ');
}

export function recommendationName(rec: Recommendation, lang: LanguageCode): string {
  return localisedName(rec.variants[0]!, lang);
}

export function priceRange(rec: Recommendation): string {
  return rec.fromPricePaise === rec.toPricePaise ? formatPaise(rec.fromPricePaise) : `${formatPaise(rec.fromPricePaise)}–${formatPaise(rec.toPricePaise)}`;
}

/**
 * Ranks real products against the customer's preferences.
 *
 * Hard requirements (a style is not recommended without them): active and in stock, and
 * every stated requirement: category, budget (inclusive, per variant), colour, size and a
 * recorded material. With an intended use and no category, the use is a requirement too.
 * Soft criteria (stock depth, price within the budget, occasion) only change the ranking.
 */
export function recommend(db: Db, prefs: Preferences, opts: { limit?: number; alternativeLimit?: number } = {}): RecommendationResult {
  const limit = opts.limit ?? 3;
  const altLimit = opts.alternativeLimit ?? 3;
  const inStock = listProducts(db).filter((p) => p.active && p.stock > 0);
  const c: Constraints = { category: prefs.category, colour: prefs.colour, size: prefs.size, material: prefs.material, maxPricePaise: prefs.maxPricePaise };
  const budget = prefs.maxPricePaise;
  const scored = (products: Product[], p: Preferences = prefs) => groupStyles(products).map((s) => scoreStyle(s, p));
  // With no category given, "for a wedding" must only return products suited to a wedding.
  const suitsUse = (r: Recommendation) => !prefs.use || !!prefs.category || usesFor({ category: r.category, name: r.name }).includes(prefs.use);

  const strict = scored(inStock.filter((p) => satisfies(p, c)));
  const matches = strict.filter(suitsUse).sort(byScore);
  if (matches.length > 0) return { recommendations: matches.slice(0, limit), totalMatches: matches.length, alternatives: [] };
  if (inStock.length === 0) return { recommendations: [], totalMatches: 0, noMatch: { reason: 'nothing_in_stock' }, alternatives: [] };

  // The category itself is not in stock: real products from other categories that meet everything else.
  const inCategory = prefs.category ? inStock.filter((p) => p.category === prefs.category) : inStock;
  if (prefs.category && inCategory.length === 0) {
    const { category: _dropCategory, ...withoutCategory } = prefs;
    const others = inStock.filter((x) => x.category !== prefs.category);
    const meetsRest = scored(others.filter((p) => satisfies(p, { ...c, category: undefined })), withoutCategory);
    const pool = meetsRest.length > 0 ? meetsRest : scored(others.filter((p) => budget === undefined || p.pricePaise <= budget), withoutCategory);
    const suited = pool.filter((r) => !prefs.use || usesFor({ category: r.category, name: r.name }).includes(prefs.use));
    return {
      recommendations: [], totalMatches: 0,
      noMatch: { reason: 'category_out_of_stock', category: prefs.category, budgetPaise: budget },
      // Prefer alternatives that suit the occasion; otherwise show real in-stock items and let the explanation say they do not.
      alternatives: (suited.length > 0 ? suited : pool).sort(byScore).slice(0, altLimit),
    };
  }

  // Everything was met except the occasion.
  if (strict.length > 0) {
    return { recommendations: [], totalMatches: 0, noMatch: { reason: 'no_use_match', use: prefs.use, budgetPaise: budget }, alternatives: strict.sort(byScore).slice(0, altLimit) };
  }

  // Relax one requirement at a time. Each alternative's explanation names the one it misses.
  const unrecorded = prefs.material
    ? scored(inStock.filter((p) => p.materialKey === null && satisfies(p, c, 'material'))).filter(suitsUse).sort(byScore)
    : [];
  const byRelaxed = new Map<Relaxed, Recommendation[]>();
  for (const r of requested(c)) {
    let recs = scored(inStock.filter((p) => satisfies(p, c, r) && (r !== 'material' || p.materialKey !== null))).filter(suitsUse);
    if (recs.length === 0) continue;
    // Over budget: only the cheapest real option, so the budget is never quietly stretched.
    recs = r === 'budget' ? [...recs].sort((a, b) => a.fromPricePaise - b.fromPricePaise).slice(0, 1) : recs.sort(byScore);
    byRelaxed.set(r, recs);
  }
  const seen = new Set<string>();
  const alternatives = [...unrecorded, ...[...byRelaxed.values()].flat()].filter((r) => {
    const key = `${r.category}|${r.colour}|${r.materialKey ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, altLimit);

  const kinds = [...byRelaxed.keys()];
  let reason: NoMatchReason = 'no_exact_match';
  if (unrecorded.length > 0 && kinds.length === 0) reason = 'material_unrecorded';
  else if (unrecorded.length === 0 && kinds.length === 1) {
    reason = ({ budget: 'over_budget', size: 'size_unavailable', colour: 'colour_unavailable', material: 'material_unavailable' } as const)[kinds[0]!];
  }
  const cheapestPaise = byRelaxed.get('budget')?.[0]?.fromPricePaise;
  return {
    recommendations: [], totalMatches: 0,
    noMatch: { reason, category: prefs.category, budgetPaise: budget, ...(reason === 'over_budget' ? { cheapestPaise } : {}) },
    alternatives,
  };
}

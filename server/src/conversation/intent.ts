import type { Intent } from '../../../shared/types';
import { KNOWN_MATERIALS, normaliseMaterialText } from '../../../shared/materials';

/**
 * Deterministic intent parser for the limited retail vocabulary. It runs on
 * English text (the customer's words, or their translation into English).
 * No LLM is involved, and nothing here can change prices or stock: it only
 * extracts what the customer asked for. Services then validate against the DB.
 */
export interface ParsedUtterance {
  intent: Intent;
  category?: string;
  colour?: string;
  size?: string;
  /** Normalised material the customer asked for ("cotton", "faux leather"). */
  material?: string;
  quantity?: number;
  discountBps?: number;
  /** Maximum budget the customer stated, in integer paise ("under ₹2,000" → 200000). */
  maxBudgetPaise?: number;
  /** The customer referred to their budget without giving an amount ("within my budget"). */
  mentionsBudget?: boolean;
  /** Intended use or occasion: formal, casual, wedding, festive or winter. */
  use?: string;
  /** The customer said they want to buy (used by size requests, which then ask before adding). */
  wantsToBuy?: boolean;
  /** "any colour", "any size", "no budget": drop that earlier preference. */
  clearColour?: boolean;
  clearSize?: boolean;
  clearBudget?: boolean;
  /** "any material", "fabric doesn't matter". */
  clearMaterial?: boolean;
}

const CATEGORY_PATTERNS: [RegExp, string][] = [
  [/\bt[\s-]?shirts?\b|\btees?\b/, 't-shirt'],
  [/\bshirts?\b/, 'shirt'],
  [/\b(trousers?|pants?|pair of trousers)\b/, 'trousers'],
  [/\bjeans?\b/, 'jeans'],
  [/\bkurtis?\b/, 'kurti'],
  [/\bkurtas?\b/, 'kurta'],
  [/\b(sarees?|saris?)\b/, 'saree'],
  [/\bjackets?\b/, 'jacket'],
];

export const KNOWN_COLOURS = ['blue', 'white', 'black', 'maroon', 'red', 'green', 'yellow', 'pink', 'grey', 'navy', 'brown', 'tan'] as const;

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, single: 1, two: 2, couple: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

function findCategory(t: string): string | undefined {
  for (const [re, cat] of CATEGORY_PATTERNS) {
    if (re.test(t)) return cat;
  }
  return undefined;
}

/**
 * Everyday product words outside the built-in categories. When a customer names one of these
 * and the shop has no such category, the search says so instead of reusing the earlier product.
 */
const OTHER_PRODUCTS: [RegExp, string][] = [
  [/\bbags?\b|\bhandbags?\b/, 'bag'], [/\bshoes?\b|\bsneakers?\b/, 'shoe'], [/\bsandals?\b/, 'sandal'], [/\bslippers?\b/, 'slipper'],
  [/\bbelts?\b/, 'belt'], [/\bwallets?\b/, 'wallet'], [/\bsweaters?\b|\bjumpers?\b/, 'sweater'], [/\bsweatshirts?\b/, 'sweatshirt'],
  [/\bhoodies?\b/, 'hoodie'], [/\bcoats?\b/, 'coat'], [/\bblazers?\b/, 'blazer'], [/\bdress(es)?\b/, 'dress'], [/\bskirts?\b/, 'skirt'],
  [/\bsocks?\b/, 'sock'], [/\bscarf\b|\bscarves\b/, 'scarf'], [/\bshawls?\b/, 'shawl'], [/\bdupattas?\b/, 'dupatta'],
  [/\blehengas?\b/, 'lehenga'], [/\bblouses?\b/, 'blouse'], [/\bcaps?\b/, 'cap'], [/\bhats?\b/, 'hat'], [/\bgloves?\b/, 'glove'],
  [/\bshorts\b/, 'shorts'], [/\b(pyjamas?|pajamas?)\b/, 'pyjama'], [/\bsherwanis?\b/, 'sherwani'], [/\bleggings?\b/, 'legging'],
];

/** "Denim" alone means jeans; with another product word ("denim jacket") it is the material. */
const DENIM = /\bdenims?\b/;

/** Longest material first, so "faux leather" wins over "leather"; owner-recorded materials included. */
function findMaterial(t: string, catalogue: string[] = []): string | undefined {
  const text = ` ${normaliseMaterialText(t)} `;
  const terms = [...new Set([...KNOWN_MATERIALS, ...catalogue])].filter((m) => m.length >= 3).sort((a, b) => b.length - a.length);
  return terms.find((m) => new RegExp(`\\b${escapeRe(m)}s?\\b`).test(text));
}

function findColour(t: string): string | undefined {
  const normalised = t.replace(/\bgray\b/g, 'grey');
  return KNOWN_COLOURS.find((c) => new RegExp(`\\b${c}\\b`).test(normalised));
}

function findSize(t: string): string | undefined {
  if (/\bfree[\s-]?size\b/.test(t)) return 'Free Size';
  const explicit = t.match(/\bsize\s+(xxl|xl|xs|s|m|l)\b/);
  if (explicit) return explicit[1]!.toUpperCase();
  const words: [RegExp, string][] = [
    [/\b(double extra large|2xl)\b/, 'XXL'],
    [/\bextra[\s-]?large\b/, 'XL'],
    [/\bextra[\s-]?small\b/, 'XS'],
    [/\blarge\b/, 'L'],
    [/\bmedium\b/, 'M'],
    [/\bsmall\b/, 'S'],
  ];
  for (const [re, size] of words) if (re.test(t)) return size;
  const bare = t.match(/\b(xxl|xl|xs)\b/);
  if (bare) return bare[1]!.toUpperCase();
  const inLetter = t.match(/\bin\s+(s|m|l)\b/);
  if (inLetter) return inLetter[1]!.toUpperCase();
  return undefined;
}

function findDiscountBps(t: string): number | undefined {
  const m = t.match(/(\d{1,2}(?:\.\d{1,2})?)\s*(?:%|percent|per cent)/);
  if (!m) return undefined;
  const bps = Math.round(Number.parseFloat(m[1]!) * 100);
  return bps >= 1 && bps <= 10_000 ? bps : undefined;
}

const USE_PATTERNS: [RegExp, string][] = [
  [/\b(wedding|marriage|shaadi|engagement)\b/, 'wedding'],
  [/\b(festival|festive|diwali|eid|puja|party|function)\b/, 'festive'],
  [/\b(winter|cold|warm|chilly)\b/, 'winter'],
  [/\b(formal|office|work|interview|meeting|professional)\b/, 'formal'],
  [/\b(casual|daily|everyday|college|outing)\b/, 'casual'],
];

function findUse(t: string): string | undefined {
  return USE_PATTERNS.find(([re]) => re.test(t))?.[1];
}

function findQuantity(t: string): number | undefined {
  // Remove percentages and explicit sizes so "10 percent" or "size l" are not read as quantities.
  const cleaned = t.replace(/\d+(?:\.\d+)?\s*(?:%|percent|per cent)/g, ' ').replace(/\bsize\s+\w+/g, ' ');
  const digit = cleaned.match(/\b(\d{1,2})\b/);
  if (digit) return Number.parseInt(digit[1]!, 10);
  const pair = cleaned.match(/\b(\w+)\s+pairs?\s+of\b/);
  if (pair && NUMBER_WORDS[pair[1]!]) return NUMBER_WORDS[pair[1]!];
  const word = cleaned.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|single|couple)\b/);
  if (word) return NUMBER_WORDS[word[1]!];
  return undefined;
}

const has = (t: string, re: RegExp) => re.test(t);

const CURRENCY = String.raw`(?:rs\.?|inr|rupees?)`;
const AMOUNT = String.raw`(\d{2,7}(?:\.\d{1,2})?)(?![\d.])(?!\s*(?:%|percent|per cent))`;
/** Budget phrasings, most specific first. Each captures the rupee amount in group 1. */
const BUDGET_PATTERNS: RegExp[] = [
  new RegExp(String.raw`\b(?:under|below|within|less than|cheaper than|lower than|up to|upto|not more than|no more than|not above|max of|maximum of|at most)\s+(?:${CURRENCY}\s*)?${AMOUNT}(?:\s*${CURRENCY})?`),
  new RegExp(String.raw`\bbudget\b(?:\s+(?:is|of|around|about|approx|approximately|roughly|only|just|my|the|max|maximum))*\s+(?:${CURRENCY}\s*)?${AMOUNT}(?:\s*${CURRENCY})?`),
  new RegExp(String.raw`(?:${CURRENCY}\s*)?${AMOUNT}\s*(?:${CURRENCY}\s*)?(?:max|maximum|or less|and below|at most|budget)\b`),
];

function findBudget(t: string): { paise: number; match: string } | undefined {
  for (const re of BUDGET_PATTERNS) {
    const m = t.match(re);
    if (!m) continue;
    const rupees = Number.parseFloat(m[1]!);
    if (!Number.isFinite(rupees) || rupees < 10 || rupees > 10_000_000) continue;
    return { paise: Math.round(rupees * 100), match: m[0] };
  }
  return undefined;
}

/** Lower-cases and normalises currency so "₹2,000", "Rs. 2000" and "2k" read the same. */
function normalise(raw: string): string {
  const t = raw
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/₹/g, ' rs ')
    .replace(/(\d),(?=\d)/g, '$1')
    .replace(/\b(\d+(?:\.\d+)?)\s*k\b/g, (_, n: string) => String(Math.round(Number.parseFloat(n) * 1000)))
    .replace(/[^a-z0-9%.' -]/g, ' ')
    .replace(/\.(?!\d)|(?<!\d)\./g, ' ') // keep only decimal points
    .replace(/\s+/g, ' ');
  return ` ${t.trim()} `;
}

/**
 * Classifies one customer message. Priority matters: a message can open with
 * "hi" or "thank you" and still be a purchase request, so product, budget and
 * order signals are always checked before greeting, gratitude or farewell.
 */
/** Categories and colours from the shop's own catalogue, so products the owner adds are understood too. */
export interface CatalogueTerms { categories: string[]; colours: string[]; /** Recorded material keys. */ materials?: string[] }

const GREETING = /^ (hi|hello|hey|namaste|namaskar|good (morning|afternoon|evening)|vanakkam)\b/;
/** Words that can follow a greeting without asking anything: "Hello there", "Hi SAM", "Namaste ji". */
const GREETING_FILLER = /\b(hi|hello|hey|there|sam|ji|sir|madam|everyone|all|again)\b/g;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function findCatalogueTerm(t: string, terms: string[] | undefined): string | undefined {
  // Longest first, so "night suit" wins over "suit"; plural s/es accepted.
  for (const term of [...(terms ?? [])].sort((a, b) => b.length - a.length)) {
    const base = term.toLowerCase().trim();
    if (base.length >= 3 && new RegExp(`\\b${escapeRe(base)}(s|es)?\\b`).test(t)) return base;
  }
  return undefined;
}

export function parseUtterance(raw: string, catalogue?: CatalogueTerms): ParsedUtterance {
  const t = normalise(raw);
  const budget = findBudget(t);
  // Budget phrases are removed before reading quantities or discount words,
  // so "cheaper than 2000" is a budget, not a discount request.
  const rest = budget ? t.replace(budget.match, ' ') : t;
  const category = findCategory(t) ?? findCatalogueTerm(t, catalogue?.categories)
    ?? OTHER_PRODUCTS.find(([re]) => re.test(t))?.[1] ?? (DENIM.test(t) ? 'jeans' : undefined);
  const denimIsTheProduct = category === 'jeans' && !/\bjeans?\b/.test(t) && DENIM.test(t);
  const foundMaterial = findMaterial(t, catalogue?.materials);
  const material = foundMaterial === 'denim' && denimIsTheProduct ? undefined : foundMaterial;
  const colour = findColour(t) ?? findCatalogueTerm(t, catalogue?.colours);
  const size = findSize(rest);
  const quantity = findQuantity(rest);
  const discountBps = findDiscountBps(rest);
  const maxBudgetPaise = budget?.paise;
  const use = findUse(rest);
  const mentionsBudget = !budget && has(t, /\b(my|the|this|our|a) budget\b|\bwithin budget\b|\baffordable\b/) ? true : undefined;
  const clearColour = has(t, /\bany colou?r\b|\bcolou?r (doesn't|does not|don't) matter\b/) || undefined;
  const clearSize = has(t, /\bany size\b|\bsize (doesn't|does not|don't) matter\b/) || undefined;
  const clearBudget = has(t, /\b(no|any|without a) budget\b|\bany price\b|\bprice (doesn't|does not|don't) matter\b/) || undefined;
  const clearMaterial = has(t, /\bany (material|fabric)\b|\b(material|fabric) (doesn't|does not|don't) matter\b/) || undefined;
  const base = { category, colour, size, material, quantity, discountBps, maxBudgetPaise, mentionsBudget, use, clearColour, clearSize, clearBudget, clearMaterial };
  const strip = (p: ParsedUtterance): ParsedUtterance =>
    Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) as unknown as ParsedUtterance;

  const mentionsProduct = !!(category || colour || size || material);
  const wantsToBuy = has(t, /\b(i want|i need|i'd like|i would like|i'll take|i will take|i'll have|give me|add|buy|purchase|pack)\b/);
  const isShopping = wantsToBuy || has(t, /\b(show me|looking for|look for|do you have|have you got|find|search|something|anything|options?)\b/);
  const productSignal = mentionsProduct || maxBudgetPaise !== undefined || !!mentionsBudget;

  if (has(rest, /\b(discount|concession|cheaper|best price|lower (the )?price|reduce (the )?price|less price|any offer)\b/)) {
    return strip({ intent: 'discount_request', ...base });
  }
  // Ending the conversation only counts when nothing else is being asked for.
  if (!productSignal && !wantsToBuy && has(t, /\b(good ?bye|bye|bye bye|see you|take care)\b/)) {
    return { intent: 'farewell' };
  }
  // "Show me other options", "anything else?", "other jackets": never a repeat of what was shown.
  const wantsMore = has(t, /\b(other|another|more|different)\s+(options?|ones?|choices?|products?|items?|designs?|styles?|models?|types?|varieties)\b|\b(something|anything) (else|different)\b|\bshow (me )?more\b|\bany others?\b|\bwhat else\b|\bothers\b/) ||
    (!!category && has(t, /\b(other|another|different)\b/));
  if (wantsMore && !(wantsToBuy && quantity !== undefined)) {
    return strip({ intent: 'more_options', ...base });
  }
  // Asking for advice ("recommend", "suggest", "something for a wedding") is a recommendation request.
  if (has(t, /\b(recommend|recommendations?|suggest|suggestions?)\b|\bwhat (do|would|should) (you|i) (buy|get|take|wear)\b|\bwhich (one )?(is |would be |should i )?(best|better)\b|\bbest (one|option|choice)\b|\bsomething (for|to wear|suitable|good|nice)\b/)) {
    return strip({ intent: 'recommendation', ...base });
  }
  if (maxBudgetPaise !== undefined && !(wantsToBuy && size)) {
    return strip({ intent: 'product_search', ...base });
  }
  if (wantsToBuy && (category || (quantity !== undefined && mentionsProduct) || (quantity !== undefined && has(t, /\b(want|need|take|add)\b/)))) {
    return strip({ intent: 'add_to_cart', ...base });
  }
  if (has(t, /\b(prepare|place|confirm|finali[sz]e|checkout|check out)\b.*\b(order|bill|purchase)\b/) ||
      has(t, /\b(make|generate) (the |my )?bill\b/) ||
      has(t, /\b(that's all|thats all|that is all|nothing else)\b/)) {
    return strip({ intent: 'prepare_order', ...base });
  }
  if (has(t, /\b(what|which) sizes?\b|\bsizes? (are )?(available|do you have)\b|\bavailable sizes\b|\bin which sizes?\b/)) {
    return strip({ intent: 'size_enquiry', ...base });
  }
  if (has(t, /\b(what|which) colou?rs?\b|\bcolou?rs? (are )?(available|do you have)\b|\bother colou?rs?\b/)) {
    return strip({ intent: 'colour_enquiry', ...base });
  }
  if (has(t, /\b(how much|price|cost|costs|rate|mrp)\b/)) {
    return strip({ intent: 'price_check', ...base });
  }
  if (size && has(t, /\b(available|in stock|stock|have|any|got)\b/)) {
    return strip({ intent: 'stock_check', ...base });
  }
  // "I want an XL", "XL please", "the black one in XL": a size for the product being discussed.
  if (size && !category) {
    return strip({ intent: 'size_request', ...base, wantsToBuy: wantsToBuy || undefined });
  }
  // "Any cotton ones?" narrows, and "any material is fine" widens, the product being discussed.
  const clearsSomething = !!(clearColour || clearSize || clearBudget || clearMaterial);
  if (category || material || mentionsBudget || clearsSomething || (colour && has(t, /\b(have|show|looking|available)\b/))) {
    return strip({ intent: 'product_search', ...base });
  }
  // "I want to buy something" names no product yet, but it is still a shopping request.
  // "Do you have a washroom?" names something we do not sell: not a product enquiry, so it
  // must not be answered from the previous product's context.
  if (isShopping && has(t, /\b(something|anything|items?|products?|clothes|clothing|dress(es)?|options?|stuff)\b/)) return strip({ intent: 'product_search', ...base });
  if (has(t, /\b(thank you|thanks|thank|thx)\b/)) return { intent: 'thanks' };
  // Only a bare greeting ("Hello", "Hi there") is answered with the welcome. "Hi, is the Cardivan
  // in stock?" asks something SAM cannot answer, so it goes to the shopkeeper like any unknown request.
  if (has(t, GREETING)) return t.replace(GREETING, ' ').replace(GREETING_FILLER, ' ').trim() ? { intent: 'unknown' } : { intent: 'greeting' };
  return { intent: 'unknown' };
}

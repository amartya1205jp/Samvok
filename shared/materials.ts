/**
 * Product material, as recorded by the owner. A material is optional: when it is not
 * recorded it is null, and nothing ever guesses one from the product name.
 *
 * Two forms are kept: the owner's own wording for display ("Genuine leather", "100% Cotton")
 * and a normalised key used for matching ("leather", "cotton").
 */

/** Materials customers commonly ask for. Owners may record others; those match by their own key. */
export const KNOWN_MATERIALS = [
  'cotton', 'silk', 'linen', 'wool', 'leather', 'faux leather', 'denim', 'polyester', 'rayon',
  'georgette', 'chiffon', 'velvet', 'nylon', 'suede',
] as const;

export const MATERIAL_MAX_LENGTH = 40;

/** Different words for the same material. Faux leather is not leather, so it keeps its own key. */
const SYNONYMS: [RegExp, string][] = [
  [/\b(?:faux|vegan|pu|artificial|synthetic|imitation)\s+leather\b|\bleatherette\b|\brexine\b/g, 'faux leather'],
  [/\bwoo?ll?en\b/g, 'wool'],
];

/** Words that describe quality, not the material itself: "pure silk" is silk. */
const QUALIFIERS = /\b(?:100\s*%|100 percent|pure|genuine|real|original|authentic|premium)(?=\s|$)/g;

/** Applies synonyms and drops quality words. Works on a single material or on a whole sentence. */
export function normaliseMaterialText(text: string): string {
  let t = ` ${text.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9%' ]+/g, ' ')} `;
  for (const [re, to] of SYNONYMS) t = t.replace(re, to);
  return t.replace(QUALIFIERS, ' ').replace(/%/g, ' ').replace(/\s+/g, ' ').trim();
}

/** The owner's wording, tidied for display. Empty means "not recorded". */
export function materialDisplay(raw: string | null | undefined): string | null {
  const d = raw?.trim().replace(/\s+/g, ' ');
  return d ? d : null;
}

/** Normalised key for matching: "Genuine Leather" → "leather", "PU leather" → "faux leather". */
export function materialKey(raw: string | null | undefined): string | null {
  const display = materialDisplay(raw);
  if (!display) return null;
  const key = normaliseMaterialText(display);
  return /[a-z]/.test(key) ? key : null;
}

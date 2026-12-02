import type { Product } from '../../../shared/types';

/**
 * Deterministic product matching over real inventory rows. Every requirement the customer
 * stated is a hard filter: a product either meets all of them or it is not a match.
 * When nothing matches, alternatives are found by relaxing exactly one requirement at a
 * time, and each alternative says which requirement it relaxes.
 */

export interface Constraints {
  category?: string;
  colour?: string;
  size?: string;
  /** Normalised material key ("cotton"). Only a recorded material can satisfy it. */
  material?: string;
  maxPricePaise?: number;
}

/** A requirement that an alternative may relax. Category is never relaxed silently. */
export type Relaxed = 'budget' | 'size' | 'colour' | 'material';
export const RELAX_ORDER: Relaxed[] = ['budget', 'size', 'colour', 'material'];

/** One style: the variants (sizes) of one product line in one colour and material. */
export interface Style { key: string; category: string; colour: string; material: string | null; materialKey: string | null; variants: Product[] }

/** category|colour, plus |material when one is recorded (matches older "shown" keys for unrecorded material). */
export const styleKey = (p: Pick<Product, 'category' | 'colour' | 'materialKey'>) =>
  p.materialKey ? `${p.category}|${p.colour}|${p.materialKey}` : `${p.category}|${p.colour}`;

export function groupStyles(products: Product[]): Style[] {
  const map = new Map<string, Style>();
  for (const p of products) {
    const key = styleKey(p);
    if (!map.has(key)) map.set(key, { key, category: p.category, colour: p.colour, material: p.material, materialKey: p.materialKey, variants: [] });
    map.get(key)!.variants.push(p);
  }
  return [...map.values()];
}

export const minPrice = (s: Style) => Math.min(...s.variants.map((v) => v.pricePaise));
export const byPrice = (a: Style, b: Style) => minPrice(a) - minPrice(b) || a.key.localeCompare(b.key);

export const sameSize = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Active, in stock, and every stated requirement met (except `skip`, when relaxing one). */
export function satisfies(p: Product, c: Constraints, skip?: Relaxed): boolean {
  if (!p.active || p.stock <= 0) return false;
  if (c.category && p.category !== c.category) return false;
  if (skip !== 'colour' && c.colour && p.colour !== c.colour) return false;
  if (skip !== 'size' && c.size && !sameSize(p.size, c.size)) return false;
  if (skip !== 'material' && c.material && p.materialKey !== c.material) return false;
  if (skip !== 'budget' && c.maxPricePaise !== undefined && p.pricePaise > c.maxPricePaise) return false;
  return true;
}

export interface Alternative { relaxes: Relaxed; styles: Style[] }

export interface SearchResult {
  /** Styles meeting every requirement; each style holds only its matching variants. Cheapest first. */
  exact: Style[];
  /**
   * A material was asked for and these meet every other requirement, but no material is
   * recorded for them, so they cannot be confirmed either way.
   */
  materialUnrecorded: Style[];
  /** Real in-stock options that miss exactly one requirement, in RELAX_ORDER. Empty when there are exact matches. */
  alternatives: Alternative[];
}

export function requested(c: Constraints): Relaxed[] {
  return RELAX_ORDER.filter((r) => (r === 'budget' ? c.maxPricePaise !== undefined : !!c[r]));
}

/**
 * Matches `products` (normally the active catalogue) against the constraints.
 * `isExcluded` removes styles already shown ("show me another option").
 */
export function searchCatalogue(products: Product[], c: Constraints, opts: { isExcluded?: (s: Style) => boolean } = {}): SearchResult {
  const keep = (styles: Style[]) => (opts.isExcluded ? styles.filter((s) => !opts.isExcluded!(s)) : styles).sort(byPrice);
  const exact = keep(groupStyles(products.filter((p) => satisfies(p, c))));
  if (exact.length > 0) return { exact, materialUnrecorded: [], alternatives: [] };

  const materialUnrecorded = c.material
    ? keep(groupStyles(products.filter((p) => p.materialKey === null && satisfies(p, c, 'material'))))
    : [];
  const alternatives: Alternative[] = [];
  for (const relaxes of requested(c)) {
    let pool = products.filter((p) => satisfies(p, c, relaxes));
    // Unrecorded materials are reported separately: they are unknown, not "another material".
    if (relaxes === 'material') pool = pool.filter((p) => p.materialKey !== null);
    let styles = keep(groupStyles(pool));
    // Over budget: only the cheapest, clearly labelled with its real price.
    if (relaxes === 'budget') styles = styles.slice(0, 1);
    if (styles.length > 0) alternatives.push({ relaxes, styles });
  }
  return { exact, materialUnrecorded, alternatives };
}

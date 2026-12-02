import type { Db } from '../db/connection';
import type { LanguageCode } from '../../../shared/types';
import { listProducts } from '../services/inventory';
import { limitKeyterms } from '../voice/sarvamProvider';

/**
 * Store vocabulary derived from the live products table. It feeds two things:
 * Sarvam keyterm prompting (to bias recognition toward words this store sells)
 * and the transcript normaliser (to recognise near-misses of those words).
 */
export interface CatalogueVocabulary {
  /** Category words, singular and plural (shirt, shirts, jacket, jackets…). */
  categories: Map<string, string>;
  colours: Set<string>;
  sizes: Set<string>;
  /** Descriptive words from product names (leather, cotton, silk, biker…). */
  nameWords: Set<string>;
  /** Recorded materials: normalised key → the owner's wording ("leather" → "Genuine leather"). */
  materials: Map<string, string>;
  productNames: string[];
}

const CATEGORY_FORMS: Record<string, string[]> = {
  shirt: ['shirt', 'shirts'], trousers: ['trouser', 'trousers', 'pants'], jeans: ['jeans', 'denims'],
  kurta: ['kurta', 'kurtas'], kurti: ['kurti', 'kurtis'], saree: ['saree', 'sarees', 'sari', 'saris'],
  't-shirt': ['t-shirt', 't-shirts', 'tshirt', 'tshirts'], jacket: ['jacket', 'jackets'],
};

/** Words in product names that are not descriptive (articles, generic nouns). */
const NAME_STOPWORDS = new Set(['the', 'and', 'with', 'for', 'of', 'a', 'an']);

export function catalogueVocabulary(db: Db): CatalogueVocabulary {
  const products = listProducts(db); // active products only
  const categories = new Map<string, string>();
  const colours = new Set<string>();
  const sizes = new Set<string>();
  const nameWords = new Set<string>();
  const materials = new Map<string, string>();
  const productNames = new Set<string>();
  for (const p of products) {
    for (const form of CATEGORY_FORMS[p.category] ?? [p.category, `${p.category}s`]) categories.set(form, p.category);
    colours.add(p.colour);
    sizes.add(p.size);
    productNames.add(p.name);
    if (p.materialKey && !materials.has(p.materialKey)) materials.set(p.materialKey, p.material ?? p.materialKey);
    for (const w of p.name.toLowerCase().split(/[^a-z-]+/)) {
      if (w.length >= 3 && !NAME_STOPWORDS.has(w) && !colours.has(w) && !categories.has(w)) nameWords.add(w);
    }
  }
  // Colours may have been added after some name words were collected.
  for (const c of colours) nameWords.delete(c);
  return { categories, colours, sizes, nameWords, materials, productNames: [...productNames] };
}

/**
 * Keyterms for Sarvam Saaras v4, most useful first, then cut to the documented
 * limits (50 terms, 64 characters each). Single-letter sizes are left out because
 * they bias recognition of ordinary words. The catalogue has no brand field, so
 * no brands are sent.
 */
export function catalogueKeyterms(db: Db, language: LanguageCode | null): string[] {
  const v = catalogueVocabulary(db);
  const products = listProducts(db);
  const categoryWords = [...new Set([...v.categories.entries()].filter(([form, cat]) => form === cat || form === `${cat}s`).map(([form]) => form))];
  const sizes = [...v.sizes].filter((s) => s.length >= 2).flatMap((s) => [s, `${s} size`, `size ${s}`]);
  const localised = language && language !== 'en-IN'
    ? [...new Set(products.map((p) => p.names[language]).filter((n): n is string => !!n))]
    : [];
  return limitKeyterms([
    ...categoryWords,
    ...[...v.materials.keys()],
    ...sizes,
    ...[...v.nameWords],
    ...[...v.colours],
    ...v.productNames,
    ...localised,
  ]);
}

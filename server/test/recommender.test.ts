import { beforeEach, describe, expect, it } from 'vitest';
import { type Db } from '../src/db/connection';
import { openTestDatabase } from './fixtures/demoStore';
import { recommend, usesFor, WEIGHTS, type Recommendation } from '../src/conversation/recommender';
import { listProducts } from '../src/services/inventory';

let db: Db;
beforeEach(() => { db = openTestDatabase(); });

const setStock = (sku: string, n: number) => db.prepare('UPDATE products SET stock = ? WHERE sku = ?').run(n, sku);
const names = (recs: Recommendation[]) => recs.map((r) => r.name);

// Seed: Black jacket ₹1,899 (M3 L4 XL2), Brown jacket ₹1,999 (M2 L3 XL0), Tan biker ₹3,499 (M1 L2 XL1).

describe('recommender: filters', () => {
  it('only returns the requested category', () => {
    const { recommendations } = recommend(db, { category: 'jacket' });
    expect(names(recommendations)).toHaveLength(3);
    expect(recommendations.every((r) => r.category === 'jacket')).toBe(true);
  });

  it('includes a product priced exactly at the budget and excludes one paisa above', () => {
    expect(names(recommend(db, { category: 'jacket', maxPricePaise: 189_900 }).recommendations)).toEqual(['Black Leather Jacket']);
    const under = recommend(db, { category: 'jacket', maxPricePaise: 189_899 });
    expect(under.recommendations).toEqual([]);
    expect(under.noMatch).toMatchObject({ reason: 'over_budget', cheapestPaise: 189_900, budgetPaise: 189_899 });
  });

  it('shows only in-stock sizes within budget', () => {
    const [brown] = recommend(db, { category: 'jacket', colour: 'brown', maxPricePaise: 200_000 }).recommendations;
    expect(brown!.sizesInStock).toEqual(['M', 'L']); // XL has 0 stock
    expect(brown!.variants.every((v) => v.stock > 0 && v.pricePaise <= 200_000)).toBe(true);
  });

  it('never returns out-of-stock or inactive products', () => {
    setStock('JCKT-BLA-M', 0); setStock('JCKT-BLA-L', 0); setStock('JCKT-BLA-XL', 0);
    db.prepare("UPDATE products SET active = 0 WHERE sku LIKE 'JCKT-BRO-%'").run();
    const { recommendations } = recommend(db, { category: 'jacket' });
    expect(names(recommendations)).toEqual(['Tan Biker Leather Jacket']);
  });

  it('only recommends products that exist, with the stored price and stock', () => {
    const all = new Map(listProducts(db).map((p) => [p.id, p]));
    const { recommendations } = recommend(db, { maxPricePaise: 200_000 }, { limit: 50 });
    expect(recommendations.length).toBeGreaterThan(5);
    for (const r of recommendations) for (const v of r.variants) {
      const real = all.get(v.id)!;
      expect(real).toBeDefined();
      expect(v.pricePaise).toBe(real.pricePaise);
      expect(v.stock).toBe(real.stock);
      expect(v.stock).toBeGreaterThan(0);
      expect(v.pricePaise).toBeLessThanOrEqual(200_000);
    }
  });

  it('with an intended use and no category, only returns suitable products', () => {
    const wedding = recommend(db, { use: 'wedding' }, { limit: 50 }).recommendations;
    expect(new Set(wedding.map((r) => r.category))).toEqual(new Set(['saree', 'kurta']));
    const winter = recommend(db, { use: 'winter' }, { limit: 50 }).recommendations;
    expect(new Set(winter.map((r) => r.category))).toEqual(new Set(['jacket']));
  });

  it('derives uses from category and name', () => {
    expect(usesFor({ category: 'shirt', name: 'White Formal Shirt' })).toEqual(['formal']);
    expect(usesFor({ category: 'shirt', name: 'Blue Cotton Shirt' })).toEqual(['formal', 'casual']);
    expect(usesFor({ category: 'saree', name: 'Red Silk Saree' })).toEqual(['wedding', 'festive']);
  });
});

describe('recommender: ranking and explanations', () => {
  it('colour and size are requirements: a different colour is never a recommendation', () => {
    const { recommendations } = recommend(db, { category: 'jacket', maxPricePaise: 200_000, colour: 'brown', size: 'L' });
    expect(names(recommendations)).toEqual(['Brown Leather Jacket']);
    expect(recommendations[0]!.sizesInStock).toEqual(['L']);
  });

  it('ranks deeper stock higher when preferences tie, then cheaper first', () => {
    // No budget: black (9 units) outranks tan (4 units) on stock alone.
    const { recommendations } = recommend(db, { category: 'jacket' });
    expect(names(recommendations)).toEqual(['Black Leather Jacket', 'Brown Leather Jacket', 'Tan Biker Leather Jacket']);
    expect(recommendations[0]!.score).toBeGreaterThan(recommendations[2]!.score);
    // Black (9) and brown (5) fall in the same stock band: equal score, so the cheaper one is first.
    expect(recommendations[0]!.score).toBe(recommendations[1]!.score);
    expect(recommendations[0]!.fromPricePaise).toBeLessThan(recommendations[1]!.fromPricePaise);
  });

  it('scores are explainable: points sum to the normalised score and weights are never exceeded', () => {
    const prefs = { category: 'jacket', maxPricePaise: 200_000, colour: 'black', size: 'M', use: 'winter' as const };
    for (const r of recommend(db, prefs).recommendations) {
      const earned = r.reasons.reduce((n, x) => n + x.points, 0);
      const possible = r.reasons.reduce((n, x) => n + x.max, 0);
      expect(possible).toBe(WEIGHTS.category + WEIGHTS.budget + WEIGHTS.colour + WEIGHTS.size + WEIGHTS.use + WEIGHTS.stock);
      expect(r.score).toBe(Math.round((100 * earned) / possible));
      expect(r.reasons.every((x) => x.points <= x.max)).toBe(true);
    }
  });

  it('gives every recommendation a non-empty explanation built from real values', () => {
    const [top] = recommend(db, { category: 'jacket', maxPricePaise: 200_000, colour: 'black', size: 'L' }).recommendations;
    expect(top!.explanation).toBe(
      'matches the jackets you asked for, ₹1,899 is within your ₹2,000 budget, comes in your preferred colour, black, size L is in stock, 4 in stock',
    );
  });

  it('an unmet requirement is never a recommendation; alternatives say which requirement they miss', () => {
    // Brown XL has 0 stock.
    const r = recommend(db, { category: 'jacket', colour: 'brown', size: 'XL', maxPricePaise: 200_000 });
    expect(r.recommendations).toEqual([]);
    expect(r.noMatch).toMatchObject({ reason: 'no_exact_match' });
    const brown = r.alternatives.find((a) => a.colour === 'brown')!;
    expect(brown.explanation).toContain('size XL is not in stock (available: M, L)');
    const black = r.alternatives.find((a) => a.colour === 'black')!;
    expect(black.explanation).toContain('is black, not brown');
    expect(black.explanation).toContain('size XL is in stock');
    for (const a of r.alternatives) expect(a.reasons.some((x) => x.points === 0 && x.criterion !== 'stock')).toBe(true);
  });

  it('explains in Hindi and Tamil from hand-written templates', async () => {
    const { explain } = await import('../src/conversation/recommender');
    const [top] = recommend(db, { category: 'jacket', maxPricePaise: 200_000 }).recommendations;
    expect(explain(top!, 'hi-IN')).toContain('₹1,899 आपके ₹2,000 के बजट में है');
    expect(explain(top!, 'ta-IN')).toContain('₹1,899 உங்கள் ₹2,000 பட்ஜெட்டுக்குள் உள்ளது');
  });

  it('respects the result limit and reports the total matches', () => {
    const r = recommend(db, { category: 'jacket' }, { limit: 2 });
    expect(r.recommendations).toHaveLength(2);
    expect(r.totalMatches).toBe(3);
  });
});

describe('recommender: missing preferences', () => {
  it('works with no preferences: ranked by stock, no category/budget reasons', () => {
    const { recommendations } = recommend(db, {}, { limit: 3 });
    expect(recommendations).toHaveLength(3);
    for (const r of recommendations) expect(r.reasons.map((x) => x.criterion)).toEqual(['stock']);
    const scores = recommendations.map((r) => r.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it('does not penalise unspecified preferences', () => {
    const [onlyCategory] = recommend(db, { category: 'saree' }).recommendations;
    expect(onlyCategory!.reasons.map((x) => x.criterion)).toEqual(['category', 'stock']);
    expect(onlyCategory!.score).toBe(88); // category 30 + stock 5 (3 units) of 30 + 10
  });
});

describe('recommender: nothing suitable', () => {
  it('category out of stock → says so and suggests real in-stock products from other categories', () => {
    db.prepare("UPDATE products SET stock = 0 WHERE category = 'jacket'").run();
    const r = recommend(db, { category: 'jacket', maxPricePaise: 200_000, use: 'winter' });
    expect(r.recommendations).toEqual([]);
    expect(r.noMatch).toMatchObject({ reason: 'category_out_of_stock', category: 'jacket' });
    expect(r.alternatives.length).toBeGreaterThan(0);
    expect(r.alternatives.every((a) => a.category !== 'jacket' && a.stock > 0 && a.fromPricePaise <= 200_000)).toBe(true);
    // Nothing else suits winter, so the alternatives are honest about it.
    expect(r.alternatives.every((a) => a.explanation.includes('is not typically for winter wear'))).toBe(true);
  });

  it('over budget → reports the cheapest real price and offers only that one, labelled over budget', () => {
    const r = recommend(db, { category: 'jacket', maxPricePaise: 100_000 });
    expect(r.noMatch).toMatchObject({ reason: 'over_budget', cheapestPaise: 189_900 });
    expect(names(r.alternatives)).toEqual(['Black Leather Jacket']);
    expect(r.alternatives[0]!.explanation).toContain('₹1,899 is above your ₹1,000 budget');
  });

  it('nothing in stock anywhere → no alternatives, nothing invented', () => {
    db.prepare('UPDATE products SET stock = 0').run();
    const r = recommend(db, { category: 'jacket' });
    expect(r).toMatchObject({ recommendations: [], alternatives: [], noMatch: { reason: 'nothing_in_stock' } });
  });

  it('unknown category → treated as out of stock, not invented', () => {
    const r = recommend(db, { category: 'umbrella' });
    expect(r.noMatch).toMatchObject({ reason: 'category_out_of_stock', category: 'umbrella' });
    expect(r.alternatives.length).toBeGreaterThan(0);
  });

  it('an unavailable size is not a match: the product is offered as an alternative, flagged', () => {
    const r = recommend(db, { category: 'jeans', size: 'XL' }); // jeans XL has 0 stock
    expect(r.recommendations).toEqual([]);
    expect(r.noMatch).toMatchObject({ reason: 'size_unavailable' });
    expect(r.alternatives[0]!.explanation).toContain('size XL is not in stock (available: M, L)');
  });
});

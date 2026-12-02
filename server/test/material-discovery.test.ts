import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ConversationMessage, ConversationSnapshot, Product } from '../../shared/types';
import { materialKey } from '../../shared/materials';
import { openDatabase } from '../src/db/connection';
import { LATEST_VERSION, MIGRATIONS } from '../src/db/migrations';
import { parseUtterance } from '../src/conversation/intent';
import { recommend } from '../src/conversation/recommender';
import { searchCatalogue } from '../src/conversation/search';
import { createProduct, listProducts, updateProduct } from '../src/services/inventory';
import { completeSetup, makeTestApp } from './helpers';

/**
 * Product discovery with hard requirements (budget, colour, size, material) and structured,
 * optional material. A purpose-built catalogue, set up through the public setup API:
 *
 *   jacket black XL  ₹2,800  3 in stock  Genuine leather
 *   jacket black L   ₹2,800  0 in stock  Genuine leather   (out of stock)
 *   jacket black XXL ₹2,900  1 in stock  Genuine leather
 *   jacket black XL  ₹1,500  4 in stock  Cotton
 *   jacket brown XL  ₹3,500  2 in stock  Suede
 *   jacket navy  XL  ₹2,000  5 in stock  (material not recorded)
 *   shirt  blue  M   ₹900    6 in stock  Cotton
 *   shirt  blue  M   ₹1,400  2 in stock  Linen             (same colour and size, another material)
 *   shirt  white M   ₹700    5 in stock  (material not recorded)
 *   saree  red   Free Size ₹3,000 1 in stock  (named "Red Silk Saree", material not recorded)
 */
const CATALOGUE = [
  { name: 'Black Leather Jacket', category: 'jacket', colour: 'black', size: 'XL', material: 'Genuine leather', pricePaise: 280_000, stock: 3 },
  { name: 'Black Leather Jacket', category: 'jacket', colour: 'black', size: 'L', material: 'Genuine leather', pricePaise: 280_000, stock: 0 },
  { name: 'Black Leather Jacket', category: 'jacket', colour: 'black', size: 'XXL', material: 'Genuine leather', pricePaise: 290_000, stock: 1 },
  { name: 'Black Cotton Jacket', category: 'jacket', colour: 'black', size: 'XL', material: 'Cotton', pricePaise: 150_000, stock: 4 },
  { name: 'Brown Suede Jacket', category: 'jacket', colour: 'brown', size: 'XL', material: 'Suede', pricePaise: 350_000, stock: 2 },
  { name: 'Navy Jacket', category: 'jacket', colour: 'navy', size: 'XL', pricePaise: 200_000, stock: 5 },
  { name: 'Blue Cotton Shirt', category: 'shirt', colour: 'blue', size: 'M', material: 'Cotton', pricePaise: 90_000, stock: 6 },
  { name: 'Blue Linen Shirt', category: 'shirt', colour: 'blue', size: 'M', material: 'Linen', pricePaise: 140_000, stock: 2 },
  { name: 'White Shirt', category: 'shirt', colour: 'white', size: 'M', pricePaise: 70_000, stock: 5 },
  { name: 'Red Silk Saree', category: 'saree', colour: 'red', size: 'Free Size', pricePaise: 300_000, stock: 1 },
];

type T = ReturnType<typeof makeTestApp>;

async function shop(products: Record<string, unknown>[] = CATALOGUE) {
  const t = makeTestApp({ empty: true });
  const { owner } = await completeSetup(t.agent, { defaultCustomerLanguage: 'en-IN', shopkeeperLanguage: 'en-IN', products });
  return { t, owner };
}

async function chat(t: T) {
  const res = await t.agent.post('/api/conversation/sessions').send({ customerLanguage: 'en-IN' }).expect(201);
  const sessionId = res.body.snapshot.session.id as string;
  const headers = { 'x-session-id': sessionId, 'x-customer-token': res.body.customerToken as string };
  return async (text: string) => {
    const r = await t.agent.post('/api/conversation/turn').set(headers).send({ sessionId, speaker: 'customer', text, language: 'en-IN' }).expect(200);
    const snapshot = r.body.snapshot as ConversationSnapshot;
    const reply = snapshot.messages.at(-1) as ConversationMessage;
    return { text: reply.forCustomer!.text!, products: reply.products, focus: snapshot.session.focus, intent: (snapshot.messages.at(-2) as ConversationMessage).intent };
  };
}

/** Every product card in a reply is a real, active, in-stock row with its stored price. */
function expectReal(t: T, products: Product[]) {
  const real = new Map(listProducts(t.db, { includeInactive: true }).map((p) => [p.id, p]));
  for (const p of products) {
    expect(real.get(p.id)).toMatchObject({ pricePaise: p.pricePaise, stock: p.stock, material: p.material });
  }
}

describe('material: normalised for matching, shown as the owner wrote it', () => {
  it.each([
    ['Cotton', 'cotton'], ['100% Cotton', 'cotton'], ['Pure Silk', 'silk'], ['Genuine leather', 'leather'], ['  real   Leather ', 'leather'],
    ['PU leather', 'faux leather'], ['Vegan Leather', 'faux leather'], ['Woollen', 'wool'], ['Cotton-blend', 'cotton blend'], ['Chanderi silk', 'chanderi silk'],
  ])('%s → %s', (raw, key) => {
    expect(materialKey(raw)).toBe(key);
  });

  it('empty means not recorded; a value with no letters is rejected by the service', () => {
    expect(materialKey('')).toBeNull();
    expect(materialKey(null)).toBeNull();
    expect(materialKey('100%')).toBeNull();
    const db = openDatabase(':memory:');
    expect(() => createProduct(db, { name: 'X', category: 'shirt', colour: 'red', size: 'M', material: '100%', pricePaise: 100, stock: 1 }, 't')).toThrow(/Enter a material/);
  });

  it('keeps the display wording and the matching key, and never fills one in from the name', () => {
    const db = openDatabase(':memory:');
    const leather = createProduct(db, { name: 'Black Leather Jacket', category: 'jacket', colour: 'black', size: 'M', material: ' Genuine  leather ', pricePaise: 100, stock: 1 }, 't');
    expect(leather).toMatchObject({ material: 'Genuine leather', materialKey: 'leather' });
    const unknown = createProduct(db, { name: 'Red Silk Saree', category: 'saree', colour: 'red', size: 'Free Size', pricePaise: 100, stock: 1 }, 't');
    expect(unknown).toMatchObject({ material: null, materialKey: null });
  });
});

describe('parser: material, the denim exception and clearing', () => {
  it.each([
    ['Do you have cotton shirts below ₹1,000?', { category: 'shirt', material: 'cotton', maxBudgetPaise: 100_000 }],
    ['Any brown leather bags?', { category: 'bag', colour: 'brown', material: 'leather' }],
    ['Show me a black leather jacket under ₹3,000 in XL.', { category: 'jacket', colour: 'black', material: 'leather', size: 'XL', maxBudgetPaise: 300_000 }],
    ['Do you have denim jackets?', { category: 'jacket', material: 'denim' }],
    ['Do you have denims?', { category: 'jeans' }],
    ['Any faux leather jackets?', { category: 'jacket', material: 'faux leather' }],
    ['I want a woollen shawl', { category: 'shawl', material: 'wool' }],
  ])('%s', (text, expected) => {
    expect(parseUtterance(text)).toMatchObject(expected);
  });

  it('"denim" as the product is not also a material requirement', () => {
    expect(parseUtterance('Do you have denims?').material).toBeUndefined();
  });

  it('owner-recorded materials are understood, longest first', () => {
    expect(parseUtterance('Any chanderi silk sarees?', { categories: [], colours: [], materials: ['chanderi silk'] }).material).toBe('chanderi silk');
  });

  it('"any material" clears it and counts as a search; "any cotton ones?" narrows one', () => {
    expect(parseUtterance('Any material is fine')).toMatchObject({ intent: 'product_search', clearMaterial: true });
    expect(parseUtterance('Any cotton ones?')).toMatchObject({ intent: 'product_search', material: 'cotton' });
  });
});

describe('search: hard filters, and alternatives that relax exactly one requirement', () => {
  let t: T;
  beforeEach(async () => { ({ t } = await shop()); });

  it('a match meets every requirement; one met attribute never compensates for another', () => {
    const products = listProducts(t.db);
    const r = searchCatalogue(products, { category: 'jacket', colour: 'black', material: 'leather', size: 'XL', maxPricePaise: 300_000 });
    expect(r.exact).toHaveLength(1);
    expect(r.exact[0]!.variants.map((v) => [v.colour, v.materialKey, v.size, v.pricePaise])).toEqual([['black', 'leather', 'XL', 280_000]]);
    expect(r.alternatives).toEqual([]);
  });

  it('each alternative names the single requirement it relaxes; budget gives only the cheapest', () => {
    const r = searchCatalogue(listProducts(t.db), { category: 'jacket', colour: 'brown', material: 'leather', size: 'XL', maxPricePaise: 400_000 });
    expect(r.exact).toEqual([]);
    expect(r.alternatives.map((a) => a.relaxes)).toEqual(['colour', 'material']);
    const colour = r.alternatives.find((a) => a.relaxes === 'colour')!;
    expect(colour.styles.flatMap((s) => s.variants).every((v) => v.materialKey === 'leather' && v.size === 'XL' && v.pricePaise <= 400_000)).toBe(true);
    const budget = searchCatalogue(listProducts(t.db), { category: 'jacket', colour: 'black', maxPricePaise: 100_000 }).alternatives;
    expect(budget).toHaveLength(1);
    expect(budget[0]!.styles.map((s) => s.variants[0]!.pricePaise)).toEqual([150_000]);
  });

  it('a product with no recorded material is reported as unknown, never as a match', () => {
    const r = searchCatalogue(listProducts(t.db), { category: 'jacket', colour: 'navy', material: 'leather' });
    expect(r.exact).toEqual([]);
    expect(r.materialUnrecorded.map((s) => s.variants[0]!.name)).toEqual(['Navy Jacket']);
  });

  it('the recommender treats the same requirements as hard and never scores a violation highly', () => {
    const ok = recommend(t.db, { category: 'jacket', colour: 'black', size: 'XL', maxPricePaise: 300_000 });
    expect(ok.recommendations.map((r) => r.materialKey).sort()).toEqual(['cotton', 'leather']);
    for (const r of ok.recommendations) expect(r.variants.every((v) => v.size === 'XL' && v.colour === 'black' && v.pricePaise <= 300_000)).toBe(true);
    // Only the material is missing (blue shirts exist in cotton and linen, none in silk).
    const none = recommend(t.db, { category: 'shirt', colour: 'blue', material: 'silk' });
    expect(none.recommendations).toEqual([]);
    expect(none.noMatch).toMatchObject({ reason: 'material_unavailable' });
    expect(none.alternatives.map((a) => a.explanation)).toEqual([
      'matches the shirts you asked for, comes in your preferred colour, blue, is Cotton, not silk, 6 in stock',
      'matches the shirts you asked for, comes in your preferred colour, blue, is Linen, not silk, 2 in stock',
    ]);
    // An alternative never outscores a real match for the same kind of request.
    const match = recommend(t.db, { category: 'shirt', colour: 'blue', material: 'cotton' }).recommendations[0]!;
    expect(Math.max(...none.alternatives.map((a) => a.score))).toBeLessThan(match.score);
  });
});

describe('customer conversations: hard requirements (end to end)', () => {
  let t: T;
  beforeEach(async () => { ({ t } = await shop()); });

  it('1. black jacket under ₹3,000 in XL: only black XL jackets within ₹3,000', async () => {
    const say = await chat(t);
    const { text, products } = await say('Do you have a black jacket under ₹3,000 in XL?');
    expect(text).toBe('I found 2 jackets within your ₹3,000 budget: Black Cotton Jacket – ₹1,500 (XL); Black Leather Jacket – ₹2,800 (XL). Which one would you like?');
    expect(products.length).toBeGreaterThan(0);
    expect(products.every((p) => p.colour === 'black' && p.size === 'XL' && p.pricePaise <= 300_000 && p.stock > 0)).toBe(true);
    expectReal(t, products);
    const leather = await say('Show me a black leather jacket under ₹3,000 in XL.');
    expect(leather.text).toBe('I found one option within your ₹3,000 budget: Black Leather Jacket – ₹2,800 (XL). Which one would you like?');
    expect(leather.products.map((p) => [p.materialKey, p.size])).toEqual([['leather', 'XL']]);
  });

  it('2. only XXL exists for an XL request: no false match, the XXL is labelled as another size', async () => {
    const only = await shop([{ name: 'Black Jacket', category: 'jacket', colour: 'black', size: 'XXL', pricePaise: 250_000, stock: 3 }]);
    const say = await chat(only.t);
    const { text, products } = await say('Do you have a black jacket under ₹3,000 in XL?');
    expect(text).toBe(
      'Sorry, we have no jackets (black, size XL, up to ₹3,000) in stock right now. ' +
      'Size XL is not available; these are in stock in other sizes: Black Jacket – ₹2,500 (XXL). Would you like one of these, or shall I look for something else?',
    );
    expect(text).not.toMatch(/I found/);
    expect(products.every((p) => p.size === 'XXL')).toBe(true);
  });

  it('3. the requested size is out of stock: says so and lists the sizes in stock', async () => {
    const say = await chat(t);
    const { text } = await say('Do you have a black leather jacket in size L?');
    expect(text).toBe('Sorry, the Black Leather Jacket in size L is out of stock. Available sizes: XL, XXL.');
  });

  it('4. a colour we do not have: no different-colour match, and asks about other colours', async () => {
    const say = await chat(t);
    const { text } = await say('Show me green jackets');
    expect(text).toMatch(/^Sorry, we have no jackets \(green\) in stock right now\. Not in green, but in another colour: /);
    expect(text).toMatch(/Would you like one of these, or shall I look for something else\?$/);
    expect(text).not.toMatch(/I found|We have these options/);
  });

  it('5. a recorded material: only that material', async () => {
    const say = await chat(t);
    const { text, products } = await say('Do you have cotton shirts?');
    expect(text).toBe('Yes, we have the Blue Cotton Shirt at ₹900. Sizes in stock: M.');
    expect(products.every((p) => p.materialKey === 'cotton')).toBe(true);
    const jackets = await say('Show me cotton jackets');
    expect(jackets.text).toBe('Yes, we have the Black Cotton Jacket at ₹1,500. Sizes in stock: XL.');
  });

  it('6. a material that is not recorded: no guessed match, and says it is not recorded', async () => {
    const say = await chat(t);
    const linen = await say('Do you have white linen shirts?');
    expect(linen.text).toBe(
      'Sorry, we have no shirts (white, linen) in stock right now. These match the rest of your request, but their material is not recorded, ' +
      'so I cannot confirm they are linen: White Shirt – ₹700 (M). The shopkeeper can check for you. ' +
      'Not in white, but in another colour: Blue Linen Shirt – ₹1,400 (M). Would you like one of these, or shall I look for something else?',
    );
    // "Red Silk Saree" says silk in its name, but no material was recorded: it is never a silk match.
    const silk = await say('Do you have silk sarees?');
    expect(silk.text).toMatch(/^Sorry, we have no sarees \(silk\) in stock right now\. These match the rest of your request, but their material is not recorded/);
  });

  it('7. above the budget is never presented as a match', async () => {
    const say = await chat(t);
    // Only the budget is unmet here.
    const { text, products } = await say('Do you have a brown suede jacket in XL under ₹3,000?');
    expect(text).toBe('Sorry, we have no jackets (brown, suede, size XL) in stock within ₹3,000. The cheapest one is above your budget: Brown Suede Jacket – ₹3,500 (XL). Would you like it, or a different budget?');
    expect(products.map((p) => p.pricePaise)).toEqual([350_000]);
    // With other requirements unmet too, the over-budget product is still only offered with that label.
    const suede = await say('Any colour, show me suede jackets under ₹3,000');
    expect(suede.text).toMatch(/^Sorry, we have no jackets \(suede, size XL, up to ₹3,000\) in stock right now\./);
    expect(suede.text).toContain('The closest one is above your ₹3,000 budget: Brown Suede Jacket – ₹3,500 (XL).');
    expect(suede.text).not.toMatch(/I found|We have these options/);
  });

  it('8. no exact match: every alternative is labelled with the requirement it misses', async () => {
    const say = await chat(t);
    const { text } = await say('Do you have a brown leather jacket in XL under ₹4,000?');
    expect(text).toBe(
      'Sorry, we have no jackets (brown, leather, size XL, up to ₹4,000) in stock right now. ' +
      'Not in brown, but in another colour: Black Leather Jacket – ₹2,800 (XL). ' +
      'Not in leather, but in another material: Brown Suede Jacket [Suede] – ₹3,500 (XL). ' +
      'Would you like one of these, or shall I look for something else?',
    );
  });

  it('9. a new size in a follow-up replaces the old one', async () => {
    const say = await chat(t);
    await say('Show me black jackets in XL');
    const xxl = await say('What about XXL?');
    expect(xxl.focus.size).toBe('XXL');
    expect(xxl.text).toBe('Size XXL is available in: Black Leather Jacket – ₹2,900 (1 in stock). Not available in size XXL: Black Cotton Jacket (in stock: XL). Which one would you like?');
  });

  it('10. clearing a preference removes it', async () => {
    const say = await chat(t);
    const cheap = await say('Show me black jackets under ₹2,000');
    expect(cheap.text).toMatch(/^I found one option within your ₹2,000 budget: Black Cotton Jacket/);
    const noBudget = await say('No budget, show me black jackets');
    expect(noBudget.focus.maxPricePaise).toBeUndefined();
    expect(noBudget.text).toBe('We have these options: Black Cotton Jacket (₹1,500), Black Leather Jacket (₹2,800–₹2,900).');
    await say('Show me leather jackets');
    const anyMaterial = await say('Any material is fine');
    expect(anyMaterial.focus.material).toBeUndefined();
    expect(anyMaterial.text).toMatch(/Black Cotton Jacket/);
  });

  it('11. "another option" excludes what was already shown and keeps the requirements', async () => {
    const say = await chat(t);
    const first = await say('Show me black jackets in XL under ₹2,000');
    expect(first.text).toMatch(/^I found one option within your ₹2,000 budget: Black Cotton Jacket/);
    const shownIds = new Set(first.products.map((p) => p.id));
    const more = await say('No budget, show me another option');
    expect(more.text).toBe('Here are other jackets (black, size XL) I have not shown you yet: Black Leather Jacket – ₹2,800 (XL). Which one would you like?');
    expect(more.products.some((p) => shownIds.has(p.id))).toBe(false);
    const again = await say('Show me another option');
    expect(again.text).toMatch(/^There are no other jackets \(black, size XL\) in stock besides the ones I already showed you\. Not in black, but in another colour: /);
    expect(again.products.every((p) => p.size === 'XL' && p.colour !== 'black')).toBe(true);
  });

  it('E. context across turns: budget, then size, then material, then another option', async () => {
    const say = await chat(t);
    const a = await say('Show me black jackets under ₹3,000.');
    expect(a.text).toBe('I found 2 jackets within your ₹3,000 budget: Black Cotton Jacket – ₹1,500 (XL); Black Leather Jacket – ₹2,800–₹2,900 (XL, XXL). Which one would you like, and what size do you need?');
    const b = await say('Only XL.');
    expect(b.focus).toMatchObject({ category: 'jacket', colour: 'black', size: 'XL', maxPricePaise: 300_000 });
    const c = await say('Any cotton ones?');
    expect(c.focus).toMatchObject({ category: 'jacket', colour: 'black', size: 'XL', material: 'cotton', maxPricePaise: 300_000 });
    expect(c.text).toBe('I found one option within your ₹3,000 budget: Black Cotton Jacket – ₹1,500 (XL). Which one would you like?');
    // Both black jackets were shown in the first turn, so nothing new is left that meets the request.
    const d = await say('Show me another option.');
    expect(d.focus).toMatchObject({ category: 'jacket', colour: 'black', size: 'XL', material: 'cotton', maxPricePaise: 300_000 });
    expect(d.text).toBe('Sorry, there are no other jackets (black, cotton, size XL, up to ₹3,000) in stock besides the ones I already showed you. Would you like to look at a different product?');
    expect(d.products).toEqual([]);
  });

  it('switching to an unrelated product line drops the old line’s preferences', async () => {
    const say = await chat(t);
    await say('Show me black leather jackets in XL under ₹3,000');
    const shirts = await say('Do you have shirts?');
    expect(shirts.focus).toEqual(expect.objectContaining({ category: 'shirt' }));
    expect(shirts.focus.colour).toBeUndefined();
    expect(shirts.focus.size).toBeUndefined();
    expect(shirts.focus.material).toBeUndefined();
    expect(shirts.focus.maxPricePaise).toBeUndefined();
    expect(shirts.text).toMatch(/^We have these options: /);
  });

  it('a product the shop does not sell is answered honestly, not from the earlier product', async () => {
    const say = await chat(t);
    await say('Show me black jackets');
    expect((await say('Any brown leather bags?')).text).toBe("Sorry, we don't have bags (brown, leather) right now.");
  });

  it('recommendations name what each alternative misses', async () => {
    const say = await chat(t);
    const { text } = await say('Can you recommend a black suede jacket?');
    expect(text).toMatch(/^Sorry, I can't recommend anything that fits: nothing in stock meets all of your requirements\. Closest real alternatives: /);
    expect(text).toContain('1) Brown Suede Jacket – ₹3,500 (XL): matches the jackets you asked for, is brown, not black, is Suede, as you asked');
    expect(text).toContain('Black Cotton Jacket – ₹1,500 (XL): matches the jackets you asked for, comes in your preferred colour, black, is Cotton, not suede');
  });
});

describe('existing products, inventory and orders keep working', () => {
  it('12. products without a material still match ordinary searches and can be ordered', async () => {
    const { t } = await shop();
    const say = await chat(t);
    expect((await say('Do you have white shirts?')).text).toBe('Yes, we have the White Shirt at ₹700. Sizes in stock: M.');
    const added = await say('I want one white shirt in size M');
    expect(added.text).toMatch(/^Added 1 × White Shirt \(size M\) to your order\./);
  });

  it('13. inventory: material in create, edit, filter and responses; identity includes material', async () => {
    const { t, owner } = await shop();
    const created = await t.agent.post('/api/products').set(owner)
      .send({ name: 'White Linen Shirt', category: 'shirt', colour: 'white', size: 'M', material: 'Pure Linen', pricePaise: 120_000, stock: 3 }).expect(201);
    expect(created.body.product).toMatchObject({ material: 'Pure Linen', materialKey: 'linen' });
    // Same category, colour, size and material is a duplicate; a different material is a different product.
    const dup = await t.agent.post('/api/products').set(owner)
      .send({ name: 'Another', category: 'shirt', colour: 'white', size: 'M', material: 'linen', pricePaise: 100, stock: 1 }).expect(409);
    expect(dup.body.error.message).toMatch(/already exists/);

    const white = listProducts(t.db, { category: 'shirt', colour: 'white' }).find((p) => p.material === null)!;
    const edited = await t.agent.patch(`/api/products/${white.id}`).set(owner).send({ material: 'Cotton', stock: 9 }).expect(200);
    expect(edited.body.product).toMatchObject({ material: 'Cotton', materialKey: 'cotton', stock: 9, pricePaise: 70_000 });
    const cleared = await t.agent.patch(`/api/products/${white.id}`).set(owner).send({ material: null }).expect(200);
    expect(cleared.body.product).toMatchObject({ material: null, materialKey: null, stock: 9 });
    // Price/stock edits leave the material alone.
    const linenId = created.body.product.id as number;
    const priced = await t.agent.patch(`/api/products/${linenId}`).set(owner).send({ pricePaise: 125_000 }).expect(200);
    expect(priced.body.product).toMatchObject({ material: 'Pure Linen', pricePaise: 125_000 });
    expect(updateProduct(t.db, linenId, { stock: 4 }, 't')).toMatchObject({ material: 'Pure Linen', stock: 4 });

    const cotton = await t.agent.get('/api/products?material=Cotton').expect(200);
    expect((cotton.body.products as Product[]).every((p) => p.materialKey === 'cotton')).toBe(true);
    expect((cotton.body.products as Product[]).map((p) => p.name).sort()).toEqual(['Black Cotton Jacket', 'Blue Cotton Shirt']);

    const audit = t.db.prepare("SELECT details_json FROM audit_logs WHERE action = 'product.updated' ORDER BY id").all() as { details_json: string }[];
    expect(audit.some((a) => JSON.parse(a.details_json).changes.material === 'Cotton')).toBe(true);
    await t.agent.post('/api/products').set(owner)
      .send({ name: 'X', category: 'shirt', colour: 'red', size: 'M', material: 'x'.repeat(41), pricePaise: 100, stock: 1 }).expect(400);
  });

  it('setup accepts an optional material per product', async () => {
    const { t } = await shop();
    expect(listProducts(t.db, { includeInactive: true }).filter((p) => p.material !== null)).toHaveLength(7);
    expect(listProducts(t.db).find((p) => p.name === 'Navy Jacket')).toMatchObject({ material: null, materialKey: null });
  });
});

describe('14. upgrading an existing version-3 database', () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'samvok-upgrade-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  /** A database as earlier Samvok builds left it: schema v3 with a shop, sales history and conversations. */
  function versionThreeDatabase(file: string) {
    const db = new DatabaseSync(file);
    db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
    for (const m of MIGRATIONS.filter((x) => x.version <= 3)) {
      db.exec('BEGIN'); m.up(db); db.exec(`PRAGMA user_version = ${m.version}`); db.exec('COMMIT');
    }
    const now = '2026-11-30T10:00:00.000Z';
    db.exec(`
      INSERT INTO store_settings (id, name, tagline, shopkeeper_language, default_customer_language, max_discount_bps, updated_at, setup_completed_at)
        VALUES (1, 'Winster', 'Winter clothes', 'en-IN', 'en-IN', 3000, '${now}', '${now}');
      INSERT INTO staff_accounts (name, role, pin_hash, pin_salt, created_at, updated_at) VALUES ('Owner', 'owner', 'h', 's', '${now}', '${now}');
      INSERT INTO products (id, sku, name, names_json, category, colour, size, price_paise, stock, active, created_at, updated_at) VALUES
        (1, 'COAT-WHI-XL', 'Leather fur coat', '{}', 'coat', 'white', 'XL', 400000, 30, 1, '${now}', '${now}'),
        (2, 'JACK-BLA-XXL', 'Cardivan', '{"hi-IN":"कार्डिवन"}', 'jacket', 'black', 'XXL', 250000, 19, 1, '${now}', '${now}'),
        (5, 'SHIR-BLU-M', 'Old Shirt', '{}', 'shirt', 'blue', 'M', 50000, 0, 0, '${now}', '${now}');
      UPDATE sqlite_sequence SET seq = 7 WHERE name = 'products';
      INSERT INTO conversation_sessions (id, customer_token_hash, customer_language, shopkeeper_language, status, cart_json, focus_json, created_at, updated_at)
        VALUES ('00000000-0000-4000-8000-000000000001', 'hash', 'en-IN', 'en-IN', 'ordered', '[{"productId":2,"quantity":1}]', '{"category":"jacket","shown":["jacket|black"]}', '${now}', '${now}');
      INSERT INTO conversation_messages (session_id, speaker, original_text, original_language, for_customer_json, intent, product_ids_json, created_at, handling)
        VALUES ('00000000-0000-4000-8000-000000000001', 'customer', 'Do you have black jackets?', 'en-IN', NULL, 'product_search', '[2]', '${now}', 'sam_answered');
      INSERT INTO discount_requests (session_id, requested_bps, status, subtotal_paise_at_request, created_at)
        VALUES ('00000000-0000-4000-8000-000000000001', 500, 'rejected', 250000, '${now}');
      INSERT INTO orders (order_number, session_id, status, subtotal_paise, total_paise, created_at, updated_at)
        VALUES ('SV-0001', '00000000-0000-4000-8000-000000000001', 'confirmed', 250000, 250000, '${now}', '${now}');
      INSERT INTO order_items (order_id, product_id, sku, name, colour, size, quantity, unit_price_paise, line_total_paise)
        VALUES (1, 2, 'JACK-BLA-XXL', 'Cardivan', 'black', 'XXL', 1, 250000, 250000);
      INSERT INTO audit_logs (actor, action, entity_type, entity_id, details_json, created_at) VALUES ('owner', 'order.created', 'order', '1', '{}', '${now}');
    `);
    db.close();
  }

  const TABLES = ['store_settings', 'staff_accounts', 'products', 'conversation_sessions', 'conversation_messages', 'discount_requests', 'orders', 'order_items', 'audit_logs'];
  const snapshot = (db: DatabaseSync) => Object.fromEntries(TABLES.map((tb) => [tb, db.prepare(`SELECT * FROM ${tb} ORDER BY rowid`).all()]));

  it('keeps every product, order, session, message and audit record; adds material as not recorded', () => {
    const file = path.join(dir, 'samvok.db');
    versionThreeDatabase(file);
    const before = (() => { const d = new DatabaseSync(file); const s = snapshot(d); d.close(); return s; })();

    const db = openDatabase(file);
    expect((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(LATEST_VERSION);
    expect((db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys).toBe(1);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    const after = snapshot(db);
    for (const tb of TABLES.filter((x) => x !== 'products')) expect(after[tb]).toEqual(before[tb]);
    // Products: identical rows plus the two new columns, empty for every existing product.
    expect((after.products as Record<string, unknown>[]).map(({ material, material_key, ...rest }) => {
      expect(material).toBeNull();
      expect(material_key).toBe('');
      return rest;
    })).toEqual(before.products);
    expect(listProducts(db, { includeInactive: true }).every((p) => p.material === null && p.materialKey === null)).toBe(true);

    // The order still points at its product, and ids of deleted products are not reused.
    expect(db.prepare('SELECT p.name FROM order_items oi JOIN products p ON p.id = oi.product_id').get()).toEqual({ name: 'Cardivan' });
    const next = createProduct(db, { name: 'Cardivan', category: 'jacket', colour: 'black', size: 'XXL', material: 'Wool', pricePaise: 260_000, stock: 2 }, 't');
    expect(next.id).toBe(8);
    db.close();
  });

  it('writes a backup of the earlier version first, and upgrades only once', () => {
    const file = path.join(dir, 'samvok.db');
    versionThreeDatabase(file);
    openDatabase(file).close();
    const backups = fs.readdirSync(path.join(dir, 'backups'));
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatch(/^before-upgrade-v3-to-v4-.*\.db$/);
    const copy = new DatabaseSync(path.join(dir, 'backups', backups[0]!));
    expect((copy.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(3);
    expect(copy.prepare('SELECT COUNT(*) AS n FROM order_items').get()).toEqual({ n: 1 });
    copy.close();
    openDatabase(file).close();
    expect(fs.readdirSync(path.join(dir, 'backups'))).toHaveLength(1);
  });

  it('a fresh database is created at the latest version without a backup', () => {
    const file = path.join(dir, 'fresh.db');
    openDatabase(file).close();
    expect(fs.existsSync(path.join(dir, 'backups'))).toBe(false);
  });
});

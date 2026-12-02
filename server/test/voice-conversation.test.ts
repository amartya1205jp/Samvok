import { beforeEach, describe, expect, it } from 'vitest';
import type { ConversationMessage, Product } from '../../shared/types';
import { makeTestApp, productId, stockOf } from './helpers';

type T = ReturnType<typeof makeTestApp>;
const VOICE = { inputMode: 'voice', confidence: 0.9 };

async function start(t: T, customerLanguage = 'en-IN') {
  const res = await t.agent.post('/api/conversation/sessions').send({ customerLanguage }).expect(201);
  const sessionId = res.body.snapshot.session.id as string;
  const headers = { 'x-session-id': sessionId, 'x-customer-token': res.body.customerToken as string };
  const say = async (text: string, extra: Record<string, unknown> = {}) => {
    const r = await t.agent.post('/api/conversation/turn').set(headers)
      .send({ sessionId, speaker: 'customer', text, language: customerLanguage, ...extra }).expect(200);
    const messages = r.body.snapshot.messages as ConversationMessage[];
    return { reply: messages.at(-1)!, text: messages.at(-1)!.forCustomer!.text!, customer: messages.at(-2)!, snapshot: r.body.snapshot };
  };
  const speak = (text: string) => say(text, VOICE);
  return { sessionId, say, speak };
}

const cart = (t: T, sessionId: string) =>
  JSON.parse((t.db.prepare('SELECT cart_json FROM conversation_sessions WHERE id = ?').get(sessionId) as { cart_json: string }).cart_json) as { productId: number; quantity: number }[];
const count = (t: T, table: string) => (t.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
function expectRealProducts(t: T, products: Product[]) {
  for (const p of products) {
    const row = t.db.prepare('SELECT price_paise, stock, active FROM products WHERE id = ?').get(p.id) as { price_paise: number; stock: number; active: number };
    expect(row).toBeDefined();
    expect(p.pricePaise).toBe(row.price_paise);
    expect(p.stock).toBe(row.stock);
    expect(row.active).toBe(1);
  }
}

let t: T;
beforeEach(() => { t = makeTestApp(); });

describe('misheard speech: "laser jacket", "genes", "Excel size"', () => {
  it('a corrected question is answered, and the correction is shown', async () => {
    const { speak } = await start(t);
    const { text, reply } = await speak('Do you have a laser jacket under 2000?');
    expect(text).toBe('(I understood "laser jacket" as "leather jacket".) I found 2 jackets within your ₹2,000 budget: ' +
      'Black Leather Jacket – ₹1,899 (M, L, XL); Brown Leather Jacket – ₹1,999 (M, L). Would you prefer black or brown? What size do you need?');
    expectRealProducts(t, reply.products);
  });

  it('the correctly transcribed question gives the same answer without a note', async () => {
    const { speak } = await start(t);
    const { text } = await speak('Do you have a leather jacket under 2000?');
    expect(text).toMatch(/^I found 2 jackets within your ₹2,000 budget/);
  });

  it('typed text is not "corrected"', async () => {
    const { say } = await start(t);
    const { text } = await say('Do you have a laser jacket under 2000?');
    expect(text).not.toMatch(/I understood/);
  });

  it('"good genes" → jeans', async () => {
    const { speak } = await start(t);
    const { text } = await speak('Show me some good genes');
    expect(text).toBe('(I understood "genes" as "jeans".) Yes, we have the Blue Denim Jeans at ₹1,499. Sizes in stock: M, L.');
  });

  it('"Excel size" → XL, answered for the product being discussed', async () => {
    const { speak } = await start(t);
    await speak('Show me leather jackets under 2000');
    const { text } = await speak('Do you have Excel size?');
    expect(text).toBe('(I understood "Excel size" as "XL size".) Size XL is available in: Black Leather Jacket – ₹1,899 (2 in stock). ' +
      'Not available in size XL: Brown Leather Jacket (in stock: M, L). Which one would you like?');
  });

  it('a bare "excel" is ambiguous: shows what was heard and asks, never guesses', async () => {
    const { speak, sessionId } = await start(t);
    await speak('Do you have black jackets?');
    const { text } = await speak('I want an excel');
    expect(text).toBe('I heard "I want an excel". Did you mean "XL" instead of "excel"? Say yes to confirm, or say it again.');
    expect(cart(t, sessionId)).toEqual([]);
  });

  it('"kurt" offers both real readings and asks', async () => {
    const { speak } = await start(t);
    const { text } = await speak('Show me a kurt');
    expect(text).toMatch(/^I heard "Show me a kurt", but I am not sure what "kurt" means here\. Did you mean "kurt[ai]" or "kurt[ai]"\?/);
  });
});

describe('misheard speech never causes an unconfirmed transaction', () => {
  it('a corrected purchase asks first; "yes" adds it at the current SQLite price', async () => {
    const { speak, sessionId } = await start(t);
    const ask = await speak('I want one black laser jacket in size L');
    expect(ask.text).toBe('I heard "I want one black laser jacket in size L". Did you mean "leather jacket" instead of "laser jacket"? Say yes to confirm, or say it again.');
    expect(cart(t, sessionId)).toEqual([]);

    // The price changes in the database before the customer confirms: the new price is used.
    t.db.prepare("UPDATE products SET price_paise = 195000 WHERE sku = 'JCKT-BLA-L'").run();
    const yes = await speak('Yes');
    expect(yes.text).toBe('Added 1 × Black Leather Jacket (size L) to your order. Current total: ₹1,950.');
    expect(cart(t, sessionId)).toEqual([{ productId: productId(t.db, 'JCKT-BLA-L'), quantity: 1 }]);
    expect(yes.snapshot.quote.totalPaise).toBe(195_000);
  });

  it('"no" cancels, and the confirmation does not survive another turn', async () => {
    const { speak, sessionId } = await start(t);
    await speak('I want one black laser jacket in size L');
    expect((await speak('No')).text).toBe('Okay, I have not changed anything. Please tell me again what you would like.');
    await speak('I want one black laser jacket in size L');
    await speak('Do you have shirts?'); // a different request drops the pending one
    expect((await speak('yes')).customer.intent).toBe('unknown');
    expect(cart(t, sessionId)).toEqual([]);
  });

  it('a low-confidence "yes" does not confirm', async () => {
    const { speak, say, sessionId } = await start(t);
    await speak('I want one black laser jacket in size L');
    const unsure = await say('yes', { inputMode: 'voice', confidence: 0.3 });
    expect(unsure.text).toMatch(/^I'm not sure I heard that correctly/);
    expect(cart(t, sessionId)).toEqual([]);
    await say('yes', VOICE);
    expect(cart(t, sessionId)).toHaveLength(1);
  });

  it.each([
    'I want two laser jackets in size L',
    'I want an excel',
    'Give me two excel shirts',
    'Add a black jaket in size M',
    'I want good genes in size M',
    'Can I get a discount on the laser jacket?',
  ])('"%s" (voice) changes nothing on its own', async (utterance) => {
    const { speak, sessionId } = await start(t);
    await speak('Do you have black jackets?');
    const stockBefore = stockOf(t.db, 'JCKT-BLA-M');
    await speak(utterance);
    expect(cart(t, sessionId)).toEqual([]);
    expect(count(t, 'discount_requests')).toBe(0);
    expect(count(t, 'orders')).toBe(0);
    expect(stockOf(t.db, 'JCKT-BLA-M')).toBe(stockBefore);
  });
});

describe('"I want an XL" checks the product under discussion', () => {
  it('several styles: says which have XL and which do not, without repeating the list', async () => {
    const { say } = await start(t);
    await say('Show me leather jackets under 2000');
    const { text, customer } = await say('I want an XL');
    expect(customer.intent).toBe('size_request');
    expect(text).toBe('Size XL is available in: Black Leather Jacket – ₹1,899 (2 in stock). Not available in size XL: Brown Leather Jacket (in stock: M, L). Which one would you like?');
  });

  it('a selected style without XL: says so and offers the real sizes', async () => {
    const { say, sessionId } = await start(t);
    await say('Do you have brown jackets?');
    const { text } = await say('I want an XL');
    expect(text).toBe('Sorry, the Brown Leather Jacket in size XL is out of stock. Available sizes: M, L.');
    expect(cart(t, sessionId)).toEqual([]);
  });

  it('a selected style with XL: confirms availability and asks before adding', async () => {
    const { say, sessionId } = await start(t);
    await say('Do you have black jackets?');
    const ask = await say('I want an XL');
    expect(ask.text).toBe('Yes, the Black Leather Jacket is available in size XL: 2 in stock at ₹1,899. Shall I add 1 to your order?');
    expect(cart(t, sessionId)).toEqual([]);
    await say('Yes please');
    expect(cart(t, sessionId)).toEqual([{ productId: productId(t.db, 'JCKT-BLA-XL'), quantity: 1 }]);
  });

  it('a size that is not made at all is identified', async () => {
    const { say } = await start(t);
    await say('Do you have red sarees?');
    expect((await say('I want an XL')).text).toBe('We do not have the Red Silk Saree in size XL. Available sizes: Free Size.');
  });

  it('no product in context: asks which one', async () => {
    const { say } = await start(t);
    expect((await say('I want an XL')).text).toBe('Which item would you like in size XL?');
  });

  it('none of the styles has the size', async () => {
    const { say } = await start(t);
    await say('Do you have jeans?');
    t.db.prepare("UPDATE products SET stock = 0 WHERE sku = 'JCKT-BLA-XL'").run();
    await say('Show me jackets under 2000');
    expect((await say('Do you have XL?')).text).toBe(
      'Sorry, size XL is not available in any of these jackets. What we have: Black Leather Jacket (in stock: M, L); Brown Leather Jacket (in stock: M, L).');
  });
});

describe('"show me other options" never repeats what was shown', () => {
  it('offers unseen styles, then says honestly when there are none left', async () => {
    const { say } = await start(t);
    const first = await say('Show me leather jackets under 2000');
    const shownIds = new Set(first.reply.products.map((p) => p.id));

    const more = await say('Show me other options');
    expect(more.customer.intent).toBe('more_options');
    // Every requirement still applies; the over-budget jacket is offered only with that label.
    expect(more.text).toBe(
      'There are no other jackets (leather, up to ₹2,000) in stock besides the ones I already showed you. ' +
      'The closest one is above your ₹2,000 budget: Tan Biker Leather Jacket – ₹3,499 (M, L, XL). Would you like one of these, or shall I look for something else?',
    );
    expect(more.reply.products.some((p) => shownIds.has(p.id))).toBe(false);
    expectRealProducts(t, more.reply.products);

    const again = await say('Any other options?');
    expect(again.text).toBe('Sorry, there are no other jackets (leather, up to ₹2,000) in stock besides the ones I already showed you. Would you like to look at a different product?');
    expect(again.reply.products).toEqual([]);
  });

  it('keeps the colour the customer asked for; other colours are offered only with that label', async () => {
    const { say } = await start(t);
    await say('Do you have black jackets?');
    const more = await say('Show me other jackets');
    expect(more.text).toBe(
      'There are no other jackets (black) in stock besides the ones I already showed you. ' +
      'Not in black, but in another colour: Brown Leather Jacket – ₹1,999 (M, L); Tan Biker Leather Jacket – ₹3,499 (M, L, XL). ' +
      'Would you like one of these, or shall I look for something else?',
    );
    expect(more.text).not.toMatch(/Black Leather/);
    // Brown and tan were just shown (labelled), so with any colour there is nothing new left.
    const anyColour = await say('Any colour is fine, show me other jackets');
    expect(anyColour.text).toBe('Sorry, there are no other jackets in stock besides the ones I already showed you. Would you like to look at a different product?');
  });

  it('a single new option becomes the product under discussion', async () => {
    const { say } = await start(t);
    await say('Show me leather jackets under 2000');
    const more = await say('No budget, show me other options');
    expect(more.text).toMatch(/^Here are other jackets \(leather\) I have not shown you yet: Tan Biker Leather Jacket – ₹3,499/);
    const xl = await say('Do you have XL?');
    expect(xl.text).toBe('Yes, the Tan Biker Leather Jacket in size XL is in stock: 1 available at ₹3,499 each.');
  });

  it('asks which product when there is no context', async () => {
    const { say } = await start(t);
    expect((await say('Show me other options')).text).toBe('Which product would you like to see options for?');
  });
});

describe('changing preferences and dropping stale ones', () => {
  it('colour can be changed, and "any colour" clears it', async () => {
    const { say } = await start(t);
    expect((await say('Do you have black jackets?')).text).toMatch(/Black Leather Jacket/);
    expect((await say('Show me brown jackets instead')).text).toMatch(/^Yes, we have the Brown Leather Jacket/);
    expect((await say('Any colour is fine, show me jackets')).text).toMatch(/Black Leather Jacket.*Brown Leather Jacket.*Tan Biker/);
  });

  it('a budget for one product line does not filter an unrelated search', async () => {
    const { say } = await start(t);
    await say('Show me leather jackets under 2000');
    const sarees = await say('Do you have sarees?');
    expect(sarees.text).toBe('Yes, we have the Red Silk Saree at ₹3,500. Sizes in stock: Free Size.');
  });

  it('the budget still applies within the same product line', async () => {
    const { say } = await start(t);
    await say('Show me leather jackets under 2000');
    expect((await say('Do you have a jacket in black?')).text).toMatch(/^I found one option within your ₹2,000 budget/);
  });
});

describe('recommendations from misheard speech contain only real products', () => {
  it('"recommend a laser jacket" → leather jackets from SQLite', async () => {
    const { speak } = await start(t);
    const { text, reply } = await speak('Recommend a laser jacket under 2000');
    expect(text).toMatch(/^\(I understood "laser jacket" as "leather jacket"\.\) My top 2 picks for you: 1\) Black Leather Jacket – ₹1,899/);
    expect(reply.products.length).toBeGreaterThan(0);
    expectRealProducts(t, reply.products);
  });
});

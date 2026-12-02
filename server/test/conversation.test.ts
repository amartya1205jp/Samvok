import { beforeEach, describe, expect, it } from 'vitest';
import type { ConversationMessage } from '../../shared/types';
import { makeTestApp, productId, stockOf } from './helpers';

type T = ReturnType<typeof makeTestApp>;

async function start(t: T, customerLanguage = 'en-IN') {
  const res = await t.agent.post('/api/conversation/sessions').send({ customerLanguage }).expect(201);
  const sessionId = res.body.snapshot.session.id as string;
  const headers = { 'x-session-id': sessionId, 'x-customer-token': res.body.customerToken as string };
  const say = async (text: string, extra: Record<string, unknown> = {}, language = customerLanguage) => {
    const r = await t.agent.post('/api/conversation/turn').set(headers)
      .send({ sessionId, speaker: 'customer', text, language, ...extra }).expect(200);
    const messages = r.body.snapshot.messages as ConversationMessage[];
    return { reply: messages.at(-1)!, customer: messages.at(-2)!, snapshot: r.body.snapshot };
  };
  return { sessionId, say };
}

describe('conversation: product requests win over greetings and thanks', () => {
  let t: T;
  beforeEach(() => { t = makeTestApp(); });

  it('answers the reported message with real in-stock jackets within budget', async () => {
    const { say } = await start(t);
    const { reply, customer } = await say('Hi thank you I want to buy a leather jacket and my budget is 2000 rupees Max');
    expect(customer.intent).toBe('product_search');
    expect(reply.forCustomer!.text).not.toMatch(/thank you for shopping/i);
    expect(reply.forCustomer!.text).toBe(
      'I found 2 jackets within your ₹2,000 budget: Black Leather Jacket – ₹1,899 (M, L, XL); Brown Leather Jacket – ₹1,999 (M, L). ' +
      'Would you prefer black or brown? What size do you need?',
    );
    // Product cards are the real DB rows: in stock and within budget only (Brown XL has 0 stock, the biker jacket costs ₹3,499).
    expect(reply.products.length).toBeGreaterThan(0);
    for (const p of reply.products) {
      expect(p.category).toBe('jacket');
      expect(p.stock).toBeGreaterThan(0);
      expect(p.pricePaise).toBeLessThanOrEqual(200_000);
    }
    expect(reply.products.map((p) => p.sku)).not.toContain('JCKT-BRO-XL');
    expect(reply.products.map((p) => p.sku)).not.toContain('JCKT-TAN-L');
  });

  it('"Hi, thank you. I want to buy a leather jacket." asks which jacket instead of saying goodbye', async () => {
    const { say } = await start(t);
    const { reply, customer } = await say('Hi, thank you. I want to buy a leather jacket.');
    expect(customer.intent).toBe('add_to_cart');
    expect(reply.forCustomer!.text).toMatch(/^Which colour would you like\? Options: .*Black Leather Jacket \(₹1,899\).*Brown Leather Jacket \(₹1,999\).*Tan Biker Leather Jacket \(₹3,499\)/);
    expect(reply.forCustomer!.text).not.toMatch(/thank you for shopping/i);
  });

  it('remembers the budget for follow-up questions', async () => {
    const { say } = await start(t);
    await say('I want to buy a leather jacket.');
    const budget = await say('My budget is 2000 rupees maximum.');
    expect(budget.customer.intent).toBe('product_search');
    expect(budget.reply.forCustomer!.text).toMatch(/^I found 2 jackets within your ₹2,000 budget/);

    const black = await say('Do you have a jacket in black?');
    expect(black.customer.intent).toBe('product_search');
    expect(black.reply.forCustomer!.text).toBe(
      'I found one option within your ₹2,000 budget: Black Leather Jacket – ₹1,899 (M, L, XL). What size do you need?',
    );

    // The colour the customer narrowed to stays in context, along with the budget.
    const within = await say('Do you have a jacket within my budget?');
    expect(within.reply.forCustomer!.text).toMatch(/^I found one option within your ₹2,000 budget: Black Leather Jacket/);
  });

  it('"Show me leather jackets under ₹2,000." filters by price and stock', async () => {
    const { say } = await start(t);
    const { reply } = await say('Show me leather jackets under ₹2,000.');
    expect(reply.forCustomer!.text).toMatch(/^I found 2 jackets within your ₹2,000 budget: Black Leather Jacket – ₹1,899/);
    expect(reply.forCustomer!.text).not.toMatch(/Biker/);
  });

  it('a budget with no product named searches the whole catalogue, cheapest first', async () => {
    const { say } = await start(t);
    const { reply } = await say('Find something cheaper than 2000.');
    expect(reply.intent).toBe('product_search');
    expect(reply.forCustomer!.text).toMatch(/^I found 9 options within your ₹2,000 budget: Black Round-neck T-shirt – ₹499 \(S, M, L, XL\);/);
    expect(reply.forCustomer!.text).toMatch(/…\. Which one would you like, and what size do you need\?$/);
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM discount_requests').get()).toEqual({ n: 0 });
  });

  it('asks for a budget when the customer mentions one without an amount', async () => {
    const { say } = await start(t);
    const { reply } = await say('Do you have a jacket within my budget?');
    expect(reply.forCustomer!.text).toMatch(/^What is your maximum budget\?/);
  });

  it('explains when nothing fits and suggests real alternatives', async () => {
    const { say } = await start(t);
    const above = await say('Show me jackets under 1000 rupees');
    // The budget is never relaxed silently: only the cheapest real option, labelled as over budget.
    expect(above.reply.forCustomer!.text).toBe(
      'Sorry, we have no jackets in stock within ₹1,000. The cheapest one is above your budget: Black Leather Jacket – ₹1,899 (M, L, XL). Would you like it, or a different budget?',
    );
    const cheapest = await (await start(t)).say('Anything under 100 rupees?');
    expect(cheapest.reply.forCustomer!.text).toBe(
      'Sorry, we have no items in stock within ₹100. The cheapest one is above your budget: Black Round-neck T-shirt – ₹499 (S, M, L, XL). Would you like it, or a different budget?',
    );
    t.db.prepare('UPDATE products SET stock = 0').run();
    const nothing = await (await start(t)).say('Anything under 100 rupees?');
    expect(nothing.reply.forCustomer!.text).toBe('Sorry, we have nothing in stock within ₹100 right now.');
    expect(nothing.reply.products).toEqual([]);
  });

  it('excludes out-of-stock products and offers an in-budget jacket labelled as another colour', async () => {
    const { say } = await start(t);
    for (const sku of ['JCKT-BLA-M', 'JCKT-BLA-L', 'JCKT-BLA-XL']) {
      t.db.prepare('UPDATE products SET stock = 0 WHERE sku = ?').run(sku);
    }
    const { reply } = await say('Do you have black jackets under 2000?');
    expect(reply.forCustomer!.text).toBe(
      'Sorry, we have no jackets (black, up to ₹2,000) in stock right now. Not in black, but in another colour: Brown Leather Jacket – ₹1,999 (M, L). ' +
      'Would you like one of these, or shall I look for something else?',
    );
    expect(reply.products.every((p) => p.stock > 0 && p.pricePaise <= 200_000)).toBe(true);
  });

  it('replies in the customer language from templates (Tamil)', async () => {
    const { say } = await start(t, 'ta-IN');
    const { reply } = await say('எனக்கு லெதர் ஜாக்கெட் வாங்க வேண்டும். என் பட்ஜெட் 2000 ரூபாய்.');
    expect(reply.intent).toBe('product_search');
    expect(reply.forCustomer).toMatchObject({ language: 'ta-IN', status: 'template' });
    expect(reply.forCustomer!.text).toBe(
      'உங்கள் ₹2,000 பட்ஜெட்டில் 2 ஜாக்கெட்கள் கிடைத்தன: கருப்பு லெதர் ஜாக்கெட் – ₹1,899 (M, L, XL); பழுப்பு லெதர் ஜாக்கெட் – ₹1,999 (M, L). ' +
      'கருப்பு அல்லது பழுப்பு – எந்த நிறம் வேண்டும்? உங்களுக்கு எந்த அளவு வேண்டும்?',
    );
  });

  it('"Thanks, that\'s all. Goodbye." says goodbye, and never places an order by itself', async () => {
    const { say } = await start(t);
    const bye = await say("Thanks, that's all. Goodbye.");
    expect(bye.customer.intent).toBe('farewell');
    expect(bye.reply.forCustomer!.text).toBe('Thank you for visiting Sharma Cloth House. Goodbye, and have a nice day!');

    await say('I want one black leather jacket in size L');
    const before = stockOf(t.db, 'JCKT-BLA-L');
    const withCart = await say('Thanks, goodbye');
    expect(withCart.reply.forCustomer!.text).toMatch(/^Thank you! Before you go: your order has 1 items, total ₹1,899\. It is not placed yet\./);
    expect(stockOf(t.db, 'JCKT-BLA-L')).toBe(before);
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM orders').get()).toEqual({ n: 0 });
  });

  it('plain thanks is acknowledged without ending the conversation', async () => {
    const { say } = await start(t);
    const { reply } = await say('Thank you');
    expect(reply.forCustomer!.text).toBe("You're welcome! Is there anything else I can help you find?");
  });
});

describe('conversation: typed and spoken input share one pipeline', () => {
  let t: T;
  beforeEach(() => { t = makeTestApp(); });

  it('gives the same answer for typed text and confident speech', async () => {
    const typed = await (await start(t)).say('Show me leather jackets under ₹2,000.');
    const spoken = await (await start(t)).say('Show me leather jackets under ₹2,000.', { inputMode: 'voice', confidence: 0.92 });
    expect(spoken.reply.forCustomer!.text).toBe(typed.reply.forCustomer!.text);
  });

  it('asks to repeat low-confidence speech instead of changing the order', async () => {
    const { say, sessionId } = await start(t);
    const { reply } = await say('I want two blue shirts in size L', { inputMode: 'voice', confidence: 0.35 });
    expect(reply.forCustomer!.text).toBe('I\'m not sure I heard that correctly: "I want two blue shirts in size L". I have not changed anything. Please say it again, or type it.');
    const session = t.db.prepare('SELECT cart_json FROM conversation_sessions WHERE id = ?').get(sessionId) as { cart_json: string };
    expect(JSON.parse(session.cart_json)).toEqual([]);

    // The same words typed, or spoken clearly, do act.
    const clear = await say('I want two blue shirts in size L', { inputMode: 'voice', confidence: 0.9 });
    expect(clear.reply.forCustomer!.text).toMatch(/^Added 2 × Blue Cotton Shirt \(size L\)/);
    expect(clear.snapshot.session.cart).toEqual([{ productId: productId(t.db, 'SHIR-BLU-L'), quantity: 2 }]);
  });

  it('still answers low-confidence questions, since they change nothing', async () => {
    const { say } = await start(t);
    const { reply } = await say('Do you have blue shirts?', { inputMode: 'voice', confidence: 0.4 });
    expect(reply.forCustomer!.text).toMatch(/^Yes, we have the Blue Cotton Shirt/);
  });

  it('treats a missing (0) browser confidence as unknown, not low', async () => {
    const { say } = await start(t);
    const { reply } = await say('I want two blue shirts in size L', { inputMode: 'voice', confidence: 0 });
    expect(reply.forCustomer!.text).toMatch(/^Added 2 ×/);
  });

  it('rejects a confidence outside 0–1', async () => {
    const res = await t.agent.post('/api/conversation/sessions').send({ customerLanguage: 'en-IN' }).expect(201);
    const sessionId = res.body.snapshot.session.id;
    const bad = await t.agent.post('/api/conversation/turn')
      .set({ 'x-session-id': sessionId, 'x-customer-token': res.body.customerToken })
      .send({ sessionId, speaker: 'customer', text: 'hi', language: 'en-IN', confidence: 3 }).expect(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('conversation: recommendations', () => {
  let t: T;
  beforeEach(() => { t = makeTestApp(); });

  it('recommends ranked, explained, real products and asks a follow-up', async () => {
    const { say } = await start(t);
    const { reply, customer } = await say('Can you recommend a jacket under 2000 rupees? I like brown, size L');
    expect(customer.intent).toBe('recommendation');
    expect(reply.intent).toBe('recommendation');
    // Colour and size are requirements: the black jacket is not a match for "brown, size L".
    expect(reply.forCustomer!.text).toBe(
      'My top pick for you: ' +
      '1) Brown Leather Jacket – ₹1,999 (L): matches the jackets you asked for, ₹1,999 is within your ₹2,000 budget, comes in your preferred colour, brown, size L is in stock, 3 in stock. ' +
      'Which one would you like?',
    );
    expect(reply.products.length).toBeGreaterThan(0);
    expect(reply.products.every((p) => p.stock > 0 && p.pricePaise <= 200_000)).toBe(true);
  });

  it('uses the occasion, and remembers earlier budget and colour', async () => {
    const { say } = await start(t);
    await say('My budget is 2000 rupees maximum.');
    const { reply } = await say('Suggest something for winter');
    expect(reply.forCustomer!.text).toMatch(/^My top 2 picks for you: 1\) Black Leather Jacket – ₹1,899 .*suits winter wear/);
    expect(reply.forCustomer!.text).toMatch(/Which one would you like, and what size do you need\?$/);
  });

  it('a new occasion starts a fresh search but keeps the budget', async () => {
    const { say } = await start(t);
    await say('Can you recommend a brown jacket under 2000 rupees, size L?');
    const { reply } = await say('Recommend something for a wedding');
    const text = reply.forCustomer!.text;
    expect(text).not.toMatch(/jacket/i);
    expect(text).toMatch(/Silk Saree|Kurta/);
    expect(text).toContain('suits weddings');
    expect(reply.products.every((p) => p.pricePaise <= 200_000 && p.stock > 0)).toBe(true);
  });

  it('asks what the customer wants when no preference is known', async () => {
    const { say } = await start(t);
    const { reply } = await say('What do you recommend?');
    expect(reply.forCustomer!.text).toMatch(/^Happy to recommend something\. What are you looking for, and what is your budget\?/);
    expect(reply.products).toEqual([]);
  });

  it('explains why nothing fits and offers real alternatives', async () => {
    const { say } = await start(t);
    const { reply } = await say('Recommend a jacket under 1000 rupees');
    expect(reply.forCustomer!.text).toMatch(/^Sorry, I can't recommend anything that fits: the lowest price for jackets in stock is ₹1,899, above your ₹1,000 budget\. Closest real alternatives: 1\) Black Leather Jacket/);
    expect(reply.forCustomer!.text).toContain('₹1,899 is above your ₹1,000 budget');
    expect(reply.products.every((p) => p.stock > 0)).toBe(true);
  });

  it('renders recommendations in Tamil from templates', async () => {
    const { sessionId } = await start(t, 'ta-IN');
    const { parseUtterance } = await import('../src/conversation/intent');
    const reply = t.ctx.conversation.handle(sessionId, parseUtterance('Suggest something for winter under 2000'));
    const ta = await t.ctx.conversation.renderTemplate(reply.customer, 'ta-IN');
    expect(ta.status).toBe('template');
    expect(ta.text).toMatch(/^உங்களுக்கான என் முதல் 2 பரிந்துரைகள்: 1\) கருப்பு லெதர் ஜாக்கெட் – ₹1,899 \(M, L, XL\): .*₹1,899 உங்கள் ₹2,000 பட்ஜெட்டுக்குள் உள்ளது/);
  });

  it('changes nothing: no cart, discount or order from a recommendation', async () => {
    const { say, sessionId } = await start(t);
    await say('Recommend a black jacket under 2000');
    const s = t.db.prepare('SELECT cart_json FROM conversation_sessions WHERE id = ?').get(sessionId) as { cart_json: string };
    expect(JSON.parse(s.cart_json)).toEqual([]);
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM orders').get()).toEqual({ n: 0 });
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM discount_requests').get()).toEqual({ n: 0 });
    expect(stockOf(t.db, 'JCKT-BLA-L')).toBe(4);
  });
});

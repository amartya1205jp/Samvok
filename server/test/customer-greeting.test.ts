import { beforeEach, describe, expect, it } from 'vitest';
import type { ConversationMessage } from '../../shared/types';
import { completeSetup, makeTestApp } from './helpers';

/**
 * Production report: in Customer Mode, questions that opened with "Hi" or "Hello" were answered
 * with the welcome message again. Same setup as production: English shop, two products, and no
 * Sarvam, Gemini or Groq configured (makeTestApp has no provider keys).
 */
type T = ReturnType<typeof makeTestApp>;

const WELCOME = 'Namaste! Welcome to Winster. Ask me about any product, size, price or stock.';

async function productionShop(t: T) {
  await completeSetup(t.agent, {
    business: { name: 'Winster', tagline: 'Best victorian style winter clothes' },
    defaultCustomerLanguage: 'en-IN',
    shopkeeperLanguage: 'en-IN',
    maxDiscountBps: 3000,
    products: [
      { name: 'Leather fur coat', category: 'coat', colour: 'white', size: 'XL', pricePaise: 400000, stock: 30 },
      { name: 'Cardivan', category: 'jacket', colour: 'black', size: 'XXL', pricePaise: 250000, stock: 20 },
    ],
    employees: [],
  });
  const res = await t.agent.post('/api/conversation/sessions').send({ customerLanguage: 'en-IN' }).expect(201);
  const sessionId = res.body.snapshot.session.id as string;
  expect((res.body.snapshot.messages as ConversationMessage[]).at(-1)!.forCustomer!.text).toBe(WELCOME);
  const headers = { 'x-session-id': sessionId, 'x-customer-token': res.body.customerToken as string };
  return async (text: string) => {
    const r = await t.agent.post('/api/conversation/turn').set(headers)
      .send({ sessionId, speaker: 'customer', text, language: 'en-IN', inputMode: 'text' }).expect(200);
    return (r.body.snapshot.messages as ConversationMessage[]).at(-1)!;
  };
}

describe('customer mode without voice or reasoning providers: greetings', () => {
  let t: T;
  beforeEach(() => { t = makeTestApp({ empty: true }); });

  it.each([
    'Hi, is the Cardivan in stock?',
    'Hello, what are your opening hours?',
    'Good morning, what do you sell?',
  ])('"%s" is passed to the shopkeeper, not answered with the welcome', async (text) => {
    const say = await productionShop(t);
    const reply = await say(text);
    expect(reply.speaker).toBe('assistant');
    expect(reply.forCustomer!.text).not.toBe(WELCOME);
    expect(reply.forCustomer!.text).toBe('I have passed your question to the shopkeeper. They will reply to you here shortly.');
  });

  it('answers product questions that open with a greeting from the catalogue', async () => {
    const say = await productionShop(t);
    // Sweaters are not in this catalogue: an honest answer from the inventory, not the welcome.
    expect((await say('Hi, do you have sweaters?')).forCustomer!.text).toBe("Sorry, we don't have sweaters right now.");
    expect((await say('Hi, do you have coats?')).forCustomer!.text).toBe('Yes, we have the Leather fur coat at ₹4,000. Sizes in stock: XL.');
    expect((await say('Hello, do you have a black jacket?')).forCustomer!.text).toBe('Yes, we have the Cardivan at ₹2,500. Sizes in stock: XXL.');
  });

  it('several different questions in a row never repeat the welcome', async () => {
    const say = await productionShop(t);
    for (const q of ['Hi, do you have sweaters?', 'Do you have coats?', 'Hello, what is the price of the coat?', 'Which sizes are available?']) {
      expect((await say(q)).forCustomer!.text).not.toBe(WELCOME);
    }
  });

  it('a bare greeting still gets the welcome', async () => {
    const say = await productionShop(t);
    expect((await say('Hello')).forCustomer!.text).toBe(WELCOME);
  });
});

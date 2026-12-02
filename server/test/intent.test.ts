import { describe, expect, it } from 'vitest';
import { parseUtterance } from '../src/conversation/intent';

describe('parseUtterance', () => {
  it.each([
    ['Do you have blue shirts?', { intent: 'product_search', category: 'shirt', colour: 'blue' }],
    ['What sizes are available?', { intent: 'size_enquiry' }],
    ['How much is the blue shirt in size L?', { intent: 'price_check', category: 'shirt', colour: 'blue', size: 'L' }],
    ['I want two blue shirts in size L.', { intent: 'add_to_cart', category: 'shirt', colour: 'blue', size: 'L', quantity: 2 }],
    ['Do you have black trousers in size L?', { intent: 'stock_check', category: 'trousers', colour: 'black', size: 'L' }],
    ['I want one pair of black trousers in size L.', { intent: 'add_to_cart', category: 'trousers', colour: 'black', size: 'L', quantity: 1 }],
    ['Can I get a 10 percent discount?', { intent: 'discount_request', discountBps: 1000 }],
    ['any discount?', { intent: 'discount_request' }],
    ['Can you make it cheaper?', { intent: 'discount_request' }],
    ['Please prepare my order.', { intent: 'prepare_order' }],
    ["That's all", { intent: 'prepare_order' }],
    ['What colours do you have in kurtis?', { intent: 'colour_enquiry', category: 'kurti' }],
    ['Is the XL available?', { intent: 'stock_check', size: 'XL' }],
    ['Give me 3 black t-shirts, medium', { intent: 'add_to_cart', category: 't-shirt', colour: 'black', size: 'M', quantity: 3 }],
    ['Hello', { intent: 'greeting' }],
    ['Thank you', { intent: 'thanks' }],
    ['The weather is lovely today', { intent: 'unknown' }],
  ])('%s', (text, expected) => {
    expect(parseUtterance(text)).toMatchObject(expected);
  });

  it('does not read percentages or sizes as quantities', () => {
    expect(parseUtterance('Can I get 10% discount').quantity).toBeUndefined();
    expect(parseUtterance('I want the blue shirt in size L').quantity).toBeUndefined();
  });

  it('distinguishes t-shirts from shirts', () => {
    expect(parseUtterance('Do you have t-shirts?').category).toBe('t-shirt');
    expect(parseUtterance('Do you have shirts?').category).toBe('shirt');
  });
});

describe('product intent takes priority over greetings, thanks and goodbyes', () => {
  it('reads the reported message as a budget product search, not gratitude', () => {
    expect(parseUtterance('Hi thank you I want to buy a leather jacket and my budget is 2000 rupees Max')).toEqual({
      intent: 'product_search', category: 'jacket', material: 'leather', maxBudgetPaise: 200_000,
    });
  });

  it.each([
    ['Hi, thank you. I want to buy a leather jacket.', { intent: 'add_to_cart', category: 'jacket' }],
    ['I want to buy a leather jacket.', { intent: 'add_to_cart', category: 'jacket' }],
    ['My budget is 2000 rupees maximum.', { intent: 'product_search', maxBudgetPaise: 200_000 }],
    ['Show me leather jackets under ₹2,000.', { intent: 'product_search', category: 'jacket', maxBudgetPaise: 200_000 }],
    ['Show me leather jackets under Rs. 2,000', { intent: 'product_search', category: 'jacket', maxBudgetPaise: 200_000 }],
    ['Do you have a jacket within my budget?', { intent: 'product_search', category: 'jacket', mentionsBudget: true }],
    ['Find something cheaper than 2000.', { intent: 'product_search', maxBudgetPaise: 200_000 }],
    ['Do you have a jacket in black?', { intent: 'product_search', category: 'jacket', colour: 'black' }],
    ['Thanks! Anything under 1.5k?', { intent: 'product_search', maxBudgetPaise: 150_000 }],
    ['Hello, I want to buy something', { intent: 'product_search' }],
    ['Thanks, I need two black jackets in size L under 2000', { intent: 'add_to_cart', category: 'jacket', colour: 'black', size: 'L', quantity: 2 }],
    ['Thanks, that\'s all. Goodbye.', { intent: 'farewell' }],
    ['Bye', { intent: 'farewell' }],
  ])('%s', (text, expected) => {
    const parsed = parseUtterance(text);
    expect(parsed).toMatchObject(expected);
  });

  it('never classifies a product or budget request as thanks or farewell', () => {
    for (const text of [
      'Hi, thank you. I want to buy a leather jacket.',
      'Thank you! Show me leather jackets under ₹2,000.',
      'Thanks, my budget is 2000 rupees maximum.',
      'Thank you, do you have a jacket in black? Bye',
      'Okay thanks, find something cheaper than 2000, then goodbye',
    ]) {
      expect(['thanks', 'farewell', 'greeting', 'unknown']).not.toContain(parseUtterance(text).intent);
    }
  });

  it('keeps budgets apart from quantities, percentages and discounts', () => {
    expect(parseUtterance('Show me jackets under 2000').quantity).toBeUndefined();
    expect(parseUtterance('Can I get less than 10 percent discount?')).toMatchObject({ intent: 'discount_request', discountBps: 1000 });
    expect(parseUtterance('Can I get less than 10 percent discount?').maxBudgetPaise).toBeUndefined();
    expect(parseUtterance('Shirts under 999.50 rupees').maxBudgetPaise).toBe(99_950);
  });
});

describe('recommendation intent', () => {
  it.each([
    ['Can you recommend a jacket under 2000?', { intent: 'recommendation', category: 'jacket', maxBudgetPaise: 200_000 }],
    ['Suggest something for a wedding', { intent: 'recommendation', use: 'wedding' }],
    ['What do you recommend for winter in black, size L?', { intent: 'recommendation', use: 'winter', colour: 'black', size: 'L' }],
    ['Which one is best?', { intent: 'recommendation' }],
    ['Thanks! Recommend something formal for office', { intent: 'recommendation', use: 'formal' }],
  ])('%s', (text, expected) => {
    expect(parseUtterance(text)).toMatchObject(expected);
  });

  it('leaves existing intents alone', () => {
    expect(parseUtterance('I want to buy a jacket for winter').intent).toBe('add_to_cart');
    expect(parseUtterance('Find something cheaper than 2000.').intent).toBe('product_search');
    expect(parseUtterance('Can I get a 10 percent discount?').intent).toBe('discount_request');
    expect(parseUtterance('Thanks, that\'s all. Goodbye.').intent).toBe('farewell');
  });
});

describe('context intents', () => {
  it.each([
    ['Show me other options', { intent: 'more_options' }],
    ['Any other options?', { intent: 'more_options' }],
    ['Show me other jackets', { intent: 'more_options', category: 'jacket' }],
    ['Anything else?', { intent: 'more_options' }],
    ['I want an XL', { intent: 'size_request', size: 'XL', wantsToBuy: true }],
    ['XL size please', { intent: 'size_request', size: 'XL' }],
    ['The black one in XL', { intent: 'size_request', size: 'XL', colour: 'black' }],
    ['Do you have XL?', { intent: 'stock_check', size: 'XL' }],
    ['Any colour is fine, show me jackets', { intent: 'product_search', category: 'jacket', clearColour: true }],
    ['No budget, show me other options', { intent: 'more_options', clearBudget: true }],
  ])('%s', (text, expected) => {
    expect(parseUtterance(text)).toMatchObject(expected);
  });

  it('keeps explicit purchases and "nothing else" as before', () => {
    expect(parseUtterance('I want two more blue shirts in size L')).toMatchObject({ intent: 'add_to_cart', quantity: 2 });
    expect(parseUtterance('Nothing else').intent).toBe('prepare_order');
    expect(parseUtterance('What colours do you have in kurtis?').intent).toBe('colour_enquiry');
  });
});


describe('a greeting followed by a question is not just a greeting', () => {
  it.each(['Hello', 'Hi!', 'Hello there', 'Hi SAM', 'Good morning', 'Namaste ji', 'Vanakkam', 'hey hey'])('"%s" is a greeting', (text) => {
    expect(parseUtterance(text)).toEqual({ intent: 'greeting' });
  });

  // Production report: each of these was answered with the welcome message again.
  it.each([
    'Hi, is the Cardivan in stock?',
    'Hi, do you have sweaters?',
    'Hello, what are your opening hours?',
    'Good morning, what do you sell?',
    'Hey, where is your shop?',
  ])('"%s" is not a greeting', (text) => {
    expect(parseUtterance(text).intent).not.toBe('greeting');
  });

  it('still reads product requests that open with a greeting', () => {
    expect(parseUtterance('Hi, do you have coats?', { categories: ['coat'], colours: [] })).toMatchObject({ intent: 'product_search', category: 'coat' });
  });
});

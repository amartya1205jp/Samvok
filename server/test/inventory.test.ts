import { describe, expect, it } from 'vitest';
import { transaction } from '../src/db/connection';
import { openTestDatabase } from './fixtures/demoStore';
import { createProduct, decrementStock, listProducts, updateProduct } from '../src/services/inventory';
import { addToCart, createSession, setCartQuantity } from '../src/services/sessions';
import { productId, stockOf } from './helpers';

describe('seed data', () => {
  it('seeds the documented example products', () => {
    const db = openTestDatabase();
    const blue = listProducts(db, { category: 'shirt', colour: 'blue' });
    const bySize = Object.fromEntries(blue.map((p) => [p.size, p]));
    expect(bySize.M).toMatchObject({ pricePaise: 80000, stock: 8 });
    expect(bySize.L).toMatchObject({ pricePaise: 80000, stock: 5 });
    expect(bySize.XL).toMatchObject({ pricePaise: 80000, stock: 3 });
    expect(listProducts(db, { category: 'trousers', colour: 'black', size: 'L' })[0]).toMatchObject({ pricePaise: 120000, stock: 6 });
  });

  it('is idempotent across re-opens of the same file', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'samvok-')), 'test.db');
    const a = openTestDatabase(file);
    const count = (a.prepare('SELECT COUNT(*) n FROM products').get() as { n: number }).n;
    updateProduct(a, productId(a, 'SHIR-BLU-M'), { stock: 1 }, 'test');
    a.close();
    const b = openTestDatabase(file);
    expect((b.prepare('SELECT COUNT(*) n FROM products').get() as { n: number }).n).toBe(count);
    expect(stockOf(b, 'SHIR-BLU-M')).toBe(1); // persisted, not re-seeded
    b.close();
  });
});

describe('stock enforcement', () => {
  it('decrements stock atomically and never below zero', () => {
    const db = openTestDatabase();
    const id = productId(db, 'SHIR-BLU-XL'); // 3 in stock
    decrementStock(db, id, 2);
    expect(stockOf(db, 'SHIR-BLU-XL')).toBe(1);
    expect(() => decrementStock(db, id, 2)).toThrow(/Only 1/);
    expect(stockOf(db, 'SHIR-BLU-XL')).toBe(1);
  });

  it('rolls back every decrement when one line fails inside a transaction', () => {
    const db = openTestDatabase();
    const m = productId(db, 'SHIR-BLU-M');
    const xl = productId(db, 'SHIR-BLU-XL');
    expect(() => transaction(db, () => { decrementStock(db, m, 2); decrementStock(db, xl, 99); })).toThrow();
    expect(stockOf(db, 'SHIR-BLU-M')).toBe(8);
  });

  it('rejects invalid prices and stock via service validation', () => {
    const db = openTestDatabase();
    const id = productId(db, 'SHIR-BLU-M');
    expect(() => updateProduct(db, id, { pricePaise: 799.5 }, 't')).toThrow(/paise/);
    expect(() => updateProduct(db, id, { stock: -1 }, 't')).toThrow(/Stock/);
    // Category, colour, size and material together identify a product (the blue M shirt is recorded as cotton).
    expect(() => createProduct(db, { sku: 'X-1', name: 'X', category: 'shirt', colour: 'blue', size: 'M', material: '100% Cotton', pricePaise: 100, stock: 1 }, 't')).toThrow(/already exists/);
  });

  it('cart cannot exceed available stock', () => {
    const db = openTestDatabase();
    const { session } = createSession(db, 'hi-IN');
    const l = productId(db, 'SHIR-BLU-L'); // 5
    addToCart(db, session.id, l, 3);
    expect(() => addToCart(db, session.id, l, 3)).toThrow(/Only 5/);
    expect(setCartQuantity(db, session.id, l, 5).cart).toEqual([{ productId: l, quantity: 5 }]);
    expect(setCartQuantity(db, session.id, l, 0).cart).toEqual([]);
    const s = productId(db, 'SHIR-BLU-S'); // 0 in stock
    expect(() => addToCart(db, session.id, s, 1)).toThrow(/Only 0/);
  });

  it('inactive products are hidden and cannot be added', () => {
    const db = openTestDatabase();
    const id = productId(db, 'SARE-RED-FS');
    updateProduct(db, id, { active: false }, 't');
    expect(listProducts(db, { category: 'saree' })).toHaveLength(0);
    const { session } = createSession(db, 'en-IN');
    expect(() => addToCart(db, session.id, id, 1)).toThrow(/not available/);
  });
});

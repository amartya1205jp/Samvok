import type { DatabaseSync } from 'node:sqlite';
import { openDatabase, type Db } from '../../src/db/connection';
import { nowIso } from '../../src/lib/time';
import { materialKey } from '../../../shared/materials';

/**
 * TEST FIXTURE ONLY. A small demo clothing store used by the automated tests.
 * Production databases start empty and are set up through onboarding.
 */

interface SeedProduct {
  category: string;
  colour: string;
  name: string;
  names: Record<string, string>;
  /** Recorded by the "owner" of this fixture. Products without one have no material recorded. */
  material?: string;
  pricePaise: number;
  sizes: [size: string, stock: number][];
}

/** A small, realistic clothing store. Prices are integer paise. */
export const SEED_PRODUCTS: SeedProduct[] = [
  {
    category: 'shirt', colour: 'blue', name: 'Blue Cotton Shirt', material: 'Cotton',
    names: { 'en-IN': 'Blue Cotton Shirt', 'hi-IN': 'नीली कॉटन शर्ट', 'ta-IN': 'நீல பருத்தி சட்டை' },
    pricePaise: 80000, sizes: [['S', 0], ['M', 8], ['L', 5], ['XL', 3]],
  },
  {
    category: 'shirt', colour: 'white', name: 'White Formal Shirt',
    names: { 'en-IN': 'White Formal Shirt', 'hi-IN': 'सफ़ेद फ़ॉर्मल शर्ट', 'ta-IN': 'வெள்ளை ஃபார்மல் சட்டை' },
    pricePaise: 75000, sizes: [['M', 10], ['L', 7], ['XL', 2]],
  },
  {
    category: 'trousers', colour: 'black', name: 'Black Trousers',
    names: { 'en-IN': 'Black Trousers', 'hi-IN': 'काली पैंट', 'ta-IN': 'கருப்பு பேன்ட்' },
    pricePaise: 120000, sizes: [['M', 4], ['L', 6], ['XL', 2]],
  },
  {
    category: 'jeans', colour: 'blue', name: 'Blue Denim Jeans', material: 'Denim',
    names: { 'en-IN': 'Blue Denim Jeans', 'hi-IN': 'नीली डेनिम जींस', 'ta-IN': 'நீல டெனிம் ஜீன்ஸ்' },
    pricePaise: 149900, sizes: [['M', 5], ['L', 4], ['XL', 0]],
  },
  {
    category: 'kurta', colour: 'maroon', name: 'Maroon Cotton Kurta', material: '100% cotton',
    names: { 'en-IN': 'Maroon Cotton Kurta', 'hi-IN': 'मैरून कॉटन कुर्ता', 'ta-IN': 'மெரூன் பருத்தி குர்தா' },
    pricePaise: 110000, sizes: [['M', 5], ['L', 4], ['XL', 1]],
  },
  {
    category: 'kurti', colour: 'green', name: 'Green Printed Kurti',
    names: { 'en-IN': 'Green Printed Kurti', 'hi-IN': 'हरी प्रिंटेड कुर्ती', 'ta-IN': 'பச்சை பிரிண்டட் குர்தி' },
    pricePaise: 90000, sizes: [['S', 6], ['M', 7], ['L', 3]],
  },
  {
    category: 'saree', colour: 'red', name: 'Red Silk Saree', material: 'Pure Silk',
    names: { 'en-IN': 'Red Silk Saree', 'hi-IN': 'लाल सिल्क साड़ी', 'ta-IN': 'சிவப்பு பட்டுப் புடவை' },
    pricePaise: 350000, sizes: [['Free Size', 3]],
  },
  {
    category: 't-shirt', colour: 'black', name: 'Black Round-neck T-shirt',
    names: { 'en-IN': 'Black Round-neck T-shirt', 'hi-IN': 'काली राउंड-नेक टी-शर्ट', 'ta-IN': 'கருப்பு ரவுண்ட்-நெக் டி-ஷர்ட்' },
    pricePaise: 49900, sizes: [['S', 9], ['M', 12], ['L', 10], ['XL', 6]],
  },
  {
    category: 'jacket', colour: 'black', name: 'Black Leather Jacket', material: 'Genuine leather',
    names: { 'en-IN': 'Black Leather Jacket', 'hi-IN': 'काली लेदर जैकेट', 'ta-IN': 'கருப்பு லெதர் ஜாக்கெட்' },
    pricePaise: 189900, sizes: [['M', 3], ['L', 4], ['XL', 2]],
  },
  {
    category: 'jacket', colour: 'brown', name: 'Brown Leather Jacket', material: 'Leather',
    names: { 'en-IN': 'Brown Leather Jacket', 'hi-IN': 'भूरी लेदर जैकेट', 'ta-IN': 'பழுப்பு லெதர் ஜாக்கெட்' },
    pricePaise: 199900, sizes: [['M', 2], ['L', 3], ['XL', 0]],
  },
  {
    category: 'jacket', colour: 'tan', name: 'Tan Biker Leather Jacket', material: 'Leather',
    names: { 'en-IN': 'Tan Biker Leather Jacket', 'hi-IN': 'टैन बाइकर लेदर जैकेट', 'ta-IN': 'டான் பைக்கர் லெதர் ஜாக்கெட்' },
    pricePaise: 349900, sizes: [['M', 1], ['L', 2], ['XL', 1]],
  },
];

const CATEGORY_CODES: Record<string, string> = {
  shirt: 'SHIR', trousers: 'TROU', jeans: 'JEAN', kurta: 'KRTA', kurti: 'KRTI', saree: 'SARE', 't-shirt': 'TSHI', jacket: 'JCKT',
};

export function skuFor(p: Pick<SeedProduct, 'category' | 'colour'>, size: string): string {
  const s = size === 'Free Size' ? 'FS' : size;
  const code = CATEGORY_CODES[p.category] ?? p.category.replace(/[^a-z]/g, '').slice(0, 4).toUpperCase();
  return `${code}-${p.colour.slice(0, 3).toUpperCase()}-${s}`;
}

/** Inserts the demo store and products when missing. Idempotent. */
export function seedDemoStore(db: DatabaseSync): { seeded: boolean } {
  const hasSettings = db.prepare('SELECT COUNT(*) AS n FROM store_settings').get() as { n: number };
  const now = nowIso();
  let seeded = false;

  if (hasSettings.n === 0) {
    db.prepare(
      `INSERT INTO store_settings (id, name, tagline, shopkeeper_language, default_customer_language, max_discount_bps, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?)`,
    ).run('Sharma Cloth House', 'Quality clothing since 1998 · Karol Bagh, New Delhi', 'hi-IN', 'ta-IN', 1000, now);
    seeded = true;
  }

  const insert = db.prepare(
    `INSERT INTO products (sku, name, names_json, category, colour, size, material, material_key, price_paise, stock, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?) ON CONFLICT(sku) DO NOTHING`,
  );
  const added: string[] = [];
  for (const p of SEED_PRODUCTS) {
    for (const [size, stock] of p.sizes) {
      const sku = skuFor(p, size);
      const r = insert.run(sku, p.name, JSON.stringify(p.names), p.category, p.colour, size, p.material ?? null, materialKey(p.material) ?? '', p.pricePaise, stock, now, now);
      if (r.changes > 0) added.push(sku);
    }
  }
  if (added.length) seeded = true;

  if (seeded) {
    db.prepare(
      `INSERT INTO audit_logs (actor, action, entity_type, entity_id, details_json, created_at) VALUES ('system', 'test.fixture_seeded', 'store', '1', ?, ?)`,
    ).run(JSON.stringify({ productsAdded: added.length }), now);
  }
  return { seeded };
}

/** Opens a database (in memory by default) with the demo fixture loaded. */
export function openTestDatabase(file = ':memory:'): Db {
  const db = openDatabase(file);
  seedDemoStore(db);
  return db;
}

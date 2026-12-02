import type { Db } from '../db/connection';
import type { LanguageCode, Product } from '../../../shared/types';
import { materialDisplay, materialKey } from '../../../shared/materials';
import { AppError } from '../lib/errors';
import { nowIso } from '../lib/time';
import { recordAudit } from './audit';

interface ProductRow {
  id: number; sku: string; name: string; names_json: string; category: string; colour: string; size: string;
  material: string | null; material_key: string; price_paise: number; stock: number; active: number;
}

export function mapProduct(r: ProductRow): Product {
  return {
    id: r.id,
    sku: r.sku,
    name: r.name,
    names: JSON.parse(r.names_json) as Partial<Record<LanguageCode, string>>,
    category: r.category,
    colour: r.colour,
    size: r.size,
    material: r.material,
    materialKey: r.material_key || null,
    pricePaise: r.price_paise,
    stock: r.stock,
    active: r.active === 1,
  };
}

export interface ProductFilter {
  category?: string;
  colour?: string;
  size?: string;
  /** Normalised material ("cotton"). Products without a recorded material never match. */
  material?: string;
  includeInactive?: boolean;
  search?: string;
}

const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'Free Size'];
const sizeRank = (s: string) => {
  const i = SIZE_ORDER.indexOf(s);
  return i === -1 ? 99 : i;
};

export function listProducts(db: Db, filter: ProductFilter = {}): Product[] {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (!filter.includeInactive) where.push('active = 1');
  if (filter.category) { where.push('category = ?'); params.push(filter.category); }
  if (filter.colour) { where.push('colour = ?'); params.push(filter.colour); }
  if (filter.size) { where.push('size = ? COLLATE NOCASE'); params.push(filter.size); }
  if (filter.material) { where.push('material_key = ?'); params.push(materialKey(filter.material) ?? filter.material); }
  if (filter.search) { where.push('(name LIKE ? OR sku LIKE ? OR category LIKE ? OR material LIKE ?)'); const q = `%${filter.search}%`; params.push(q, q, q, q); }
  const sql = `SELECT * FROM products ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY category, colour, material_key, id`;
  const rows = db.prepare(sql).all(...params) as unknown as ProductRow[];
  return rows.map(mapProduct).sort((a, b) =>
    a.category.localeCompare(b.category) || a.colour.localeCompare(b.colour)
    || (a.materialKey ?? '').localeCompare(b.materialKey ?? '') || sizeRank(a.size) - sizeRank(b.size));
}

export function getProduct(db: Db, id: number): Product {
  const row = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as unknown as ProductRow | undefined;
  if (!row) throw new AppError('NOT_FOUND', `Product ${id} not found`);
  return mapProduct(row);
}

export function getProductsByIds(db: Db, ids: number[]): Map<number, Product> {
  const map = new Map<number, Product>();
  if (ids.length === 0) return map;
  const unique = [...new Set(ids)];
  const rows = db.prepare(`SELECT * FROM products WHERE id IN (${unique.map(() => '?').join(',')})`).all(...unique) as unknown as ProductRow[];
  for (const r of rows) map.set(r.id, mapProduct(r));
  return map;
}

export interface NewProductInput {
  /** Optional: generated from category, colour and size when omitted. */
  sku?: string; name: string; names?: Partial<Record<LanguageCode, string>>;
  category: string; colour: string; size: string; pricePaise: number; stock: number;
  /** Optional, as the owner writes it ("cotton", "Genuine leather"). Omitted or empty = not recorded. */
  material?: string | null;
}

/** Validates an owner-entered material: [display, key], or [null, ''] when not recorded. */
function materialColumns(raw: string | null | undefined): [string | null, string] {
  const display = materialDisplay(raw);
  if (!display) return [null, ''];
  const key = materialKey(display);
  if (!key) throw new AppError('VALIDATION_ERROR', 'Enter a material such as "cotton", or leave it empty');
  return [display, key];
}

const DUPLICATE_MESSAGE = 'A product with this SKU, or with this category, colour, size and material, already exists';

function assertMoneyAndStock(pricePaise?: number, stock?: number) {
  if (pricePaise !== undefined && (!Number.isSafeInteger(pricePaise) || pricePaise <= 0)) {
    throw new AppError('VALIDATION_ERROR', 'Price must be a positive whole number of paise');
  }
  if (stock !== undefined && (!Number.isSafeInteger(stock) || stock < 0)) {
    throw new AppError('VALIDATION_ERROR', 'Stock must be a non-negative whole number');
  }
}

/** A readable, unique SKU such as SHIR-BLU-M (with -2, -3… if taken). */
export function generateSku(db: Db, category: string, colour: string, size: string): string {
  const part = (s: string, n: number) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, n) || 'X';
  const base = `${part(category, 4)}-${part(colour, 3)}-${part(size === 'Free Size' ? 'FS' : size, 4)}`;
  const taken = (sku: string) => !!db.prepare('SELECT 1 FROM products WHERE sku = ?').get(sku);
  if (!taken(base)) return base;
  for (let i = 2; i < 1000; i++) if (!taken(`${base}-${i}`)) return `${base}-${i}`;
  throw new AppError('CONFLICT', 'Could not generate a unique SKU');
}

export function createProduct(db: Db, input: NewProductInput, actor: string): Product {
  assertMoneyAndStock(input.pricePaise, input.stock);
  const now = nowIso();
  const category = input.category.trim().toLowerCase();
  const colour = input.colour.trim().toLowerCase();
  const size = input.size.trim();
  const [material, key] = materialColumns(input.material);
  const sku = input.sku?.trim() || generateSku(db, category, colour, size);
  try {
    const res = db.prepare(
      `INSERT INTO products (sku, name, names_json, category, colour, size, material, material_key, price_paise, stock, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run(sku, input.name.trim(), JSON.stringify(input.names ?? {}), category, colour, size, material, key, input.pricePaise, input.stock, now, now);
    const product = getProduct(db, Number(res.lastInsertRowid));
    recordAudit(db, { actor, action: 'product.created', entityType: 'product', entityId: product.id, details: product });
    return product;
  } catch (err) {
    if (err instanceof Error && /UNIQUE/.test(err.message)) {
      throw new AppError('CONFLICT', DUPLICATE_MESSAGE);
    }
    throw err;
  }
}

export interface ProductPatch {
  name?: string; pricePaise?: number; stock?: number; active?: boolean; names?: Partial<Record<LanguageCode, string>>;
  /** A new material, or null/empty to mark it as not recorded. */
  material?: string | null;
}

export function updateProduct(db: Db, id: number, patch: ProductPatch, actor: string): Product {
  assertMoneyAndStock(patch.pricePaise, patch.stock);
  const before = getProduct(db, id);
  const { material: materialPatch, ...rest } = patch;
  const next = { ...before, ...rest };
  const [material, key] = materialPatch !== undefined ? materialColumns(materialPatch) : [before.material, before.materialKey ?? ''];
  try {
    db.prepare('UPDATE products SET name = ?, names_json = ?, material = ?, material_key = ?, price_paise = ?, stock = ?, active = ?, updated_at = ? WHERE id = ?').run(
      next.name, JSON.stringify(next.names), material, key, next.pricePaise, next.stock, next.active ? 1 : 0, nowIso(), id,
    );
  } catch (err) {
    if (err instanceof Error && /UNIQUE/.test(err.message)) throw new AppError('CONFLICT', DUPLICATE_MESSAGE);
    throw err;
  }
  const after = getProduct(db, id);
  recordAudit(db, {
    actor, action: 'product.updated', entityType: 'product', entityId: id,
    details: { before: { pricePaise: before.pricePaise, stock: before.stock, active: before.active, name: before.name, material: before.material }, changes: patch },
  });
  return after;
}

/**
 * Atomically removes stock. Fails rather than going negative.
 * Must be called inside a transaction when part of a larger operation.
 */
export function decrementStock(db: Db, productId: number, quantity: number): void {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) throw new AppError('VALIDATION_ERROR', 'Quantity must be a positive integer');
  const res = db.prepare('UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ? AND active = 1 AND stock >= ?').run(quantity, nowIso(), productId, quantity);
  if (Number(res.changes) !== 1) {
    const p = getProduct(db, productId);
    throw new AppError('INSUFFICIENT_STOCK', `Only ${p.stock} of ${p.name} (${p.size}) in stock`, { productId, available: p.stock, requested: quantity });
  }
}

export function incrementStock(db: Db, productId: number, quantity: number): void {
  db.prepare('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?').run(quantity, nowIso(), productId);
}

export function localisedName(product: Product, lang: LanguageCode): string {
  return product.names[lang] ?? product.name;
}

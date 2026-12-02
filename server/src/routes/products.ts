import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context';
import { LANGUAGE_CODES } from '../../../shared/languages';
import { MATERIAL_MAX_LENGTH } from '../../../shared/materials';
import { requireOwner } from '../middleware/auth';
import { actorName } from '../services/auth';
import { createProduct, getProduct, listProducts, updateProduct } from '../services/inventory';
import { idParam } from './schemas';

const names = z.partialRecord(z.enum(LANGUAGE_CODES), z.string().trim().min(1).max(80));
/** Optional; empty or null means the material is not recorded. */
const material = z.string().trim().max(MATERIAL_MAX_LENGTH).nullable();

export function productRoutes(ctx: AppContext): Router {
  const r = Router();

  const query = z.object({
    category: z.string().trim().toLowerCase().max(40).optional(),
    colour: z.string().trim().toLowerCase().max(40).optional(),
    size: z.string().trim().max(20).optional(),
    material: z.string().trim().toLowerCase().max(MATERIAL_MAX_LENGTH).optional(),
    search: z.string().trim().max(60).optional(),
    includeInactive: z.enum(['1', 'true']).optional(),
  });

  r.get('/', (req, res) => {
    const q = query.parse(req.query);
    const includeInactive = !!q.includeInactive && !!req.auth.staff;
    res.json({ products: listProducts(ctx.db, { ...q, includeInactive }) });
  });

  r.get('/:id', (req, res) => {
    const { id } = idParam.parse(req.params);
    res.json({ product: getProduct(ctx.db, id) });
  });

  const create = z.strictObject({
    sku: z.string().trim().min(2).max(30).regex(/^[A-Za-z0-9-]+$/).optional(),
    name: z.string().trim().min(1).max(80),
    names: names.optional(),
    category: z.string().trim().min(1).max(40),
    colour: z.string().trim().min(1).max(40),
    size: z.string().trim().min(1).max(20),
    material: material.optional(),
    pricePaise: z.number().int().positive().max(100_000_000),
    stock: z.number().int().min(0).max(100_000),
  });
  r.post('/', requireOwner, (req, res) => {
    res.status(201).json({ product: createProduct(ctx.db, create.parse(req.body), actorName(req.auth.staff)) });
  });

  const patch = z.strictObject({
    name: z.string().trim().min(1).max(80).optional(),
    names: names.optional(),
    pricePaise: z.number().int().positive().max(100_000_000).optional(),
    stock: z.number().int().min(0).max(100_000).optional(),
    active: z.boolean().optional(),
    material: material.optional(),
  });
  r.patch('/:id', requireOwner, (req, res) => {
    const { id } = idParam.parse(req.params);
    res.json({ product: updateProduct(ctx.db, id, patch.parse(req.body), actorName(req.auth.staff)) });
  });

  return r;
}

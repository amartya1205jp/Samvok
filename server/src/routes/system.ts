import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context';
import type { HealthResponse, SetupStatus } from '../../../shared/types';
import { LANGUAGES } from '../../../shared/languages';
import { MATERIAL_MAX_LENGTH } from '../../../shared/materials';
import { transaction } from '../db/connection';
import { AppError } from '../lib/errors';
import { requireOwner } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { listAudit } from '../services/audit';
import { actorName, countActiveOwners, createStaffAccount, legacyPinActive, openSession } from '../services/auth';
import { createProduct } from '../services/inventory';
import { rebuildKnowledgeIndex } from '../sam/knowledge';
import { createStore, findStoreSettings, updateStoreSettings } from '../services/store';
import { languageCode } from './schemas';

const pin = z.string().regex(/^\d{4,8}$/, 'PIN must be 4–8 digits');
const text = (max: number) => z.string().trim().max(max);

export function setupStatus(ctx: AppContext): SetupStatus {
  const store = findStoreSettings(ctx.db);
  return { setupRequired: !store, hasOwnerAccount: countActiveOwners(ctx.db) > 0, legacyPin: legacyPinActive(ctx.db) };
}

export function systemRoutes(ctx: AppContext): Router {
  const r = Router();

  r.get('/health', (_req, res) => {
    ctx.db.prepare('SELECT 1').get();
    const body: HealthResponse = {
      status: 'ok', database: 'ok', voice: ctx.voice.status(), reasoning: ctx.reasoning.status(), setup: setupStatus(ctx), version: '0.2.0',
    };
    res.json(body);
  });

  /** Public store details. On a fresh database `store` is null and setup is required. */
  r.get('/store', (_req, res) => {
    const status = setupStatus(ctx);
    res.json({ store: findStoreSettings(ctx.db), languages: LANGUAGES, demoAuth: status.legacyPin && ctx.config.usingDemoPin, setup: status });
  });

  const storePatch = z.strictObject({
    name: text(80).min(1).optional(),
    tagline: text(160).optional(),
    address: text(200).optional(),
    phone: text(40).optional(),
    openingHours: text(120).optional(),
    shopkeeperLanguage: languageCode.optional(),
    defaultCustomerLanguage: languageCode.optional(),
    maxDiscountBps: z.number().int().min(0).max(5000).optional(),
    lowStockThreshold: z.number().int().min(0).max(1000).optional(),
    shopkeepersCanApproveDiscounts: z.boolean().optional(),
    samReasoning: z.enum(['auto', 'deterministic']).optional(),
  });
  r.patch('/store', requireOwner, (req, res) => {
    const store = updateStoreSettings(ctx.db, storePatch.parse(req.body), actorName(req.auth.staff));
    rebuildKnowledgeIndex(ctx.db);
    res.json({ store });
  });

  r.get('/audit-logs', requireOwner, (req, res) => {
    const limit = z.coerce.number().int().min(1).max(500).catch(100).parse(req.query.limit);
    res.json({ entries: listAudit(ctx.db, limit) });
  });

  r.get('/setup/status', (_req, res) => res.json(setupStatus(ctx)));

  const setupBody = z.strictObject({
    business: z.strictObject({
      name: text(80).min(1, 'Enter the shop name'),
      tagline: text(160).default(''),
      address: text(200).default(''),
      phone: text(40).default(''),
      openingHours: text(120).default(''),
    }),
    owner: z.strictObject({ name: text(60).min(1, 'Enter the owner name'), pin }),
    defaultCustomerLanguage: languageCode,
    shopkeeperLanguage: languageCode,
    maxDiscountBps: z.number().int().min(0).max(5000),
    shopkeepersCanApproveDiscounts: z.boolean(),
    lowStockThreshold: z.number().int().min(0).max(1000).default(3),
    products: z.array(z.strictObject({
      name: text(80).min(1),
      category: text(40).min(1),
      colour: text(40).min(1),
      size: text(20).min(1),
      material: text(MATERIAL_MAX_LENGTH).nullable().optional(),
      pricePaise: z.number().int().positive().max(100_000_000),
      stock: z.number().int().min(0).max(100_000),
    })).max(200).default([]),
    employees: z.array(z.strictObject({ name: text(60).min(1), pin })).max(20).default([]),
  });

  /**
   * First-run setup: creates the shop, the owner account, any products and employees
   * in one transaction, then signs the owner in. Only possible on an empty database.
   */
  r.post('/setup', rateLimit({ windowMs: 60_000, max: 10, key: 'setup' }), (req, res) => {
    if (!setupStatus(ctx).setupRequired) throw new AppError('CONFLICT', 'This shop is already set up');
    const body = setupBody.parse(req.body);
    const result = transaction(ctx.db, () => {
      const store = createStore(ctx.db, {
        ...body.business,
        shopkeeperLanguage: body.shopkeeperLanguage,
        defaultCustomerLanguage: body.defaultCustomerLanguage,
        maxDiscountBps: body.maxDiscountBps,
        lowStockThreshold: body.lowStockThreshold,
        shopkeepersCanApproveDiscounts: body.shopkeepersCanApproveDiscounts,
        samReasoning: 'auto',
      }, 'setup');
      const owner = createStaffAccount(ctx.db, { name: body.owner.name, role: 'owner', pin: body.owner.pin }, 'setup');
      for (const e of body.employees) createStaffAccount(ctx.db, { name: e.name, role: 'shopkeeper', pin: e.pin }, `owner:${owner.name}`);
      for (const p of body.products) createProduct(ctx.db, p, `owner:${owner.name}`);
      const staff = { role: 'owner' as const, accountId: owner.id, name: owner.name, legacy: false };
      return { store, staff, ...openSession(ctx.db, ctx.config, staff) };
    });
    rebuildKnowledgeIndex(ctx.db);
    res.status(201).json(result);
  });

  /** A shop from before accounts existed: the owner (signed in with the shared PIN) creates a real owner account. */
  r.post('/setup/owner-account', requireOwner, (req, res) => {
    if (!legacyPinActive(ctx.db)) throw new AppError('CONFLICT', 'Owner accounts already exist. Manage them under Employees.');
    const body = z.strictObject({ name: text(60).min(1), pin }).parse(req.body);
    const owner = createStaffAccount(ctx.db, { name: body.name, role: 'owner', pin: body.pin }, 'owner');
    const staff = { role: 'owner' as const, accountId: owner.id, name: owner.name, legacy: false };
    res.status(201).json({ staff, ...openSession(ctx.db, ctx.config, staff) });
  });

  return r;
}

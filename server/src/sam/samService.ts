import crypto from 'node:crypto';
import type { AppConfig } from '../config';
import type { Db } from '../db/connection';
import { transaction } from '../db/connection';
import type { LanguageCode, Product, SamAction, SamProposalResult, SamProposalView, SamTurnResponse, StaffIdentity, StoreSettings } from '../../../shared/types';
import { getLanguage } from '../../../shared/languages';
import { formatPaise } from '../../../shared/money';
import { AppError } from '../lib/errors';
import { nowIso } from '../lib/time';
import type { AuthContext } from '../middleware/auth';
import { normaliseTranscript } from '../conversation/normalize';
import { catalogueVocabulary, type CatalogueVocabulary } from '../conversation/vocabulary';
import type { ReasoningService } from '../reasoning/reasoningService';
import { inventoryWarnings, ordersToday } from '../services/analytics';
import { recordAudit } from '../services/audit';
import { actorName } from '../services/auth';
import { createProduct, getProduct, listProducts, updateProduct } from '../services/inventory';
import { listOrders } from '../services/orders';
import { findStoreSettings } from '../services/store';
import type { VoiceService } from '../voice/voiceService';
import { searchKnowledge, toFtsQuery, type KnowledgeHit } from './knowledge';
import { parseUtterance } from '../conversation/intent';
import { DESTINATIONS, findPricePaise, interpretDeterministic, SAM_COMMAND_SCHEMA, SAM_TOOLS, validateModelCommand, type SamCommand } from './interpret';

/** The single detail SAM is waiting for while it builds an inventory change, one question at a time. */
type DraftField = 'category' | 'quantity' | 'colour' | 'size' | 'price';
interface Draft { command: SamCommand; awaiting: DraftField; expires: number }
const DRAFT_TTL_MS = 5 * 60_000;

/** Reads the awaited value from a short answer such as "M", "blue", "450 rupees" or "20". */
export function answerFor(field: DraftField, english: string, catalogue: { categories: string[]; colours: string[] }): string | number | null {
  // "2,499" is two thousand four hundred and ninety-nine, not 499: drop thousands separators first.
  const t = english.toLowerCase().replace(/₹/g, ' rs ').replace(/(\d),(?=\d)/g, '$1').replace(/(?<!\d)\.|\.(?!\d)|[!?,]/g, ' ').replace(/\s+/g, ' ').trim();
  const p = parseUtterance(english, catalogue);
  const words = t.replace(/\b(it is|its|it's|they are|size|colour|color|the|in|please|each|at)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const number = t.match(/^\D*?(\d{1,7}(?:\.\d{1,2})?)\D*$/)?.[1];
  switch (field) {
    case 'size': return p.size ?? (/^(xs|s|m|l|xl|xxl|xxxl|free size|\d{2})$/i.test(words) ? words.toUpperCase().replace('FREE SIZE', 'Free Size') : null);
    case 'colour': return p.colour ?? (/^[a-z]{3,15}( [a-z]{3,15})?$/.test(words) ? words : null);
    case 'category': return p.category ?? (/^[a-z-]{3,20}$/.test(words) ? words.replace(/e?s$/, '') : null);
    case 'price': return findPricePaise(t) ?? (number ? Math.round(Number(number) * 100) : null);
    case 'quantity': return number && /^\d+$/.test(number) ? Number(number) : null;
  }
}

const PROPOSAL_TTL_MS = 10 * 60_000;

const SYSTEM_PROMPT = `You are SAM, the Samvok Assistant Manager inside an Indian shop's business app.
Map the user's request to exactly one tool and fill its fields. Tools: ${SAM_TOOLS.join(', ')}.
- navigate: open a screen (destination). stock_query: how many of a product are in stock. list_orders: orders today or recent (period).
- low_stock: products running low. pending_approvals: waiting discount requests. help: explain how to do something or answer a policy/business question.
- propose_add_stock: the user wants to add or restock products (quantity, unitPriceRupees, category, colour, size). start_tour: a guided tour. unknown: anything else.
Rules: You never perform actions and never say anything was done. Never invent products, prices, stock, orders or policies.
Copy quantities, prices, colours and sizes exactly as the user said them; use null when not said. Category is a singular lower-case product word.
For help, set reply to at most three short sentences using ONLY the provided sources and list their ids in sourceIds; if the sources do not answer, set reply to null.
Use only these destinations: ${Object.keys(DESTINATIONS).join(', ')}.`;

interface Outcome {
  text: string;
  action?: SamAction | null;
  proposal?: SamProposalView | null;
  sources?: KnowledgeHit[];
}

const title = (s: string) => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());

export interface SamTurnInput { text: string; language: LanguageCode; page: string | null; inputMode?: 'voice' | 'text'; confidence?: number }

/**
 * SAM: interprets a request (external model when configured, deterministic rules
 * otherwise), then executes it here with permission checks and SQL. Business
 * changes are never applied directly: they become proposals that the owner must
 * confirm, and confirmation re-validates everything.
 */
export class SamService {
  private readonly drafts = new Map<string, Draft>();

  constructor(
    private readonly db: Db,
    private readonly config: AppConfig,
    private readonly voice: VoiceService,
    private readonly reasoning: ReasoningService,
  ) {}

  async turn(input: SamTurnInput, auth: AuthContext): Promise<SamTurnResponse> {
    const store = findStoreSettings(this.db);
    const vocab = catalogueVocabulary(this.db);
    const catalogue = { categories: [...new Set(vocab.categories.values())], colours: [...vocab.colours] };

    // 1. Understand the language: SAM reasons over English.
    let english: string | null = input.text;
    if (input.language !== 'en-IN') {
      const r = await this.voice.translate(input.text, input.language, 'en-IN');
      english = r.status === 'translated' || r.status === 'same-language' ? r.text : null;
    }
    const deterministicMeta = (reason: string) => ({ provider: 'deterministic' as const, model: null, fallbackReason: reason });
    if (!english) {
      const lang = getLanguage(input.language).name;
      return this.respond(input, null, 'unknown', {
        text: `Sorry, I can only understand ${lang} when the Sarvam translation service is configured. Please type in English, or ask the owner to add a Sarvam API key.`,
      }, deterministicMeta('No translation available for this language'), []);
    }

    // 2. Speech only: fix misheard catalogue words ("laser jacket" → "leather jacket").
    const corrections: { from: string; to: string }[] = [];
    if (input.inputMode === 'voice') {
      const norm = normaliseTranscript(english, vocab);
      corrections.push(...norm.corrections.map((c) => ({ from: c.from, to: c.to })));
      english = norm.text;
    }

    // 2b. Answering SAM's previous question ("What size?") continues that inventory change.
    const draftKey = auth.staff ? `acct:${auth.staff.accountId ?? 'shared'}` : null;
    const draft = draftKey ? this.drafts.get(draftKey) : undefined;
    if (draft && draftKey) {
      this.drafts.delete(draftKey);
      if (draft.expires > Date.now()) {
        if (/^\s*(cancel|stop|never ?mind|no|forget it)\b/i.test(english)) {
          return this.respond(input, english, 'propose_add_stock', { text: 'Okay, I have stopped. Nothing was changed.' }, deterministicMeta('Continuing an inventory change'), corrections);
        }
        const value = answerFor(draft.awaiting, english, catalogue);
        if (value !== null) {
          const key = draft.awaiting === 'price' ? 'unitPricePaise' : draft.awaiting;
          const command = { ...draft.command, [key]: value } as SamCommand;
          const outcome = this.proposeAddStock(command, auth.staff, vocab, draftKey);
          return this.respond(input, english, 'propose_add_stock', outcome, deterministicMeta('Continuing an inventory change'), corrections);
        }
      }
    }

    // 3. Retrieve guidance (never used for products, prices, stock or orders).
    const sources = searchKnowledge(this.db, english, 3);

    // 4. Interpret: Gemini → Groq → deterministic.
    let command: SamCommand | null = null;
    let meta: SamTurnResponse['reasoning'];
    const useModels = store?.samReasoning !== 'deterministic' && this.reasoning.status().available;
    if (useModels) {
      const outcome = await this.reasoning.generate(
        {
          system: SYSTEM_PROMPT,
          // Minimal context: no customer conversations, prices, stock or orders are sent.
          user: JSON.stringify({ request: english, page: input.page, role: auth.staff?.role ?? 'visitor', categories: catalogue.categories, colours: catalogue.colours, sources: sources.map((s) => ({ id: s.id, title: s.title, text: s.body })) }),
          schemaName: 'sam_command',
          schema: SAM_COMMAND_SCHEMA,
        },
        (raw) => validateModelCommand(raw, sources.map((s) => s.id)),
      );
      command = outcome.value;
      meta = command ? { provider: outcome.provider!, model: outcome.model, fallbackReason: null } : deterministicMeta(outcome.fallbackReason ?? 'Model output rejected');
    } else {
      meta = deterministicMeta(store?.samReasoning === 'deterministic' ? 'The owner set SAM to deterministic mode' : 'No reasoning provider configured');
    }
    command ??= interpretDeterministic(english, catalogue);

    // 5. Execute with permission checks and real data.
    const outcome = this.execute(command, english, sources, auth.staff, store, vocab, draftKey);
    return this.respond(input, english, command.tool, outcome, meta, corrections);
  }

  private async respond(input: SamTurnInput, english: string | null, tool: string, outcome: Outcome, reasoning: SamTurnResponse['reasoning'], corrections: SamTurnResponse['corrections']): Promise<SamTurnResponse> {
    let reply: SamTurnResponse['reply'] = { text: outcome.text, language: 'en-IN', translated: false };
    if (input.language !== 'en-IN') {
      const r = await this.voice.translate(outcome.text, 'en-IN', input.language);
      reply = r.status === 'translated' && r.text
        ? { text: r.text, language: input.language, translated: true }
        : { ...reply, note: `Shown in English: no ${getLanguage(input.language).name} translation is available for this reply.` };
    }
    return {
      heard: input.text,
      understood: english,
      tool,
      reply,
      action: outcome.action ?? null,
      proposal: outcome.proposal ?? null,
      sources: (outcome.sources ?? []).map((s) => ({ id: s.id, title: s.title, source: s.source })),
      reasoning,
      corrections,
    };
  }

  private nav(dest: keyof typeof DESTINATIONS, auto: boolean, staff: StaffIdentity | null): SamAction {
    // Shopkeepers handle approvals and orders on the counter screen.
    if (staff?.role === 'shopkeeper' && (dest === 'approvals' || dest === 'orders')) return { type: 'navigate', to: '/shop', label: 'Shopkeeper mode', auto };
    const d = DESTINATIONS[dest];
    return { type: 'navigate', to: d.path, label: d.label, auto };
  }

  private resolveCategory(raw: string | null, vocab: CatalogueVocabulary): string | null {
    if (!raw) return null;
    const r = raw.toLowerCase().trim();
    return vocab.categories.get(r) ?? vocab.categories.get(r.replace(/e?s$/, '')) ?? ([...vocab.categories.values()].includes(r) ? r : null);
  }

  private execute(c: SamCommand, english: string, sources: KnowledgeHit[], staff: StaffIdentity | null, store: StoreSettings | null, vocab: CatalogueVocabulary, draftKey: string | null = null): Outcome {
    const needsStore = !['navigate', 'help', 'start_tour', 'unknown'].includes(c.tool);
    if (needsStore && !store) {
      return { text: 'This shop has not been set up yet, so there is no inventory or orders to look at. The owner can start setup now.', action: this.nav('setup', false, staff) };
    }
    const staffOnly = (what: string): Outcome => ({
      text: `${what} are only visible to shop staff. Please sign in on the Shopkeeper or Owner screen first, then ask me again.`,
      action: this.nav('modes', false, staff),
    });

    switch (c.tool) {
      case 'start_tour':
        return { text: 'Welcome to Samvok. I am SAM. I will show you the three modes: Customer, Shopkeeper and Owner. You can stop the tour at any time.', action: { type: 'tour' } };

      case 'navigate': {
        const dest = c.destination ?? 'modes';
        const d = DESTINATIONS[dest];
        const gate = d.needs === 'owner' && staff?.role !== 'owner' ? ' It is in Owner mode, so you will be asked for the owner PIN.'
          : d.needs === 'staff' && !staff ? ' You will be asked for your staff PIN.' : '';
        const action = this.nav(dest, true, staff);
        return { text: `Opening ${action.type === 'navigate' ? action.label : d.label}.${gate}`, action };
      }

      case 'stock_query': {
        const category = this.resolveCategory(c.category, vocab);
        if (c.category && !category) return { text: `I could not find any ${c.category} in the inventory.` };
        const products = listProducts(this.db, { category: category ?? undefined, colour: c.colour ?? undefined, size: c.size ?? undefined });
        const desc = [c.colour, category ? (vocab.categories.has(`${category}s`) ? `${category}s` : category) : 'items', c.size && `in size ${c.size}`].filter(Boolean).join(' ');
        if (products.length === 0) return { text: `There are no ${desc} in the inventory.` };
        const units = products.reduce((s, p) => s + p.stock, 0);
        const byStyle = new Map<string, Product[]>();
        for (const p of products) byStyle.set(p.name, [...(byStyle.get(p.name) ?? []), p]);
        const lines = [...byStyle.entries()].slice(0, 4).map(([name, ps]) => `${name}: ${ps.map((p) => `${p.size} ${p.stock}`).join(', ')}`);
        const more = byStyle.size > 4 ? `, and ${byStyle.size - 4} more` : '';
        return { text: `There ${units === 1 ? 'is' : 'are'} ${units} ${desc} in stock. ${lines.join('; ')}${more}.` };
      }

      case 'list_orders': {
        if (!staff) return staffOnly('Orders');
        if (c.period === 'recent') {
          const recent = listOrders(this.db, 5);
          if (!recent.length) return { text: 'There are no orders yet.', action: this.nav('orders', false, staff) };
          return { text: `The latest orders are: ${recent.map((o) => `${o.orderNumber} for ${formatPaise(o.totalPaise)} (${o.status})`).join('; ')}.`, action: this.nav('orders', false, staff) };
        }
        const today = ordersToday(this.db, this.config.storeUtcOffsetMinutes);
        if (today.count === 0) return { text: 'There are no orders today yet.', action: this.nav('orders', false, staff) };
        const list = today.numbers.slice(0, 5).map((o) => `${o.orderNumber} for ${formatPaise(o.totalPaise)}`).join('; ');
        return { text: `Today there ${today.count === 1 ? 'is 1 order' : `are ${today.count} orders`} worth ${formatPaise(today.valuePaise)} in total: ${list}${today.count > 5 ? ', and more' : ''}.`, action: this.nav('orders', false, staff) };
      }

      case 'low_stock': {
        if (!staff) return staffOnly('Stock warnings');
        const warnings = inventoryWarnings(this.db, store!.lowStockThreshold);
        if (!warnings.length) return { text: `Nothing is running low. Every product has more than ${store!.lowStockThreshold} in stock.` };
        const out = warnings.filter((w) => w.level === 'out');
        const low = warnings.filter((w) => w.level === 'low');
        const fmt = (w: (typeof warnings)[number]) => `${w.name} size ${w.size}${w.level === 'low' ? ` (${w.stock} left)` : ''}`;
        const parts = [
          out.length && `Out of stock: ${out.slice(0, 5).map(fmt).join(', ')}${out.length > 5 ? `, and ${out.length - 5} more` : ''}.`,
          low.length && `Running low: ${low.slice(0, 5).map(fmt).join(', ')}${low.length > 5 ? `, and ${low.length - 5} more` : ''}.`,
        ].filter(Boolean);
        return { text: parts.join(' '), action: staff.role === 'owner' ? this.nav('inventory', false, staff) : null };
      }

      case 'pending_approvals': {
        if (!staff) return staffOnly('Discount requests');
        const pending = Number((this.db.prepare("SELECT COUNT(*) AS n FROM discount_requests WHERE status = 'pending'").get() as { n: number }).n);
        return {
          text: pending === 0 ? 'There are no discount requests waiting.' : `${pending} discount request${pending === 1 ? ' is' : 's are'} waiting for a decision.`,
          action: this.nav('approvals', pending > 0, staff),
        };
      }

      case 'help': {
        const relevant = sources.filter((s) => isRelevant(s, english));
        const cited = c.reply && c.sourceIds.length ? sources.filter((s) => c.sourceIds.includes(s.id)) : [];
        const dest = c.destination ?? (relevant[0]?.destination as keyof typeof DESTINATIONS | undefined);
        const action = dest && dest in DESTINATIONS ? this.nav(dest as keyof typeof DESTINATIONS, false, staff) : null;
        if (cited.length) return { text: c.reply!, sources: cited, action };
        if (relevant.length) return { text: relevant[0]!.body, sources: [relevant[0]!], action };
        return {
          text: 'I do not have guidance on that yet. The owner can add shop policies and answers under Owner mode, Policies and FAQs. You can also ask me: take me to inventory, how many shirts are available, or which products are running low.',
          action,
        };
      }

      case 'propose_add_stock':
        return this.proposeAddStock(c, staff, vocab, draftKey);

      default:
        return { text: 'Sorry, I did not understand that. You can say things like: take me to inventory, how many shirts are available, show today’s orders, which products are running low, or explain how to approve a discount.' };
    }
  }

  /** Asks for exactly one missing detail and remembers the rest for the next answer. */
  private ask(draftKey: string | null, command: SamCommand, awaiting: DraftField, text: string): Outcome {
    if (draftKey) this.drafts.set(draftKey, { command, awaiting, expires: Date.now() + DRAFT_TTL_MS });
    return { text: `${text} (Say “cancel” to stop.)` };
  }

  private proposeAddStock(c: SamCommand, staff: StaffIdentity | null, vocab: CatalogueVocabulary, draftKey: string | null = null): Outcome {
    if (!staff || staff.role !== 'owner') {
      return {
        text: staff ? 'Only the owner can change inventory. Please ask the owner to do this.' : 'Only the owner can change inventory. Please sign in on the Owner screen, then ask me again.',
        action: staff ? null : this.nav('owner.overview', false, staff),
      };
    }
    if (!c.category) return this.ask(draftKey, c, 'category', 'Which product should I add? For example: shirt, saree or jacket.');
    if (!c.quantity || c.quantity < 1) return this.ask(draftKey, c, 'quantity', `How many ${c.category} should I add?`);
    if (c.quantity > 10_000) return { text: 'That is more than 10,000 units. Please add stock in smaller batches.' };

    const category = this.resolveCategory(c.category, vocab) ?? c.category.toLowerCase().replace(/s$/, '');
    const candidates = listProducts(this.db, { category, colour: c.colour ?? undefined, size: c.size ?? undefined, includeInactive: true });
    if (candidates.length > 1) {
      const colours = [...new Set(candidates.map((p) => p.colour))];
      if (!c.colour && colours.length > 1) return this.ask(draftKey, c, 'colour', `Which colour? We have ${category} in ${colours.join(', ')}.`);
      const sizes = [...new Set(candidates.map((p) => p.size))];
      if (!c.size || sizes.length > 1) return this.ask(draftKey, c, 'size', `Which size? We have ${candidates[0]!.name} in ${sizes.join(', ')}.`);
      // Same colour and size in different materials: SAM does not pick one.
      const list = candidates.map((p) => `${p.name} (${p.material ?? 'material not recorded'}, SKU ${p.sku})`).join('; ');
      return { text: `There is more than one ${c.colour ?? ''} ${category} in size ${c.size}: ${list}. Please update the right one in Owner mode, Inventory.`.replace(/\s+/g, ' '), action: this.nav('inventory', false, staff) };
    }

    const quantity = c.quantity;
    let view: Omit<SamProposalView, 'id' | 'expiresAt'>;
    let payload: Record<string, unknown>;
    let replyExtra: string;
    if (candidates.length === 1) {
      const p = candidates[0]!;
      const newPrice = c.unitPricePaise && c.unitPricePaise !== p.pricePaise ? c.unitPricePaise : null;
      view = {
        kind: 'add_stock',
        summary: `Add ${quantity} × ${p.name} (size ${p.size})${newPrice ? ` and change the price to ${formatPaise(newPrice)} each` : ''}`,
        details: [
          ['Product', `${p.name} · ${p.colour} · size ${p.size}`],
          ['SKU', p.sku],
          ['Stock', `${p.stock} → ${p.stock + quantity}`],
          ['Price', newPrice ? `${formatPaise(p.pricePaise)} → ${formatPaise(newPrice)} each` : `${formatPaise(p.pricePaise)} each (unchanged)`],
          ...(p.active ? [] : [['Note', 'This product is hidden; it stays hidden']] as [string, string][]),
        ],
      };
      payload = { productId: p.id, quantity, newPricePaise: newPrice };
      replyExtra = `Stock will go from ${p.stock} to ${p.stock + quantity}.${newPrice ? ` The price will change from ${formatPaise(p.pricePaise)} to ${formatPaise(newPrice)} each.` : ''}`;
    } else {
      // A new product: ask for one missing detail at a time.
      if (!c.colour) return this.ask(draftKey, c, 'colour', `There is no matching ${category} yet, so this will be a new product. What colour is it?`);
      if (!c.size) return this.ask(draftKey, c, 'size', `There is no matching product yet, so this will be a new product. What size is it?`);
      if (!c.unitPricePaise) return this.ask(draftKey, c, 'price', `What is the price of one ${c.colour} ${category}, size ${c.size}, in rupees?`);
      const name = title(`${c.colour} ${category}`);
      view = {
        kind: 'create_product',
        summary: `Create ${name} (size ${c.size}) at ${formatPaise(c.unitPricePaise!)} each with ${quantity} in stock`,
        details: [['New product', name], ['Category', category], ['Colour', c.colour!], ['Size', c.size!], ['Price', `${formatPaise(c.unitPricePaise!)} each`], ['Opening stock', String(quantity)]],
      };
      payload = { create: { name, category, colour: c.colour, size: c.size, pricePaise: c.unitPricePaise, stock: quantity } };
      replyExtra = 'This creates a new product.';
    }

    const id = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + PROPOSAL_TTL_MS).toISOString();
    this.db.prepare(
      `INSERT INTO sam_proposals (id, kind, summary, payload_json, status, created_by_role, created_by_account, created_at, expires_at)
       VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
    ).run(id, view.kind, view.summary, JSON.stringify({ ...payload, details: view.details }), staff.role, staff.accountId, nowIso(), expiresAt);
    recordAudit(this.db, { actor: actorName(staff), action: 'sam.proposal_created', entityType: 'sam_proposal', entityId: id, details: { summary: view.summary } });
    return {
      text: `Please check: ${view.summary}. ${replyExtra} Nothing has changed yet. Press Confirm to save it, or Cancel.`,
      proposal: { id, ...view, expiresAt },
    };
  }

  /** Applies a proposal after explicit confirmation by the same owner. Re-validates against current data. */
  confirmProposal(id: string, staff: StaffIdentity): SamProposalResult {
    const row = this.pendingRow(id, staff);
    const payload = JSON.parse(row.payload_json) as { productId?: number; quantity?: number; newPricePaise?: number | null; create?: { name: string; category: string; colour: string; size: string; pricePaise: number; stock: number } };
    try {
      const product = transaction(this.db, () => {
        let result: Product;
        if (payload.create) {
          result = createProduct(this.db, payload.create, actorName(staff));
        } else {
          const current = getProduct(this.db, payload.productId!);
          result = updateProduct(this.db, current.id, { stock: current.stock + payload.quantity!, ...(payload.newPricePaise ? { pricePaise: payload.newPricePaise } : {}) }, actorName(staff));
        }
        this.db.prepare("UPDATE sam_proposals SET status = 'confirmed', decided_at = ?, result_json = ? WHERE id = ?").run(nowIso(), JSON.stringify({ productId: result.id }), id);
        recordAudit(this.db, { actor: actorName(staff), action: 'sam.proposal_confirmed', entityType: 'sam_proposal', entityId: id, details: { summary: row.summary } });
        return result;
      });
      return { status: 'confirmed', message: `Done. ${product.name} (size ${product.size}) now has ${product.stock} in stock at ${formatPaise(product.pricePaise)} each.`, product };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not apply the change';
      this.db.prepare("UPDATE sam_proposals SET status = 'failed', decided_at = ?, result_json = ? WHERE id = ?").run(nowIso(), JSON.stringify({ error: message }), id);
      return { status: 'failed', message: `Nothing was changed: ${message}` };
    }
  }

  cancelProposal(id: string, staff: StaffIdentity): SamProposalResult {
    this.pendingRow(id, staff);
    this.db.prepare("UPDATE sam_proposals SET status = 'cancelled', decided_at = ? WHERE id = ?").run(nowIso(), id);
    recordAudit(this.db, { actor: actorName(staff), action: 'sam.proposal_cancelled', entityType: 'sam_proposal', entityId: id });
    return { status: 'cancelled', message: 'Cancelled. Nothing was changed.' };
  }

  private pendingRow(id: string, staff: StaffIdentity) {
    const row = this.db.prepare('SELECT * FROM sam_proposals WHERE id = ?').get(id) as { status: string; expires_at: string; created_by_account: number | null; payload_json: string; summary: string } | undefined;
    if (!row) throw new AppError('NOT_FOUND', 'That request was not found');
    if (row.status !== 'pending') throw new AppError('CONFLICT', `That request is already ${row.status}`);
    if (row.expires_at < nowIso()) {
      this.db.prepare("UPDATE sam_proposals SET status = 'expired' WHERE id = ?").run(id);
      throw new AppError('CONFLICT', 'That request expired. Please ask SAM again.');
    }
    if (row.created_by_account !== staff.accountId) throw new AppError('FORBIDDEN', 'Only the person who asked SAM can confirm or cancel this');
    return row;
  }
}

/** A retrieved guide counts only if it shares enough meaningful words with the question. */
function isRelevant(hit: KnowledgeHit, question: string): boolean {
  const terms = (toFtsQuery(question) ?? '').match(/"([^"]+)"/g)?.map((t) => t.slice(1, -1)) ?? [];
  if (!terms.length) return false;
  const haystack = `${hit.title} ${hit.body}`.toLowerCase();
  const matched = terms.filter((t) => haystack.includes(t.slice(0, Math.max(4, t.length - 2)))).length;
  return matched >= Math.max(1, Math.ceil(terms.length * 0.34));
}

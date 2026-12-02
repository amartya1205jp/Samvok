import type { Db } from '../db/connection';
import type {
  ConversationFocus, ConversationMessage, ConversationSnapshot, DiscountRequest, Intent, LanguageCode, MessageHandling, Order, Product, RenderedText,
} from '../../../shared/types';
import { formatBps, formatPaise } from '../../../shared/money';
import { AppError } from '../lib/errors';
import { listDiscountRequests, requestDiscount } from '../services/discounts';
import { getProductsByIds, listProducts, localisedName } from '../services/inventory';
import { quoteForSession } from '../services/orders';
import { addMessage, addToCart, assertActive, getSession, listMessages, updateSession } from '../services/sessions';
import { getStoreSettings } from '../services/store';
import type { VoiceService } from '../voice/voiceService';
import { parseUtterance, type ParsedUtterance } from './intent';
import {
  explain, isUseCase, priceRange, recommend, recommendationName, type Preferences, type Recommendation,
} from './recommender';
import { normaliseTranscript, type Correction, type NormalisedTranscript } from './normalize';
import {
  groupStyles, sameSize, searchCatalogue, styleKey, type Alternative, type Constraints, type SearchResult, type Style,
} from './search';
import { fillTemplate, hasTemplate, VOCAB, type TemplateKey } from './templates';
import { catalogueVocabulary } from './vocabulary';

type Vars = (lang: LanguageCode) => Record<string, string | number>;
interface ReplyPart { key: TemplateKey; vars: Vars }
interface Reply { intent: Intent; customer: ReplyPart; shopkeeper?: ReplyPart; productIds: number[]; /** Shown before the reply, e.g. how a transcript was corrected. */ note?: ReplyPart }

const noVars: Vars = () => ({});
const loc = (map: Partial<Record<LanguageCode, string>> | undefined, lang: LanguageCode, fallback: string) => map?.[lang] ?? map?.['en-IN'] ?? fallback;

const styleName = (s: Style, lang: LanguageCode) => localisedName(s.variants[0]!, lang);
const inStockSizes = (s: Style) => s.variants.filter((v) => v.stock > 0).map((v) => v.size);
const sizesText = (sizes: string[], lang: LanguageCode) => (sizes.length ? sizes.join(', ') : VOCAB.none[lang as 'en-IN'] ?? 'none');

function priceText(s: Style): string {
  const prices = [...new Set(s.variants.map((v) => v.pricePaise))].sort((a, b) => a - b);
  return prices.length === 1 ? formatPaise(prices[0]!) : `${formatPaise(prices[0]!)}–${formatPaise(prices[prices.length - 1]!)}`;
}

function optionsList(styles: Style[], lang: LanguageCode): string {
  return styles.map((s) => `${styleName(s, lang)} (${priceText(s)})`).join(', ');
}

/** A material in the reply language: the owner's own wording in English, a known translation otherwise. */
function materialName(key: string, lang: LanguageCode, display?: string | null): string {
  return lang === 'en-IN' ? (display ?? key) : VOCAB.material[key]?.[lang] ?? display ?? key;
}

/** "Black Leather Jacket – ₹1,899 (M, L, XL)": name, price and the sizes actually in stock. */
function stockLine(s: Style, lang: LanguageCode, withMaterial = false): string {
  const material = withMaterial && s.materialKey ? ` [${materialName(s.materialKey, lang, s.material)}]` : '';
  return `${styleName(s, lang)}${material} – ${priceText(s)} (${sizesText(inStockSizes(s), lang)})`;
}

const MAX_LISTED = 5;
function stockLines(styles: Style[], lang: LanguageCode, withMaterial = false): string {
  const shown = styles.slice(0, MAX_LISTED).map((s) => stockLine(s, lang, withMaterial)).join('; ');
  return styles.length > MAX_LISTED ? `${shown}; …` : shown;
}

const constraintsOf = (f: ConversationFocus): Constraints => ({
  category: f.category, colour: f.colour, size: f.size, material: f.material, maxPricePaise: f.maxPricePaise,
});

/** "jackets (black, leather, size XL, up to ₹3,000)": what the customer asked for, in their language. */
function describeRequest(c: Constraints, lang: LanguageCode, withBudget = true): string {
  const plural = (w: string) => (/(s|sh|ch|x)$/.test(w) ? (w.endsWith('s') ? w : `${w}es`) : `${w}s`);
  const what = c.category ? loc(VOCAB.category[c.category], lang, plural(c.category)) : loc(VOCAB.items, lang, 'items');
  const parts = [
    c.colour ? loc(VOCAB.colour[c.colour], lang, c.colour) : '',
    c.material ? materialName(c.material, lang) : '',
    c.size ? loc(VOCAB.sizeLabel, lang, 'size {x}').replace('{x}', c.size) : '',
    withBudget && c.maxPricePaise !== undefined ? loc(VOCAB.upTo, lang, 'up to {x}').replace('{x}', formatPaise(c.maxPricePaise)) : '',
  ].filter(Boolean);
  return parts.length ? `${what} (${parts.join(', ')})` : what;
}

/** Several template sentences as one reply part, rendered sentence by sentence in each language. */
function composed(parts: ReplyPart[]): ReplyPart {
  return { key: 'composed', vars: (lang) => ({ text: parts.map((p) => fillTemplate(p.key, lang, p.vars(lang))).join(' ') }) };
}

const styleIds = (styles: Style[]) => styles.slice(0, MAX_LISTED).flatMap((s) => s.variants.filter((v) => v.stock > 0).map((v) => v.id));

/** One sentence per relaxed requirement, so every alternative says what it does not meet. */
function alternativeParts(c: Constraints, result: SearchResult): ReplyPart[] {
  const parts: ReplyPart[] = [];
  if (result.materialUnrecorded.length > 0) {
    const styles = result.materialUnrecorded;
    parts.push({ key: 'material_unrecorded', vars: (lang) => ({ material: materialName(c.material!, lang), list: stockLines(styles, lang) }) });
  }
  const sentence = (a: Alternative): ReplyPart => {
    switch (a.relaxes) {
      case 'budget': return { key: 'alt_budget', vars: (lang) => ({ budget: formatPaise(c.maxPricePaise!), item: stockLine(a.styles[0]!, lang) }) };
      case 'size': return { key: 'alt_size', vars: (lang) => ({ size: c.size!, list: stockLines(a.styles, lang) }) };
      case 'colour': return { key: 'alt_colour', vars: (lang) => ({ colour: loc(VOCAB.colour[c.colour!], lang, c.colour!), list: stockLines(a.styles, lang) }) };
      case 'material': return { key: 'alt_material', vars: (lang) => ({ material: materialName(c.material!, lang), list: stockLines(a.styles, lang, true) }) };
    }
  };
  for (const a of result.alternatives) parts.push(sentence(a));
  return parts;
}

const alternativeIds = (result: SearchResult) =>
  [...styleIds(result.materialUnrecorded), ...result.alternatives.flatMap((a) => styleIds(a.styles))].slice(0, 12);

/** "black or brown" / "काला या भूरा" */
function orList(words: string[], lang: LanguageCode): string {
  if (words.length <= 1) return words.join('');
  const or = loc(VOCAB.or, lang, 'or');
  return `${words.slice(0, -1).join(', ')} ${or} ${words.at(-1)}`;
}

/** Spoken input below this recogniser confidence never triggers an action without being repeated. */
export const MIN_ACTION_CONFIDENCE = 0.6;
const ACTION_INTENTS: Intent[] = ['add_to_cart', 'discount_request', 'prepare_order'];

/** How a correction is phrased in each language: "XL" instead of "Excel" / "Excel" के बजाय "XL". */
function changesText(corrections: Correction[], lang: LanguageCode, style: 'instead' | 'as'): string {
  return corrections.map((c) => {
    if (style === 'as') return lang === 'en-IN' || !VOCAB.as[lang] ? `"${c.from}" as "${c.to}"` : `"${c.from}" ${VOCAB.as[lang]} "${c.to}"`;
    const insteadOf = loc(VOCAB.insteadOf, lang, 'instead of');
    return lang === 'en-IN' || !VOCAB.insteadOf[lang] ? `"${c.to}" ${insteadOf} "${c.from}"` : `"${c.from}" ${insteadOf} "${c.to}"`;
  }).join(', ');
}

/** A bare yes/no answer to a pending confirmation. Anything longer is treated as a new request. */
export function confirmationAnswer(english: string): 'yes' | 'no' | null {
  const t = english.toLowerCase().replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(yes|yeah|yep|yup|ya|haan|han|ji|ji haan|haan ji|correct|right|sure|ok|okay|confirm|please do|do it|go ahead|add it|yes please|yes add it|yes that's right|yes correct)( please)?$/.test(t)) return 'yes';
  if (/^(no|nope|nahi|nahin|wrong|not that|cancel)( (thanks|thank you|that's wrong|that is wrong|wrong))?$/.test(t)) return 'no';
  return null;
}

const CATEGORY_WORD: Record<string, string> = { trousers: 'trousers', jeans: 'jeans' };

/** How each reply template is handled, so staff always see what the conversation is waiting for. */
const KEY_HANDLING: Partial<Record<TemplateKey, MessageHandling>> = {
  need_product: 'clarification', need_colour: 'clarification', need_size: 'clarification', need_budget: 'clarification',
  confirm_meaning: 'clarification', confirm_choice: 'clarification', confirm_cancelled: 'clarification', unclear_speech: 'clarification',
  need_product_for_size: 'clarification', need_product_for_more: 'clarification', recommend_need_info: 'clarification', discount_need_items: 'clarification',
  order_ready: 'awaiting_confirmation', size_available_add: 'awaiting_confirmation', farewell_cart: 'awaiting_confirmation',
  discount_requested: 'routed_for_approval', discount_requested_pct: 'routed_for_approval', discount_pending: 'routed_for_approval',
  escalated: 'needs_shopkeeper', escalated_untranslated: 'needs_shopkeeper', not_understood: 'needs_shopkeeper', untranslatable: 'needs_shopkeeper',
};
export const handlingFor = (key: TemplateKey): MessageHandling => KEY_HANDLING[key] ?? 'sam_answered';

/** Derives what the conversation is waiting for from its real messages and requests. */
export function conversationState(status: string, messages: ConversationMessage[], pendingDiscount: boolean): ConversationSnapshot['state'] {
  if (status === 'ordered') return { state: 'ordered', reason: 'The customer confirmed the order' };
  if (status === 'closed') return { state: 'closed', reason: 'Conversation closed' };
  if (pendingDiscount) return { state: 'waiting_for_shopkeeper', reason: 'A discount request needs a decision' };
  const lastCustomer = [...messages].reverse().find((m) => m.speaker === 'customer');
  if (!lastCustomer) return { state: 'idle', reason: 'Waiting for the customer to speak' };
  const after = messages.filter((m) => m.id > lastCustomer.id);
  if (after.some((m) => m.speaker === 'shopkeeper')) return { state: 'sam_answered', reason: 'The shopkeeper replied' };
  switch (lastCustomer.handling) {
    case 'needs_shopkeeper': return { state: 'waiting_for_shopkeeper', reason: 'SAM could not answer this; the shopkeeper needs to reply' };
    case 'clarification': return { state: 'clarification_required', reason: 'SAM asked the customer to clarify' };
    case 'awaiting_confirmation': return { state: 'awaiting_customer_confirmation', reason: 'Waiting for the customer to confirm' };
    case 'routed_for_approval': return { state: 'waiting_for_shopkeeper', reason: 'Sent to staff for approval' };
    default: return { state: 'sam_answered', reason: 'SAM answered automatically from the shop’s records' };
  }
}

export interface TurnInput { inputMode?: 'voice' | 'text' | 'demo-phrase'; confidence?: number }

/**
 * Orchestrates a conversation turn: translate → understand (deterministic intent) →
 * act through validated services → reply with localised templates.
 */
export class ConversationService {
  constructor(private readonly db: Db, private readonly voice: VoiceService) {}

  snapshot(sessionId: string): ConversationSnapshot {
    const session = getSession(this.db, sessionId);
    const messages = listMessages(this.db, sessionId);
    const discountRequests = listDiscountRequests(this.db, { sessionId });
    return {
      session,
      messages,
      quote: quoteForSession(this.db, sessionId),
      discountRequests,
      state: conversationState(session.status, messages, discountRequests.some((d) => d.status === 'pending')),
    };
  }

  /** Translate `text` for a listener, reporting honestly when translation is not possible. */
  async renderFor(text: string, from: LanguageCode, to: LanguageCode): Promise<RenderedText> {
    if (from === to) return { text, language: to, status: 'original', provider: 'none' };
    const r = await this.voice.translate(text, from, to);
    if (r.status === 'translated' || r.status === 'same-language') return { text: r.text, language: to, status: 'translated', provider: r.provider, note: r.note };
    return { text: null, language: to, status: r.status === 'error' ? 'error' : 'unsupported', provider: r.provider, note: r.note };
  }

  /** Render a reply template; non-template languages are translated from English when a provider can. */
  async renderTemplate(part: ReplyPart, lang: LanguageCode): Promise<RenderedText> {
    if (hasTemplate(part.key, lang)) {
      return { text: fillTemplate(part.key, lang, part.vars(lang)), language: lang, status: 'template', provider: 'template' };
    }
    const english = fillTemplate(part.key, 'en-IN', part.vars('en-IN'));
    const r = await this.voice.translate(english, 'en-IN', lang);
    if (r.status === 'translated') return { text: r.text, language: lang, status: 'translated', provider: r.provider };
    return {
      text: english, language: 'en-IN', status: 'unsupported', provider: 'template',
      note: `No reply template for this language and no translation provider available – shown in English.`,
    };
  }

  private async postAssistant(sessionId: string, reply: Reply): Promise<void> {
    const session = getSession(this.db, sessionId);
    const render = async (part: ReplyPart, lang: LanguageCode): Promise<RenderedText> => {
      const main = await this.renderTemplate(part, lang);
      if (!reply.note || !main.text) return main;
      const note = await this.renderTemplate(reply.note, main.language);
      return note.text ? { ...main, text: `${note.text} ${main.text}` } : main;
    };
    const [forCustomer, forShopkeeper] = await Promise.all([
      render(reply.customer, session.customerLanguage),
      render(reply.shopkeeper ?? reply.customer, session.shopkeeperLanguage),
    ]);
    const english = fillTemplate(reply.customer.key, 'en-IN', reply.customer.vars('en-IN'));
    addMessage(this.db, {
      sessionId,
      speaker: 'assistant',
      original: { text: reply.note ? `${fillTemplate(reply.note.key, 'en-IN', reply.note.vars('en-IN'))} ${english}` : english, language: 'en-IN' },
      forCustomer,
      forShopkeeper,
      intent: reply.intent,
      handling: handlingFor(reply.customer.key),
      productIds: reply.productIds,
    });
  }

  /**
   * One customer message. Typed text, demo phrases and recognised speech all
   * take this same path; only the clarification rule below looks at how it arrived.
   */
  async customerTurn(sessionId: string, text: string, language: LanguageCode, input: TurnInput = {}): Promise<ConversationSnapshot> {
    let session = getSession(this.db, sessionId);
    assertActive(session);
    if (language !== session.customerLanguage) session = updateSession(this.db, sessionId, { customerLanguage: language });

    // A pending interpretation ("Did you mean …? Say yes") is valid for exactly one turn.
    const pending = session.focus.pending;
    if (pending) {
      const { pending: _done, ...rest } = session.focus;
      session = updateSession(this.db, sessionId, { focus: rest });
    }

    const [pivot, forShopkeeper] = await Promise.all([
      language === 'en-IN' ? Promise.resolve<RenderedText>({ text, language, status: 'original', provider: 'none' }) : this.renderFor(text, language, 'en-IN'),
      this.renderFor(text, language, session.shopkeeperLanguage),
    ]);
    const english = pivot.text;
    const fromVoice = input.inputMode === 'voice';
    // Confidence 0 means the browser did not report one, which is treated as unknown, not low.
    const lowConfidence = fromVoice && input.confidence !== undefined && input.confidence > 0 && input.confidence < MIN_ACTION_CONFIDENCE;
    // Speech only: catalogue-aware correction of misheard shop words. Typed text is taken as typed.
    const norm = english && fromVoice ? normaliseTranscript(english, catalogueVocabulary(this.db)) : null;
    const answer = pending && english ? confirmationAnswer(english) : null;

    let parsed: ParsedUtterance = { intent: 'unknown' };
    let reply: Reply;
    if (!english) {
      reply = { intent: 'unknown', customer: { key: 'escalated_untranslated', vars: noVars }, productIds: [] };
    } else if (answer === 'yes' && pending) {
      parsed = this.parse(pending.text);
      if (lowConfidence) {
        this.setPending(sessionId, pending.text);
        reply = { intent: parsed.intent, customer: { key: 'unclear_speech', vars: () => ({ heard: text }) }, productIds: [] };
      } else {
        reply = this.handle(sessionId, parsed); // the customer confirmed this exact interpretation
      }
    } else if (answer === 'no') {
      reply = { intent: 'unknown', customer: { key: 'confirm_cancelled', vars: noVars }, productIds: [] };
    } else {
      parsed = this.parse(norm?.text ?? english);
      if (norm && norm.ambiguous.length > 0) {
        reply = this.confirmAmbiguous(sessionId, text, norm, parsed.intent);
      } else if (lowConfidence && ACTION_INTENTS.includes(parsed.intent)) {
        // A low-confidence recognition must not change the order: ask the customer to repeat instead.
        reply = { intent: parsed.intent, customer: { key: 'unclear_speech', vars: () => ({ heard: text }) }, productIds: [] };
      } else if (norm && norm.corrections.length > 0 && ACTION_INTENTS.includes(parsed.intent)) {
        // A corrected transcript may answer questions, but it never changes the order without a yes.
        this.setPending(sessionId, norm.text);
        const corrections = norm.corrections;
        reply = { intent: parsed.intent, customer: { key: 'confirm_meaning', vars: (lang) => ({ heard: text, changes: changesText(corrections, lang, 'instead') }) }, productIds: [] };
      } else {
        reply = this.handle(sessionId, parsed);
        if (norm && norm.corrections.length > 0) {
          const corrections = norm.corrections;
          reply.note = { key: 'understood_as', vars: (lang) => ({ changes: changesText(corrections, lang, 'as') }) };
        }
      }
    }

    const handling = handlingFor(reply.customer.key);
    // While an earlier question is still waiting for the shopkeeper, SAM does not repeat its hand-over message.
    const previous = listMessages(this.db, sessionId);
    const lastCustomer = [...previous].reverse().find((m) => m.speaker === 'customer');
    const alreadyWaiting = handling === 'needs_shopkeeper' && lastCustomer?.handling === 'needs_shopkeeper'
      && !previous.some((m) => m.speaker === 'shopkeeper' && m.id > lastCustomer.id);

    addMessage(this.db, {
      sessionId,
      speaker: 'customer',
      original: { text, language },
      forCustomer: { text, language, status: 'original', provider: 'none' },
      forShopkeeper,
      intent: parsed.intent,
      handling,
    });
    this.rememberShown(sessionId, reply.productIds);
    if (!alreadyWaiting) await this.postAssistant(sessionId, reply);
    return this.snapshot(sessionId);
  }

  /** Parses English text, also recognising categories and colours the owner added to the catalogue. */
  parse(text: string): ParsedUtterance {
    const v = catalogueVocabulary(this.db);
    return parseUtterance(text, { categories: [...new Set(v.categories.values())], colours: [...v.colours], materials: [...v.materials.keys()] });
  }

  /** Ambiguous reading: ask, showing what was heard. A single-candidate reading can be confirmed with "yes". */
  private confirmAmbiguous(sessionId: string, heard: string, norm: NormalisedTranscript, intent: Intent): Reply {
    const multi = norm.ambiguous.find((c) => c.candidates.length > 1);
    if (multi) {
      return {
        intent,
        customer: { key: 'confirm_choice', vars: (lang) => ({ heard, from: multi.from, options: multi.candidates.map((c) => `"${c}"`).join(` ${loc(VOCAB.or, lang, 'or')} `) }) },
        productIds: [],
      };
    }
    let candidate = norm.text;
    for (const c of norm.ambiguous) candidate = candidate.replace(c.from, c.to);
    this.setPending(sessionId, candidate);
    const changes = [...norm.corrections, ...norm.ambiguous];
    return { intent, customer: { key: 'confirm_meaning', vars: (lang) => ({ heard, changes: changesText(changes, lang, 'instead') }) }, productIds: [] };
  }

  private setPending(sessionId: string, text: string): void {
    const focus = getSession(this.db, sessionId).focus;
    updateSession(this.db, sessionId, { focus: { ...focus, pending: { text } } });
  }

  /** Records which styles a reply showed, so "other options" can exclude them. */
  private rememberShown(sessionId: string, productIds: number[]): void {
    if (productIds.length === 0) return;
    const keys = [...getProductsByIds(this.db, productIds).values()].map(styleKey);
    const focus = getSession(this.db, sessionId).focus;
    const shown = [...new Set([...(focus.shown ?? []), ...keys])].slice(-60);
    updateSession(this.db, sessionId, { focus: { ...focus, shown } });
  }

  /** Shopkeeper speech is relayed (translated) to the customer. It never changes prices or stock. */
  async shopkeeperTurn(sessionId: string, text: string, language: LanguageCode): Promise<ConversationSnapshot> {
    let session = getSession(this.db, sessionId);
    assertActive(session);
    if (language !== session.shopkeeperLanguage) session = updateSession(this.db, sessionId, { shopkeeperLanguage: language });
    const forCustomer = await this.renderFor(text, language, session.customerLanguage);
    addMessage(this.db, {
      sessionId,
      speaker: 'shopkeeper',
      original: { text, language },
      forCustomer,
      forShopkeeper: { text, language, status: 'original', provider: 'none' },
      intent: 'relay',
      handling: 'shopkeeper_reply',
    });
    return this.snapshot(sessionId);
  }

  async announceDiscountDecision(request: DiscountRequest): Promise<void> {
    const quote = quoteForSession(this.db, request.sessionId);
    const total = formatPaise(quote.totalPaise);
    const reply: Reply = request.status === 'approved'
      ? { intent: 'discount_request', customer: { key: 'discount_approved', vars: () => ({ percent: formatBps(request.approvedBps!), total }) }, productIds: [] }
      : { intent: 'discount_request', customer: { key: 'discount_rejected', vars: () => ({ total }) }, productIds: [] };
    await this.postAssistant(request.sessionId, reply);
  }

  async announceOrder(order: Order): Promise<void> {
    if (!order.sessionId) return;
    await this.postAssistant(order.sessionId, {
      intent: 'prepare_order',
      customer: { key: 'order_confirmed', vars: () => ({ orderNumber: order.orderNumber, total: formatPaise(order.totalPaise) }) },
      productIds: [],
    });
  }

  async greet(sessionId: string): Promise<void> {
    const store = getStoreSettings(this.db);
    await this.postAssistant(sessionId, { intent: 'greeting', customer: { key: 'greeting', vars: () => ({ store: store.name }) }, productIds: [] });
  }

  // ---------------------------------------------------------------------------
  // Intent handlers. All reads/writes go through validated services.
  // ---------------------------------------------------------------------------

  /**
   * What the customer is looking for, across turns. Rules:
   * - Anything stated now replaces the earlier value ("only XL" after "L" means XL).
   * - "any colour/size/material", "no budget" remove that requirement.
   * - Switching from one product line to another ("now show me shirts" after jackets) is a new
   *   search: colour, size, material, budget and occasion from the old line do not carry over.
   * - Naming a product line for the first time keeps what was already said ("black", "under ₹3,000").
   */
  private resolveFocus(sessionId: string, parsed: ParsedUtterance): ConversationFocus {
    const session = getSession(this.db, sessionId);
    const prev = session.focus;
    const switchedLine = !!parsed.category && !!prev.category && parsed.category !== prev.category;
    const focus: ConversationFocus = {
      category: parsed.category ?? prev.category,
      colour: parsed.clearColour ? undefined : parsed.colour ?? (switchedLine ? undefined : prev.colour),
      size: parsed.clearSize ? undefined : parsed.size ?? (switchedLine ? undefined : prev.size),
      material: parsed.clearMaterial ? undefined : parsed.material ?? (switchedLine ? undefined : prev.material),
      maxPricePaise: parsed.clearBudget ? undefined : parsed.maxBudgetPaise ?? (switchedLine ? undefined : prev.maxPricePaise),
      use: parsed.use ?? (switchedLine ? undefined : prev.use),
      shown: prev.shown,
    };
    updateSession(this.db, sessionId, { focus });
    return focus;
  }

  handle(sessionId: string, parsed: ParsedUtterance): Reply {
    const intent = parsed.intent;
    const simple = (key: TemplateKey, vars: Vars = noVars, productIds: number[] = []): Reply => ({ intent, customer: { key, vars }, productIds });

    switch (intent) {
      case 'greeting': {
        const store = getStoreSettings(this.db);
        return simple('greeting', () => ({ store: store.name }));
      }
      case 'thanks':
        return simple('thanks');
      case 'farewell':
        return this.handleFarewell(sessionId);
      case 'recommendation':
        return this.handleRecommendation(sessionId, parsed);
      case 'more_options':
        return this.handleMoreOptions(sessionId, parsed);
      case 'size_request':
        return this.handleSizeRequest(sessionId, parsed);
      case 'stock_check':
        // "Is XL available?" about the product under discussion: answer per style, available or not.
        if (parsed.size && !parsed.category) return this.handleSizeRequest(sessionId, parsed);
        break;
      case 'unknown':
      case 'relay':
        // SAM does not guess: unsupported requests go to the shopkeeper.
        return simple('escalated');
      case 'discount_request':
        return this.handleDiscount(sessionId, parsed);
      case 'prepare_order':
        return this.handlePrepareOrder(sessionId);
      default:
        break;
    }

    const focus = this.resolveFocus(sessionId, parsed);
    if (intent === 'product_search' && focus.maxPricePaise === undefined && parsed.mentionsBudget) return simple('need_budget');
    if (!focus.category && !focus.colour && !focus.material && !(intent === 'product_search' && focus.maxPricePaise !== undefined)) return simple('need_product');
    if (intent === 'product_search') return this.handleSearch(focus);
    let products = listProducts(this.db, { category: focus.category, colour: focus.colour });
    if (focus.material) {
      // Only a recorded material counts. Without one, the search explains what is and is not known.
      products = products.filter((p) => p.materialKey === focus.material);
      if (products.length === 0) return this.handleSearch(focus, intent);
    }
    const styles = groupStyles(products);
    const query = (lang: LanguageCode) => {
      const cat = focus.category ? loc(VOCAB.category[focus.category], lang, focus.category) : '';
      const col = focus.colour ? loc(VOCAB.colour[focus.colour], lang, focus.colour) : '';
      return [cat, col ? `(${col})` : ''].filter(Boolean).join(' ') || '?';
    };
    if (styles.length === 0) return simple('not_found', (lang) => ({ query: query(lang) }));
    const ids = (list: Product[]) => list.slice(0, 12).map((p) => p.id);

    if (intent === 'colour_enquiry' || (styles.length > 1 && intent !== 'add_to_cart')) {
      // Several styles match: list them so the customer can choose.
      if (intent === 'stock_check' && focus.size) {
        const withSize = products.filter((p) => p.size === focus.size && p.stock > 0);
        if (withSize.length) return simple('options_list', (lang) => ({ list: withSize.map((p) => `${localisedName(p, lang)} – ${p.size}: ${p.stock}`).join(', ') }), ids(withSize));
      }
      return simple('options_list', (lang) => ({ list: optionsList(styles, lang) }), ids(styles.map((s) => s.variants.find((v) => v.stock > 0) ?? s.variants[0]!)));
    }

    if (intent === 'add_to_cart') return this.handleAddToCart(sessionId, parsed, focus, styles);

    const style = styles[0]!;
    const name = (lang: LanguageCode) => styleName(style, lang);
    const sizes = (lang: LanguageCode) => sizesText(inStockSizes(style), lang);
    const variant = focus.size ? style.variants.find((v) => v.size === focus.size) : undefined;

    switch (intent) {
      case 'size_enquiry':
        if (inStockSizes(style).length === 0) return simple('none_in_stock', (lang) => ({ name: name(lang) }), ids(style.variants));
        return simple('sizes_available', (lang) => ({ name: name(lang), sizes: sizes(lang) }), ids(style.variants));
      case 'price_check':
        if (variant) return simple('price_one', (lang) => ({ name: name(lang), size: variant.size, price: formatPaise(variant.pricePaise) }), [variant.id]);
        if (focus.size) return simple('size_not_made', (lang) => ({ name: name(lang), size: focus.size!, sizes: sizes(lang) }), ids(style.variants));
        return simple('price_style', (lang) => ({ name: name(lang), price: priceText(style) }), ids(style.variants));
      case 'stock_check':
        if (!focus.size) return simple('sizes_available', (lang) => ({ name: name(lang), sizes: sizes(lang) }), ids(style.variants));
        if (!variant) return simple('size_not_made', (lang) => ({ name: name(lang), size: focus.size!, sizes: sizes(lang) }), ids(style.variants));
        if (variant.stock > 0) {
          return simple('in_stock', (lang) => ({ name: name(lang), size: variant.size, stock: variant.stock, price: formatPaise(variant.pricePaise) }), [variant.id]);
        }
        return simple('out_of_stock', (lang) => ({ name: name(lang), size: variant.size, sizes: sizes(lang) }), ids(style.variants));
      default:
        return simple('not_understood');
    }
  }

  private handleAddToCart(sessionId: string, parsed: ParsedUtterance, focus: ConversationFocus, styles: Style[]): Reply {
    const intent: Intent = 'add_to_cart';
    if (styles.length > 1) {
      return { intent, customer: { key: 'need_colour', vars: (lang) => ({ list: optionsList(styles, lang) }) }, productIds: styles.map((s) => s.variants[0]!.id) };
    }
    const style = styles[0]!;
    const name = (lang: LanguageCode) => styleName(style, lang);
    const sizes = (lang: LanguageCode) => sizesText(inStockSizes(style), lang);
    const size = focus.size ?? (style.variants.length === 1 ? style.variants[0]!.size : undefined);
    if (!size) return { intent, customer: { key: 'need_size', vars: (lang) => ({ name: name(lang), sizes: sizes(lang) }) }, productIds: style.variants.map((v) => v.id) };
    const variant = style.variants.find((v) => v.size === size);
    if (!variant) return { intent, customer: { key: 'size_not_made', vars: (lang) => ({ name: name(lang), size, sizes: sizes(lang) }) }, productIds: style.variants.map((v) => v.id) };
    const quantity = parsed.quantity ?? 1;
    try {
      addToCart(this.db, sessionId, variant.id, quantity);
    } catch (err) {
      if (err instanceof AppError && err.code === 'INSUFFICIENT_STOCK') {
        return { intent, customer: { key: 'insufficient', vars: (lang) => ({ name: name(lang), size, stock: variant.stock }) }, productIds: [variant.id] };
      }
      throw err;
    }
    const quote = quoteForSession(this.db, sessionId);
    return {
      intent,
      customer: { key: 'added', vars: (lang) => ({ qty: quantity, name: name(lang), size, subtotal: formatPaise(quote.totalPaise) }) },
      productIds: [variant.id],
    };
  }

  /**
   * Product search over the real catalogue. Every requirement the customer stated (category,
   * colour, size, material, budget) is a hard filter; prices, sizes and stock come from the DB.
   * When nothing matches, the reply says so and offers real alternatives, each labelled with
   * the one requirement it does not meet. `exclude` holds style keys already shown.
   */
  private handleSearch(focus: ConversationFocus, intent: Intent = 'product_search', exclude?: Set<string>): Reply {
    const c = constraintsOf(focus);
    const products = listProducts(this.db, { category: c.category });
    const result = searchCatalogue(products, c, exclude ? { isExcluded: (st) => exclude.has(st.key) } : {});
    return result.exact.length > 0 ? this.foundReply(c, result.exact, intent) : this.noMatchReply(c, result, intent);
  }

  private foundReply(c: Constraints, matches: Style[], intent: Intent): Reply {
    const variantIds = (styles: Style[]) => styles.slice(0, MAX_LISTED).flatMap((st) => st.variants.map((v) => v.id)).slice(0, 12);
    if (c.maxPricePaise === undefined) {
      if (matches.length === 1) {
        const style = matches[0]!;
        return { intent, customer: { key: 'style_summary', vars: (lang) => ({ name: styleName(style, lang), price: priceText(style), sizes: sizesText(inStockSizes(style), lang) }) }, productIds: variantIds(matches) };
      }
      return { intent, customer: { key: 'options_list', vars: (lang) => ({ list: optionsList(matches, lang) }) }, productIds: matches.map((st) => st.variants[0]!.id).slice(0, 12) };
    }
    const budget = formatPaise(c.maxPricePaise);
    if (matches.length === 1) {
      const only = matches[0]!;
      const freeSizeOnly = only.variants.every((v) => v.size === 'Free Size');
      const question = c.size || freeSizeOnly ? 'q_which' : 'q_size';
      return {
        intent,
        customer: { key: 'budget_found_one', vars: (lang) => ({ budget, item: stockLine(only, lang), question: fillTemplate(question, lang, {}) }) },
        productIds: variantIds(matches),
      };
    }
    // Ask about colour when that is what separates the options, otherwise ask which one.
    const colours = [...new Set(matches.slice(0, MAX_LISTED).map((st) => st.colour))];
    const sameCategory = new Set(matches.map((st) => st.category)).size === 1;
    const question = (lang: LanguageCode) => (sameCategory && !c.colour && colours.length === Math.min(matches.length, MAX_LISTED)
      ? fillTemplate(c.size ? 'q_colour' : 'q_colour_size', lang, { colours: orList(colours.map((col) => loc(VOCAB.colour[col], lang, col)), lang) })
      : fillTemplate(c.size ? 'q_which' : 'q_which_size', lang, {}));
    return {
      intent,
      customer: {
        key: 'budget_found',
        vars: (lang) => ({
          count: matches.length,
          what: sameCategory && c.category ? loc(VOCAB.category[c.category], lang, c.category) : loc(VOCAB.options, lang, 'options'),
          budget,
          list: stockLines(matches, lang),
          question: question(lang),
        }),
      },
      productIds: variantIds(matches),
    };
  }

  private noMatchReply(c: Constraints, result: SearchResult, intent: Intent): Reply {
    const alts = result.alternatives;
    // Only the budget is unmet: say so, and show the cheapest real option with its price.
    if (alts.length === 1 && alts[0]!.relaxes === 'budget' && result.materialUnrecorded.length === 0) {
      const cheapest = alts[0]!.styles[0]!;
      return {
        intent,
        customer: { key: 'budget_none_above', vars: (lang) => ({ query: describeRequest(c, lang, false), budget: formatPaise(c.maxPricePaise!), item: stockLine(cheapest, lang) }) },
        productIds: styleIds([cheapest]),
      };
    }
    if (alts.length === 0 && result.materialUnrecorded.length === 0) {
      const onlyBudget = c.maxPricePaise !== undefined && !c.category && !c.colour && !c.material && !c.size;
      if (onlyBudget) return { intent, customer: { key: 'budget_none', vars: () => ({ budget: formatPaise(c.maxPricePaise!) }) }, productIds: [] };
      // The product line exists but nothing of it is in stock.
      const line = groupStyles(listProducts(this.db, { category: c.category, colour: c.colour, material: c.material }));
      if (line.length === 1 && line[0]!.variants.every((v) => v.stock === 0)) {
        return { intent, customer: { key: 'none_in_stock', vars: (lang) => ({ name: styleName(line[0]!, lang) }) }, productIds: line[0]!.variants.map((v) => v.id) };
      }
      return { intent, customer: { key: 'not_found', vars: (lang) => ({ query: describeRequest(c, lang) }) }, productIds: [] };
    }
    const parts: ReplyPart[] = [
      { key: 'no_match', vars: (lang) => ({ query: describeRequest(c, lang) }) },
      ...alternativeParts(c, result),
      { key: 'alt_question', vars: noVars },
    ];
    return { intent, customer: composed(parts), productIds: alternativeIds(result) };
  }

  /** Explainable recommendations ranked from real, active, in-stock products (see recommender.ts). */
  private handleRecommendation(sessionId: string, parsed: ParsedUtterance): Reply {
    const intent: Intent = 'recommendation';
    // A new occasion with no product named ("something for a wedding") starts a fresh search:
    // earlier category, colour and size no longer apply. The budget is kept.
    if (parsed.use && !parsed.category) {
      const prev = getSession(this.db, sessionId).focus;
      updateSession(this.db, sessionId, { focus: { maxPricePaise: prev.maxPricePaise, use: prev.use, shown: prev.shown } });
    }
    const focus = this.resolveFocus(sessionId, parsed);
    const prefs: Preferences = {
      category: focus.category, colour: focus.colour, size: focus.size, material: focus.material, maxPricePaise: focus.maxPricePaise,
      use: isUseCase(focus.use) ? focus.use : undefined,
    };
    if (!prefs.category && !prefs.colour && !prefs.size && !prefs.material && prefs.maxPricePaise === undefined && !prefs.use) {
      return { intent, customer: { key: 'recommend_need_info', vars: noVars }, productIds: [] };
    }
    const result = recommend(this.db, prefs);
    const ids = (recs: Recommendation[]) => recs.flatMap((r) => r.variants.map((v) => v.id)).slice(0, 12);
    const line = (r: Recommendation, i: number, lang: LanguageCode) =>
      `${i + 1}) ${recommendationName(r, lang)} – ${priceRange(r)} (${sizesText(r.sizesInStock, lang)}): ${explain(r, lang)}`;
    const list = (recs: Recommendation[], lang: LanguageCode) => recs.map((r, i) => line(r, i, lang)).join('; ');
    const question = (lang: LanguageCode) => fillTemplate(prefs.size ? 'q_which' : 'q_which_size', lang, {});

    if (result.recommendations.length > 0) {
      const recs = result.recommendations;
      return {
        intent,
        customer: { key: recs.length === 1 ? 'recommend_one' : 'recommend_found', vars: (lang) => ({ count: recs.length, list: list(recs, lang), question: question(lang) }) },
        productIds: ids(recs),
      };
    }

    const nm = result.noMatch!;
    const why = (lang: LanguageCode): string => {
      const category = nm.category ? loc(VOCAB.category[nm.category], lang, nm.category) : loc(VOCAB.items, lang, 'items');
      switch (nm.reason) {
        case 'category_out_of_stock': return fillTemplate('why_none_category', lang, { category });
        case 'over_budget': return fillTemplate('why_none_budget', lang, { category, price: formatPaise(nm.cheapestPaise!), budget: formatPaise(nm.budgetPaise!) });
        case 'no_use_match': return fillTemplate('why_none_use', lang, { use: loc(VOCAB.use[nm.use!], lang, nm.use!) });
        case 'colour_unavailable': return fillTemplate('why_none_colour', lang, { colour: loc(VOCAB.colour[prefs.colour!], lang, prefs.colour!) });
        case 'size_unavailable': return fillTemplate('why_none_size', lang, { size: prefs.size! });
        case 'material_unavailable': return fillTemplate('why_none_material', lang, { material: materialName(prefs.material!, lang) });
        case 'material_unrecorded': return fillTemplate('why_none_material_unknown', lang, { material: materialName(prefs.material!, lang) });
        case 'no_exact_match': return fillTemplate('why_none_all', lang, {});
        default: return fillTemplate('why_none_stock', lang, {});
      }
    };
    if (result.alternatives.length === 0) return { intent, customer: { key: 'recommend_nothing', vars: (lang) => ({ why: why(lang) }) }, productIds: [] };
    const alts = result.alternatives;
    return {
      intent,
      customer: { key: 'recommend_none', vars: (lang) => ({ why: why(lang), list: list(alts, lang), question: question(lang) }) },
      productIds: ids(alts),
    };
  }

  /**
   * A size for the product under discussion ("I want an XL"). Answers availability
   * for that size explicitly, per style, and never adds to the order without a yes.
   */
  private handleSizeRequest(sessionId: string, parsed: ParsedUtterance): Reply {
    const intent: Intent = parsed.intent;
    const size = parsed.size!;
    const focus = this.resolveFocus(sessionId, parsed);
    if (!focus.category && !focus.colour && !focus.material) return { intent, customer: { key: 'need_product_for_size', vars: () => ({ size }) }, productIds: [] };
    let products = listProducts(this.db, { category: focus.category, colour: focus.colour });
    if (focus.material) products = products.filter((p) => p.materialKey === focus.material);
    // The budget is a hard limit: variants above it are not offered as matches.
    const budget = focus.maxPricePaise;
    const withinBudget = (v: Product) => budget === undefined || v.pricePaise <= budget;
    const all = groupStyles(products);
    const styles = all.map((st) => ({ ...st, variants: st.variants.filter(withinBudget) })).filter((st) => st.variants.length > 0);
    // Nothing within the budget (or with the recorded material): the search explains and labels alternatives.
    if (styles.length === 0) return products.length === 0 && !focus.material && focus.maxPricePaise === undefined
      ? { intent, customer: { key: 'not_found', vars: (lang) => ({ query: describeRequest(constraintsOf(focus), lang) }) }, productIds: [] }
      : this.handleSearch(focus, intent);

    const inSize = (st: Style) => st.variants.find((v) => sameSize(v.size, size) && v.stock > 0);
    if (styles.length === 1) {
      const style = styles[0]!;
      const name = (lang: LanguageCode) => styleName(style, lang);
      const sizes = (lang: LanguageCode) => sizesText(inStockSizes(style), lang);
      const variant = style.variants.find((v) => sameSize(v.size, size));
      const ids = style.variants.map((v) => v.id);
      if (!variant) {
        // Made in this size, but only above the budget: say so rather than "not made".
        const overBudget = all.find((st) => st.key === style.key)!.variants.some((v) => sameSize(v.size, size) && v.stock > 0);
        if (overBudget) return this.handleSearch(focus, intent);
        return { intent, customer: { key: 'size_not_made', vars: (lang) => ({ name: name(lang), size, sizes: sizes(lang) }) }, productIds: ids };
      }
      if (variant.stock === 0) return { intent, customer: { key: 'out_of_stock', vars: (lang) => ({ name: name(lang), size, sizes: sizes(lang) }) }, productIds: ids };
      const price = formatPaise(variant.pricePaise);
      if (parsed.wantsToBuy) {
        const qty = parsed.quantity ?? 1;
        this.setPending(sessionId, `I want ${qty} ${style.colour} ${CATEGORY_WORD[style.category] ?? style.category} in size ${size}`);
        return { intent, customer: { key: 'size_available_add', vars: (lang) => ({ name: name(lang), size, stock: variant.stock, price, qty }) }, productIds: [variant.id] };
      }
      return { intent, customer: { key: 'in_stock', vars: (lang) => ({ name: name(lang), size, stock: variant.stock, price }) }, productIds: [variant.id] };
    }

    const available = styles.filter((st) => inSize(st));
    const unavailable = styles.filter((st) => !inSize(st));
    const inStockWord = (lang: LanguageCode) => loc(VOCAB.inStock, lang, 'in stock');
    const availableText = (lang: LanguageCode) => available.map((st) => {
      const v = inSize(st)!;
      return `${styleName(st, lang)} – ${formatPaise(v.pricePaise)} (${v.stock} ${inStockWord(lang)})`;
    }).join('; ');
    const unavailableText = (lang: LanguageCode) => unavailable.map((st) => `${styleName(st, lang)} (${inStockWord(lang)}: ${sizesText(inStockSizes(st), lang)})`).join('; ');
    const ids = [...available.map((st) => inSize(st)!.id), ...unavailable.flatMap((st) => st.variants.filter((v) => v.stock > 0).map((v) => v.id))].slice(0, 12);
    if (available.length === 0) {
      const what = (lang: LanguageCode) => describeRequest({ ...constraintsOf(focus), size: undefined }, lang, false);
      return { intent, customer: { key: 'size_none', vars: (lang) => ({ size, what: what(lang), unavailable: unavailableText(lang) }) }, productIds: ids };
    }
    if (unavailable.length === 0) return { intent, customer: { key: 'size_all', vars: (lang) => ({ size, available: availableText(lang) }) }, productIds: ids };
    return { intent, customer: { key: 'size_some', vars: (lang) => ({ size, available: availableText(lang), unavailable: unavailableText(lang) }) }, productIds: ids };
  }

  /**
   * "Show me another option": real in-stock styles not shown yet in this conversation. Every
   * requirement the customer stated still applies; if nothing new meets them all, the reply
   * says so and offers alternatives, each labelled with the requirement it relaxes.
   */
  private handleMoreOptions(sessionId: string, parsed: ParsedUtterance): Reply {
    const intent: Intent = 'more_options';
    const focus = this.resolveFocus(sessionId, parsed);
    const shown = new Set(focus.shown ?? []);
    if (!focus.category && shown.size === 0) return { intent, customer: { key: 'need_product_for_more', vars: noVars }, productIds: [] };
    const c = constraintsOf(focus);
    const products = listProducts(this.db, { category: c.category });
    // Nothing has ever matched this request: answer it as a search, leaving out what was already shown.
    if (searchCatalogue(products, c).exact.length === 0) return this.handleSearch(focus, intent, shown);
    const result = searchCatalogue(products, c, { isExcluded: (st) => shown.has(st.key) });
    const what = (lang: LanguageCode) => describeRequest(c, lang);

    if (result.exact.length > 0) {
      const fresh = result.exact;
      // A single new option becomes the product under discussion ("I want an XL" then refers to it).
      if (fresh.length === 1) updateSession(this.db, sessionId, { focus: { ...getSession(this.db, sessionId).focus, category: fresh[0]!.category, colour: fresh[0]!.colour } });
      return {
        intent,
        customer: { key: 'more_found', vars: (lang) => ({ what: what(lang), list: stockLines(fresh, lang), question: fillTemplate(c.size ? 'q_which' : 'q_which_size', lang, {}) }) },
        productIds: fresh.flatMap((st) => st.variants.map((v) => v.id)).slice(0, 12),
      };
    }
    const alternatives = alternativeParts(c, result);
    if (alternatives.length === 0) return { intent, customer: { key: 'more_none', vars: (lang) => ({ what: what(lang) }) }, productIds: [] };
    const parts: ReplyPart[] = [{ key: 'more_none_short', vars: (lang) => ({ what: what(lang) }) }, ...alternatives, { key: 'alt_question', vars: noVars }];
    return { intent, customer: composed(parts), productIds: alternativeIds(result) };
  }

  /** Goodbye only ends the chat politely; an unconfirmed order is pointed out, never placed. */
  private handleFarewell(sessionId: string): Reply {
    const intent: Intent = 'farewell';
    const quote = quoteForSession(this.db, sessionId);
    if (quote.lines.length > 0) {
      const count = quote.lines.reduce((n, l) => n + l.quantity, 0);
      return { intent, customer: { key: 'farewell_cart', vars: () => ({ count, total: formatPaise(quote.totalPaise) }) }, productIds: [] };
    }
    const store = getStoreSettings(this.db);
    return { intent, customer: { key: 'farewell', vars: () => ({ store: store.name }) }, productIds: [] };
  }

  private handleDiscount(sessionId: string, parsed: ParsedUtterance): Reply {
    const intent: Intent = 'discount_request';
    const session = getSession(this.db, sessionId);
    if (session.cart.length === 0) return { intent, customer: { key: 'discount_need_items', vars: noVars }, productIds: [] };
    const { request, created } = requestDiscount(this.db, sessionId, parsed.discountBps ?? null);
    if (!created) return { intent, customer: { key: 'discount_pending', vars: noVars }, productIds: [] };
    const subtotal = formatPaise(request.subtotalPaiseAtRequest);
    if (request.requestedBps) {
      const percent = formatBps(request.requestedBps);
      return {
        intent,
        customer: { key: 'discount_requested_pct', vars: () => ({ percent }) },
        shopkeeper: { key: 'shop_discount_alert_pct', vars: () => ({ percent, subtotal }) },
        productIds: [],
      };
    }
    return {
      intent,
      customer: { key: 'discount_requested', vars: noVars },
      shopkeeper: { key: 'shop_discount_alert', vars: () => ({ subtotal }) },
      productIds: [],
    };
  }

  private handlePrepareOrder(sessionId: string): Reply {
    const intent: Intent = 'prepare_order';
    const quote = quoteForSession(this.db, sessionId);
    if (quote.lines.length === 0) return { intent, customer: { key: 'order_empty', vars: noVars }, productIds: [] };
    const count = quote.lines.reduce((n, l) => n + l.quantity, 0);
    return {
      intent,
      customer: { key: 'order_ready', vars: () => ({ count, total: formatPaise(quote.totalPaise) }) },
      productIds: quote.lines.map((l) => l.productId),
    };
  }
}

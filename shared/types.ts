import type { LanguageCode } from './languages';

export type { LanguageCode } from './languages';

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export interface StoreSettings {
  name: string;
  tagline: string;
  shopkeeperLanguage: LanguageCode;
  defaultCustomerLanguage: LanguageCode;
  /** Maximum discount the shopkeeper may approve, in basis points (1000 = 10%). */
  maxDiscountBps: number;
  address: string;
  phone: string;
  openingHours: string;
  /** A product variant at or below this stock is reported as running low. */
  lowStockThreshold: number;
  shopkeepersCanApproveDiscounts: boolean;
  /** 'auto' uses Gemini/Groq when configured; 'deterministic' never calls an external model. */
  samReasoning: 'auto' | 'deterministic';
  setupCompletedAt: string | null;
  updatedAt: string;
}

export type StaffRole = 'owner' | 'shopkeeper';

export interface StaffIdentity {
  role: StaffRole;
  accountId: number | null;
  name: string;
  /** True for the pre-accounts shared PIN, kept only until an owner account exists. */
  legacy: boolean;
}

export interface StaffAccount {
  id: number;
  name: string;
  role: StaffRole;
  active: boolean;
  createdAt: string;
}

export interface SetupStatus {
  setupRequired: boolean;
  hasOwnerAccount: boolean;
  /** The store exists but still relies on the shared PIN. */
  legacyPin: boolean;
}

export interface Product {
  id: number;
  sku: string;
  name: string;
  /** Localised display names keyed by language code (falls back to `name`). */
  names: Partial<Record<LanguageCode, string>>;
  category: string;
  colour: string;
  size: string;
  /** Material as the owner recorded it ("Genuine leather"); null when not recorded. Never guessed. */
  material: string | null;
  /** Normalised material used for matching ("leather"); null when not recorded. */
  materialKey: string | null;
  pricePaise: number;
  stock: number;
  active: boolean;
}

export interface CartItem {
  productId: number;
  quantity: number;
}

export interface QuoteLine {
  productId: number;
  sku: string;
  name: string;
  colour: string;
  size: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
  inStock: number;
}

export interface Quote {
  lines: QuoteLine[];
  subtotalPaise: number;
  discountBps: number;
  discountPaise: number;
  totalPaise: number;
  discountRequestId: number | null;
  /** Problems that would block an order (e.g. insufficient stock). */
  problems: string[];
}

export type Speaker = 'customer' | 'shopkeeper' | 'assistant';

export type RenderStatus =
  | 'original' // shown in the language it was spoken in
  | 'translated' // translated by a provider
  | 'template' // deterministic, pre-written localised template
  | 'unsupported' // no provider could translate it honestly
  | 'error'; // provider failed

export type ProviderName = 'sarvam' | 'demo-phrasebook' | 'template' | 'browser' | 'none';

export interface RenderedText {
  text: string | null;
  language: LanguageCode;
  status: RenderStatus;
  provider: ProviderName;
  note?: string;
}

export type Intent =
  | 'greeting'
  | 'product_search'
  | 'stock_check'
  | 'price_check'
  | 'size_enquiry'
  | 'colour_enquiry'
  | 'add_to_cart'
  | 'discount_request'
  | 'prepare_order'
  | 'thanks'
  | 'farewell'
  | 'recommendation'
  | 'more_options'
  | 'size_request'
  | 'unknown'
  | 'relay';

/**
 * How a customer message was handled (copied onto SAM's reply):
 * sam_answered – SAM answered automatically from the database;
 * needs_shopkeeper – SAM could not answer; a person must reply;
 * clarification – SAM asked the customer a question;
 * routed_for_approval – sent to staff (e.g. discount);
 * awaiting_confirmation – waiting for the customer to confirm;
 * shopkeeper_reply – written by the shopkeeper.
 */
export type MessageHandling = 'sam_answered' | 'needs_shopkeeper' | 'clarification' | 'routed_for_approval' | 'awaiting_confirmation' | 'shopkeeper_reply';

export type ConversationState = 'idle' | 'sam_answered' | 'waiting_for_shopkeeper' | 'clarification_required' | 'awaiting_customer_confirmation' | 'ordered' | 'closed';

export interface ConversationMessage {
  id: number;
  sessionId: string;
  speaker: Speaker;
  original: { text: string; language: LanguageCode };
  forCustomer: RenderedText | null;
  forShopkeeper: RenderedText | null;
  intent: Intent | null;
  handling: MessageHandling | null;
  products: Product[];
  createdAt: string;
}

export interface ConversationFocus {
  category?: string;
  colour?: string;
  size?: string;
  /** Normalised material the customer asked for ("cotton"); matched only against recorded materials. */
  material?: string;
  /** The customer's stated maximum budget in integer paise; kept until they state a new one. */
  maxPricePaise?: number;
  /** Intended use for recommendations: formal, casual, wedding, festive or winter. */
  use?: string;
  /** Styles (category|colour, plus |material when recorded) already shown, so "other options" never repeats them. */
  shown?: string[];
  /** An interpretation waiting for the customer's yes/no (English pivot text). Valid for one turn. */
  pending?: { text: string };
}

export type SessionStatus = 'active' | 'ordered' | 'closed';

export interface ConversationSession {
  id: string;
  customerLanguage: LanguageCode;
  shopkeeperLanguage: LanguageCode;
  status: SessionStatus;
  cart: CartItem[];
  focus: ConversationFocus;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationSnapshot {
  session: ConversationSession;
  messages: ConversationMessage[];
  quote: Quote;
  discountRequests: DiscountRequest[];
  /** What the conversation is waiting for right now, derived from real messages and requests. */
  state: { state: ConversationState; reason: string };
}

export type DiscountStatus = 'pending' | 'approved' | 'rejected' | 'used';

export interface DiscountRequest {
  id: number;
  sessionId: string;
  requestedBps: number | null;
  approvedBps: number | null;
  status: DiscountStatus;
  subtotalPaiseAtRequest: number;
  maxDiscountBpsAtDecision: number | null;
  decidedAt: string | null;
  note: string | null;
  createdAt: string;
}

export type OrderStatus = 'confirmed' | 'completed' | 'cancelled';

export interface OrderItem {
  productId: number;
  sku: string;
  name: string;
  colour: string;
  size: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
}

export interface Order {
  id: number;
  orderNumber: string;
  sessionId: string | null;
  status: OrderStatus;
  /** Samvok never processes payments: every order is created unpaid. */
  paymentStatus: 'unpaid';
  items: OrderItem[];
  subtotalPaise: number;
  discountBps: number;
  discountPaise: number;
  totalPaise: number;
  discountRequestId: number | null;
  createdAt: string;
}

export interface ProviderStatus {
  provider: ProviderName;
  available: boolean;
  message: string;
}

export interface VoiceStatus {
  sarvamConfigured: boolean;
  /** 'sarvam' when a key is configured; 'unavailable' otherwise (browser speech may still work on the device). */
  mode: 'sarvam' | 'unavailable';
  /** Real health from actual calls: never "connected" until a request succeeded. */
  health: ProviderHealth;
  speechToText: ProviderStatus;
  translation: ProviderStatus;
  textToSpeech: ProviderStatus;
  maxRecordingSeconds: number;
  demoPhrases: { id: string; speaker: 'customer' | 'shopkeeper'; texts: Partial<Record<LanguageCode, string>> }[];
  /** Outcome of the most recent real Sarvam call per capability (null = not called since start). */
  sarvamLastCalls: Record<'speechToText' | 'translation' | 'textToSpeech', ProviderCallResult | null>;
}

export interface ProviderCallResult { ok: boolean; at: string; error?: string }

/** not_configured · unverified (configured, not called yet) · healthy · degraded (some calls failing) · unavailable */
export type ProviderHealth = 'not_configured' | 'unverified' | 'healthy' | 'degraded' | 'unavailable';

export interface ReasoningProviderStatus {
  configured: boolean;
  model: string | null;
  lastCall: ProviderCallResult | null;
  health: ProviderHealth;
  /** While set, requests skip this provider after a retryable failure (rate limit, overload). */
  cooldownUntil: string | null;
}
export interface ReasoningStatus { gemini: ReasoningProviderStatus; groq: ReasoningProviderStatus; available: boolean }

export interface HealthResponse {
  status: 'ok';
  database: 'ok';
  voice: VoiceStatus;
  reasoning: ReasoningStatus;
  setup: SetupStatus;
  version: string;
}

export interface AuthLoginResponse {
  token: string;
  role: StaffRole;
  staff: StaffIdentity;
  expiresAt: string;
}

export interface AuditLogEntry {
  id: number;
  actor: string;
  action: string;
  entityType: string;
  entityId: string | null;
  details: unknown;
  createdAt: string;
}

export interface InventoryWarning {
  productId: number;
  sku: string;
  name: string;
  colour: string;
  size: string;
  stock: number;
  level: 'out' | 'low';
}

/** Owner dashboard figures, all computed from SQLite records at request time. */
export interface DashboardData {
  generatedAt: string;
  lowStockThreshold: number;
  products: { activeVariants: number; activeStyles: number; totalUnits: number; stockValuePaise: number };
  interactions: { conversationsTotal: number; conversationsToday: number; customerMessagesToday: number };
  orders: { todayCount: number; todayValuePaise: number; openCount: number; confirmedValuePaise: number };
  approvals: { pendingDiscounts: number; pendingSamProposals: number };
  warnings: InventoryWarning[];
  recentOrders: Order[];
  recentActivity: AuditLogEntry[];
}

export type SamDestination =
  | 'home' | 'modes' | 'about' | 'setup' | 'customer' | 'shop' | 'owner.overview' | 'inventory' | 'orders'
  | 'approvals' | 'employees' | 'settings' | 'knowledge' | 'ai';

export type SamAction =
  | { type: 'navigate'; to: string; label: string; auto: boolean }
  | { type: 'tour' };

export interface SamProposalView {
  id: string;
  kind: 'add_stock' | 'create_product';
  summary: string;
  details: [label: string, value: string][];
  expiresAt: string;
}

export interface SamTurnResponse {
  heard: string;
  /** English text SAM interpreted (after translation/correction), or null if it could not be understood. */
  understood: string | null;
  tool: string;
  reply: { text: string; language: LanguageCode; translated: boolean; note?: string };
  action: SamAction | null;
  proposal: SamProposalView | null;
  sources: { id: string; title: string; source: string }[];
  reasoning: { provider: 'gemini' | 'groq' | 'deterministic'; model: string | null; fallbackReason: string | null };
  corrections: { from: string; to: string }[];
}

export interface SamProposalResult {
  status: 'confirmed' | 'cancelled' | 'failed';
  message: string;
  product?: Product;
}

import { useEffect, useRef } from 'react';
import { AlertTriangle, Bot, Hand, Store, User, Volume2 } from 'lucide-react';
import type { ConversationMessage, LanguageCode, Product, RenderedText } from '../../../shared/types';
import { getLanguage } from '../../../shared/languages';
import { formatPaise } from '../../../shared/money';
import { cx } from './ui';

export type Perspective = 'customer' | 'shopkeeper';

const langName = (code: LanguageCode) => getLanguage(code).name;

function providerLabel(r: RenderedText): string {
  if (r.status === 'template') return 'Samvok';
  if (r.provider === 'demo-phrasebook') return 'test phrasebook';
  if (r.provider === 'sarvam') return 'Sarvam';
  return r.provider;
}

function Untranslated({ r, original }: { r: RenderedText; original: ConversationMessage['original'] }) {
  return (
    <div className="space-y-1.5">
      <p className="text-lg leading-snug">{original.text}</p>
      <p className="flex items-start gap-1.5 text-xs font-medium text-madder">
        <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
        {r.status === 'error' ? 'Translation failed' : `No ${langName(r.language)} translation available`}
        {r.note ? ` – ${r.note}` : ''}
      </p>
    </div>
  );
}

/** The text a given participant should see for a message, plus secondary info. */
export function visibleText(m: ConversationMessage, perspective: Perspective): string | null {
  const r = perspective === 'customer' ? m.forCustomer : m.forShopkeeper;
  return r?.text ?? null;
}

export function MessageBubble({ m, perspective, onSpeak }: { m: ConversationMessage; perspective: Perspective; onSpeak?: (text: string, lang: LanguageCode) => void }) {
  const mine = m.speaker === perspective;
  const r = perspective === 'customer' ? m.forCustomer : m.forShopkeeper;
  const who = m.speaker === 'assistant' ? 'SAM · automatic reply' : m.speaker === 'customer' ? (perspective === 'customer' ? 'You' : 'Customer') : perspective === 'shopkeeper' ? 'You' : 'Shopkeeper';
  const needsReply = perspective === 'shopkeeper' && m.speaker === 'customer' && m.handling === 'needs_shopkeeper';
  const Icon = m.speaker === 'assistant' ? Bot : m.speaker === 'customer' ? User : Store;
  const translated = r && (r.status === 'translated' || r.status === 'template') && m.original.language !== r.language;
  const showOriginal = translated && m.speaker !== 'assistant';

  return (
    <li className={cx('flex animate-rise gap-2.5', mine ? 'flex-row-reverse' : 'flex-row')}>
      <span
        aria-hidden
        className={cx(
          'mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
          m.speaker === 'assistant' ? 'bg-sam text-on-sam' : m.speaker === 'customer' ? 'bg-primary text-on-primary' : 'bg-primary text-on-primary',
        )}
      >
        <Icon className="h-4 w-4" />
      </span>
      <div
        className={cx(
          'max-w-[85%] rounded-2xl px-4 py-3 shadow-sm',
          mine ? 'rounded-tr-sm bg-primary text-on-primary' : m.speaker === 'assistant' ? 'rounded-tl-sm border border-sam/40 bg-sam-soft/60' : needsReply ? 'rounded-tl-sm border-2 border-attention bg-surface' : 'rounded-tl-sm border border-line bg-surface',
        )}
      >
        <div className={cx('mb-1 flex flex-wrap items-center gap-x-2 text-xs font-semibold', mine ? 'text-on-primary/75' : 'text-muted')}>
          <span>{who}</span>
          {needsReply && <span className="inline-flex items-center gap-1 rounded-md bg-attention px-1.5 py-0.5 text-on-attention"><Hand className="h-3 w-3" aria-hidden />Shopkeeper response required</span>}
          {r?.status === 'unsupported' && r.text && <span className="font-normal text-madder">· {r.note}</span>}
        </div>
        {r && (r.status === 'unsupported' || r.status === 'error') && !r.text ? (
          <Untranslated r={r} original={m.original} />
        ) : showOriginal ? (
          // Translation and original are labelled separately so nobody mistakes one for the other.
          <dl className="space-y-1.5">
            <div>
              <dt className={cx('text-[11px] font-bold uppercase tracking-wider', mine ? 'text-on-primary/75' : 'text-muted')}>Translation · {langName(r!.language)} · {providerLabel(r!)}</dt>
              <dd className={cx('leading-snug', perspective === 'customer' ? 'text-lg' : 'text-base')}>{r!.text}</dd>
            </div>
            <div className={cx('border-t pt-1.5', mine ? 'border-on-primary/25' : 'border-line')}>
              <dt className={cx('text-[11px] font-bold uppercase tracking-wider', mine ? 'text-on-primary/75' : 'text-muted')}>Original · {langName(m.original.language)}</dt>
              <dd lang={getLanguage(m.original.language).browserTag} className={cx('text-sm', mine ? 'text-on-primary/85' : 'text-fg-soft')}>{m.original.text}</dd>
            </div>
          </dl>
        ) : (
          <p className={cx('leading-snug', perspective === 'customer' ? 'text-lg' : 'text-base')}>{r?.text ?? m.original.text}</p>
        )}
        {perspective === 'shopkeeper' && m.speaker === 'shopkeeper' && m.forCustomer && (
          <p className="mt-1.5 border-t border-on-primary/25 pt-1.5 text-sm text-on-primary/85">
            {m.forCustomer.text ? <>Customer hears ({langName(m.forCustomer.language)}): “{m.forCustomer.text}”</> : <>⚠ Customer could not be given a {langName(m.forCustomer.language)} translation{m.forCustomer.note ? ` – ${m.forCustomer.note}` : ''}</>}
          </p>
        )}
        {onSpeak && r?.text && !mine && (
          <button
            type="button"
            onClick={() => onSpeak(r.text!, r.language)}
            className="mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold text-ink-soft hover:bg-sand"
          >
            <Volume2 className="h-3.5 w-3.5" aria-hidden /> Play
          </button>
        )}
        {m.products.length > 0 && perspective === 'customer' && <ProductStrip products={m.products} language={r?.language ?? 'en-IN'} />}
      </div>
    </li>
  );
}

export function ProductStrip({ products, language }: { products: Product[]; language: LanguageCode }) {
  return (
    <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
      {products.slice(0, 6).map((p) => (
        <li key={p.id} className="rounded-xl border border-line bg-paper px-3 py-2 text-ink">
          <p className="truncate text-sm font-semibold">{p.names[language] ?? p.name}</p>
          <p className="text-xs text-muted">Size {p.size}{p.material ? ` · ${p.material}` : ''}</p>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-sm font-bold">{formatPaise(p.pricePaise)}</span>
            <span className={cx('text-xs font-semibold', p.stock === 0 ? 'text-madder' : p.stock <= 3 ? 'text-attention-ink' : 'text-peacock')}>
              {p.stock === 0 ? 'Out of stock' : `${p.stock} left`}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function MessageList({ messages, perspective, onSpeak, empty }: { messages: ConversationMessage[]; perspective: Perspective; onSpeak?: (text: string, lang: LanguageCode) => void; empty?: string }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages.length]);
  if (messages.length === 0) return <p className="py-10 text-center text-muted">{empty ?? 'No messages yet.'}</p>;
  return (
    <div>
      <ol className="space-y-4" aria-live="polite" aria-label="Conversation">
        {messages.map((m) => <MessageBubble key={m.id} m={m} perspective={perspective} onSpeak={onSpeak} />)}
      </ol>
      <div ref={end} />
    </div>
  );
}

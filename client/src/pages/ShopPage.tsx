import { useEffect, useRef, useState } from 'react';
import { LayoutDashboard, LogOut, Search, Volume2, VolumeX } from 'lucide-react';
import type { ConversationSnapshot, DiscountRequest, LanguageCode, Order, Product, VoiceStatus } from '../../../shared/types';
import { getLanguage } from '../../../shared/languages';
import { formatBps, formatPaise } from '../../../shared/money';
import { DiscountCard } from '../components/DiscountCard';
import { OrdersPanel } from '../components/OrdersPanel';
import { TalkToSamButton } from '../components/sam/TalkToSamButton';
import { ThemeToggle } from '../components/ThemeToggle';
import { Composer } from '../components/Composer';
import { MessageList } from '../components/Conversation';
import { LanguageSelect } from '../components/LanguageSelect';
import { Logo } from '../components/Logo';
import { MicButton } from '../components/MicButton';
import { PinLogin } from '../components/PinLogin';
import { QuoteSummary } from '../components/QuoteSummary';
import { Badge, Card, cx, Notice, Spinner } from '../components/ui';
import { useVoiceCapture } from '../components/useVoiceCapture';
import { VoiceModeBanner } from '../components/VoiceModeBanner';
import { api, ApiError, errorMessage } from '../lib/api';
import { usePolling, useStaff, type StoreInfo } from '../lib/hooks';
import { Link, useTitle } from '../lib/router';
import { logoutStaff } from './OwnerPage';
import { speak, stopSpeaking } from '../voice';

function ProductLookup({ highlight }: { highlight: Product[] }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Product[] | null>(null);
  useEffect(() => {
    if (!q.trim()) { setResults(null); return; }
    const id = setTimeout(() => {
      api<{ products: Product[] }>(`/products?search=${encodeURIComponent(q.trim())}`).then((r) => setResults(r.products)).catch(() => setResults([]));
    }, 200);
    return () => clearTimeout(id);
  }, [q]);
  const rows = results ?? highlight;
  return (
    <div>
      <label className="flex items-center gap-2 rounded-xl border border-line bg-ivory px-3 py-2">
        <Search className="h-4 w-4 text-muted" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search stock (e.g. kurta, jeans)" className="w-full bg-transparent text-sm outline-none" aria-label="Search products" />
      </label>
      <p className="mt-3 text-xs font-semibold uppercase tracking-wider text-muted">{results ? `${rows.length} results` : 'Last discussed'}</p>
      {rows.length === 0 ? <p className="mt-2 text-sm text-muted">Nothing yet.</p> : (
        <table className="mt-1 w-full text-sm">
          <tbody>
            {rows.slice(0, 12).map((p) => (
              <tr key={p.id} className="border-b border-line/60 last:border-0">
                <td className="py-1.5 pr-2"><span className="font-medium">{p.name}</span> <span className="text-muted">· {p.size}</span></td>
                <td className="py-1.5 text-right tabular-nums">{formatPaise(p.pricePaise)}</td>
                <td className={cx('py-1.5 pl-3 text-right font-semibold tabular-nums', p.stock === 0 ? 'text-madder' : p.stock <= 3 ? 'text-attention-ink' : 'text-peacock')}>{p.stock}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** What the conversation is waiting for, so the shopkeeper knows when to step in. */
const STATE_VIEW: Record<ConversationSnapshot['state']['state'], { label: string; tone: string }> = {
  idle: { label: 'Waiting for the customer', tone: 'border-line bg-surface-2 text-fg-soft' },
  sam_answered: { label: 'SAM answered', tone: 'border-primary/40 bg-primary-soft text-primary-ink' },
  waiting_for_shopkeeper: { label: 'Shopkeeper response required', tone: 'border-attention bg-attention-soft text-attention-ink' },
  clarification_required: { label: 'Clarification required', tone: 'border-sam/50 bg-sam-soft text-sam-ink' },
  awaiting_customer_confirmation: { label: 'Awaiting customer confirmation', tone: 'border-sam/50 bg-sam-soft text-sam-ink' },
  ordered: { label: 'Order confirmed', tone: 'border-primary/40 bg-primary-soft text-primary-ink' },
  closed: { label: 'Conversation closed', tone: 'border-line bg-surface-2 text-fg-soft' },
};

function ConversationStateBanner({ state }: { state: ConversationSnapshot['state'] }) {
  const v = STATE_VIEW[state.state];
  return (
    <div role="status" aria-live="polite" className={cx('flex flex-wrap items-baseline gap-x-2 border-b-2 px-5 py-2.5', v.tone)}>
      <span className="font-bold">{v.label}</span>
      <span className="text-sm">{state.reason}</span>
    </div>
  );
}

function ShopConsole({ info, voice, onLogout }: { info: StoreInfo | null; voice: VoiceStatus | null; onLogout: () => void }) {
  const staff = useStaff();
  const [snapshot, setSnapshot] = useState<ConversationSnapshot | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [pending, setPending] = useState<DiscountRequest[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speakNote, setSpeakNote] = useState<string | null>(null);
  const lastSpoken = useRef<number | null>(null);
  const [myLang, setMyLang] = useState<LanguageCode>(info?.store?.shopkeeperLanguage ?? 'hi-IN');

  const refresh = async () => {
    try {
      const [a, d] = await Promise.all([
        api<{ snapshot: ConversationSnapshot | null; order: Order | null }>('/conversation/active', { as: 'staff' }),
        api<{ requests: DiscountRequest[] }>('/discount-requests?status=pending', { as: 'staff' }),
      ]);
      setSnapshot(a.snapshot); setOrder(a.order); setPending(d.requests); setError(null); setLoaded(true);
      if (a.snapshot) setMyLang(a.snapshot.session.shopkeeperLanguage);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onLogout();
      else setError(errorMessage(e));
    }
  };
  usePolling(refresh, 2000);

  // Read customer messages aloud in the shopkeeper's language (opt-in).
  useEffect(() => {
    if (!snapshot) return;
    const maxId = snapshot.messages.at(-1)?.id ?? 0;
    if (lastSpoken.current === null) { lastSpoken.current = maxId; return; }
    const fresh = snapshot.messages.filter((m) => m.id > lastSpoken.current! && m.speaker === 'customer' && m.forShopkeeper?.text);
    lastSpoken.current = maxId;
    if (autoSpeak && fresh.length) {
      const m = fresh.at(-1)!;
      speak(m.forShopkeeper!.text!, m.forShopkeeper!.language, voice, 'staff').then((r) => setSpeakNote(r.ok ? null : `Spoken audio unavailable: ${r.reason}`));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot?.messages.at(-1)?.id]);

  const sendTurn = async (text: string) => {
    if (!snapshot) return;
    setSending(true); setError(null);
    try {
      const res = await api<{ snapshot: ConversationSnapshot }>('/conversation/turn', { body: { sessionId: snapshot.session.id, speaker: 'shopkeeper', text, language: myLang }, as: 'staff' });
      setSnapshot(res.snapshot);
    } catch (e) { setError(errorMessage(e)); }
    finally { setSending(false); }
  };

  const capture = useVoiceCapture({ language: myLang, voice, as: 'staff', onText: (t) => void sendTurn(t) });

  const changeLang = async (l: LanguageCode) => {
    setMyLang(l);
    if (snapshot) {
      try {
        const res = await api<{ snapshot: ConversationSnapshot }>(`/conversation/sessions/${snapshot.session.id}`, { method: 'PATCH', body: { shopkeeperLanguage: l }, as: 'staff' });
        setSnapshot(res.snapshot);
      } catch (e) { setError(errorMessage(e)); }
    }
  };

  const active = snapshot?.session.status === 'active';
  const sessionPending = pending.filter((p) => p.sessionId === snapshot?.session.id);
  const otherPending = pending.filter((p) => p.sessionId !== snapshot?.session.id);
  const lastProducts = [...(snapshot?.messages ?? [])].reverse().find((m) => m.products.length)?.products ?? [];
  const maxBps = info?.store?.maxDiscountBps ?? 0;
  const canDecide = staff?.role === 'owner' || !!info?.store?.shopkeepersCanApproveDiscounts;

  return (
    <div className="flex min-h-full flex-col">
      <header className="border-b border-line bg-surface">
        <div className="rule-brand" aria-hidden />
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
          <Logo />
          <span className="hidden h-8 w-px bg-line sm:block" />
          <div className="min-w-0 flex-1">
            <p className="font-bold">Shopkeeper mode</p>
            <p className="text-sm text-muted">{info?.store?.name}{staff ? ` · signed in as ${staff.name} (${staff.role === 'owner' ? 'Owner' : 'Shopkeeper'})` : ''}</p>
          </div>
          <VoiceModeBanner voice={voice} />
          <LanguageSelect id="shop-lang" label="Your language" value={myLang} onChange={changeLang} />
          <button type="button" onClick={() => { setAutoSpeak((v) => !v); stopSpeaking(); }} aria-pressed={autoSpeak} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line hover:border-primary/60" aria-label={autoSpeak ? 'Stop reading customer messages aloud' : 'Read customer messages aloud'}>
            {autoSpeak ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5 text-muted" />}
          </button>
          {staff?.role === 'owner' && <Link to="/owner" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line hover:border-primary/60" aria-label="Owner mode"><LayoutDashboard className="h-5 w-5" /></Link>}
          <TalkToSamButton />
          <ThemeToggle />
          <button type="button" onClick={onLogout} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line hover:border-primary/60" aria-label="Sign out"><LogOut className="h-5 w-5" /></button>
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-7xl flex-1 gap-5 px-4 py-5 lg:grid-cols-[minmax(0,1fr)_400px]">
        <Card className="flex min-h-[60vh] flex-col lg:sticky lg:top-4 lg:max-h-[calc(100vh-7rem)] lg:self-start">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
            <h2 className="font-bold">Live conversation</h2>
            {snapshot ? (
              <>
                <Badge tone="info">Customer speaks {getLanguage(snapshot.session.customerLanguage).name}</Badge>
                <Badge tone={active ? 'ok' : 'neutral'}>{snapshot.session.status}</Badge>
              </>
            ) : <Badge>Waiting for a customer</Badge>}
          </div>
          {snapshot && <ConversationStateBanner state={snapshot.state} />}
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
            {!loaded ? <Spinner /> : snapshot ? (
              <MessageList messages={snapshot.messages} perspective="shopkeeper" onSpeak={(t, l) => void speak(t, l, voice, 'staff')} />
            ) : (
              <p className="py-16 text-center text-muted">No customer yet. Open the <a className="font-semibold text-accent-ink underline" href="/customer" target="_blank" rel="noreferrer">customer screen</a> on another device or tab and choose a language.</p>
            )}
          </div>
          <div className="space-y-3 border-t border-line bg-ivory/60 px-5 py-4">
            {error && <Notice tone="bad">{error}</Notice>}
            {capture.error && <Notice tone="warn">{capture.error}</Notice>}
            {speakNote && autoSpeak && <Notice tone="info" className="text-xs">{speakNote}</Notice>}
            {!capture.availability.ok && <Notice tone="warn" className="text-xs">{capture.availability.reason}</Notice>}
            <div className="flex items-center gap-4">
              <MicButton size="md" tone="marigold" state={capture.state} disabled={!active || sending || !capture.availability.ok} onStart={capture.start} onStop={capture.stop} label="" secondsLeft={capture.secondsLeft} />
              <div className="min-w-0 flex-1 space-y-2">
                {capture.interim && capture.state !== 'idle' && <p className="text-sm text-ink-soft">“{capture.interim}”</p>}
                <Composer onSend={sendTurn} placeholder={`Reply in ${getLanguage(myLang).name}…`} disabled={!active || sending} lang={getLanguage(myLang).browserTag} />
              </div>
            </div>
          </div>
        </Card>

        <aside className="space-y-5">
          <Card className="p-5">
            <h2 className="mb-3 flex items-center justify-between font-bold">Discount approvals {pending.length > 0 && <Badge tone="warn">{pending.length} pending</Badge>}</h2>
            {sessionPending.length === 0 && otherPending.length === 0 && <p className="text-sm text-muted">No pending requests. Your limit is {formatBps(maxBps)}.</p>}
            <div className="space-y-3">
              {[...sessionPending, ...otherPending].map((r) => <DiscountCard key={r.id} request={r} maxBps={maxBps} canDecide={canDecide} onDecided={() => void refresh()} />)}
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 font-bold">Current basket</h2>
            {order ? (
              <>
                <div className="mb-3 flex flex-wrap gap-2"><Badge tone="ok">Order {order.orderNumber}</Badge><Badge tone="warn">Unpaid</Badge></div>
                <QuoteSummary order={order} compact />
              </>
            ) : snapshot ? <QuoteSummary quote={snapshot.quote} compact /> : <p className="text-sm text-muted">No items yet.</p>}
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 font-bold">Orders to hand over</h2>
            <OrdersPanel compact initialFilter="open" />
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 font-bold">Product lookup</h2>
            <ProductLookup highlight={lastProducts} />
          </Card>
        </aside>
      </div>
    </div>
  );
}

export function ShopPage({ info, voice }: { info: StoreInfo | null; voice: VoiceStatus | null }) {
  useTitle('Shopkeeper mode');
  const staff = useStaff();
  if (info?.setup.setupRequired) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="text-3xl font-bold">This shop is not set up yet</h1>
        <p className="mt-3 text-lg text-fg-soft">The owner needs to finish setup before the counter screen can be used.</p>
        <Link to="/setup" className="mt-6 inline-flex min-h-14 items-center rounded-lg bg-sam px-6 text-lg font-bold text-on-sam">Start setup</Link>
      </div>
    );
  }
  if (!staff) return <PinLogin title="Shopkeeper mode" need="staff" demoAuth={info?.demoAuth} />;
  return <ShopConsole info={info} voice={voice} onLogout={logoutStaff} />;
}

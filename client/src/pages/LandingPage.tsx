import { ArrowRight, AudioLines, BadgeCheck, LayoutDashboard, MessagesSquare, ShieldCheck, Store } from 'lucide-react';
import type { ReasoningStatus, VoiceStatus } from '../../../shared/types';
import { AppFooter, AppHeader } from '../components/AppHeader';
import { useSam } from '../components/sam/SamContext';
import { Notice } from '../components/ui';
import type { StoreInfo } from '../lib/hooks';
import { Link, useTitle } from '../lib/router';

function StatusStrip({ voice, reasoning }: { voice: VoiceStatus | null; reasoning: ReasoningStatus | null }) {
  if (!voice || !reasoning) return null;
  const word = { healthy: 'connected', unverified: 'configured, not yet checked', degraded: 'partly unavailable', unavailable: 'unavailable', not_configured: 'not configured' } as const;
  const ai = [reasoning.gemini, reasoning.groq].filter((p) => p.configured);
  const items = [
    {
      label: 'Voice',
      value: voice.sarvamConfigured ? `Sarvam Saaras, Translate and Bulbul · ${word[voice.health]}` : 'Voice service unavailable (Sarvam not configured) · typing works',
      on: voice.health === 'healthy',
    },
    {
      label: 'SAM reasoning',
      value: ai.length
        ? `${[reasoning.gemini.configured && `Gemini ${reasoning.gemini.model} · ${word[reasoning.gemini.health]}`, reasoning.groq.configured && `Groq ${reasoning.groq.model} · ${word[reasoning.groq.health]}`].filter(Boolean).join('; ')} · Samvok rules as fallback`
        : 'Samvok rules (no AI provider configured)',
      on: ai.some((p) => p.health === 'healthy'),
    },
  ];
  return (
    <section aria-label="What is switched on" className="border-y border-line bg-surface-2">
      <dl className="mx-auto grid max-w-6xl gap-3 px-4 py-4 sm:grid-cols-2 sm:px-6">
        {items.map((i) => (
          <div key={i.label} className="flex items-start gap-3">
            <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${i.on ? 'bg-primary' : 'bg-attention'}`} aria-hidden />
            <div><dt className="text-sm font-semibold text-muted">{i.label}</dt><dd className="font-medium">{i.value}</dd></div>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Illustrative exchange (labelled as an example) showing what each side sees. */
function ExampleExchange() {
  return (
    <figure className="rounded-xl border border-line bg-surface p-5">
      <figcaption className="mb-4 flex items-center justify-between text-sm">
        <span className="font-bold uppercase tracking-wider text-muted">Example at the counter</span>
        <span className="rounded-md bg-surface-2 px-2 py-0.5 font-semibold text-fg-soft">Illustration</span>
      </figcaption>
      <ol className="space-y-4">
        <li>
          <p className="text-xs font-bold uppercase tracking-wider text-muted">Customer says · Tamil</p>
          <p lang="ta" className="mt-1 rounded-lg bg-surface-2 px-3 py-2 text-lg">எனக்கு L அளவில் நீல சட்டை வேண்டும்</p>
        </li>
        <li>
          <p className="text-xs font-bold uppercase tracking-wider text-muted">Shopkeeper reads · Hindi</p>
          <p lang="hi" className="mt-1 rounded-lg bg-primary-soft px-3 py-2 text-lg text-primary-ink">मुझे L साइज़ में नीली शर्ट चाहिए</p>
        </li>
        <li>
          <p className="text-xs font-bold uppercase tracking-wider text-muted">Samvok answers from the shop’s own stock</p>
          <p className="mt-1 rounded-lg border-l-4 border-sam bg-sam-soft px-3 py-2 text-lg text-sam-ink">Blue shirt, size L: in stock, price from your inventory</p>
        </li>
      </ol>
    </figure>
  );
}

export function LandingPage({ info, voice, reasoning, error }: { info: StoreInfo | null; voice: VoiceStatus | null; reasoning: ReasoningStatus | null; error: string | null }) {
  useTitle('');
  const sam = useSam();
  const steps = [
    { n: '01', title: 'The customer speaks', body: 'In Tamil, Hindi, Bengali or any of 11 Indian languages. No app to install: the shop’s tablet listens.' },
    { n: '02', title: 'Samvok understands and checks', body: 'It translates for the shopkeeper and answers from the shop’s real stock and prices, never invented ones.' },
    { n: '03', title: 'People stay in charge', body: 'Discounts need the shopkeeper’s approval. Orders need the customer’s confirmation. SAM asks before changing anything.' },
  ];
  const people = [
    { icon: MessagesSquare, title: 'Customer', body: 'Asks about products, sizes and prices by voice, in their own language, and confirms their order.' },
    { icon: Store, title: 'Shopkeeper', body: 'Sees every message translated, replies by voice, approves discounts and hands over orders.' },
    { icon: LayoutDashboard, title: 'Owner', body: 'Sets up the shop, manages inventory and employees, and sees today’s business at a glance.' },
  ];
  return (
    <div className="flex min-h-full flex-col">
      <AppHeader right={<Link to="/modes" className="hidden min-h-11 items-center gap-2 rounded-lg bg-primary px-4 font-semibold text-on-primary hover:bg-primary-strong sm:inline-flex">Go to Dashboard</Link>} />
      <main className="flex-1">
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1.15fr_1fr] lg:py-20">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.18em] text-sam-ink">Voice-first business assistant for Indian shops</p>
            <h1 className="mt-4 font-display text-5xl font-semibold leading-[1.02] tracking-tight sm:text-6xl">
              Speak your language.<br /><span className="text-primary-ink">Sell in theirs.</span>
            </h1>
            <p className="mt-6 max-w-xl text-xl leading-relaxed text-fg-soft">
              Samvok sits on the shop counter and lets a shopkeeper and a customer talk to each other in their own languages, with answers taken from the shop’s real inventory.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/modes" className="inline-flex min-h-14 items-center gap-2 rounded-lg bg-primary px-7 text-lg font-bold text-on-primary hover:bg-primary-strong">
                Go to Dashboard <ArrowRight className="h-5 w-5" aria-hidden />
              </Link>
              <button type="button" onClick={() => sam.open()} className="inline-flex min-h-14 items-center gap-2 rounded-lg border-2 border-sam px-6 text-lg font-bold text-sam-ink hover:bg-sam-soft">
                <AudioLines className="h-5 w-5" aria-hidden /> Talk to SAM
              </button>
            </div>
            {info?.setup.setupRequired && <p className="mt-4 text-fg-soft">New here? <Link to="/setup" className="font-semibold text-accent-ink underline underline-offset-4">Set up your shop</Link> in a few minutes.</p>}
            {error && <Notice tone="bad" className="mt-6">Could not reach the Samvok server: {error}</Notice>}
          </div>
          <ExampleExchange />
        </section>

        <StatusStrip voice={voice} reasoning={reasoning} />

        <section aria-labelledby="how" className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 id="how" className="text-3xl font-bold tracking-tight">How it works</h2>
          <ol className="mt-8 grid gap-8 md:grid-cols-3">
            {steps.map((s) => (
              <li key={s.n} className="border-t-4 border-primary pt-4">
                <p className="font-mono text-sm font-bold text-primary-ink">{s.n}</p>
                <h3 className="mt-1 text-xl font-bold">{s.title}</h3>
                <p className="mt-2 text-lg leading-relaxed text-fg-soft">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="who" className="border-t border-line bg-surface-2">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <h2 id="who" className="text-3xl font-bold tracking-tight">One shop, three screens</h2>
            <ul className="mt-8 divide-y divide-line border-y border-line">
              {people.map(({ icon: Icon, title, body }) => (
                <li key={title} className="grid gap-3 py-5 sm:grid-cols-[14rem_1fr] sm:items-center">
                  <p className="flex items-center gap-3 text-xl font-bold"><Icon className="h-6 w-6 text-primary-ink" aria-hidden />{title}</p>
                  <p className="text-lg text-fg-soft">{body}</p>
                </li>
              ))}
            </ul>
            <Link to="/modes" className="mt-8 inline-flex min-h-12 items-center gap-2 font-bold text-accent-ink underline underline-offset-4">Choose your mode <ArrowRight className="h-5 w-5" aria-hidden /></Link>
          </div>
        </section>

        <section aria-labelledby="honest" className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 id="honest" className="text-3xl font-bold tracking-tight">Honest by design</h2>
          <ul className="mt-6 grid gap-4 md:grid-cols-3">
            {[
              { icon: BadgeCheck, t: 'Real numbers only', b: 'Prices, stock and orders come from your shop’s database. Nothing is estimated or made up.' },
              { icon: ShieldCheck, t: 'Your PIN, not your voice', b: 'Owner and shopkeeper actions need a PIN. Saying “I am the owner” unlocks nothing.' },
              { icon: AudioLines, t: 'Clear about what is on', b: 'If a voice or AI service is not configured, Samvok says so and offers typing instead.' },
            ].map(({ icon: Icon, t, b }) => (
              <li key={t} className="rounded-xl border border-line p-5">
                <Icon className="h-6 w-6 text-sam-ink" aria-hidden />
                <h3 className="mt-3 text-lg font-bold">{t}</h3>
                <p className="mt-1 text-fg-soft">{b}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <AppFooter />
    </div>
  );
}

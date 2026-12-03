import { PlayCircle } from 'lucide-react';
import { AppFooter, AppHeader } from '../components/AppHeader';
import { Link, useTitle } from '../lib/router';

/** Configured at build time; must be a plain YouTube video ID (11 characters). */
const VIDEO_ID = (import.meta.env.VITE_YOUTUBE_VIDEO_ID as string | undefined)?.trim() ?? '';
const validVideo = /^[A-Za-z0-9_-]{11}$/.test(VIDEO_ID);

function Video() {
  return (
    <figure className="my-12">
      <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-line bg-surface-2">
        {validVideo ? (
          <iframe
            className="absolute inset-0 h-full w-full"
            src={`https://www.youtube-nocookie.com/embed/${VIDEO_ID}?rel=0`}
            title="Samvok product video"
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <PlayCircle className="h-16 w-16 text-primary-ink" aria-hidden />
            <p className="text-xl font-bold">Product video coming soon</p>
            <p className="max-w-md text-fg-soft">A short walkthrough of Samvok at a real counter will appear here.</p>
          </div>
        )}
      </div>
      <figcaption className="mt-2 text-sm text-muted">{validVideo ? 'Played with YouTube’s privacy-enhanced mode (no cookies until you press play).' : 'Video not configured yet.'}</figcaption>
    </figure>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-12">
      <h2 id={id} className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h2>
      <div className="mt-4 space-y-4 text-lg leading-relaxed text-fg-soft">{children}</div>
    </section>
  );
}

export function AboutPage() {
  useTitle('About Samvok');
  return (
    <div className="flex min-h-full flex-col">
      <AppHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6">
        <p className="text-sm font-bold uppercase tracking-[0.18em] text-sam-ink">About Samvok</p>
        <h1 className="mt-3 font-display text-5xl font-semibold leading-tight tracking-tight">A shop counter where every language is welcome.</h1>
        <p className="mt-6 text-xl leading-relaxed text-fg-soft">Samvok (from <em>samvad</em>, conversation) helps small Indian businesses serve customers who speak a different language, by voice, with answers from the shop’s own records.</p>

        <Section id="barrier" title="The language barrier">
          <p>India has 22 scheduled languages and hundreds of dialects. People move between states for work, study and family, and walk into shops where nobody speaks their language. A customer from Chennai in a Delhi market, a Bengali family in Bengaluru: they point, gesture, and often leave without buying.</p>
          <p>Small shopkeepers lose sales they could have made, and customers feel unwelcome. Large chains can hire multilingual staff; a family-run clothing store cannot.</p>
        </Section>

        <Section id="why" title="Why we built Samvok">
          <p>We wanted a tool a shopkeeper could use on day one, without training: speak, listen, sell. No menus to learn, no typing in a language you do not read. And it had to be honest. A translation tool that invents a price or promises stock that is not there does more harm than good.</p>
        </Section>

        <Video />

        <Section id="how" title="How the conversation works">
          <ol className="list-decimal space-y-2 pl-6">
            <li>The customer picks their language and speaks. With Sarvam configured, speech is recognised by Saaras (it copes with English product names inside Tamil or Hindi speech) and translated by Sarvam Translate.</li>
            <li>The shopkeeper sees and can hear the message in their own language, and replies by voice. The customer hears it in theirs, spoken by a Bulbul voice.</li>
            <li>Questions about products, sizes, stock and prices are answered from the shop’s database, in the customer’s language.</li>
          </ol>
          <p>SAM answers routine questions (availability, price, sizes, colours) automatically from the database and labels those replies as automatic. Anything it cannot answer is shown to the shopkeeper, original and translation side by side, marked “Shopkeeper response required”.</p>
          <p>If a voice service is unavailable, Samvok says so, keeps working with typing, and never invents a transcript or a translation.</p>
        </Section>

        <Section id="sam" title="SAM, the assistant manager">
          <p>SAM helps the people running the shop. Ask “which products are running low?”, “show today’s orders” or “explain how to approve a discount”. SAM can open the right screen, read real figures from the database, and answer from the shop’s own policies with the source named.</p>
          <p>When you ask SAM to change something, such as “add 20 blue shirts at ₹450 each”, it reads the change back, shows the details, and waits for the owner to press Confirm.</p>
        </Section>

        <Section id="intelligence" title="Business intelligence you can check">
          <p>Customers can ask for something “under ₹2,000 for a wedding”. Samvok ranks only real, in-stock products using clear rules (category, budget, colour, size, occasion and stock) and explains why each one was suggested. If nothing fits, it says so and offers genuine alternatives.</p>
          <p>The owner’s dashboard is built only from the shop’s own records: products and stock, conversations, today’s orders and their value, pending approvals and low-stock warnings. No sample figures, ever.</p>
        </Section>

        <Section id="security" title="Security and permissions">
          <ul className="list-disc space-y-2 pl-6">
            <li>The owner and each shopkeeper have their own PIN. Voice never unlocks anything.</li>
            <li>Only the owner can change prices, stock, settings and employees. Discounts can never exceed the owner’s limit.</li>
            <li>Every important action is recorded in an activity log. API keys stay on the server.</li>
            <li>When an AI service helps SAM understand a request, it receives only the request and help text, not customer conversations, prices or orders.</li>
          </ul>
          <p>This is a prototype: PIN sign-in suits a small counter, not a bank. There are no payments.</p>
        </Section>

        <Section id="roadmap" title="Today and next">
          <p><strong className="text-fg">Today:</strong> 11 languages, voice conversation between customer and shopkeeper, discount approvals, orders, explainable recommendations, owner dashboard, employees and permissions, and SAM.</p>
          <p><strong className="text-fg">Next:</strong> hands-free “Hey SAM” (with explicit microphone consent and privacy controls), more reply languages without a translation service, payments integration, and multi-counter support.</p>
        </Section>

        <div className="mt-12 flex flex-wrap gap-3">
          <Link to="/modes" className="inline-flex min-h-14 items-center rounded-lg bg-primary px-6 text-lg font-bold text-on-primary hover:bg-primary-strong">Go to Dashboard</Link>
          <Link to="/" className="inline-flex min-h-14 items-center rounded-lg border border-line px-6 text-lg font-semibold hover:border-primary/60">Back to home</Link>
        </div>
      </main>
      <AppFooter />
    </div>
  );
}

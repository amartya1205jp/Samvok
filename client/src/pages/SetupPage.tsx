import { useMemo, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Check, Copy, Plus, Trash2, Volume2 } from 'lucide-react';
import type { AuthLoginResponse, LanguageCode, VoiceStatus } from '../../../shared/types';
import { getLanguage, LANGUAGES } from '../../../shared/languages';
import { formatPaise, rupeesToPaise } from '../../../shared/money';
import { KNOWN_MATERIALS, MATERIAL_MAX_LENGTH } from '../../../shared/materials';
import { AppHeader } from '../components/AppHeader';
import { VoiceField, useSamGuest } from '../components/VoiceField';
import { Button, Card, cx, Field, Input, Notice, Spinner } from '../components/ui';
import { api, ApiError, errorMessage, staffAuth } from '../lib/api';
import type { StoreInfo } from '../lib/hooks';
import { Link, navigate, useTitle } from '../lib/router';
import { speak, stopSpeaking } from '../voice';

interface ProductRow { name: string; category: string; colour: string; size: string; material: string; price: string; stock: string }
interface EmployeeRow { name: string; pin: string }
const blankProduct = (): ProductRow => ({ name: '', category: '', colour: '', size: '', material: '', price: '', stock: '' });

const STEPS = [
  { key: 'business', title: 'Your business', say: 'Let us set up your shop. First, tell me your shop name. You can also add an address, phone number and opening hours. Press the orange microphone next to a box to fill it by speaking.' },
  { key: 'owner', title: 'Owner account', say: 'Now create the owner account. Enter your name and choose a secret owner PIN of six to eight digits. Please type the PIN; do not say it aloud.' },
  { key: 'customerLanguage', title: 'Customer language', say: 'Which language do most of your customers speak? It will be shown first on the customer screen. Customers can still choose any language.' },
  { key: 'shopkeeperLanguage', title: 'Shopkeeper language', say: 'Which language does the person at your counter speak? Customer messages will be translated into this language.' },
  { key: 'products', title: 'Products, prices and stock', say: 'Add the products you sell. Each size is one line, with its price in rupees and how many you have. You can skip this and add products later.' },
  { key: 'discounts', title: 'Discount permissions', say: 'Set the largest discount anyone may give, and whether shopkeepers may approve discounts or only the owner.' },
  { key: 'employees', title: 'Employees', say: 'If other people work at your counter, add each one with their own PIN. This is optional.' },
  { key: 'review', title: 'Check and finish', say: 'Please check everything. When it looks right, press Finish setup.' },
] as const;

function LanguageGrid({ value, onChange, name }: { value: LanguageCode; onChange: (l: LanguageCode) => void; name: string }) {
  return (
    <fieldset>
      <legend className="sr-only">{name}</legend>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {LANGUAGES.map((l) => (
          <label key={l.code} className={cx('flex min-h-16 cursor-pointer flex-col justify-center rounded-lg border-2 px-4 py-2', value === l.code ? 'border-primary bg-primary-soft' : 'border-line bg-surface hover:border-primary/60')}>
            <input type="radio" name={name} value={l.code} checked={value === l.code} onChange={() => onChange(l.code)} className="sr-only" />
            <span lang={l.browserTag} className="text-xl font-semibold">{l.nativeName}</span>
            <span className="text-sm text-muted">{l.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function SetupPage({ info, voice, reload }: { info: StoreInfo | null; voice: VoiceStatus | null; reload: () => void }) {
  useTitle('Set up your shop');
  useSamGuest(voice);
  const [step, setStep] = useState(0);
  const [business, setBusiness] = useState({ name: '', tagline: '', address: '', phone: '', openingHours: '' });
  const [owner, setOwner] = useState({ name: '', pin: '', pin2: '' });
  const [customerLanguage, setCustomerLanguage] = useState<LanguageCode>('ta-IN');
  const [shopkeeperLanguage, setShopkeeperLanguage] = useState<LanguageCode>('hi-IN');
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [maxDiscountPct, setMaxDiscountPct] = useState('10');
  const [shopkeepersCanApprove, setShopkeepersCanApprove] = useState(true);
  const [lowStock, setLowStock] = useState('3');
  const [employees, setEmployees] = useState<EmployeeRow[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  const filledProducts = products.filter((p) => Object.values(p).some((v) => v.trim()));
  const current = STEPS[step]!;

  const validate = (key: string): Record<string, string> => {
    const e: Record<string, string> = {};
    if (key === 'business' && !business.name.trim()) e.name = 'Please enter the shop name.';
    if (key === 'owner') {
      if (!owner.name.trim()) e.ownerName = 'Please enter the owner’s name.';
      if (!/^\d{6,8}$/.test(owner.pin)) e.pin = 'The owner PIN must be 6 to 8 digits.';
      else if (owner.pin !== owner.pin2) e.pin2 = 'The two PINs do not match.';
    }
    if (key === 'products') {
      filledProducts.forEach((p, i) => {
        if (!p.name.trim() || !p.category.trim() || !p.colour.trim() || !p.size.trim()) e[`p${i}`] = 'Fill in name, category, colour and size.';
        else if (!(Number(p.price) > 0)) e[`p${i}`] = 'Enter a price above ₹0.';
        else if (!/^\d+$/.test(p.stock)) e[`p${i}`] = 'Enter how many are in stock (0 or more).';
      });
    }
    if (key === 'discounts') {
      const n = Number(maxDiscountPct);
      if (!(n >= 0 && n <= 50)) e.discount = 'Choose a number from 0 to 50.';
      if (!/^\d+$/.test(lowStock) || Number(lowStock) > 1000) e.lowStock = 'Enter a whole number from 0 to 1000.';
    }
    if (key === 'employees') {
      employees.forEach((x, i) => {
        if (!x.name.trim()) e[`e${i}`] = 'Enter a name.';
        else if (!/^\d{4,8}$/.test(x.pin)) e[`e${i}`] = 'The PIN must be 4 to 8 digits.';
        else if (x.pin === owner.pin || employees.some((y, j) => j !== i && y.pin === x.pin)) e[`e${i}`] = 'Each person needs a different PIN.';
      });
    }
    return e;
  };

  const go = (dir: 1 | -1) => {
    if (dir === 1) {
      const e = validate(current.key);
      setErrors(e);
      if (Object.keys(e).length) return;
    }
    stopSpeaking(); setSpeaking(false);
    setStep((s) => Math.min(STEPS.length - 1, Math.max(0, s + dir)));
    window.scrollTo(0, 0);
  };

  const readAloud = async () => {
    if (speaking) { stopSpeaking(); setSpeaking(false); return; }
    setSpeaking(true);
    await speak(current.say, 'en-IN', voice, 'sam');
    setSpeaking(false);
  };

  const finish = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setSubmitError(null);
    try {
      const res = await api<AuthLoginResponse & { store: unknown }>('/setup', {
        body: {
          business, owner: { name: owner.name, pin: owner.pin }, defaultCustomerLanguage: customerLanguage, shopkeeperLanguage,
          maxDiscountBps: Math.round(Number(maxDiscountPct) * 100), shopkeepersCanApproveDiscounts: shopkeepersCanApprove, lowStockThreshold: Number(lowStock),
          products: filledProducts.map((p) => ({ name: p.name.trim(), category: p.category.trim().toLowerCase(), colour: p.colour.trim().toLowerCase(), size: p.size.trim(), material: p.material.trim() || null, pricePaise: rupeesToPaise(Number(p.price)), stock: Number(p.stock) })),
          employees: employees.map((x) => ({ name: x.name.trim(), pin: x.pin })),
        },
      });
      staffAuth.set(res.token, res.staff);
      reload();
      navigate('/owner?tab=overview&welcome=1');
    } catch (err) {
      setSubmitError(err instanceof ApiError && Array.isArray(err.details) ? `${err.message}: ${(err.details as { path: string; message: string }[]).map((d) => `${d.path} ${d.message}`).join('; ')}` : errorMessage(err));
    } finally { setBusy(false); }
  };

  const summary = useMemo(() => [
    ['Shop', business.name || 'Not entered'],
    ['Owner', owner.name || 'Not entered'],
    ['Customer language', getLanguage(customerLanguage).name],
    ['Shopkeeper language', getLanguage(shopkeeperLanguage).name],
    ['Products', filledProducts.length ? `${filledProducts.length} line${filledProducts.length > 1 ? 's' : ''}` : 'None yet (add later)'],
    ['Maximum discount', `${maxDiscountPct}%${shopkeepersCanApprove ? ', shopkeepers may approve' : ', owner approves only'}`],
    ['Low-stock warning at', `${lowStock} or fewer`],
    ['Employees', employees.length ? employees.map((x) => x.name).join(', ') : 'None'],
  ], [business.name, owner.name, customerLanguage, shopkeeperLanguage, filledProducts.length, maxDiscountPct, shopkeepersCanApprove, lowStock, employees]);

  if (!info) return <div className="flex h-full items-center justify-center"><Spinner className="h-8 w-8" /></div>;
  if (!info.setup.setupRequired) {
    return (
      <div className="min-h-full">
        <AppHeader />
        <main className="mx-auto max-w-xl px-4 py-16 text-center">
          <h1 className="text-3xl font-bold">This shop is already set up</h1>
          <p className="mt-3 text-lg text-fg-soft">{info.store?.name} is ready. The owner can change settings in Owner mode.</p>
          <Link to="/owner?tab=settings" className="mt-6 inline-flex min-h-14 items-center rounded-lg bg-primary px-6 text-lg font-bold text-on-primary">Open Owner mode</Link>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-full">
      <AppHeader nav={false} context={<p className="font-semibold">Shop setup</p>} />
      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <ol className="flex gap-1.5" aria-label="Setup progress">
          {STEPS.map((s, i) => <li key={s.key} className={cx('h-2 flex-1 rounded-full', i < step ? 'bg-primary' : i === step ? 'bg-sam' : 'bg-line')} aria-current={i === step ? 'step' : undefined}><span className="sr-only">{s.title}{i < step ? ' (done)' : ''}</span></li>)}
        </ol>
        <p className="mt-4 text-sm font-bold uppercase tracking-wider text-muted">Step {step + 1} of {STEPS.length}</p>
        <div className="mt-1 flex flex-wrap items-start gap-3">
          <h1 className="flex-1 text-3xl font-bold tracking-tight sm:text-4xl">{current.title}</h1>
          <Button variant="secondary" onClick={() => void readAloud()} aria-pressed={speaking}><Volume2 className="h-5 w-5" aria-hidden />{speaking ? 'Stop reading' : 'Read aloud'}</Button>
        </div>
        <p className="mt-3 rounded-lg border-l-4 border-sam bg-sam-soft px-4 py-3 text-lg text-sam-ink">{current.say}</p>

        <form onSubmit={step === STEPS.length - 1 ? finish : (e) => { e.preventDefault(); go(1); }} className="mt-6 space-y-5" noValidate>
          {current.key === 'business' && (
            <Card className="space-y-4 p-5">
              <Field label="Shop name (required)" error={errors.name}><VoiceField id="biz-name" voice={voice} value={business.name} onChange={(v) => setBusiness({ ...business, name: v })} maxLength={80} required autoComplete="organization" /></Field>
              <Field label="Short description" hint="For example: Sarees, kurtas and children’s wear"><VoiceField id="biz-tagline" voice={voice} value={business.tagline} onChange={(v) => setBusiness({ ...business, tagline: v })} maxLength={160} /></Field>
              <Field label="Address"><VoiceField id="biz-address" voice={voice} value={business.address} onChange={(v) => setBusiness({ ...business, address: v })} maxLength={200} autoComplete="street-address" /></Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Phone"><Input type="tel" value={business.phone} onChange={(e) => setBusiness({ ...business, phone: e.target.value })} maxLength={40} autoComplete="tel" /></Field>
                <Field label="Opening hours" hint="For example: 10am–9pm, closed Tuesday"><VoiceField id="biz-hours" voice={voice} value={business.openingHours} onChange={(v) => setBusiness({ ...business, openingHours: v })} maxLength={120} /></Field>
              </div>
            </Card>
          )}

          {current.key === 'owner' && (
            <Card className="space-y-4 p-5">
              <Field label="Owner’s name" error={errors.ownerName}><VoiceField id="owner-name" voice={voice} value={owner.name} onChange={(v) => setOwner({ ...owner, name: v })} maxLength={60} autoComplete="name" /></Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Choose an owner PIN (6–8 digits)" error={errors.pin}><Input type="password" inputMode="numeric" autoComplete="new-password" maxLength={8} value={owner.pin} onChange={(e) => setOwner({ ...owner, pin: e.target.value.replace(/\D/g, '') })} className="text-center text-2xl tracking-[0.5em]" /></Field>
                <Field label="Type the PIN again" error={errors.pin2}><Input type="password" inputMode="numeric" autoComplete="new-password" maxLength={8} value={owner.pin2} onChange={(e) => setOwner({ ...owner, pin2: e.target.value.replace(/\D/g, '') })} className="text-center text-2xl tracking-[0.5em]" /></Field>
              </div>
              <Notice tone="info">For safety, type your PIN. Never say it aloud: voice can never unlock owner controls.</Notice>
            </Card>
          )}

          {current.key === 'customerLanguage' && <LanguageGrid name="customer-language" value={customerLanguage} onChange={setCustomerLanguage} />}
          {current.key === 'shopkeeperLanguage' && <LanguageGrid name="shopkeeper-language" value={shopkeeperLanguage} onChange={setShopkeeperLanguage} />}

          {current.key === 'products' && (
            <div className="space-y-4">
              {products.length === 0 && <Card className="p-6 text-center text-lg text-fg-soft">No products yet. Add your first one, or skip this step.</Card>}
              {products.map((p, i) => (
                <Card key={i} className={cx('p-4', errors[`p${i}`] && 'border-danger')}>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Product name" className="sm:col-span-3"><Input value={p.name} onChange={(e) => setProducts(products.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} placeholder="Blue Cotton Shirt" maxLength={80} /></Field>
                    <Field label="Category"><Input value={p.category} onChange={(e) => setProducts(products.map((x, j) => j === i ? { ...x, category: e.target.value } : x))} placeholder="shirt" maxLength={40} list="category-ideas" /></Field>
                    <Field label="Colour"><Input value={p.colour} onChange={(e) => setProducts(products.map((x, j) => j === i ? { ...x, colour: e.target.value } : x))} placeholder="blue" maxLength={40} /></Field>
                    <Field label="Size"><Input value={p.size} onChange={(e) => setProducts(products.map((x, j) => j === i ? { ...x, size: e.target.value } : x))} placeholder="M" maxLength={20} list="size-ideas" /></Field>
                    <Field label="Material (optional)" hint="Only if you know it"><Input value={p.material} onChange={(e) => setProducts(products.map((x, j) => j === i ? { ...x, material: e.target.value } : x))} placeholder="cotton" maxLength={MATERIAL_MAX_LENGTH} list="material-ideas" /></Field>
                    <Field label="Price (₹ each)"><Input type="number" inputMode="decimal" min={1} step={0.01} value={p.price} onChange={(e) => setProducts(products.map((x, j) => j === i ? { ...x, price: e.target.value } : x))} /></Field>
                    <Field label="How many in stock"><Input type="number" inputMode="numeric" min={0} step={1} value={p.stock} onChange={(e) => setProducts(products.map((x, j) => j === i ? { ...x, stock: e.target.value } : x))} /></Field>
                    <div className="flex items-end gap-2">
                      <Button variant="secondary" onClick={() => setProducts([...products.slice(0, i + 1), { ...p, size: '', stock: '' }, ...products.slice(i + 1)])} aria-label={`Add another size of ${p.name || 'this product'}`}><Copy className="h-4 w-4" aria-hidden />Another size</Button>
                      <Button variant="ghost" onClick={() => setProducts(products.filter((_, j) => j !== i))} aria-label="Remove this line"><Trash2 className="h-5 w-5" aria-hidden /></Button>
                    </div>
                  </div>
                  {errors[`p${i}`] && <p className="mt-2 font-semibold text-danger-ink">{errors[`p${i}`]}</p>}
                </Card>
              ))}
              <datalist id="category-ideas">{['shirt', 't-shirt', 'trousers', 'jeans', 'kurta', 'kurti', 'saree', 'jacket'].map((c) => <option key={c} value={c} />)}</datalist>
              <datalist id="material-ideas">{KNOWN_MATERIALS.map((m) => <option key={m} value={m} />)}</datalist>
              <datalist id="size-ideas">{['S', 'M', 'L', 'XL', 'XXL', 'Free Size'].map((c) => <option key={c} value={c} />)}</datalist>
              <Button variant="secondary" onClick={() => setProducts([...products, blankProduct()])}><Plus className="h-5 w-5" aria-hidden />Add a product</Button>
            </div>
          )}

          {current.key === 'discounts' && (
            <Card className="space-y-5 p-5">
              <Field label="Largest discount allowed (%)" hint="Samvok will refuse any approval above this. Up to 50%." error={errors.discount}>
                <Input type="number" inputMode="decimal" min={0} max={50} step={0.5} value={maxDiscountPct} onChange={(e) => setMaxDiscountPct(e.target.value)} className="max-w-40" />
              </Field>
              <fieldset className="space-y-2">
                <legend className="mb-1 text-sm font-semibold">Who may approve discounts?</legend>
                {[{ v: true, l: 'The owner and shopkeepers' }, { v: false, l: 'Only the owner' }].map((o) => (
                  <label key={String(o.v)} className={cx('flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border-2 px-4', shopkeepersCanApprove === o.v ? 'border-primary bg-primary-soft' : 'border-line')}>
                    <input type="radio" name="approvers" checked={shopkeepersCanApprove === o.v} onChange={() => setShopkeepersCanApprove(o.v)} className="h-5 w-5 accent-[var(--c-primary)]" />
                    <span className="text-lg">{o.l}</span>
                  </label>
                ))}
              </fieldset>
              <Field label="Warn me when stock is at or below" hint="Shown on the dashboard and when you ask SAM what is running low." error={errors.lowStock}>
                <Input type="number" inputMode="numeric" min={0} max={1000} value={lowStock} onChange={(e) => setLowStock(e.target.value)} className="max-w-40" />
              </Field>
            </Card>
          )}

          {current.key === 'employees' && (
            <div className="space-y-4">
              {employees.length === 0 && <Card className="p-6 text-center text-lg text-fg-soft">No employees. You can add shopkeepers later too.</Card>}
              {employees.map((x, i) => (
                <Card key={i} className={cx('grid gap-3 p-4 sm:grid-cols-[1fr_12rem_auto]', errors[`e${i}`] && 'border-danger')}>
                  <Field label="Name"><Input value={x.name} onChange={(e) => setEmployees(employees.map((y, j) => j === i ? { ...y, name: e.target.value } : y))} maxLength={60} /></Field>
                  <Field label="Their PIN (4–8 digits)"><Input type="password" inputMode="numeric" autoComplete="new-password" maxLength={8} value={x.pin} onChange={(e) => setEmployees(employees.map((y, j) => j === i ? { ...y, pin: e.target.value.replace(/\D/g, '') } : y))} /></Field>
                  <div className="flex items-end"><Button variant="ghost" onClick={() => setEmployees(employees.filter((_, j) => j !== i))} aria-label={`Remove ${x.name || 'employee'}`}><Trash2 className="h-5 w-5" aria-hidden /></Button></div>
                  {errors[`e${i}`] && <p className="font-semibold text-danger-ink sm:col-span-3">{errors[`e${i}`]}</p>}
                </Card>
              ))}
              <Button variant="secondary" onClick={() => setEmployees([...employees, { name: '', pin: '' }])}><Plus className="h-5 w-5" aria-hidden />Add a shopkeeper</Button>
            </div>
          )}

          {current.key === 'review' && (
            <Card className="p-5">
              <dl className="divide-y divide-line">
                {summary.map(([k, v]) => <div key={k} className="grid grid-cols-[12rem_1fr] gap-3 py-2.5 text-lg"><dt className="font-semibold text-muted">{k}</dt><dd>{v}</dd></div>)}
              </dl>
              {filledProducts.length > 0 && (
                <ul className="mt-4 space-y-1 text-fg-soft">
                  {filledProducts.map((p, i) => <li key={i}>{p.name} · {p.colour} · {p.size}{p.material.trim() ? ` · ${p.material.trim()}` : ''} · {formatPaise(rupeesToPaise(Number(p.price)))} · {p.stock} in stock</li>)}
                </ul>
              )}
            </Card>
          )}

          {submitError && <Notice tone="bad">{submitError}</Notice>}

          <div className="flex flex-wrap gap-3 border-t border-line pt-5">
            {step > 0 && <Button variant="secondary" size="lg" onClick={() => go(-1)}><ArrowLeft className="h-5 w-5" aria-hidden />Back</Button>}
            <span className="flex-1" />
            {step < STEPS.length - 1
              ? <Button type="submit" size="lg">{current.key === 'products' && filledProducts.length === 0 ? 'Skip for now' : current.key === 'employees' && employees.length === 0 ? 'Skip' : 'Next'}<ArrowRight className="h-5 w-5" aria-hidden /></Button>
              : <Button type="submit" size="lg" disabled={busy}>{busy ? <Spinner /> : <Check className="h-5 w-5" aria-hidden />}Finish setup</Button>}
          </div>
        </form>
      </main>
    </div>
  );
}

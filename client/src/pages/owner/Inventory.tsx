import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Search } from 'lucide-react';
import type { Product } from '../../../../shared/types';
import { formatPaise, rupeesToPaise } from '../../../../shared/money';
import { KNOWN_MATERIALS, MATERIAL_MAX_LENGTH } from '../../../../shared/materials';
import { Badge, Button, Card, cx, Field, Input, Notice } from '../../components/ui';
import { api, ApiError, errorMessage } from '../../lib/api';

function ProductRow({ p, low, onSaved }: { p: Product; low: number; onSaved: () => void }) {
  const [price, setPrice] = useState(String(p.pricePaise / 100));
  const [stock, setStock] = useState(String(p.stock));
  const [material, setMaterial] = useState(p.material ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => { setPrice(String(p.pricePaise / 100)); setStock(String(p.stock)); setMaterial(p.material ?? ''); }, [p.pricePaise, p.stock, p.material]);
  const materialChanged = material.trim() !== (p.material ?? '');
  const dirty = rupeesToPaise(Number(price)) !== p.pricePaise || Number(stock) !== p.stock || materialChanged;
  const save = async (patch: Partial<{ pricePaise: number; stock: number; active: boolean; material: string | null }>) => {
    setError(null); setSaved(false);
    try { await api(`/products/${p.id}`, { method: 'PATCH', body: patch, as: 'staff' }); setSaved(true); onSaved(); }
    catch (e) { setError(errorMessage(e)); }
  };
  return (
    <tr className={cx('border-b border-line align-middle', !p.active && 'opacity-60')}>
      <td className="py-3 pr-3">
        <p className="font-semibold">{p.name}</p>
        <p className="text-sm text-muted">{p.category} · <span className="capitalize">{p.colour}</span> · size {p.size} · {p.material ?? 'material not recorded'} · <span className="font-mono">{p.sku}</span></p>
        {error && <p className="text-sm font-semibold text-danger-ink">{error}</p>}
      </td>
      <td className="py-3 pr-3">
        <input aria-label={`Material of ${p.name} size ${p.size}`} className="min-h-11 w-36 rounded-lg border border-line bg-canvas px-2 outline-none" list="inv-materials" maxLength={MATERIAL_MAX_LENGTH} placeholder="Not recorded" value={material} onChange={(e) => setMaterial(e.target.value)} />
      </td>
      <td className="py-3 pr-3">
        <label className="flex w-32 items-center rounded-lg border border-line bg-canvas px-2"><span className="text-muted">₹</span>
          <input aria-label={`Price of ${p.name} size ${p.size}`} className="min-h-11 w-full bg-transparent pl-1 text-right tabular-nums outline-none" type="number" min={1} step={1} value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
      </td>
      <td className="py-3 pr-3">
        <input aria-label={`Stock of ${p.name} size ${p.size}`} className={cx('min-h-11 w-24 rounded-lg border bg-canvas px-2 text-right tabular-nums outline-none', p.stock === 0 ? 'border-danger' : p.stock <= low ? 'border-attention' : 'border-line')} type="number" min={0} step={1} value={stock} onChange={(e) => setStock(e.target.value)} />
        {p.active && p.stock === 0 && <Badge tone="bad" className="ml-2">Out</Badge>}
        {p.active && p.stock > 0 && p.stock <= low && <Badge tone="warn" className="ml-2">Low</Badge>}
      </td>
      <td className="py-3 pr-3">
        <Button variant="ghost" size="sm" onClick={() => void save({ active: !p.active })} aria-label={p.active ? `Hide ${p.name} size ${p.size} from customers` : `Show ${p.name} size ${p.size} to customers`}>{p.active ? 'Visible' : 'Hidden'}</Button>
      </td>
      <td className="py-3 text-right">
        <Button variant={dirty ? 'primary' : 'secondary'} size="sm" disabled={!dirty} onClick={() => void save({ pricePaise: rupeesToPaise(Number(price)), stock: Number(stock), ...(materialChanged ? { material: material.trim() || null } : {}) })}>{saved && !dirty ? 'Saved' : 'Save'}</Button>
      </td>
    </tr>
  );
}

export function Inventory({ lowStockThreshold }: { lowStockThreshold: number }) {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [q, setQ] = useState('');
  const [form, setForm] = useState({ name: '', category: '', colour: '', size: '', material: '', price: '', stock: '' });
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const load = () => api<{ products: Product[] }>('/products?includeInactive=1', { as: 'staff' }).then((r) => setProducts(r.products)).catch((e) => setError(errorMessage(e)));
  useEffect(() => { load(); }, []);
  const categories = useMemo(() => [...new Set((products ?? []).map((p) => p.category))], [products]);
  const shown = (products ?? []).filter((p) => !q.trim() || `${p.name} ${p.category} ${p.colour} ${p.size} ${p.material ?? ''} ${p.sku}`.toLowerCase().includes(q.trim().toLowerCase()));

  const add = async (e: FormEvent) => {
    e.preventDefault(); setError(null); setAdded(null);
    try {
      const r = await api<{ product: Product }>('/products', { as: 'staff', body: { name: form.name, category: form.category.toLowerCase(), colour: form.colour.toLowerCase(), size: form.size, material: form.material.trim() || null, pricePaise: rupeesToPaise(Number(form.price)), stock: Number(form.stock) } });
      setAdded(`Added ${r.product.name} (size ${r.product.size}) at ${formatPaise(r.product.pricePaise)}.`);
      setForm({ ...form, size: '', stock: '' }); load();
    } catch (err) {
      setError(err instanceof ApiError && Array.isArray(err.details) ? `${err.message}: ${(err.details as { path: string; message: string }[]).map((d) => `${d.path} ${d.message}`).join('; ')}` : errorMessage(err));
    }
  };

  return (
    <div className="space-y-5">
      <datalist id="inv-materials">{KNOWN_MATERIALS.map((m) => <option key={m} value={m} />)}</datalist>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-h-12 flex-1 items-center gap-2 rounded-lg border border-line bg-canvas px-3 focus-within:border-primary">
          <Search className="h-5 w-5 text-muted" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" className="w-full bg-transparent text-base outline-none" aria-label="Search products" />
        </label>
        <Button variant="primary" onClick={() => setShowAdd((v) => !v)} aria-expanded={showAdd}><Plus className="h-5 w-5" aria-hidden />Add product</Button>
      </div>

      {showAdd && (
        <Card className="p-5">
          <h2 className="text-xl font-bold">Add a product</h2>
          <p className="mt-1 text-fg-soft">Each size is a separate line. The product code (SKU) is created for you.</p>
          <form onSubmit={add} className="mt-4 grid gap-4 sm:grid-cols-3">
            <Field label="Product name" className="sm:col-span-3"><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Blue Cotton Shirt" maxLength={80} /></Field>
            <Field label="Category"><Input required value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="shirt" list="inv-categories" maxLength={40} /></Field>
            <Field label="Colour"><Input required value={form.colour} onChange={(e) => setForm({ ...form, colour: e.target.value })} placeholder="blue" maxLength={40} /></Field>
            <Field label="Size"><Input required value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} placeholder="M" list="inv-sizes" maxLength={20} /></Field>
            <Field label="Material (optional)" hint="Only if you know it, e.g. cotton or genuine leather. Leave empty if not sure."><Input value={form.material} onChange={(e) => setForm({ ...form, material: e.target.value })} placeholder="cotton" list="inv-materials" maxLength={MATERIAL_MAX_LENGTH} /></Field>
            <Field label="Price (₹ each)"><Input required type="number" inputMode="decimal" min={1} step={0.01} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></Field>
            <Field label="How many in stock"><Input required type="number" inputMode="numeric" min={0} step={1} value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} /></Field>
            <div className="flex items-end"><Button type="submit" className="w-full">Save product</Button></div>
            <datalist id="inv-categories">{[...new Set([...categories, 'shirt', 't-shirt', 'trousers', 'jeans', 'kurta', 'kurti', 'saree', 'jacket'])].map((c) => <option key={c} value={c} />)}</datalist>
            <datalist id="inv-sizes">{['S', 'M', 'L', 'XL', 'XXL', 'Free Size'].map((c) => <option key={c} value={c} />)}</datalist>
          </form>
          {added && <Notice tone="ok" className="mt-4">{added} You can add another size now.</Notice>}
        </Card>
      )}
      {error && <Notice tone="bad">{error}</Notice>}

      {products !== null && products.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-xl font-semibold">No products yet</p>
          <p className="mt-2 text-fg-soft">Add what you sell so customers and SAM can answer from real prices and stock. You can also tell SAM: “add 20 blue shirts size M at 450 rupees each”.</p>
        </Card>
      ) : (
        <Card className="overflow-x-auto p-4">
          <table className="w-full min-w-[880px]">
            <caption className="sr-only">Products, prices and stock</caption>
            <thead><tr className="border-b border-line text-left text-sm text-muted"><th className="pb-2 font-semibold">Product</th><th className="pb-2 font-semibold">Material</th><th className="pb-2 font-semibold">Price</th><th className="pb-2 font-semibold">Stock</th><th className="pb-2 font-semibold">Customers see it</th><th /></tr></thead>
            <tbody>{shown.map((p) => <ProductRow key={p.id} p={p} low={lowStockThreshold} onSaved={load} />)}</tbody>
          </table>
          {products && shown.length === 0 && <p className="py-6 text-center text-fg-soft">No products match “{q}”.</p>}
        </Card>
      )}
    </div>
  );
}

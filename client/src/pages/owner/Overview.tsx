import { useState } from 'react';
import { AlertTriangle, ArrowRight, PackagePlus } from 'lucide-react';
import type { DashboardData } from '../../../../shared/types';
import { formatPaise } from '../../../../shared/money';
import { Badge, Card, Notice, Spinner, Stat } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { usePolling } from '../../lib/hooks';
import { Link } from '../../lib/router';

export function Overview() {
  const [d, setD] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  usePolling(async () => {
    try { setD(await api<DashboardData>('/dashboard', { as: 'staff' })); setError(null); } catch (e) { setError(errorMessage(e)); }
  }, 10_000);

  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!d) return <Spinner className="h-6 w-6" />;
  const pending = d.approvals.pendingDiscounts + d.approvals.pendingSamProposals;
  const out = d.warnings.filter((w) => w.level === 'out').length;

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">Figures from your shop’s records, updated {new Date(d.generatedAt).toLocaleTimeString('en-IN', { timeStyle: 'short' })}.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Stat label="Active products" value={d.products.activeVariants} detail={d.products.activeVariants ? `${d.products.activeStyles} style${d.products.activeStyles === 1 ? '' : 's'}; each size counts separately` : 'No products yet'} />
        <Stat label="Units in stock" value={d.products.totalUnits} detail={`Retail value ${formatPaise(d.products.stockValuePaise)}`} />
        <Stat label="Customer conversations" value={d.interactions.conversationsToday} detail={`today · ${d.interactions.customerMessagesToday} customer messages · ${d.interactions.conversationsTotal} all time`} />
        <Stat label="Orders today" value={d.orders.todayCount} detail={`${formatPaise(d.orders.todayValuePaise)} · ${d.orders.openCount} waiting to hand over`} />
        <Stat label="Pending approvals" value={pending} tone={pending ? 'warn' : undefined} detail={pending ? `${d.approvals.pendingDiscounts} discount request${d.approvals.pendingDiscounts === 1 ? '' : 's'}${d.approvals.pendingSamProposals ? `, ${d.approvals.pendingSamProposals} SAM change${d.approvals.pendingSamProposals === 1 ? '' : 's'}` : ''}` : 'Nothing waiting'} />
        <Stat label="Confirmed order value" value={formatPaise(d.orders.confirmedValuePaise)} detail="All orders not cancelled (unpaid until paid at the counter)" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <h2 className="flex-1 text-xl font-bold">Inventory warnings</h2>
            {d.warnings.length > 0 && <Badge tone={out ? 'bad' : 'warn'}>{d.warnings.length}</Badge>}
          </div>
          {d.products.activeVariants === 0 ? (
            <div className="space-y-3">
              <p className="text-fg-soft">You have not added any products yet.</p>
              <Link to="/owner?tab=inventory" className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-primary px-5 font-semibold text-on-primary"><PackagePlus className="h-5 w-5" aria-hidden />Add your first product</Link>
            </div>
          ) : d.warnings.length === 0 ? (
            <p className="text-fg-soft">Nothing is running low. Warnings appear at {d.lowStockThreshold} or fewer in stock.</p>
          ) : (
            <ul className="divide-y divide-line">
              {d.warnings.slice(0, 8).map((w) => (
                <li key={w.productId} className="flex items-center gap-3 py-2">
                  <AlertTriangle className={w.level === 'out' ? 'h-5 w-5 text-danger-ink' : 'h-5 w-5 text-attention-ink'} aria-hidden />
                  <span className="flex-1"><span className="font-semibold">{w.name}</span> <span className="text-muted">· {w.colour} · {w.size}</span></span>
                  <Badge tone={w.level === 'out' ? 'bad' : 'warn'}>{w.level === 'out' ? 'Out of stock' : `${w.stock} left`}</Badge>
                </li>
              ))}
            </ul>
          )}
          {d.warnings.length > 0 && <Link to="/owner?tab=inventory" className="mt-3 inline-flex min-h-11 items-center gap-1 font-semibold text-accent-ink underline underline-offset-4">Open inventory <ArrowRight className="h-4 w-4" aria-hidden /></Link>}
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 text-xl font-bold">Recent orders</h2>
          {d.recentOrders.length === 0 ? <p className="text-fg-soft">No orders yet. They appear when customers confirm on the customer screen.</p> : (
            <ul className="divide-y divide-line">
              {d.recentOrders.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="font-mono font-semibold">{o.orderNumber}</span>
                  <Badge tone={o.status === 'confirmed' ? 'warn' : o.status === 'completed' ? 'ok' : 'bad'}>{o.status === 'confirmed' ? 'To hand over' : o.status === 'completed' ? 'Handed over' : 'Cancelled'}</Badge>
                  <span className="text-sm text-muted">{new Date(o.createdAt).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}</span>
                  <span className="ml-auto font-bold tabular-nums">{formatPaise(o.totalPaise)}</span>
                </li>
              ))}
            </ul>
          )}
          <Link to="/owner?tab=orders" className="mt-3 inline-flex min-h-11 items-center gap-1 font-semibold text-accent-ink underline underline-offset-4">All orders <ArrowRight className="h-4 w-4" aria-hidden /></Link>
        </Card>
      </div>

      <Card className="p-5">
        <h2 className="mb-3 text-xl font-bold">Recent activity</h2>
        <ol className="divide-y divide-line text-sm">
          {d.recentActivity.map((e) => (
            <li key={e.id} className="grid gap-1 py-2 sm:grid-cols-[10rem_10rem_1fr]">
              <span className="tabular-nums text-muted">{new Date(e.createdAt).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}</span>
              <span className="font-semibold">{e.actor}</span>
              <span><code className="font-mono">{e.action}</code></span>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

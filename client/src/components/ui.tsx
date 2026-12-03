import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ');
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'sam';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-primary text-on-primary hover:bg-primary-strong',
  secondary: 'bg-surface text-fg border border-line hover:border-accent/60',
  ghost: 'text-fg-soft hover:bg-surface-2',
  danger: 'bg-danger text-on-danger hover:opacity-90',
  success: 'bg-primary text-on-primary hover:bg-primary-strong',
  sam: 'bg-sam text-on-sam hover:bg-sam-strong',
};
const SIZES = { sm: 'min-h-10 px-3.5 text-sm', md: 'min-h-12 px-5 text-base', lg: 'min-h-14 px-7 text-lg' } as const;

/** Large, clearly labelled buttons (min 40–56px tall) for touch and low vision. */
export function Button({ variant = 'primary', size = 'md', className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: keyof typeof SIZES }) {
  return (
    <button
      type="button"
      {...rest}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        SIZES[size], VARIANTS[variant], className,
      )}
    >
      {children}
    </button>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cx('rounded-xl border border-line bg-surface', className)}>{children}</section>;
}

type Tone = 'neutral' | 'warn' | 'ok' | 'bad' | 'info' | 'sam';
export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  const tones: Record<Tone, string> = {
    neutral: 'bg-surface-2 text-fg-soft',
    warn: 'bg-attention-soft text-attention-ink',
    ok: 'bg-primary-soft text-primary-ink',
    bad: 'bg-danger-soft text-danger-ink',
    info: 'bg-accent-soft text-accent-ink',
    sam: 'bg-sam-soft text-sam-ink',
  };
  return <span className={cx('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold', tones[tone], className)}>{children}</span>;
}

export function Notice({ tone = 'warn', children, className }: { tone?: 'warn' | 'bad' | 'ok' | 'info' | 'sam'; children: ReactNode; className?: string }) {
  const tones = {
    warn: 'border-attention bg-attention-soft text-attention-ink',
    bad: 'border-danger bg-danger-soft text-danger-ink',
    ok: 'border-primary/50 bg-primary-soft text-primary-ink',
    info: 'border-line bg-surface-2 text-fg-soft',
    sam: 'border-sam/60 bg-sam-soft text-sam-ink',
  } as const;
  return <div role={tone === 'bad' ? 'alert' : 'status'} className={cx('rounded-lg border-l-4 border px-4 py-3 text-sm', tones[tone], className)}>{children}</div>;
}

export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden className={cx('inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent', className)} />;
}

export const inputCls = 'w-full min-h-12 rounded-lg border border-line bg-canvas px-3.5 text-base text-fg outline-none placeholder:text-muted focus:border-primary focus:ring-2 focus:ring-primary/25 disabled:opacity-60';

export function Field({ label, hint, error, children, className }: { label: string; hint?: string; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1.5 block text-sm font-semibold text-fg">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-sm text-muted">{hint}</span>}
      {error && <span className="mt-1 block text-sm font-semibold text-danger-ink">{error}</span>}
    </label>
  );
}

export const Input = ({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) => <input {...rest} className={cx(inputCls, className)} />;
export const Select = ({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) => <select {...rest} className={cx(inputCls, className)} />;
export const TextArea = ({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...rest} className={cx(inputCls, 'min-h-28 py-3', className)} />;

/** Big number tile for dashboards. Only shows figures it is given; never placeholders. */
export function Stat({ label, value, detail, tone }: { label: string; value: ReactNode; detail?: ReactNode; tone?: 'warn' | 'bad' }) {
  return (
    <div className={cx('rounded-xl border bg-surface p-4', tone === 'bad' ? 'border-danger' : tone === 'warn' ? 'border-attention' : 'border-line')}>
      <p className="text-sm font-medium text-muted">{label}</p>
      <p className="mt-1 text-3xl font-bold tabular-nums tracking-tight">{value}</p>
      {detail && <p className="mt-1 text-sm text-fg-soft">{detail}</p>}
    </div>
  );
}

import clsx from 'clsx';
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, Ref, SelectHTMLAttributes } from 'react';

/**
 * Vantor Design System v1 primitives (tokens in app/globals.css). Pills for actions and filters,
 * 10 px radius for fields, 44 px touch height by default.
 */

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** primary = ink (one per area) · accent = lime (finishes a queue) · danger = soft red. */
  variant?: 'primary' | 'secondary' | 'ghost' | 'accent' | 'danger';
  size?: 'sm' | 'md';
};
export function Button({ variant = 'primary', size = 'md', className, ...props }: ButtonProps) {
  return (
    <button
      {...props}
      className={clsx(
        'inline-flex items-center justify-center gap-2 rounded-full font-medium whitespace-nowrap transition-colors',
        'disabled:cursor-not-allowed disabled:opacity-50',
        size === 'md' ? 'h-11 px-5 text-sm' : 'h-9 px-3.5 text-[13px]',
        variant === 'primary' && 'bg-primary text-primary-foreground hover:opacity-90',
        variant === 'secondary' && 'border border-border bg-surface hover:bg-surface-2',
        variant === 'ghost' && 'px-3 text-foreground hover:bg-surface-2',
        variant === 'accent' && 'bg-accent text-accent-foreground hover:brightness-95',
        variant === 'danger' && 'bg-danger-soft text-danger hover:brightness-95',
        className,
      )}
    />
  );
}

const fieldBase =
  'h-11 w-full rounded-field border border-border bg-surface px-3.5 text-sm outline-none transition-colors placeholder:text-muted focus:border-foreground aria-invalid:border-danger-dot';

/** React 19: `ref` is a plain prop (used by pickers that refocus after a scan). */
export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input {...props} className={clsx(fieldBase, className)} />;
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={clsx(fieldBase, 'pr-8', className)} />;
}

export function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[13px] font-medium">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'accent' | 'ink';

const TONE: Record<Tone, { box: string; dot: string }> = {
  neutral: { box: 'bg-surface-2 text-foreground', dot: 'bg-neutral-dot' },
  success: { box: 'bg-success-soft text-success', dot: 'bg-success-dot' },
  warning: { box: 'bg-warning-soft text-warning', dot: 'bg-warning-dot' },
  danger: { box: 'bg-danger-soft text-danger', dot: 'bg-danger-dot' },
  info: { box: 'bg-info-soft text-info', dot: 'bg-info-dot' },
  accent: { box: 'bg-accent text-accent-foreground', dot: 'bg-accent-foreground' },
  ink: { box: 'bg-primary text-primary-foreground', dot: 'bg-primary-foreground' },
};

/** Status pill: soft background + dark text + dot (status is never colour alone). */
export function Badge({ tone = 'neutral', dot = true, children }: { tone?: Tone; dot?: boolean; children: ReactNode }) {
  return (
    <span className={clsx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap', TONE[tone].box)}>
      {dot ? <span aria-hidden className={clsx('h-1.5 w-1.5 shrink-0 rounded-full', TONE[tone].dot)} /> : null}
      {children}
    </span>
  );
}

/** A count that waits for the user's action (menu, tabs). */
export function CountBadge({ value, label }: { value: number; label?: string }) {
  if (!value) return null;
  return (
    <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground" aria-label={label}>
      {value}
    </span>
  );
}

/** Code, rack, batch, document number. */
export function Code({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={clsx('font-mono text-xs', className)}>{children}</span>;
}

/** Panel = white rounded surface on the canvas. */
export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={clsx('rounded-panel bg-surface', className)}>{children}</div>;
}

export function Alert({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="rounded-card bg-danger-soft px-4 py-3 text-sm text-danger">
      {children}
    </div>
  );
}

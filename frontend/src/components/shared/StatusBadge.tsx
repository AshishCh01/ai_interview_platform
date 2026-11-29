import * as React from 'react';
import { cn } from '@/lib/utils';

type StatusTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

interface StatusBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: StatusTone;
}

const TONE_MAP: Record<StatusTone, string> = {
  neutral: 'bg-muted text-muted-foreground border-border',
  accent: 'bg-primary/10 text-primary border-primary/25',
  success: 'bg-success-subtle text-success border-success/25',
  warning: 'bg-warning-subtle text-warning border-warning/25',
  danger: 'bg-destructive-subtle text-destructive border-destructive/25',
};

export function StatusBadge({ tone = 'neutral', className, children, ...props }: StatusBadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        TONE_MAP[tone],
        className,
      )}
      {...props}
    >
      {children}
    </span>
  );
}

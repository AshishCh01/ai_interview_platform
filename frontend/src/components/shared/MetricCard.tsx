import * as React from 'react';
import { cn } from '@/lib/utils';
import { Card, CardContent } from '@/components/ui/card';

type Tone = 'default' | 'accent' | 'success' | 'warning' | 'danger';

interface MetricCardProps {
  label: string;
  value: React.ReactNode;
  hint?: string;
  delta?: string;
  deltaTone?: Tone;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: Tone;
  className?: string;
}

const DELTA_STYLES: Record<Tone, string> = {
  default: 'text-muted-foreground',
  accent: 'text-primary',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-destructive',
};

const ICON_STYLES: Record<Tone, string> = {
  default: 'text-muted-foreground bg-muted',
  accent: 'text-primary bg-primary/10',
  success: 'text-success bg-success-subtle',
  warning: 'text-warning bg-warning-subtle',
  danger: 'text-destructive bg-destructive-subtle',
};

export function MetricCard({
  label,
  value,
  hint,
  delta,
  deltaTone = 'default',
  icon: Icon,
  tone = 'default',
  className,
}: MetricCardProps) {
  return (
    <Card className={cn('py-4 gap-0 shadow-none', className)}>
      <CardContent className="px-4 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground truncate">{label}</span>
          {Icon && (
            <span className={cn('size-7 rounded-md inline-flex items-center justify-center shrink-0', ICON_STYLES[tone])}>
              <Icon className="size-3.5" />
            </span>
          )}
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
            {value}
          </span>
          {delta && (
            <span className={cn('text-xs font-medium tabular-nums', DELTA_STYLES[deltaTone])}>
              {delta}
            </span>
          )}
        </div>
        {hint && <p className="text-xs text-muted-foreground truncate">{hint}</p>}
      </CardContent>
    </Card>
  );
}

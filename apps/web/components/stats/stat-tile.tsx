import { cn } from '@/components/ui/cn';

interface Props {
  label: string;
  value: string;
  detail?: string;
  /** Red marks something needing a decision. Use it only for open findings. */
  alert?: boolean;
}

/** A single figure with its label. Flat, bordered, and numbers aligned for comparison. */
export function StatTile({ label, value, detail, alert = false }: Props) {
  return (
    <div className="rounded border border-border bg-card px-4 py-3">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className={cn('mt-1 text-2xl font-semibold tabular-nums', alert ? 'text-destructive' : 'text-foreground')}>{value}</p>
      {detail && <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>}
    </div>
  );
}

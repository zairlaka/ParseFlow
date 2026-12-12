'use client';

import { Bar, BarChart, CartesianGrid, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { SEVERITIES, type Severity } from '@parseflow/shared';
import { STATUS_GROUP_LABELS, reviewedShare, type ProjectStats, type StatusGroup } from '@/lib/project-stats';

// SVG attributes cannot read CSS variables, so the palette is repeated here. Keep these in step with globals.css.
export const COLOURS = {
  danger: '#a33a32',
  success: '#2e6b4e',
  warning: '#8a5a12',
  primary: '#2b5c8a',
  muted: '#9aa1ab',
  grid: '#dadde2',
  text: '#5c6470',
} as const;

const SEVERITY_COLOUR: Record<Severity, string> = {
  critical: COLOURS.danger,
  high: COLOURS.warning,
  medium: COLOURS.primary,
  low: COLOURS.muted,
};

const STATUS_COLOUR: Record<StatusGroup, string> = {
  completed: COLOURS.success,
  review: COLOURS.warning,
  processing: COLOURS.primary,
  failed: COLOURS.danger,
};

const AXIS = { fontSize: 12, fill: COLOURS.text };

/** Resolved and open findings per project, as a share of each project's total. */
export function ReviewProgressChart({ rows }: { rows: ProjectStats[] }) {
  const data = rows.map((r) => ({ name: r.name, resolved: r.resolved, open: r.open }));
  const label = rows
    .map((r) => `${r.name}: ${String(Math.round(reviewedShare(r) * 100))}% reviewed`)
    .join('. ');
  return (
    <div className="h-64 w-full" role="img" aria-label={`Review progress. ${label}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 8 }}>
          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={COLOURS.grid} />
          <XAxis type="number" allowDecimals={false} tick={AXIS} axisLine={false} tickLine={false} />
          <YAxis type="category" dataKey="name" width={150} tick={AXIS} axisLine={false} tickLine={false} />
          <Tooltip cursor={{ fill: '#eeefea' }} />
          <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="resolved" name="Reviewed" stackId="a" fill={COLOURS.success} />
          <Bar dataKey="open" name="Open" stackId="a" fill={COLOURS.danger} radius={[0, 2, 2, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Documents by processing state, with the counts listed beside the ring. */
export function DocumentStatusChart({ counts }: { counts: Record<StatusGroup, number> }) {
  const groups = (Object.keys(STATUS_GROUP_LABELS) as StatusGroup[]).map((g) => ({
    key: g,
    name: STATUS_GROUP_LABELS[g],
    value: counts[g],
    fill: STATUS_COLOUR[g],
  }));
  const total = groups.reduce((sum, g) => sum + g.value, 0);
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
      <div className="h-48 w-48 shrink-0" role="img" aria-label={`Documents by status, ${String(total)} in total`}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={groups} dataKey="value" nameKey="name" innerRadius={52} outerRadius={80} stroke={COLOURS.grid} strokeWidth={1} />
            <Tooltip />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="min-w-0 flex-1 space-y-2 text-sm">
        {groups.map((g) => (
          <li key={g.key} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-2">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: STATUS_COLOUR[g.key] }} aria-hidden="true" />
              {g.name}
            </span>
            <span className="tabular-nums font-medium">{g.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Open findings per project, stacked by severity, so the critical ones are visible at a glance. */
export function SeverityChart({ rows }: { rows: ProjectStats[] }) {
  const data = rows.map((r) => ({ name: r.name, ...r.openBySeverity }));
  return (
    <div className="h-64 w-full" role="img" aria-label="Open findings by project and severity">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 4, right: 16, bottom: 4, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={COLOURS.grid} />
          <XAxis dataKey="name" tick={AXIS} interval={0} axisLine={false} tickLine={false} />
          <YAxis allowDecimals={false} tick={AXIS} width={32} axisLine={false} tickLine={false} />
          <Tooltip cursor={{ fill: '#eeefea' }} />
          <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />
          {[...SEVERITIES].reverse().map((s, i, all) => (
            <Bar
              key={s}
              dataKey={s}
              name={s.charAt(0).toUpperCase() + s.slice(1)}
              stackId="s"
              fill={SEVERITY_COLOUR[s]}
              radius={i === all.length - 1 ? [2, 2, 0, 0] : undefined}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

import { describe, expect, it } from 'vitest';
import type { Document, ReviewFlag } from '@parseflow/shared';
import { buildProjectStats, reviewedShare, statusGroup, sumStats } from './project-stats';

const doc = (status: Document['status']) => ({ status }) as Document;
const flag = (status: ReviewFlag['status'], severity: ReviewFlag['severity']) => ({ status, severity }) as ReviewFlag;

describe('statusGroup', () => {
  it('groups the document statuses into four reviewer-facing groups', () => {
    expect(statusGroup('completed')).toBe('completed');
    expect(statusGroup('needs_review')).toBe('review');
    expect(statusGroup('completed_with_warnings')).toBe('review');
    expect(statusGroup('queued')).toBe('processing');
    expect(statusGroup('failed')).toBe('failed');
  });
});

describe('buildProjectStats', () => {
  it('counts deferred findings as still needing a decision, and reports them separately', () => {
    const stats = buildProjectStats({ id: 'p', name: 'P' }, [], [flag('open', 'high'), flag('deferred', 'low'), flag('resolved', 'low')], 0);
    expect(stats.open).toBe(2);
    expect(stats.deferred).toBe(1);
    expect(stats.resolved).toBe(1);
    expect(stats.openBySeverity).toEqual({ low: 1, medium: 0, high: 1, critical: 0 });
    expect(reviewedShare(stats)).toBeCloseTo(1 / 3);
  });

  it('counts documents by group, open and resolved findings by severity, and values', () => {
    const stats = buildProjectStats(
      { id: 'p1', name: 'Harbourview' },
      [doc('completed'), doc('needs_review'), doc('queued'), doc('failed')],
      [flag('open', 'high'), flag('open', 'high'), flag('open', 'critical'), flag('resolved', 'low')],
      99,
    );
    expect(stats.documents).toBe(4);
    expect(stats.statusCounts).toEqual({ completed: 1, review: 1, processing: 1, failed: 1 });
    expect(stats.open).toBe(3);
    expect(stats.resolved).toBe(1);
    expect(stats.openBySeverity).toEqual({ low: 0, medium: 0, high: 2, critical: 1 });
    expect(stats.values).toBe(99);
  });

  it('gives an empty project zero everywhere', () => {
    const stats = buildProjectStats({ id: 'p2', name: 'New' }, [], [], 0);
    expect(stats.documents).toBe(0);
    expect(stats.open).toBe(0);
  });
});

describe('reviewedShare', () => {
  it('is the resolved share, and a project with no findings counts as complete', () => {
    expect(reviewedShare({ open: 3, resolved: 1 })).toBe(0.25);
    expect(reviewedShare({ open: 0, resolved: 0 })).toBe(1);
  });
});

describe('sumStats', () => {
  it('adds projects together, including each severity and status', () => {
    const a = buildProjectStats({ id: 'a', name: 'A' }, [doc('completed')], [flag('open', 'high')], 10);
    const b = buildProjectStats({ id: 'b', name: 'B' }, [doc('failed')], [flag('resolved', 'low')], 5);
    const total = sumStats([a, b]);
    expect(total.documents).toBe(2);
    expect(total.values).toBe(15);
    expect(total.open).toBe(1);
    expect(total.resolved).toBe(1);
    expect(total.openBySeverity.high).toBe(1);
    expect(total.statusCounts.failed).toBe(1);
  });
});

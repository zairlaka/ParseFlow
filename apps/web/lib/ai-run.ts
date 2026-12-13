import type { AiRun } from '@parseflow/shared';

/** Plain words for the latest AI step on a document. Says what happened, and what the rule values are. */
export function describeAiRun(run: AiRun | undefined, ruleValues: number): { text: string; tone: 'neutral' | 'success' | 'warning' | 'danger' } {
  const rules = `Rules: ${String(ruleValues)} ${ruleValues === 1 ? 'value' : 'values'}.`;
  if (!run) return { text: `${rules} AI: not run yet.`, tone: 'neutral' };

  if (run.status === 'skipped') {
    return { text: `${rules} AI not run: ${run.note ?? 'no reason recorded'}.`, tone: 'neutral' };
  }
  if (run.status === 'succeeded') {
    // Runs from before outcomes were stored have no counts. Say what is known, and how to get the detail.
    if (run.requested === null) return { text: `${rules} AI ran before run details were kept. Reprocess the file to see what it added.`, tone: 'neutral' };
    const requested = run.requested;
    const accepted = run.accepted ?? 0;
    const rejected = run.rejected ?? 0;
    if (requested === 0) return { text: `${rules} AI: nothing requested.`, tone: 'neutral' };
    if (accepted === 0) {
      const tail = rejected > 0 ? ` ${String(rejected)} ${rejected === 1 ? 'answer was' : 'answers were'} rejected because the text did not support them.` : '';
      return { text: `${rules} AI asked for ${String(requested)} missing ${requested === 1 ? 'field' : 'fields'} and added none.${tail}`, tone: 'neutral' };
    }
    const tail = rejected > 0 ? `, ${String(rejected)} rejected` : '';
    return { text: `${rules} AI added ${String(accepted)} of ${String(requested)} requested${tail}. Marked for review.`, tone: 'success' };
  }
  return { text: `${rules} AI call failed (${run.status.replace(/_/g, ' ')}). Rule values are unchanged.`, tone: 'warning' };
}

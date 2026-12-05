import { ACTIONS, THEME_SCORE_KEYS, type Action, type Idea, type IdeasPayload } from './types';
import { finite } from './format';

export interface ThemeWeight {
  theme: string;
  weight: number;
  score: number | null;
}

export interface IdeasSummary {
  count: number;
  actionPct: Record<Action, number | null>;
  actionCount: Record<Action, number>;
  us: number;
  asx: number;
  under: number;
  over: number;
  divergence: number;
  themes: ThemeWeight[];
}

function emptyActions(): Record<Action, number> {
  return { 'Buy now': 0, 'Buy on dip': 0, Watch: 0 };
}

export function bookSplit(payload: IdeasPayload, ideas: Idea[]): Record<Action, number | null> {
  const stated = payload.meta?.book_split;
  if (stated && ACTIONS.every((action) => finite(stated[action]))) {
    return {
      'Buy now': stated['Buy now'],
      'Buy on dip': stated['Buy on dip'],
      Watch: stated.Watch,
    };
  }
  const totals = emptyActions();
  let sum = 0;
  for (const idea of ideas) {
    if (!idea.action || !finite(idea.weight) || idea.weight <= 0) continue;
    totals[idea.action] += idea.weight;
    sum += idea.weight;
  }
  if (sum <= 0) return { 'Buy now': null, 'Buy on dip': null, Watch: null };
  return {
    'Buy now': (totals['Buy now'] / sum) * 100,
    'Buy on dip': (totals['Buy on dip'] / sum) * 100,
    Watch: (totals.Watch / sum) * 100,
  };
}

export function summarize(payload: IdeasPayload): IdeasSummary {
  const ideas = payload.ideas ?? [];
  const actionCount = emptyActions();
  let us = 0;
  let asx = 0;
  let under = 0;
  let over = 0;
  let divergence = 0;
  const themeTotals = new Map<string, number>();

  for (const idea of ideas) {
    if (idea.action) actionCount[idea.action] += 1;
    if (idea.market === 'US') us += 1;
    if (idea.market === 'ASX') asx += 1;
    if (idea.valuation?.verdict === 'Under') under += 1;
    if (idea.valuation?.verdict === 'Over') over += 1;
    if (idea.validation?.divergence_flag === true) divergence += 1;
    if (idea.theme && finite(idea.weight) && idea.weight > 0) {
      themeTotals.set(idea.theme, (themeTotals.get(idea.theme) ?? 0) + idea.weight);
    }
  }

  const scores = payload.meta?.theme_scores;
  const themes = Array.from(themeTotals.entries())
    .map(([theme, weight]) => ({
      theme,
      weight,
      score: scores && (THEME_SCORE_KEYS as readonly string[]).includes(theme)
        ? scores[theme as keyof typeof scores]
        : null,
    }))
    .sort((a, b) => b.weight - a.weight || a.theme.localeCompare(b.theme));

  return {
    count: ideas.length,
    actionPct: bookSplit(payload, ideas),
    actionCount,
    us,
    asx,
    under,
    over,
    divergence,
    themes,
  };
}

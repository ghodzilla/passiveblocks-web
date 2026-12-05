/**
 * Read a desk figure that is already formatted for display.
 * The final string is the source of truth. A figure is only tweened when
 * formatting the parsed value produces that same string.
 */
export type Figure = {
  lead: string;
  digits: number;
  suffix: string;
  value: number;
};

const FIGURE = /^([^0-9]*?)([0-9][0-9,]*(?:\.[0-9]+)?)([^0-9]*)$/;

export function parseFigure(text: string): Figure | null {
  if (!text || text.includes('<') || /[A-Za-z]/.test(text.replace(/^US/, ''))) return null;
  const match = FIGURE.exec(text);
  if (!match) return null;
  const lead = match[1] ?? '';
  const num = match[2] ?? '';
  const suffix = match[3] ?? '';
  if (!num) return null;
  const unsigned = Number(num.replace(/,/g, ''));
  if (!Number.isFinite(unsigned)) return null;
  const negative = lead.includes('-') || lead.includes('−');
  const dot = num.indexOf('.');
  return {
    lead,
    digits: dot === -1 ? 0 : num.length - dot - 1,
    suffix,
    value: negative ? -unsigned : unsigned,
  };
}

export function formatFigure(figure: Figure, value: number): string {
  const negative = figure.lead.includes('-') || figure.lead.includes('−');
  const positive = !negative && figure.lead.includes('+');
  const body = Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: figure.digits,
    maximumFractionDigits: figure.digits,
  });
  const sign = negative ? (figure.lead.includes('−') ? '−' : '-') : positive ? '+' : '';
  const prefixed = figure.lead.includes('US$') ? 'US' : '';
  const currency = figure.lead.includes('$') ? '$' : '';
  return `${prefixed}${sign}${currency}${body}${figure.suffix}`;
}

/** Null when a tween could not land on the exact source string. */
export function tweenableFigure(text: string): Figure | null {
  const figure = parseFigure(text);
  if (!figure) return null;
  return formatFigure(figure, Math.abs(figure.value)) === text ? figure : null;
}

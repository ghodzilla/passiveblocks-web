/**
 * Counts formatted figures while the document is still parsing, so the
 * digits start with the chart instead of waiting for React hydration.
 * The visible digits live in a shadow root, which hydration does not reset.
 * No-JS and reduced motion leave the fallback text in place.
 */
export const PB_FORMAT = `function pbFormat(final, ratio) {
  if (!final || final.indexOf('<') !== -1) return null;
  if (/[A-Za-z]/.test(final.replace(/^US/, ''))) return null;
  var match = /^([^0-9]*?)([0-9][0-9,]*(?:\\.[0-9]+)?)([^0-9]*)$/.exec(final);
  if (!match) return null;
  var lead = match[1], num = match[2], suffix = match[3];
  var unsigned = Number(num.replace(/,/g, ''));
  if (!isFinite(unsigned)) return null;
  var dot = num.indexOf('.');
  var digits = dot === -1 ? 0 : num.length - dot - 1;
  var negative = lead.indexOf('-') !== -1 || lead.indexOf('\\u2212') !== -1;
  var positive = !negative && lead.indexOf('+') !== -1;
  var body = Math.abs(unsigned * ratio).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  var sign = negative ? (lead.indexOf('\\u2212') !== -1 ? '\\u2212' : '-') : (positive ? '+' : '');
  var prefixed = lead.indexOf('US$') !== -1 ? 'US' : '';
  var currency = lead.indexOf('$') !== -1 ? '$' : '';
  var out = prefixed + sign + currency + body + suffix;
  if (ratio >= 1) return out === final ? final : null;
  return out;
}`;

export const COUNT_SCRIPT = `(function () {
  if (window.__pbCount) return;
  window.__pbCount = 1;
  try {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  } catch (err) {
    return;
  }
  ${PB_FORMAT}
  var MS = 360;
  var t0 = 0;
  var raf = 0;
  function ratioAt(now) {
    if (!t0) return 0;
    var raw = Math.min(1, (now - t0) / MS);
    return raw >= 1 ? 1 : (1 - Math.pow(1 - raw, 3));
  }
  function cell(node) {
    var root = node.shadowRoot;
    if (!root) {
      root = node.attachShadow({ mode: 'open' });
      var span = document.createElement('span');
      span.style.cssText = 'display:block;width:100%;white-space:nowrap;font-variant-numeric:tabular-nums';
      root.appendChild(span);
    }
    return root.firstChild;
  }
  function paint(node, ratio) {
    if (!node || node.getAttribute('data-count-done') === '1') return;
    var finalText = node.getAttribute('data-count');
    if (!finalText) return;
    var shown = ratio >= 1 ? finalText : pbFormat(finalText, ratio);
    if (shown == null) shown = finalText;
    var holder = cell(node);
    if (holder) holder.textContent = shown;
    node.setAttribute('data-pb-ran', '1');
    if (ratio >= 1) node.setAttribute('data-count-done', '1');
  }
  function frame(now) {
    var raw = t0 ? Math.min(1, (now - t0) / MS) : 0;
    var ratio = raw >= 1 ? 1 : (1 - Math.pow(1 - raw, 3));
    var nodes = document.querySelectorAll('[data-count]');
    for (var i = 0; i < nodes.length; i++) paint(nodes[i], ratio);
    if (raw < 1) raf = requestAnimationFrame(frame);
    else window.__pbCountDone = 1;
  }
  function kick() {
    if (!t0 || window.__pbCountDone) {
      t0 = performance.now();
      window.__pbT0 = t0;
      window.__pbCountDone = 0;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
    }
  }
  function arm(node) {
    if (!node || node.nodeType !== 1 || !node.hasAttribute || !node.hasAttribute('data-count')) return;
    if (node.getAttribute('data-pb-ran') === '1') return;
    kick();
    paint(node, ratioAt(performance.now()));
  }
  function scan(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.hasAttribute && root.hasAttribute('data-count')) arm(root);
    if (root.querySelectorAll) {
      var found = root.querySelectorAll('[data-count]');
      for (var i = 0; i < found.length; i++) arm(found[i]);
    }
  }
  new MutationObserver(function (records) {
    for (var i = 0; i < records.length; i++) {
      var added = records[i].addedNodes;
      for (var j = 0; j < added.length; j++) scan(added[j]);
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
  if (document.body) scan(document.body);
})();`;

/** Same formatter the inline script uses. Kept for the round-trip test. */
export function bootFormat(final: string, ratio: number): string | null {
  const fn = new Function('final', 'ratio', `${PB_FORMAT}\nreturn pbFormat(final, ratio);`) as (
    final: string,
    ratio: number,
  ) => string | null;
  return fn(final, ratio);
}

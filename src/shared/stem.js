/* Shared by the player, the phone page, self-study and the remote: the case text as HTML, with the key words marked.
   "highlights" is an optional list per case: words copied exactly from the case text. They point to the answer, so a page
   passes them only after the answer (teacher's screen and self-study: when Key clues is on); phones get them with the reveal, never before. Needs esc(s) from the page. */
function highlightsOf(q){ return q && Array.isArray(q.highlights) ? q.highlights.filter(function(h){ return typeof h === 'string' && h.trim(); }) : []; }
function hasClues(q){ return markSpans(String(q && q.stem || ''), highlightsOf(q)).length > 0; }      // only such a case gets the Key clues button or checkbox
function markSpans(text, list){                      // [[from, to], …] in order; touching ones become one; words that are not in the text are skipped
  var a = []; (list || []).forEach(function(h){ var i = h ? text.indexOf(h) : -1; if (i >= 0) a.push([i, i + h.length]); });
  a.sort(function(x, y){ return x[0] - y[0]; });
  return a.reduce(function(out, r){ var l = out[out.length - 1]; if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else out.push(r); return out; }, []);
}
function markHtml(text, spans, from){                // one piece of the text, which starts at "from"
  var html = '', at = 0, n = text.length;
  spans.forEach(function(r){ var a = Math.max(r[0] - from, at), b = Math.min(r[1] - from, n); if (a >= b) return; html += esc(text.slice(at, a)) + '<mark class="key">' + esc(text.slice(a, b)) + '</mark>'; at = b; });
  return html + esc(text.slice(at));
}
function stemHtml(stem, marks){
  var s = String(stem), spans = markSpans(s, marks), html = '', list = [], pos = 0;
  function flush(){ if (list.length) { html += '<ul>' + list.map(function(x){ return '<li>' + x + '</li>'; }).join('') + '</ul>'; list = []; } }
  s.split('\n').forEach(function(ln){
    if (ln.indexOf('• ') === 0) list.push(markHtml(ln.slice(2), spans, pos + 2)); else { flush(); if (ln.trim()) html += '<p>' + markHtml(ln, spans, pos) + '</p>'; }
    pos += ln.length + 1;
  });
  flush(); return html;
}

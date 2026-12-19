"use strict";
const $ = (s, el = document) => el.querySelector(s);
const make = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const md = t => esc(t).replace(/`([^`]*)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');

const store = {
  get(k, d) { try { const v = localStorage.getItem('sprint_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('sprint_' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
};
const ALL = BOOKS.flatMap(b => b.questions);
const DEFAULT_OPEN = ['The problem in plain words', 'Example', 'The code'];
let opened = new Set(store.get('open', DEFAULT_OPEN));
let current = null, waiting = {};

window.loaded = q => { if (waiting[q.key]) { waiting[q.key](q); delete waiting[q.key]; } };
function load(key) {
  return new Promise((done, fail) => {
    waiting[key] = done;
    const s = make('script'); s.src = `data/${key}.js`;
    s.onload = () => s.remove();
    s.onerror = () => fail(new Error('missing data for ' + key));
    document.body.appendChild(s);
  });
}

/* ---------- the list on the left ---------- */
function drawList() {
  const list = $('#list'), want = $('#search').value.trim().toLowerCase();
  list.innerHTML = '';
  for (const book of BOOKS) {
    const found = book.questions.filter(q => !want || `${q.title} ${q.lc} ${q.family}`.toLowerCase().includes(want));
    if (!found.length) continue;
    const d = make('details'); d.open = !!want || found.some(q => q.key === current);
    d.appendChild(make('summary', '', esc(`${book.month} · ${book.title}`)));
    for (const q of found) {
      const a = make('a', q.key === current ? 'on' : '', `<span class="n">${q.num}</span><span>${esc(q.title)}</span><span class="dot ${q.diff}"></span>`);
      a.onclick = () => show(q.key);
      d.appendChild(a);
    }
    list.appendChild(d);
  }
}

/* ---------- code colouring ---------- */
const PY = /(#[^\n]*)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|\b(def|class|for|while|if|elif|else|return|in|not|and|or|is|from|import|break|continue|True|False|None|with|as|pass|lambda|yield|try|except|raise|global|nonlocal)\b|\b(len|range|reversed|enumerate|zip|sorted|min|max|sum|abs|int|str|list|set|dict|tuple|ord|chr|float|Counter|defaultdict|deque|heappush|heappop|heapify)\b|\b(\d+)\b/g;
function colour(code) {
  let out = '', at = 0, m;
  PY.lastIndex = 0;
  while ((m = PY.exec(code))) {
    const kind = m[1] ? 'c' : m[2] ? 's' : m[3] ? 'k' : m[4] ? 'b' : 'd';
    out += esc(code.slice(at, m.index)) + `<span class="${kind}">${esc(m[0])}</span>`;
    at = m.index + m[0].length;
  }
  return out + esc(code.slice(at));
}

/* ---------- one value, drawn ---------- */
function drawValue(value, before) {
  if (typeof value === 'string') return `<code class="v">${esc(value)}</code>`;
  if (value.l) {
    const old = before && before.l;
    const index = value.l.map((_, i) => `<td class="i">${i}</td>`).join('');
    const row = value.l.map((v, i) => `<td class="${before && (!old || old[i] !== v) ? 'new' : ''}">${esc(v)}</td>`).join('');
    return `<table class="box"><tr>${index}</tr><tr>${row}</tr></table>`;
  }
  if (value.g) {
    const old = before && before.g;
    const head = '<tr><td class="i"></td>' + (value.g[0] || []).map((_, i) => `<td class="i">${i}</td>`).join('') + '</tr>';
    const rows = value.g.map((r, y) => `<tr><td class="i">${y}</td>` + r.map((v, x) =>
      `<td class="${before && (!old || !old[y] || old[y][x] !== v) ? 'new' : ''}">${esc(v)}</td>`).join('') + '</tr>').join('');
    return `<table class="box">${head}${rows}</table>`;
  }
  const old = new Map(((before && before.d) || []).map(p => [p[0], p[1]]));
  return '<table class="box"><tr>' + value.d.map(p => `<td><b>${esc(p[0])}</b></td>`).join('') + '</tr><tr>' +
    value.d.map(p => `<td class="${before && old.get(p[0]) !== p[1] ? 'new' : ''}">${esc(p[1])}</td>`).join('') + '</tr></table>';
}

/* ---------- loops ---------- */
function loopShort(loops) {
  return loops.map(l => {
    const state = l.paused ? 'held' : l.moving ? 'moving' : 'held';
    const word = l.paused ? 'paused' : l.over ? 'done' : l.broke ? 'stopped' : state;
    let text;
    if (l.kind === 'while') text = `while, turn ${l.turns}`;
    else text = l.over ? `${l.name}` : `${l.name} = ${l.values[l.at] === undefined ? '' : l.values[l.at]}`;
    return `<div><span class="lab ${state}">${word}</span><code>${esc(text)}</code></div>`;
  }).join('');
}

function loopFull(loops) {
  return loops.map(l => {
    const state = l.moving ? 'moving' : 'held';
    const word = l.paused ? 'paused, waiting for the function' : l.over ? 'loop done' : l.broke ? 'stopped' : l.moving ? 'moving' : 'held still';
    let out = `<div><span class="lab ${state}">${l.kind}: ${word}</span><code>${esc(l.name)}</code> `;
    if (l.kind === 'while') {
      out += `<b>turn ${l.turns}</b>`;
      if (l.moves.length) out += '<br>changes inside this loop: ' + l.moves.map(p => `<span class="chip now moving">${esc(p[0])} = ${esc(p[1])}</span>`).join('');
      if (l.stays.length) out += '<br>stays the same: ' + l.stays.map(p => `<span class="chip now held">${esc(p[0])} = ${esc(p[1])}</span>`).join('');
    } else {
      out += l.values.map((v, i) => `<span class="chip ${l.over || i < l.at ? 'done' : i === l.at ? 'now ' + state : ''}">${esc(v)}</span>`).join('');
    }
    return out + '</div>';
  }).join('');
}

/* ---------- the dry run table ---------- */
function dryTable(q) {
  const dry = q.dry, box = make('div', 'dry-wrap');
  const bar = make('div', 'drybar', '<button class="big">⤢ Full screen</button><span>One row for every line that runs. Click a row to see the full explanation. ↑ ↓ move row by row. Yellow just changed.</span>');
  box.appendChild(bar);
  const given = Object.keys(dry.given);
  if (given.length) {
    box.appendChild(make('div', 'given', '<b class="h">These never change in this run:</b>' +
      given.map(n => `<div><code><b>${esc(n)}</b></code> ${drawValue(dry.given[n])}</div>`).join('')));
  }
  const scroll = make('div', 'scroll'), table = make('table', 'dry');
  const width = 5 + dry.columns.length;
  const head = `<thead><tr><th class="step">Step</th><th class="line">Line that ran</th><th>Loops</th><th>What happens here</th>` +
    dry.columns.map(n => `<th><code>${esc(n)}</code></th>`).join('') + '</tr></thead>';
  const rows = [], data = [], last = {};
  let step = 0;
  for (const r of dry.rows) {
    if (r.call !== undefined) {
      rows.push(`<tr class="call"><td class="step"></td><td class="line" colspan="1"><code>${esc(r.call)}</code></td><td colspan="${width - 3}">Now we call this${r.result && r.result !== 'None' ? `, and it gives back <code>${esc(r.result)}</code>` : ''}</td></tr>`);
      continue;
    }
    step += 1;
    const before = last[r.frame] || {};
    const first = !last[r.frame];
    const cells = dry.columns.map(n => {
      if (!(n in r.vars)) return '<td class="var"></td>';
      const changed = !first && JSON.stringify(before[n]) !== JSON.stringify(r.vars[n]);
      const appeared = !first && !(n in before);
      const text = typeof r.vars[n] === 'string';
      return `<td class="var ${(changed || appeared) && text ? 'new' : ''}">${drawValue(r.vars[n], changed || appeared ? before[n] || {} : undefined)}</td>`;
    }).join('');
    last[r.frame] = r.vars;
    const what = r.short.map(x => `<div>${md(x)}</div>`).join('') + r.pieces.map(x => `<div>${md(x)}</div>`).join('');
    rows.push(`<tr class="main" data-k="${data.length}"><td class="step">${step}</td><td class="line"><code>${colour(r.line)}</code>${r.inside ? `<small>inside ${esc(r.inside)}</small>` : ''}</td><td class="loop">${loopShort(r.loops)}</td><td class="what">${what}</td>${cells}</tr>`);
    data.push(r);
  }
  table.innerHTML = head + '<tbody>' + rows.join('') + '</tbody>';
  scroll.appendChild(table);
  box.appendChild(scroll);
  if (dry.answer) box.appendChild(make('p', '', `<b>Answer:</b> <code>${esc(dry.answer)}</code>`));

  const select = row => {
    const old = $('tr.on', table); if (old) old.classList.remove('on');
    row.classList.add('on');
  };
  table.onclick = e => {
    const row = e.target.closest('tr.main'); if (!row) return;
    select(row);
    if (row.nextSibling && row.nextSibling.classList.contains('more')) { row.nextSibling.remove(); return; }
    const r = data[+row.dataset.k];
    const holding = Object.keys(r.vars).map(n => `<div><code><b>${esc(n)}</b></code> ${drawValue(r.vars[n])}</div>`).join('');
    const more = make('tr', 'more', `<td colspan="${width}"><div class="inner">${loopFull(r.loops)}<p><b>What happens</b></p>${r.full.map(x => `<div>${md(x)}</div>`).join('')}${r.pieces.length ? '<p><b>The pieces being looked at right now</b></p>' + r.pieces.map(x => `<div>${md(x)}</div>`).join('') : ''}${holding ? '<p><b>Holding now</b></p>' + holding : ''}</div></td>`);
    row.after(more);
  };
  box.move = by => {
    const all = [...table.querySelectorAll('tr.main')], at = all.findIndex(r => r.classList.contains('on'));
    const next = all[Math.max(0, Math.min(all.length - 1, at < 0 ? 0 : at + by))];
    if (next) { select(next); next.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  };
  $('.big', bar).onclick = e => {
    const full = box.classList.toggle('full');
    e.target.textContent = full ? '✕ Close full screen' : '⤢ Full screen';
  };
  return box;
}

/* ---------- one question ---------- */
function part(title, build) {
  const d = make('details', 'part');
  d.appendChild(make('summary', '', esc(title)));
  const body = make('div', 'body');
  d.appendChild(body);
  let built = false;
  d.fill = () => { if (!built) { built = true; const x = build(); if (typeof x === 'string') body.innerHTML = x; else body.appendChild(x); } };
  if (opened.has(title)) { d.open = true; d.fill(); }
  d.addEventListener('toggle', () => {
    if (d.open) { d.fill(); opened.add(title); } else opened.delete(title);
    store.set('open', [...opened]);
  });
  return d;
}

function setAll(open) {
  document.querySelectorAll('details.part').forEach(d => {
    const title = $('summary', d).textContent;
    if (open) { d.fill(); opened.add(title); } else opened.delete(title);
    d.open = open;
  });
  store.set('open', [...opened]);
}

async function show(key) {
  const q = await load(key);
  current = key; store.set('last', key);
  const main = $('#main'); main.innerHTML = '';
  const at = ALL.findIndex(x => x.key === key);
  const top = make('div', 'top', '<button id="menu">☰ List</button><button id="prev">← Prev</button><button id="next">Next →</button><span class="space"></span><button id="openall">Open all</button><button id="closeall">Close all</button><button id="smaller">A−</button><button id="bigger">A+</button>');
  main.appendChild(top);
  $('#prev', top).disabled = at === 0;
  $('#next', top).disabled = at === ALL.length - 1;
  $('#prev', top).onclick = () => show(ALL[at - 1].key);
  $('#next', top).onclick = () => show(ALL[at + 1].key);
  $('#menu', top).onclick = () => {
    if (document.documentElement.classList.contains('phone')) setMenu(!$('#side').classList.contains('open'));
    else $('#side').classList.toggle('hidden');
  };
  $('#openall', top).onclick = () => setAll(true);
  $('#closeall', top).onclick = () => setAll(false);
  $('#smaller', top).onclick = () => zoom(-0.1);
  $('#bigger', top).onclick = () => zoom(0.1);
  main.appendChild(make('h1', '', `${q.num}. ${esc(q.title)}`));
  main.appendChild(make('div', 'sub', `${esc(q.month)} · LeetCode ${q.lc} · <span class="tag ${q.diff}">${q.diff}</span> · ${esc(q.family)}`));
  for (const s of q.before) if (s.html) main.appendChild(part(s.title, () => s.html));
  main.appendChild(part('The code', () => `<pre class="code">${colour(q.code)}</pre>${q.cost}`));
  main.appendChild(part('Dry run: the table', () => dryTable(q)));
  main.appendChild(part('Dry run: the code with its values', () => `<pre class="code">${colour(q.listing)}</pre>`));
  for (const s of q.after) if (s.html) main.appendChild(part(s.title, () => s.html));
  main.scrollTop = 0;
  drawList();
  if (document.documentElement.classList.contains('phone')) setMenu(false);
  const on = $('#list a.on'); if (on) on.scrollIntoView({ block: 'nearest' });
}

let size = store.get('zoom', 1);
function zoom(by) {
  size = Math.min(1.6, Math.max(0.7, size + by));
  store.set('zoom', size);
  $('#main').style.zoom = size;
}

document.addEventListener('keydown', e => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.tagName === 'INPUT') return;
  const at = ALL.findIndex(x => x.key === current);
  const table = [...document.querySelectorAll('details.part[open] .dry-wrap')][0];
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && table && $('tr.on', table)) { e.preventDefault(); table.move(e.key === 'ArrowDown' ? 1 : -1); }
  else if (e.key === 'Escape') { const f = $('.dry-wrap.full .big'); if (f) f.click(); }
  else if (table && table.classList.contains('full')) return;
  else if (e.key === 'ArrowRight' && !e.target.closest('.scroll') && at < ALL.length - 1) show(ALL[at + 1].key);
  else if (e.key === 'ArrowLeft' && !e.target.closest('.scroll') && at > 0) show(ALL[at - 1].key);
});

/* used by the build to open every question and every section once, and report anything that breaks */
window.checkAll = async () => {
  const bad = [];
  const keep = opened;
  let rows = 0;
  for (const q of ALL) {
    try {
      opened = new Set();
      await show(q.key);
      document.querySelectorAll('details.part').forEach(d => d.fill());
      const n = document.querySelectorAll('tr.main').length;
      rows += n;
      if (!n) bad.push(q.key + ': empty table');
      const row = $('tr.main'); if (row) row.click();
      if (!$('tr.more')) bad.push(q.key + ': row does not open');
    } catch (e) { bad.push(q.key + ': ' + e.message); }
  }
  opened = keep;
  return { questions: ALL.length, rows, bad: bad.slice(0, 10) };
};

function setMenu(open) {
  $('#side').classList.toggle('open', open);
  document.documentElement.classList.toggle('menu', open);
  if (open) { const field = $('#search'); if (field) field.focus(); }
}
$('#shade').onclick = () => setMenu(false);
matchMedia('(max-width: 960px)').addEventListener('change', e => {
  document.documentElement.classList.toggle('phone', e.matches);
  if (!e.matches) setMenu(false);
});

$('#search').addEventListener('input', drawList);
$('#main').style.zoom = size;
show(ALL.some(q => q.key === store.get('last')) ? store.get('last') : ALL[0].key);

const OFFLINE_CACHE = 'sprint-books-v2';

function offlineBox() {
  let el = document.getElementById('offline');
  if (!el) {
    el = make('div');
    el.id = 'offline';
    el.innerHTML = '<div class="msg"></div><div class="bar"><span></span></div>';
    document.body.appendChild(el);
  }
  return el;
}
function showOffline(text, pct, done) {
  const el = offlineBox();
  el.hidden = false;
  el.classList.toggle('done', done);
  $('.msg', el).textContent = text;
  $('.bar span', el).style.width = Math.max(0, Math.min(100, pct)) + '%';
  if (done) el.onclick = () => { el.hidden = true; };
}

function fileKey(url) {
  const u = new URL(url, location.href);
  const scope = new URL('./', location.href).pathname;
  let path = u.pathname.startsWith(scope) ? u.pathname.slice(scope.length) : u.pathname.replace(/^\//, '');
  if (!path) path = 'index.html';
  return path + u.search;
}

async function storeFile(cache, file, response) {
  let stored = response;
  if (response.redirected) {
    stored = new Response(await response.blob(), {
      status: 200,
      headers: { 'Content-Type': response.headers.get('Content-Type') || '' },
    });
  }
  await cache.put(file, stored.clone());
  if (file === 'index.html') await cache.put(new URL('./', location.href).href, stored.clone());
}

async function fetchFile(file) {
  const response = await fetch(file, { cache: 'reload' });
  if (!response.ok) throw new Error(response.status);
  return response;
}

async function saveOffline() {
  if (!('caches' in window) || !location.protocol.startsWith('http')) return;
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* keep going */ }
  let lock;
  const keepAwake = () => navigator.wakeLock && navigator.wakeLock.request('screen').then(s => { lock = s; }).catch(() => {});
  keepAwake();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });

  let files;
  try {
    const list = await fetch('offline-files.json', { cache: 'no-store' });
    if (!list.ok) throw new Error('list');
    files = await list.json();
  } catch (e) {
    showOffline('Could not start saving. Stay on Wi-Fi and open Sprint Books again.', 0, false);
    return;
  }

  const cache = await caches.open(OFFLINE_CACHE);
  const have = new Set((await cache.keys()).map(r => fileKey(r.url)));
  const pending = files.filter(file => !have.has(file));
  if (!pending.length) return;

  const total = files.length;
  let done = total - pending.length;
  const paint = () => showOffline(`Saving every book on this phone. ${done} of ${total}. Keep Sprint Books open.`, done / total * 100, false);
  paint();

  const failed = [];
  let cursor = 0;
  async function next() {
    while (cursor < pending.length) {
      const file = pending[cursor++];
      let ok = false;
      for (let attempt = 0; attempt < 3 && !ok; attempt++) {
        try {
          await storeFile(cache, file, await fetchFile(file));
          ok = true;
        } catch (e) { /* try again */ }
      }
      if (ok) done += 1;
      else failed.push(file);
      paint();
    }
  }
  await Promise.all([next(), next(), next(), next()]);

  let left = failed.slice();
  for (let round = 0; round < 2 && left.length; round++) {
    const again = left;
    left = [];
    for (const file of again) {
      try {
        await storeFile(cache, file, await fetchFile(file));
        done += 1;
      } catch (e) { left.push(file); }
      paint();
    }
  }

  if (lock) { try { await lock.release(); } catch (e) { /* already released */ } }
  if (left.length) {
    showOffline(`Not ready for offline yet. ${left.length} files still missing. Stay on Wi-Fi and leave Sprint Books open.`, done / total * 100, false);
    return;
  }
  showOffline('Saved on this phone. Sprint Books works offline now. Tap to close.', 100, true);
}

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const key = 'sw-reload-v2';
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
    location.reload();
  });
  navigator.serviceWorker.register('sw.js').then(reg => reg.update()).catch(() => {});
  saveOffline();
}

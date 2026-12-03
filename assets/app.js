/* この紗希 — ビルド不要の静的サイト。データは data/*.json、記事の保存は GitHub API 経由。 */
(function(){
'use strict';

/* ---------- 定数 ---------- */
const CATS = [
  { key:'snap',   label:'スナップ', desc:'その時々の好み・特技・考え。「いつ時点の話か」と一緒に記録しています。' },
  { key:'event',  label:'出来事',   desc:'ライブ・ミーグリ・出演・おでかけなど、あった出来事の記録です。' },
  { key:'word',   label:'言葉',     desc:'印象に残った言葉・名言。' },
  { key:'thing',  label:'物',       desc:'愛用品・好きな物・身につけていた物。' },
  { key:'column', label:'コラム',   desc:'いくつかの情報をまとめた読み物。' }
];
const CAT = Object.fromEntries(CATS.map(c => [c.key, c]));
const KINDS = ['ライブ', 'ミーグリ', '出演', 'おでかけ', '思い出', 'その他'];
const SORTS = [
  ['recent', '新着・更新順'], ['created', '投稿日が新しい順'], ['created-asc', '投稿日が古い順'],
  ['date', '日付が新しい順'], ['date-asc', '日付が古い順']
];
const FILES = { articles:'data/articles.json', profile:'data/profile.json', blog:'data/saki-blog.json', summaries:'data/saki-summaries.json', facts:'data/saki-profile.json', quotes:'data/quotes.json', places:'data/places.json', schedule:'data/schedule.json' };
const TALK_KINDS = ['テキスト', '画像', '動画', '音声'];
const LS = 'saki-note:';
const DEFAULT_REPO = { owner:'manbou463934', repo:'saki-note', branch:'main' };

/* ---------- 小道具 ---------- */
const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const pad = n => (n < 10 ? '0' : '') + n;
const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const nowIso = () => new Date().toISOString();
function lsGet(k, d){ try{ const v = localStorage.getItem(LS + k); return v == null ? d : JSON.parse(v); }catch(e){ return d; } }
function lsSet(k, v){ try{ localStorage.setItem(LS + k, JSON.stringify(v)); }catch(e){} }
function lsDel(k){ try{ localStorage.removeItem(LS + k); }catch(e){} }
function uid(){ const a = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for(let i = 0; i < 7; i++) s += a[Math.floor(Math.random() * a.length)]; return s; }
const splitTags = s => [...new Set(String(s || '').split(/[\s　,、#＃]+/).map(t => t.trim()).filter(Boolean))];

/** 'YYYY-MM-DD' / 'YYYY-MM' / 'YYYY-MM-DDTHH:MM' / ISO → 表示用 */
function jdate(s, opt){
  if(!s) return '';
  const m = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/.exec(s);
  if(!m) return s;
  const y = m[1], mo = m[2] ? +m[2] : null, d = m[3] ? +m[3] : null;
  const thisYear = String(new Date().getFullYear());
  if(opt === 'short' && y === thisYear && mo) return mo + '月' + (d ? d + '日' : '');
  return y + '年' + (mo ? mo + '月' : '') + (d ? d + '日' : '');
}
function artWhen(a){
  if(!a.date) return '';
  let s = jdate(a.date);
  if(a.dateEnd) s += '〜' + jdate(a.dateEnd);
  if(a.approx) s += '頃';
  return s;
}
let toastT = null;
function toast(msg){
  let t = $('.toast'); if(!t){ t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), 2200);
}

/* ---------- データ ---------- */
const DB = { articles:{ articles:[] }, profile:{ items:[] }, blog:{ posts:[] }, summaries:{ summaries:{} }, facts:{ sections:[] }, quotes:{ quotes:[] }, places:{ places:[] }, schedule:{ items:[] } };

/* 端末の中だけに保存する情報（トークメモ・ブログの既読とメモ）。前の版と同じ保存場所・形式なのでそのまま引き継がれる */
const LOCAL_KEY = 'saki-note';
const localBlank = () => ({ talks:[], read:{}, notes:{}, lastSeen:'' });
let local = localBlank(), canStore = true, prevSeen = '';
function localLoad(){
  try{ const v = localStorage.getItem(LOCAL_KEY); if(v) local = Object.assign(localBlank(), JSON.parse(v)); }catch(e){ canStore = false; }
  local.talks = (local.talks || []).map(t => Object.assign({ tags:[], kind:'テキスト', body:'', when:'' }, t));
}
function localSave(){ try{ localStorage.setItem(LOCAL_KEY, JSON.stringify(local)); }catch(e){ canStore = false; } }
const talks = () => [...local.talks].sort((a, b) => a.when < b.when ? 1 : -1);
const talkText = t => [t.body, t.kind, (t.tags || []).join(' ')].join(' ').toLowerCase();
const summaryOf = id => (DB.summaries.summaries || {})[id] || '';

async function loadFile(name){
  let remote = null;
  try{
    const r = await fetch(FILES[name] + '?t=' + Date.now(), { cache:'no-store' });
    if(r.ok) remote = await r.json();
  }catch(e){}
  // 管理画面で保存した直後は GitHub Pages の反映が遅れるので、端末に残した新しい方を使う
  const cached = lsGet('cache:' + name, null);
  if(cached && (!remote || (cached.updated || '') > (remote.updated || ''))) return cached;
  if(cached) lsDel('cache:' + name);
  return remote;
}
async function loadAll(){
  const [a, p, b, sm, f, qt, pl, sc] = await Promise.all([loadFile('articles'), loadFile('profile'), loadFile('blog'), loadFile('summaries'), loadFile('facts'), loadFile('quotes'), loadFile('places'), loadFile('schedule')]);
  if(qt) DB.quotes = Object.assign({ quotes:[] }, qt);
  if(pl) DB.places = Object.assign({ places:[] }, pl);
  if(sc) DB.schedule = Object.assign({ items:[] }, sc);
  if(sm) DB.summaries = Object.assign({ summaries:{} }, sm);
  if(f) DB.facts = Object.assign({ sections:[] }, f);
  if(a) DB.articles = Object.assign({ articles:[] }, a);
  if(p) DB.profile = Object.assign({ items:[] }, p);
  if(b) DB.blog = Object.assign({ posts:[] }, b);
  DB.blog.posts.sort((x, y) => x.date < y.date ? 1 : -1);
}
const arts = () => DB.articles.articles;
const blogs = () => DB.blog.posts;
const findArt = id => arts().find(a => a.id === id);
const findBlog = id => blogs().find(b => b.id === id);
const blogText = b => (b.title + ' ' + b.excerpt + ' ' + summaryOf(b.id) + ' ' + (local.notes[b.id] || '')).toLowerCase();


function tagCounts(list){
  const c = {};
  (list || arts()).forEach(a => (a.tags || []).forEach(t => c[t] = (c[t] || 0) + 1));
  return Object.entries(c).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja'));
}
function sortArts(list, key){
  const by = (f, dir) => (a, b) => { const x = f(a) || '', y = f(b) || ''; return x === y ? 0 : (x < y ? dir : -dir); };
  const L = [...list];
  switch(key){
    case 'created': return L.sort(by(a => a.created, 1));
    case 'created-asc': return L.sort(by(a => a.created, -1));
    case 'date': return L.sort(by(a => a.date, 1));
    case 'date-asc': return L.sort(by(a => a.date || '9999', -1));
    default: return L.sort(by(a => a.updated || a.created, 1));
  }
}
function related(a, n){
  const tags = new Set(a.tags || []);
  return arts().filter(x => x.id !== a.id)
    .map(x => ({ x, s:(x.tags || []).filter(t => tags.has(t)).length + (x.category === a.category ? 0.1 : 0) }))
    .filter(o => o.s >= 1).sort((p, q) => q.s - p.s).slice(0, n || 6).map(o => o.x);
}

/* ---------- ルーティング ---------- */
function parseHash(){
  const h = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = h.split('?');
  const parts = path.split('/').filter(Boolean);
  const q = {};
  new URLSearchParams(qs || '').forEach((v, k) => q[k] = v);
  return { parts, q };
}
function go(path, q){
  const s = q ? '?' + new URLSearchParams(Object.entries(q).filter(([, v]) => v !== '' && v != null)).toString() : '';
  location.hash = '#' + path + (s === '?' ? '' : s);
}
function setQuery(patch){
  const { parts, q } = parseHash();
  history.replaceState(null, '', '#/' + parts.join('/') + (() => {
    const o = Object.assign({}, q, patch);
    const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString();
    return s ? '?' + s : '';
  })());
}

const view = () => $('#view');
function render(){
  const { parts, q } = parseHash();
  const r = parts[0] || 'home';
  $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.r === (r === 'a' ? 'articles' : r)));
  const pages = { home:pageHome, articles:pageArticles, a:pageArticle, timeline:pageTimeline, blog:pageBlog, talk:pageTalk, profile:pageProfile, quotes:pageQuotes, anniv:pageAnniv, map:pageMap, schedule:pageSchedule, search:pageSearch, admin:pageAdmin };
  (pages[r] || pageHome)(parts, q);
  if(!render.keepScroll) window.scrollTo(0, 0);
  render.keepScroll = false;
}
window.addEventListener('hashchange', render);

/* ---------- 部品 ---------- */
function catBadge(c){ return '<span class="cat ' + esc(c) + '">' + esc((CAT[c] || CAT.column).label) + '</span>'; }
function artItem(a, opt){
  opt = opt || {};
  const upd = a.updated && a.updated.slice(0, 10) !== (a.created || '').slice(0, 10);
  return '<a class="item" href="#/a/' + esc(a.id) + '">' +
    '<div class="meta">' + catBadge(a.category) + (a.kind ? '<span class="kind">' + esc(a.kind) + '</span>' : '') +
    (a.pinned && opt.pin ? '<span class="pin">📌 ピン留め</span>' : '') +
    '<span>' + esc(artWhen(a)) + '</span>' +
    (opt.stamp ? '<span class="r">' + (upd ? '更新 ' : '投稿 ') + esc(jdate((a.updated || a.created || '').slice(0, 10), 'short')) + '</span>' : '') +
    '</div>' +
    '<h3>' + esc(a.title) + ((a.embeds || []).length ? ' <span class="has-emb" title="動画・投稿あり">▶︎</span>' : '') + '</h3>' +
    ((a.tags || []).length ? '<div class="tg">' + a.tags.map(t => '<span>#' + esc(t) + '</span>').join('') + '</div>' : '') +
    '</a>';
}
function blogThumb(b, cls){
  // 大きい写真（ホーム）は、写真が無い・読めないときは枠ごと消す
  const big = cls === 'fthumb';
  if(big && !b.thumb) return '';
  return '<a class="' + cls + '" href="' + esc(b.url) + '" target="_blank" rel="noopener" data-open tabindex="-1" aria-hidden="true">' +
    (b.thumb ? '<img src="' + esc(b.thumb) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="' + (big ? 'this.parentNode.remove()' : 'this.remove()') + '">' : '') + '</a>';
}
function blogActs(b){
  const read = !!local.read[b.id], note = local.notes[b.id] || '';
  return '<div class="bacts">' +
    '<button class="ib' + (read ? ' on' : '') + '" data-act="read" aria-pressed="' + read + '">' + (read ? '✓ 既読' : '○ 未読') + '</button>' +
    '<button class="ib" data-act="note">✎ ' + (note ? 'メモ' : 'メモ') + '</button>' +
    '<a class="ib" href="#/admin/new?blog=' + esc(b.id) + '">＋ 記事に</a></div>';
}
function blogItem(b, opt){
  opt = opt || {};
  const read = !!local.read[b.id], sum = summaryOf(b.id), note = local.notes[b.id] || '';
  const isNew = prevSeen && b.date > prevSeen && !read;
  return '<div class="item blog' + (read ? ' read' : '') + '" data-blog="' + esc(b.id) + '">' +
    blogThumb(b, 'bthumb') +
    '<div class="bx"><div class="meta">' + (isNew ? '<span class="newdot">NEW</span>' : '') + '<span>' + esc(jdate(b.date.slice(0, 10), 'short')) + ' ' + esc(b.date.slice(11, 16)) + '</span></div>' +
    '<a class="btitle" href="' + esc(b.url) + '" target="_blank" rel="noopener" data-open>' + esc(b.title) + '</a>' +
    (opt.noEx ? '' : '<p class="ex' + (sum ? ' sum' : '') + '">' + esc(sum || b.excerpt) + '</p>') +
    (note ? '<p class="mynote">✎ ' + esc(note) + '</p>' : '') +
    blogActs(b) +
    '</div></div>';
}
/** ホームの「最新のブログ」1件目：写真を大きく */
function blogFeature(b){
  const sum = summaryOf(b.id), note = local.notes[b.id] || '';
  const isNew = prevSeen && b.date > prevSeen && !local.read[b.id];
  return '<div class="item blog-feature" data-blog="' + esc(b.id) + '">' +
    blogThumb(b, 'fthumb') +
    '<div class="fbody"><div class="meta">' + (isNew ? '<span class="newdot">NEW</span>' : '') + '<span>' + esc(jdate(b.date.slice(0, 10))) + ' ' + esc(b.date.slice(11, 16)) + '</span></div>' +
    '<a class="btitle big" href="' + esc(b.url) + '" target="_blank" rel="noopener" data-open>' + esc(b.title) + '</a>' +
    '<p class="ex' + (sum ? ' sum' : '') + '">' + esc(sum || b.excerpt) + '</p>' +
    (note ? '<p class="mynote">✎ ' + esc(note) + '</p>' : '') +
    blogActs(b) + '</div></div>';
}
/** ブログ項目のボタン（既読・メモ）を有効にする。box の中身を描き直す redraw を渡す */
function wireBlogs(box, redraw){
  box.onclick = e => {
    const it = e.target.closest('[data-blog]'); if(!it) return;
    const id = it.dataset.blog;
    if(e.target.closest('[data-open]')){ local.read[id] = 1; localSave(); setTimeout(redraw, 300); return; }
    const act = e.target.closest('[data-act]'); if(!act) return;
    if(act.dataset.act === 'read'){ if(local.read[id]) delete local.read[id]; else local.read[id] = 1; localSave(); redraw(); }
    if(act.dataset.act === 'note'){
      const v = prompt('このブログのメモ（この端末にだけ保存されます）', local.notes[id] || '');
      if(v === null) return;
      if(v.trim()) local.notes[id] = v.trim(); else delete local.notes[id];
      localSave(); redraw();
    }
  };
}
function talkItem(t, opt){
  opt = opt || {};
  return '<div class="item talk" data-talk="' + esc(t.id) + '"><div class="meta"><span class="cat talkc">トーク</span><span class="kind">' + esc(t.kind) + '</span><span>' + esc(jdate(t.when.slice(0, 10))) + ' ' + esc(t.when.slice(11, 16)) + '</span></div>' +
    '<p class="talk-body">' + esc(t.body) + '</p>' +
    ((t.tags || []).length ? '<div class="tg">' + t.tags.map(x => '<span>#' + esc(x) + '</span>').join('') + '</div>' : '') +
    (opt.acts ? '<div class="blog-acts"><button class="mini" data-act="edit">編集</button><button class="mini" data-act="del">削除</button><a class="mini" href="#/admin/new?talk=' + encodeURIComponent(t.id) + '">記事にする</a></div>' : '') +
    '</div>';
}
function listOrEmpty(html, empty){ return html || '<p class="empty">' + esc(empty) + '</p>'; }

/* ---------- 線のアイコン ---------- */
const svgI = d => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
const ICON = {
  search: svgI('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  articles: svgI('<rect x="4.5" y="3.5" width="15" height="17" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>'),
  timeline: svgI('<path d="M6 4v16"/><circle cx="6" cy="7" r="1.6"/><circle cx="6" cy="17" r="1.6"/><path d="M10 7h9M10 12h7M10 17h9"/>'),
  blog: svgI('<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'),
  talk: svgI('<path d="M20 12a7.5 7.5 0 0 1-11 6.6L4 20l1.4-4.4A7.5 7.5 0 1 1 20 12z"/>'),
  profile: svgI('<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.2-3.7 4.1-5.5 7.5-5.5s6.3 1.8 7.5 5.5"/>'),
  music: svgI('<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>'),
  dream: svgI('<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>'),
  food: svgI('<path d="M7 3v8a2 2 0 0 0 4 0V3M9 11v10M17 3c-2 2-2.5 5-2 8h3v10"/>'),
  heart: svgI('<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>'),
  ng: svgI('<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>'),
  home: svgI('<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/>'),
  sparkle: svgI('<path d="M12 3c.8 4.6 2.4 6.2 7 7-4.6.8-6.2 2.4-7 7-.8-4.6-2.4-6.2-7-7 4.6-.8 6.2-2.4 7-7z"/>'),
  gift: svgI('<rect x="4" y="9" width="16" height="11" rx="1.5"/><path d="M3 9h18M12 9v11M12 9c-2-4-6-4-6-1.5S10 9 12 9zm0 0c2-4 6-4 6-1.5S14 9 12 9z"/>'),
  check: svgI('<circle cx="12" cy="12" r="8.5"/><path d="M8 12.5l2.7 2.7L16.5 9"/>'),
  calendar: svgI('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>'),
  quote: svgI('<path d="M10 7H6a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h2v3M20 7h-4a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h2v3"/>'),
  map: svgI('<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>'),
  tv: svgI('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M8 3l4 3 4-3M8 21h8"/>'),
  members: svgI('<circle cx="8.5" cy="9" r="3"/><circle cx="16" cy="9.5" r="2.5"/><path d="M3 19c.8-3 3-4.5 5.5-4.5S13.2 16 14 19M14.5 15c2.6-.4 5 .9 6 4"/>')
};
const FEATURES = [
  ['articles', '記事一覧', '#/articles'], ['timeline', '年表', '#/timeline'], ['tv', '出演情報', '#/schedule'], ['calendar', '記念日', '#/anniv'], ['quote', '名言集', '#/quotes'],
  ['map', '聖地マップ', '#/map'], ['blog', 'ブログ', '#/blog'], ['talk', 'トーク', '#/talk'], ['profile', 'プロフィール', '#/profile'], ['search', 'さがす', '#/search']
];

/* ---------- ホーム ---------- */
function pageHome(){
  const A = arts(), B = blogs();
  const prof = DB.profile;
  const since = prof.since;
  const days = since ? Math.floor((new Date(today()) - new Date(since)) / 86400000) + 1 : null;
  const md = today().slice(5);
  const onThisDay = A.filter(a => a.date && a.date.slice(5, 10) === md && a.date.slice(0, 4) < today().slice(0, 4));
  const blogThisDay = B.filter(b => b.date.slice(5, 10) === md && b.date.slice(0, 4) < today().slice(0, 4));
  const recent = sortArts(A, 'recent').slice(0, 5);
  const lastBlog = B[0];
  const lastDays = lastBlog ? Math.floor((new Date(today()) - new Date(lastBlog.date.slice(0, 10))) / 86400000) : null;

  view().innerHTML =
    '<section class="home-hero">' +
      '<img class="emblem" src="assets/penlight.svg" alt="">' +
      '<h1 class="logo-big">この紗希</h1>' +
      '<p class="yomi">このさき</p>' +
      '<p class="catch2">さきと、この先ずっと一緒に。</p>' +
      '<p class="desc">日向坂46 五期生・片山紗希さんの情報を、<br>出典つきで集めて整理するノートです</p>' +
      '<a class="search-bar" href="#/search">' + ICON.search + '<span>記事・ブログ・トークをさがす</span></a>' +
      '<div class="eg"><span>たとえば</span>' + tagCounts().slice(0, 4).map(([t]) => '<a class="chip" href="#/articles?tag=' + encodeURIComponent(t) + '">#' + esc(t) + '</a>').join('') + '</div>' +
      '<nav class="fgrid" aria-label="機能">' + FEATURES.map(f => '<a href="' + f[2] + '">' + ICON[f[0]] + '<span>' + f[1] + '</span></a>').join('') + '</nav>' +
      '<div class="stat-strip">' +
        '<span><small>最新のブログ</small><b>' + (lastDays == null ? '—' : lastDays <= 0 ? '今日' : lastDays + '日前') + '</b></span>' +
        '<span><small>記事</small><b>' + A.length + '</b></span>' +
        '<span><small>ブログ</small><b>' + B.length + '</b></span>' +
        '<span><small>トークメモ</small><b>' + local.talks.length + '</b></span>' +
      '</div>' +
    '</section>' +

    (todaysQuote() ? '<section><h2>今日の名言<a class="more" href="#/quotes">名言集 →</a></h2>' + quoteCard(todaysQuote()) + '</section>' : '') +
    '<section><h2>記念日<a class="more" href="#/anniv">記念日一覧 →</a></h2>' + annivHome() + '</section>' +
    schedHome() +
    '<section><h2>最新のブログ<a class="more" href="#/blog">ブログ一覧 →</a></h2><div class="list" id="hblogs"></div></section>' +

    ((onThisDay.length || blogThisDay.length) ?
      '<section><h2>今日は何の日</h2><div class="list">' +
        onThisDay.map(a => artItem(a)).join('') +
        blogThisDay.map(b => '<a class="item" href="' + esc(b.url) + '" target="_blank" rel="noopener"><div class="meta"><span class="kind">' +
          (+today().slice(0, 4) - +b.date.slice(0, 4)) + '年前の今日のブログ</span><span>' + esc(jdate(b.date.slice(0, 10))) + '</span></div><h3>' + esc(b.title) + '</h3></a>').join('') +
      '</div></section>' : '') +

    '<section><h2>最近の更新<a class="more" href="#/articles">記事一覧 →</a></h2><div class="list">' +
      listOrEmpty(recent.map(a => artItem(a)).join(''), 'まだ記事がありません。右上のペンのマークから書けます。') +
    '</div></section>' +

    '<section><h2>キーワード</h2><div class="chips">' +
      tagCounts().slice(0, 12).map(([t, n]) => '<a class="chip" href="#/articles?tag=' + encodeURIComponent(t) + '">#' + esc(t) + '<small>' + n + '</small></a>').join('') +
    '</div></section>' +
    '<section><h2>最近のトークメモ<a class="more" href="#/talk">トーク →</a></h2><div class="list">' +
      listOrEmpty(talks().slice(0, 3).map(t => talkItem(t)).join(''), 'まだトークメモがありません。「トーク」タブから記録できます。') +
    '</div></section>' +

    '<section><h2>ランダムに記事を見る<button class="more linkbtn" id="reroll" style="text-decoration:none">別の記事 ↻</button></h2><div class="list" id="random"></div></section>' +

    '<section><a class="item prof-link" href="#/profile"><span><b>' + esc(prof.name || '片山紗希') + 'のプロフィール</b><small>好きな曲・好きな食べ物・夢と目標など ' + factItems().length + '項目</small></span><span class="go">→</span></a></section>';

  const roll = () => {
    const pool = [...A].sort(() => Math.random() - .5).slice(0, 3);
    $('#random').innerHTML = listOrEmpty(pool.map(a => artItem(a)).join(''), '記事が増えるとここに出ます。');
  };
  $('#reroll').onclick = roll; roll();
  const hb = () => { $('#hblogs').innerHTML = B.length ? blogFeature(B[0]) + B.slice(1, 3).map(b => blogItem(b)).join('') : '<p class="empty">まだブログを取り込んでいません。</p>'; };
  hb(); wireBlogs($('#hblogs'), hb);
}

/* ---------- 記事一覧 ---------- */
function pageArticles(parts, q){
  const cat = q.cat || '', tag = q.tag || '', sort = q.sort || 'recent', kw = q.q || '';
  const inCat = arts().filter(a => !cat || a.category === cat);
  const tags = tagCounts(inCat);

  view().innerHTML =
    '<h1>記事一覧</h1><p class="page-count" id="cnt"></p>' +
    '<div class="hscroll seg2">' + [['', 'すべて']].concat(CATS.map(c => [c.key, c.label])).map(([k, l]) =>
      '<a href="#/articles?' + new URLSearchParams(Object.assign({}, k ? { cat:k } : {}, sort !== 'recent' ? { sort } : {})) + '" class="' + (k === cat ? 'on' : '') + '">' +
      (k ? '<i class="dot ' + k + '"></i>' : '') + l + '<small>' + (k ? arts().filter(a => a.category === k).length : arts().length) + '</small></a>').join('') + '</div>' +
    (cat ? '<p class="note" style="margin:-4px 0 10px">' + esc(CAT[cat].desc) + (cat === 'snap' ? '<br>※ 各項目はその時点での情報です。今は変わっているかもしれません。' : '') + '</p>' : '') +
    '<div class="filters"><input type="search" id="kw" placeholder="記事内を検索" value="' + esc(kw) + '">' +
    '<select id="sort" aria-label="並び順">' + SORTS.map(([k, l]) => '<option value="' + k + '"' + (k === sort ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></div>' +
    '<div class="tagbox" id="tagbox"><div class="chips">' +
      tags.map(([t, n]) => '<button class="chip' + (t === tag ? ' on' : '') + '" data-tag="' + esc(t) + '">#' + esc(t) + '<small>' + n + '</small></button>').join('') +
    '</div>' + (tags.length > 10 ? '<button class="linkbtn" id="moreTags">タグをすべて表示</button>' : '') + '</div>' +
    '<div class="list" id="alist"></div>';

  const draw = () => {
    const k = $('#kw').value.trim().toLowerCase();
    const t = parseHash().q.tag || '';
    let L = inCat.filter(a => (!t || (a.tags || []).includes(t)) && (!k || artText(a).includes(k)));
    L = sortArts(L, $('#sort').value);
    if($('#sort').value === 'recent') L.sort((x, y) => (y.pinned ? 1 : 0) - (x.pinned ? 1 : 0));
    $('#cnt').textContent = L.length + '件の記事' + (t ? '（#' + t + '）' : '');
    $('#alist').innerHTML = listOrEmpty(L.map(a => artItem(a, { pin:true })).join(''), arts().length ? '条件に合う記事はありません。' : 'まだ記事がありません。');
  };
  let tm = null;
  $('#kw').oninput = () => { clearTimeout(tm); tm = setTimeout(() => { setQuery({ q:$('#kw').value.trim() }); draw(); }, 150); };
  $('#sort').onchange = () => { setQuery({ sort:$('#sort').value === 'recent' ? '' : $('#sort').value }); draw(); };
  $$('#tagbox [data-tag]').forEach(b => b.onclick = () => {
    const cur = parseHash().q.tag || '';
    const nt = cur === b.dataset.tag ? '' : b.dataset.tag;
    setQuery({ tag:nt });
    $$('#tagbox [data-tag]').forEach(x => x.classList.toggle('on', x.dataset.tag === nt));
    draw();
  });
  if($('#moreTags')) $('#moreTags').onclick = e => { $('#tagbox').classList.toggle('open'); e.target.textContent = $('#tagbox').classList.contains('open') ? 'タグをたたむ' : 'タグをすべて表示'; };
  draw();
}
function artText(a){
  return [a.title, a.lead, a.body, (a.tags || []).join(' '), a.kind, (a.sources || []).map(s => s.title).join(' ')].join(' ').toLowerCase();
}

/* ---------- 記事ページ ---------- */
function renderBody(text){
  // 1行1段落。「・」「- 」で始まる行は箇条書き。[1] は出典への参照。
  const lines = String(text || '').split('\n');
  let html = '', inList = false;
  const inline = s => esc(s).replace(/\[(\d{1,2})\]/g, (m, n) => '<sup class="ref"><a data-ref="' + n + '" role="button" tabindex="0">[' + n + ']</a></sup>');
  lines.forEach(l => {
    const t = l.trim();
    const li = /^([・\-*]\s*)(.+)$/.exec(t);
    if(li){ if(!inList){ html += '<ul>'; inList = true; } html += '<li>' + inline(li[2]) + '</li>'; return; }
    if(inList){ html += '</ul>'; inList = false; }
    if(t) html += '<p>' + inline(t) + '</p>';
  });
  if(inList) html += '</ul>';
  return html;
}
function pageArticle(parts){
  const a = findArt(parts[1]);
  if(!a){ view().innerHTML = '<p class="empty">記事が見つかりません。</p><a class="btn ghost" href="#/articles">記事一覧へ</a>'; return; }
  const rel = related(a);
  view().innerHTML =
    '<article class="art">' +
      '<div class="meta">' + catBadge(a.category) + (a.kind ? '<span class="kind">' + esc(a.kind) + '</span>' : '') +
      (a.date ? '<span>· ' + esc(artWhen(a)) + (a.category === 'snap' ? ' 時点' : '') + '</span>' : '') + '</div>' +
      '<h1>' + esc(a.title) + '</h1>' +
      ((a.tags || []).length ? '<div class="tags-t">' + a.tags.map(t => '<a href="#/articles?tag=' + encodeURIComponent(t) + '">#' + esc(t) + '</a>').join('') + '</div>' : '') +
      (a.lead ? '<p class="lead-p">' + esc(a.lead) + '</p>' : '') +
      ((a.embeds || []).length ? '<div class="embeds">' + a.embeds.map(embedHtml).join('') + '</div>' : '') +
      '<div class="body">' + renderBody(a.body) + '</div>' +
      ((a.sources || []).length ? '<div class="sources"><h2>出典・参考</h2><ol class="srcs">' + a.sources.map((s, i) =>
        '<li id="src-' + (i + 1) + '"><span class="sn">[' + (i + 1) + ']</span><div><span class="st">' + esc(s.title || s.url) + '</span>' +
        (s.date ? '<span class="sd">（' + esc(jdate(s.date)) + '）</span>' : '') +
        (s.url ? '<a class="sl" href="' + esc(s.url) + '" target="_blank" rel="noopener">外部リンクへ ↗</a>' : '') + '</div></li>').join('') + '</ol></div>' : '') +
      '<div class="art-foot"><span>投稿 ' + esc(jdate((a.created || '').slice(0, 10))) +
        (a.updated && a.updated.slice(0, 10) !== (a.created || '').slice(0, 10) ? ' · 更新 ' + esc(jdate(a.updated.slice(0, 10))) : '') + '</span>' +
        '<span class="sp"></span><button class="btn ghost small" id="share">リンクをコピー</button>' +
        '<a class="btn ghost small" href="#/admin/edit/' + esc(a.id) + '">編集</a></div>' +
    '</article>' +
    (rel.length ? '<section><h2>関連する記事</h2><div class="list">' + rel.map(x => artItem(x)).join('') + '</div></section>' : '') +
    '<p style="margin-top:24px"><a href="#/articles" class="note">← 記事一覧に戻る</a></p>';

  activateEmbeds(view());
  $$('[data-ref]').forEach(r => {
    const jump = () => {
      const li = $('#src-' + r.dataset.ref); if(!li) return;
      li.scrollIntoView({ behavior:'smooth', block:'center' });
      li.classList.add('flash'); setTimeout(() => li.classList.remove('flash'), 1400);
    };
    r.onclick = jump; r.onkeydown = e => { if(e.key === 'Enter') jump(); };
  });
  $('#share').onclick = () => {
    const url = location.href;
    (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => toast('コピーしました'), () => prompt('このURLをコピーしてください', url));
  };
}

/* ---------- 埋め込み（X・YouTube・TikTok の公式の埋め込み） ---------- */
const PLATFORM = { x:'X', youtube:'YouTube', tiktok:'TikTok' };
function embedFallback(e){
  // 読み込めないとき・読み込み中に見える中身（投稿が消えても文章は残る）
  return '<div class="emb-fb"><div class="meta"><span class="cat column">' + esc(PLATFORM[e.type] || '') + '</span>' +
    '<span>' + esc(e.author) + (e.handle ? ' @' + esc(e.handle) : '') + '</span>' + (e.date ? '<span>' + esc(jdate(e.date)) + '</span>' : '') + '</div>' +
    (e.text ? '<p>' + esc(e.text) + '</p>' : '') +
    '<a class="mini" href="' + esc(e.url) + '" target="_blank" rel="noopener">' + esc(PLATFORM[e.type] || '') + ' で見る ↗</a></div>';
}
function embedHtml(e){
  if(e.type === 'youtube'){
    return '<div class="emb emb-yt' + (e.vertical ? ' vertical' : '') + '"><iframe src="https://www.youtube-nocookie.com/embed/' + encodeURIComponent(e.id) + '" title="YouTube" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>' +
      '<p class="emb-cap">' + (e.text ? esc(e.text) + ' · ' : '') + '<a href="' + esc(e.url) + '" target="_blank" rel="noopener">YouTube で見る ↗</a></p>';
  }
  if(e.type === 'tiktok'){
    return '<div class="emb emb-tt"><iframe src="https://www.tiktok.com/player/v1/' + encodeURIComponent(e.id) + '?description=1&music_info=1" title="TikTok" loading="lazy" allow="encrypted-media; fullscreen; picture-in-picture" allowfullscreen></iframe></div>' +
      '<p class="emb-cap">' + (e.author ? esc(e.author) + ' · ' : '') + '<a href="' + esc(e.url) + '" target="_blank" rel="noopener">TikTok で見る ↗</a></p>';
  }
  if(e.type === 'x'){
    // X の公式スクリプトが読み込めれば、この blockquote が投稿の表示（動画つき）に置き換わる
    return '<div class="emb emb-x"><blockquote class="twitter-tweet" data-lang="ja" data-dnt="true"' + (matchMedia('(prefers-color-scheme: dark)').matches ? ' data-theme="dark"' : '') + '>' +
      embedFallback(e) + '<a href="https://twitter.com/i/status/' + esc(e.id) + '"></a></blockquote></div>';
  }
  return '';
}
let xScript = null;
function activateEmbeds(root){
  if(!$('.twitter-tweet', root)) return;
  if(!xScript){
    xScript = new Promise((ok, ng) => {
      const sc = document.createElement('script');
      sc.src = 'https://platform.twitter.com/widgets.js'; sc.async = true; sc.charset = 'utf-8';
      sc.onload = ok; sc.onerror = ng; document.head.appendChild(sc);
    }).catch(() => { xScript = null; });
  }
  xScript.then(() => { if(window.twttr && twttr.widgets) twttr.widgets.load(root); });
}

/* ---------- 今日の名言・名言集 ---------- */
function dayIndex(){ const d = new Date(); return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(2025, 0, 1)) / 86400000); }
function todaysQuote(){
  const Q = DB.quotes.quotes || [];
  return Q.length ? Q[((dayIndex() % Q.length) + Q.length) % Q.length] : null;
}
function quoteCard(q, big){
  return '<figure class="quote' + (big ? ' big' : '') + '"><blockquote>' + esc(q.text) + '</blockquote>' +
    '<figcaption><a href="' + esc(q.url) + '" target="_blank" rel="noopener">公式ブログ「' + esc(q.title) + '」</a><span>' + esc(jdate(q.date)) + '</span></figcaption></figure>';
}
function pageQuotes(){
  const Q = [...(DB.quotes.quotes || [])].sort((a, b) => a.date < b.date ? -1 : 1);
  const t = todaysQuote();
  view().innerHTML = '<h1>名言集</h1><p class="lead">紗希ちゃんがブログに書いた、心に残る言葉を集めています。ホームの「今日の名言」は毎日入れ替わります。</p>' +
    '<p class="page-count">' + Q.length + '個の言葉</p>' +
    (t ? '<section><h2>今日の名言</h2>' + quoteCard(t, true) + '</section>' : '') +
    '<section><h2>すべての言葉（古い順）</h2><div class="list">' + listOrEmpty(Q.map(q => quoteCard(q)).join(''), 'まだ名言がありません。') + '</div></section>';
}

/* ---------- 記念日 ---------- */
function annivList(){
  const L = [];
  const bd = (DB.profile.items || []).find(it => /生年月日|誕生日/.test(it.label));
  if(bd && /^\d{4}-\d{2}-\d{2}$/.test(bd.value)) L.push({ date:bd.value, title:'誕生日', kind:'誕生日', href:'#/profile' });
  // 誕生日と同じ日の出来事（「19歳の誕生日」など）は誕生日と重なるので外す
  arts().filter(a => a.category === 'event' && /^\d{4}-\d{2}-\d{2}/.test(a.date || '') && !(bd && a.date.slice(5, 10) === bd.value.slice(5)))
    .forEach(a => L.push({ date:a.date.slice(0, 10), title:a.title, kind:a.kind || '出来事', href:'#/a/' + a.id, first:/初|お披露目|スタート|開始/.test(a.title) }));
  return L;
}
function daysUntil(md){
  // 次の「月-日」まで何日か（今日なら0）
  const now = new Date(); now.setHours(0, 0, 0, 0);
  let t = new Date(now.getFullYear() + '-' + md + 'T00:00:00');
  if(t < now) t = new Date((now.getFullYear() + 1) + '-' + md + 'T00:00:00');
  return Math.round((t - now) / 86400000);
}
/** 次に来るその日が何周年（誕生日なら何歳）か */
function nextYears(x){ const t = new Date(); t.setHours(0, 0, 0, 0); t.setDate(t.getDate() + daysUntil(x.date.slice(5))); return t.getFullYear() - +x.date.slice(0, 4); }
function daysSince(date){ const now = new Date(); now.setHours(0, 0, 0, 0); return Math.round((now - new Date(date + 'T00:00:00')) / 86400000); }
function annivHome(){
  const L = annivList();
  const bd = L.find(x => x.kind === '誕生日');
  const debut = arts().find(a => a.id === 'ev68373');
  const firstBlog = blogs().length ? blogs()[blogs().length - 1] : null;
  const tiles = [];
  if(bd){ const n = daysUntil(bd.date.slice(5)); tiles.push(['誕生日まで', n === 0 ? '今日！' : 'あと' + n + '日', '🎂']); }
  if(debut) tiles.push(['お披露目から', daysSince(debut.date) + 1 + '日目', '🌸']);
  if(firstBlog) tiles.push(['初ブログから', daysSince(firstBlog.date.slice(0, 10)) + 1 + '日目', '✏️']);
  const soon = L.filter(x => x.kind !== '誕生日').map(x => Object.assign({ n:daysUntil(x.date.slice(5)) }, x)).filter(x => x.n <= 30).sort((a, b) => a.n - b.n).slice(0, 3);
  return '<div class="anniv-tiles">' + tiles.map(t => '<div><small>' + t[0] + '</small><b>' + t[1] + '</b></div>').join('') + '</div>' +
    (soon.length ? '<div class="list" style="margin-top:8px">' + soon.map(x => '<a class="tl-mini ev-row anniv-row" href="' + x.href + '"><span class="d">' + (x.n === 0 ? '今日' : 'あと' + x.n + '日') + '</span><span class="tx"><em>' + nextYears(x) + '周年・' + esc(x.kind) + '</em><b>' + esc(x.title) + '</b></span></a>').join('') + '</div>' : '');
}
function pageAnniv(){
  const L = annivList().map(x => Object.assign({ n:daysUntil(x.date.slice(5)) }, x)).sort((a, b) => a.n - b.n);
  const byMonth = {};
  annivList().forEach(x => { const m = +x.date.slice(5, 7); (byMonth[m] = byMonth[m] || []).push(x); });
  view().innerHTML = '<h1>記念日</h1><p class="lead">誕生日と、年表の出来事の日を記念日として並べています。「初めて」の出来事には ★ が付きます。</p>' +
    '<p class="page-count">' + L.length + '個の記念日</p>' +
    '<section>' + annivHome() + '</section>' +
    '<section><h2>これからの記念日</h2><div class="list">' + L.slice(0, 8).map(annivRow).join('') + '</div></section>' +
    '<section><h2>月ごと</h2>' + Object.keys(byMonth).sort((a, b) => a - b).map(m =>
      '<div class="tl-month"><b>' + m + '月</b><i></i><span>' + byMonth[m].length + '件</span></div><div class="list">' +
      byMonth[m].sort((a, b) => a.date.slice(5) < b.date.slice(5) ? -1 : 1).map(x => annivRow(Object.assign({ n:daysUntil(x.date.slice(5)) }, x))).join('') + '</div>').join('') + '</section>';
}
function annivRow(x){
  const years = nextYears(x);
  return '<a class="item anniv-item" href="' + x.href + '"><div class="ad"><b>' + (+x.date.slice(5, 7)) + '/' + (+x.date.slice(8, 10)) + '</b><small>' + (x.n === 0 ? '今日' : 'あと' + x.n + '日') + '</small></div>' +
    '<div class="at"><span class="meta"><span class="cat event">' + esc(x.kind) + '</span>' + (x.first ? '<span class="star">★ 初めて</span>' : '') + '<span>' + esc(x.date.slice(0, 4)) + '年' + (years > 0 ? '・次で' + years + (x.kind === '誕生日' ? '歳' : '周年') : '') + '</span></span><h3>' + esc(x.title) + '</h3></div></a>';
}

/* ---------- 聖地マップ ---------- */
const PLACE_COLOR = { 'ライブ':'#d9822b', 'ミーグリ':'#e5577a', '出演':'#9a5cc6', 'おでかけ':'#2a86b8', 'ロケ':'#2f9e7a', '地元':'#c99a00' };
let leafletP = null;
function loadLeaflet(){
  if(window.L) return Promise.resolve();
  if(leafletP) return leafletP;
  leafletP = new Promise((ok, ng) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'; document.head.appendChild(css);
    const sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js'; sc.onload = ok; sc.onerror = ng; document.head.appendChild(sc);
  }).catch(e => { leafletP = null; throw e; });
  return leafletP;
}
function pageMap(){
  const P = DB.places.places || [];
  const kinds = [...new Set(P.map(p => p.kind))];
  view().innerHTML = '<h1>聖地マップ</h1><p class="lead">ブログに出てきた、紗希ちゃんが行った場所・立った場所です。ピンかリストを押すと詳しく見られます。</p>' +
    '<p class="page-count">' + P.length + 'か所</p>' +
    '<div class="map-legend">' + kinds.map(k => '<span><i style="background:' + (PLACE_COLOR[k] || '#6f8597') + '"></i>' + esc(k) + '</span>').join('') + '</div>' +
    '<div id="map" class="map"><p class="empty" style="padding:20px">地図を読み込み中…</p></div>' +
    '<div class="list" id="plist" style="margin-top:12px">' + P.map((p, i) =>
      '<div class="item place" data-i="' + i + '"><div class="meta"><span class="pin-dot" style="background:' + (PLACE_COLOR[p.kind] || '#6f8597') + '"></span><span class="kind-t">' + esc(p.kind) + '</span></div>' +
      '<h3>' + esc(p.name) + '</h3><p class="pnote">' + esc(p.note) + '</p>' +
      '<div class="psrc">' + p.sources.map(s => '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">📎 ' + esc(jdate(s.date)) + '「' + esc(s.title) + '」</a>').join('') + '</div></div>').join('') + '</div>';
  loadLeaflet().then(() => {
    if(!$('#map')) return;
    $('#map').innerHTML = '';
    const map = L.map('map', { scrollWheelZoom:false, attributionControl:true });
    // OpenStreetMap の公式タイル（キー不要。利用規約により出典表示と Referer の送信が必要）
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom:19, referrerPolicy:'strict-origin-when-cross-origin', className:'osm-tiles',
      attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    const markers = P.map(p => L.marker([p.lat, p.lng], { icon:L.divIcon({ className:'pin-icon', html:'<span style="background:' + (PLACE_COLOR[p.kind] || '#6f8597') + '"></span>', iconSize:[22, 22], iconAnchor:[11, 11] }) })
      .addTo(map).bindPopup('<b>' + esc(p.name) + '</b><br><small>' + esc(p.kind) + '</small><br>' + esc(p.note)));
    map.fitBounds(L.latLngBounds(P.map(p => [p.lat, p.lng])), { padding:[24, 24] });
    $('#plist').onclick = e => {
      const it = e.target.closest('.place'); if(!it || e.target.closest('a')) return;
      const i = +it.dataset.i;
      $('#map').scrollIntoView({ behavior:'smooth', block:'center' });
      map.flyTo([P[i].lat, P[i].lng], 12); markers[i].openPopup();
    };
  }, () => { if($('#map')) $('#map').innerHTML = '<p class="empty" style="padding:20px">地図を読み込めませんでした。下のリストから見られます。</p>'; });
}

/* ---------- 出演情報（公式スケジュールから） ---------- */
const KIND_COLOR = { 'テレビ':'#d9822b', 'ラジオ':'#9a5cc6', '雑誌':'#2f9e7a', '配信':'#2a86b8', 'WEB':'#2a86b8', 'WEB連載':'#2a86b8', 'ライブ':'#e5577a', 'イベント':'#e5577a', '誕生日':'#c99a00' };
const schedItems = () => (DB.schedule.items || []).filter(x => x.kind !== '誕生日');
function schedRow(x, opt){
  opt = opt || {};
  const n = daysSince(x.date);
  const when = n === 0 ? '今日' : n === -1 ? '明日' : n < 0 ? 'あと' + (-n) + '日' : '';
  return '<a class="item sched" href="' + esc(x.url) + '" target="_blank" rel="noopener">' +
    '<div class="sd2"><b>' + (+x.date.slice(5, 7)) + '/' + (+x.date.slice(8, 10)) + '</b><small>' + esc(['日', '月', '火', '水', '木', '金', '土'][new Date(x.date + 'T00:00:00').getDay()]) + '</small></div>' +
    '<div class="st2"><div class="meta"><span class="kind-c" style="color:' + (KIND_COLOR[x.kind] || 'var(--sub)') + '">' + esc(x.kind) + '</span>' +
    (x.time ? '<span>' + esc(x.time) + '</span>' : '') + (when ? '<span class="soon">' + when + '</span>' : '') +
    (opt.count > 1 ? '<span>ほか' + (opt.count - 1) + '回</span>' : '') + '</div>' +
    '<h3>' + esc(x.title) + '</h3></div></a>';
}
function pageSchedule(){
  const S = schedItems();
  const t = today();
  const up = S.filter(x => x.date >= t);
  const past = S.filter(x => x.date < t).reverse();
  // 過去分は、同じ月の同じ番組（毎週の配信など）を1行にまとめる
  const groups = [];
  past.forEach(x => {
    const ym = x.date.slice(0, 7);
    let g = groups[groups.length - 1];
    if(!g || g.ym !== ym){ g = { ym, rows:[], seen:{} }; groups.push(g); }
    if(g.seen[x.title]){ g.seen[x.title].count++; return; }
    const r = { x, count:1 }; g.seen[x.title] = r; g.rows.push(r);
  });
  view().innerHTML = '<h1>出演情報</h1><p class="lead">公式サイトのスケジュールから、紗希ちゃんがメンバーとして載っている予定を毎日取り込んでいます。押すと公式の詳細ページが開きます。</p>' +
    '<p class="page-count">これから ' + up.length + '件 ・ これまで ' + past.length + '件</p>' +
    '<section><h2>これからの出演</h2><div class="list">' + listOrEmpty(up.map(x => schedRow(x)).join(''), '今のところ、公式スケジュールに載っている予定はありません。') + '</div></section>' +
    '<section><h2>これまでの出演</h2>' + groups.map(g => '<div class="tl-month"><b>' + jdate(g.ym) + '</b><i></i><span>' + g.rows.reduce((n, r) => n + r.count, 0) + '件</span></div><div class="list">' +
      g.rows.map(r => schedRow(r.x, { count:r.count })).join('') + '</div>').join('') + '</section>' +
    '<p class="note">グループ全体での出演（歌番組など）は、公式スケジュールでメンバー個人に紐づいていないことがあり、ここに出ない場合があります。</p>';
}
function schedHome(){
  const up = schedItems().filter(x => x.date >= today()).slice(0, 3);
  return up.length ? '<section><h2>これからの出演<a class="more" href="#/schedule">出演情報 →</a></h2><div class="list">' + up.map(x => schedRow(x)).join('') + '</div></section>' : '';
}

/* ---------- 年表 ---------- */
const TL_TYPES = [['event', '出来事'], ['media', '出演情報'], ['blog', 'ブログ'], ['talk', 'トークメモ']];
function pageTimeline(parts, q){
  const kind = q.kind || '', year = q.year || '';
  const show = (q.show || 'event,blog').split(',').filter(Boolean);
  const ev = arts().filter(a => a.category === 'event' && a.date);
  const kc = {}; ev.forEach(a => { const k = a.kind || 'その他'; kc[k] = (kc[k] || 0) + 1; });

  // 並べるもの: {d:日付, type, html}
  let rows = [];
  if(show.includes('event')) ev.filter(a => !kind || (a.kind || 'その他') === kind).forEach(a => rows.push({ d:a.date, type:'event', a }));
  if(show.includes('blog') && !kind) blogs().forEach(b => rows.push({ d:b.date, type:'blog', b }));
  if(show.includes('talk') && !kind) local.talks.forEach(t => rows.push({ d:t.when, type:'talk', t }));
  if(show.includes('media') && !kind) schedItems().forEach(x => rows.push({ d:x.date, type:'media', x }));
  const allYears = [...new Set(rows.map(r => r.d.slice(0, 4)))].sort().reverse();
  if(year) rows = rows.filter(r => r.d.startsWith(year));
  // 同じ日なら 出来事 → ブログ → トーク の順
  const ord = { event:0, media:1, blog:2, talk:3 };
  rows.sort((x, y) => x.d.slice(0, 10) === y.d.slice(0, 10) ? ord[x.type] - ord[y.type] : (x.d < y.d ? 1 : -1));

  const link = patch => '#/timeline?' + new URLSearchParams(Object.entries(Object.assign({ kind, year, show:show.join(',') }, patch)).filter(([k, v]) => v && !(k === 'show' && v === 'event,blog')));
  const toggle = t => { const s = show.includes(t) ? show.filter(x => x !== t) : show.concat(t); return link({ show:s.join(',') || 'event' }); };

  let html = '<h1>年表</h1><p class="lead">出来事・ブログ・トークメモを、日付順に1本の線に並べています。</p><p class="page-count">出来事 ' + ev.length + '件 ・ ブログ ' + blogs().length + '件</p>' +
    '<div class="chips" style="margin-bottom:10px">' + TL_TYPES.map(([t, l]) => '<a class="chip' + (show.includes(t) ? ' on' : '') + '" href="' + toggle(t) + '">' + (show.includes(t) ? '✓ ' : '') + l + '</a>').join('') + '</div>' +
    '<div class="utabs">' + [['', 'すべて']].concat(allYears.map(y => [y, y + '年'])).map(([y, l]) => '<a href="' + link({ year:y }) + '" class="' + (y === year ? 'on' : '') + '">' + l + '</a>').join('') + '</div>' +
    (show.includes('event') ? '<div class="chips" style="margin-bottom:8px"><a class="chip' + (!kind ? ' on' : '') + '" href="' + link({ kind:'' }) + '">出来事すべて</a>' +
      KINDS.filter(k => kc[k]).map(k => '<a class="chip' + (k === kind ? ' on' : '') + '" href="' + link({ kind:k }) + '">' + esc(k) + '<small>' + kc[k] + '</small></a>').join('') + '</div>' +
      (kind ? '<p class="note">種類で絞り込んでいる間は、出来事だけを表示します。</p>' : '') : '');

  if(!rows.length) html += '<p class="empty">表示するものがありません。</p>';
  // 年 → 月 ごとにまとめる
  const groups = [];
  rows.forEach(r => {
    const ym = r.d.slice(0, 7);
    let g = groups[groups.length - 1];
    if(!g || g.ym !== ym){ g = { ym, rows:[] }; groups.push(g); }
    g.rows.push(r);
  });
  let cy = '';
  groups.forEach(g => {
    const y = g.ym.slice(0, 4), m = +g.ym.slice(5, 7);
    if(y !== cy){ html += '<div class="tl-year">' + y + '年</div>'; cy = y; }
    const nm = g.rows.filter(r => r.type === 'media').length, ne = g.rows.filter(r => r.type === 'event').length, nb = g.rows.filter(r => r.type === 'blog').length, nt = g.rows.filter(r => r.type === 'talk').length;
    html += '<div class="tl-month"><b>' + m + '月</b><i></i><span>' + [ne ? '出来事' + ne : '', nm ? '出演' + nm : '', nb ? 'ブログ' + nb : '', nt ? 'トーク' + nt : ''].filter(Boolean).join('・') + '</span></div><div class="tl">';
    g.rows.forEach(r => {
      if(r.type === 'event'){
        const a = r.a;
        html += '<a class="tl-mini ev-row" href="#/a/' + esc(a.id) + '"><span class="d">' + (+a.date.slice(5, 7)) + '/' + (a.date.slice(8, 10) ? +a.date.slice(8, 10) : '') + '</span>' +
          '<span class="tx"><em>' + esc(a.kind || '出来事') + (a.approx ? '・頃' : '') + (a.dateEnd ? '・〜' + esc(jdate(a.dateEnd, 'short')) : '') + '</em><b>' + esc(a.title) + '</b>' +
          ((a.tags || []).length ? '<small>' + a.tags.slice(0, 4).map(t => '#' + esc(t)).join(' ') + '</small>' : '') + '</span></a>';
      }
      else if(r.type === 'media'){
        const x = r.x;
        html += '<a class="tl-mini media-row" href="' + esc(x.url) + '" target="_blank" rel="noopener"><span class="d">' + (+x.date.slice(5, 7)) + '/' + (+x.date.slice(8, 10)) + '</span>' +
          '<span class="tx"><em style="color:' + (KIND_COLOR[x.kind] || 'var(--sub)') + '">' + esc(x.kind) + (x.time ? '・' + esc(x.time) : '') + '</em><b>' + esc(x.title) + '</b></span></a>';
      }
      else if(r.type === 'blog'){
        const b = r.b, sum = summaryOf(b.id);
        html += '<a class="tl-mini blog-row" href="' + esc(b.url) + '" target="_blank" rel="noopener"><span class="d">' + (+b.date.slice(5, 7)) + '/' + (+b.date.slice(8, 10)) + '</span>' +
          '<span class="tx"><b>' + esc(b.title) + '</b>' + (sum ? '<small>' + esc(sum) + '</small>' : '') + '</span></a>';
      }else{
        const t = r.t;
        html += '<a class="tl-mini talk-row" href="#/talk"><span class="d">' + (+t.when.slice(5, 7)) + '/' + (+t.when.slice(8, 10)) + '</span>' +
          '<span class="tx"><b>トーク（' + esc(t.kind) + '）</b><small>' + esc(t.body) + '</small></span></a>';
      }
    });
    html += '</div>';
  });
  view().innerHTML = html;
}

/* ---------- ブログ ---------- */
function pageBlog(parts, q){
  const B = blogs();
  const months = [...new Set(B.map(b => b.date.slice(0, 7)))];
  // 月ごとの件数（古い→新しい、直近18か月）
  const chartMonths = months.slice(0, 18).reverse();
  const counts = chartMonths.map(m => B.filter(b => b.date.startsWith(m)).length);
  const max = Math.max(1, ...counts);

  view().innerHTML =
    '<h1>ブログ</h1><p class="lead">3時間ごとに自動で取り込み、毎朝要約を追加しています。タイトルを押すと公式ブログが開きます。' +
      (DB.blog.updated ? '<br>最終取得：' + esc(jdate(DB.blog.updated.slice(0, 10))) + ' ' + esc(DB.blog.updated.slice(11, 16)) : '') + '</p>' +
    (B.length ? '<div class="card" style="margin-bottom:14px"><h2 style="font-size:13px;color:var(--sub)">月ごとの更新数</h2><div class="bars">' +
      counts.map((c, i) => '<div style="height:' + Math.max(2, Math.round(c / max * 80)) + 'px" title="' + chartMonths[i] + '：' + c + '件"></div>').join('') +
      '</div><div class="bars-x"><span>' + esc(jdate(chartMonths[0])) + '</span><span>' + esc(jdate(chartMonths[chartMonths.length - 1])) + '</span></div></div>' : '') +
    '<div class="filters"><input type="search" id="bq" placeholder="タイトル・冒頭文で検索" value="' + esc(q.q || '') + '">' +
    '<select id="bm" aria-label="月"><option value="">すべての月（' + B.length + '件）</option>' +
      months.map(m => '<option value="' + m + '"' + (m === q.m ? ' selected' : '') + '>' + esc(jdate(m)) + '（' + B.filter(b => b.date.startsWith(m)).length + '件）</option>').join('') + '</select>' +
    '<label class="check" style="flex:none;min-width:0"><input type="checkbox" id="bu">未読だけ（' + B.filter(b => !local.read[b.id]).length + '）</label></div>' +
    '<p class="count" id="bc"></p><div class="list" id="blist"></div><div style="text-align:center;margin-top:12px"><button class="btn ghost hidden" id="bmore">もっと見る</button></div>';

  let limit = 30;
  const draw = () => {
    const k = $('#bq').value.trim().toLowerCase(), m = $('#bm').value;
    const L = B.filter(b => (!m || b.date.startsWith(m)) && (!k || blogText(b).includes(k)) && (!$('#bu').checked || !local.read[b.id]));
    $('#bc').textContent = L.length + '件';
    $('#blist').innerHTML = listOrEmpty(L.slice(0, limit).map(b => blogItem(b)).join(''), B.length ? '条件に合うブログはありません。' : 'まだブログを取り込んでいません。GitHub の Actions で「片山紗希ブログ取得」を実行してください。');
    $('#bmore').classList.toggle('hidden', L.length <= limit);
  };
  let tm = null;
  $('#bq').oninput = () => { clearTimeout(tm); tm = setTimeout(() => { limit = 30; setQuery({ q:$('#bq').value.trim() }); draw(); }, 150); };
  $('#bm').onchange = () => { limit = 30; setQuery({ m:$('#bm').value }); draw(); };
  $('#bmore').onclick = () => { limit += 30; draw(); };
  $('#bu').onchange = () => { limit = 30; draw(); };
  wireBlogs($('#blist'), draw);
  draw();
}

/* ---------- トーク（端末の中だけに保存） ---------- */
function pageTalk(parts, q){
  const nowLocal = () => { const d = new Date(); return today() + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  let editing = null;
  view().innerHTML =
    '<h1>トーク</h1><p class="lead">メッセージアプリのトークを自分用にメモしておく場所です。メモは<b>この端末の中だけ</b>に保存され、GitHub やほかの人には送られません。</p>' +
    '<div class="card form" id="tf">' +
      '<div class="row"><div><label for="tw">日時</label><input type="datetime-local" id="tw"></div>' +
      '<div><label for="tkd">種類</label><select id="tkd">' + TALK_KINDS.map(k => '<option>' + k + '</option>').join('') + '</select></div></div>' +
      '<div><label for="tb">内容（要約や印象に残ったこと）</label><textarea id="tb" rows="4" placeholder="例：今日はダンスレッスン。新しい振りが難しかったらしい"></textarea></div>' +
      '<div><label for="ttg">タグ（スペース区切り）</label><input id="ttg" placeholder="例：レッスン 食べ物 予定"><div class="chips" id="tsug" style="margin-top:6px"></div></div>' +
      '<div class="row" style="flex:none"><button class="btn" id="tsave">記録する</button><button class="btn ghost hidden" id="tcancel">やめる</button></div>' +
    '</div>' +
    '<section><h2>トークの記録 <span class="note" id="tcount"></span></h2>' +
      '<div class="filters"><input type="search" id="tq" placeholder="メモを検索" value="' + esc(q.q || '') + '"></div>' +
      '<div class="tagbox"><div class="chips" id="ttags"></div></div>' +
      '<div class="list" id="tlist"></div></section>' +
    '<section><h2>バックアップ</h2><p class="note" style="margin:-4px 0 8px">トークメモ・ブログの既読とメモを、テキストで控えておけます。別の端末に移すときや、前の版の「控え」を取り込むときにも使えます。</p>' +
      '<div class="row" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost" id="bkShow">控えを表示</button><button class="btn ghost" id="bkOpen">控えから取り込む</button></div>' +
      '<textarea id="bkText" class="hidden" rows="5" style="margin-top:8px;font-size:12px;word-break:break-all" aria-label="バックアップ用テキスト"></textarea>' +
      '<div class="hidden" id="bkRow" style="margin-top:8px"><button class="btn" id="bkRestore">この内容を取り込む</button></div>' +
      '<p class="note" id="bkMsg"></p>' +
      (canStore ? '' : '<p class="status err">この環境ではメモが保存されません。ページを閉じると消えます。</p>') +
    '</section>';

  let tagFilter = q.tag || '';
  const resetForm = () => {
    editing = null;
    $('#tw').value = nowLocal(); $('#tkd').value = 'テキスト'; $('#tb').value = ''; $('#ttg').value = '';
    $('#tsave').textContent = '記録する'; $('#tcancel').classList.add('hidden');
  };
  const allTalkTags = () => {
    const c = {}; local.talks.forEach(t => (t.tags || []).forEach(x => c[x] = (c[x] || 0) + 1));
    return Object.entries(c).sort((a, b) => b[1] - a[1]);
  };
  const draw = () => {
    const k = $('#tq').value.trim().toLowerCase();
    const L = talks().filter(t => (!tagFilter || (t.tags || []).includes(tagFilter)) && (!k || talkText(t).includes(k)));
    $('#tcount').textContent = local.talks.length + '件';
    $('#tlist').innerHTML = listOrEmpty(L.map(t => talkItem(t, { acts:true })).join(''), local.talks.length ? '条件に合うメモはありません。' : 'まだメモがありません。');
    const tags = allTalkTags();
    $('#ttags').innerHTML = tags.map(([t, n]) => '<button class="chip' + (t === tagFilter ? ' on' : '') + '" data-tag="' + esc(t) + '">#' + esc(t) + '<small>' + n + '</small></button>').join('');
    const cur = splitTags($('#ttg').value);
    $('#tsug').innerHTML = tags.filter(([t]) => !cur.includes(t)).slice(0, 12).map(([t]) => '<button type="button" class="chip" data-t="' + esc(t) + '">#' + esc(t) + '</button>').join('');
  };
  $('#ttags').onclick = e => { const b = e.target.closest('[data-tag]'); if(!b) return; tagFilter = tagFilter === b.dataset.tag ? '' : b.dataset.tag; setQuery({ tag:tagFilter }); draw(); };
  $('#tsug').onclick = e => { const b = e.target.closest('[data-t]'); if(!b) return; $('#ttg').value = splitTags($('#ttg').value + ' ' + b.dataset.t).join(' '); draw(); };
  let tm = null;
  $('#tq').oninput = () => { clearTimeout(tm); tm = setTimeout(() => { setQuery({ q:$('#tq').value.trim() }); draw(); }, 150); };
  $('#tsave').onclick = () => {
    const body = $('#tb').value.trim();
    if(!body){ $('#tb').focus(); return; }
    const rec = { when:$('#tw').value || nowLocal(), kind:$('#tkd').value, body, tags:splitTags($('#ttg').value) };
    if(editing){ const t = local.talks.find(x => x.id === editing); if(t) Object.assign(t, rec); }
    else local.talks.push(Object.assign({ id:Date.now() + '-' + Math.random().toString(36).slice(2, 7) }, rec));
    localSave(); resetForm(); draw(); toast('記録しました');
  };
  $('#tcancel').onclick = () => { resetForm(); draw(); };
  $('#tlist').onclick = e => {
    const it = e.target.closest('[data-talk]'); const act = e.target.closest('[data-act]');
    if(!it || !act) return;
    const t = local.talks.find(x => x.id === it.dataset.talk); if(!t) return;
    if(act.dataset.act === 'edit'){
      editing = t.id;
      $('#tw').value = t.when; $('#tkd').value = t.kind; $('#tb').value = t.body; $('#ttg').value = (t.tags || []).join(' ');
      $('#tsave').textContent = '更新する'; $('#tcancel').classList.remove('hidden');
      $('#tf').scrollIntoView({ behavior:'smooth' }); $('#tb').focus();
    }
    if(act.dataset.act === 'del'){
      if(act.dataset.armed){ local.talks = local.talks.filter(x => x.id !== t.id); localSave(); draw(); return; }
      act.dataset.armed = '1'; act.textContent = 'もう一度で削除';
      setTimeout(() => { if(act.isConnected){ delete act.dataset.armed; act.textContent = '削除'; } }, 3000);
    }
  };

  // バックアップ
  $('#bkShow').onclick = () => {
    const t = $('#bkText'); t.classList.remove('hidden'); $('#bkRow').classList.add('hidden');
    t.readOnly = true; t.value = JSON.stringify(local); t.focus(); t.select();
    const done = ok => { $('#bkMsg').textContent = ok ? 'コピーしました。メモアプリなどに貼り付けて保存してください。' : '全選択しました。コピーして保存してください。'; };
    (navigator.clipboard ? navigator.clipboard.writeText(t.value) : Promise.reject()).then(() => done(true), () => done(false));
  };
  $('#bkOpen').onclick = () => {
    const t = $('#bkText'); t.classList.remove('hidden'); t.readOnly = false; t.value = ''; t.placeholder = 'ここに控えを貼り付け';
    $('#bkRow').classList.remove('hidden'); $('#bkMsg').textContent = ''; t.focus();
  };
  $('#bkRestore').onclick = () => {
    try{
      const o = JSON.parse($('#bkText').value.trim());
      if(!o || !Array.isArray(o.talks)) throw new Error('bad');
      // 今ある記録は消さずに足し合わせる（同じ記録は控えの内容で上書き）
      const byId = {}; local.talks.concat(o.talks).forEach(t => { if(t && t.id) byId[t.id] = Object.assign({ tags:[], kind:'テキスト', body:'', when:'' }, t); });
      const before = local.talks.length;
      local.talks = Object.values(byId);
      local.read = Object.assign({}, local.read, o.read || {});
      local.notes = Object.assign({}, local.notes, o.notes || {});
      Object.keys(o).forEach(k => { if(!(k in local)) local[k] = o[k]; });
      localSave();
      $('#bkText').classList.add('hidden'); $('#bkRow').classList.add('hidden');
      $('#bkMsg').textContent = '取り込みました（トークメモ ' + before + '件 → ' + local.talks.length + '件）。';
      draw();
    }catch(e){ $('#bkMsg').textContent = '読み込めませんでした。控えを最初から最後まで全部コピーして貼り付けてください。'; }
  };

  resetForm(); draw();
}

/* ---------- プロフィール ---------- */
function profileDl(items){
  if(!items.length) return '<p class="empty">プロフィールはまだありません。</p>';
  return '<dl class="prof">' + items.map(it => '<dt>' + esc(it.label) + '</dt><dd>' + esc(profValue(it)) + '</dd>').join('') + '</dl>';
}
function profValue(it){
  // 生年月日なら年齢も出す
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(it.value || '');
  if(m && /生年月日|誕生日/.test(it.label)){
    const t = today();
    let age = +t.slice(0, 4) - +m[1];
    if(t.slice(5) < m[2] + '-' + m[3]) age--;
    return jdate(it.value) + '（' + age + '歳）';
  }
  return it.value;
}
// プロフィールの見出し：データの見出し名 → 表示名・アイコン、グループ分け
const SEC_GROUPS = [
  { name:'人となり', items:[['基本', '基本', 'profile'], ['性格', '性格', 'heart'], ['苦手なこと', '苦手なこと', 'ng'], ['家族', '家族', 'home'], ['特技・これまで', '特技・経歴', 'sparkle']] },
  { name:'好きなもの', items:[['好きな食べ物', '食べ物', 'food'], ['好きなもの・趣味', '趣味・好きなもの', 'gift'], ['好きな曲・音楽', '音楽', 'music']] },
  { name:'夢と目標', items:[['夢・目標', 'これからの夢', 'dream'], ['叶った夢', '叶えた夢', 'check'], ['その時々の目標', '年・月ごとの目標', 'calendar']] },
  { name:'メンバー', items:[['メンバーとの関係', 'メンバーとの関係', 'members']] }
];
const SEC_META = {};
SEC_GROUPS.forEach(g => g.items.forEach(([t, label, icon]) => SEC_META[t] = { label, icon, group:g.name }));
const secLabel = t => (SEC_META[t] || {}).label || t;
const secIcon = t => ICON[(SEC_META[t] || {}).icon] || ICON.articles;
const PROF_KEYS = ['生年月日', '身長', '出身地', '血液型', '星座'];
function pageProfile(parts, q){
  q = q || {};
  const p = DB.profile;
  const get = k => (p.items || []).find(it => it.label === k);
  const nameIt = get('名前'), groupIt = get('所属');
  const tiles = PROF_KEYS.map(get).filter(Boolean);
  const rest = (p.items || []).filter(it => !['名前', '所属'].concat(PROF_KEYS).includes(it.label));
  const secs = DB.facts.sections || [];
  const nameParts = /^(.*?)（(.*?)）$/.exec(nameIt ? nameIt.value : '') || [null, p.name || '片山紗希', ''];

  view().innerHTML =
    '<section class="prof-hero">' +
      '<div class="ph-name"><div><h1>' + esc(nameParts[1]) + '</h1>' +
        (nameParts[2] ? '<p class="ph-kana">' + esc(nameParts[2]) + '</p>' : '') + '</div></div>' +
      (groupIt ? '<p class="ph-group">' + esc(groupIt.value) + '</p>' : '') +
      '<div class="ph-tiles">' + tiles.map(tileHtml).join('') + '</div>' +
      (rest.length ? '<dl class="prof" style="margin-top:12px">' + rest.map(it => '<dt>' + esc(it.label) + '</dt><dd>' + esc(profValue(it)) + '</dd>').join('') + '</dl>' : '') +
      ((p.links || []).length ? '<div class="ph-links">' + p.links.map(l => '<a class="chip" href="' + esc(l.url) + '" target="_blank" rel="noopener">' + esc(l.title) + ' ↗</a>').join('') + '</div>' : '') +
    '</section>' +

    (secs.length ?
      '<section><h2 class="big-h">紗希ちゃんのこと</h2>' +
        '<p class="note" style="margin:-4px 0 14px">公式ブログをもとにまとめています。読み違いがあるかもしれないので、気になるときは 📎 から元のブログで確かめてください。</p>' +
        profGroups(secs).map(g => '<div class="toc-g"><p class="toc-h">' + esc(g.name) + '</p><nav class="toc2">' +
          g.list.map(({ s, i }) => '<a href="#" data-go="' + i + '">' + secIcon(s.title) + '<span>' + esc(secLabel(s.title)) + '</span><small>' + s.items.length + '</small></a>').join('') +
        '</nav></div>').join('') +
        profGroups(secs).map(g => '<h3 class="grp-h">' + esc(g.name) + '</h3>' + g.list.map(({ s, i }) => sectionCard(s, i)).join('')).join('') +
      '</section>' : '') +

    '<section><h2>カテゴリ別の記事</h2><div class="chips">' + CATS.map(c => '<a class="chip" href="#/articles?cat=' + c.key + '">' + c.label + '<small>' + arts().filter(a => a.category === c.key).length + '</small></a>').join('') + '</div></section>' +
    '<p style="margin-top:20px"><a class="btn ghost small" href="#/admin/profile">プロフィールを編集</a></p>';

  $$('.toc2 [data-go]').forEach(a => a.onclick = e => {
    e.preventDefault();
    const el = $('#sec-' + a.dataset.go);
    window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 64, behavior:'smooth' });
  });
  wireFacts(view());
  if(q.sec){
    const i = (DB.facts.sections || []).findIndex(s => s.title === q.sec);
    const el = i >= 0 && $('#sec-' + i);
    if(el){
      const m = $('[data-more]', el); if(m) m.click();
      render.keepScroll = true;
      setTimeout(() => window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 64 }), 0);
    }
  }
}
function tileHtml(it){
  // 生年月日は「12月26日」を大きく、年と年齢を小さく
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(it.value || '');
  if(m && /生年月日|誕生日/.test(it.label)){
    const age = (/（(\d+)歳）/.exec(profValue(it)) || [])[1];
    return '<div class="ph-tile"><small>' + esc(it.label) + '</small><b>' + (+m[2]) + '月' + (+m[3]) + '日</b><small>' + m[1] + '年' + (age ? '・' + age + '歳' : '') + '</small></div>';
  }
  return '<div class="ph-tile"><small>' + esc(it.label) + '</small><b>' + esc(profValue(it)) + '</b></div>';
}
const SHOW_FIRST = 3;
/** 見出しをグループにまとめる（グループに無い見出しは「そのほか」へ） */
function profGroups(secs){
  const out = SEC_GROUPS.map(g => ({ name:g.name, list:[] }));
  const other = { name:'そのほか', list:[] };
  secs.forEach((s, i) => {
    const m = SEC_META[s.title];
    const g = m ? out.find(x => x.name === m.group) : other;
    g.list.push({ s, i });
  });
  // グループ内はSEC_GROUPSの順に並べる
  out.forEach((g, gi) => g.list.sort((a, b) => SEC_GROUPS[gi].items.findIndex(x => x[0] === a.s.title) - SEC_GROUPS[gi].items.findIndex(x => x[0] === b.s.title)));
  return out.concat(other).filter(g => g.list.length);
}
function sectionCard(s, i){
  const more = s.items.length - SHOW_FIRST;
  return '<div class="sec-card" id="sec-' + i + '"><h3>' + secIcon(s.title) + esc(secLabel(s.title)) + '<small>' + s.items.length + '件</small></h3>' +
    '<ul class="facts2">' + s.items.map((it, j) => factItem(it, j >= SHOW_FIRST)).join('') + '</ul>' +
    (more > 0 ? '<button class="more-btn" data-more>もっと見る（あと' + more + '件）</button>' : '') + '</div>';
}
/** 項目の文章を「見出し：中身」と、曲名などのタグに分ける */
function factBody(text){
  let label = '', body = text;
  const m = /^([^：「」]{1,24})：(.+)$/.exec(text);
  if(m){ label = m[1]; body = m[2]; }
  // 「／」で区切られたグループ（例：月の目標）は行に分ける
  const groups = body.split('／').map(g => g.trim()).filter(Boolean);
  const renderGroup = g => {
    // 「A・B・C」「A、B、C」形式の短い並びはタグにする
    const head = /^(.{1,12}?)(?:は| )(.+)$/.exec(g);
    const listOf = t => {
      const parts = t.replace(/[。]$/, '').split(/[、・]/).map(x => x.trim()).filter(Boolean);
      return parts.length >= 3 && parts.every(x => x.length <= 26 && !/[。]/.test(x)) ? parts : null;
    };
    let items = label ? listOf(g) : null;
    if(items) return '<div class="tags2">' + items.map(x => '<span>' + esc(x.replace(/[「」]/g, '')) + '</span>').join('') + '</div>';
    if(head && groups.length > 1){
      items = listOf(head[2]);
      if(items) return '<div class="grp"><b>' + esc(head[1]) + '</b><div class="tags2">' + items.map(x => '<span>' + esc(x) + '</span>').join('') + '</div></div>';
      return '<div class="grp"><b>' + esc(head[1]) + '</b><span>' + esc(head[2]) + '</span></div>';
    }
    return '<p>' + esc(g) + '</p>';
  };
  // 「〜」で囲まれた曲名が3つ以上並ぶときもタグにする（例：「A」「B」「C」）
  const quoted = body.match(/「[^」]+」/g) || [];
  if(label && groups.length === 1 && quoted.length >= 3 && body.replace(/「[^」]+」|[、・\s]|（[^）]*）/g, '').length <= 6){
    return '<b class="flabel">' + esc(label) + '</b><div class="tags2">' + quoted.map(x => '<span>' + esc(x.slice(1, -1)) + '</span>').join('') + '</div>';
  }
  return (label ? '<b class="flabel">' + esc(label) + '</b>' : '') + groups.map(renderGroup).join('');
}
function factItem(it, hidden){
  const srcs = (it.src || []).map(id => findBlog(id)).filter(Boolean).sort((a, b) => a.date < b.date ? -1 : 1);
  const links = srcs.map(b => '<a href="' + esc(b.url) + '" target="_blank" rel="noopener" title="' + esc(b.title) + '">' + esc(jdate(b.date.slice(0, 10))) + '</a>').join('');
  return '<li class="' + (hidden ? 'hidden' : '') + '"><div class="ftext">' + factBody(it.text) + '</div>' +
    (srcs.length === 1 ? '<div class="fsrc2 one">' + links + '</div>'
      : srcs.length ? '<button class="src-btn" data-src aria-expanded="false">出典 ' + srcs.length + '</button><div class="fsrc2 hidden">' + links + '</div>' : '') +
    '</li>';
}
function wireFacts(root){
  if(root._factsWired) return;  // 同じ要素に二重に付けない
  root._factsWired = true;
  root.addEventListener('click', e => {
    const s = e.target.closest('[data-src]');
    if(s){ const box = s.nextElementSibling; box.classList.toggle('hidden'); s.setAttribute('aria-expanded', !box.classList.contains('hidden')); return; }
    const m = e.target.closest('[data-more]');
    if(m){ $$('li.hidden', m.parentNode).forEach(li => li.classList.remove('hidden')); m.remove(); }
  });
}
function factItems(){ return (DB.facts.sections || []).flatMap(sec => sec.items.map(it => Object.assign({ section:sec.title }, it))); }
function factLi(it){ return factItem(it, false); }

/* ---------- 検索 ---------- */
function pageSearch(parts, q){
  view().innerHTML = '<h1>検索</h1><div class="filters"><input type="search" id="sq" placeholder="記事・ブログ・トークメモをまとめて検索" value="' + esc(q.q || '') + '" autofocus></div><div id="sres"></div>';
  const draw = () => {
    const k = $('#sq').value.trim().toLowerCase();
    if(!k){ $('#sres').innerHTML = '<p class="note">よく使われるタグ</p><div class="chips">' + tagCounts().slice(0, 20).map(([t, n]) => '<a class="chip" href="#/articles?tag=' + encodeURIComponent(t) + '">#' + esc(t) + '<small>' + n + '</small></a>').join('') + '</div>'; return; }
    const A = arts().filter(a => artText(a).includes(k));
    const B = blogs().filter(b => blogText(b).includes(k));
    const T = talks().filter(t => talkText(t).includes(k));
    const F = factItems().filter(f => f.text.toLowerCase().includes(k));
    $('#sres').innerHTML =
      '<section><h2>記事 <span class="note">' + A.length + '件</span></h2><div class="list">' + listOrEmpty(A.slice(0, 50).map(a => artItem(a)).join(''), '見つかりませんでした。') + '</div></section>' +
      (F.length ? '<section><h2>ブログから分かったこと <span class="note">' + F.length + '件</span></h2><div class="sec-card"><ul class="facts2">' + F.slice(0, 30).map(factLi).join('') + '</ul></div></section>' : '') +
      '<section><h2>ブログ <span class="note">' + B.length + '件（タイトル・要約・冒頭文から）</span></h2><div class="list" id="sblogs">' + listOrEmpty(B.slice(0, 50).map(b => blogItem(b)).join(''), '見つかりませんでした。') + '</div></section>' +
      '<section><h2>トークメモ <span class="note">' + T.length + '件</span></h2><div class="list">' + listOrEmpty(T.slice(0, 50).map(t => talkItem(t)).join(''), '見つかりませんでした。') + '</div></section>';
    if($('#sblogs')) wireBlogs($('#sblogs'), draw);
  };
  let tm = null;
  $('#sq').oninput = () => { clearTimeout(tm); tm = setTimeout(() => { setQuery({ q:$('#sq').value.trim() }); draw(); }, 200); };
  wireFacts($('#sres'));
  draw();
  $('#sq').focus();
}

/* ---------- GitHub への保存 ---------- */
const gh = () => Object.assign({}, DEFAULT_REPO, lsGet('gh', {}));
function b64encode(str){
  const bytes = new TextEncoder().encode(str);
  let bin = ''; for(let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64decode(b64){
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}
async function ghApi(path, opt){
  const c = gh();
  if(!c.token) throw new Error('GitHub のトークンが未設定です。管理画面の「保存の設定」から設定してください。');
  const headers = { 'Authorization':'Bearer ' + c.token, 'Accept':'application/vnd.github+json', 'X-GitHub-Api-Version':'2022-11-28' };
  if(opt && opt.body) headers['Content-Type'] = 'application/json';
  const r = await fetch('https://api.github.com/repos/' + c.owner + '/' + c.repo + path, Object.assign({}, opt || {}, { headers, cache:'no-store' }));
  if(!r.ok){
    let msg = ''; try{ msg = (await r.json()).message; }catch(e){}
    const err = new Error(r.status === 401 ? 'トークンが正しくないか、期限切れです。' : r.status === 403 ? 'このトークンには書き込み権限がありません（Contents: Read and write が必要です）。' : r.status === 404 ? 'リポジトリかファイルが見つかりません（トークンの対象リポジトリを確認してください）。' : 'GitHub エラー ' + r.status + ' ' + msg);
    err.status = r.status; throw err;
  }
  return r.json();
}
/** 最新のファイルを取ってきて mutate を当てて保存（ほかの更新と衝突したら1回だけやり直す） */
async function saveFile(name, mutate, message){
  const c = gh();
  for(let attempt = 0; attempt < 2; attempt++){
    let data, sha;
    try{
      const f = await ghApi('/contents/' + FILES[name] + '?ref=' + encodeURIComponent(c.branch));
      data = JSON.parse(b64decode(f.content)); sha = f.sha;
    }catch(e){
      if(e.status !== 404) throw e;
      data = name === 'articles' ? { articles:[] } : { items:[] };
    }
    mutate(data);
    data.updated = nowIso();
    const body = { message, content:b64encode(JSON.stringify(data, null, 1) + '\n'), branch:c.branch };
    if(sha) body.sha = sha;
    try{
      await ghApi('/contents/' + FILES[name], { method:'PUT', body:JSON.stringify(body) });
      lsSet('cache:' + name, data);
      DB[name] = Object.assign(DB[name], data);
      return data;
    }catch(e){
      if((e.status === 409 || e.status === 422) && attempt === 0) continue;
      throw e;
    }
  }
}

/* ---------- リンクから追加（X・TikTok・YouTube の公式の埋め込み用機能で中身を読む） ---------- */
function localDay(ms){ const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function localTime(ms){ const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
/** 貼られた文字の中から最初のURLを取り出し、種類を判定する */
function parseLink(text){
  const m = /https?:\/\/[^\s<>"'「」]+/.exec(String(text || ''));
  if(!m) return null;
  let url = m[0].replace(/[)\]、。]+$/, '');
  let u; try{ u = new URL(url); }catch(e){ return null; }
  const host = u.hostname.replace(/^(www|mobile|m)\./, '');
  if(/^(x|twitter)\.com$/.test(host)){
    const s = /^\/([^/]+)\/status(?:es)?\/(\d+)/.exec(u.pathname);
    if(s) return { type:'x', id:s[2], user:s[1], url:'https://x.com/' + s[1] + '/status/' + s[2] };
  }
  if(/(^|\.)tiktok\.com$/.test(host)){
    const v = /\/@([^/]+)\/(?:video|photo)\/(\d+)/.exec(u.pathname);
    if(v) return { type:'tiktok', id:v[2], user:v[1], url:'https://www.tiktok.com/@' + v[1] + '/video/' + v[2] };
    return { type:'tiktok', id:'', user:'', url:u.origin + u.pathname };   // 短縮リンク
  }
  if(/^(youtube\.com|youtu\.be)$/.test(host)){
    let id = host === 'youtu.be' ? u.pathname.slice(1) : (u.searchParams.get('v') || (/^\/(?:shorts|live|embed)\/([\w-]+)/.exec(u.pathname) || [])[1]);
    if(id) return { type:'youtube', id, vertical:/^\/shorts\//.test(u.pathname), url:'https://www.youtube.com/watch?v=' + id };
  }
  return { type:'web', url };
}
async function fetchJson(url){
  const r = await fetch(url, { cache:'no-store' });
  if(!r.ok) throw new Error('読み込めませんでした（' + r.status + '）');
  return r.json();
}
/** リンクから {platform, author, handle, text, title, thumb, date, time, url} を作る */
async function readLink(link){
  const out = { platform:'', author:'', handle:'', text:'', title:'', thumb:'', date:'', time:'', url:link.url };
  if(link.type === 'x'){
    out.platform = 'X';
    // 投稿番号には投稿日時が入っている
    if(link.id.length >= 15){ try{ const ms = Number((BigInt(link.id) >> 22n) + 1288834974657n); out.date = localDay(ms); out.time = localTime(ms); }catch(e){} }
    const j = await fetchJson('https://publish.twitter.com/oembed?omit_script=1&dnt=1&lang=ja&url=' + encodeURIComponent(link.url));
    out.author = j.author_name || '';
    out.handle = (j.author_url || '').split('/').pop() || link.user;
    const doc = new DOMParser().parseFromString(String(j.html || '').replace(/<br\s*\/?>/gi, '\n'), 'text/html');
    const p = doc.querySelector('blockquote p');
    if(!out.date){
      const dm = /(\d{4})年(\d{1,2})月(\d{1,2})日/.exec((doc.querySelector('blockquote > a:last-of-type') || {}).textContent || '');
      if(dm) out.date = dm[1] + '-' + pad(+dm[2]) + '-' + pad(+dm[3]);
    }
    if(p){
      $$('a', p).forEach(a => { if(/pic\.(twitter|x)\.com|^https?:\/\/t\.co\//.test(a.textContent)) a.remove(); });
      out.text = p.textContent.replace(/[ \t]+\n/g, '\n').trim();
    }
    if(j.url) out.url = j.url;
  }else if(link.type === 'tiktok'){
    out.platform = 'TikTok';
    if(link.id){ try{ const s = Number(BigInt(link.id) >> 32n); if(s > 1.4e9 && s < 2.5e9){ out.date = localDay(s * 1000); out.time = localTime(s * 1000); } }catch(e){} }
    const j = await fetchJson('https://www.tiktok.com/oembed?url=' + encodeURIComponent(link.url));
    if(j.code && j.message) throw new Error('TikTok から読めませんでした。短縮リンク（vt.tiktok.com など）の場合は、いったんブラウザで開いてから、アドレス欄のURLを貼ってください。');
    out.author = j.author_name || ''; out.handle = j.author_unique_id || link.user;
    out.text = (j.title || '').trim(); out.thumb = j.thumbnail_url || '';
    if(!link.id && j.embed_product_id){ out.url = 'https://www.tiktok.com/@' + (out.handle || 'tiktok') + '/video/' + j.embed_product_id;
      try{ const s = Number(BigInt(j.embed_product_id) >> 32n); out.date = localDay(s * 1000); out.time = localTime(s * 1000); }catch(e){} }
  }else if(link.type === 'youtube'){
    out.platform = 'YouTube';
    const j = await fetchJson('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(link.url));
    out.author = j.author_name || ''; out.title = j.title || ''; out.thumb = j.thumbnail_url || '';
  }else{
    out.platform = 'Web';
  }
  return out;
}
/** 読み込んだ投稿から記事に保存する埋め込み情報を作る（投稿が消えたとき用に文章も残す） */
function embedFrom(link, info){
  if(!link || !/^(x|tiktok|youtube)$/.test(link.type)) return null;
  let id = link.id;
  if(link.type === 'tiktok' && !id){ const m = /\/video\/(\d+)/.exec(info.url || ''); id = m ? m[1] : ''; }
  if(!id) return null;
  const e = { type:link.type, id, url:info.url || link.url, author:info.author || '', handle:info.handle || '', text:(info.text || info.title || '').slice(0, 500), date:info.date || '' };
  if(link.vertical) e.vertical = true;
  if(info.thumb) e.thumb = info.thumb;
  return e;
}
function importToDraft(info, link){
  const who = info.author ? info.author + (info.handle ? '（@' + info.handle + '）' : '') : (info.handle ? '@' + info.handle : '');
  const lines = (info.text || '').split('\n').map(l => l.trim()).filter(Boolean);
  return {
    category:'snap', kind:'', title:'', date:info.date, dateEnd:'', approx:false,
    tags:splitTags(info.platform === 'Web' ? '' : info.platform),
    lead:'',
    body: lines.length ? '「' + lines.join(' ') + '」と投稿[1]' : '[1]',
    sources:[{ title:[info.platform === 'Web' ? '' : info.platform, who].filter(Boolean).join(' ') + (info.title ? '「' + info.title + '」' : (who ? 'の投稿' : '')), date:info.date, url:info.url }],
    pinned:false, _preview:info,
    embeds:[embedFrom(link, info)].filter(Boolean)
  };
}
function linkBoxHtml(){
  return '<section><h2>リンクから追加</h2><div class="card form">' +
    '<p class="note" style="margin:0">X・TikTok・YouTube の投稿の「共有」→「リンクをコピー」で貼ると、文章・投稿者・日付を読み込んで記事を書き始められます。</p>' +
    '<div class="row"><input id="lk" placeholder="https://x.com/… / https://www.tiktok.com/… / https://youtu.be/…" inputmode="url" autocomplete="off">' +
    '<button class="btn" id="lkGo" style="flex:none">読み込む</button></div><div id="lkSt"></div></div></section>';
}
function wireLinkBox(){
  const st = (m, c) => { $('#lkSt').innerHTML = m ? '<div class="status ' + (c || '') + '">' + esc(m) + '</div>' : ''; };
  const go1 = async () => {
    const link = parseLink($('#lk').value);
    if(!link){ st('URLが見つかりません。投稿のリンクを貼ってください。', 'err'); return; }
    $('#lkGo').disabled = true; st('読み込み中…');
    try{
      const info = await readLink(link);
      lsSet('draft:new', importToDraft(info, link));
      go('/admin/new', { from:'link' });
    }catch(e){
      st((e.message || '読み込めませんでした。') + ' 消された投稿や、鍵付きのアカウントの投稿は読めません。', 'err');
      $('#lkGo').disabled = false;
    }
  };
  $('#lkGo').onclick = go1;
  $('#lk').onkeydown = e => { if(e.key === 'Enter') go1(); };
}

/* ---------- 管理画面 ---------- */
function pageAdmin(parts, q){
  const sub = parts[1] || '';
  if(sub === 'edit' || sub === 'new') return pageEditor(sub === 'edit' ? parts[2] : null, q);
  if(sub === 'profile') return pageProfileEditor();
  const c = gh();
  const list = sortArts(arts(), 'recent');
  view().innerHTML =
    '<h1>管理</h1><p class="lead">記事を書いたり直したりする画面です。保存すると GitHub に記録され、1〜2分でサイトに反映されます。</p>' +
    '<div class="row" style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="#/admin/new">＋ 新しい記事</a><a class="btn ghost" href="#/admin/profile">プロフィールを編集</a><a class="btn ghost" href="#/blog">ブログから記事にする</a></div>' +
    linkBoxHtml() +

    '<section><h2>保存の設定</h2><div class="card form">' +
      '<div id="ghState" class="status">' + (c.token ? '設定済み：' + esc(c.owner + '/' + c.repo) : 'まだ設定されていません。記事を保存するには GitHub のトークンが必要です。') + '</div>' +
      '<details class="help"' + (c.token ? '' : ' open') + '><summary>トークンの作り方（最初の1回だけ）</summary><ol>' +
        '<li>GitHub にログインして <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Fine-grained token の作成ページ</a> を開く</li>' +
        '<li>Token name は「saki-note」など。Expiration（期限）は好みで（長めでOK）</li>' +
        '<li>Repository access で「Only select repositories」→ <b>saki-note</b> を選ぶ</li>' +
        '<li>Permissions → Repository permissions → <b>Contents</b> を「Read and write」にする</li>' +
        '<li>「Generate token」を押して、表示された <code>github_pat_…</code> をコピーして下に貼る</li>' +
      '</ol><p>トークンはこの端末のブラウザの中だけに保存され、GitHub 以外には送られません。スマホとパソコンなど端末ごとに1回設定してください。</p></details>' +
      '<div><label for="tk">トークン</label><input type="password" id="tk" placeholder="github_pat_…" value="' + esc(c.token || '') + '" autocomplete="off"></div>' +
      '<div class="row"><div><label for="ow">ユーザー名</label><input id="ow" value="' + esc(c.owner) + '"></div><div><label for="rp">リポジトリ</label><input id="rp" value="' + esc(c.repo) + '"></div></div>' +
      '<div class="row" style="flex:none"><button class="btn" id="ghSave">保存して接続テスト</button>' + (c.token ? '<button class="btn danger" id="ghForget">この端末から消す</button>' : '') + '</div>' +
    '</div></section>' +

    '<section><h2>記事（' + list.length + '件）</h2><div class="list">' +
      listOrEmpty(list.map(a => '<a class="item" href="#/admin/edit/' + esc(a.id) + '"><div class="meta">' + catBadge(a.category) + '<span>' + esc(artWhen(a)) + '</span><span class="r">編集 →</span></div><h3>' + esc(a.title) + '</h3></a>').join(''), 'まだ記事がありません。') +
    '</div></section>';

  $('#ghSave').onclick = async () => {
    lsSet('gh', { token:$('#tk').value.trim(), owner:$('#ow').value.trim() || DEFAULT_REPO.owner, repo:$('#rp').value.trim() || DEFAULT_REPO.repo, branch:'main' });
    const st = $('#ghState'); st.className = 'status'; st.textContent = '確認中…';
    try{
      const r = await ghApi('');
      if(r.permissions && !r.permissions.push) throw new Error('読み取りはできますが、書き込み権限がありません。Contents を「Read and write」にしてください。');
      st.className = 'status ok'; st.textContent = 'つながりました：' + r.full_name + (r.private ? '（非公開リポジトリ）' : '');
    }catch(e){ st.className = 'status err'; st.textContent = e.message; }
  };
  if($('#ghForget')) $('#ghForget').onclick = () => { lsDel('gh'); toast('この端末からトークンを消しました'); render(); };
  wireLinkBox();
}

function pageEditor(id, q){
  const orig = id ? findArt(id) : null;
  if(id && !orig){ view().innerHTML = '<p class="empty">記事が見つかりません。</p>'; return; }
  const draftKey = 'draft:' + (id || 'new');
  let a = lsGet(draftKey, null);
  const hadDraft = !!a;
  if(!a){
    a = orig ? JSON.parse(JSON.stringify(orig)) : { category:'snap', kind:'', title:'', date:'', dateEnd:'', approx:false, tags:[], lead:'', body:'', sources:[], pinned:false };
    const b = q.blog && findBlog(q.blog);
    const tk = q.talk && local.talks.find(t => t.id === q.talk);
    if(!orig && tk){
      a.date = tk.when.slice(0, 10);
      a.tags = splitTags('トーク ' + (tk.tags || []).join(' '));
      a.body = tk.body.split('\n').filter(l => l.trim()).join('\n') + '[1]';
      a.sources = [{ title:'トーク（' + tk.kind + '）', date:tk.when.slice(0, 10), url:'' }];
    }
    if(!orig && b){
      a.date = b.date.slice(0, 10);
      a.tags = ['ブログ'];
      a.body = '[1]';
      a.sources = [{ title:'公式ブログ「' + b.title + '」', date:b.date.slice(0, 10), url:b.url }];
    }
  }
  if(!a.sources || !a.sources.length) a.sources = [{ title:'', date:'', url:'' }];

  view().innerHTML =
    '<h1>' + (orig ? '記事を編集' : '新しい記事') + '</h1>' +
    (a._preview ? previewHtml(a._preview) : '') +
    (hadDraft && !(q.from === 'link' && a._preview) ? '<p class="status" style="margin-bottom:12px">書きかけの下書きを復元しました。<button class="linkbtn" id="dropDraft">下書きを捨てる</button></p>' : '') +
    (q.from === 'link' && a._preview ? '<p class="status ok" style="margin-bottom:12px">読み込みました。本文は投稿をそのまま入れてあるので、要約に書きかえるとすっきりします。<button class="linkbtn" id="dropDraft">やめる</button></p>' : '') +
    '<div class="card form" id="ef">' +
      '<div class="row"><div><label for="fc">カテゴリ</label><select id="fc">' + CATS.map(c => '<option value="' + c.key + '"' + (c.key === a.category ? ' selected' : '') + '>' + c.label + '</option>').join('') + '</select></div>' +
      '<div id="kindBox"><label for="fk">出来事の種類</label><select id="fk"><option value="">—</option>' + KINDS.map(k => '<option' + (k === a.kind ? ' selected' : '') + '>' + k + '</option>').join('') + '</select></div></div>' +
      '<p class="note" id="catDesc" style="margin:-4px 0 0"></p>' +
      '<div><label for="ft">タイトル</label><input id="ft" value="' + esc(a.title) + '" placeholder="例：好きな食べ物 / ひなくり2026 兵庫公演"></div>' +
      '<div class="row"><div><label for="fd">日付（いつの話か）</label><input type="date" id="fd" value="' + esc((a.date || '').slice(0, 10)) + '"></div>' +
      '<div><label for="fe">終わりの日付（期間なら）</label><input type="date" id="fe" value="' + esc((a.dateEnd || '').slice(0, 10)) + '"></div></div>' +
      '<label class="check"><input type="checkbox" id="fa"' + (a.approx ? ' checked' : '') + '>日付はだいたい（「頃」を付ける）</label>' +
      '<div><label for="fg">タグ（スペース区切り）</label><input id="fg" value="' + esc((a.tags || []).join(' ')) + '" placeholder="例：食べ物 ブログ 五期生">' +
        '<div class="chips" id="tagSug" style="margin-top:6px"></div></div>' +
      '<div><label for="fl">ひとこと要約（任意）</label><input id="fl" value="' + esc(a.lead || '') + '" placeholder="例：片山紗希の好きな食べ物についてまとめる。"></div>' +
      '<div><label for="fb">本文</label><textarea id="fb" rows="7" placeholder="1行に1つずつ書きます。&#10;・で始めると箇条書き。文末に [1] と書くと下の出典1番につながります。&#10;例：明石焼きが美味しかったと書いていた[1]">' + esc(a.body || '') + '</textarea></div>' +
      '<div><label>出典・参考（上から [1] [2] …）</label><div id="srcs"></div><button class="btn ghost small" id="addSrc" type="button">＋ 出典を追加</button></div>' +
      '<div><label>記事に表示する投稿・動画（X・YouTube・TikTok）</label><div id="embs"></div>' +
        '<div class="row"><input id="embIn" placeholder="投稿・動画のリンクを貼る" inputmode="url" autocomplete="off"><button class="btn ghost small" id="embAdd" type="button" style="flex:none">＋ 追加</button></div>' +
        '<div id="embSt"></div></div>' +
      '<label class="check"><input type="checkbox" id="fp"' + (a.pinned ? ' checked' : '') + '>記事一覧の上にピン留めする</label>' +
      '<div id="est"></div>' +
      '<div class="row" style="flex:none"><button class="btn" id="save">保存する</button><a class="btn ghost" href="' + (orig ? '#/a/' + esc(orig.id) : '#/admin') + '">やめる</a>' +
        (orig ? '<button class="btn danger" id="del" type="button">削除</button>' : '') + '</div>' +
    '</div>' +
    '<p class="note" style="margin-top:10px">トーク（メッセージアプリ）など有料コンテンツの内容は、本文を丸写しせず要約にとどめるのがおすすめです。</p>';

  const srcRow = (s, i) => '<div class="src-row" data-i="' + i + '"><input class="t" placeholder="出典名（例：公式ブログ「〜」/ トーク / 雑誌名）" value="' + esc(s.title) + '">' +
    '<input class="d" type="date" value="' + esc((s.date || '').slice(0, 10)) + '" aria-label="出典の日付">' +
    '<button class="btn ghost small x" type="button" aria-label="この出典を消す">×</button>' +
    '<input class="url" placeholder="URL（任意）" value="' + esc(s.url || '') + '"></div>';
  const drawSrcs = () => { $('#srcs').innerHTML = a.sources.map(srcRow).join(''); };
  a.embeds = a.embeds || [];
  const drawEmbs = () => {
    $('#embs').innerHTML = a.embeds.map((e, i) => '<div class="emb-row" data-i="' + i + '"><span class="cat column">' + esc(PLATFORM[e.type]) + '</span>' +
      '<span class="t">' + esc(e.text || e.author || e.url) + '</span><button class="btn ghost small x" type="button" aria-label="この埋め込みを外す">×</button></div>').join('');
  };
  const collect = () => {
    a.category = $('#fc').value; a.kind = a.category === 'event' ? $('#fk').value : '';
    a.title = $('#ft').value.trim(); a.date = $('#fd').value; a.dateEnd = $('#fe').value; a.approx = $('#fa').checked;
    a.tags = splitTags($('#fg').value); a.lead = $('#fl').value.trim(); a.body = $('#fb').value.replace(/\s+$/, ''); a.pinned = $('#fp').checked;
    a.sources = $$('#srcs .src-row').map(r => ({ title:$('.t', r).value.trim(), date:$('.d', r).value, url:$('.url', r).value.trim() }));
    return a;
  };
  const syncKind = () => {
    $('#kindBox').classList.toggle('hidden', $('#fc').value !== 'event');
    $('#catDesc').textContent = CAT[$('#fc').value].desc;
  };
  const sug = () => {
    const cur = splitTags($('#fg').value);
    $('#tagSug').innerHTML = tagCounts().filter(([t]) => !cur.includes(t)).slice(0, 14).map(([t]) => '<button type="button" class="chip" data-t="' + esc(t) + '">#' + esc(t) + '</button>').join('');
    $$('#tagSug [data-t]').forEach(b => b.onclick = () => { $('#fg').value = splitTags($('#fg').value + ' ' + b.dataset.t).join(' '); sug(); saveDraft(); });
  };
  let dt = null;
  const saveDraft = () => { clearTimeout(dt); dt = setTimeout(() => { if($('#ef')) lsSet(draftKey, collect()); }, 400); };

  drawSrcs(); drawEmbs(); syncKind(); sug();
  $('#embs').onclick = e => { const x = e.target.closest('.x'); if(!x) return; a.embeds.splice(+x.parentNode.dataset.i, 1); drawEmbs(); saveDraft(); };
  $('#embAdd').onclick = async () => {
    const link = parseLink($('#embIn').value);
    const st = (m, c) => { $('#embSt').innerHTML = m ? '<div class="status ' + (c || '') + '">' + esc(m) + '</div>' : ''; };
    if(!link || !/^(x|tiktok|youtube)$/.test(link.type)){ st('X・YouTube・TikTok の投稿のリンクを貼ってください。', 'err'); return; }
    $('#embAdd').disabled = true; st('読み込み中…');
    let info = { url:link.url, author:'', handle:link.user || '', text:'', date:'' };
    try{ info = await readLink(link); }catch(err){ /* 読めなくても埋め込みは作れる（IDがあれば） */ }
    const e = embedFrom(link, info);
    $('#embAdd').disabled = false;
    if(!e){ st('このリンクは埋め込めませんでした。短縮リンクなら、ブラウザで開いてからアドレス欄のURLを貼ってください。', 'err'); return; }
    a.embeds.push(e); $('#embIn').value = ''; st(''); drawEmbs(); saveDraft();
  };
  $('#fc').onchange = () => { syncKind(); saveDraft(); };
  $('#ef').addEventListener('input', saveDraft);
  $('#fg').addEventListener('input', () => { clearTimeout(sug.t); sug.t = setTimeout(sug, 300); });
  $('#addSrc').onclick = () => { collect(); a.sources.push({ title:'', date:'', url:'' }); drawSrcs(); };
  $('#srcs').onclick = e => {
    const x = e.target.closest('.x'); if(!x) return;
    collect(); a.sources.splice(+x.parentNode.dataset.i, 1); if(!a.sources.length) a.sources.push({ title:'', date:'', url:'' }); drawSrcs(); saveDraft();
  };
  if($('#dropDraft')) $('#dropDraft').onclick = () => { lsDel(draftKey); render(); };

  const status = (msg, cls) => { $('#est').innerHTML = msg ? '<div class="status ' + (cls || '') + '">' + esc(msg) + '</div>' : ''; };
  $('#save').onclick = async () => {
    collect();
    if(!a.title){ status('タイトルを入れてください。', 'err'); $('#ft').focus(); return; }
    const rec = {
      id: orig ? orig.id : uid(), category:a.category, kind:a.kind || undefined, title:a.title,
      date:a.date || undefined, dateEnd:a.dateEnd || undefined, approx:a.approx || undefined,
      tags:a.tags, lead:a.lead || undefined, body:a.body,
      sources:a.sources.filter(s => s.title || s.url).map(s => ({ title:s.title || s.url, date:s.date || undefined, url:s.url || undefined })),
      pinned:a.pinned || undefined,
      embeds:(a.embeds || []).length ? a.embeds : undefined,
      created: orig ? orig.created : nowIso(), updated: nowIso()
    };
    clearTimeout(dt);
    $('#save').disabled = true; status('保存中…');
    try{
      await saveFile('articles', d => {
        d.articles = d.articles || [];
        const i = d.articles.findIndex(x => x.id === rec.id);
        if(i >= 0) d.articles[i] = rec; else d.articles.push(rec);
      }, (orig ? '記事を更新: ' : '記事を追加: ') + rec.title);
      lsDel(draftKey);
      toast('保存しました');
      go('/a/' + rec.id);
    }catch(e){ status(e.message + '（書いた内容はこの端末に下書きとして残っています）', 'err'); $('#save').disabled = false; }
  };
  if($('#del')){
    let armed = null;
    $('#del').onclick = async () => {
      if(!armed){ $('#del').textContent = 'もう一度押すと削除'; armed = setTimeout(() => { armed = null; $('#del').textContent = '削除'; }, 4000); return; }
      clearTimeout(armed);
      $('#del').disabled = true; status('削除中…');
      try{
        await saveFile('articles', d => { d.articles = (d.articles || []).filter(x => x.id !== orig.id); }, '記事を削除: ' + orig.title);
        lsDel(draftKey); toast('削除しました'); go('/articles');
      }catch(e){ status(e.message, 'err'); $('#del').disabled = false; }
    };
  }
}

function previewHtml(info){
  const text = info.text || info.title || '';
  return '<div class="card preview" style="margin-bottom:12px"><div class="meta"><span class="cat column">' + esc(info.platform) + '</span>' +
    '<span>' + esc(info.author) + (info.handle ? ' @' + esc(info.handle) : '') + '</span>' +
    (info.date ? '<span>' + esc(jdate(info.date)) + ' ' + esc(info.time || '') + '</span>' : '') + '</div>' +
    '<div class="pv">' + (info.thumb ? '<img src="' + esc(info.thumb) + '" alt="" referrerpolicy="no-referrer" onerror="this.remove()">' : '') +
    '<p>' + (text ? esc(text) : '<span class="note">文章は読み込めませんでした。開いて確認してください。</span>') + '</p></div>' +
    '<a class="mini" href="' + esc(info.url) + '" target="_blank" rel="noopener">元の投稿を開く ↗</a></div>';
}
function pageProfileEditor(){
  const p = DB.profile;
  const lines = (p.items || []).map(it => it.label + '：' + it.value).join('\n');
  const links = (p.links || []).map(l => l.title + '：' + l.url).join('\n');
  view().innerHTML = '<h1>プロフィールを編集</h1><div class="card form">' +
    '<div><label for="pn">名前</label><input id="pn" value="' + esc(p.name || '') + '"></div>' +
    '<div><label for="pt">ひとこと（ホームの説明文）</label><input id="pt" value="' + esc(p.tagline || '') + '"></div>' +
    '<div><label for="ps">ノート開始日（ホームの「◯日目」に使います。空欄なら出しません）</label><input type="date" id="ps" value="' + esc(p.since || '') + '"></div>' +
    '<div><label for="pi">項目（1行に「項目：内容」。生年月日は 2006-12-26 の形で書くと年齢も出ます）</label><textarea id="pi" rows="10">' + esc(lines) + '</textarea></div>' +
    '<div><label for="pl">リンク（1行に「名前：URL」）</label><textarea id="pl" rows="4">' + esc(links) + '</textarea></div>' +
    '<div><label for="pnote">補足（任意）</label><input id="pnote" value="' + esc(p.note || '') + '"></div>' +
    '<div id="pst"></div><div class="row" style="flex:none"><button class="btn" id="psave">保存する</button><a class="btn ghost" href="#/profile">やめる</a></div></div>';
  const parse = (t, a, b) => t.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const i = l.search(/[：:]/); return i < 0 ? null : { [a]:l.slice(0, i).trim(), [b]:l.slice(i + 1).trim() };
  }).filter(Boolean);
  $('#psave').onclick = async () => {
    const np = {
      name:$('#pn').value.trim(), tagline:$('#pt').value.trim(), since:$('#ps').value || undefined, note:$('#pnote').value.trim() || undefined,
      items:parse($('#pi').value, 'label', 'value')
    };
    // 「名前：https://…」の https: のコロンで切れないように
    np.links = $('#pl').value.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
      const m = /^(.*?)[：:]\s*(https?:\/\/\S+)$/.exec(l); return m ? { title:m[1].trim(), url:m[2] } : null;
    }).filter(Boolean);
    $('#psave').disabled = true; $('#pst').innerHTML = '<div class="status">保存中…</div>';
    try{
      await saveFile('profile', d => { Object.keys(d).forEach(k => { if(k !== 'updated') delete d[k]; }); Object.assign(d, np); }, 'プロフィールを更新');
      toast('保存しました'); go('/profile');
    }catch(e){ $('#pst').innerHTML = '<div class="status err">' + esc(e.message) + '</div>'; $('#psave').disabled = false; }
  };
}

/* ---------- 起動 ---------- */
localLoad();
prevSeen = local.lastSeen || '';
loadAll().then(() => {
  if(blogs()[0] && blogs()[0].date !== local.lastSeen){ local.lastSeen = blogs()[0].date; localSave(); }
  render();
}, () => { view().innerHTML = '<p class="empty">データを読み込めませんでした。GitHub Pages などのサーバー上で開いてください。</p>'; });
})();

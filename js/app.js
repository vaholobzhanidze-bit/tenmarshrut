/* ТеньМаршрут — интерфейс: карта на canvas, выбор маршрута, советы */
(function () {
  'use strict';
  const $ = id => document.getElementById(id), W = new Ten.World(window.SOCHI);
  const C = { shade: '#17286B', clay: '#D9512C', clayD: '#B23C1B', sun: '#FFC23C', plaster: '#F8DCCB', plaster2: '#FCEEE5', sea: '#9CCFD0', wood: '#C9DDB9' };
  const PLACES = [['Парк «Ривьера», дача Хлудова', 11, 2167], ['Дельфинарий', 66, 2190], ['Музей истории Сочи', 722, 2189], ['Вечный огонь', 1289, 1951], ['ТЦ «Атриум»', 765, 1950], ['Комсомольский сквер', 215, 1698], ['Морской порт', 323, 1139], ['Собор Михаила Архангела', 630, 995], ['Пляж «Маяк»', 500, 746], ['Площадь искусств', 1043, 723], ['Художественный музей', 1124, 639], ['Музей Н. Островского', 1503, 719], ['Гостиница «Жемчужина»', 1359, 40]];
  // средняя ощущаемая температура в июле и августе 2022–2026, Сочи, по часам (Open-Meteo, см. notebook)
  const FEEL = [25, 24.5, 24, 23.7, 23.2, 22.8, 23.2, 25.7, 27.8, 28.8, 29.7, 30.6, 31.1, 31.4, 31.3, 30.8, 30.1, 29.5, 29, 28.4, 27.6, 27.1, 26.5, 25.7];
  const MODES = {
    walk: { a: 3, every: 12, noSteps: false, kinds: { cafe: 2, bench: 1.6, drinking_water: 4, museum: 2, fountain: 2 } },
    kids: { a: 3, every: 8, noSteps: true, kinds: { cafe: 2.4, bench: 2, drinking_water: 4, toilets: 3, fountain: 2.5 } },
    skin: { a: 9, every: 12, noSteps: false, kinds: { cafe: 3, museum: 3, drinking_water: 3, pharmacy: 2, bench: 1 } }
  };
  const KIND = { cafe: 'Кафе', bench: 'Скамейка в тени', drinking_water: 'Питьевая вода', museum: 'Музей', fountain: 'Фонтан', toilets: 'Туалет', pharmacy: 'Аптека' };
  const fmt = h => Math.floor(h) + ':' + String(Math.round(h % 1 * 60)).padStart(2, '0');
  const mins = n => { n = Math.round(n); const a = n % 10, b = n % 100; return n + ' ' + (a === 1 && b !== 11 ? 'минуту' : a > 1 && a < 5 && (b < 12 || b > 14) ? 'минуты' : 'минут'); };
  const S = { A: null, B: null, hour: 13, date: '2026-07-21', mode: 'walk', view: { x: 800, y: 1100, z: .4 }, pick: null, best: null, fast: null, hours: {}, stops: [] };

  /* ---------- карта ---------- */
  const cv = $('map'), ctx = cv.getContext('2d'); let dpr = 1, CW = 0, CH = 0, dirty = false;
  const sx = x => (x - S.view.x) * S.view.z + CW / 2, sy = y => CH / 2 - (y - S.view.y) * S.view.z;
  const ux = p => (p - CW / 2) / S.view.z + S.view.x, uy = p => (CH / 2 - p) / S.view.z + S.view.y;
  function draw() { if (!dirty) { dirty = true; requestAnimationFrame(() => { dirty = false; paint(); }); } }
  function poly(g) { g.forEach((p, i) => i ? ctx.lineTo(sx(p[0]), sy(p[1])) : ctx.moveTo(sx(p[0]), sy(p[1]))); }
  // море: незамкнутые куски береговой линии сшиваем в одну и замыкаем на юго-западе
  const SEA = (function () {
    const c = W.areas.filter(a => a.k === 'coastline').map(a => a.g).filter(g => g[0][0] !== g[g.length - 1][0] || g[0][1] !== g[g.length - 1][1]); if (!c.length) return [];
    let line = c.splice(c.reduce((m, g, i) => g[0][0] < c[m][0][0] ? i : m, 0), 1)[0].slice();
    for (;;) { const e = line[line.length - 1], i = c.findIndex(g => Math.hypot(g[0][0] - e[0], g[0][1] - e[1]) < 3); if (i < 0) break; line = line.concat(c.splice(i, 1)[0]); }
    return line.concat([[line[line.length - 1][0], -4000], [-4000, -4000], [-4000, line[0][1]]]);
  })();
  function quad(ax, ay, bx, by, cx, cy, dx, dy) {        // одинаковое направление обхода, чтобы заливка не гасла
    const s = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); ctx.moveTo(ax, ay);
    if (s >= 0) { ctx.lineTo(bx, by); ctx.lineTo(cx, cy); ctx.lineTo(dx, dy); } else { ctx.lineTo(dx, dy); ctx.lineTo(cx, cy); ctx.lineTo(bx, by); } ctx.closePath();
  }
  function paint() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = C.plaster; ctx.fillRect(0, 0, CW, CH);
    const z = S.view.z, vis = o => sx(o.x1) > -200 && sx(o.x0) < CW + 200 && sy(o.y0) > -200 && sy(o.y1) < CH + 200;
    ctx.fillStyle = C.sea; ctx.beginPath(); poly(SEA); ctx.fill();
    for (const [k, c] of [['park', C.wood], ['garden', C.wood], ['wood', C.wood], ['forest', C.wood], ['beach', C.sun], ['sand', C.sun], ['water', C.sea]]) { ctx.fillStyle = c; W.areas.forEach(a => { if (a.k === k && a.g.length > 3 && vis(a)) { ctx.beginPath(); poly(a.g); ctx.fill(); } }); }
    ctx.lineCap = ctx.lineJoin = 'round'; ctx.strokeStyle = C.plaster2;
    for (const big of [0, 1]) { ctx.lineWidth = Math.max(1, (big ? 14 : 4) * z); ctx.beginPath(); W.edges.forEach(e => { const b = /primary|secondary|tertiary|residential/.test(e.kind) ? 1 : 0; if (b !== big) return; const a = W.nodes[e.a], q = W.nodes[e.b]; ctx.moveTo(sx(a[0]), sy(a[1])); ctx.lineTo(sx(q[0]), sy(q[1])); }); ctx.stroke(); }
    // тени: след здания от основания до проекции крыши
    const s = Ten.sun(W.lat, W.lon, S.date, S.hour, 3);
    if (s.alt > .03) {
      const kx = -Math.sin(s.az) / Math.tan(s.alt), ky = -Math.cos(s.az) / Math.tan(s.alt); ctx.fillStyle = C.shade; ctx.globalAlpha = .82; ctx.beginPath();
      for (const b of W.buildings) { if (!vis(b)) continue; const h = Math.min(b.h, 260 * Math.tan(s.alt)), ox = kx * h, oy = ky * h, g = b.g; for (let i = 1; i < g.length; i++) { const p = g[i - 1], q = g[i]; quad(sx(p[0]), sy(p[1]), sx(q[0]), sy(q[1]), sx(q[0] + ox), sy(q[1] + oy), sx(p[0] + ox), sy(p[1] + oy)); } }
      ctx.fill(); ctx.globalAlpha = 1;
    } else { ctx.fillStyle = 'rgba(23,40,107,.45)'; ctx.fillRect(0, 0, CW, CH); }
    ctx.fillStyle = C.clay; ctx.beginPath(); W.buildings.forEach(b => { if (vis(b)) { poly(b.g); ctx.closePath(); } }); ctx.fill('evenodd');
    // маршруты
    if (S.fast) { ctx.strokeStyle = C.clayD; ctx.lineWidth = 4; ctx.setLineDash([9, 8]); ctx.beginPath(); poly(S.fast.xy); ctx.strokeStyle = '#fff'; ctx.lineWidth = 7; ctx.setLineDash([]); ctx.stroke(); ctx.strokeStyle = C.clayD; ctx.lineWidth = 3.5; ctx.setLineDash([9, 8]); ctx.stroke(); ctx.setLineDash([]); }
    if (S.best) {
      ctx.beginPath(); poly(S.best.xy); ctx.strokeStyle = '#fff'; ctx.lineWidth = 14; ctx.stroke(); ctx.strokeStyle = C.shade; ctx.lineWidth = 9.5; ctx.stroke();
      const sh = W.shade(S.date, S.hour).best; ctx.strokeStyle = C.sun; ctx.lineWidth = 6; ctx.beginPath(); S.best.path.forEach((p, i) => { if (sh[p.e] < .5) { const a = S.best.xy[i], b = S.best.xy[i + 1]; ctx.moveTo(sx(a[0]), sy(a[1])); ctx.lineTo(sx(b[0]), sy(b[1])); } }); ctx.stroke();
      S.stops.forEach((p, i) => { const x = sx(p.xy[0]), y = sy(p.xy[1]); ctx.beginPath(); ctx.arc(x, y, 13, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = C.shade; ctx.stroke(); ctx.fillStyle = C.shade; ctx.font = '700 14px Golos'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(i + 1, x, y + 1); });
    }
    [['A', 'А'], ['B', 'Б']].forEach(([k, l]) => { if (!S[k]) return; const x = sx(S[k][0]), y = sy(S[k][1]); ctx.beginPath(); ctx.moveTo(x, y); ctx.bezierCurveTo(x - 8, y - 15, x - 20, y - 20, x - 20, y - 36); ctx.arc(x, y - 36, 20, Math.PI, 0); ctx.bezierCurveTo(x + 20, y - 20, x + 8, y - 15, x, y); ctx.fillStyle = C.clay; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.beginPath(); ctx.arc(x, y - 36, 12, 0, 7); ctx.fillStyle = C.sun; ctx.fill(); ctx.fillStyle = C.shade; ctx.font = '700 15px Unbounded'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(l, x, y - 35); });
  }
  function resize() { const r = cv.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1); CW = r.width; CH = r.height; cv.width = CW * dpr; cv.height = CH * dpr; }
  function fit() { if (!S.best) return; let a = 1e9, b = 1e9, c = -1e9, d = -1e9; S.best.xy.concat(S.fast.xy).forEach(p => { a = Math.min(a, p[0]); c = Math.max(c, p[0]); b = Math.min(b, p[1]); d = Math.max(d, p[1]); }); const free = CH - 190; S.view.z = Math.min(1.6, (CW - 90) / Math.max(120, c - a), free / Math.max(120, d - b)); S.view.x = (a + c) / 2; S.view.y = (b + d) / 2 - 10 / S.view.z; draw(); }
  function zoom(k, px, py) { px = px == null ? CW / 2 : px; py = py == null ? CH / 2 : py; const x = ux(px), y = uy(py); S.view.z = Math.max(.22, Math.min(4, S.view.z * k)); S.view.x = x - (px - CW / 2) / S.view.z; S.view.y = y + (py - CH / 2) / S.view.z; draw(); }
  const ptr = new Map(); let moved = 0;
  cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.offsetX, e.offsetY]); moved = 0; });
  cv.addEventListener('pointermove', e => {
    const p = ptr.get(e.pointerId); if (!p) return; const n = [e.offsetX, e.offsetY];
    if (ptr.size === 1) { S.view.x -= (n[0] - p[0]) / S.view.z; S.view.y += (n[1] - p[1]) / S.view.z; moved += Math.hypot(n[0] - p[0], n[1] - p[1]); draw(); }
    else { const o = [...ptr.entries()].find(q => q[0] !== e.pointerId)[1], d0 = Math.hypot(o[0] - p[0], o[1] - p[1]), d1 = Math.hypot(o[0] - n[0], o[1] - n[1]); if (d0) zoom(d1 / d0, (o[0] + n[0]) / 2, (o[1] + n[1]) / 2); moved = 99; }
    ptr.set(e.pointerId, n);
  });
  cv.addEventListener('pointerup', e => { ptr.delete(e.pointerId); if (S.pick && moved < 8) { setPoint(S.pick, [ux(e.offsetX), uy(e.offsetY)], true); endPick(); compute(); } });
  cv.addEventListener('pointercancel', e => ptr.delete(e.pointerId));
  cv.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoom(Math.exp(-e.deltaY * .01), e.offsetX, e.offsetY); }, { passive: false });
  cv.addEventListener('keydown', e => { const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (k) { e.preventDefault(); S.view.x += k[0] * 60 / S.view.z; S.view.y += k[1] * 60 / S.view.z; draw(); } if (e.key === '+' || e.key === '=') zoom(1.25); if (e.key === '-') zoom(.8); });

  /* ---------- выбор точек ---------- */
  function setPoint(k, xy, custom) {
    S[k] = xy; const sel = $(k === 'A' ? 'from' : 'to'), i = custom ? -1 : PLACES.findIndex(p => p[1] === xy[0] && p[2] === xy[1]);
    let o = sel.querySelector('[value="-1"]'); if (i < 0 && !o) { o = new Option('Точка на карте', -1); sel.add(o); } if (i >= 0 && o) o.remove(); sel.value = i;
  }
  function startPick(k) { if (S.pick === k) return endPick(); S.pick = k; cv.classList.add('pick'); $('hint').hidden = false; $('hint').textContent = k === 'A' ? 'Нажми на карту, откуда выходим' : 'Нажми на карту, куда идём'; $('pickA').classList.toggle('on', k === 'A'); $('pickB').classList.toggle('on', k === 'B'); $('map').scrollIntoView({ block: 'nearest' }); }
  function endPick() { S.pick = null; cv.classList.remove('pick'); $('hint').hidden = true; $('pickA').classList.remove('on'); $('pickB').classList.remove('on'); }

  /* ---------- расчёт ---------- */
  let job = 0;
  function at(h) { const m = MODES[S.mode], sh = W.shade(S.date, h), a = W.nearest(S.A[0], S.A[1]), b = W.nearest(S.B[0], S.B[1]); if (a === b) return null; const o = { noSteps: m.noSteps }; return { best: W.route(a, b, sh.best, m.a, o), fast: W.route(a, b, sh.avg, 1, o) }; }
  function compute(keep) {
    const r = at(S.hour), id = ++job; if (!r || !r.best) { S.best = S.fast = null; S.stops = []; $('advice').innerHTML = '<p class="big">Точки слишком близко</p><p>Выбери начало и конец подальше друг от друга.</p>'; $('steps').innerHTML = $('stops').innerHTML = $('bars').innerHTML = $('feel').textContent = ''; draw(); return; }
    S.best = r.best; S.fast = r.fast; S.stops = W.stops(r.best, S.date, S.hour, MODES[S.mode].every, MODES[S.mode].kinds); if (!keep) fit(); draw(); texts(); save();
    if (keep !== 'hour') { S.hours = {}; const go = h => { if (id !== job && jobKey !== key()) return; const q = at(h); if (q) S.hours[h] = q.best.sunMin; if (h < 20) setTimeout(go, 0, h + 1); else { bars(); advice(); } }; const key = () => [S.A, S.B, S.date, S.mode].join('|'); const jobKey = key(); $('bars').innerHTML = ''; setTimeout(go, 0, 7); } else { bars(); advice(); }
  }
  function bestHour() {                                  // ближайший выгодный час при дневном свете
    let b = null; for (let h = 7; h <= 20; h++) { if (S.hours[h] == null || Ten.sun(W.lat, W.lon, S.date, h, 3).alt < .05) continue; const c = S.hours[h] + Math.abs(h - S.hour) * .25; if (!b || c < b.c) b = { h, c, s: S.hours[h] }; } return b;
  }
  function advice() {
    const r = S.best, f = S.fast, b = bestHour(), night = Ten.sun(W.lat, W.lon, S.date, S.hour, 3).alt < .02; let t;
    if (night) t = '<p class="big">Солнце уже село</p><p>Можно идти любой дорогой.</p>';
    else if (b && r.sunMin - b.s >= 3 && b.h !== S.hour) t = `<p class="big">Выйди в ${fmt(b.h)}: на солнце ${mins(b.s)} вместо ${Math.round(r.sunMin)}</p><p><button type="button" class="btn dark" id="move">Перенести на ${fmt(b.h)}</button></p>`;
    else t = `<p class="big">Хорошее время: на солнце всего ${mins(r.sunMin)}</p><p>Заметно лучшего часа в этот день нет.</p>`;
    t += `<table class="cmp"><thead><tr><th>Выход в ${fmt(S.hour)}</th><th>По тени</th><th>Коротко</th></tr></thead><tbody><tr><th>На солнце</th><td>${Math.round(r.sunMin)} мин</td><td>${Math.round(f.sunMin)} мин</td></tr><tr><th>Весь путь</th><td>${Math.round(r.min)} мин</td><td>${Math.round(f.min)} мин</td></tr><tr><th>Длина</th><td>${(r.len / 1000).toFixed(1).replace('.', ',')} км</td><td>${(f.len / 1000).toFixed(1).replace('.', ',')} км</td></tr></tbody></table>`;
    if (S.mode === 'kids' && r.steps > 1) t += `<p class="note">Совсем без лестниц не получилось: на пути ${Math.round(r.steps)} м ступеней.</p>`;
    $('advice').innerHTML = t; const m = $('move'); if (m) m.onclick = () => setHour(b.h, true);
  }
  function bars() { const v = Object.values(S.hours), mx = Math.max(1, ...v), b = bestHour(); $('bars').innerHTML = Object.keys(S.hours).map(Number).sort((a, c) => a - c).map(h => `<button type="button" data-h="${h}" class="${b && b.h === h ? 'best' : ''} ${Math.round(S.hour) === h ? 'cur' : ''}" aria-label="${h}:00, на солнце ${mins(S.hours[h])}">${Math.round(S.hours[h])}<i style="height:${S.hours[h] / mx * 72}%"></i><span>${h}</span></button>`).join(''); $('bars').querySelectorAll('button').forEach(x => x.onclick = () => setHour(+x.dataset.h, true)); }
  function texts() {
    const r = S.best, sh = W.shade(S.date, S.hour), seg = [];
    r.path.forEach(p => { const e = W.edges[p.e]; let sd = sh.side[p.e]; if (e.a !== p.from) sd = -sd; if (sh.best[p.e] < .3) sd = 0; const n = e.name || (e.steps ? 'Лестница' : /residential|service|tertiary/.test(e.kind) ? 'Проезд' : 'Пешеходная дорожка'), l = seg[seg.length - 1]; if (l && l.n === n) { l.len += e.len; l.s += sd * e.len; l.sh += sh.best[p.e] * e.len; } else seg.push({ n, len: e.len, s: sd * e.len, sh: sh.best[p.e] * e.len }); });
    const m = []; seg.forEach(s => { const l = m[m.length - 1]; if (l && (s.len < 40 || l.n === s.n)) { l.len += s.len; l.sh += s.sh; if (l.n === s.n) l.s += s.s; } else m.push(Object.assign({}, s)); });
    $('steps').innerHTML = m.map(s => { const side = Math.abs(s.s) > s.len * .25 ? (s.s > 0 ? ', держись правой стороны' : ', держись левой стороны') : ''; return `<li><time>${Math.max(10, Math.round(s.len / 10) * 10)} м</time><span>${s.n}${side}. ${s.sh / s.len > .6 ? 'В тени' : s.sh / s.len > .25 ? 'Тень местами' : 'Солнце'}</span></li>`; }).join('');
    $('stops').innerHTML = S.stops.length ? S.stops.map((p, i) => `<li><time>${i + 1}. ${Math.round(p.min)} мин</time><span>${p.name ? (KIND[p.k] === 'Музей' ? '' : KIND[p.k].replace(' в тени', '') + ' ') + '«' + p.name.replace(/"/g, '') + '»' : KIND[p.k]}</span></li>`).join('') : '<li>Прогулка короткая или рядом нет тенистых мест.</li>';
    const mo = +S.date.slice(5, 7); $('feel').textContent = mo === 7 || mo === 8 ? `Обычно в это время ощущается как ${Math.round(FEEL[Math.round(S.hour)])} °C (среднее за июль и август).` : 'Средняя погода в прототипе есть только для июля и августа.';
  }
  function setHour(h, full) { S.hour = h; $('hour').value = h; $('hourO').textContent = fmt(h); if (full) compute('hour'); else draw(); }

  /* ---------- ссылка на маршрут ---------- */
  function save() { const p = q => q.map(Math.round).join(','); history.replaceState(null, '', '#r=' + [p(S.A), p(S.B), S.hour, S.date, S.mode].join(';')); }
  function load() { const m = /^#r=(.+)$/.exec(decodeURIComponent(location.hash)); if (!m) return false; const a = m[1].split(';'), q = s => (s || '').split(',').map(Number), A = q(a[0]), B = q(a[1]); if (a.length !== 5 || ![...A, ...B].every(isFinite) || A.length !== 2 || B.length !== 2 || !MODES[a[4]] || !/^\d{4}-\d\d-\d\d$/.test(a[3])) return false; S.hour = Math.max(7, Math.min(20, +a[2] || 13)); S.date = a[3]; S.mode = a[4]; setPoint('A', A); setPoint('B', B); return true; }

  /* ---------- плакат на первом экране ---------- */
  function scene(h) {
    const f = (h - 8) / 11, X = 1225 - f * 250, Y = 330 - Math.sin(Math.PI * f) * 235, gy = 560, el = Math.max(.16, Math.sin(Math.PI * (h - 5.6) / 14.8)), dir = f * 2 - 1, L = .95 / Math.tan(Math.max(.2, el * 1.17));
    const B = [[560, 120, 190], [715, 90, 285], [840, 130, 150], [1010, 100, 330], [1150, 150, 210]]; let sh = '', bl = '';
    B.forEach(([x, w, hh], i) => { const d = Math.min(150, hh * .52 * L), o = dir * hh * L * .9; sh += `<path d="M${x} ${gy}h${w}l${o} ${d}h${-w}z"/>`; bl += `<path d="M${x} ${gy}v${-hh}h${w}v${hh}z" fill="${i % 2 ? '#F8DCCB' : '#FCEEE5'}"/>`; for (let r = 0; r < Math.floor(hh / 48); r++) for (let c = 0; c < Math.floor(w / 38); c++) bl += `<path d="M${x + 14 + c * 38} ${gy - hh + 20 + r * 48}h14v24h-14z" fill="${(r * 3 + c + i) % 4 ? '#17286B' : '#D9512C'}"/>`; });
    const px = 455, o = dir * 150 * L, dd = Math.min(120, 80 * L);
    document.querySelector('.scene').innerHTML = `<rect width="1280" height="720" fill="#D9512C"/><circle cx="${X}" cy="${Y}" r="78" fill="#FFC23C"/><path d="M0 ${gy}H1280V720H0z" fill="#B23C1B"/><path d="M0 ${gy - 34}H545V${gy}H0z" fill="#9CCFD0"/><g fill="#17286B">${sh}<path d="M${px} ${gy + 40}l${o} ${dd}h30l${-o * .8} ${-dd}z"/></g>${bl}<g fill="#17286B"><circle cx="${px + 12}" cy="${gy - 52}" r="13"/><path d="M${px} ${gy - 34}h25l8 40h-10l4 36h-11l-6 -30-5 30h-11l3-36h-7z"/></g><path d="M${px - 14} ${gy - 60}q26-26 54 0z" fill="#FFC23C"/>`;
    $('heroO').textContent = fmt(Math.round(h * 4) / 4);
  }

  /* ---------- запуск ---------- */
  ['from', 'to'].forEach((id, k) => { PLACES.forEach((p, i) => $(id).add(new Option(p[0], i))); $(id).onchange = e => { const p = PLACES[e.target.value]; if (p) { setPoint(k ? 'B' : 'A', [p[1], p[2]]); compute(); } }; });
  $('pickA').onclick = () => startPick('A'); $('pickB').onclick = () => startPick('B');
  $('swap').onclick = () => { const a = S.A, b = S.B; setPoint('A', b); setPoint('B', a); compute(); };
  $('date').onchange = e => { if (e.target.value) { S.date = e.target.value; compute(true); } };
  document.querySelectorAll('[name=mode]').forEach(r => r.onchange = () => { S.mode = r.value; compute(true); });
  $('hour').oninput = e => setHour(+e.target.value, true);
  let timer = null; $('play').onclick = () => { if (timer) { clearInterval(timer); timer = null; $('play').textContent = '▶'; compute('hour'); return; } $('play').textContent = '❚❚'; let h = S.hour >= 20 ? 7 : S.hour; timer = setInterval(() => { h += .1; if (h >= 20) { clearInterval(timer); timer = null; $('play').textContent = '▶'; setHour(20, true); return; } S.hour = h; $('hour').value = h; $('hourO').textContent = fmt(Math.floor(h * 2) / 2); draw(); }, 60); };
  $('zi').onclick = () => zoom(1.35); $('zo').onclick = () => zoom(.74); $('zf').onclick = fit;
  $('share').onclick = async () => { try { await navigator.clipboard.writeText(location.href); $('shareMsg').textContent = 'Ссылка скопирована'; } catch (e) { $('shareMsg').textContent = 'Скопируй адрес из строки браузера: маршрут уже в нём'; } };
  $('heroT').oninput = e => scene(+e.target.value);
  scene(17); if (!load()) { setPoint('A', [630, 995]); setPoint('B', [1503, 719]); }
  $('date').value = S.date; document.querySelector(`[name=mode][value=${S.mode}]`).checked = true; setHour(S.hour);
  resize(); addEventListener('resize', () => { resize(); draw(); }); compute(); document.fonts && document.fonts.ready.then(draw);
  window.TM = { S, W, compute, setHour };                // для тестов
})();

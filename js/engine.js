/* ТеньМаршрут — расчётное ядро: солнце → тени зданий → граф улиц → маршрут.
   Без внешних библиотек. Работает в браузере и в Node.js (для тестов). */
(function (root) {
  'use strict';
  const RAD = Math.PI / 180;
  const LEVEL_M = 3.1;            // метров на этаж (допущение)
  const DEFAULT_H = 6;            // если в OSM нет ни высоты, ни этажности
  const STEP = 8;                 // шаг проверки тени вдоль улицы, м
  const MAX_RAY = 260;            // дальше этой дистанции тени не ищем, м
  const SPEED = 4.3 / 3.6;        // скорость прогулки, м/с

  /* Положение солнца (упрощённые формулы NOAA). hour — местное время, tz — часовой пояс */
  function sun(lat, lon, dateStr, hour, tz) {
    const d = new Date(dateStr + 'T00:00:00Z');
    const doy = Math.round((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5) + 1;
    const g = 2 * Math.PI / 365 * (doy - 1 + (hour - 12) / 24);
    const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    const tst = hour * 60 + eq + 4 * lon - 60 * tz;
    const ha = (tst / 4 - 180) * RAD, la = lat * RAD;
    const sinAlt = Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha);
    const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
    // азимут от севера по часовой стрелке
    const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(ha));
    return { alt: alt, az: (az + 2 * Math.PI) % (2 * Math.PI) };
  }

  function inside(px, py, poly) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a[1] > py) !== (b[1] > py) && px < (b[0] - a[0]) * (py - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }

  function World(raw) {
    const LA = raw.origin[0], LO = raw.origin[1], S = raw.scale;
    const kx = 111320 * Math.cos(LA * RAD), ky = 110574;
    const P = g => [g[1] * S * kx, g[0] * S * ky];
    this.lat = LA + 0.01; this.lon = LO + 0.01; this.tz = 3;
    this.toXY = (lat, lon) => [(lon - LO) * kx, (lat - LA) * ky];
    this.w = (raw.bbox[3] - raw.bbox[1]) * kx; this.h = (raw.bbox[2] - raw.bbox[0]) * ky;

    this.buildings = raw.buildings.map(b => {
      const lv = parseFloat(b.l), hh = parseFloat(b.h);
      const h = hh > 0 ? hh : lv > 0 ? lv * LEVEL_M + 1 : DEFAULT_H;
      const g = b.g.map(P);
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const p of g) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
      return { h, known: hh > 0 || lv > 0, name: b.name, g, x0, y0, x1, y1, roof: b.k === 'roof' };
    }).filter(b => b.g.length > 3);
    this.hmax = Math.max.apply(null, this.buildings.map(b => b.h));
    this.areas = raw.areas.map(a => {
      const g = a.g.map(P); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const p of g) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
      return { k: a.k, name: a.name, g, x0, y0, x1, y1 };
    });
    this.points = raw.points.map(p => ({ k: p.k, name: p.name, xy: P(p.g) }));

    // сетка для быстрого поиска зданий на пути луча
    const C = this.C = 40; this.gw = Math.ceil(this.w / C) + 12;
    this.grid = new Map();
    this.buildings.forEach((b, i) => {
      for (let cx = Math.floor(b.x0 / C); cx <= Math.floor(b.x1 / C); cx++)
        for (let cy = Math.floor(b.y0 / C); cy <= Math.floor(b.y1 / C); cy++) {
          const k = cx * 4096 + cy; let a = this.grid.get(k); if (!a) this.grid.set(k, a = []); a.push(i);
        }
    });
    this.stamp = new Int32Array(this.buildings.length); this.tick = 0;

    // граф улиц
    const id = new Map(), N = this.nodes = [], E = this.edges = [];
    const canopy = this.areas.filter(a => a.k === 'wood' || a.k === 'forest');
    for (const w of raw.ways) {
      const t = w.t; if (t.access === 'private' || t.access === 'no' || t.foot === 'no') continue;
      const idx = w.n.map((n, i) => { if (!id.has(n)) { id.set(n, N.length); N.push(P(w.g[i])); } return id.get(n); });
      for (let i = 1; i < idx.length; i++) {
        const a = idx[i - 1], b = idx[i], pa = N[a], pb = N[b], len = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]);
        if (len < 0.05) continue;
        const n = Math.max(1, Math.round(len / STEP)), pts = [];
        for (let k = 0; k < n; k++) {
          const f = (k + 0.5) / n, x = pa[0] + (pb[0] - pa[0]) * f, y = pa[1] + (pb[1] - pa[1]) * f;
          const tree = canopy.some(c => x > c.x0 && x < c.x1 && y > c.y0 && y < c.y1 && inside(x, y, c.g));
          pts.push([x, y, tree || (t.tunnel && t.tunnel !== 'no') || (t.covered && t.covered !== 'no') ? 1 : 0]);
        }
        const big = /^(primary|secondary)$/.test(t.highway);
        E.push({ a, b, len, pts, steps: t.highway === 'steps', big, name: t.name, kind: t.highway });
      }
    }
    this.adj = N.map(() => []); E.forEach((e, i) => { this.adj[e.a].push(i); this.adj[e.b].push(i); });
    // оставляем крупнейшую связную часть, чтобы маршрут всегда находился
    const comp = new Int32Array(N.length).fill(-1); let best = -1, bs = 0, c = 0;
    for (let s = 0; s < N.length; s++) if (comp[s] < 0) {
      let q = [s], n = 0; comp[s] = c;
      while (q.length) { const u = q.pop(); n++; for (const ei of this.adj[u]) { const e = E[ei], v = e.a === u ? e.b : e.a; if (comp[v] < 0) { comp[v] = c; q.push(v); } } }
      if (n > bs) { bs = n; best = c; } c++;
    }
    this.main = i => comp[i] === best;
    this.cache = new Map();
  }

  World.prototype.pointShaded = function (x, y, s) {
    if (s.alt <= 0.02) return true;                       // солнце за горизонтом
    const dx = Math.sin(s.az), dy = Math.cos(s.az), tan = Math.tan(s.alt);
    const reach = Math.min(MAX_RAY, this.hmax / tan), C = this.C, t = ++this.tick;
    let last = null;
    for (let d = 0; d <= reach + C / 2; d += C / 2) {
      const cx = Math.floor((x + dx * d) / C), cy = Math.floor((y + dy * d) / C);
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
        const cell = this.grid.get((cx + ox) * 4096 + cy + oy); if (!cell) continue;
        for (const i of cell) {
          if (this.stamp[i] === t) continue; this.stamp[i] = t;
          const b = this.buildings[i], g = b.g;
          if (x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1 && inside(x, y, g)) return true;
          for (let k = 1; k < g.length; k++) {            // пересечение луча к солнцу со стеной
            const ax = g[k - 1][0] - x, ay = g[k - 1][1] - y, ex = g[k][0] - g[k - 1][0], ey = g[k][1] - g[k - 1][1];
            const den = dx * ey - dy * ex; if (Math.abs(den) < 1e-9) continue;
            const r = (ax * ey - ay * ex) / den, u = (ax * dy - ay * dx) / den;
            if (r >= 0 && u >= 0 && u <= 1 && r <= MAX_RAY && r * tan < b.h) return true;
          }
        }
      }
    }
    return false;
  };

  /* Доля тени каждой улицы (0…1) на дату и час.
     Дорожки проверяем по оси. У проезжих улиц проверяем оба тротуара:
     avg  — человек идёт по случайной стороне (обычный маршрут),
     best — идёт по более тенистой (подсказка ТеньМаршрута), side: −1 левая, +1 правая по ходу a→b */
  const HALF = { primary: 11, secondary: 9, tertiary: 7, residential: 5, unclassified: 5 };
  World.prototype.shade = function (date, hour) {
    const key = date + '|' + hour; if (this.cache.has(key)) return this.cache.get(key);
    const s = sun(this.lat, this.lon, date, hour, this.tz), n = this.edges.length;
    const avg = new Float32Array(n), best = new Float32Array(n), side = new Int8Array(n);
    this.edges.forEach((e, i) => {
      const off = HALF[e.kind] || 0;
      if (!off) { let k = 0; for (const p of e.pts) if (p[2] || this.pointShaded(p[0], p[1], s)) k++; avg[i] = best[i] = k / e.pts.length; return; }
      const a = this.nodes[e.a], b = this.nodes[e.b], nx = (b[1] - a[1]) / e.len * off, ny = -(b[0] - a[0]) / e.len * off;
      let L = 0, R = 0; for (const p of e.pts) {
        if (p[2]) { L++; R++; continue; }
        if (this.sideShaded(p, -nx, -ny, s)) L++; if (this.sideShaded(p, nx, ny, s)) R++;
      }
      L /= e.pts.length; R /= e.pts.length; avg[i] = (L + R) / 2; best[i] = Math.max(L, R); side[i] = L === R ? 0 : L > R ? -1 : 1;
    });
    const out = { avg, best, side }; this.cache.set(key, out); return out;
  };
  // тротуар не может проходить сквозь дом: если точка попала внутрь здания, берём ось улицы
  World.prototype.sideShaded = function (p, ox, oy, s) {
    const x = p[0] + ox, y = p[1] + oy;
    return this.inBuilding(x, y) ? this.pointShaded(p[0], p[1], s) : this.pointShaded(x, y, s);
  };
  World.prototype.inBuilding = function (x, y) {
    const c = this.grid.get(Math.floor(x / this.C) * 4096 + Math.floor(y / this.C)); if (!c) return false;
    return c.some(i => { const b = this.buildings[i]; return x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1 && inside(x, y, b.g); });
  };

  World.prototype.nearest = function (x, y) {
    let b = -1, bd = 1e18; this.nodes.forEach((p, i) => { if (!this.main(i)) return; const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < bd) { bd = d; b = i; } }); return b;
  };

  /* Дейкстра. alpha — во сколько раз метр на солнце «дороже» метра в тени */
  World.prototype.route = function (from, to, shade, alpha, opt) {
    opt = opt || {}; const n = this.nodes.length, dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1);
    const H = [[0, from]]; dist[from] = 0;
    const up = i => { while (i) { const p = (i - 1) >> 1; if (H[p][0] <= H[i][0]) break; [H[p], H[i]] = [H[i], H[p]]; i = p; } };
    const pop = () => { const r = H[0], l = H.pop(); if (H.length) { H[0] = l; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= H.length) break; if (c + 1 < H.length && H[c + 1][0] < H[c][0]) c++; if (H[i][0] <= H[c][0]) break; [H[c], H[i]] = [H[i], H[c]]; i = c; } } return r; };
    while (H.length) {
      const [d, u] = pop(); if (u === to) break; if (d > dist[u]) continue;
      for (const ei of this.adj[u]) {
        const e = this.edges[ei], v = e.a === u ? e.b : e.a;
        let c = e.len * (shade[ei] + (1 - shade[ei]) * alpha);
        if (opt.noSteps && e.steps) c += e.len * 60;
        if (e.big) c *= 1.15;                             // вдоль магистралей менее приятно
        if (d + c < dist[v]) { dist[v] = d + c; prev[v] = ei; H.push([d + c, v]); up(H.length - 1); }
      }
    }
    if (from !== to && prev[to] < 0) return null;
    const path = []; let u = to; while (u !== from) { const ei = prev[u], e = this.edges[ei]; const v = e.a === u ? e.b : e.a; path.push({ e: ei, from: v, to: u }); u = v; }
    return this.stats(path.reverse(), shade);
  };
  World.prototype.stats = function (path, shade) {
    let len = 0, sunM = 0, steps = 0; const xy = [];
    path.forEach((p, i) => { const e = this.edges[p.e]; len += e.len; sunM += e.len * (1 - shade[p.e]); if (e.steps) steps += e.len; if (!i) xy.push(this.nodes[p.from]); xy.push(this.nodes[p.to]); });
    return { path, xy, len, sunM, steps, min: len / SPEED / 60, sunMin: sunM / SPEED / 60, shadeShare: len ? 1 - sunM / len : 1 };
  };

  /* Места отдыха: рядом с маршрутом, в тени, примерно каждые every минут */
  World.prototype.stops = function (r, date, hour, every, kinds) {
    const s = sun(this.lat, this.lon, date, hour, this.tz), cand = []; let run = 0;
    const seg = r.path.map((p, i) => { const L = this.edges[p.e].len, o = { a: r.xy[i], b: r.xy[i + 1], at: run, L }; run += L; return o; });
    for (const p of this.points) {
      if (!kinds[p.k]) continue; let bd = 1e9, at = 0;
      for (const g of seg) { const vx = g.b[0] - g.a[0], vy = g.b[1] - g.a[1], q = Math.max(0, Math.min(1, ((p.xy[0] - g.a[0]) * vx + (p.xy[1] - g.a[1]) * vy) / (g.L * g.L || 1))); const d = Math.hypot(p.xy[0] - g.a[0] - vx * q, p.xy[1] - g.a[1] - vy * q); if (d < bd) { bd = d; at = g.at + g.L * q; } }
      if (bd > 45) continue; const indoor = p.k === 'cafe' || p.k === 'museum';
      const sh = indoor || this.pointShaded(p.xy[0], p.xy[1], s) || this.areas.some(a => (a.k === 'wood' || a.k === 'forest') && inside(p.xy[0], p.xy[1], a.g));
      if (!sh) continue; cand.push({ k: p.k, name: p.name, xy: p.xy, at, min: at / SPEED / 60, off: bd, w: kinds[p.k] - bd / 30 });
    }
    const out = []; for (let m = every; m < r.min - 2; m += every) { const c = cand.filter(c => Math.abs(c.min - m) < every * 0.45 && !out.includes(c)).sort((a, b) => b.w - a.w)[0]; if (c) out.push(c); }
    return out;
  };

  const api = { World, sun, inside, SPEED, LEVEL_M, DEFAULT_H };
  if (typeof module !== 'undefined') module.exports = api; else root.Ten = api;
})(typeof window !== 'undefined' ? window : this);

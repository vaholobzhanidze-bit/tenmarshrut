"""Проверка прототипа в настоящем браузере: python3 tests.py"""
import pathlib
from playwright.sync_api import sync_playwright
U = pathlib.Path(__file__).with_name('index.html').as_uri()
R = []
def ok(n, c, d=''): R.append(bool(c)); print('OK  ' if c else 'FAIL', n, d)
with sync_playwright() as p:
    b = p.chromium.launch(); g = b.new_page(viewport={'width': 1366, 'height': 900}); err = []
    g.on('pageerror', lambda e: err.append(str(e))); g.goto(U); g.wait_for_function("document.querySelectorAll('#bars button').length===14")
    st = lambda: g.evaluate("({len:TM.S.best.len,sun:TM.S.best.sunMin,f:TM.S.fast.sunMin,fl:TM.S.fast.len,h:TM.S.hour,st:TM.S.best.steps,n:TM.S.stops.length,A:TM.S.A,B:TM.S.B})")
    a = st(); ok('маршрут построен', a['len'] > 500, a); ok('по тени солнца не больше, чем коротко', a['sun'] <= a['f'] + .01); ok('короткий путь не длиннее', a['fl'] <= a['len'] + .01)
    g.click('#move'); g.wait_for_timeout(300); c = st(); ok('кнопка «Перенести» меняет час и снижает солнце', c['h'] != a['h'] and c['sun'] < a['sun'], (c['h'], c['sun']))
    g.click('#swap'); g.wait_for_timeout(1500); d = st(); ok('поменять местами', d['A'] == c['B'] and d['B'] == c['A'])
    g.select_option('#from', label='Парк «Ривьера», дача Хлудова'); g.wait_for_timeout(1500)
    g.locator('#hour').fill('16'); g.wait_for_timeout(400); w = st()
    g.check('[value=skin]', force=True); g.wait_for_timeout(1500); s = st(); ok('режим «Берегу кожу» даёт не больше солнца', s['sun'] <= w['sun'] + .01, (w['sun'], s['sun']))
    g.check('[value=kids]', force=True); g.wait_for_timeout(1500); k = st(); ok('режим с коляской: меньше ступеней', k['st'] <= w['st'], (w['st'], k['st'])); ok('есть остановки', k['n'] > 0, k['n'])
    url = g.url; q = b.new_page(); q.goto(url); q.wait_for_timeout(1500); z = q.evaluate("[TM.S.hour,TM.S.mode,TM.S.best.len]"); ok('ссылка восстанавливает маршрут', z[0] == 16 and z[1] == 'kids' and abs(z[2] - k['len']) < 60, z)
    g.click('#pickB'); g.locator('#map').click(position={'x': 300, 'y': 300}); g.wait_for_timeout(1500); ok('точка на карте', g.evaluate("document.getElementById('to').value") == '-1')
    g.fill('#date', '2026-01-15'); g.wait_for_timeout(1500); ok('зимняя дата считается', st()['len'] > 0)
    g.evaluate("TM.setHour(20,true)"); ok('после заката', 'село' in g.inner_text('#advice'))
    g.goto(U + '#r=битая'); g.reload(); g.wait_for_timeout(1200); ok('битая ссылка не ломает страницу', st()['len'] > 0)
    m = b.new_page(viewport={'width': 390, 'height': 844}); m.goto(U); m.wait_for_timeout(1500); ok('телефон: нет горизонтальной прокрутки', m.evaluate("document.documentElement.scrollWidth<=innerWidth"), m.evaluate("document.documentElement.scrollWidth"))
    ok('нет ошибок JavaScript', not err, err); b.close()
print(sum(R), 'из', len(R)); raise SystemExit(0 if all(R) else 1)

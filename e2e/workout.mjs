// Тренировка целиком через тестовую камеру Chrome (ролик с отжиманиями): цель → сам заканчивает подход → отдых →
// следующий подход сам → «Закончить тренировку» → итог → уровень на главной → прогресс в истории. Ещё: пропуск подхода крестиком
// и подсказка «Первый раз?» на главной.
// Запуск: node e2e/workout.mjs
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const PORT = 5184;
const BASE = `http://127.0.0.1:${PORT}/`;
const FILE = new URL('../test-videos/pushup_side.mjpeg', import.meta.url).pathname;
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: new URL('..', import.meta.url).pathname, stdio: ['ignore', 'pipe', 'ignore'] });
await new Promise((r) => server.stdout.on('data', (d) => String(d).includes('Local') && r()));

const results = [];
const check = (name, ok, extra = '') => results.push({ name, ok, extra });
const browser = await chromium.launch({ headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${FILE}`] });
const errors = [];
// цель 2 повторения, отдых 3 секунды, короткий отсчёт — чтобы тест шёл быстро
const Q = '?delegate=CPU&target=2&rest=3&countdown=1&ready=300';

try {
  // подсказка «Первый раз?»: крестик скрывает её насовсем, ссылка ведёт в «Начало» и тоже скрывает
  {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p = await c.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(BASE + '#/');
    await p.waitForSelector('#program-start');
    check('новому человеку видна подсказка «Первый раз?»', !!(await p.$('#intro')) && /Первый раз/.test((await p.textContent('#intro')) ?? ''));
    const box = await p.$eval('#intro-close', (e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; });
    check('крестик подсказки удобного размера', box[0] >= 32 && box[1] >= 32, box.join('×'));
    await p.click('#intro-close');
    check('крестик убирает подсказку', !(await p.$('#intro')));
    await p.waitForTimeout(300);
    await p.reload();
    await p.waitForSelector('#program-start');
    check('после перезагрузки подсказка не возвращается', !(await p.$('#intro')));
    await c.close();
    const c2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p2 = await c2.newPage();
    p2.on('pageerror', (e) => errors.push(e.message));
    await p2.goto(BASE + '#/');
    await p2.click('#intro-go');
    await p2.waitForSelector('#start-workout');
    const title = await p2.textContent('h1');
    await p2.goBack();
    await p2.waitForSelector('#program-start');
    check('ссылка ведёт в «Начало», назад — без подсказки', /Начало/.test(title ?? '') && !(await p2.$('#intro')), title ?? '');
    await c2.close();
  }

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['camera'] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  const hash = () => page.evaluate(() => location.hash);

  await page.goto(BASE + Q + '#/');
  await page.waitForSelector('#program-pushups');
  check('на главной есть тренировки', (await page.$$('.program-card')).length >= 5, `${(await page.$$('.program-card')).length} программ`);
  await page.click('#program-pushups');
  await page.waitForSelector('#start-workout');
  const blocks = await page.textContent('.blocks');
  check('экран программы показывает подходы и цели', /4 × 8 повторений/.test(blocks ?? ''), (blocks ?? '').replace(/\s+/g, ' ').trim());
  await page.click('#start-workout');

  // подход 1: цель видна, подход заканчивается сам
  await page.waitForFunction(() => document.querySelector('.session')?.dataset.phase === 'counting', null, { timeout: 150000 });
  const targetText = await page.textContent('#target');
  check('на экране подхода видна цель', /Цель: 2 повторения/.test(targetText ?? '') && /подход 1 из 4/.test(targetText ?? ''), (targetText ?? '').trim());
  await page.waitForFunction(() => location.hash === '#/rest', null, { timeout: 120000 });
  check('подход закончился сам, когда цель выполнена', true);
  const prevLine = await page.textContent('.prev-line');
  check('на отдыхе виден результат подхода', /Отжимания: \d+ из 2/.test(prevLine ?? '') && /цель выполнена/.test(prevLine ?? ''), (prevLine ?? '').trim());
  const next = await page.textContent('.next-card');
  check('на отдыхе видно следующее упражнение и как встать', /подход 2 из 4/.test(next ?? '') && /телефон горизонтально/.test(next ?? ''), (next ?? '').replace(/\s+/g, ' ').trim());

  // отдых кончается — следующий подход начинается сам
  await page.waitForFunction(() => location.hash === '#/session/pushup', null, { timeout: 15000 });
  check('после отдыха следующий подход начинается сам', true);
  await page.waitForFunction(() => location.hash === '#/rest', null, { timeout: 150000 });
  await page.click('#rest-end');
  await page.waitForSelector('#wd-met');
  const met = await page.textContent('#wd-met');
  check('итог тренировки: выполнено 2 цели из 4', met === '2/4', met ?? '');
  const steps = await page.$$eval('.steps li', (els) => els.map((e) => e.textContent));
  check('в итоге видны непройденные подходы', steps.filter((t) => /не дошли/.test(t)).length === 2, steps.join(' | '));

  // уровень не вырос (не все цели), но тренировка засчитана
  await page.click('text=На главную');
  await page.waitForSelector('#program-pushups');
  const card = await page.textContent('#program-pushups');
  check('на главной: уровень 1, пройдено 1', /уровень 1 · пройдено 1/.test(card ?? ''), (card ?? '').replace(/\s+/g, ' ').trim());
  check('после первых подходов подсказки «Первый раз?» нет', !(await page.$('#intro')));

  // история: подходы записаны, блок прогресса есть
  await page.goto(BASE + Q + '#/history');
  await page.waitForSelector('#progress');
  const rows = await page.$$eval('.setlist li', (els) => els.length);
  const prog = await page.textContent('#progress');
  check('история: 2 подхода и блок прогресса', rows === 2 && /Прогресс/.test(prog ?? '') && /Лучшие подходы/.test(prog ?? ''), `записей ${rows}`);

  // пропуск подхода крестиком на подготовке
  await page.goto(BASE + Q + '#/program/start');
  await page.click('#start-workout');
  await page.waitForFunction(() => ['prepare', 'countdown', 'counting'].includes(document.querySelector('.session')?.dataset.phase ?? ''), null, { timeout: 150000 });
  await page.click('[aria-label="Назад"]');
  await page.waitForFunction(() => location.hash === '#/rest', null, { timeout: 10000 });
  const skipped = await page.textContent('.prev-line');
  check('крестик в тренировке пропускает подход и ведёт к отдыху', /подход пропущен/.test(skipped ?? ''), (skipped ?? '').trim());
  await page.click('#rest-end');
  await page.waitForSelector('#wd-met');
  check('итог после пропуска: 0 из 6', (await page.textContent('#wd-met')) === '0/6');

  // системная «назад» во время тренировки: тренировка не «залипает» в одиночных подходах
  await page.goto(BASE + Q + '#/program/pushups');
  await page.click('#start-workout');
  await page.waitForFunction(() => ['prepare', 'countdown', 'counting'].includes(document.querySelector('.session')?.dataset.phase ?? ''), null, { timeout: 150000 });
  await page.evaluate(() => history.back());
  await page.waitForFunction(() => location.hash === '#/program/pushups', null, { timeout: 10000 });
  await page.goto(BASE + Q + '#/session/pushup');
  await page.waitForFunction(() => ['prepare', 'countdown', 'counting'].includes(document.querySelector('.session')?.dataset.phase ?? ''), null, { timeout: 150000 });
  const hiddenTarget = await page.evaluate(() => document.querySelector('#target')?.classList.contains('hidden'));
  check('после «назад» одиночный подход идёт без цели тренировки', hiddenTarget === true);

  // перезагрузка на отдыхе: тренировка продолжается
  await page.goto(BASE + Q + '#/program/pushups');
  await page.click('#start-workout');
  await page.waitForFunction(() => location.hash === '#/rest', null, { timeout: 150000 });
  await page.reload();
  await page.waitForSelector('#rest-time', { timeout: 15000 }).catch(() => undefined);
  const restText = (await page.textContent('main').catch(() => '')) ?? '';
  check('перезагрузка на отдыхе не теряет тренировку', /Отдых/.test(restText) && /осталось подходов: 3/.test(restText), restText.replace(/\s+/g, ' ').slice(0, 80));

  // «Закончить тренировку» → «Ещё раз» → «назад»: не показываем итог ещё не начатой тренировки
  await page.click('#rest-end');
  await page.waitForSelector('#wd-again');
  await page.click('#wd-again');
  await page.waitForFunction(() => location.hash === '#/session/pushup', null, { timeout: 10000 });
  await page.evaluate(() => history.back());
  await page.waitForTimeout(1500);
  const afterBack = await page.evaluate(() => location.hash);
  const emptyDone = (await page.$('#wd-met')) ? await page.textContent('#wd-met') : null;
  check('«Ещё раз» и «назад» не дают пустого итога', emptyDone !== '0/4', `адрес ${afterBack}, итог ${emptyDone ?? 'нет'}`);
  await ctx.close();
} catch (e) {
  check('сценарий не упал', false, e.message);
}
await browser.close();
server.kill();
for (const r of results) console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${r.name}${r.extra ? ' — ' + r.extra : ''}`);
console.log('ошибки страницы:', errors.length ? errors : 'нет');
process.exit(results.every((r) => r.ok) && !errors.length ? 0 : 1);

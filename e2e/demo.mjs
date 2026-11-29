// Запись демо-ролика: настоящее приложение на телефоне и на компьютере, вместо камеры — стоковые ролики из test-videos/.
// Запуск: node e2e/demo.mjs. Сырые записи — в e2e/out/demo/raw-*.webm, склейку делает e2e/demo-build.sh.
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const PORT = 5188;
const BASE = `http://127.0.0.1:${PORT}/`;
const OUT = new URL('./out/demo/', import.meta.url);
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort'], { cwd: new URL('..', import.meta.url).pathname, stdio: ['ignore', 'pipe', 'ignore'] });
await new Promise((r) => server.stdout.on('data', (d) => String(d).includes('Local') && r()));
const browser = await chromium.launch({ headless: true });
const video = (name) => `${BASE}?delegate=CPU&countdown=0&video=${encodeURIComponent('/test-videos/' + name)}`;
const done = (page) => page.waitForFunction(() => window.__povtor?.done === true, null, { timeout: 120000 });
const phase = (page, p) => page.waitForFunction((x) => document.querySelector('.session')?.dataset.phase === x, p, { timeout: 120000 });

// отметки времени от начала записи: по ним склейка ставит подписи
const marks = {};
async function record(name, viewport, scenario) {
  const dir = new URL(`${name}/`, OUT);
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, recordVideo: { dir: dir.pathname, size: viewport } });
  const t0 = Date.now();
  marks[name] = [];
  const page = await ctx.newPage();
  page.mark = (label) => marks[name].push({ label, t: (Date.now() - t0) / 1000 });
  await scenario(page);
  page.mark('конец');
  await ctx.close();
  const file = readdirSync(dir).find((f) => f.endsWith('.webm'));
  renameSync(new URL(file, dir), new URL(`raw-${name}.webm`, OUT));
  rmSync(dir, { recursive: true, force: true });
  console.log('записано:', name);
}

// Телефон: главная → приседания (двое в кадре, считает одну) → итог
await record('phone', { width: 390, height: 844 }, async (page) => {
  await page.goto(BASE + '#/');
  await page.waitForSelector('#start-squat');
  page.mark('главная');
  await page.waitForTimeout(2500);
  await page.goto(video('squat_side_two_people.mp4') + '#/session/squat');
  await phase(page, 'counting');
  page.mark('приседания');
  await done(page);
  await page.waitForSelector('.summary');
  page.mark('итог');
  await page.waitForTimeout(3000);
});

// Компьютер: подсказка «встань боком» → отжимания → отжимания с подсказкой «Ниже» → планка на время → история
await record('desktop', { width: 1280, height: 720 }, async (page) => {
  await page.goto(BASE + '#/');
  await page.waitForSelector('#start-squat');
  page.mark('главная');
  await page.waitForTimeout(2500);
  await page.goto(video('squat_front.mp4') + '#/session/squat');
  await page.waitForFunction(() => document.querySelector('#status')?.textContent?.includes('боком'), null, { timeout: 120000 });
  page.mark('встань боком');
  await page.waitForTimeout(3500);
  await page.goto(video('pushup_side.mp4') + '#/session/pushup');
  await phase(page, 'counting');
  page.mark('отжимания');
  await done(page);
  await page.waitForSelector('.summary');
  page.mark('итог отжиманий');
  await page.waitForTimeout(2500);
  await page.goto(video('corpus/pushup_side_rain_mk33129.mp4') + '#/session/pushup');
  await phase(page, 'counting');
  page.mark('подсказки');
  await done(page);
  await page.waitForSelector('.summary');
  page.mark('итог с подсказками');
  await page.waitForTimeout(3500);
  await page.goto(video('plank_side.mp4') + '#/session/plank');
  await phase(page, 'counting');
  page.mark('планка');
  await done(page);
  await page.waitForSelector('.summary');
  page.mark('итог планки');
  await page.waitForTimeout(2500);
  await page.goto(BASE + '#/history');
  await page.waitForSelector('.setlist');
  page.mark('история');
  await page.waitForTimeout(3500);
});

writeFileSync(new URL('marks.json', OUT), JSON.stringify(marks, null, 1));
await browser.close();
server.kill();
process.exit(0);

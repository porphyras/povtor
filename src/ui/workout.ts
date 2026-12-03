// Экраны тренировки: описание программы, отдых между подходами и итог тренировки.
import type { App } from '../app';
import { CATALOG } from '../catalog';
import {
  currentStep, estimateMinutes, isFinished, isHoldExercise, nextState, programById, recordResult, startRun, targetText, verdict,
  type Program, type WorkoutRun,
} from '../programs';
import { h, svg } from './dom';
import { humanDate } from './summary';

type WakeLockSentinelLike = { release(): Promise<void> };
type NavigatorWithWakeLock = Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> } };

/** Пусть экран не гаснет, пока идёт отдых: человек стоит в 2–3 метрах от телефона. */
function keepScreenOn(): () => void {
  let lock: WakeLockSentinelLike | null = null;
  let stopped = false;
  const ask = () => {
    const nav = navigator as NavigatorWithWakeLock;
    if (!nav.wakeLock || document.hidden || stopped) return;
    nav.wakeLock
      .request('screen')
      .then((l) => {
        if (stopped) void l.release().catch(() => undefined);
        else lock = l;
      })
      .catch(() => undefined);
  };
  const onVis = () => !document.hidden && ask();
  document.addEventListener('visibilitychange', onVis);
  ask();
  return () => {
    stopped = true;
    document.removeEventListener('visibilitychange', onVis);
    lock?.release().catch(() => undefined);
  };
}

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.max(0, sec) % 60).padStart(2, '0')}`;
const howToStand = (ex: keyof typeof CATALOG) => `${CATALOG[ex].view === 'side' ? 'Боком' : 'Лицом'} к камере, телефон ${CATALOG[ex].phone}`;

/** Начать тренировку по программе: первый подход сразу открывает камеру. */
export function beginWorkout(app: App, program: Program, replace = false): void {
  app.voice.unlock(); // жест пользователя: разрешаем голос на iOS
  app.workout = startRun(program, app.settings.programs?.[program.id], new Date(), { restSec: app.dev.restSec, target: app.dev.target });
  app.saveWorkout();
  // с экрана итога — заменой записи истории: «назад» не должен вести к итогу ещё не начатой тренировки
  app.navigate('/session/' + app.workout.plan[0].exercise, replace);
}

const hasHold = (p: Program) => p.blocks.some((b) => isHoldExercise(b.exercise));
const growText = (p: Program) => (hasHold(p) ? '+1 повторение в каждом подходе, +5 секунд в планке и «стульчике»' : '+1 повторение в каждом подходе');

/** Что сказать на отдыхе, если следующее упражнение снимается иначе: переставить телефон или повернуться. */
function moveHint(prev: keyof typeof CATALOG | undefined, next: keyof typeof CATALOG): string {
  if (!prev || prev === next) return '';
  const a = CATALOG[prev];
  const b = CATALOG[next];
  if (a.phone !== b.phone) return `Переставь телефон ${b.phone}`;
  if (a.view !== b.view) return b.view === 'front' ? 'Повернись к камере лицом' : 'Повернись к камере боком';
  return '';
}

// ---------- описание программы ----------
export function renderProgram(root: HTMLElement, app: App, id: string): () => void {
  const program = programById(id);
  if (!program) {
    app.navigate('/', true);
    return () => undefined;
  }
  const state = app.settings.programs?.[program.id];
  const level = state?.level ?? 1;
  const blocks = program.blocks.map((b) => {
    const target = b.target + (level - 1) * (isHoldExercise(b.exercise) ? 5 : 1);
    const info = CATALOG[b.exercise];
    return h(
      'li',
      { class: 'block' },
      svg(info.icon),
      h('span', { class: 'block-text' }, h('b', null, info.name), h('small', null, howToStand(b.exercise) + (info.kind === 'hold' ? ', на время' : ''))),
      h('span', { class: 'block-sets' }, `${b.sets} × ${targetText(b.exercise, target)}`),
    );
  });
  const view = h(
    'main',
    { class: 'screen program' },
    h('header', { class: 'with-back' }, h('button', { class: 'icon-btn', 'aria-label': 'Назад', onclick: () => app.navigate('/') }, '←'), h('h1', null, program.name)),
    h('p', { class: 'lead' }, program.description),
    h(
      'p',
      { class: 'meta' },
      h('span', { class: 'plus-badge' }, 'Повтор+ · бесплатно на время пилота'),
      h('span', null, `Уровень ${level} · около ${estimateMinutes(program, level)} мин · отдых ${program.restSec} с${program.equipment ? ' · нужны ' + program.equipment : ''}`),
    ),
    h('ul', { class: 'blocks' }, ...blocks),
    h(
      'p',
      { class: 'note' },
      `Подход заканчивается сам, когда цель выполнена, потом идёт отдых и следующее упражнение. Выполнил все цели — в следующий раз ${growText(program)}.`,
    ),
    h('p', { class: 'note' }, 'Это шаблон тренировки, он не заменяет тренера. Если что-то болит — остановись.'),
    h('div', { class: 'btns column' }, h('button', { class: 'btn primary', id: 'start-workout', onclick: () => beginWorkout(app, program) }, 'Начать тренировку')),
  );
  root.append(view);
  return () => view.remove();
}

// ---------- отдых ----------
export function renderRest(root: HTMLElement, app: App): () => void {
  const run = app.workout;
  if (!run || isFinished(run)) {
    app.navigate(run ? '/workout-done' : '/', true);
    return () => undefined;
  }
  const program = programById(run.programId);
  let timer = 0;
  let endAt = Date.now() + run.restSec * 1000;
  let spokeSoon = false;
  const releaseScreen = keepScreenOn();
  const view = h('main', { class: 'screen rest' });
  root.append(view);

  const go = () => {
    const next = currentStep(run);
    if (!next) return app.navigate('/workout-done', true);
    app.navigate('/session/' + next.exercise, true);
  };
  const finishWorkout = () => {
    run.ended = true;
    app.saveWorkout();
    app.navigate('/workout-done', true);
  };

  function draw() {
    view.replaceChildren();
    const next = currentStep(run as WorkoutRun);
    if (!next) return finishWorkout();
    const prev = (run as WorkoutRun).results.at(-1);
    const info = CATALOG[next.exercise];
    const prevLine = prev
      ? prev.skipped
        ? `${CATALOG[prev.exercise].name}: подход пропущен`
        : `${CATALOG[prev.exercise].name}: ${isHoldExercise(prev.exercise) ? mmss(prev.done) : prev.done} из ${isHoldExercise(prev.exercise) ? mmss(prev.target) : prev.target}` +
          (isHoldExercise(prev.exercise) ? '' : `, чистых ${prev.clean}`) +
          (prev.done >= prev.target ? ' — цель выполнена' : '')
      : null;
    const hint = moveHint(prev?.exercise, next.exercise);
    view.append(
      ...[
      h('header', null, h('h1', null, 'Отдых'), h('p', { class: 'muted' }, `${program?.name ?? 'Тренировка'} · осталось подходов: ${(run as WorkoutRun).plan.length - (run as WorkoutRun).index}`)),
      prevLine ? h('p', { class: 'prev-line' + (prev && !prev.skipped && prev.done >= prev.target ? ' good' : '') }, prevLine) : null,
      h('div', { class: 'rest-time', id: 'rest-time', 'aria-live': 'off' }, mmss(Math.ceil((endAt - Date.now()) / 1000))),
      h(
        'section',
        { class: 'next-card' },
        h('small', null, 'Дальше'),
        h('div', { class: 'next-name' }, svg(info.icon), h('b', null, info.name)),
        h('div', { class: 'next-target' }, `Цель: ${targetText(next.exercise, next.target)} · подход ${next.set} из ${next.sets}`),
        h('div', { class: 'next-how' + (hint ? ' warn' : '') }, howToStand(next.exercise) + (hint ? `. ${hint}` : '')),
      ),
      h(
        'div',
        { class: 'btns column' },
        h('button', { class: 'btn primary', id: 'rest-go', onclick: () => go() }, 'Начать сейчас'),
        h(
          'button',
          {
            class: 'btn',
            id: 'rest-skip',
            onclick: () => {
              recordResult(run as WorkoutRun, { done: 0, clean: 0, skipped: true });
              app.saveWorkout();
              if (isFinished(run as WorkoutRun)) return finishWorkout();
              endAt = Date.now() + (run as WorkoutRun).restSec * 1000;
              spokeSoon = false;
              draw();
              say();
            },
          },
          'Пропустить подход',
        ),
        h('button', { class: 'btn ghost danger', id: 'rest-end', onclick: () => finishWorkout() }, 'Закончить тренировку'),
      ),
      ].filter((x): x is HTMLElement => x !== null),
    );
  }

  function say() {
    const next = currentStep(run as WorkoutRun);
    if (!next) return;
    const name = CATALOG[next.exercise].name.replace(/[«»]/g, '');
    const goal = isHoldExercise(next.exercise) ? `${next.target} секунд` : `${next.target}`;
    app.voice.say(`Отдых. Дальше — ${name}, цель ${goal}`);
  }

  function tick() {
    const left = Math.ceil((endAt - Date.now()) / 1000);
    const el = view.querySelector('#rest-time');
    if (el) el.textContent = mmss(Math.max(0, left));
    if (left <= 5 && left > 0 && !spokeSoon) {
      spokeSoon = true;
      app.voice.say('Приготовься');
    }
    if (left <= 0) {
      window.clearInterval(timer);
      go();
    }
  }

  draw();
  // голос подхода («восемь. Ниже. Цель выполнена») ещё может звучать — не перебиваем его
  const sayTimer = window.setTimeout(say, 1200);
  timer = window.setInterval(tick, 250);
  return () => {
    window.clearInterval(timer);
    window.clearTimeout(sayTimer);
    releaseScreen();
    view.remove();
  };
}

// ---------- итог тренировки ----------
export function renderWorkoutDone(root: HTMLElement, app: App): () => void {
  const run = app.workout;
  const program = run ? programById(run.programId) : undefined;
  if (!run || !program) {
    app.navigate('/', true);
    return () => undefined;
  }
  // сюда пришли до первого подхода (например, «назад» после «Ещё раз») — показывать нечего
  if (!isFinished(run) && run.results.length === 0) {
    app.workout = null;
    app.navigate('/', true);
    return () => undefined;
  }
  run.ended = run.ended || !isFinished(run);
  const v = verdict(run);
  if (!run.saved) {
    run.saved = true;
    app.saveWorkout(); // перезагрузка на итоге не должна повысить уровень второй раз
    const state = nextState(app.settings.programs?.[program.id], v, new Date());
    app.settings.programs = { ...(app.settings.programs ?? {}), [program.id]: state };
    app.persistSettings();
    app.voice.say(v.done === 0 ? 'Тренировка окончена' : `Тренировка окончена. Целей выполнено ${v.met} из ${v.total}`);
  }
  const level = app.settings.programs?.[program.id]?.level ?? run.level;
  const rows = run.plan.map((step, i) => {
    const r = run.results[i];
    const info = CATALOG[step.exercise];
    const hold = isHoldExercise(step.exercise);
    const result = !r ? 'не дошли' : r.skipped ? 'пропущен' : `${hold ? mmss(r.done) : r.done} из ${hold ? mmss(r.target) : r.target}${hold ? '' : `, чистых ${r.clean}`}`;
    const ok = !!r && !r.skipped && r.done >= r.target;
    return h('li', { class: ok ? 'ok' : '' }, h('span', null, `${info.name}, подход ${step.set}`), h('b', null, (ok ? '✓ ' : '') + result));
  });
  const message =
    v.done === 0
      ? 'Ни одного подхода не сделано, уровень не изменился.'
      : v.allMet
        ? `Все цели выполнены. В следующий раз — уровень ${level}: ${growText(program)}.`
        : `Целей выполнено ${v.met} из ${v.total}. Уровень остаётся ${level}: в следующий раз попробуй выполнить все.`;
  const view = h(
    'main',
    { class: 'screen workout-done summary' },
    h('header', null, h('h1', null, `Тренировка «${program.name}»`), h('p', { class: 'muted' }, humanDate(run.startedAt))),
    h(
      'section',
      { class: 'result' },
      h(
        'div',
        { class: 'numbers' },
        h('div', { class: 'num' }, h('b', { id: 'wd-met' }, `${v.met}/${v.total}`), h('span', null, 'целей выполнено')),
        h('div', { class: 'num' }, h('b', { id: 'wd-clean' }, v.cleanShare === null ? '—' : `${Math.round(v.cleanShare * 100)}%`), h('span', null, 'повторений без ошибок')),
      ),
      h('p', { class: v.allMet ? 'good' : 'muted' }, message),
      h('ul', { class: 'errlist steps' }, ...rows),
    ),
    h(
      'div',
      { class: 'btns column' },
      h('button', { class: 'btn primary', id: 'wd-again', onclick: () => beginWorkout(app, program, true) }, 'Ещё раз'),
      h('button', { class: 'btn', onclick: () => app.navigate('/history') }, 'История и прогресс'),
      h('button', { class: 'btn ghost', onclick: () => app.navigate('/') }, 'На главную'),
    ),
  );
  root.append(view);
  return () => {
    // тренировка закончена: следующий одиночный подход идёт как обычно
    if (app.workout === run) app.workout = null;
    view.remove();
  };
}

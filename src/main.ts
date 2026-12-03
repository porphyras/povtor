import './styles.css';
import { createApp, type App } from './app';
import { isExercise } from './catalog';
import { loadConfig } from './config';
import { hasSets, loadSettings, saveSettings } from './storage';
import { h } from './ui/dom';
import { renderHistory } from './ui/history';
import { renderHome } from './ui/home';
import { renderSession } from './ui/session';
import { currentStep } from './programs';
import { renderSummary } from './ui/summary';
import { renderProgram, renderRest, renderWorkoutDone } from './ui/workout';

const root = document.getElementById('app') as HTMLElement;
let cleanup: (() => void) | null = null;

function route(app: App) {
  try {
    cleanup?.();
  } catch (e) {
    console.error(e);
  }
  cleanup = null;
  const path = location.hash.replace(/^#/, '') || '/';
  // Тренировка живёт на трёх экранах: подход текущего шага, отдых и итог. Если с них ушли куда-то ещё
  // (системная «назад», адрес вручную), тренировка заканчивается: с подходами — итогом, без них — просто сбрасывается.
  // Иначе следующий одиночный подход того же упражнения пошёл бы как подход тренировки.
  const run = app.workout;
  if (run) {
    const step = currentStep(run);
    const inWorkout = path === '/rest' || path === '/workout-done' || (!!step && path === '/session/' + step.exercise);
    if (!inWorkout) {
      if (run.results.length > 0 && !run.saved) {
        run.ended = true;
        app.saveWorkout();
        location.replace('#/workout-done');
        return;
      }
      app.workout = null;
    }
  }
  app.saveWorkout();
  const m = path.match(/^\/session\/([a-z]+)$/);
  try {
    const pm = path.match(/^\/program\/([a-z]+)$/);
    if (m && isExercise(m[1])) cleanup = renderSession(root, app, m[1]);
    else if (pm) cleanup = renderProgram(root, app, pm[1]);
    else if (path === '/rest') cleanup = renderRest(root, app);
    else if (path === '/workout-done') cleanup = renderWorkoutDone(root, app);
    else if (path === '/summary') cleanup = renderSummary(root, app);
    else if (path === '/history') cleanup = renderHistory(root, app);
    else cleanup = renderHome(root, app);
  } catch (e) {
    // экран не отрисовался — не оставляем пользователя с белой страницей
    console.error(e);
    root.replaceChildren();
    cleanup = renderHome(root, app);
  }
  window.scrollTo(0, 0);
}

async function boot() {
  try {
    const config = loadConfig();
    const [settings, history] = await Promise.all([loadSettings(), hasSets()]);
    const app = createApp(config, settings, (s) => void saveSettings(s));
    app.hasHistory = history;
    // Браузеры разрешают речь только после жеста пользователя. Если страницу открыли сразу на экране подхода
    // (ссылка, перезагрузка), разблокируем голос первым же касанием или нажатием клавиши.
    const unlock = () => app.voice.unlock();
    window.addEventListener('pointerdown', unlock, { once: true, capture: true });
    window.addEventListener('keydown', unlock, { once: true, capture: true });
    window.addEventListener('hashchange', () => route(app));
    route(app);
  } catch (e) {
    console.error(e);
    root.append(
      h(
        'main',
        { class: 'screen' },
        h('h1', null, 'Повтор'),
        h('p', { class: 'warnline', role: 'alert' }, 'Ошибка настроек приложения. ' + String((e as Error).message ?? e)),
        h('button', { class: 'btn primary', onclick: () => location.reload() }, 'Перезагрузить'),
      ),
    );
  }
}

void boot();

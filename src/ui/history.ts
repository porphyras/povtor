import type { App } from '../app';
import { exerciseName } from '../catalog';
import { bestSets, dailyStats, isHoldSet, setResult, topErrors, weeklyClean } from '../history';
import { formatDuration } from '../catalog';
import { clearHistory, exportCsv, hasSets, listReps, listSets } from '../storage';
import { appError } from '../errors';
import type { AppConfig } from '../config';
import type { RepRecord, SetRecord } from '../types';
import { clear, h, svg } from './dom';
import { humanDate } from './summary';

const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

/** Прогресс («Повтор+»): доля чистых повторений по неделям, лучшие подходы, частые подсказки за 30 дней. */
function progressBox(sets: SetRecord[], reps: RepRecord[], config: AppConfig): HTMLElement {
  const weeks = weeklyClean(sets, 8);
  const W = 320;
  const H = 130;
  const bw = 26;
  const gap = (W - weeks.length * bw) / (weeks.length + 1);
  // в разметку попадают только числа
  const bars = weeks
    .map((w, i) => {
      const x = gap + i * (bw + gap);
      const total = Number(w.total) || 0;
      const share = total > 0 ? Math.max(0, Math.min(1, (Number(w.clean) || 0) / total)) : 0;
      const bh = Math.round(share * (H - 42));
      const [, mm, dd] = w.start.split('-').map(Number);
      return `<rect x="${x}" y="${H - 22 - (H - 42)}" width="${bw}" height="${H - 42}" rx="4" fill="var(--bar-light)" opacity="${total ? 0.45 : 0.18}"/>
        ${total ? `<rect x="${x}" y="${H - 22 - bh}" width="${bw}" height="${bh}" rx="4" fill="var(--accent)"/>` : ''}
        <text x="${x + bw / 2}" y="${H - 27 - (H - 42)}" text-anchor="middle" class="chart-num">${total ? Math.round(share * 100) + '%' : ''}</text>
        <text x="${x + bw / 2}" y="${H - 5}" text-anchor="middle" class="chart-day">${String(dd).padStart(2, '0')}.${String(mm).padStart(2, '0')}</text>`;
    })
    .join('');
  const any = weeks.some((w) => w.total > 0);
  const since = Date.now() - 30 * 24 * 3600 * 1000;
  const recent = new Set(sets.filter((s) => Date.parse(s.startedAt) >= since).map((s) => s.id));
  const errs = topErrors(reps, recent, 3, sets);
  const best = bestSets(sets);
  const screenText = (code: string) => config.errors.find((e) => e.code === code)?.screen ?? code;
  return h(
    'section',
    { class: 'progress-box', id: 'progress' },
    h('div', { class: 'group-head' }, h('h2', null, 'Прогресс'), h('span', { class: 'plus-badge' }, 'Повтор+')),
    any
      ? h(
          'figure',
          { class: 'chart-mini' },
          svg(`<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Доля чистых повторений по неделям"><line x1="0" x2="${W}" y1="${H - 22}" y2="${H - 22}" stroke="var(--line)"/>${bars}</svg>`),
          h('figcaption', { class: 'muted' }, 'Доля повторений без ошибок по неделям (подписи — понедельник недели)'),
        )
      : h('p', { class: 'muted' }, 'За последние 8 недель подходов на повторения не было.'),
    best.length
      ? h(
          'div',
          { class: 'records' },
          h('h3', null, 'Лучшие подходы'),
          h('ul', null, ...best.map((b) => h('li', null, h('span', null, exerciseName(b.exercise)), h('b', null, b.hold ? formatDuration(b.value) : String(b.value)), h('small', { class: 'muted' }, humanDate(b.at))))),
        )
      : null,
    h(
      'div',
      { class: 'records' },
      h('h3', null, 'Частые подсказки за 30 дней'),
      errs.length
        ? h('ul', null, ...errs.map((e) => h('li', null, h('span', null, screenText(e.code)), h('b', null, String(e.count)))))
        : h('p', { class: 'muted' }, recent.size ? 'Подсказок не было — техника в порядке.' : 'За 30 дней подходов не было.'),
    ),
  );
}

/** Столбики за последние 7 дней: высота — все повторения, тёмная часть — чистые. */
function chart(sets: SetRecord[]): SVGElement {
  const days = dailyStats(sets, 7);
  const max = Math.max(10, ...days.map((d) => d.total));
  const W = 320;
  const H = 150;
  const bw = 28;
  const gap = (W - 7 * bw) / 8;
  const bars = days
    .map((d, i) => {
      const x = gap + i * (bw + gap);
      const th = (d.total / max) * (H - 40);
      const ch = (d.clean / max) * (H - 40);
      const wd = WEEKDAYS[new Date(d.date + 'T12:00:00').getDay()];
      // в разметку попадают только числа: Number() отсекает любой текст, даже если запись в базе испорчена
      const total = Number(d.total) || 0;
      return `<rect x="${x}" y="${H - 22 - th}" width="${bw}" height="${th}" rx="4" fill="var(--bar-light)"/>
        <rect x="${x}" y="${H - 22 - ch}" width="${bw}" height="${ch}" rx="4" fill="var(--accent)"/>
        ${total ? `<text x="${x + bw / 2}" y="${H - 27 - th}" text-anchor="middle" class="chart-num">${total}</text>` : ''}
        <text x="${x + bw / 2}" y="${H - 5}" text-anchor="middle" class="chart-day">${wd}</text>`;
    })
    .join('');
  return svg(`<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Повторения за неделю"><line x1="0" x2="${W}" y1="${H - 22}" y2="${H - 22}" stroke="var(--line)"/>${bars}</svg>`);
}

export function renderHistory(root: HTMLElement, app: App): () => void {
  const content = h('div', { class: 'history-body' }, h('p', { class: 'muted' }, 'Загружаем…'));
  const view = h(
    'main',
    { class: 'screen history' },
    h('header', { class: 'with-back' }, h('button', { class: 'icon-btn', 'aria-label': 'Назад', onclick: () => app.navigate('/') }, '←'), h('h1', null, 'История')),
    content,
  );
  root.append(view);

  async function load() {
    let sets: SetRecord[];
    let reps: RepRecord[] = [];
    try {
      sets = await listSets();
      reps = await listReps().catch(() => []);
    } catch (e) {
      clear(content);
      content.append(h('p', { class: 'warnline' }, appError(e, 'STORAGE_UNAVAILABLE').message));
      return;
    }
    clear(content);
    if (sets.length === 0) {
      content.append(
        h('section', { class: 'empty' }, h('p', { class: 'big-text' }, 'Здесь появятся твои подходы'), h('button', { class: 'btn primary', onclick: () => app.navigate('/') }, 'Начать тренировку')),
      );
      return;
    }
    content.append(
      h(
        'figure',
        { class: 'chart-box' },
        chart(sets),
        h('figcaption', { class: 'muted' }, 'Повторений за неделю, тёмным — чистые'),
        (() => {
          // те же 7 календарных дней, что и на графике
          const now = new Date();
          const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime();
          const holdMs = sets.filter((s) => isHoldSet(s) && Date.parse(s.startedAt) >= from).reduce((a, s) => a + (s.holdMs ?? 0), 0);
          return holdMs > 0 ? h('figcaption', { class: 'muted', id: 'hold-week' }, `Планка и «стульчик» за неделю: ${formatDuration(holdMs)}`) : null;
        })(),
      ),
      progressBox(sets, reps, app.config),
      h(
        'ul',
        { class: 'setlist' },
        ...sets.map((s) =>
          h('li', null, h('span', { class: 'when' }, humanDate(s.startedAt)), h('span', { class: 'what' }, exerciseName(s.exercise)), h('span', { class: 'count' }, h('b', null, setResult(s).main), setResult(s).rest)),
        ),
      ),
      h(
        'div',
        { class: 'btns column' },
        h(
          'button',
          {
            class: 'btn primary',
            id: 'export',
            onclick: async () => {
              try {
                const blob = await exportCsv(app.config);
                const a = h('a', { href: URL.createObjectURL(blob), download: `povtor-${new Date().toISOString().slice(0, 10)}.csv` });
                document.body.append(a);
                a.click();
                setTimeout(() => {
                  URL.revokeObjectURL(a.href);
                  a.remove();
                }, 1000);
              } catch (e) {
                alert(appError(e, 'STORAGE_UNAVAILABLE').message);
              }
            },
          },
          'Выгрузить CSV',
        ),
        h(
          'button',
          {
            class: 'btn ghost danger',
            onclick: async () => {
              if (!confirm('Удалить всю историю? Это действие нельзя отменить.')) return;
              await clearHistory().catch(() => undefined);
              app.hasHistory = await hasSets();
              void load();
            },
          },
          'Очистить историю',
        ),
      ),
    );
  }
  void load();
  return () => view.remove();
}

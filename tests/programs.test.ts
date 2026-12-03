// Тренировки и прогресс («Повтор+»): цели по уровням, рост нагрузки, ход тренировки, статистика по неделям.
import { describe, expect, it } from 'vitest';
import { isExercise } from '../src/catalog';
import { bestSets, topErrors, weeklyClean } from '../src/history';
import {
  currentStep, estimateMinutes, isFinished, nextState, planFor, programById, PROGRAMS, recordResult, restoreRun, startRun, targetText, verdict,
} from '../src/programs';
import type { RepRecord, SetRecord } from '../src/types';

const start = programById('start')!;

describe('программы', () => {
  it('у всех программ существующие упражнения, разумные цели и уникальные id', () => {
    expect(new Set(PROGRAMS.map((p) => p.id)).size).toBe(PROGRAMS.length);
    for (const p of PROGRAMS) {
      expect(p.blocks.length).toBeGreaterThan(0);
      for (const b of p.blocks) {
        expect(isExercise(b.exercise)).toBe(true);
        expect(b.sets).toBeGreaterThan(0);
        expect(b.target).toBeGreaterThan(0);
      }
      expect(estimateMinutes(p, 1)).toBeGreaterThan(0);
    }
  });

  it('подходы одного упражнения идут подряд, цель растёт с уровнем: +1 повторение, +5 секунд в удержании', () => {
    const l1 = planFor(start, 1);
    expect(l1.map((s) => s.exercise)).toEqual(['squat', 'squat', 'pushup', 'pushup', 'plank', 'plank']);
    expect(l1.map((s) => s.target)).toEqual([10, 10, 5, 5, 20, 20]);
    expect(l1[1]).toMatchObject({ set: 2, sets: 2 });
    const l3 = planFor(start, 3);
    expect(l3.map((s) => s.target)).toEqual([12, 12, 7, 7, 30, 30]);
  });

  it('цель для автотестов заменяет все цели', () => {
    expect(planFor(start, 4, 2).every((s) => s.target === 2)).toBe(true);
  });

  it('цель словами', () => {
    expect(targetText('squat', 1)).toBe('1 повторение');
    expect(targetText('squat', 3)).toBe('3 повторения');
    expect(targetText('squat', 12)).toBe('12 повторений');
    expect(targetText('squat', 21)).toBe('21 повторение');
    expect(targetText('plank', 30)).toBe('0:30');
    expect(targetText('plank', 75)).toBe('1:15');
  });
});

describe('ход тренировки', () => {
  const now = new Date('2026-12-03T18:00:00');

  it('все цели выполнены — следующий уровень', () => {
    const run = startRun(start, undefined, now);
    expect(run.level).toBe(1);
    while (!isFinished(run)) {
      const s = currentStep(run)!;
      recordResult(run, { done: s.target, clean: s.target - 1 });
    }
    const v = verdict(run);
    expect(v).toMatchObject({ total: 6, met: 6, done: 6, allMet: true });
    // доля чистых — только по упражнениям на повторения: (9+9+4+4) / (10+10+5+5)
    expect(v.cleanShare).toBeCloseTo(26 / 30);
    const st = nextState(undefined, v, now);
    expect(st).toEqual({ level: 2, done: 1, lastAt: now.toISOString() });
    expect(startRun(start, st, now).plan[0].target).toBe(11);
  });

  it('недобор или пропуск — уровень не растёт', () => {
    const run = startRun(start, { level: 3, done: 5 }, now);
    recordResult(run, { done: 12, clean: 12 });
    recordResult(run, { done: 9, clean: 9 }); // цель 12 не выполнена
    recordResult(run, { done: 0, clean: 0, skipped: true });
    run.ended = true; // закончили тренировку раньше
    expect(currentStep(run)).toBeNull();
    expect(isFinished(run)).toBe(true);
    const v = verdict(run);
    expect(v).toMatchObject({ total: 6, met: 1, done: 2, allMet: false });
    expect(nextState({ level: 3, done: 5 }, v, now)).toMatchObject({ level: 3, done: 6 });
  });

  it('ни одного подхода — тренировка не засчитывается', () => {
    const run = startRun(start, { level: 2, done: 1, lastAt: 'x' }, now);
    run.ended = true;
    expect(nextState({ level: 2, done: 1, lastAt: 'x' }, verdict(run), now)).toEqual({ level: 2, done: 1, lastAt: 'x' });
  });

  it('результат не может быть отрицательным, а чистых — больше сделанных', () => {
    const run = startRun(start, undefined, now, { restSec: 5, target: 3 });
    expect(run.restSec).toBe(5);
    recordResult(run, { done: -2, clean: 7 });
    expect(run.results[0]).toMatchObject({ done: 0, clean: 0, target: 3 });
  });
});

describe('прогресс', () => {
  const set = (id: string, exercise: SetRecord['exercise'], startedAt: string, total: number, clean: number, holdMs?: number): SetRecord => ({
    id, exercise, startedAt, endedAt: startedAt, totalReps: total, cleanReps: clean, side: 'left', source: 'camera', configVersion: '2.3',
    ...(holdMs !== undefined ? { holdMs, cleanHoldMs: holdMs } : {}),
  });
  const now = new Date('2026-12-03T12:00:00'); // четверг
  const sets = [
    set('a', 'squat', '2026-12-01T10:00:00', 10, 8), // вторник этой недели
    set('b', 'pushup', '2026-12-03T09:00:00', 10, 2), // четверг этой недели
    set('c', 'squat', '2026-11-24T10:00:00', 20, 20), // прошлая неделя
    set('d', 'plank', '2026-12-02T10:00:00', 0, 0, 65000), // удержание в долю не входит
    set('e', 'squat', '2026-09-01T10:00:00', 30, 0), // давно — за пределами 8 недель
  ];

  it('недели начинаются с понедельника, удержания не учитываются', () => {
    const w = weeklyClean(sets, 8, now);
    expect(w).toHaveLength(8);
    expect(w[7]).toEqual({ start: '2026-11-30', total: 20, clean: 10 });
    expect(w[6]).toEqual({ start: '2026-11-23', total: 20, clean: 20 });
    expect(w.slice(0, 6).every((x) => x.total === 0)).toBe(true);
  });

  it('лучший подход по каждому упражнению', () => {
    const best = bestSets(sets);
    expect(best.map((b) => [b.exercise, b.value])).toEqual([
      ['squat', 30],
      ['pushup', 10],
      ['plank', 65000],
    ]);
    expect(best.find((b) => b.exercise === 'plank')?.hold).toBe(true);
  });

  it('частые подсказки — только из выбранных подходов, по убыванию', () => {
    const r = (setId: string, index: number, errors: RepRecord['errors']): RepRecord => ({ setId, index, tStartMs: 0, tEndMs: 1, minAngle: 90, errors });
    const reps = [r('a', 1, ['SQUAT_DEPTH']), r('a', 2, ['SQUAT_DEPTH', 'SQUAT_LEAN']), r('b', 1, ['PUSHUP_HIP_SAG']), r('e', 1, ['SQUAT_LEAN', 'SQUAT_LEAN'])];
    expect(topErrors(reps, new Set(['a', 'b']))).toEqual([
      { code: 'SQUAT_DEPTH', count: 2 },
      { code: 'SQUAT_LEAN', count: 1 },
      { code: 'PUSHUP_HIP_SAG', count: 1 },
    ]);
  });
});

describe('исправления после проверки', () => {
  const now = new Date('2026-12-03T18:00:00');

  it('подход без единого повторения не делает тренировку пройденной', () => {
    const run = startRun(start, undefined, now);
    recordResult(run, { done: 0, clean: 0 });
    run.ended = true;
    const v = verdict(run);
    expect(v.done).toBe(0);
    expect(nextState(undefined, v, now)).toEqual({ level: 1, done: 0, lastAt: undefined });
  });

  it('ход тренировки переживает перезагрузку, испорченные и уже засчитанные — нет', () => {
    const run = startRun(start, { level: 2, done: 1 }, now);
    recordResult(run, { done: 11, clean: 9 });
    const back = restoreRun(JSON.stringify(run));
    expect(back).not.toBeNull();
    expect(back?.index).toBe(1);
    expect(currentStep(back!)?.target).toBe(11);
    expect(restoreRun(null)).toBeNull();
    expect(restoreRun('{не json')).toBeNull();
    expect(restoreRun(JSON.stringify({ ...run, programId: 'nope' }))).toBeNull();
    expect(restoreRun(JSON.stringify({ ...run, index: 5 }))).toBeNull(); // результатов меньше, чем шагов пройдено
    expect(restoreRun(JSON.stringify({ ...run, saved: true }))).toBeNull(); // итог уже показан, уровень записан
  });

  it('подсказки удержаний попадают в частые подсказки', () => {
    const plank: SetRecord = {
      id: 'p', exercise: 'plank', startedAt: '2026-12-02T10:00:00', endedAt: '2026-12-02T10:01:00', totalReps: 0, cleanReps: 0,
      holdMs: 40000, cleanHoldMs: 30000, side: 'left', source: 'camera', configVersion: '2.3', holdErrors: { PLANK_SAG: 2 },
    };
    expect(topErrors([], new Set(['p']), 3, [plank])).toEqual([{ code: 'PLANK_SAG', count: 2 }]);
    expect(topErrors([], new Set(), 3, [plank])).toEqual([]);
  });

  it('недели верны и при переходе на летнее время', () => {
    const prevTz = process.env.TZ;
    process.env.TZ = 'Europe/Berlin'; // 29.03.2026 часы переводят вперёд
    try {
      const s: SetRecord = { id: 'x', exercise: 'squat', startedAt: new Date(2026, 2, 30, 10).toISOString(), endedAt: new Date(2026, 2, 30, 10).toISOString(), totalReps: 5, cleanReps: 5, side: 'left', source: 'camera', configVersion: '2.3' };
      const w = weeklyClean([s], 8, new Date(2026, 4, 15, 12));
      const hit = w.find((x) => x.total > 0);
      expect(hit?.start).toBe('2026-03-30');
    } finally {
      process.env.TZ = prevTz;
    }
  });
});

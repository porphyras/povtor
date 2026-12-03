// Тренировки: шаблоны из нескольких упражнений, цели по уровням, рост нагрузки и ход одной тренировки.
// Это первая часть «Повтор+»: на время пилота бесплатно.
import { CATALOG } from './catalog';
import type { Exercise } from './types';

/** Блок тренировки: несколько подходов одного упражнения подряд, чтобы не переставлять телефон между ними. */
export interface ProgramBlock {
  exercise: Exercise;
  sets: number;
  /** Цель на первом уровне: повторения или секунды в позе (для планки и «стульчика»). */
  target: number;
}

export interface Program {
  id: string;
  name: string;
  description: string;
  /** Что понадобится, кроме телефона. */
  equipment?: string;
  restSec: number;
  blocks: ProgramBlock[];
}

export const PROGRAMS: Program[] = [
  {
    id: 'start',
    name: 'Начало',
    description: 'Три базовых упражнения без инвентаря. Для первых недель.',
    restSec: 60,
    blocks: [
      { exercise: 'squat', sets: 2, target: 10 },
      { exercise: 'pushup', sets: 2, target: 5 },
      { exercise: 'plank', sets: 2, target: 20 },
    ],
  },
  {
    id: 'legs',
    name: 'Ноги',
    description: 'Приседания, выпады, мост и «стульчик» у стены.',
    restSec: 60,
    blocks: [
      { exercise: 'squat', sets: 3, target: 12 },
      { exercise: 'lunge', sets: 2, target: 10 },
      { exercise: 'bridge', sets: 3, target: 12 },
      { exercise: 'wallsit', sets: 2, target: 30 },
    ],
  },
  {
    id: 'core',
    name: 'Руки и пресс',
    description: 'Отжимания, скручивания и планка без инвентаря.',
    restSec: 60,
    blocks: [
      { exercise: 'pushup', sets: 3, target: 8 },
      { exercise: 'crunch', sets: 3, target: 15 },
      { exercise: 'plank', sets: 2, target: 30 },
    ],
  },
  {
    id: 'dumbbells',
    name: 'С гантелями',
    description: 'Руки и плечи: сгибания, жим над головой и разведения.',
    equipment: 'гантели',
    restSec: 60,
    blocks: [
      { exercise: 'curl', sets: 3, target: 12 },
      { exercise: 'press', sets: 3, target: 10 },
      { exercise: 'raise', sets: 3, target: 12 },
    ],
  },
  {
    id: 'pushups',
    name: 'Норматив: отжимания',
    description: 'Четыре подхода отжиманий. Для подготовки к нормативу по физкультуре.',
    restSec: 90,
    blocks: [{ exercise: 'pushup', sets: 4, target: 8 }],
  },
];

export const programById = (id: string): Program | undefined => PROGRAMS.find((p) => p.id === id);

/** Состояние программы у пользователя: уровень и сколько тренировок пройдено. Хранится в настройках. */
export interface ProgramState {
  level: number;
  done: number;
  lastAt?: string;
}
export const FRESH: ProgramState = { level: 1, done: 0 };

export const isHoldExercise = (ex: Exercise) => CATALOG[ex].kind === 'hold';
/** Насколько растёт цель за уровень: +1 повторение или +5 секунд. */
export const stepIncrement = (ex: Exercise) => (isHoldExercise(ex) ? 5 : 1);

export function blockTarget(block: ProgramBlock, level: number): number {
  return block.target + (Math.max(1, Math.floor(level)) - 1) * stepIncrement(block.exercise);
}

export interface PlanStep {
  exercise: Exercise;
  target: number;
  /** Номер подхода внутри блока и сколько их в блоке: «подход 2 из 3». */
  set: number;
  sets: number;
}

export function planFor(program: Program, level: number, targetOverride?: number | null): PlanStep[] {
  const out: PlanStep[] = [];
  for (const b of program.blocks) {
    const target = targetOverride ?? blockTarget(b, level);
    for (let i = 1; i <= b.sets; i++) out.push({ exercise: b.exercise, target, set: i, sets: b.sets });
  }
  return out;
}

/** Примерная длительность в минутах: 3 с на повторение, 30 с на подготовку каждого подхода, отдых между подходами. */
export function estimateMinutes(program: Program, level: number): number {
  const plan = planFor(program, level);
  const work = plan.reduce((s, st) => s + (isHoldExercise(st.exercise) ? st.target : st.target * 3) + 30, 0);
  const rest = Math.max(0, plan.length - 1) * program.restSec;
  return Math.max(1, Math.round((work + rest) / 60));
}

export interface StepResult {
  exercise: Exercise;
  target: number;
  /** Сделано: повторения или целые секунды в позе. */
  done: number;
  /** Без ошибок: чистые повторения или секунды без ошибок. */
  clean: number;
  skipped: boolean;
}

/** Ход одной тренировки. Живёт в памяти приложения, пока идут подходы и отдых. */
export interface WorkoutRun {
  programId: string;
  level: number;
  plan: PlanStep[];
  index: number;
  results: StepResult[];
  restSec: number;
  startedAt: string;
  /** Тренировку закончили раньше, кнопкой «Закончить тренировку». */
  ended: boolean;
  /** Уровень уже записан в настройки: экран итога не должен повысить его дважды. */
  saved: boolean;
}

export function startRun(program: Program, state: ProgramState | undefined, now: Date, opts: { restSec?: number | null; target?: number | null } = {}): WorkoutRun {
  const level = Math.max(1, state?.level ?? 1);
  return {
    programId: program.id,
    level,
    plan: planFor(program, level, opts.target),
    index: 0,
    results: [],
    restSec: opts.restSec ?? program.restSec,
    startedAt: now.toISOString(),
    ended: false,
    saved: false,
  };
}

export const currentStep = (run: WorkoutRun): PlanStep | null => (run.ended ? null : run.plan[run.index] ?? null);
export const isFinished = (run: WorkoutRun) => run.ended || run.index >= run.plan.length;

/** Записывает результат текущего подхода и переходит к следующему. */
export function recordResult(run: WorkoutRun, r: { done: number; clean: number; skipped?: boolean }): void {
  const step = currentStep(run);
  if (!step) return;
  run.results.push({ exercise: step.exercise, target: step.target, done: Math.max(0, r.done), clean: Math.max(0, Math.min(r.clean, r.done)), skipped: !!r.skipped });
  run.index += 1;
}

export interface Verdict {
  total: number; // подходов в плане
  met: number; // подходов с выполненной целью
  done: number; // подходов, которые начинали (не пропущены)
  allMet: boolean;
  /** Доля чистых повторений по упражнениям на повторения; null, если таких подходов не было. */
  cleanShare: number | null;
}

export function verdict(run: WorkoutRun): Verdict {
  const total = run.plan.length;
  const met = run.results.filter((r) => !r.skipped && r.done >= r.target).length;
  // подход считается сделанным, если в нём есть хоть одно повторение или секунда в позе
  const done = run.results.filter((r) => !r.skipped && r.done > 0).length;
  const reps = run.results.filter((r) => !r.skipped && !isHoldExercise(r.exercise));
  const sum = reps.reduce((s, r) => s + r.done, 0);
  const clean = reps.reduce((s, r) => s + r.clean, 0);
  return { total, met, done, allMet: met === total && total > 0, cleanShare: sum > 0 ? clean / sum : null };
}

/** Новое состояние программы после тренировки: выполнил все цели — следующий уровень. */
export function nextState(prev: ProgramState | undefined, v: Verdict, now: Date): ProgramState {
  const p = prev ?? FRESH;
  return { level: v.allMet ? p.level + 1 : p.level, done: p.done + (v.done > 0 ? 1 : 0), lastAt: v.done > 0 ? now.toISOString() : p.lastAt };
}

/** «10 повторений» или «0:30» — цель подхода словами для экрана. */
export function targetText(ex: Exercise, target: number): string {
  if (isHoldExercise(ex)) return `${Math.floor(target / 60)}:${String(target % 60).padStart(2, '0')}`;
  const m10 = target % 10;
  const m100 = target % 100;
  const word = m10 === 1 && m100 !== 11 ? 'повторение' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'повторения' : 'повторений';
  return `${target} ${word}`;
}

/** Восстанавливает ход тренировки из сохранённой строки (после перезагрузки страницы). Испорченное — null. */
export function restoreRun(json: string | null): WorkoutRun | null {
  if (!json) return null;
  try {
    const r = JSON.parse(json) as WorkoutRun;
    const ok =
      !!r &&
      typeof r.programId === 'string' &&
      !!programById(r.programId) &&
      Array.isArray(r.plan) &&
      r.plan.length > 0 &&
      r.plan.every((s) => s && s.exercise in CATALOG && Number.isFinite(s.target) && s.target > 0) &&
      Number.isInteger(r.index) &&
      r.index >= 0 &&
      r.index <= r.plan.length &&
      Array.isArray(r.results) &&
      r.results.length === r.index &&
      Number.isFinite(r.restSec) &&
      typeof r.startedAt === 'string';
    return ok && !r.saved ? { ...r, ended: !!r.ended, saved: false } : null;
  } catch {
    return null;
  }
}

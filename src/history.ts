// Чистые функции для истории: проверка подхода перед сохранением, CSV, статистика по дням.
import { CATALOG, exerciseName, formatDuration, isExercise } from './catalog';
import type { AppConfig } from './config';
import type { ErrorCode, RepRecord, SetRecord } from './types';

/** Подход на удержание (планка, «стульчик»): вместо повторений — время в позе. */
export const isHoldSet = (s: SetRecord) => isExercise(s.exercise) && CATALOG[s.exercise].kind === 'hold';

/** Возвращает список нарушений; пустой список — данные можно сохранять. */
export function validateSet(set: SetRecord, reps: RepRecord[], config: AppConfig): string[] {
  const p: string[] = [];
  if (typeof set.id !== 'string' || set.id.length < 8) p.push('id');
  if (!isExercise(set.exercise)) p.push('exercise');
  const st = Date.parse(set.startedAt);
  const en = Date.parse(set.endedAt);
  if (Number.isNaN(st) || Number.isNaN(en) || en < st) p.push('startedAt/endedAt');
  if (isHoldSet(set)) {
    if (set.totalReps !== 0 || set.cleanReps !== 0) p.push('totalReps/cleanReps у удержания');
    if (!(typeof set.holdMs === 'number' && set.holdMs >= 1000 && set.holdMs <= config.set.maxDurationMs)) p.push('holdMs');
    if (!(typeof set.cleanHoldMs === 'number' && set.cleanHoldMs >= 0 && set.cleanHoldMs <= (set.holdMs ?? 0))) p.push('cleanHoldMs');
  } else {
    if (!Number.isInteger(set.totalReps) || set.totalReps < 1 || set.totalReps > config.set.maxReps) p.push('totalReps');
    if (!Number.isInteger(set.cleanReps) || set.cleanReps < 0 || set.cleanReps > set.totalReps) p.push('cleanReps');
  }
  if (set.side !== 'left' && set.side !== 'right') p.push('side');
  if (set.source !== 'camera' && set.source !== 'file') p.push('source');
  if (typeof set.configVersion !== 'string' || !set.configVersion) p.push('configVersion');
  if (reps.length !== set.totalReps) p.push('reps.length != totalReps');
  if (reps.filter((r) => r.errors.length === 0).length !== set.cleanReps) p.push('cleanReps != чистых повторений');
  const allowed = new Set(config.errors.filter((e) => e.exercise === set.exercise).map((e) => e.code));
  reps.forEach((r, i) => {
    if (r.setId !== set.id) p.push(`reps[${i}].setId`);
    if (r.index !== i + 1) p.push(`reps[${i}].index`);
    if (!(r.tStartMs >= 0 && r.tStartMs < r.tEndMs)) p.push(`reps[${i}].tStartMs/tEndMs`);
    if (!(r.minAngle >= 0 && r.minAngle <= 180)) p.push(`reps[${i}].minAngle`);
    if (!Array.isArray(r.errors) || r.errors.some((c) => !allowed.has(c))) p.push(`reps[${i}].errors`);
  });
  return p;
}

export function countErrors(reps: { errors: ErrorCode[] }[]): Partial<Record<ErrorCode, number>> {
  const out: Partial<Record<ErrorCode, number>> = {};
  for (const r of reps) for (const e of r.errors) out[e] = (out[e] ?? 0) + 1;
  return out;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const localDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const localTime = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Ячейка CSV. Текст, который начинается с =, +, -, @ или служебного символа, Excel принял бы за формулу,
 *  поэтому перед ним ставится апостроф. Числа не трогаем. */
export function csvCell(v: string | number): string {
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Запись из базы похожа на настоящий подход: при чтении отбрасываем испорченные и чужие записи,
 *  чтобы они не попали ни в график, ни в выгрузку. */
export function isSaneSet(s: unknown): s is SetRecord {
  const r = s as SetRecord;
  const int = (n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 100000;
  const optMs = (n: unknown) => n === undefined || (typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 24 * 3600 * 1000);
  return (
    !!r &&
    typeof r === 'object' &&
    typeof r.id === 'string' &&
    isExercise(r.exercise) &&
    typeof r.startedAt === 'string' &&
    !Number.isNaN(Date.parse(r.startedAt)) &&
    typeof r.endedAt === 'string' &&
    !Number.isNaN(Date.parse(r.endedAt)) &&
    int(r.totalReps) &&
    int(r.cleanReps) &&
    optMs(r.holdMs) &&
    optMs(r.cleanHoldMs) &&
    typeof r.configVersion === 'string'
  );
}

/** CSV для Excel: UTF-8 с BOM, разделитель «;». */
export function toCsv(sets: SetRecord[], repsBySet: Map<string, RepRecord[]>, config: AppConfig): string {
  const head = ['Дата', 'Время', 'Упражнение', 'Повторений', 'Чистых', 'В позе, с', 'Без ошибок, с', 'Ошибки', 'Длительность, с', 'Версия настроек'];
  const rows = sets.map((s) => {
    const errs = isHoldSet(s) ? s.holdErrors ?? {} : countErrors(repsBySet.get(s.id) ?? []);
    const errText = Object.entries(errs)
      .map(([code, n]) => `${config.errors.find((e) => e.code === code)?.screen ?? code}: ${n}`)
      .join(', ');
    const dur = Math.round((Date.parse(s.endedAt) - Date.parse(s.startedAt)) / 1000);
    const hold = isHoldSet(s);
    const sec = (ms?: number) => (hold && typeof ms === 'number' ? Math.round(ms / 1000) : '');
    return [localDate(s.startedAt), localTime(s.startedAt), exerciseName(s.exercise), hold ? '' : s.totalReps, hold ? '' : s.cleanReps, sec(s.holdMs), sec(s.cleanHoldMs), errText, dur, s.configVersion];
  });
  return '\uFEFF' + [head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

export interface DayStat {
  date: string; // YYYY-MM-DD, местное время
  total: number;
  clean: number;
}

/** Сумма повторений по дням за последние days дней (включая сегодня). */
export function dailyStats(sets: SetRecord[], days: number, now = new Date()): DayStat[] {
  const out: DayStat[] = [];
  const index = new Map<string, DayStat>();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const stat = { date: key, total: 0, clean: 0 };
    out.push(stat);
    index.set(key, stat);
  }
  for (const s of sets) {
    const stat = index.get(localDate(s.startedAt));
    if (stat) {
      stat.total += s.totalReps;
      stat.clean += s.cleanReps;
    }
  }
  return out;
}

/** Короткая строка результата для списка: «12, чистых 9» или «1:05, без ошибок 0:52». */
export function setResult(s: SetRecord): { main: string; rest: string } {
  if (isHoldSet(s)) return { main: formatDuration(s.holdMs ?? 0), rest: `, без ошибок ${formatDuration(s.cleanHoldMs ?? 0)}` };
  return { main: String(s.totalReps), rest: `, чистых ${s.cleanReps}` };
}

// ---------- прогресс ----------
export interface WeekStat {
  /** Понедельник недели, YYYY-MM-DD по местному времени. */
  start: string;
  total: number;
  clean: number;
}

/** Повторения и чистые повторения по неделям (с понедельника), последние weeks недель, старые слева. */
export function weeklyClean(sets: SetRecord[], weeks: number, now = new Date()): WeekStat[] {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const out: WeekStat[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - i * 7);
    out.push({ start: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, total: 0, clean: 0 });
  }
  const first = new Date(out[0].start + 'T00:00:00').getTime();
  for (const s of sets) {
    if (isHoldSet(s)) continue;
    const t = new Date(localDate(s.startedAt) + 'T00:00:00').getTime();
    if (t < first) continue;
    // считаем целыми днями: при переводе часов в сутках 23 или 25 часов, и деление миллисекунд сдвинуло бы неделю
    const idx = Math.floor(Math.round((t - first) / 86400000) / 7);
    const w = out[idx];
    if (w) {
      w.total += s.totalReps;
      w.clean += s.cleanReps;
    }
  }
  return out;
}

export interface BestSet {
  exercise: SetRecord['exercise'];
  hold: boolean;
  /** Повторения в подходе или миллисекунды в позе. */
  value: number;
  at: string;
}

/** Лучший подход по каждому упражнению — в порядке каталога. */
export function bestSets(sets: SetRecord[]): BestSet[] {
  const best = new Map<string, BestSet>();
  for (const s of sets) {
    const hold = isHoldSet(s);
    const value = hold ? s.holdMs ?? 0 : s.totalReps;
    const cur = best.get(s.exercise);
    if (value > 0 && (!cur || value > cur.value)) best.set(s.exercise, { exercise: s.exercise, hold, value, at: s.startedAt });
  }
  return Object.keys(CATALOG)
    .map((ex) => best.get(ex))
    .filter((b): b is BestSet => !!b);
}

/** Самые частые подсказки из выбранных подходов: по повторениям и по удержаниям (планка, «стульчик»). */
export function topErrors(reps: RepRecord[], setIds: Set<string>, n = 3, sets: SetRecord[] = []): { code: ErrorCode; count: number }[] {
  const counts = new Map<ErrorCode, number>();
  for (const r of reps) {
    if (!setIds.has(r.setId)) continue;
    for (const c of r.errors) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  for (const s of sets) {
    if (!setIds.has(s.id) || !s.holdErrors) continue;
    for (const [c, k] of Object.entries(s.holdErrors)) if (Number.isFinite(k) && (k as number) > 0) counts.set(c as ErrorCode, (counts.get(c as ErrorCode) ?? 0) + (k as number));
  }
  return [...counts.entries()]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, n);
}

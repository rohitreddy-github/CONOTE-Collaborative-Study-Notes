/**
 * Leitner box scheduling: 5 boxes. "again" sends a card back to box 1, "good" moves it up one box,
 * "easy" moves it up two. A card in box n is due 2^(n-1) days later (1, 2, 4, 8, 16).
 */
export const LEITNER_GRADES = ['again', 'good', 'easy'] as const;
export type LeitnerGrade = (typeof LEITNER_GRADES)[number];

export const LEITNER_MAX_BOX = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

export function nextBox(box: number, grade: LeitnerGrade): number {
  if (grade === 'again') return 1;
  const step = grade === 'good' ? 1 : 2;
  return Math.min(LEITNER_MAX_BOX, Math.max(1, box) + step);
}

export function intervalDays(box: number): number {
  const clamped = Math.min(LEITNER_MAX_BOX, Math.max(1, box));
  return 2 ** (clamped - 1);
}

export function scheduleReview(
  box: number,
  grade: LeitnerGrade,
  now: Date = new Date(),
): { box: number; dueAt: Date } {
  const box2 = nextBox(box, grade);
  return { box: box2, dueAt: new Date(now.getTime() + intervalDays(box2) * DAY_MS) };
}

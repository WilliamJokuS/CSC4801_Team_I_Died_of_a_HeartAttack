import { LIMITS } from './formLimits'

/**
 * A skill's length as the backend checks it: after trimming and lowercasing. Lowercasing
 * can make text longer (e.g. 'İ' becomes 'i̇', two characters), so the typed length
 * isn't enough.
 */
export function skillLength(text: string): number {
  return text.trim().toLowerCase().length
}

/** Shortens a skill until its lowercased length fits the limit, without splitting a character. */
export function clipSkill(text: string, maxLength: number = LIMITS.skillMaxLength): string {
  const chars = Array.from(text.trim())
  while (chars.length > 0 && chars.join('').toLowerCase().length > maxLength) {
    chars.pop()
  }
  return chars.join('').trim()
}

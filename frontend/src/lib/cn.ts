import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/**
 * Class-name helper every shadcn component depends on: merges conditional
 * classes and resolves conflicting Tailwind utilities (last one wins).
 *
 * Deliberately domain-free — `imported/` is allowed to import this and nothing
 * else of ours (see scripts/lint-arch.mjs).
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

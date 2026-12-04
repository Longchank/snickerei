/**
 * Names for copies (owner report 2026-12-04: copying a copy gave
 * "Regel (kopia) (kopia) (kopia)"). A copy is "<name> (kopia)", the next
 * copy of the same thing "(kopia 2)", "(kopia 3)" …; copying a copy starts
 * from the original name, so the suffix never piles up. Same for "(spegel)".
 */
const SUFFIX = / \((?:kopia|spegel)(?: \d+)?\)$/

/** The name without any "(kopia)" / "(spegel N)" endings */
export function baseName(name: string): string {
  let n = name
  while (SUFFIX.test(n)) n = n.replace(SUFFIX, '')
  return n
}

/** A free name for a copy of `name`, given the names already in use */
export function copyName(name: string, taken: Iterable<string>, kind: 'kopia' | 'spegel' = 'kopia'): string {
  const used = new Set(taken)
  const base = baseName(name)
  if (!used.has(`${base} (${kind})`)) return `${base} (${kind})`
  for (let n = 2; ; n++) if (!used.has(`${base} (${kind} ${n})`)) return `${base} (${kind} ${n})`
}

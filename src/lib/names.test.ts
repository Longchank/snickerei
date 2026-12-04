import { describe, expect, it } from 'vitest'
import { baseName, copyName } from './names'

describe('copy names', () => {
  it('never piles up "(kopia)"', () => {
    expect(baseName('Regel (kopia) (kopia 2) (spegel)')).toBe('Regel')
    expect(copyName('Regel', [])).toBe('Regel (kopia)')
    expect(copyName('Regel (kopia)', ['Regel', 'Regel (kopia)'])).toBe('Regel (kopia 2)')
    expect(copyName('Regel (kopia 2)', ['Regel', 'Regel (kopia)', 'Regel (kopia 2)'])).toBe('Regel (kopia 3)')
    expect(copyName('Ben (kopia)', ['Ben (kopia)'], 'spegel')).toBe('Ben (spegel)')
  })
})

describe('old piled-up names', () => {
  it('are tidied when a project loads', async () => {
    const { normalizeProject } = await import('./store')
    const part = (id: string, name: string) => ({ id, name, profileId: 'konstruktion-45x95', length: 500, position: [0, 0, 0], rotation: [0, 0, 0] })
    const p = normalizeProject({
      parts: [part('a', 'Regel'), part('b', 'Regel (kopia)'), part('c', 'Regel (kopia) (kopia)'), part('d', 'Regel (kopia) (kopia) (kopia)')],
      groups: [{ id: 'g', name: 'Ram (kopia) (kopia)' }],
      screwsByHand: true,
    } as never)
    expect(p.parts.map((x) => x.name)).toEqual(['Regel', 'Regel (kopia)', 'Regel (kopia 2)', 'Regel (kopia 3)'])
    expect(p.groups[0].name).toBe('Ram (kopia)')
  })
})

describe('store: copying a copy', () => {
  it('numbers the copies instead of piling up "(kopia)"', async () => {
    const { useStore } = await import('./store')
    const s = useStore.getState
    s().newProject()
    s().setMode('skissa')
    s().addPart('konstruktion-45x95')
    const name = s().project.parts[0].name
    s().select([s().project.parts[0].id])
    s().duplicateSelection() // the copy is selected now
    s().duplicateSelection() // a copy of the copy
    s().duplicateSelection()
    expect(s().project.parts.map((p) => p.name)).toEqual([name, `${name} (kopia)`, `${name} (kopia 2)`, `${name} (kopia 3)`])
  })
})

import { describe, expect, it } from 'vitest'
import {
  HISTORY_LIMIT, emailWarning, hasManualEdit, initHistory, moveKey, phoneWarning, pruneLevels, pushHistory,
  redoHistory, removeKeyAt, renameSkillLevel, syncKeys, undoHistory,
} from './cvEditing'

describe('undo/redo history', () => {
  it('undoes and redoes in order, and a new edit clears redo', () => {
    let h = initHistory('a')
    h = pushHistory(h, 'b')
    h = pushHistory(h, 'c')
    h = undoHistory(h)
    expect(h.present).toBe('b')
    h = undoHistory(h)
    expect(h.present).toBe('a')
    expect(undoHistory(h)).toBe(h)
    h = redoHistory(h)
    expect(h.present).toBe('b')
    h = pushHistory(h, 'x')
    expect(h.future).toEqual([])
    expect(redoHistory(h)).toBe(h)
  })

  it('merges a typing burst into one step but never the first edit', () => {
    let h = initHistory('')
    h = pushHistory(h, 'H', true)
    h = pushHistory(h, 'He', true)
    h = pushHistory(h, 'Hel', true)
    expect(h.past).toEqual([''])
    expect(undoHistory(h).present).toBe('')
  })

  it(`keeps at most ${HISTORY_LIMIT} steps`, () => {
    let h = initHistory(0)
    for (let i = 1; i <= 80; i++) h = pushHistory(h, i)
    expect(h.past).toHaveLength(HISTORY_LIMIT)
    expect(h.past[0]).toBe(80 - HISTORY_LIMIT)
  })
})

describe('stable list keys', () => {
  it('keeps keys attached to items through remove and move', () => {
    const keys = syncKeys([], 3)
    expect(new Set(keys).size).toBe(3)
    const [a, b, c] = keys
    expect(removeKeyAt(keys, 1)).toEqual([a, c])
    expect(moveKey(keys, 0, 1)).toEqual([b, a, c])
    expect(moveKey(keys, 0, -1)).toBe(keys)
    expect(syncKeys(keys, 3)).toBe(keys)
    expect(syncKeys(keys, 4).slice(0, 3)).toEqual(keys)
  })
})

describe('skill levels', () => {
  it('moves the level to a renamed skill', () => {
    expect(renameSkillLevel({ Pyhton: 4, SQL: 2 }, 'Pyhton', 'Python')).toEqual({ Python: 4, SQL: 2 })
    expect(renameSkillLevel({ A: 1, B: 5 }, 'A', 'B')).toEqual({ B: 5 })
    expect(renameSkillLevel(undefined, 'A', 'B')).toEqual({})
  })

  it('drops levels of removed skills', () => {
    expect(pruneLevels({ Python: 4, Java: 3 }, ['Python'])).toEqual({ Python: 4 })
  })
})

describe('soft contact validation', () => {
  it('warns on malformed values but accepts empty and valid ones', () => {
    expect(emailWarning('')).toBeFalsy()
    expect(emailWarning('ten@vidu.vn')).toBeFalsy()
    expect(emailWarning('ten@vidu')).toBeTruthy()
    expect(phoneWarning('0901 234 567')).toBeFalsy()
    expect(phoneWarning('+84 (90) 123-4567')).toBeFalsy()
    expect(phoneWarning('abc')).toBeTruthy()
  })
})

describe('suggestion guard', () => {
  it('flags only values typed by hand', () => {
    const original = ['Viết API']
    const ai = ['Thiết kế REST API']
    expect(hasManualEdit(original, original, [ai])).toBe(false)
    expect(hasManualEdit(ai, original, [ai])).toBe(false)
    expect(hasManualEdit(['Tự viết lại'], original, [ai])).toBe(true)
    expect(hasManualEdit('', undefined, [])).toBe(true)
    expect(hasManualEdit(undefined, undefined, [])).toBe(false)
  })
})

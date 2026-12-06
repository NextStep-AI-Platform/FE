import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { initHistory, pushHistory, redoHistory, undoHistory, type History } from '../lib/cvEditing'

/** Edits closer together than this are one undo step (a typing burst). */
const MERGE_MS = 800

type Update<T> = T | ((current: T) => T)

/** State with undo/redo (max 50 steps). `set(v, { step: true })` always records a separate step. */
export function useCvHistory<T>(initial: T | (() => T)) {
  const [h, setH] = useState<History<T>>(() => initHistory(typeof initial === 'function' ? (initial as () => T)() : initial))
  const lastAt = useRef(0)

  const set = useCallback((next: Update<T>, opts?: { step?: boolean }) => {
    const now = Date.now()
    const merge = !opts?.step && now - lastAt.current < MERGE_MS
    lastAt.current = opts?.step ? 0 : now
    setH(s => pushHistory(s, typeof next === 'function' ? (next as (c: T) => T)(s.present) : next, merge))
  }, [])
  const reset = useCallback((value: T) => { lastAt.current = 0; setH(initHistory(value)) }, [])
  const undo = useCallback(() => { lastAt.current = 0; setH(undoHistory) }, [])
  const redo = useCallback(() => { lastAt.current = 0; setH(redoHistory) }, [])

  return { value: h.present, set, reset, undo, redo, canUndo: h.past.length > 0, canRedo: h.future.length > 0 }
}

/**
 * Ctrl/Cmd+Z = undo, Ctrl/Cmd+Shift+Z or Ctrl+Y = redo, while `enabled`.
 * With `scope`, only when focus is inside it (or nowhere), so other text boxes keep native undo.
 */
export function useUndoShortcuts(undo: () => void, redo: () => void, enabled = true, scope?: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const target = e.target as Node | null
      if (scope && target !== document.body && !scope.current?.contains(target)) return
      const k = e.key.toLowerCase()
      if (k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() }
      else if (k === 'y') { e.preventDefault(); redo() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo, enabled, scope])
}

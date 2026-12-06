import { useEffect } from 'react'
import { MIN_VIEW_MS, requestFeedbackPrompt } from '../lib/usageFeedback'

/**
 * Once the analysis result has been on screen for MIN_VIEW_MS, leaving the page
 * (another route or another analysis) asks the app-level host to show the rating popup.
 */
export function useFeedbackOnLeave(analysisId: string | undefined, ready: boolean) {
  useEffect(() => {
    if (!analysisId || !ready) return
    let viewed = false
    const timer = window.setTimeout(() => { viewed = true }, MIN_VIEW_MS)
    return () => {
      window.clearTimeout(timer)
      if (viewed) requestFeedbackPrompt(analysisId)
    }
  }, [analysisId, ready])
}

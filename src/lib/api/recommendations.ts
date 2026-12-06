import type { JobEvidence } from '../jobEvidence'
import { apiRequest } from './client'

export interface CompanySuggestion extends JobEvidence {
  company: string
  title: string
  location: string | null
  source: string
  sourceUrl: string
  sourceJobId: string
  skills: string[]
  postedAt: string | null
  description: string | null
  attribution: string
  observedAt: string
  verifiedAt: string | null
  expiresAt: string | null
  why: string[]
}

export interface CompanySuggestionsResponse {
  catalogVersion: string | null
  status: 'disabled' | 'empty' | 'available'
  emptyReason?: 'no_verified_jobs' | 'no_role_match' | null
  items: CompanySuggestion[]
}

export const getCompanySuggestions = (analysisId: string) =>
  apiRequest<CompanySuggestionsResponse>(`/recommendations/companies?analysisId=${encodeURIComponent(analysisId)}`)

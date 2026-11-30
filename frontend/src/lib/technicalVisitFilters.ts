import type { TechnicalVisitQuery } from '../api/technicalVisits'

export const technicalVisitFilterKeys = ['reference', 'ticket', 'customer_id', 'circuit_id', 'department_id', 'responsible_id', 'from', 'to'] as const

/** Visit dates are plain calendar days, so `from`/`to` travel as typed (inclusive) with no time-zone conversion. */
export function technicalVisitQuery(params: URLSearchParams): { query: TechnicalVisitQuery; error: string | null } {
  const query: TechnicalVisitQuery = {}
  for (const key of ['reference', 'ticket', 'from', 'to'] as const) if (params.get(key)) query[key] = params.get(key)!
  for (const key of ['customer_id', 'circuit_id', 'department_id', 'responsible_id'] as const) if (params.get(key)) query[key] = Number(params.get(key))
  const error = query.from && query.to && query.to < query.from ? 'Hasta debe ser igual o posterior a Desde.' : null
  return { query, error }
}

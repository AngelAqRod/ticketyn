import { downloadFile, getJson, getJsonWithTotal, patchJson, postJson } from './client'
import type { Responsible } from '../types/catalog'

interface Person { id: number; name: string | null }
export interface TechnicalVisit {
  id: number; reference: string; ticket_id: number; ticket_reference: string; circuit_id: number; circuit_code: string; customer_name: string
  branch: string; address: string | null; equipment: string | null; visit_date: string; responsible: { id: number; name: string }
  client_representative: string | null; description: string; revision: number
  created_at: string; created_by: Person; updated_at: string | null; updated_by: Person | null
}
export interface TechnicalVisitInput { visit_date: string; department_id: number; responsible_id: number; client_representative: string | null; description: string }
export type TechnicalVisitChanges = Partial<TechnicalVisitInput>
export interface TechnicalVisitNumber { prefix: string; separator: string; padding: number; start_number: number; next_number: number; counter_year: number | null; year: number; preview: string }

export const listTicketVisits = (ticketId: number, signal?: AbortSignal) => getJson<TechnicalVisit[]>(`/api/tickets/${ticketId}/technical-visits?limit=200`, signal)
export const listCircuitVisits = (circuitId: number, signal?: AbortSignal) => getJson<TechnicalVisit[]>(`/api/circuits/${circuitId}/technical-visits?limit=200`, signal)
export const createTechnicalVisit = (ticketId: number, body: TechnicalVisitInput, signal?: AbortSignal) => postJson<TechnicalVisit>(`/api/tickets/${ticketId}/technical-visits`, body, signal)
export const updateTechnicalVisit = (id: number, body: TechnicalVisitChanges, signal?: AbortSignal) => patchJson<TechnicalVisit>(`/api/technical-visits/${id}`, body, signal)
export const downloadTechnicalVisitPdf = (visit: Pick<TechnicalVisit, 'id' | 'reference'>) => downloadFile(`/api/technical-visits/${visit.id}/pdf`, `${visit.reference}.pdf`)
export const listDepartmentResponsibles = (departmentId: number, signal?: AbortSignal) =>
  getJson<Responsible[]>(`/api/responsibles?department_id=${departmentId}&operational_only=true&limit=200`, signal)
export const getTechnicalVisitNumber = (signal?: AbortSignal) => getJson<TechnicalVisitNumber>('/api/settings/technical-visit-number', signal)
export const saveTechnicalVisitNumber = (changes: Partial<Pick<TechnicalVisitNumber, 'prefix' | 'separator' | 'padding' | 'start_number'>>, signal?: AbortSignal) =>
  patchJson<TechnicalVisitNumber>('/api/settings/technical-visit-number', changes, signal)

/** Same filter set for the screen and the PDF report; `limit`/`offset` only apply to the screen. */
export interface TechnicalVisitQuery {
  from?: string; to?: string; customer_id?: number; circuit_id?: number; department_id?: number; responsible_id?: number
  ticket?: string; reference?: string; limit?: number; offset?: number
}
const visitParams = (query: TechnicalVisitQuery) => {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value))
  return params
}
export const listTechnicalVisitsPage = (query: TechnicalVisitQuery, signal?: AbortSignal) =>
  getJsonWithTotal<TechnicalVisit[]>(`/api/technical-visits?${visitParams(query)}`, signal).then(({ data, total }) => ({ visits: data, total }))
export const technicalVisitsReportUrl = ({ limit, offset, ...filters }: TechnicalVisitQuery) => { void limit; void offset; return `/api/technical-visits/export/pdf?${visitParams(filters)}` }
export const downloadTechnicalVisitsReport = (query: TechnicalVisitQuery) => downloadFile(technicalVisitsReportUrl(query), 'ticketyn-visitas-tecnicas.pdf')

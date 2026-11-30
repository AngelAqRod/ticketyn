import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Download, FilePlus2, Pencil } from 'lucide-react'
import { usePermissions } from '../auth/permissions'
import {
  downloadTechnicalVisitPdf,
  listCircuitVisits,
  listTicketVisits,
  type TechnicalVisit,
} from '../api/technicalVisits'
import { FeedbackMessage } from './FeedbackMessage'
import { RequestState } from './RequestState'
import { TechnicalVisitForm } from './TechnicalVisitForm'

// A plain date: building a Date from it would shift the day with the browser's time zone.
const shortDate = (value: string) => value.split('-').reverse().join('/')
const message = (error: unknown) => error instanceof Error ? error.message : 'No se pudo completar la solicitud.'

/** One list for both places that show visits: pass `ticketId` (can register) or `circuitId` (whole circuit history, links to each ticket). */
export function TechnicalVisits({ ticketId, circuitId }: { ticketId?: number; circuitId?: number }) {
  const access = usePermissions()
  const [items, setItems] = useState<TechnicalVisit[]>([])
  const [loading, setLoading] = useState(true),
    [error, setError] = useState<string | null>(null),
    [retry, setRetry] = useState(0)
  const [form, setForm] = useState<{ visit?: TechnicalVisit } | null>(null)
  const [downloadError, setDownloadError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setError(null)
    const request = ticketId !== undefined ? listTicketVisits(ticketId, controller.signal) : listCircuitVisits(circuitId!, controller.signal)
    request.then(data => { if (!controller.signal.aborted) { setItems(data); setLoading(false) } })
      .catch((failure: unknown) => { if (!controller.signal.aborted) { setError(message(failure)); setLoading(false) } })
    return () => controller.abort()
  }, [ticketId, circuitId, retry])
  const saved = useCallback(() => { setForm(null); setRetry(value => value + 1) }, [])
  async function download(visit: TechnicalVisit) {
    setDownloadError(null)
    try { await downloadTechnicalVisitPdf(visit) } catch (failure) { setDownloadError(message(failure)) }
  }

  const canCreate = ticketId !== undefined && access.can('technical_visits.create')
  return <section className="panel noc-panel space-y-3 rounded-2xl border border-slate-800/80 bg-[#0b1426] p-5 shadow-xl" aria-label="Visitas técnicas">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-sm font-semibold text-white">Visitas técnicas</h2>
      {canCreate && <button type="button" className="button-primary button-primary--blue rounded-full" onClick={() => setForm({})}><FilePlus2 size={14} aria-hidden="true" />Nueva visita</button>}
    </div>
    {downloadError && <FeedbackMessage variant="error">{downloadError}</FeedbackMessage>}
    <RequestState compact loading={loading} error={error} empty={!loading && !error && !items.length} loadingText="Cargando visitas técnicas..." errorTitle="" emptyTitle="Sin visitas técnicas"
      emptyDescription="Aún no hay visitas registradas." onRetry={() => setRetry(value => value + 1)} />
    {!loading && !error && items.length > 0 && <ul className="divide-y divide-slate-800/80">
      {items.map(visit => <li key={visit.id} className="space-y-1 py-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <strong className="font-mono text-white">{visit.reference}</strong>
            <span className="text-slate-300">{shortDate(visit.visit_date)}</span>
            <span className="text-slate-400">{visit.responsible.name}</span>
            {visit.revision > 0 && <span className="rounded-full border border-amber-400/40 px-2 text-xs text-amber-300" title={`Corregida ${visit.revision} ${visit.revision === 1 ? 'vez' : 'veces'}`}>Rev. {visit.revision}</span>}
            {ticketId === undefined && <Link className="text-xs text-sky-400 underline" to={`/tickets/${visit.ticket_id}`}>Ticket {visit.ticket_reference}</Link>}
          </div>
          <div className="flex gap-2">
            {access.can('technical_visits.edit') && <button
              type="button"
              className="button-secondary rounded-full"
              aria-label={`Corregir ${visit.reference}`}
              onClick={() => setForm({ visit })}
            ><Pencil size={13} aria-hidden="true" />Corregir</button>}
            {access.can('technical_visits.export') && <button
              type="button"
              className="button-secondary rounded-full"
              aria-label={`Descargar acta ${visit.reference}`}
              onClick={() => void download(visit)}
            ><Download size={13} aria-hidden="true" />PDF</button>}
          </div>
        </div>
        <p className="whitespace-pre-line text-slate-300">{visit.description}</p>
      </li>)}
    </ul>}
    {form && ticketId !== undefined && <TechnicalVisitForm ticketId={ticketId} visit={form.visit} onSaved={saved} onCancel={() => setForm(null)} />}
    {form && ticketId === undefined && form.visit && <TechnicalVisitForm ticketId={form.visit.ticket_id} visit={form.visit} onSaved={saved} onCancel={() => setForm(null)} />}
  </section>
}

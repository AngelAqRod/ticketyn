import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Download, Eye, FileText, RefreshCw } from 'lucide-react'
import { Can } from '../auth/permissions'
import {
  downloadTechnicalVisitPdf,
  downloadTechnicalVisitsReport,
  listTechnicalVisitsPage,
  type TechnicalVisit,
} from '../api/technicalVisits'
import { FeedbackMessage } from '../components/FeedbackMessage'
import { PageHeading } from '../components/PageHeading'
import { PaginationBar } from '../components/PaginationBar'
import { RequestState } from '../components/RequestState'
import { TechnicalVisitFilters } from '../components/TechnicalVisitFilters'
import { useUrlFilters } from '../hooks/useUrlFilters'
import { pageInfo, pageText, PAGE_SIZE, rangeText } from '../lib/pagination'
import {
  technicalVisitFilterKeys,
  technicalVisitQuery,
} from '../lib/technicalVisitFilters'

// A plain date: building a Date from it would shift the day with the browser's time zone.
const shortDate = (value: string) => value.split('-').reverse().join('/')
const message = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback

/** General list of every technical visit (same records as the ticket and circuit views), with Tickets-style filters, paging and PDF report. */
export function TechnicalVisitList() {
  const { params, change, clear } = useUrlFilters(technicalVisitFilterKeys)
  const rawOffset = Number(params.get('offset') ?? 0)
  const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0
  const { query, error: filterError } = technicalVisitQuery(params)
  const setOffset = (value: number) => change({ offset: value ? String(value) : '' }, false)
  const [refresh, setRefresh] = useState(0)
  const [state, setState] = useState<{ loading: boolean; visits: TechnicalVisit[]; total: number | null; error: string | null }>({ loading: true, visits: [], total: null, error: null })
  const filterKey = JSON.stringify(query)
  useEffect(() => {
    if (filterError) { setState({ loading: false, visits: [], total: null, error: filterError }); return }
    const controller = new AbortController()
    setState({ loading: true, visits: [], total: null, error: null })
    listTechnicalVisitsPage({ ...JSON.parse(filterKey), limit: PAGE_SIZE, offset }, controller.signal)
      .then(({ visits, total }) => { if (!controller.signal.aborted) setState({ loading: false, visits, total, error: null }) })
      .catch((error: unknown) => { if (!controller.signal.aborted) setState({ loading: false, visits: [], total: null, error: message(error, 'Ocurrió un error inesperado.') }) })
    return () => controller.abort()
  }, [offset, refresh, filterKey, filterError])
  const { loading, visits, total: apiTotal, error } = state
  const total = apiTotal ?? offset + visits.length
  const info = pageInfo(offset, visits.length, total)
  // A page past the end (filters changed) jumps to the last existing one.
  useEffect(() => { if (!loading && !error && apiTotal !== null && visits.length === 0 && offset > 0) setOffset(apiTotal ? info.lastOffset : 0) }, [loading, error, apiTotal, visits.length, offset]) // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false)
  const [downloadError, setDownloadError] = useState<string | null>(null)
  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true); setDownloadError(null)
    try { await action() } catch (failure) { setDownloadError(message(failure, 'No se pudo descargar el archivo.')) } finally { setBusy(false) }
  }
  return <>
    <PageHeading
      title="Visitas técnicas"
      description="Consulta las visitas técnicas registradas, de la más reciente a la más antigua."
      telemetry={!loading && !error && <span className="heading-telemetry"><span>Total:</span><strong className="telemetry-value--blue">{total}</strong></span>}
      action={<div className="flex flex-wrap gap-2">
        <button className="button-secondary rounded-full shadow-xs" disabled={loading} onClick={() => setRefresh(refresh + 1)}><RefreshCw size={14} aria-hidden="true" />Actualizar</button>
        <Can permission="technical_visits.export">
          <button
            type="button"
            className="button-secondary rounded-full shadow-xs"
            disabled={busy || Boolean(filterError)}
            onClick={() => void run(() => downloadTechnicalVisitsReport(query))}
          ><FileText size={14} aria-hidden="true" />Exportar PDF</button>
        </Can>
      </div>}
    />
    {busy && <RequestState loading compact loadingText="Generando archivo..." className="mb-3 workspace-caption" />}
    {downloadError && <FeedbackMessage variant="error" className="mb-3">{downloadError}</FeedbackMessage>}
    <TechnicalVisitFilters params={params} change={change} clear={clear} />
    <div className="mb-2 flex flex-wrap items-center justify-between gap-3 text-sm workspace-caption">
      <span>{!loading && !error ? rangeText(info) : 'Visitas técnicas'}</span><span>Fechas de visita sin hora</span>
    </div>
    {loading || error || visits.length === 0 ? <RequestState loading={loading} error={error} empty={visits.length === 0} onRetry={() => setRefresh(refresh + 1)} /> :
      <div className="panel table-surface overflow-hidden"><div className="table-scroll">
        <table className="operation-table sticky-head w-full min-w-[860px]">
          <caption className="table-title">Listado de visitas técnicas</caption>
          <thead><tr>{['Número', 'Fecha', 'Cliente', 'Circuito', 'Ticket', 'Responsable técnico', 'Acciones'].map((title) => <th key={title} scope="col">{title}</th>)}</tr></thead>
          <tbody>{visits.map((visit) => <tr key={visit.id}>
            <th scope="row" className="whitespace-nowrap record-code">{visit.reference}</th>
            <td className="whitespace-nowrap">{shortDate(visit.visit_date)}</td>
            <td className="max-w-56 truncate" title={visit.customer_name}>{visit.customer_name}</td>
            <td>{visit.circuit_code}</td>
            <td><Can permission="tickets.view" fallback={<span>{visit.ticket_reference}</span>}><Link className="record-code hover:underline underline-offset-4" to={`/tickets/${visit.ticket_id}`}>{visit.ticket_reference}</Link></Can></td>
            <td>{visit.responsible.name}</td>
            <td><div className="flex gap-2">
              <Can permission="tickets.view"><Link className="button-secondary rounded-full" to={`/tickets/${visit.ticket_id}`} aria-label={`Consultar ${visit.reference}`}><Eye size={13} aria-hidden="true" />Consultar</Link></Can>
              <Can permission="technical_visits.export"><button
                type="button"
                className="button-secondary rounded-full"
                disabled={busy}
                aria-label={`Descargar acta ${visit.reference}`}
                onClick={() => void run(() => downloadTechnicalVisitPdf(visit))}
              ><Download size={13} aria-hidden="true" />Acta PDF</button></Can>
            </div></td>
          </tr>)}</tbody>
        </table>
      </div></div>}
    <PaginationBar
      page={info.page}
      info={<p className="text-sm">{!loading && !error ? pageText(info) : `Página ${info.page}`}</p>}
      previousDisabled={offset === 0 || loading}
      nextDisabled={loading || Boolean(error) || (apiTotal === null ? visits.length < PAGE_SIZE : offset + visits.length >= apiTotal)}
      onPrevious={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
      onNext={() => setOffset(offset + PAGE_SIZE)}
    />
  </>
}

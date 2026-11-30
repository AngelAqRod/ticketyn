import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { listResponsibles } from '../api'
import { changeAdminRequestStatus, updateAdminRequest } from '../api/adminRequests'
import { usable } from './AdminRequestFields'
import { FeedbackMessage } from './FeedbackMessage'
import { statusLabels } from '../types/adminRequests'
import type { AdminRequest, AdminRequestStatus } from '../types/adminRequests'
import type { Responsible } from '../types/catalog'

const actionLabel = (from: AdminRequestStatus, to: AdminRequestStatus) => {
  if (from === 'COMPLETED' || from === 'CANCELLED') return 'Reabrir'
  if (to === 'IN_PROGRESS') return 'Iniciar'
  if (to === 'COMPLETED') return 'Completar'
  if (to === 'CANCELLED') return 'Cancelar solicitud'
  return `Regresar a ${statusLabels[to]}`
}

/** Status is never picked: it follows these actions. The backend decides which ones are allowed. */
export function AdminRequestExecution({ item, onChange }: { item: AdminRequest; onChange: (item: AdminRequest) => void }) {
  const [people, setPeople] = useState<Responsible[]>([]),
    [executor, setExecutor] = useState(String(item.executor_id ?? ''))
  const [note, setNote] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null)
  const open = item.status !== 'COMPLETED' && item.status !== 'CANCELLED'
  useEffect(() => {
    const controller = new AbortController()
    listResponsibles(controller.signal, true).then(rows => { if (!controller.signal.aborted) setPeople(rows) }).catch(() => {})
    return () => controller.abort()
  }, [])
  useEffect(() => { setExecutor(String(item.executor_id ?? '')) }, [item.executor_id])
  async function run(work: () => Promise<AdminRequest>) {
    setBusy(true); setError(null)
    try { onChange(await work()); setNote(null) } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo actualizar la solicitud.') } finally { setBusy(false) }
  }
  const assign = (id: number | null) => run(() => updateAdminRequest(item.id, { executor_id: id }))
  function complete(event: FormEvent) {
    event.preventDefault()
    void run(() => changeAdminRequestStatus(item.id, 'COMPLETED', note?.trim()))
  }
  return <section className="panel installation-section"><h2>Ejecución</h2>
    {open && <div className="mb-4 flex flex-wrap items-end gap-3">
      <label className="w-full max-w-sm">Responsable de ejecución<select className="form-input" disabled={busy} value={executor} onChange={e => setExecutor(e.target.value)}><option value="">Sin asignar</option>{usable(people, String(item.executor_id ?? '')).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <button
        type="button"
        className="button-secondary"
        disabled={busy || !executor || Number(executor) === item.executor_id}
        onClick={() => assign(Number(executor))}
      >{item.executor_id ? 'Cambiar responsable' : 'Asignar'}</button>
      {item.status === 'ASSIGNED' && <button type="button" className="button-secondary" disabled={busy} onClick={() => assign(null)}>Quitar responsable</button>}
    </div>}
    {item.status === 'IN_PROGRESS' && !item.executor_id && <p className="mb-3 text-sm text-slate-400">Asigna un responsable para poder completar la solicitud.</p>}
    {note === null
      ? <div className="flex flex-wrap gap-3">{item.allowed_statuses.map(next => <button key={next} type="button" className="button-secondary" disabled={busy}
          onClick={() => next === 'COMPLETED' ? setNote('') : run(() => changeAdminRequestStatus(item.id, next))}>{actionLabel(item.status, next)}</button>)}</div>
      : <form onSubmit={complete} aria-label="Completar solicitud">
          <label className="block">Nota de lo realizado<textarea
            className="form-input"
            rows={3}
            required
            maxLength={50000}
            autoFocus
            disabled={busy}
            value={note}
            onChange={e => setNote(e.target.value)}
          /></label>
          <div className="mt-3 flex gap-3"><button type="submit" className="button-primary button-primary--purple" disabled={busy || !note.trim()}>Confirmar</button><button type="button" className="button-secondary" disabled={busy} onClick={() => setNote(null)}>Volver</button></div>
        </form>}
    {error && <FeedbackMessage variant="error" className="mt-3">{error}</FeedbackMessage>}
  </section>
}

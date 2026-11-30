import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { listDepartments } from '../api'
import { ApiError } from '../api/client'
import {
  createTechnicalVisit,
  listDepartmentResponsibles,
  updateTechnicalVisit,
  type TechnicalVisit,
} from '../api/technicalVisits'
import type { Department, Responsible } from '../types/catalog'
import { ticketynDateTimeValue } from '../lib/datetime'
import { FeedbackMessage } from './FeedbackMessage'
import { FormField } from './FormField'
import { SearchableSelect } from './SearchableSelect'

const message = (error: unknown) => error instanceof Error ? error.message : 'No se pudo completar la solicitud.'

/** Registers a visit for `ticketId`, or corrects `visit`. The department only narrows the responsible: it is neither stored nor printed. */
export function TechnicalVisitForm({ ticketId, visit, onSaved, onCancel }: { ticketId: number; visit?: TechnicalVisit; onSaved: () => void; onCancel: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const sending = useRef(false)
  const [departments, setDepartments] = useState<Department[]>([])
  const [responsibles, setResponsibles] = useState<Responsible[]>([])
  const [visitDate, setVisitDate] = useState(visit?.visit_date ?? ticketynDateTimeValue().slice(0, 10))
  const [departmentId, setDepartmentId] = useState('')
  const [responsibleId, setResponsibleId] = useState('')
  const [representative, setRepresentative] = useState(visit?.client_representative ?? '')
  const [description, setDescription] = useState(visit?.description ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [invalid, setInvalid] = useState<string[]>([])
  const errorId = 'technical-visit-error'

  useEffect(() => {
    const element = dialog.current!
    const previous = document.activeElement
    element.showModal()
    return () => { element.close(); if (previous instanceof HTMLElement && previous.isConnected) previous.focus() }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    listDepartments(controller.signal).then(items => { if (!controller.signal.aborted) setDepartments(items) })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(message(failure)) })
    return () => controller.abort()
  }, [])
  useEffect(() => {
    setResponsibles([])
    if (!departmentId) return
    const controller = new AbortController()
    listDepartmentResponsibles(Number(departmentId), controller.signal).then(items => { if (!controller.signal.aborted) setResponsibles(items) })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(message(failure)) })
    return () => controller.abort()
  }, [departmentId])

  function chooseDepartment(value: string) { setDepartmentId(value); setResponsibleId('') } // the old responsible may not belong to the new department

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending.current) return
    setError(null); setInvalid([])
    const missing = [!visitDate && 'visit_date', !visit && !departmentId && 'department_id', !visit && !responsibleId && 'responsible_id', !description.trim() && 'description'].filter((field): field is string => Boolean(field))
    if (departmentId && !responsibleId) missing.push('responsible_id')
    if (missing.length) { setInvalid(missing); setError('Completa los campos obligatorios antes de guardar.'); return }
    const common = { visit_date: visitDate, client_representative: representative.trim() || null, description: description.trim() }
    sending.current = true; setSaving(true)
    try {
      if (visit) await updateTechnicalVisit(visit.id, { ...common, ...(responsibleId ? { department_id: Number(departmentId), responsible_id: Number(responsibleId) } : {}) })
      else await createTechnicalVisit(ticketId, { ...common, department_id: Number(departmentId), responsible_id: Number(responsibleId) })
      onSaved()
    } catch (failure) {
      setError(message(failure)); setInvalid(failure instanceof ApiError ? failure.fields : [])
    } finally { sending.current = false; setSaving(false) }
  }
  const field = (name: string) => ({ invalid: invalid.includes(name), describedBy: invalid.includes(name) ? errorId : undefined })

  return <dialog ref={dialog} aria-labelledby="technical-visit-heading" aria-modal="true"
    className="quick-dialog noc-modal fixed inset-0 m-auto max-h-[90vh] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto bg-white p-5 text-ink backdrop:bg-slate-900/30"
    onCancel={(event) => { event.preventDefault(); if (!sending.current) onCancel() }}>
    <header className="quick-dialog-header"><h2 id="technical-visit-heading" className="text-lg font-semibold">{visit ? `Corregir ${visit.reference}` : 'Nueva visita técnica'}</h2></header>
    <form
      aria-label={visit ? 'Corregir visita técnica' : 'Registrar visita técnica'}
      noValidate
      onSubmit={(event) => void submit(event)}
      className="mt-4"
    >
      <fieldset disabled={saving} className="min-w-0 space-y-3">
        <FormField id="visit-date" label="Fecha de visita" required {...field('visit_date')}>
          <input
            id="visit-date"
            type="date"
            className="form-input"
            required
            value={visitDate}
            onChange={(event) => setVisitDate(event.target.value)}
          />
        </FormField>
        <FormField id="visit-department" label="Departamento" required={!visit} {...field('department_id')}>
          <select id="visit-department" className="form-input" value={departmentId} onChange={(event) => chooseDepartment(event.target.value)}>
            <option value="">{visit ? 'Sin cambiar' : 'Selecciona un departamento'}</option>
            {departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </FormField>
        <FormField id="visit-responsible" label="Responsable técnico" required={!visit} {...field('responsible_id')}>
          <SearchableSelect id="visit-responsible" label="Responsable técnico" value={responsibleId} disabled={!departmentId} onChange={setResponsibleId}
            options={responsibles.map(item => ({ value: String(item.id), label: item.name }))}
            placeholder={visit ? `Sin cambiar (${visit.responsible.name})` : departmentId ? 'Busca un responsable' : 'Elige primero un departamento'}
            emptyMessage="Este departamento no tiene responsables disponibles." noMatchMessage="Ningún responsable coincide con la búsqueda." />
        </FormField>
        <FormField id="visit-representative" label="Representante del cliente" {...field('client_representative')}>
          <input
            id="visit-representative"
            className="form-input"
            maxLength={200}
            value={representative}
            onChange={(event) => setRepresentative(event.target.value)}
          />
        </FormField>
        <FormField id="visit-description" label="Descripción del trabajo realizado" required {...field('description')}>
          <textarea
            id="visit-description"
            className="form-input"
            rows={5}
            required
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </FormField>
      </fieldset>
      {error && <FeedbackMessage id={errorId} variant="error">{error}</FeedbackMessage>}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className="button-secondary rounded-full" disabled={saving} onClick={onCancel}>Cancelar</button>
        <button type="submit" className="button-primary button-primary--blue rounded-full" disabled={saving}>{saving ? 'Guardando...' : visit ? 'Guardar corrección' : 'Registrar visita'}</button>
      </div>
    </form>
  </dialog>
}

import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Hash, Save } from 'lucide-react'
import { usePermissions } from '../auth/permissions'
import { ApiError } from '../api/client'
import {
  getTechnicalVisitNumber,
  saveTechnicalVisitNumber,
  type TechnicalVisitNumber,
} from '../api/technicalVisits'
import { FeedbackMessage } from './FeedbackMessage'
import { FormField } from './FormField'
import { RequestState } from './RequestState'

/** Yearly numbering: `{prefix}{separator}{year}{separator}{counter}`; the counter restarts at the start number every year. */
export function TechnicalVisitNumbering() {
  const editable = usePermissions().can('settings.technical_visit_number.edit')
  const [config, setConfig] = useState<TechnicalVisitNumber | null>(null)
  const [prefix, setPrefix] = useState(''),
    [separator, setSeparator] = useState(''),
    [padding, setPadding] = useState(''),
    [start, setStart] = useState('')
  const [loading, setLoading] = useState(true),
    [saving, setSaving] = useState(false),
    [retry, setRetry] = useState(0)
  const [error, setError] = useState<string | null>(null),
    [success, setSuccess] = useState(false)
  const sending = useRef(false)

  function show(data: TechnicalVisitNumber) {
    setConfig(data); setPrefix(data.prefix); setSeparator(data.separator); setPadding(String(data.padding)); setStart(String(data.start_number))
  }
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setError(null)
    getTechnicalVisitNumber(controller.signal).then(data => { if (!controller.signal.aborted) { show(data); setLoading(false) } })
      .catch((failure: unknown) => { if (!controller.signal.aborted) { setError(failure instanceof Error ? failure.message : 'No se pudo cargar la configuración.'); setLoading(false) } })
    return () => controller.abort()
  }, [retry])

  const digits = Number(padding), first = Number(start)
  const valid = padding !== '' && Number.isInteger(digits) && digits >= 0 && digits <= 20 && start !== '' && Number.isInteger(first) && first > 0 && first <= 2147483647
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!config || sending.current) return
    setSuccess(false); setError(null)
    if (!valid) { setError('Introduce un número inicial entero positivo (máximo 2147483647) y una cantidad de dígitos entre 0 y 20.'); return }
    const values = { prefix, separator, padding: digits, start_number: first }
    const changes: Partial<typeof values> = {}
    for (const key of ['prefix', 'separator', 'padding', 'start_number'] as const) if (values[key] !== config[key]) Object.assign(changes, { [key]: values[key] })
    sending.current = true; setSaving(true)
    try { show(await saveTechnicalVisitNumber(changes)); setSuccess(true) }
    catch (failure) { setError(failure instanceof ApiError || failure instanceof Error ? failure.message : 'No se pudo guardar la configuración.') }
    finally { sending.current = false; setSaving(false) }
  }

  if (loading || !config) return <RequestState loading={loading} error={error} errorTitle="" loadingText="Cargando configuración..." onRetry={() => setRetry(retry + 1)} />
  return <div className="grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
    <form
      className="form-surface noc-panel rounded-2xl border border-slate-700/60 bg-[#0b1426] p-6 shadow-xl"
      aria-label="Numeración de visitas técnicas"
      onSubmit={submit}
      noValidate
      aria-busy={saving}
    >
      <div className="mb-4 flex items-center gap-2 border-b border-slate-700/60 pb-2.5">
        <span className="flex h-6 w-6 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-800/80 text-xs text-slate-300" aria-hidden="true"><Hash size={13} /></span>
        <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-white">Numeración de visitas técnicas</h2>
      </div>
      <fieldset disabled={saving || !editable} className="grid gap-4 sm:grid-cols-2"><legend className="sr-only">Formato de referencia</legend>
        <FormField id="visit-prefix" label="Prefijo"><input
          id="visit-prefix"
          className="form-input font-mono"
          value={prefix}
          maxLength={20}
          onChange={(event) => setPrefix(event.target.value)}
        /></FormField>
        <FormField id="visit-separator" label="Separador"><input
          id="visit-separator"
          className="form-input font-mono"
          value={separator}
          maxLength={5}
          onChange={(event) => setSeparator(event.target.value)}
        /></FormField>
        <FormField id="visit-padding" label="Dígitos del correlativo" required><input
          id="visit-padding"
          inputMode="numeric"
          className="form-input font-mono"
          value={padding}
          onChange={(event) => setPadding(event.target.value)}
        /></FormField>
        <FormField id="visit-start" label="Número inicial" required><input
          id="visit-start"
          inputMode="numeric"
          className="form-input font-mono"
          value={start}
          onChange={(event) => setStart(event.target.value)}
        /></FormField>
      </fieldset>
      <p className="mt-3 font-mono text-xs leading-5 text-slate-400">El año se agrega solo y el correlativo vuelve al número inicial cada año. Un número inicial mayor adelanta el correlativo del año en curso; nunca retrocede.</p>
      {error && <FeedbackMessage variant="error" className="mt-4">{error}</FeedbackMessage>}
      {success && <FeedbackMessage variant="success" className="mt-4">Configuración guardada correctamente.</FeedbackMessage>}
      {editable && <div className="mt-5 flex justify-end border-t border-slate-700/60 pt-4"><button type="submit" className="button-primary button-primary--slate rounded-full shadow-sm" disabled={saving}><Save size={15} aria-hidden="true" />{saving ? 'Guardando…' : 'Guardar configuración'}</button></div>}
    </form>
    <aside className="noc-settings-preview self-start rounded-2xl border border-slate-700/60 bg-[#0b1426] p-6 text-white shadow-xl" aria-label="Vista previa de referencia de visita técnica">
      <p className="mb-4 border-b border-slate-700/60 pb-2.5 font-mono text-xs font-bold uppercase tracking-wider text-slate-300">Próxima referencia · Vista previa</p>
      <output className="my-5 block break-all font-mono text-3xl font-bold tracking-wider text-white" aria-label="Próxima referencia de visita técnica">{config.preview}</output>
      <p className="border-t border-slate-700/60 pt-4 text-xs leading-relaxed text-slate-300">Año en curso: {config.year}. Los cambios afectan únicamente a las visitas nuevas.</p>
      <p className="mt-2 font-mono text-xs leading-relaxed text-slate-400">Las referencias existentes son inmutables. Esta vista previa no crea registros ni consume números.</p>
    </aside>
  </div>
}

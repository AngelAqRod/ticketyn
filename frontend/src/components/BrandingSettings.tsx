import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { usePermissions } from '../auth/permissions'
import {
  deleteBrandingLogo,
  getBranding,
  getBrandingLogo,
  saveBrandingName,
  uploadBrandingLogo,
  type Branding,
} from '../api/branding'

const MAX_BYTES = 512 * 1024
const readBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
  reader.onerror = () => reject(new Error('No se pudo leer el archivo.'))
  reader.readAsDataURL(file)
})
const message = (cause: unknown) => cause instanceof Error ? cause.message : 'No se pudo completar la operación.'

export function BrandingSettings() {
  const editable = usePermissions().can('settings.branding.edit')
  const [config, setConfig] = useState<Branding | null>(null)
  const [name, setName] = useState('')
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null),
    [success, setSuccess] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  async function show(value: Branding) {
    setConfig(value); setName(value.company_name ?? '')
    const blob = value.has_logo ? await getBrandingLogo() : null
    setPreview(previous => { if (previous) URL.revokeObjectURL(previous); return blob ? URL.createObjectURL(blob) : null })
  }
  useEffect(() => {
    const controller = new AbortController()
    getBranding(controller.signal).then(value => show(value)).then(() => { if (!controller.signal.aborted) setLoading(false) })
      .catch(cause => { if (!controller.signal.aborted) { setError(message(cause)); setLoading(false) } })
    return () => { controller.abort() }
  }, [])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  async function run(action: () => Promise<Branding | void>, done: string) {
    setBusy(true); setError(null); setSuccess(null)
    try { const value = await action(); await show(value ?? await getBranding()); setSuccess(done) } catch (cause) { setError(message(cause)) } finally { setBusy(false) }
  }
  const saveName = (event: FormEvent) => { event.preventDefault(); void run(() => saveBrandingName(name.trim() || null), 'Nombre guardado. Se aplica a los próximos PDF y correos.') }
  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!['image/png', 'image/jpeg'].includes(file.type)) { setError('Formato no permitido: use PNG o JPG.'); setSuccess(null); return }
    if (file.size > MAX_BYTES) { setError('El logotipo supera el tamaño máximo de 512 KB.'); setSuccess(null); return }
    void run(async () => uploadBrandingLogo(await readBase64(file)), 'Logotipo guardado. Se aplica a los próximos PDF y correos.')
  }

  if (loading) return <p role="status" className="text-xs font-mono text-slate-400">Consultando identidad de la empresa…</p>
  return <div className="space-y-5">
    <p className="text-sm text-slate-300">
      Nombre y logotipo de la empresa que aparecen en el encabezado de los PDF y correos. Ticketyn siempre se mantiene visible y el pie indica «Generado con Ticketyn».
      Sin configuración, los documentos conservan el diseño original.
    </p>
    <form onSubmit={saveName} className="space-y-3" aria-label="Identidad: nombre">
      <label className="block text-xs font-mono font-semibold text-slate-300">Nombre de la empresa
        <input
          className="form-input font-mono mt-1.5 text-xs"
          value={name}
          maxLength={80}
          disabled={!editable || busy}
          placeholder="Opcional"
          onChange={event => { setName(event.target.value); setSuccess(null) }}
        />
      </label>
      {editable && <button className="button-primary rounded-full font-mono text-xs px-5 py-2" disabled={busy || name.trim() === (config?.company_name ?? '')}>Guardar nombre</button>}
    </form>
    <section className="space-y-3" aria-label="Logotipo de la empresa">
      <h3 className="text-xs font-mono font-semibold text-slate-300">Logotipo</h3>
      {preview
        ? <div className="inline-block rounded-lg bg-white p-3"><img src={preview} alt={`Logotipo de ${config?.company_name || 'la empresa'}`} className="max-h-24 max-w-[16rem] object-contain" /></div>
        : <p className="text-xs font-mono text-slate-500">Sin logotipo configurado.</p>}
      <p className="text-xs font-mono text-slate-500">PNG o JPG, máximo 512 KB y entre 16 y 2000 píxeles por lado. Se recomienda un fondo transparente o claro.</p>
      {editable && <div className="flex flex-wrap gap-2">
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg"
          className="sr-only"
          aria-label="Archivo del logotipo"
          tabIndex={-1}
          onChange={event => void choose(event)}
        />
        <button
          type="button"
          className="button-primary rounded-full font-mono text-xs px-5 py-2"
          disabled={busy}
          onClick={() => input.current?.click()}
        >{config?.has_logo ? 'Reemplazar logotipo' : 'Subir logotipo'}</button>
        {config?.has_logo && <button
          type="button"
          className="button-secondary rounded-full font-mono text-xs px-5 py-2"
          disabled={busy}
          onClick={() => { if (window.confirm('¿Eliminar el logotipo de la empresa?')) void run(async () => { await deleteBrandingLogo() }, 'Logotipo eliminado.') }}
        >Eliminar logotipo</button>}
      </div>}
    </section>
    {error && <p role="alert" className="text-xs font-mono text-red-300">{error}</p>}
    {success && <p role="status" className="text-xs font-mono text-emerald-300">{success}</p>}
  </div>
}

import { fireEvent, render, screen, waitFor } from '../test/render'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BrandingSettings } from './BrandingSettings'
import type { Branding } from '../api/branding'
import { jsonResponse } from '../test/fixtures'

const empty = { company_name: null, has_logo: false, logo_width: null, logo_height: null, updated_at: null }
const withLogo = { company_name: 'Acme', has_logo: true, logo_width: 120, logo_height: 40, updated_at: '2026-11-20T00:00:00Z' }

function setup(initial: Branding = empty) {
  let state = initial
  const mock = vi.fn((path: string, request?: RequestInit) => {
    const method = request?.method ?? 'GET'
    if (path === '/api/settings/branding/logo' && method === 'GET') return Promise.resolve(state.has_logo ? new Response(new Blob(['png'], { type: 'image/png' })) : new Response(null, { status: 404 }))
    if (method === 'PATCH') state = { ...state, ...JSON.parse(String(request?.body)) }
    if (method === 'PUT') state = withLogo
    if (method === 'DELETE') state = { ...state, has_logo: false, logo_width: null, logo_height: null }
    return Promise.resolve(jsonResponse(state))
  })
  vi.stubGlobal('fetch', mock)
  render(<BrandingSettings />)
  return mock
}
const file = (name: string, type: string, size = 10) => new File([new Uint8Array(size)], name, { type })

describe('branding de documentos', () => {
  beforeEach(() => { vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:logo', revokeObjectURL: () => {} })) })
  afterEach(() => { vi.restoreAllMocks() })

  it('muestra el estado vacío y guarda el nombre sin espacios', async () => {
    const mock = setup()
    await screen.findByText('Sin logotipo configurado.')
    fireEvent.change(screen.getByLabelText('Nombre de la empresa'), { target: { value: '  Acme  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar nombre' }))
    await screen.findByText(/Nombre guardado/)
    const patch = mock.mock.calls.find(([, request]) => request?.method === 'PATCH')!
    expect(JSON.parse(String(patch[1]!.body))).toEqual({ company_name: 'Acme' })
  })

  it('rechaza formatos y tamaños no permitidos sin llamar a la API', async () => {
    const mock = setup()
    await screen.findByText('Sin logotipo configurado.')
    const input = screen.getByLabelText('Archivo del logotipo')
    fireEvent.change(input, { target: { files: [file('logo.gif', 'image/gif')] } })
    expect(await screen.findByText('Formato no permitido: use PNG o JPG.')).toBeInTheDocument()
    fireEvent.change(input, { target: { files: [file('logo.png', 'image/png', 512 * 1024 + 1)] } })
    expect(await screen.findByText('El logotipo supera el tamaño máximo de 512 KB.')).toBeInTheDocument()
    expect(mock.mock.calls.some(([, request]) => request?.method === 'PUT')).toBe(false)
  })

  it('sube el logotipo en base64 y muestra la vista previa', async () => {
    const mock = setup()
    await screen.findByText('Sin logotipo configurado.')
    fireEvent.change(screen.getByLabelText('Archivo del logotipo'), { target: { files: [file('logo.png', 'image/png', 4)] } })
    await screen.findByText(/Logotipo guardado/)
    const put = mock.mock.calls.find(([, request]) => request?.method === 'PUT')!
    expect(put[0]).toBe('/api/settings/branding/logo')
    expect(JSON.parse(String(put[1]!.body)).data).toBe('AAAAAA==')
    expect(await screen.findByAltText('Logotipo de Acme')).toHaveAttribute('src', 'blob:logo')
  })

  it('elimina el logotipo solo tras confirmar', async () => {
    const mock = setup(withLogo)
    await screen.findByAltText('Logotipo de Acme')
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar logotipo' }))
    expect(mock.mock.calls.some(([, request]) => request?.method === 'DELETE')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar logotipo' }))
    await waitFor(() => expect(screen.getByText('Sin logotipo configurado.')).toBeInTheDocument())
  })
})

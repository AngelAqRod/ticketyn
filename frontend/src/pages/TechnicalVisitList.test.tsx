import { fireEvent, render, screen, waitFor } from '../test/render'
import { render as renderWith } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PermissionContext } from '../auth/permissions'
import { TechnicalVisitList } from './TechnicalVisitList'
import { technicalVisitQuery } from '../lib/technicalVisitFilters'
import { jsonResponse } from '../test/fixtures'

const visit = (id: number) => ({
  id, reference: `VT-2026-${String(id).padStart(3, '0')}`, ticket_id: 10 + id, ticket_reference: `TCK-${id}`, circuit_id: 5, circuit_code: 'CIR-1', customer_name: 'Cliente Uno',
  branch: 'Sede', address: null, equipment: null, visit_date: '2026-11-10', responsible: { id: 2, name: 'Técnico Uno' }, client_representative: null,
  description: 'Cambio de CPE', revision: 0, created_at: '2026-11-10T10:00:00Z', created_by: { id: 2, name: 'Técnico Uno' }, updated_at: null, updated_by: null,
})

function setup(path: string, { total = 1, ui = render }: { total?: number; ui?: typeof render } = {}) {
  vi.stubGlobal('URL', class extends URL { static createObjectURL = vi.fn(() => 'blob:v'); static revokeObjectURL = vi.fn() })
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const mock = vi.fn((url: string) => {
    if (url.startsWith('/api/technical-visits?')) {
      const offset = Number(new URL(url, 'http://local').searchParams.get('offset'))
      return Promise.resolve(new Response(JSON.stringify([visit(offset + 1)]), { headers: { 'Content-Type': 'application/json', 'X-Total-Count': String(total) } }))
    }
    if (url.includes('/pdf')) return Promise.resolve(new Response(new Blob(['pdf'])))
    return Promise.resolve(jsonResponse([]))
  })
  vi.stubGlobal('fetch', mock)
  ui(<MemoryRouter initialEntries={[path]}><TechnicalVisitList /></MemoryRouter>)
  const calls = (prefix: string) => mock.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith(prefix))
  return { mock, click, calls }
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('listado general de visitas técnicas', () => {
  it('muestra las columnas, el total filtrado y las acciones', async () => {
    setup('/technical-visits', { total: 7 })
    expect(await screen.findByText('VT-2026-001')).toBeTruthy()
    for (const text of ['10/11/2026', 'Cliente Uno', 'CIR-1', 'TCK-1', 'Técnico Uno']) expect(screen.getAllByText(text).length).toBeGreaterThan(0)
    expect(screen.getByText('7')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Consultar VT-2026-001' }).getAttribute('href')).toBe('/tickets/11')
    expect(screen.getByRole('button', { name: 'Descargar acta VT-2026-001' })).toBeTruthy()
  })

  it('envía todos los filtros al backend y el reporte PDF usa exactamente los mismos, sin paginación', async () => {
    const filters = 'reference=VT-1&ticket=TCK&customer_id=1&circuit_id=2&department_id=3&responsible_id=4&from=2026-11-01&to=2026-11-30'
    const { calls, click } = setup(`/technical-visits?${filters}&offset=50`, { total: 120 })
    await screen.findByText('VT-2026-051')
    const list = new URL(calls('/api/technical-visits?')[0], 'http://local').searchParams
    expect(list.get('limit')).toBe('50'); expect(list.get('offset')).toBe('50')
    fireEvent.click(screen.getByRole('button', { name: 'Exportar PDF' }))
    await waitFor(() => expect(click).toHaveBeenCalled())
    const report = new URL(calls('/api/technical-visits/export/pdf')[0], 'http://local').searchParams
    for (const [key, value] of new URLSearchParams(filters)) { expect(list.get(key)).toBe(value); expect(report.get(key)).toBe(value) }
    expect(report.has('limit')).toBe(false); expect(report.has('offset')).toBe(false)
  })

  it('pagina de 50 en 50 con el total del servidor', async () => {
    const { calls } = setup('/technical-visits', { total: 120 })
    await screen.findByText('VT-2026-001')
    expect(screen.getByText(/Página 1 de 3/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Siguiente/ }))
    await screen.findByText('VT-2026-051')
    expect(new URL(calls('/api/technical-visits?').at(-1)!, 'http://local').searchParams.get('offset')).toBe('50')
  })

  it('descarga el acta individual de una visita', async () => {
    const { calls, click } = setup('/technical-visits')
    fireEvent.click(await screen.findByRole('button', { name: 'Descargar acta VT-2026-001' }))
    await waitFor(() => expect(click).toHaveBeenCalled())
    expect(calls('/api/technical-visits/1/pdf')).toHaveLength(1)
  })

  it('rechaza un rango inválido sin consultar ni exportar', async () => {
    const { calls } = setup('/technical-visits?from=2026-11-10&to=2026-11-01')
    expect(await screen.findByText(/Hasta debe ser igual o posterior a Desde/)).toBeTruthy()
    expect(calls('/api/technical-visits?')).toHaveLength(0)
    expect((screen.getByRole('button', { name: 'Exportar PDF' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('sin technical_visits.export no ofrece reporte ni actas', async () => {
    const view = (ui: React.ReactNode) => renderWith(<PermissionContext.Provider value={{ permissions: [], can: (code: string) => code === 'technical_visits.view', any: () => false }}>{ui}</PermissionContext.Provider>)
    setup('/technical-visits', { ui: view as unknown as typeof render })
    await screen.findByText('VT-2026-001')
    expect(screen.queryByRole('button', { name: 'Exportar PDF' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Descargar acta/ })).toBeNull()
  })

  it('convierte la URL en filtros con ids numéricos y fechas sin conversión de zona', () => {
    expect(technicalVisitQuery(new URLSearchParams('customer_id=2&from=2026-11-01&to=2026-11-02&ticket=T'))).toEqual({ query: { customer_id: 2, from: '2026-11-01', to: '2026-11-02', ticket: 'T' }, error: null })
    expect(technicalVisitQuery(new URLSearchParams('from=2026-11-03&to=2026-11-02')).error).toBeTruthy()
  })
})

import { MemoryRouter } from 'react-router'
import { render as renderReact } from '@testing-library/react'
import { fireEvent, render, screen, waitFor } from '../test/render'
import { PermissionContext } from '../auth/permissions'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { TechnicalVisits } from './TechnicalVisits'
import { TechnicalVisitNumbering } from './TechnicalVisitNumbering'
import type { TechnicalVisit, TechnicalVisitNumber } from '../api/technicalVisits'
import { jsonResponse } from '../test/fixtures'

const visit: TechnicalVisit = {
  id: 5, reference: 'VT-2026-001', ticket_id: 7, ticket_reference: 'TCK-7', circuit_id: 3, circuit_code: 'C-3', customer_name: 'Cliente', branch: 'Sucursal Z1',
  address: 'Zona 1', equipment: 'CPE-X', visit_date: '2026-11-10', responsible: { id: 11, name: 'Técnico Uno' }, client_representative: null,
  description: 'Cambio de CPE', revision: 0, created_at: '2026-11-10T10:00:00Z', created_by: { id: 1, name: 'Admin' }, updated_at: null, updated_by: null,
}
const departments = [{ id: 1, name: 'Soporte', active: true }, { id: 2, name: 'Facturación', active: true }]
const people: Record<string, { id: number; name: string }[]> = { '1': [{ id: 11, name: 'Técnico Uno' }, { id: 12, name: 'Técnico Dos' }], '2': [{ id: 21, name: 'Contador' }] }

function setup(ui: React.ReactElement, items: TechnicalVisit[] = [visit]) {
  const mock = vi.fn((path: string, request?: RequestInit) => {
    const method = request?.method ?? 'GET'
    if (path.startsWith('/api/departments')) return Promise.resolve(jsonResponse(departments))
    if (path.startsWith('/api/responsibles')) return Promise.resolve(jsonResponse(people[new URL(path, 'http://x').searchParams.get('department_id')!] ?? []))
    if (method === 'POST') return Promise.resolve(jsonResponse({ ...visit, id: 6 }, 201))
    if (method === 'PATCH') return Promise.resolve(jsonResponse({ ...visit, revision: 1 }))
    return Promise.resolve(jsonResponse(items))
  })
  vi.stubGlobal('fetch', mock)
  render(<MemoryRouter>{ui}</MemoryRouter>)
  return mock
}
const bodies = (mock: ReturnType<typeof vi.fn>, method: string) => mock.mock.calls.filter(([, request]) => request?.method === method).map(([, request]) => JSON.parse(String(request.body)))
async function pickResponsible(name: string) {
  fireEvent.click(screen.getByRole('combobox', { name: 'Responsable técnico' }))
  fireEvent.click(await screen.findByRole('option', { name }))
}

const originalShow = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal')
const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')
beforeAll(() => { // jsdom has no <dialog> modal support
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value(this: HTMLDialogElement) { this.setAttribute('open', '') } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute('open') } })
})
afterAll(() => {
  if (originalShow) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', originalShow); else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  if (originalClose) Object.defineProperty(HTMLDialogElement.prototype, 'close', originalClose); else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})
afterEach(() => { vi.restoreAllMocks() })

describe('visitas técnicas del ticket', () => {
  it('lista las visitas con número, fecha, responsable y descripción', async () => {
    setup(<TechnicalVisits ticketId={7} />)
    expect(await screen.findByText('VT-2026-001')).toBeInTheDocument()
    expect(screen.getByText('10/11/2026')).toBeInTheDocument()
    expect(screen.getByText('Técnico Uno')).toBeInTheDocument()
    expect(screen.getByText('Cambio de CPE')).toBeInTheDocument()
    expect(screen.queryByText(/^Rev\./)).toBeNull()
  })

  it('registra una visita: filtra responsables por departamento y limpia la selección al cambiar de departamento', async () => {
    const mock = setup(<TechnicalVisits ticketId={7} />)
    fireEvent.click(await screen.findByRole('button', { name: /Nueva visita/ }))
    expect(screen.getByRole('combobox', { name: 'Responsable técnico' })).toBeDisabled()
    fireEvent.change(await screen.findByLabelText(/Departamento/), { target: { value: '1' } })
    await pickResponsible('Técnico Dos')
    expect(mock.mock.calls.some(([path]) => String(path) === '/api/responsibles?department_id=1&operational_only=true&limit=200')).toBe(true)
    fireEvent.change(screen.getByLabelText(/Departamento/), { target: { value: '2' } })
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Responsable técnico' })).toHaveValue(''))
    await pickResponsible('Contador')
    fireEvent.change(screen.getByLabelText(/Fecha de visita/), { target: { value: '2026-11-12' } })
    fireEvent.change(screen.getByLabelText('Representante del cliente'), { target: { value: '  María  ' } })
    fireEvent.change(screen.getByLabelText(/Descripción del trabajo realizado/), { target: { value: ' Se cambió el CPE ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar visita' }))
    await waitFor(() => expect(bodies(mock, 'POST')).toHaveLength(1))
    expect(bodies(mock, 'POST')[0]).toEqual({ visit_date: '2026-11-12', department_id: 2, responsible_id: 21, client_representative: 'María', description: 'Se cambió el CPE' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('no envía nada sin los campos obligatorios', async () => {
    const mock = setup(<TechnicalVisits ticketId={7} />)
    fireEvent.click(await screen.findByRole('button', { name: /Nueva visita/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Registrar visita' }))
    expect(await screen.findByText('Completa los campos obligatorios antes de guardar.')).toBeInTheDocument()
    expect(bodies(mock, 'POST')).toEqual([])
  })

  it('corrige una visita sin tocar el responsable si no se elige otro', async () => {
    const mock = setup(<TechnicalVisits ticketId={7} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Corregir VT-2026-001' }))
    fireEvent.change(screen.getByLabelText(/Descripción del trabajo realizado/), { target: { value: 'Cambio de CPE y router' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar corrección' }))
    await waitFor(() => expect(bodies(mock, 'PATCH')).toHaveLength(1))
    expect(bodies(mock, 'PATCH')[0]).toEqual({ visit_date: '2026-11-10', client_representative: null, description: 'Cambio de CPE y router' })
  })

  it('muestra la revisión de un acta corregida', async () => {
    setup(<TechnicalVisits ticketId={7} />, [{ ...visit, revision: 2 }])
    expect(await screen.findByText('Rev. 2')).toBeInTheDocument()
  })

  it('oculta registrar, corregir y descargar sin permisos', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(jsonResponse([visit]))))
    renderReact(<PermissionContext.Provider value={{ permissions: ['technical_visits.view'], can: code => code === 'technical_visits.view', any: () => false }}><MemoryRouter><TechnicalVisits ticketId={7} /></MemoryRouter></PermissionContext.Provider>)
    await screen.findByText('VT-2026-001')
    expect(screen.queryByRole('button', { name: /Nueva visita/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Corregir/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Descargar acta/ })).toBeNull()
  })

  it('descarga el acta en PDF con el número como nombre de archivo', async () => {
    const mock = setup(<TechnicalVisits ticketId={7} />)
    mock.mockImplementation((path: string) => Promise.resolve(path.endsWith('/pdf') ? new Response(new Blob(['%PDF']), { status: 200 }) : jsonResponse([visit])))
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:pdf', revokeObjectURL: () => {} }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    fireEvent.click(await screen.findByRole('button', { name: 'Descargar acta VT-2026-001' }))
    await waitFor(() => expect(click).toHaveBeenCalled())
    expect(mock.mock.calls.some(([path]) => path === '/api/technical-visits/5/pdf')).toBe(true)
  })
})

describe('visitas técnicas del circuito', () => {
  it('muestra el historial con enlace al ticket y sin registrar desde aquí', async () => {
    const mock = setup(<TechnicalVisits circuitId={3} />, [visit, { ...visit, id: 6, reference: 'VT-2026-002', ticket_id: 8, ticket_reference: 'TCK-8' }])
    expect(await screen.findByRole('link', { name: 'Ticket TCK-7' })).toHaveAttribute('href', '/tickets/7')
    expect(screen.getByRole('link', { name: 'Ticket TCK-8' })).toHaveAttribute('href', '/tickets/8')
    expect(screen.queryByRole('button', { name: /Nueva visita/ })).toBeNull()
    expect(mock.mock.calls[0][0]).toBe('/api/circuits/3/technical-visits?limit=200')
  })
})

describe('numeración de visitas técnicas', () => {
  const config: TechnicalVisitNumber = { prefix: 'VT', separator: '-', padding: 3, start_number: 1, next_number: 1, counter_year: null, year: 2026, preview: 'VT-2026-001' }
  it('muestra la vista previa y guarda solo lo modificado', async () => {
    const mock = vi.fn((_: string, request?: RequestInit) => Promise.resolve(jsonResponse(request?.method === 'PATCH' ? { ...config, padding: 5, preview: 'VT-2026-00001' } : config)))
    vi.stubGlobal('fetch', mock)
    render(<TechnicalVisitNumbering />)
    expect(await screen.findByLabelText('Próxima referencia de visita técnica')).toHaveTextContent('VT-2026-001')
    fireEvent.change(screen.getByLabelText(/Dígitos del correlativo/), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: /Guardar configuración/ }))
    expect(await screen.findByText('Configuración guardada correctamente.')).toBeInTheDocument()
    expect(bodies(mock, 'PATCH')).toEqual([{ padding: 5 }])
    expect(screen.getByLabelText('Próxima referencia de visita técnica')).toHaveTextContent('VT-2026-00001')
  })

  it('rechaza un número inicial inválido sin llamar a la API', async () => {
    const mock = vi.fn(() => Promise.resolve(jsonResponse(config)))
    vi.stubGlobal('fetch', mock)
    render(<TechnicalVisitNumbering />)
    await screen.findByLabelText('Próxima referencia de visita técnica')
    fireEvent.change(screen.getByLabelText(/Número inicial/), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: /Guardar configuración/ }))
    expect(await screen.findByText(/número inicial entero positivo/)).toBeInTheDocument()
    expect(bodies(mock as never, 'PATCH')).toEqual([])
  })
})

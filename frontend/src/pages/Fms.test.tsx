import { fireEvent, render, screen, waitFor, within } from '../test/render'
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router'
// Authentication is exercised in auth/AuthGate.test.tsx; these tests isolate operational routing.
vi.mock('../auth/AuthGate', () => ({ AuthGate: ({ children }: { children: React.ReactNode }) => children }))

import App from '../App'
import { jsonResponse } from '../test/fixtures'
import { OperationModal } from '../components/OperationModal'
import { QuickCatalogCreate } from '../components/QuickCatalogCreate'
import { Settings } from './Settings'
const created_at = '2020-01-01T12:00:00Z'
const circuit = { node_id: 1, node: { id: 1, name: 'Nodo actual', active: true }, sector_id: 1, sector: { id: 1, name: 'Sector actual', active: true }, id: 1, customer_id: 1, circuit_code: 'FMS-1', description: 'Internet', active: true, created_at, initial_capacity: null, initial_capacity_unit: null }
const customer = { id: 1, customer_code: 'CLIENT', name: 'Cliente', active: true, created_at }
const person = { id: 1, name: 'Operador', active: true, created_at }
const operation = { id: 1, circuit_id: 1, circuit, responsible_id: 1, responsible: person, effective_at: created_at, created_at, reference: 'ACT-000001', operation_type: 'INCREASE', new_capacity: '500', new_unit: 'Mbps', previous_capacity: null, previous_unit: null }
const oldShow = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal'), oldClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')
beforeAll(() => { Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value() { this.setAttribute('open', '') } }); Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value() { this.removeAttribute('open') } }) })
afterAll(() => { for (const [key, descriptor] of [['showModal', oldShow], ['close', oldClose]] as const) if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, key, descriptor); else Reflect.deleteProperty(HTMLDialogElement.prototype, key) })
function mockApi(options: { people?: (typeof person & { operational_selectable?: boolean })[]; history?: number; failWrite?: boolean; pending?: boolean; capacity?: string | null; capacityUnit?: string | null } = {}) {
  const mock = vi.fn((path: string, init?: RequestInit) => {
    if (init?.method === 'POST' || init?.method === 'PATCH') {
      if (options.pending) return new Promise<Response>(() => {})
      if (options.failWrite) return Promise.resolve(jsonResponse({ detail: 'Operación rechazada' }, 409))
      const payload = JSON.parse(String(init.body))
      if (path === '/api/customers') return Promise.resolve(jsonResponse({ ...customer, ...payload, id: 3 }, 201))
      if (path === '/api/circuits') return Promise.resolve(jsonResponse({ ...circuit, ...payload, id: 3 }, 201))
      return Promise.resolve(jsonResponse({ ...operation, ...payload }, 201))
    }
    if (path.startsWith('/api/sectors')) return Promise.resolve(jsonResponse([{ id: 1, name: 'Sector actual', active: true, created_at }]))
    if (path === '/health') return Promise.resolve(jsonResponse({ status: 'ok' }))
    if (path.includes('/settings/')) return Promise.resolve(jsonResponse({ id: 1, prefix: path.includes('activation-number') ? 'ACT' : 'TKT', separator: '-', padding: 6, next_number: 1 }))
    if (path.includes('/cpe-configuration')) return Promise.resolve(jsonResponse({ configuration: '  Configuración literal\n\tCPE' }))
    if (path.includes('operational-detail')) return Promise.resolve(jsonResponse({ circuit, customer, current_capacity: options.capacity === undefined ? '500' : options.capacity, current_capacity_unit: options.capacity === null ? null : options.capacityUnit ?? 'Mbps', initial_activation: operation }))
    if (path.includes('/interventions')) return Promise.resolve(jsonResponse([{ id: 1, activation_id: 1, responsible: person, occurred_at: created_at, created_at, content: 'Trabajo histórico\nSegunda línea' }]))
    if (path.startsWith('/api/activations/')) return Promise.resolve(jsonResponse(operation))
    if (path.includes('/circuits?')) return Promise.resolve(jsonResponse([circuit]))
    if (path === '/api/customers/1') return Promise.resolve(jsonResponse(customer))
    if (path.includes('/cpe-models?')) return Promise.resolve(jsonResponse([]))
    if (path.includes('/service-types?')) return Promise.resolve(jsonResponse([{ ...person, name: 'Internet' }]))
    if (path.includes('/customers?')) return Promise.resolve(jsonResponse([customer]))
    if (path.includes('/responsibles?')) return Promise.resolve(jsonResponse(options.people ?? [person]))
    if (path.includes('/deactivation-reasons?')) return Promise.resolve(jsonResponse([{ ...person, name: 'Falta de pago' }]))
    if (path.includes('/nodes?')) return Promise.resolve(jsonResponse([{ ...person, name: 'Nodo disponible' }]))
    return Promise.resolve(jsonResponse(Array.from({ length: options.history ?? 1 }, (_, index) => ({ ...operation, id: index + 1 }))))
  }); vi.stubGlobal('fetch', mock); return mock
}
async function select(label: string, value: string) { fireEvent.click(screen.getByRole('combobox', { name: label })); fireEvent.click(await screen.findByRole('option', { name: value })) }
const writes = (mock: ReturnType<typeof mockApi>) => mock.mock.calls.filter(([, init]) => init?.method === 'POST' || init?.method === 'PATCH')

it.each(['activations', 'capacity-changes', 'circuit-lifecycle'] as const)('filtra Responsables no seleccionables al registrar %s', async kind => {
  mockApi({ people: [person, { ...person, id: 2, name: 'Admin sin asignaciones', operational_selectable: false }] })
  render(<MemoryRouter><OperationModal kind={kind} circuit={circuit} onSaved={vi.fn()} onCancel={vi.fn()} /></MemoryRouter>)
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Responsable' })).toBeEnabled())
  fireEvent.click(screen.getByRole('combobox', { name: 'Responsable' }))
  expect(screen.getByRole('option', { name: 'Operador' })).toBeVisible()
  expect(screen.queryByRole('option', { name: 'Admin sin asignaciones' })).not.toBeInTheDocument()
})

describe('Gestión operativa de circuitos', () => {
  it('muestra ficha sin repetir tickets y pagina cada historial de forma independiente en 10', async () => {
    const mock = mockApi({ history: 10 }); render(<MemoryRouter initialEntries={['/circuits/1']}><App /></MemoryRouter>)
    expect(await screen.findByText('Capacidad actual')).toBeInTheDocument()
    expect(screen.getByText('500 Mbps')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver tickets de FMS-1' })).toHaveAttribute('href', '/tickets?circuit_id=1')
    await screen.findByRole('table', { name: 'Cambios de capacidad' })
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    await waitFor(() => expect(mock.mock.calls.some(([path]) => path.includes('/capacity-changes?circuit_id=1&limit=10&offset=10'))).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Bajas / Reactivaciones' }))
    await waitFor(() => expect(mock.mock.calls.some(([path]) => path.includes('/circuit-lifecycle?circuit_id=1&limit=10&offset=0'))).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Capacidad' }))
    await screen.findByText('Página 2 · 10 registros por página')
  })
  it('lista operaciones con página de 50 y filtra Hoy/Ayer usando Guatemala', async () => {
    const mock = mockApi(); render(<MemoryRouter initialEntries={['/capacity-changes']}><App /></MemoryRouter>)
    await screen.findByRole('table', { name: 'Cambios de capacidad' })
    expect(mock.mock.calls.some(([path]) => path.includes('limit=50&offset=0'))).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }))
    await waitFor(() => expect(mock.mock.calls.some(([path]) => path.includes('from_at=') && path.includes('to_at='))).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Ayer' }))
    expect(screen.getByRole('button', { name: 'Ayer' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Personalizado' }))
    expect(screen.getByLabelText('Desde')).toBeInTheDocument(); expect(screen.getByLabelText('Hasta')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Último mes' })).toBeInTheDocument()
  })
  it('registra incremento desconocido con circuito preseleccionado y fecha manual', async () => {
    const mock = mockApi({ capacity: null }), saved = vi.fn()
    render(<OperationModal kind="capacity-changes" circuit={circuit} onCancel={vi.fn()} onSaved={saved} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar' })).toBeEnabled())
    expect(screen.getByRole('combobox', { name: 'Circuito' })).toBeDisabled()
    await select('Responsable', 'Operador')
    fireEvent.change(screen.getByLabelText(/^Fecha y hora efectiva/), { target: { value: '2020-01-01T08:00' } })
    fireEvent.change(screen.getByLabelText(/^Capacidad nueva/), { target: { value: '500' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar' }))
    await waitFor(() => expect(saved).toHaveBeenCalledOnce())
    expect(JSON.parse(String(writes(mock)[0][1]?.body))).toMatchObject({ circuit_id: 1, previous_capacity: null, previous_unit: null, new_capacity: '500', new_unit: 'Mbps', effective_at: '2020-01-01T14:00:00.000Z' })
  })
  it('rechaza capacidades equivalentes sin enviar solicitudes', async () => {
    const mock = mockApi(); render(<OperationModal kind="capacity-changes" circuit={circuit} onCancel={vi.fn()} onSaved={vi.fn()} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar' })).toBeEnabled()); await select('Responsable', 'Operador')
    fireEvent.change(screen.getByLabelText('Capacidad anterior (opcional)'), { target: { value: '1000' } })
    fireEvent.change(screen.getByLabelText(/^Capacidad nueva/), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('Unidad de capacidad nueva'), { target: { value: 'Gbps' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar' }))
    expect(await screen.findByText('La nueva capacidad no corresponde al tipo de operación seleccionado.')).toBeInTheDocument()
    expect(writes(mock)).toHaveLength(0)
  })
  it('conserva formulario ante error y evita envíos duplicados', async () => {
    const mock = mockApi({ failWrite: true }), saved = vi.fn()
    render(<OperationModal kind="activations" circuit={circuit} onCancel={vi.fn()} onSaved={saved} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar' })).toBeEnabled()); await select('Responsable', 'Operador')
    fireEvent.click(screen.getByRole('button', { name: 'Registrar' }))
    expect(await screen.findByText('Operación rechazada')).toBeInTheDocument(); expect(saved).not.toHaveBeenCalled()
    expect(screen.getByRole('combobox', { name: 'Responsable' })).toHaveValue('Operador')
    mock.mockImplementation(() => new Promise<Response>(() => {}))
    fireEvent.submit(screen.getByRole('form', { name: 'Registrar operación' })); fireEvent.submit(screen.getByRole('form', { name: 'Registrar operación' }))
    expect(writes(mock)).toHaveLength(2)
  })
  it('mantiene reactivaciones sin motivo de baja', async () => {
    const mock = mockApi(); render(<OperationModal kind="circuit-lifecycle" circuit={circuit} onCancel={vi.fn()} onSaved={vi.fn()} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar' })).toBeEnabled()); await select('Responsable', 'Operador')
    fireEvent.change(screen.getByLabelText('Tipo de operación'), { target: { value: 'REACTIVATE' } })
    expect(screen.queryByRole('combobox', { name: 'Motivo de baja' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Registrar' }))
    await waitFor(() => expect(writes(mock)).toHaveLength(1))
    expect(JSON.parse(String(writes(mock)[0][1]?.body))).toMatchObject({ operation_type: 'REACTIVATE', reason_id: null })
  })
  it('incluye capacidad opcional en creación rápida de circuito', async () => {
    const mock = mockApi(); render(<QuickCatalogCreate kind="circuit" customer={customer} onCancel={vi.fn()} onCreated={vi.fn()} />)
    fireEvent.change(screen.getByLabelText(/^Código de circuito/), { target: { value: 'NEW' } }); fireEvent.change(screen.getByLabelText(/^Descripción/), { target: { value: 'Internet' } })
    fireEvent.change(screen.getByLabelText('Capacidad inicial (opcional)'), { target: { value: '1' } }); fireEvent.change(screen.getByLabelText('Unidad de capacidad inicial (opcional)'), { target: { value: 'Gbps' } })
    await screen.findByRole('option', { name: 'Sector actual' })
    fireEvent.change(screen.getByLabelText(/^Sector/), { target: { value: '1' } })
    await waitFor(() => expect(within(screen.getByRole('dialog', { name: 'Nuevo circuito' })).getByRole('combobox', { name: 'Nodo' })).toBeEnabled()); fireEvent.click(within(screen.getByRole('dialog', { name: 'Nuevo circuito' })).getByRole('combobox', { name: 'Nodo' })); fireEvent.click(screen.getByRole('listbox', { name: 'Nodo' }).querySelector('[role=option]')!)
    fireEvent.submit(screen.getByRole('form', { name: 'Crear circuito rápido' }))
    await waitFor(() => expect(writes(mock)).toHaveLength(1))
    expect(JSON.parse(String(writes(mock)[0][1]?.body))).toMatchObject({ initial_capacity: '1', initial_capacity_unit: 'Gbps' })
  })
  it('configura numeración independiente sin consumo por la vista previa', async () => {
    const mock = mockApi(); render(<MemoryRouter initialEntries={['/settings']}><Settings /></MemoryRouter>)
    await screen.findByRole('form', { name: 'Numeración de tickets' })
    fireEvent.click(screen.getByRole('button', { name: 'Activaciones' }))
    const form = await screen.findByRole('form', { name: 'Numeración de activaciones' })
    fireEvent.change(within(form).getByLabelText('Prefijo'), { target: { value: 'NEW' } })
    expect(writes(mock)).toHaveLength(0)
    fireEvent.submit(form)
    await waitFor(() => expect(writes(mock)).toHaveLength(1))
    expect(writes(mock)[0][0]).toBe('/api/settings/activation-number')
  })
  it('muestra bitácora cronológica y registra intervención independiente', async () => {
    const mock = mockApi(); render(<MemoryRouter initialEntries={['/activations/1']}><App /></MemoryRouter>)
    await screen.findByText(/Trabajo histórico/)
    fireEvent.click(screen.getByRole('button', { name: 'Nueva intervención' }))
    await select('Responsable', 'Operador')
    fireEvent.change(screen.getByLabelText(/^Fecha y hora de intervención/), { target: { value: '2019-01-01T10:30' } })
    fireEvent.change(screen.getByLabelText(/^Descripción/), { target: { value: 'Intervención retroactiva' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar intervención' }))
    await screen.findByText('Intervención registrada correctamente.')
    expect(writes(mock)[0][0]).toBe('/api/activations/1/interventions')
    expect(JSON.parse(String(writes(mock)[0][1]?.body))).toMatchObject({ occurred_at: '2019-01-01T16:30:00.000Z', responsible_id: 1 })
  })
})

it('crea cliente y circuito desde activación conservando el borrador operativo', async () => {
  const mock = mockApi(), saved = vi.fn()
  render(<OperationModal kind="activations" onCancel={vi.fn()} onSaved={saved} />)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar' })).toBeEnabled())
  await select('Responsable', 'Operador')
  fireEvent.change(screen.getByLabelText(/^Fecha y hora efectiva/), { target: { value: '2020-01-01T08:00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Nuevo cliente' }))
  const client = screen.getByRole('form', { name: 'Crear cliente rápido' })
  fireEvent.change(within(client).getByLabelText(/^Código de cliente/), { target: { value: 'NEW' } })
  fireEvent.change(within(client).getByLabelText(/^Nombre/), { target: { value: 'Nuevo cliente FMS' } })
  fireEvent.submit(client)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Nuevo circuito' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Nuevo circuito' }))
  const circuitForm = await screen.findByRole('form', { name: 'Crear circuito rápido' })
  fireEvent.change(within(circuitForm).getByLabelText(/^Código de circuito/), { target: { value: 'NEW-CIRCUIT' } })
  fireEvent.change(within(circuitForm).getByLabelText(/^Descripción/), { target: { value: 'Circuito nuevo' } })
  fireEvent.change(within(circuitForm).getByLabelText(/^Sector/), { target: { value: '1' } })
  await waitFor(() => expect(within(screen.getByRole('dialog', { name: 'Nuevo circuito' })).getByRole('combobox', { name: 'Nodo' })).toBeEnabled()); fireEvent.click(within(screen.getByRole('dialog', { name: 'Nuevo circuito' })).getByRole('combobox', { name: 'Nodo' })); fireEvent.click(screen.getByRole('listbox', { name: 'Nodo' }).querySelector('[role=option]')!)
  fireEvent.submit(circuitForm)
  await waitFor(() => expect(screen.queryByRole('form', { name: 'Crear circuito rápido' })).not.toBeInTheDocument())
  expect(screen.getByRole('combobox', { name: 'Circuito' })).toHaveValue('NEW-CIRCUIT — Circuito nuevo')
  expect(screen.getByRole('combobox', { name: 'Responsable' })).toHaveValue('Operador')
  expect(screen.getByLabelText(/^Fecha y hora efectiva/)).toHaveValue('2020-01-01T08:00')
  fireEvent.click(screen.getByRole('button', { name: 'Registrar' }))
  await waitFor(() => expect(saved).toHaveBeenCalledOnce())
  expect(JSON.parse(String(writes(mock).at(-1)?.[1]?.body))).toMatchObject({ circuit_id: 3, responsible_id: 1, effective_at: '2020-01-01T14:00:00.000Z' })
  expect(mock.mock.calls.some(([path]) => path.startsWith('/api/tickets'))).toBe(false)
})


it('integra Configuración CPE como tercera pestaña sin cargar operaciones ni paginación', async () => {
  const mock = mockApi()
  render(<MemoryRouter initialEntries={['/circuits/1']}><App /></MemoryRouter>)
  await screen.findByRole('heading', {name:'FMS-1'})
  expect(mock.mock.calls.some(([path])=>path.includes('/cpe-configuration'))).toBe(false)
  fireEvent.click(screen.getByRole('button',{name:'Configuración CPE'}))
  expect(await screen.findByLabelText('Configuración guardada')).toHaveTextContent('Configuración literal')
  expect(screen.queryByRole('button',{name:'Nueva operación'})).not.toBeInTheDocument()
  expect(screen.queryByRole('button',{name:'Siguiente'})).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button',{name:'Capacidad'}))
  expect(await screen.findByRole('button',{name:'Nueva operación'})).toBeInTheDocument()
  expect(screen.getByRole('button',{name:'Siguiente'})).toBeInTheDocument()
})

it('integra Visitas técnicas como cuarta pestaña con el historial del circuito y sin cargar operaciones', async () => {
  const visit = { id: 5, reference: 'VT-2026-001', ticket_id: 1, ticket_reference: 'TCK-1', circuit_id: 1, circuit_code: 'C-1.01', customer_name: 'Cliente', branch: 'Sucursal', address: null, equipment: null, visit_date: '2026-11-10', responsible: { id: 11, name: 'Técnico Uno' }, client_representative: null, description: 'Cambio de CPE', revision: 0, created_at: '2026-11-10T10:00:00Z', created_by: { id: 1, name: 'Admin' }, updated_at: null, updated_by: null }
  const mock = mockApi(); const base = mock.getMockImplementation()!
  mock.mockImplementation((path: string, init?: RequestInit) => path === '/api/circuits/1/technical-visits?limit=200' ? Promise.resolve(jsonResponse([visit, { ...visit, id: 6, reference: 'VT-2026-002', ticket_id: 2, ticket_reference: 'TCK-2' }])) : base(path, init))
  render(<MemoryRouter initialEntries={['/circuits/1']}><App /></MemoryRouter>)
  await screen.findByRole('heading', { name: 'FMS-1' })
  const operations = () => mock.mock.calls.filter(([path]) => String(path).startsWith('/api/capacity-changes')).length
  const before = operations()
  fireEvent.click(screen.getByRole('button', { name: 'Visitas técnicas' }))
  expect(await screen.findByText('VT-2026-001')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Ticket TCK-1' })).toHaveAttribute('href', '/tickets/1')
  expect(screen.getByRole('link', { name: 'Ticket TCK-2' })).toHaveAttribute('href', '/tickets/2')
  expect(screen.queryByRole('button', { name: 'Nueva operación' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Nueva visita/ })).not.toBeInTheDocument()  // visits are registered from the ticket
  expect(operations()).toBe(before)
  fireEvent.click(screen.getByRole('button', { name: 'Capacidad' }))
  expect(await screen.findByRole('button', { name: 'Nueva operación' })).toBeInTheDocument()
})

describe('barra de filtros de Operaciones', () => {
  const lists = (mock: ReturnType<typeof mockApi>) => mock.mock.calls.map(([path]) => String(path)).filter((path) => path.startsWith('/api/capacity-changes?'))
  it('usa el tema esmeralda, muestra chips de la URL y los quita uno a uno', async () => {
    const mock = mockApi(); render(<MemoryRouter initialEntries={['/capacity-changes?customer_id=1&operation_type=INCREASE&period=7&offset=50']}><App /></MemoryRouter>)
    const region = await screen.findByRole('region', { name: 'Filtros operativos' })
    expect(region).toHaveClass('filter-bar--emerald')
    expect(within(region).queryByRole('button', { name: /^Filtros/ })).not.toBeInTheDocument()
    expect(await within(region).findByText('Cliente: Cliente')).toBeInTheDocument()
    expect(within(region).getByText('Período: Últimos 7 días')).toBeInTheDocument()
    fireEvent.click(within(region).getByRole('button', { name: 'Quitar filtro Tipo: Incremento' }))
    await waitFor(() => expect(lists(mock).at(-1)).not.toMatch(/operation_type/))
    expect(lists(mock).at(-1)).toMatch(/customer_id=1/); expect(lists(mock).at(-1)).toMatch(/from_at=/); expect(lists(mock).at(-1)).not.toMatch(/offset=50/)
    fireEvent.click(within(region).getByRole('button', { name: 'Quitar filtro Período: Últimos 7 días' }))
    await waitFor(() => expect(lists(mock).at(-1)).not.toMatch(/from_at=/))
    expect(within(region).getByRole('button', { name: 'Todos', pressed: true })).toBeInTheDocument()
    // «Limpiar Cliente» es el borrado del propio selector, no una segunda acción global.
    expect(within(region).getAllByRole('button', { name: /^Limpiar (todo|filtros)/ })).toHaveLength(1)
    fireEvent.click(within(region).getByRole('button', { name: 'Limpiar todo' }))
    await waitFor(() => expect(lists(mock).at(-1)).not.toMatch(/customer_id/))
    expect(within(region).queryByRole('button', { name: /^Limpiar (todo|filtros)/ })).not.toBeInTheDocument()
  })
  it('período personalizado: un solo chip con el rango y se quita completo; Activaciones no ofrece Tipo', async () => {
    mockApi(); render(<MemoryRouter initialEntries={['/activations?period=custom&from=2026-01-01&to=2026-01-31']}><App /></MemoryRouter>)
    const region = await screen.findByRole('region', { name: 'Filtros operativos' })
    expect(within(region).getByText('Período: 2026-01-01 a 2026-01-31')).toBeInTheDocument()
    expect(within(region).getByLabelText('Desde')).toHaveValue('2026-01-01')
    expect(within(region).queryByLabelText('Tipo')).not.toBeInTheDocument()
    fireEvent.click(within(region).getByRole('button', { name: 'Quitar filtro Período: 2026-01-01 a 2026-01-31' }))
    await waitFor(() => expect(within(region).queryByLabelText('Desde')).not.toBeInTheDocument())
    expect(within(region).queryByText(/Período:/)).not.toBeInTheDocument()
  })
})

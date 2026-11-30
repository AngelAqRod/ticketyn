import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AdminRequestFields, blankValues } from './AdminRequestFields'
import type { AdminRequestValues } from './AdminRequestFields'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const people = [
  { id: 7, name: 'Marta Solicitante', active: true },
  { id: 8, name: 'José Ejecutor', active: true },
  { id: 9, name: 'Persona histórica', active: false },
  { id: 10, name: 'Ejecutor histórico', active: true, operational_selectable: false },
]
const customers = [{ id: 1, name: 'Cliente Norte', active: true }, { id: 2, name: 'Cliente Sur', active: true }]
const circuits = [
  { id: 11, customer_id: 1, circuit_code: 'NORTE-01', description: 'Oficina central', active: true },
  { id: 22, customer_id: 2, circuit_code: 'SUR-02', description: 'Bodega remota', active: true },
]
const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } })

function setup(initial: Partial<AdminRequestValues> = {}, disabled = false, failedCatalog?: string) {
  const fetcher = vi.fn((path: string) => {
    const url = new URL(path, 'http://local')
    if (url.pathname === failedCatalog) return Promise.resolve(new Response(null, { status: 503 }))
    return Promise.resolve(json(path.includes('/responsibles?') ? people
      : path.includes('/customers?') ? customers
      : path.includes('/circuits?') ? circuits.filter(row => String(row.customer_id) === url.searchParams.get('customer_id'))
      : [{ id: 2, name: 'Asignación de IP', active: true }]))
  })
  vi.stubGlobal('fetch', fetcher)
  function Form() {
    const [values, setValues] = useState({ ...blankValues(), ...initial })
    return <><AdminRequestFields value={values} onChange={setValues} disabled={disabled} /><output data-testid="values">{JSON.stringify(values)}</output></>
  }
  render(<Form />)
  return fetcher
}
const values = () => JSON.parse(screen.getByTestId('values').textContent!)

it.each([
  ['/api/customers', 'clientes'],
  ['/api/responsibles', 'responsables'],
  ['/api/admin-request-types', 'tipos de solicitud'],
])('identifies a failure in %s without losing other catalogs', async (path, label) => {
  setup({ requester_id: '7', customer_id: '1', type_id: '2' }, false, path)
  expect(await screen.findByRole('alert')).toHaveTextContent(`Catálogos no disponibles: ${label}.`)
  await waitFor(() => {
    if (path !== '/api/responsibles') expect(screen.getByLabelText('Solicitante')).toHaveValue('Marta Solicitante')
    if (path !== '/api/customers') expect(screen.getByLabelText('Cliente (opcional)')).toHaveValue('Cliente Norte')
    if (path !== '/api/admin-request-types') expect(screen.getByRole('option', { name: 'Asignación de IP' })).toBeVisible()
  })
  expect(values()).toMatchObject({ requester_id: '7', customer_id: '1', type_id: '2' })
})

it.each([
  ['Solicitante', 'marta', 'Marta Solicitante', 'requester_id', '7'],
  ['Responsable de ejecución (opcional)', 'jose', 'José Ejecutor', 'executor_id', '8'],
  ['Cliente (opcional)', 'sur', 'Cliente Sur', 'customer_id', '2'],
  ['Circuito (opcional)', 'central', 'NORTE-01 — Oficina central', 'circuit_id', '11'],
].flatMap(row => ['mouse', 'keyboard'].map(mode => [...row, mode])))('searches %s (%s → %s, %s=%s) with %s', async (label, query, option, field, id, mode) => {
  const fetcher = setup({ customer_id: '1' })
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(4))
  await screen.findByRole('option', { name: 'Asignación de IP' })
  const input = screen.getByRole('combobox', { name: label })
  expect(input.tagName).toBe('INPUT')
  fireEvent.click(input)
  fireEvent.change(input, { target: { value: 'no existe coincidencia' } })
  expect(screen.getByText('Sin coincidencias.')).toBeVisible()
  fireEvent.change(input, { target: { value: query } })
  expect(await screen.findByRole('option', { name: option })).toBeVisible()
  expect(fetcher).toHaveBeenCalledTimes(4)
  if (mode === 'keyboard') { fireEvent.keyDown(input, { key: 'ArrowDown' }); fireEvent.keyDown(input, { key: 'Enter' }) }
  else fireEvent.click(screen.getByRole('option', { name: option }))
  expect(values()[field]).toBe(id)
  expect(screen.queryByRole('button', { name: /Crear|Agregar/ })).not.toBeInTheDocument()
})

it('preserves saved inactive values and clears optional fields', async () => {
  setup({ requester_id: '9', executor_id: '10', customer_id: '1', circuit_id: '11', type_id: '2' })
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Solicitante' })).toHaveValue('Persona histórica'))
  expect(screen.getByRole('combobox', { name: 'Responsable de ejecución (opcional)' })).toHaveValue('Ejecutor histórico')
  expect(screen.getByRole('combobox', { name: 'Cliente (opcional)' })).toHaveValue('Cliente Norte')
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Circuito (opcional)' })).toHaveValue('NORTE-01 — Oficina central'))
  fireEvent.click(screen.getByRole('button', { name: 'Limpiar Responsable de ejecución' }))
  expect(values().executor_id).toBe('')
  fireEvent.click(screen.getByRole('button', { name: 'Limpiar Circuito' }))
  expect(values().circuit_id).toBe('')
  fireEvent.click(screen.getByRole('button', { name: 'Limpiar Cliente' }))
  expect(values()).toMatchObject({ requester_id: '9', executor_id: '', customer_id: '', circuit_id: '', type_id: '2' })
  expect(screen.getByRole('combobox', { name: 'Circuito (opcional)' })).toBeDisabled()
})

it('keeps circuits scoped to the selected customer and clears the old circuit', async () => {
  const fetcher = setup({ customer_id: '1', circuit_id: '11' })
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Circuito (opcional)' })).toHaveValue('NORTE-01 — Oficina central'))
  const customer = screen.getByRole('combobox', { name: 'Cliente (opcional)' })
  fireEvent.click(customer)
  fireEvent.click(screen.getByRole('option', { name: 'Cliente Sur' }))
  expect(values()).toMatchObject({ customer_id: '2', circuit_id: '' })
  const circuit = screen.getByRole('combobox', { name: 'Circuito (opcional)' })
  fireEvent.click(circuit)
  expect(screen.queryByRole('option', { name: /NORTE-01/ })).not.toBeInTheDocument()
  fireEvent.change(circuit, { target: { value: 'SUR-02' } })
  fireEvent.click(await screen.findByRole('option', { name: 'SUR-02 — Bodega remota' }))
  expect(values().circuit_id).toBe('22')
  expect(fetcher.mock.calls.filter(([path]) => path.includes('/circuits?'))).toHaveLength(2)
})

it('keeps date and type native, the requester required, and disabled controls noninteractive', async () => {
  setup({ customer_id: '1' }, true)
  for (const label of ['Solicitante', 'Responsable de ejecución (opcional)', 'Cliente (opcional)', 'Circuito (opcional)']) {
    expect(screen.getByRole('combobox', { name: label })).toBeDisabled()
  }
  expect(screen.getByLabelText('Fecha de solicitud')).toHaveAttribute('type', 'date')
  expect(screen.getByLabelText('Fecha de solicitud')).toBeRequired()
  expect(screen.getByRole('combobox', { name: 'Tipo de solicitud' }).tagName).toBe('SELECT')
  expect(screen.getByRole('combobox', { name: 'Tipo de solicitud' })).toBeRequired()
  expect(screen.getByRole('combobox', { name: 'Solicitante' })).toHaveAttribute('aria-required', 'true')
})

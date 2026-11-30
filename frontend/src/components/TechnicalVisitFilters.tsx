import { useEffect, useState } from 'react'
import { listCircuits, listCustomers, listDepartments, listResponsibles } from '../api'
import type { Circuit, Customer, NamedCatalog } from '../types/catalog'
import { reportPeriod } from '../lib/reportPeriod'
import { FilterBar, FilterPanelGroup } from './FilterBar'
import { FormField } from './FormField'
import { PeriodShortcuts } from './PeriodShortcuts'
import { RequestState } from './RequestState'
import { SearchableSelect } from './SearchableSelect'

interface Props { params: URLSearchParams; change: (values: Record<string, string>) => void; clear: () => void }
const message = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback

/** Same FilterBar, selectors and customer→circuit linking as TicketFilters, with the visit-specific fields. */
export function TechnicalVisitFilters({ params, change, clear }: Props) {
  const [catalogs, setCatalogs] = useState<{ customers: Customer[]; departments: NamedCatalog[]; responsibles: NamedCatalog[] } | null>(null)
  const [circuits, setCircuits] = useState<Circuit[]>([])
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const [quickPeriod, setQuickPeriod] = useState({ value: 'all', from: '', to: '' })
  const from = params.get('from') ?? '', to = params.get('to') ?? ''
  const customerId = params.get('customer_id') ?? '', circuitId = params.get('circuit_id') ?? ''
  const selectedPeriod = quickPeriod.from === from && quickPeriod.to === to ? quickPeriod.value : from || to ? 'custom' : 'all'
  function choosePeriod(value: string) {
    const range = value === 'all' ? { from: '', to: '' } : value === 'custom' ? { from, to } : reportPeriod(new URLSearchParams({ period: value }))
    setQuickPeriod({ value, from: range.from, to: range.to })
    if (value !== 'custom') change({ from: range.from, to: range.to })
  }
  function changeDate(key: 'from' | 'to', value: string) {
    setQuickPeriod({ value: 'custom', from: key === 'from' ? value : from, to: key === 'to' ? value : to })
    change({ [key]: value })
  }
  useEffect(() => {
    const controller = new AbortController()
    setCatalogError(null)
    Promise.all([listCustomers(controller.signal, true), listDepartments(controller.signal, true), listResponsibles(controller.signal, true)])
      .then(([customers, departments, responsibles]) => { if (!controller.signal.aborted) setCatalogs({ customers, departments, responsibles }) })
      .catch((error: unknown) => { if (!controller.signal.aborted) setCatalogError(message(error, 'Error cargando catálogos.')) })
    return () => controller.abort()
  }, [retry])
  useEffect(() => {
    const controller = new AbortController()
    setCircuits([])
    listCircuits(customerId ? Number(customerId) : undefined, controller.signal, true)
      .then((items) => { if (!controller.signal.aborted) setCircuits(items) })
      .catch((error: unknown) => { if (!controller.signal.aborted) setCatalogError(message(error, 'Error cargando circuitos.')) })
    return () => controller.abort()
  }, [customerId, retry])
  function chooseCustomer(value: string) {
    const selected = circuits.find((item) => String(item.id) === circuitId)
    change({ customer_id: value, ...(value && circuitId && (!selected || String(selected.customer_id) !== value) ? { circuit_id: '' } : {}) })
  }
  function chooseCircuit(value: string) {
    const selected = circuits.find((item) => String(item.id) === value)
    change({ circuit_id: value, ...(!customerId && selected ? { customer_id: String(selected.customer_id) } : {}) })
  }
  const named = [['department_id', 'Departamento', catalogs?.departments], ['responsible_id', 'Responsable técnico', catalogs?.responsibles]] as const
  const catalogName = (key: string, items?: NamedCatalog[]) => items?.find((item) => String(item.id) === params.get(key))?.name ?? `#${params.get(key)}`
  const chips = [
    ...(params.get('reference') ? [{ label: 'Número', value: params.get('reference')!, onRemove: () => change({ reference: '' }) }] : []),
    ...(params.get('ticket') ? [{ label: 'Ticket', value: params.get('ticket')!, onRemove: () => change({ ticket: '' }) }] : []),
    ...(customerId ? [{ label: 'Cliente', value: catalogs?.customers.find((item) => String(item.id) === customerId)?.customer_code ?? `#${customerId}`, onRemove: () => change({ customer_id: '' }) }] : []),
    ...(circuitId ? [{ label: 'Circuito', value: circuits.find((item) => String(item.id) === circuitId)?.circuit_code ?? `#${circuitId}`, onRemove: () => change({ circuit_id: '' }) }] : []),
    ...named.flatMap(([key, label, items]) => params.get(key) ? [{ label, value: catalogName(key, items), onRemove: () => change({ [key]: '' }) }] : []),
    ...(['from', 'to'] as const).flatMap((key) => params.get(key) ? [{ label: key === 'from' ? 'Desde' : 'Hasta', value: params.get(key)!, onRemove: () => changeDate(key, '') }] : []),
  ]
  const disabled = !catalogs
  return <>
    <FilterBar
      label="Filtros de visitas técnicas"
      theme="blue"
      chips={chips}
      panelCount={['ticket', 'department_id', 'responsible_id', 'from', 'to'].filter((key) => params.get(key)).length}
      onClear={() => { setQuickPeriod({ value: 'all', from: '', to: '' }); clear() }}
      search={<FormField id="filter-reference" label="Número de visita"><input
        id="filter-reference"
        className="form-input"
        type="search"
        placeholder="Ej. VT-2026-001"
        value={params.get('reference') ?? ''}
        onChange={(event) => change({ reference: event.target.value })}
      /></FormField>}
      quick={<>
        <div className="filter-bar-quick"><FormField id="filter-customer" label="Cliente"><SearchableSelect
          id="filter-customer"
          label="Cliente"
          value={customerId}
          options={(catalogs?.customers ?? []).map((item) => ({ value: String(item.id), label: `${item.customer_code} — ${item.name}` }))}
          onChange={chooseCustomer}
          disabled={disabled}
          placeholder="Todos los clientes"
          emptyMessage="No hay clientes."
          noMatchMessage="No se encontraron clientes."
        /></FormField></div>
        <div className="filter-bar-quick"><FormField id="filter-circuit" label="Circuito"><SearchableSelect
          id="filter-circuit"
          label="Circuito"
          value={circuitId}
          options={circuits.map((item) => ({ value: String(item.id), label: `${item.circuit_code} — ${item.description}` }))}
          onChange={chooseCircuit}
          placeholder="Todos los circuitos"
          emptyMessage="No hay circuitos."
          noMatchMessage="No se encontraron circuitos."
        /></FormField></div>
      </>}
      primary={<PeriodShortcuts label="Período de visitas" value={selectedPeriod} onChange={choosePeriod} includeAll />}
      panel={<>
        <FilterPanelGroup title="Ticket y asignación">
          <FormField id="filter-ticket" label="Ticket asociado"><input
            id="filter-ticket"
            className="form-input"
            type="search"
            placeholder="Referencia del ticket"
            value={params.get('ticket') ?? ''}
            onChange={(event) => change({ ticket: event.target.value })}
          /></FormField>
          <FormField id="filter-department_id" label="Departamento"><select
            id="filter-department_id"
            className="form-input"
            disabled={disabled}
            value={params.get('department_id') ?? ''}
            onChange={(event) => change({ department_id: event.target.value })}
          ><option value="">Todos</option>{catalogs?.departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></FormField>
          <FormField id="filter-responsible_id" label="Responsable técnico"><SearchableSelect
            id="filter-responsible_id"
            label="Responsable técnico"
            value={params.get('responsible_id') ?? ''}
            options={(catalogs?.responsibles ?? []).map((item) => ({ value: String(item.id), label: item.name }))}
            onChange={(value) => change({ responsible_id: value })}
            disabled={disabled}
            placeholder="Todos"
            emptyMessage="No hay registros."
            noMatchMessage="No hay coincidencias."
          /></FormField>
        </FilterPanelGroup>
        <FilterPanelGroup title="Fechas">
          <FormField id="filter-from" label="Desde"><input id="filter-from" type="date" className="form-input" value={from} onChange={(event) => changeDate('from', event.target.value)} /></FormField>
          <FormField id="filter-to" label="Hasta"><input id="filter-to" type="date" className="form-input" value={to} onChange={(event) => changeDate('to', event.target.value)} /></FormField>
          <p className="text-sm text-slate-400">Rango sobre la fecha de visita, ambos días incluidos. El departamento es el actual del responsable.</p>
        </FilterPanelGroup>
      </>}
    />
    {catalogError && <RequestState
      compact
      error={catalogError}
      errorTitle=""
      retryText="Reintentar filtros"
      onRetry={() => setRetry(retry + 1)}
      className="-mt-2 mb-4"
    />}
  </>
}

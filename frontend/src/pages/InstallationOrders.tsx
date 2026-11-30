import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { listCustomers } from '../api'
import {
  installationError,
  installationSummary,
  listInstallationOrders,
  listInstallationRequests,
} from '../api/installationOrders'
import { usePermissions } from '../auth/permissions'
import { PageHeading } from '../components/PageHeading'
import { FilterBar, FilterSegment } from '../components/FilterBar'
import { PaginationBar } from '../components/PaginationBar'
import { RequestState } from '../components/RequestState'
import type {
  InstallationOrder,
  InstallationRequest,
  InstallationSummary,
} from '../types/installationOrders'
import { installationStates, orderTypeLabels } from '../types/installationOrders'
import type { Customer } from '../types/catalog'
import { formatDate } from '../lib/format'
import { ticketynTimezone } from '../lib/datetime'
import '../styles/installationOrders.css'
const labels:Record<string,string>={q:'Búsqueda',customer_id:'Cliente',date_from:'Desde',date_to:'Hasta',linked:'Circuito vinculado',order_type:'Tipo de orden',sender:'Remitente',subject:'Asunto',has_draft:'Con borrador'}
export function InstallationOrders(){
 const access=usePermissions(),[params,setParams]=useSearchParams(),[items,setItems]=useState<(InstallationOrder|InstallationRequest)[]>([]),[total,setTotal]=useState<number|null>(null),[summary,setSummary]=useState<InstallationSummary|null>(null),[customers,setCustomers]=useState<Customer[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState<string|null>(null),[retry,setRetry]=useState(0)
 const tab=access.can('installation_requests.review') && (params.get('tab')!=='orders' || !access.can('installation_orders.view'))?'inbox':'orders',state=params.get('state')??'attend',offset=Number(params.get('offset')??0),limit=20
 const query=new URLSearchParams(params);query.delete('tab');query.delete('state');query.set('limit',String(limit));query.set('offset',String(offset))
 if(tab==='inbox'){if(state==='attend')query.set('pending','true');else if(state!=='all')query.set('state',state);query.delete('customer_id');query.delete('linked');query.delete('order_type')}else{query.delete('sender');query.delete('subject');query.delete('has_draft')}
 const key=query.toString()
 function set(name:string,value:string){setParams(old=>{const next=new URLSearchParams(old);if(value)next.set(name,value);else next.delete(name);if(name!=='offset')next.delete('offset');return next})}
 useEffect(()=>{const controller=new AbortController();setLoading(true);setError(null);setItems([]);setTotal(null);const load=tab==='inbox'?listInstallationRequests:listInstallationOrders;load(new URLSearchParams(key),controller.signal).then(result=>{if(!controller.signal.aborted){setItems(result.data);setTotal(result.total);setLoading(false)}}).catch(cause=>{if(!controller.signal.aborted){setError(installationError(cause));setLoading(false)}});return()=>controller.abort()},[key,tab,retry])
 useEffect(()=>{if(!access.can('installation_requests.review'))return;const controller=new AbortController();installationSummary(controller.signal).then(data=>{if(!controller.signal.aborted)setSummary(data)}).catch(()=>{if(!controller.signal.aborted)setSummary(null)});return()=>controller.abort()},[retry,access])
 useEffect(()=>{if(tab!=='orders')return;const controller=new AbortController();listCustomers(controller.signal).then(rows=>{if(!controller.signal.aborted)setCustomers(rows)}).catch(()=>{});return()=>controller.abort()},[tab])
 const chips=Object.entries(labels).flatMap(([name,label])=>{const value=params.get(name);return value?[{key:name,label,value:`${name==='customer_id'?customers.find(c=>String(c.id)===value)?.name ?? value:name==='linked'?value==='true'?'Sí':'No':name==='order_type'?value==='UNCLASSIFIED'?'Sin clasificar':orderTypeLabels[value as keyof typeof orderTypeLabels]??value:name==='has_draft'?'Sí':value}`,onRemove:()=>set(name,'')}]:[]})
 return <><PageHeading
   title="Órdenes de instalación"
   description="Solicitudes originales, validación humana y antecedentes de los circuitos."
   theme="emerald"
   action={access.can('installation_orders.create')?<Link className="button-primary button-primary--emerald" to="/installation-orders/new">Registrar orden manual</Link>:undefined}
 />
 <div
   className="segmented-control segmented-control--soft segmented-control--emerald installation-section-tabs mb-5"
   role="group"
   aria-label="Sección de órdenes"
 >{access.can('installation_requests.review') && <button type="button" className="segment-button" aria-pressed={tab==='inbox'} onClick={()=>setParams({tab:'inbox'})}>Bandeja de solicitudes{summary?` (${summary.to_attend})`:''}</button>}{access.can('installation_orders.view') && <button type="button" className="segment-button" aria-pressed={tab==='orders'} onClick={()=>setParams({tab:'orders'})}>Órdenes</button>}</div>
 {tab==='inbox' && <><p className="mb-4 text-sm text-slate-300">Recibir un correo no crea una orden automáticamente. Revisa y valida la solicitud antes de registrarla.</p><FilterSegment
   theme="emerald"
   label="Estado de las solicitudes"
   value={state}
   onChange={value=>set('state',value)}
   options={([['attend','Por atender',summary?.to_attend],['PENDING','Pendiente',summary?.pending],['REVIEWING','En revisión',summary?.reviewing],['PROCESSED','Procesada',summary?.processed],['DISCARDED','Descartada',summary?.discarded],['all','Todas',summary?summary.pending+summary.reviewing+summary.processed+summary.discarded:undefined]] as const).map(([value,label,count])=>[value,`${label}${count===undefined?'':` (${count})`}`])}
 /></>}
 <FilterBar theme="emerald" label="Filtros de órdenes de instalación" search={<label className="w-full">Buscar<input
   className="form-input"
   type="search"
   value={params.get('q')??''}
   onChange={e=>set('q',e.target.value)}
   placeholder={tab==='inbox'?'Remitente o asunto':'Referencia, cliente o servicio'}
 /></label>}
 quick={tab==='inbox'?<label className="flex items-center gap-2"><input type="checkbox" checked={params.get('has_draft')==='true'} onChange={e=>set('has_draft',e.target.checked?'true':'')}/>Con borrador</label>:<><label>Tipo de orden<select className="form-input" value={params.get('order_type')??''} onChange={e=>set('order_type',e.target.value)}><option value="">Todos</option><option value="NORMAL">Normal</option><option value="EXTRAORDINARY">Extraordinaria</option><option value="UNCLASSIFIED">Sin clasificar</option></select></label><label>Vinculación<select className="form-input" value={params.get('linked')??''} onChange={e=>set('linked',e.target.value)}><option value="">Todas</option><option value="true">Con circuito</option><option value="false">Sin circuito</option></select></label></>}
 primary={<><label>Desde<input className="form-input" type="date" value={params.get('date_from')??''} onChange={e=>set('date_from',e.target.value)}/></label><label>Hasta<input className="form-input" type="date" value={params.get('date_to')??''} onChange={e=>set('date_to',e.target.value)}/></label>{tab==='orders'?<label>Cliente<select className="form-input" value={params.get('customer_id')??''} onChange={e=>set('customer_id',e.target.value)}><option value="">Todos los clientes</option>{customers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>:<><label>Remitente<input className="form-input" value={params.get('sender')??''} onChange={e=>set('sender',e.target.value)}/></label><label>Asunto<input className="form-input" value={params.get('subject')??''} onChange={e=>set('subject',e.target.value)}/></label></>}
 </>} chips={chips} onClear={()=>setParams({tab,...(tab==='inbox'?{state}:{})})}/>
 <RequestState
   loading={loading}
   error={error}
   empty={!loading && !error && !items.length}
   emptyTitle={tab==='inbox'?'No hay solicitudes para estos filtros.':'No hay órdenes para estos filtros.'}
   onRetry={()=>setRetry(v=>v+1)}
 />
 {!loading && !error && items.length>0 && <div className="panel overflow-x-auto mt-4"><table className="installation-table"><caption className="sr-only">{tab==='inbox'?'Solicitudes de instalación':'Órdenes registradas'}</caption><thead><tr>{(tab==='inbox'?['Recibido','Remitente y asunto','Adjuntos','Estado','Revisor','Orden generada','Acciones']:['Referencia','Tipo','Cliente','Servicio','Fecha de solicitud','Autor','Circuito','Acciones']).map(label=><th key={label} scope="col">{label}</th>)}</tr></thead><tbody>{items.map(item=>tab==='inbox'?(()=>{const row=item as InstallationRequest;return <tr key={row.id}><td>{formatDate(row.received_at,ticketynTimezone)}</td><td className="min-w-48"><p>{row.sender}</p><p className="font-semibold">{row.subject || 'Sin asunto'}</p>{row.has_draft && <span className="status-badge status-neutral">Con borrador</span>}</td><td>{row.attachment_count}</td><td>{installationStates[row.state]}</td><td>{row.reviewer?.name ?? 'Sin revisor'}</td><td>{row.order_id && access.can('installation_orders.view')?<Link className="text-emerald-400 underline" to={`/installation-orders/${row.order_id}`}>Consultar orden</Link>:'—'}</td><td><Link className="text-emerald-400 underline" to={`/installation-requests/${row.id}`}>{['PENDING','REVIEWING'].includes(row.state)?'Revisar solicitud':'Consultar solicitud'}</Link></td></tr>})():(()=>{const row=item as InstallationOrder;return <tr key={row.id}><td><Link className="text-emerald-400 font-mono underline" to={`/installation-orders/${row.id}`}>{row.reference}</Link></td><td><span className={`status-badge ${row.order_type==='EXTRAORDINARY'?'status-warning':'status-neutral'}`}>{row.order_type?orderTypeLabels[row.order_type]:'Sin clasificar'}</span></td><td>{row.customer?.name}</td><td>{row.technical?.service_type?.name ?? row.service ?? 'No disponible'}</td><td>{formatDate(row.requested_at,ticketynTimezone)}</td><td>{row.author?.name}</td><td>{row.circuit?(access.can('circuits.view')?<Link to={`/circuits/${row.circuit.id}`} className="text-emerald-400 underline">{row.circuit.circuit_code}</Link>:row.circuit.circuit_code):'Sin circuito'}</td><td><Link className="text-emerald-400 underline" to={`/installation-orders/${row.id}`}>Ver detalle</Link></td></tr>})())}</tbody></table></div>}
 <PaginationBar
   page={Math.floor(offset/limit)+1}
   info={total===null?'Total no disponible':`${total} registros`}
   onPrevious={()=>set('offset',String(Math.max(0,offset-limit)))}
   onNext={()=>set('offset',String(offset+limit))}
   previousDisabled={loading || offset<=0}
   nextDisabled={loading || Boolean(error) || (total===null?items.length<limit:offset+limit>=total)}
 /></>
}

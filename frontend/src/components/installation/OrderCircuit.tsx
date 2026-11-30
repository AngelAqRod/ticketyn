import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router'
import {
  listCircuits,
  listNodes,
  listSectors,
  listServiceTypes,
  listCpeModels,
} from '../../api'
import {
  createInstallationCircuit,
  installationError,
  linkInstallationCircuit,
  unlinkInstallationCircuit,
} from '../../api/installationOrders'
import type { InstallationOrder } from '../../types/installationOrders'
import type { Circuit, NamedCatalog } from '../../types/catalog'
import { usePermissions } from '../../auth/permissions'
import { FormField } from '../FormField'
import { SearchableSelect } from '../SearchableSelect'
import { CircuitDistributionFields } from '../CircuitDistributionFields'
import { CapacityFields } from '../CapacityFields'
import {
  CircuitLocationFields,
  blankLocation,
  locationPayload,
} from '../CircuitLocationFields'
import type { LocationDraft } from '../CircuitLocationFields'
import { capacityInMicroMbps } from '../../lib/capacity'
import { RequestState } from '../RequestState'
export function OrderCircuit({order,onChange}: {order:InstallationOrder;onChange:(order:InstallationOrder)=>void}) {
 const access=usePermissions(),[mode,setMode]=useState<'create'|'associate'|null>(null),[circuits,setCircuits]=useState<Circuit[]>([]),[nodes,setNodes]=useState<NamedCatalog[]>([]),[sectors,setSectors]=useState<NamedCatalog[]>([]),[services,setServices]=useState<NamedCatalog[]>([]),[models,setModels]=useState<NamedCatalog[]>([]),[error,setError]=useState<string|null>(null),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[retry,setRetry]=useState(0),[circuitId,setCircuitId]=useState(''),[code,setCode]=useState(''),[description,setDescription]=useState(order.service ?? ''),[node,setNode]=useState(''),[sector,setSector]=useState(''),[service,setService]=useState(''),[model,setModel]=useState(''),[ip,setIp]=useState(''),[device,setDevice]=useState(''),[port,setPort]=useState(''),[capacity,setCapacity]=useState(''),[unit,setUnit]=useState('Mbps'),[nested,setNested]=useState(false),[location,setLocation]=useState<LocationDraft>(blankLocation),sending=useRef(false)
 const changeNested=useCallback((value:boolean)=>setNested(value),[])
 useEffect(()=>{if(!mode)return;const controller=new AbortController();setLoading(true);setError(null)
 const load=mode==='associate'?listCircuits(order.customer_id,controller.signal).then(setCircuits):Promise.all([listNodes(controller.signal),listSectors(controller.signal),listServiceTypes(controller.signal),listCpeModels(controller.signal)]).then(([n,s,t,m])=>{if(!controller.signal.aborted){setNodes(n);setSectors(s);setServices(t);setModels(m)}})
 load.then(()=>{if(!controller.signal.aborted)setLoading(false)}).catch(cause=>{if(!controller.signal.aborted){setLoading(false);setError(installationError(cause))}});return()=>controller.abort()
 },[mode,order.customer_id,retry])
 async function submit(event?:FormEvent,unlink=false){event?.preventDefault();if(sending.current || nested)return;sending.current=true;setBusy(true);setError(null)
 try{let saved:InstallationOrder;if(unlink){if(!window.confirm('¿Desvincular el circuito? Se conservarán ambos registros y su historial.'))return;saved=await unlinkInstallationCircuit(order.id)}else if(mode==='associate'){if(!circuitId)throw new Error('Selecciona un circuito existente.');saved=await linkInstallationCircuit(order.id,Number(circuitId))}else{if(!code.trim() || !description.trim() || !node || !sector)throw new Error('Completa código, descripción, nodo y sector.');if(capacity)capacityInMicroMbps(capacity,unit);saved=await createInstallationCircuit(order.id,{...locationPayload(location),customer_id:order.customer_id,circuit_code:code.trim(),description:description.trim(),node_id:Number(node),sector_id:Number(sector),active:true,cpe_management_ip:ip.trim() || null,...(service?{service_type_id:Number(service)}:{}),...(model?{cpe_model_id:Number(model)}:{}),...(device?{distribution_device_id:Number(device)}:{}),...(port?{distribution_port_id:Number(port)}:{}),...(capacity?{initial_capacity:capacity,initial_capacity_unit:unit}:{})})}onChange(saved);setMode(null)}catch(cause){setError(installationError(cause))}finally{sending.current=false;setBusy(false)}}
 const legacy=order.order_type===null
 if(order.order_type==='EXTRAORDINARY')return null
 return <section className="panel installation-section"><h2>Circuito asociado</h2>{order.circuit?<div className="flex flex-wrap gap-4 items-center">{access.can('circuits.view')?<Link className="text-emerald-400 underline font-mono" to={`/circuits/${order.circuit.id}`}>{order.circuit.circuit_code}</Link>:<span>{order.circuit.circuit_code}</span>}{legacy && access.can('installation_orders.link') && <button className="button-secondary" type="button" disabled={busy} onClick={()=>void submit(undefined,true)}>Desvincular circuito</button>}</div>:<><p className="text-slate-400 mb-4">Sin circuito. La orden se conserva independientemente.</p>{legacy && access.can('installation_orders.link') && <div className="flex flex-wrap gap-3">{access.any('circuits.create','context.circuits.create') && <button className="button-primary button-primary--emerald" onClick={()=>setMode('create')}>Crear circuito</button>}{access.any('circuits.view','circuits.lookup') && <button className="button-secondary" onClick={()=>setMode('associate')}>Asociar circuito existente</button>}</div>}</>}
 <RequestState compact loading={loading} error={error} onRetry={mode?()=>setRetry(v=>v+1):undefined}/>
 {mode && !order.circuit && <form
   className="mt-5"
   aria-label={mode==='create'?'Crear circuito desde la orden':'Asociar circuito existente'}
   onSubmit={event=>void submit(event)}
   noValidate
 ><fieldset disabled={busy || loading} className="installation-fields"><legend>{mode==='create'?'Nuevo circuito':'Selecciona un circuito del cliente'}</legend>
 {mode==='associate'?<SearchableSelect
   id="installation-circuit"
   label="Circuito existente"
   value={circuitId}
   onChange={setCircuitId}
   options={circuits.map(c=>({value:String(c.id),label:`${c.circuit_code} — ${c.description}`}))}
   placeholder="Selecciona un circuito"
   emptyMessage="No hay circuitos disponibles."
   noMatchMessage="No se encontraron circuitos."
 />:<>
 <FormField id="installation-circuit-code" label="Código de circuito" required><input id="installation-circuit-code" className="form-input" value={code} onChange={e=>setCode(e.target.value)}/></FormField>
 <FormField id="installation-circuit-description" label="Descripción" required><input id="installation-circuit-description" className="form-input" value={description} onChange={e=>setDescription(e.target.value)}/></FormField>
 {([['sector','Sector',sector,sectors],['node','Nodo de distribución',node,nodes],['service','Tipo de servicio',service,services],['model','Modelo de CPE',model,models]] as const).map(([key,label,value,rows])=><FormField key={key} id={`installation-circuit-${key}`} label={label} required={key==='sector' || key==='node'}><select
   id={`installation-circuit-${key}`}
   className="form-input"
   value={value}
   onChange={e=>{const val=e.target.value;if(key==='node'){setNode(val);setDevice('');setPort('')}else if(key==='sector')setSector(val);else if(key==='service')setService(val);else setModel(val)}}
 ><option value="">Selecciona una opción</option>{rows.map(row=><option value={row.id} key={row.id}>{row.name}</option>)}</select></FormField>)}
 <CircuitLocationFields idPrefix="installation-location" value={location} onChange={setLocation}/>
 <CapacityFields
   id="installation-capacity"
   label="Capacidad inicial"
   value={capacity}
   unit={unit}
   onChange={(value,u)=>{setCapacity(value);setUnit(u)}}
 />
 <FormField id="installation-ip" label="IP de gestión CPE"><input id="installation-ip" className="form-input" value={ip} onChange={e=>setIp(e.target.value)}/></FormField>
 <CircuitDistributionFields
   nodeId={node}
   nodeName={nodes.find(n=>String(n.id)===node)?.name ?? ''}
   deviceId={device}
   portId={port}
   disabled={busy || loading}
   onModalChange={changeNested}
   onChange={(d,p)=>{setDevice(d);setPort(p)}}
 />
 </>}
 </fieldset><div className="mt-5 flex gap-3"><button type="submit" className="button-primary button-primary--emerald" disabled={busy || loading || nested}>{busy?'Guardando…':mode==='create'?'Crear y vincular circuito':'Vincular circuito'}</button><button type="button" className="button-secondary" disabled={busy || nested} onClick={()=>setMode(null)}>Cancelar</button></div><p className="mt-3 text-sm text-slate-400">Esta operación no crea una activación.</p></form>}
 </section>
}

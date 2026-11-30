import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { usePermissions } from '../auth/permissions'
import { PageHeading } from '../components/PageHeading'
import { RequestState } from '../components/RequestState'
import {
  InstallationDocuments,
  InstallationHistory,
} from '../components/installation/Documents'
import {
  OrderFields,
  orderPayload,
  orderValues,
} from '../components/installation/OrderFields'
import {
  discardInstallationRequest,
  getInstallationRequest,
  installationError,
  processInstallationRequest,
  reviewInstallationRequest,
  saveInstallationDraft,
} from '../api/installationOrders'
import { installationStates } from '../types/installationOrders'
import type {
  InstallationOrderInput,
  InstallationRequest,
} from '../types/installationOrders'
import { formatDate } from '../lib/format'
import { ticketynTimezone } from '../lib/datetime'
import '../styles/installationOrders.css'
export function InstallationRequestDetail(){
 const id=Number(useParams().id),navigate=useNavigate(),access=usePermissions(),[request,setRequest]=useState<InstallationRequest|null>(null),[values,setValues]=useState(orderValues),[error,setError]=useState<string|null>(null),[notice,setNotice]=useState<string|null>(null),[busy,setBusy]=useState(false),[retry,setRetry]=useState(0),[mobile,setMobile]=useState('form'),[reason,setReason]=useState(''),[discard,setDiscard]=useState(false),[conflict,setConflict]=useState(false),sending=useRef(false)
 useEffect(()=>{const controller=new AbortController();setRequest(null);setError(null);setConflict(false);getInstallationRequest(id,controller.signal).then(row=>{if(!controller.signal.aborted){setRequest(row);setValues(orderValues(row.draft?.data));}}).catch(cause=>{if(!controller.signal.aborted)setError(installationError(cause))});return()=>controller.abort()},[id,retry])
 const editable=Boolean(request && ['PENDING','REVIEWING'].includes(request.state)),version=request?.draft?.version ?? 0
 async function action(kind:'review'|'draft'|'process'|'discard'){
 if(!request || sending.current || conflict)return;sending.current=true;setBusy(true);setError(null);setNotice(null)
 try{if(kind==='review'){setRequest(await reviewInstallationRequest(id));setNotice('Revisión iniciada.')}else if(kind==='draft'){setRequest(await saveInstallationDraft(id,orderPayload(values,true),version));setNotice('Borrador guardado.')}else if(kind==='process'){const row=await processInstallationRequest(id,orderPayload(values) as InstallationOrderInput,version);navigate(`/installation-orders/${row.id}`)}else{if(!reason.trim())throw new Error('Indica el motivo del descarte.');setRequest(await discardInstallationRequest(id,reason.trim()));setDiscard(false)}}catch(cause){setError(installationError(cause));if(cause && typeof cause==='object' && 'status' in cause && cause.status===409)setConflict(true)}finally{sending.current=false;setBusy(false)}}
 if(!request)return <RequestState loading={!error} error={error} onRetry={()=>setRetry(v=>v+1)}/>
 return <><PageHeading
   title={request.subject || 'Solicitud sin asunto'}
   description={`Solicitud de instalación · ${installationStates[request.state]}`}
   theme="emerald"
   action={<Link to="/installation-orders" className="button-secondary">Volver a solicitudes</Link>}
 />
 <p className="mb-4 text-sm text-slate-300">Recibir un correo no crea una orden automáticamente. Es necesaria la validación humana.</p>
 <RequestState compact error={error}/>{notice && <p role="status" className="mb-4 text-emerald-300">{notice}</p>}
 {conflict && <p role="alert" className="mb-4">La solicitud cambió en otra sesión. Tus campos se conservan; recarga para revisar la versión vigente antes de guardar. <button className="button-secondary" onClick={()=>{if(window.confirm('Se reemplazarán los campos locales con el borrador guardado. ¿Recargar?'))setRetry(v=>v+1)}}>Recargar solicitud</button></p>}
 <div className="installation-mobile-tabs segmented-control" role="group" aria-label="Vista de captura"><button className="segment-button" aria-pressed={mobile==='document'} onClick={()=>setMobile('document')}>Documento</button><button className="segment-button" aria-pressed={mobile==='form'} onClick={()=>setMobile('form')}>Formulario</button></div>
 <div className="installation-split" data-mobile={mobile}><section className="installation-source panel installation-section"><h2>Correo original</h2><dl className="installation-data"><div><dt>Remitente</dt><dd>{request.sender}</dd></div><div><dt>Recibido</dt><dd>{formatDate(request.received_at,ticketynTimezone)}</dd></div><div><dt>Message-ID</dt><dd>{request.message_id || 'No disponible'}</dd></div><div><dt>Revisor</dt><dd>{request.reviewer?.name ?? 'Sin revisor'}</dd></div></dl><pre className="installation-email my-5">{request.body || 'El correo no contiene texto. Revisa sus documentos adjuntos.'}</pre><InstallationDocuments documents={request.documents ?? []}/></section>
 <section className="installation-capture-form panel installation-section"><h2>Datos de la orden</h2>{request.order_id && <Link to={`/installation-orders/${request.order_id}`} className="button-secondary mb-4">Consultar orden generada</Link>}{request.discard_reason && <p className="mb-4">Motivo de descarte: {request.discard_reason}</p>}
 {editable && <><OrderFields value={values} onChange={setValues} disabled={busy || conflict}/><div className="mt-5 flex flex-wrap gap-3">{request.state==='PENDING' && <button type="button" className="button-secondary" disabled={busy || conflict} onClick={()=>void action('review')}>Iniciar revisión</button>}<button type="button" className="button-secondary" disabled={busy || conflict} onClick={()=>void action('draft')}>Guardar borrador</button>{access.can('installation_requests.process') && <button type="button" className="button-primary button-primary--emerald" disabled={busy || conflict} onClick={()=>void action('process')}>{busy?'Procesando…':'Registrar orden'}</button>}{access.can('installation_requests.discard') && <button type="button" className="button-secondary" disabled={busy || conflict} onClick={()=>setDiscard(!discard)}>Descartar solicitud</button>}</div>
 {discard && <div className="mt-5"><label className="form-label" htmlFor="discard-reason">Motivo del descarte</label><textarea className="form-input" id="discard-reason" value={reason} onChange={e=>setReason(e.target.value)} required/><button type="button" className="button-danger mt-3" disabled={busy || conflict} onClick={()=>void action('discard')}>Confirmar descarte</button></div>}</>}
 </section></div><InstallationHistory events={request.events ?? []}/></>
}

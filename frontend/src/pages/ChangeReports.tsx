import { Can, usePermissions } from '../auth/permissions'
import { categoryColor } from '../components/chartTheme'
import { useEffect,useState } from 'react'
import { Link } from 'react-router'
import { PageHeading } from '../components/PageHeading'
import { MetricStrip } from '../components/MetricStrip'
import { RequestState } from '../components/RequestState'
import { TrendChart,DistributionChart } from '../components/ReportCharts'
import { SectionHeading } from '../components/SectionHeading'
import {
  ChangeFilters,
  useChangeCatalogs,
  changeFilterKeys,
  changeQuery,
} from '../components/ChangeShared'
import { ChangeExportButtons } from './Changes'
import { useUrlFilters } from '../hooks/useUrlFilters'
import { getJson } from '../api/client'
import { ticketynTimezone } from '../lib/datetime'
import { formatDuration } from '../lib/format'
import type { ChangeSummary } from '../types/change'

// Use the shared Capsule NOC sequence, including zero-count categories.
function changeReportRows<T extends {label:string;count:number}>(rows:T[]) {
 return rows.map((row,index)=>({...row,color:categoryColor(index)}))
}
const changeStateSeries = ['Agendado','Finalizado','En ejecución']

export function ChangeReports(){
 const mayView=usePermissions().can("reports.changes.view")
 const {params,change,clear}=useUrlFilters(changeFilterKeys),catalog=useChangeCatalogs()
 const [summary,setSummary]=useState<ChangeSummary|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState<string|null>(null),[retry,setRetry]=useState(0)
 let query=new URLSearchParams(),invalid:string|null=null
 try{query=changeQuery(params);query.set('timezone',ticketynTimezone)}catch(f){invalid=f instanceof Error?f.message:'Fechas inválidas'}
 const key=query.toString()
 useEffect(()=>{if(invalid||!mayView){setSummary(null);setLoading(false);return;}const c=new AbortController();setLoading(true);setError(null);getJson<ChangeSummary>(`/api/change-reports/summary?${key}`,c.signal).then(row=>{if(!c.signal.aborted){setSummary(row);setLoading(false)}}).catch(f=>{if(!c.signal.aborted){setError(f instanceof Error?f.message:'No se pudo cargar el reporte.');setLoading(false)}});return()=>c.abort()},[key,retry,invalid,mayView])
 const k=summary?.kpis
 const statusRows=changeStateSeries.map(label=>({label,count:summary?.statuses.find(row=>row.label===label)?.count??0}))
 return <><nav className="segmented-control segmented-control--soft segmented-control--blue mb-4" aria-label="Ámbito de reportería"><Can anyOf={["reports.tickets.view","reports.tickets.export"]}><Link className="segment-button" to="/reports">Tickets</Link></Can><Can anyOf={["reports.internal_tickets.view","reports.internal_tickets.export"]}><Link className="segment-button" to="/reports?scope=internal">Tickets internos</Link></Can><Can anyOf={["reports.changes.view","reports.changes.export"]}><Link className="segment-button" aria-current="page" to="/reports?scope=changes">Control de cambios</Link></Can></nav><PageHeading
   title="Reportería de Control de cambios"
   description="Análisis por inicio propuesto. Eficiencia basada en duraciones, independiente de la puntualidad."
   action={<><button className="button-secondary rounded-full shadow-xs" onClick={()=>setRetry(retry+1)}>Actualizar</button><ChangeExportButtons report query={query} disabled={loading||Boolean(error)||Boolean(invalid)||(mayView&&!summary)}/></>}
 /><ChangeFilters params={params} change={change} clear={clear} catalogs={catalog.catalogs}/><RequestState compact error={catalog.error} onRetry={catalog.retry}/>{invalid?<p role="alert">{invalid}</p>:loading||error?<RequestState loading={loading} error={error} onRetry={()=>setRetry(retry+1)}/>:summary&&k&&<><SectionHeading number="01" title="Resumen"/><MetricStrip
   variant="light"
   layout="internal-summary"
   items={[{label:'Cambios registrados',value:k.total,color:'lilac'},{label:'Finalizados',value:k.finished,color:'mint'},{label:'Agendados',value:k.scheduled,color:'amber'},{label:'En ejecución',value:k.executing,color:'ice'},{label:'Duración promedio',value:k.average_seconds!==null?formatDuration(k.average_seconds):'—',color:'indigo'},{label:'Duración acumulada',value:formatDuration(k.total_seconds),color:'cyan'}]}
 /><p className="mt-2 mb-4 text-xs workspace-caption">Duraciones: ejecución real de cambios Finalizados con fechas válidas. Fecha de agrupación y filtros: Inicio propuesto.</p><section className="analytics-card chart-card mb-4"><h2 className="text-sm font-semibold mb-3">Evolución de cambios</h2><TrendChart trend={summary.trend} granularity={summary.granularity}/></section><SectionHeading number="02" title="Eficiencia de duración"/><MetricStrip variant="light" items={[{label:'Mayor eficiencia',value:k.better,color:'mint'},{label:'Tiempo cumplido',value:k.on_time,color:'ice'},{label:'Tiempo excedido',value:k.exceeded,color:'amber'},{label:'Cambios evaluables',value:k.evaluable,color:'lilac'},{label:'No evaluables',value:k.not_evaluable,color:'slate'}]}/><div className="mt-4 grid gap-4 xl:grid-cols-2"><section className="analytics-card chart-card"><h3 className="text-sm font-semibold mb-3">Distribución de eficiencia (%)</h3><DistributionChart title="Eficiencia (%) · solo cambios evaluables" rows={changeReportRows([{label:'Mayor eficiencia',count:k.percentages.better},{label:'Tiempo cumplido',count:k.percentages.on_time},{label:'Tiempo excedido',count:k.percentages.exceeded}])}/></section><section className="analytics-card chart-card"><h3 className="text-sm font-semibold mb-3">Duración planificada y real (horas)</h3><DistributionChart title="Duraciones de cambios evaluables (horas)" rows={changeReportRows([{label:'Planificada',count:k.planned_evaluable_seconds/3600},{label:'Real',count:k.real_evaluable_seconds/3600}])}/><p className="mt-3 text-sm">Tiempo ahorrado: {formatDuration(k.saved_seconds)} · Tiempo excedido: {formatDuration(k.exceeded_seconds)}</p><p className="mt-2 text-xs text-muted">{k.late_starts} cambios con Inicio tardío. Este indicador no altera la eficiencia.</p></section>{([['change_types','Tipo de cambio'],['statuses','Estado'],['completion_types','Tipo de finalización'],['sectors','Sector'],['nodes','Nodo'],['departments','Departamento']] as const).map(([key,label])=><section className="analytics-card chart-card" key={key}><h3 className="text-sm font-semibold mb-3">Cambios por {label}</h3><DistributionChart title={'Cambios por '+label} rows={changeReportRows(key==='statuses'?statusRows:summary[key])} integerCounts/></section>)}</div><p className="my-3 text-xs workspace-caption">Solo son evaluables los cambios Finalizados con elegibilidad histórica y duración planificada positiva. Tolerancia inclusiva de ±15 minutos; los no evaluables no forman parte de los porcentajes.</p><SectionHeading number="03" title="Participación del personal"/><div className="grid gap-4 xl:grid-cols-2 mb-4">{([['manager','Cambios por encargado de ejecución'],['support','Cambios por personal de apoyo']] as const).map(([role,title])=><section className="analytics-card chart-card" key={role}><h3 className="text-sm font-semibold mb-3">{title}</h3><DistributionChart
   title={title}
   rows={changeReportRows(summary.participants.filter(row=>row[role]>0).map(row=>({id:row.id,label:row.label,count:row[role]})))}
   integerCounts
 /></section>)}</div><section className="analytics-card chart-card"><h3 className="text-sm font-semibold mb-3">Cambios distintos por persona</h3><div className="table-surface mt-4 overflow-x-auto"><table className="operation-table"><thead><tr>{['Persona','Encargado','Apoyo','Total de cambios distintos'].map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>{summary.participants.map(row=><tr key={row.id}><td>{row.label}</td><td>{row.manager}</td><td>{row.support}</td><td>{row.count}</td></tr>)}</tbody></table></div></section><p className="mt-3 text-xs workspace-caption">La participación no constituye una calificación automática del desempeño.</p></>}</>
}

import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  LabelList,
  Cell,
} from 'recharts'
import { categoryColor, chartPalette, chartTheme } from './chartTheme'
import type { ReportSummary, ReportRanking } from '../types/report'

const tooltipSurface = { backgroundColor: '#070d1a', border: '1px solid rgba(56, 189, 248, 0.3)', borderRadius: 12, padding: '10px 12px', fontSize: 12, boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.5)' }
const tooltipLabel = { color: '#94a3b8', fontSize: 11, marginBottom: 4 }
const tooltipValue = { color: '#ffffff', fontSize: 13, fontWeight: 600 }
const chartTick = { fontSize: 10, fill: chartTheme.label }
const chartCursor = { stroke: 'rgba(56, 189, 248, 0.3)', fill: 'rgba(56, 189, 248, 0.08)' }
const activePoint = { r: 4, stroke: '#070d1a', strokeWidth: 2 }

function RelevantPoint({ cx, cy, value, stroke }: { cx?: number; cy?: number; value?: number; stroke?: string }) {
  if (cx === undefined || cy === undefined || !value || value <= 0) return <g />
  return <circle className="report-chart-point" cx={cx} cy={cy} r={2.5} fill={stroke} stroke="var(--surface)" strokeWidth={1} />
}

function RankingAxisTick({ x, y, index, payload }: { x?: number; y?: number; index?: number; payload?: { value: string } }) {
  const label = payload?.value ?? ''
  return <g transform={`translate(${x ?? 0},${y ?? 0})`} fontSize={10}>
    <title>{label}</title>
    <text x={-140} dy={3} textAnchor="start" fill={chartPalette[0]} fontWeight={600}>{String((index ?? 0) + 1).padStart(2, '0')}</text>
    <foreignObject x={-119} y={-7} width={111} height={18}>
      <div className="ranking-chart-label" title={label}>{label}</div>
    </foreignObject>
  </g>
}

export function TrendChart({ trend, granularity, title = 'Evolución de incidencias', countLabel = 'Incidencias', timeZone }: { timeZone?: string; title?: string; countLabel?: string; trend: ReportSummary['trend']; granularity: string }) {
  const formatter = new Intl.DateTimeFormat('es', granularity === 'hour' ? { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short', timeZone } : { ...(granularity === 'month' ? {} : { day: '2-digit' as const }), month: 'short', year: '2-digit', timeZone })
  const data = trend.map((bucket) => ({ label: formatter.format(new Date(bucket.start_at)), count: bucket.count }))
  return <div aria-label={`Gráfica de ${title.toLocaleLowerCase()}`} role="img" className="report-chart h-56 w-full min-w-0">
    <ResponsiveContainer width="100%" height="100%"><LineChart data={data} margin={{ left: 0, right: 16, top: 12, bottom: 5 }}><CartesianGrid stroke={chartTheme.grid} strokeOpacity={0.65} strokeDasharray="3 5" vertical={false} /><XAxis dataKey="label" minTickGap={32} tick={chartTick} axisLine={false} tickLine={false} /><YAxis allowDecimals={false} width={35} tick={chartTick} axisLine={false} tickLine={false} /><Tooltip contentStyle={tooltipSurface} labelStyle={tooltipLabel} itemStyle={tooltipValue} cursor={chartCursor} /><Line
      type="linear"
      dataKey="count"
      name={countLabel}
      stroke={chartPalette[0]}
      strokeWidth={2.75}
      dot={RelevantPoint}
      activeDot={activePoint}
      isAnimationActive={false}
    /></LineChart></ResponsiveContainer>
  </div>
}
export function RankingChart({ rows, title, countLabel = 'Incidencias' }: { rows: (Omit<ReportRanking, 'id'> & { id: number | null })[]; title: string; countLabel?: string }) {
  const data = rows.slice(0, 10)
  return <div role="img" aria-label={`Gráfica ${title}`} className="report-chart" style={{ height: Math.max(72, data.length * 28 + 28) }}>
    <ResponsiveContainer width="100%" height="100%"><BarChart data={data} layout="vertical" margin={{ right: 32, left: 0 }}><CartesianGrid stroke={chartTheme.grid} strokeOpacity={0.65} strokeDasharray="3 5" horizontal={false} /><XAxis type="number" allowDecimals={false} tick={chartTick} axisLine={false} tickLine={false} /><YAxis type="category" dataKey="label" interval={0} width={150} tick={<RankingAxisTick />} axisLine={false} tickLine={false} /><Tooltip contentStyle={tooltipSurface} labelStyle={tooltipLabel} itemStyle={tooltipValue} cursor={chartCursor} /><Bar
      dataKey="count"
      name={countLabel}
      fill={chartPalette[0]}
      activeBar={{ fillOpacity: 0.85 }}
      barSize={13}
      radius={chartTheme.horizontalRadius}
      isAnimationActive={false}
    >{data.map((row, index) => <Cell key={row.id ?? row.label} fill={categoryColor(index)} />)}<LabelList dataKey="count" position="right" fill="var(--text-primary)" fontSize={11} /></Bar></BarChart></ResponsiveContainer>
  </div>
}

export function ActivityChart({ rows, title = 'iniciadas vs cerradas', firstLabel = 'Iniciadas', secondLabel = 'Cerradas', timeZone, granularity, secondColor = chartTheme.closed }: { secondColor?: string; rows: NonNullable<ReportSummary['activity']>; title?: string; firstLabel?: string; secondLabel?: string; timeZone?: string; granularity?: string }) {
  const data = rows.map((row) => ({ ...row, label: new Intl.DateTimeFormat('es', { ...(granularity === 'month' ? { year: 'numeric' as const } : { day: '2-digit' as const }), month: 'short', ...(granularity ? {} : { hour: '2-digit' as const }), timeZone }).format(new Date(row.start_at)) }))
  return <div role="img" aria-label={`Gráfica ${title}`} className="report-chart h-56"><ResponsiveContainer width="100%" height="100%"><LineChart data={data} margin={{ left: 0, right: 16, top: 12, bottom: 5 }}><CartesianGrid stroke={chartTheme.grid} strokeOpacity={0.65} strokeDasharray="3 5" vertical={false} /><XAxis dataKey="label" minTickGap={40} tick={chartTick} axisLine={false} tickLine={false} /><YAxis allowDecimals={false} tick={chartTick} axisLine={false} tickLine={false} /><Tooltip contentStyle={tooltipSurface} labelStyle={tooltipLabel} itemStyle={tooltipValue} cursor={chartCursor} /><Line
    dataKey="started"
    name={firstLabel}
    stroke={chartPalette[0]}
    strokeWidth={2.5}
    dot={RelevantPoint}
    activeDot={activePoint}
    isAnimationActive={false}
  /><Line
    dataKey="closed"
    name={secondLabel}
    stroke={secondColor}
    strokeWidth={2.5}
    dot={RelevantPoint}
    activeDot={activePoint}
    isAnimationActive={false}
  /></LineChart></ResponsiveContainer></div>
}
export function DistributionChart({ rows, title, integerCounts = false }: { rows: { id?: number | null; label: string; count: number; color?: string }[]; title: string; integerCounts?: boolean }) {
  return <div role="img" aria-label={`Gráfica ${title}`} className="report-chart h-48"><ResponsiveContainer width="100%" height="100%"><BarChart data={rows} margin={{ left: 0, right: 16, top: 12, bottom: 5 }}><CartesianGrid stroke={chartTheme.grid} strokeOpacity={0.65} strokeDasharray="3 5" vertical={false} /><XAxis dataKey="label" tick={{ ...chartTick, fontSize: 9 }} axisLine={false} tickLine={false} /><YAxis allowDecimals={!integerCounts} tick={chartTick} axisLine={false} tickLine={false} /><Tooltip contentStyle={tooltipSurface} labelStyle={tooltipLabel} itemStyle={tooltipValue} cursor={chartCursor} /><Bar
    dataKey="count"
    name={title}
    fill={chartPalette[0]}
    radius={chartTheme.verticalRadius}
    activeBar={{ fillOpacity: 0.85 }}
    isAnimationActive={false}
  >{rows.map((row, index) => <Cell key={row.id ?? row.label} fill={row.color ?? categoryColor(index)} />)}</Bar></BarChart></ResponsiveContainer></div>
}

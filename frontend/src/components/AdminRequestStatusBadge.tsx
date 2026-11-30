import type { CSSProperties } from 'react'
import { statusLabels } from '../types/adminRequests'
import type { AdminRequestStatus } from '../types/adminRequests'

const palette: Record<AdminRequestStatus, CSSProperties> = {
  REGISTERED: { color: '#CBD5E1', backgroundColor: '#293241', borderColor: '#475569' },
  ASSIGNED: { color: '#93C5FD', backgroundColor: '#142D46', borderColor: '#28527C' },
  IN_PROGRESS: { color: '#FCD34D', backgroundColor: '#382B12', borderColor: '#70521D' },
  COMPLETED: { color: '#86EFAC', backgroundColor: '#143326', borderColor: '#286747' },
  CANCELLED: { color: '#FCA5A5', backgroundColor: '#382027', borderColor: '#703442' },
}

export function AdminRequestStatusBadge({ status }: { status: string }) {
  const known = Object.hasOwn(palette, status)
  const key = status as AdminRequestStatus
  return <span className="status-badge" style={known ? palette[key] : palette.REGISTERED}>{known ? statusLabels[key] : status}</span>
}

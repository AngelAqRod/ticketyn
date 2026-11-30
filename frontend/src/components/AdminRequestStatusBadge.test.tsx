import { afterEach, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { AdminRequestStatusBadge } from './AdminRequestStatusBadge'

afterEach(cleanup)

it.each([
  ['REGISTERED', 'Registrada', '#CBD5E1', '#293241', '#475569'],
  ['ASSIGNED', 'Asignada', '#93C5FD', '#142D46', '#28527C'],
  ['IN_PROGRESS', 'En ejecución', '#FCD34D', '#382B12', '#70521D'],
  ['COMPLETED', 'Completada', '#86EFAC', '#143326', '#286747'],
  ['CANCELLED', 'Cancelada', '#FCA5A5', '#382027', '#703442'],
])('renders %s with its exact palette and existing label', (status, label, color, backgroundColor, borderColor) => {
  render(<AdminRequestStatusBadge status={status} />)
  const badge = screen.getByText(label)
  expect(badge.tagName).toBe('SPAN')
  expect(badge).toHaveClass('status-badge')
  expect(badge).toHaveStyle({ color, backgroundColor, borderColor })
})

it.each(['PAUSED', '__proto__', 'toString'])('keeps unknown status %s readable with a neutral palette', status => {
  render(<AdminRequestStatusBadge status={status} />)
  expect(screen.getByText(status)).toHaveStyle({ color: '#CBD5E1', backgroundColor: '#293241', borderColor: '#475569' })
})

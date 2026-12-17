import { Link } from 'react-router-dom'
import type { Event } from '../../types'
import { safeApplyUrl } from '../../utils/applyLink'

interface ApplyButtonProps {
  event: Pick<Event, 'id' | 'status' | 'applyLink'>
  /** "card" = compact button on event cards, "detail" = large button on the event page */
  variant?: 'card' | 'detail'
  /** The event's host or an admin: shown an "add link" shortcut when the link is missing. */
  canManage?: boolean
  className?: string
}

/** The "Apply" button every event shows. It opens the host's apply link in a new tab. */
export default function ApplyButton({ event, variant = 'card', canManage = false, className = '' }: ApplyButtonProps) {
  const url = safeApplyUrl(event.applyLink)
  const isClosed = event.status === 'COMPLETED' || event.status === 'SUSPENDED'
  const size = variant === 'detail' ? 'py-3.5 text-base rounded-xl' : 'py-2.5 text-sm rounded-xl'
  const base = `flex w-full items-center justify-center gap-2 text-center font-bold shadow-sm transition-all ${size} ${className}`

  if (isClosed) {
    return (
      <button type="button" disabled className={`${base} bg-ink-100 text-ink-500 cursor-not-allowed`}>
        {event.status === 'COMPLETED' ? 'Event Completed' : 'Event Suspended'}
      </button>
    )
  }

  if (!url) {
    if (canManage) {
      return (
        <Link to={`/events/${event.id}/edit`} className={`${base} border-2 border-dashed border-gold/60 text-ink-700 hover:bg-gold/10`}>
          ＋ Add an apply link
        </Link>
      )
    }
    return (
      <button type="button" disabled className={`${base} bg-parchment-100 text-ink-500 cursor-not-allowed`}>
        Apply link coming soon
      </button>
    )
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={`${base} bg-gold text-ink-900 hover:bg-gold-light hover:-translate-y-0.5 shadow-gold/30`}
      aria-label="Apply for this event (opens in a new tab)"
    >
      Apply Now
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 3h7v7m0-7L10 14M5 5h4M5 5v14h14v-4" />
      </svg>
    </a>
  )
}

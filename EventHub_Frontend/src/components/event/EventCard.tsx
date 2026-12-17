import { Link } from 'react-router-dom'
import { format } from 'date-fns'
import type { Event } from '../../types'
import ApplyButton from './ApplyButton'

export const getImageUrl = (url?: string) => {
  if (!url) return 'https://images.unsplash.com/photo-1540575467063-178a50c2df87?q=80&w=2070&auto=format&fit=crop'
  return url.startsWith('http') ? url : `${import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000'}${url}`
}

// ─── Category color map ───
const CATEGORY_COLORS: Record<string, { bg: string; text: string }> = {
  'Technology':   { bg: 'bg-blue-50',   text: 'text-blue-700' },
  'Sports':       { bg: 'bg-green-50',  text: 'text-green-700' },
  'Arts & Culture': { bg: 'bg-purple-50', text: 'text-purple-700' },
  'Academic':     { bg: 'bg-amber-50',  text: 'text-amber-700' },
  'Social':       { bg: 'bg-pink-50',   text: 'text-pink-700' },
  'Career':       { bg: 'bg-indigo-50', text: 'text-indigo-700' },
  'Health':       { bg: 'bg-red-50',    text: 'text-red-700' },
}

function getCategoryStyle(category: string) {
  return CATEGORY_COLORS[category] ?? { bg: 'bg-ink-50', text: 'text-ink-700' }
}

export default function EventCard({ event, featured }: { event: Event; featured?: boolean }) {
  if (!event) return null

  const isCompleted   = event.status === 'COMPLETED'
  const isSuspended   = event.status === 'SUSPENDED'

  const catStyle = getCategoryStyle(event.category)

  return (
    <div className={`group relative bg-white rounded-2xl border ${featured ? 'border-gold/40' : 'border-ink-900/6'} shadow-card hover:shadow-card-hover transition-all duration-300 flex flex-col overflow-hidden hover:-translate-y-1`}>

      {/* ── IMAGE ── */}
      <Link to={`/events/${event.id}`} className="relative aspect-[3/2] w-full bg-ink-900 overflow-hidden shrink-0 block">
        <img
          src={getImageUrl(event.cardImageUrl || event.posterUrl)}
          alt={event.title}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700 ease-out opacity-90 group-hover:opacity-100"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-ink-900/70 via-transparent to-transparent" />

        {/* Category badge — top left */}
        <div className={`absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full text-[10px] font-bold font-sans tracking-wide shadow-sm ${catStyle.bg} ${catStyle.text}`}>
          {event.category}
        </div>

        {/* Date badge — top right */}
        <div className="absolute top-2.5 right-2.5 px-2.5 py-1 bg-ink-900/80 backdrop-blur-md border border-white/10 rounded-full text-[10px] font-bold uppercase tracking-wider text-white shadow-sm">
          {format(new Date(event.eventDate), 'MMM d')}
        </div>

        {/* Completed / Suspended overlay */}
        {(isCompleted || isSuspended) && (
          <div className="absolute inset-0 bg-ink-900/50 backdrop-blur-[2px] flex items-center justify-center z-10">
            <span className="px-4 py-1.5 bg-ink-900/80 text-white font-serif tracking-widest uppercase text-xs rounded-lg shadow-xl">
              {isCompleted ? 'Completed' : 'Suspended'}
            </span>
          </div>
        )}
      </Link>

      {/* ── BODY ── */}
      <div className="p-4 flex flex-col flex-1 gap-3">

        {/* Title */}
        <Link to={`/events/${event.id}`}>
          <h3 className="font-serif text-base font-bold text-ink-900 leading-snug line-clamp-2 hover:text-yellow-700 transition-colors">
            {event.title}
          </h3>
        </Link>

        {/* Host + Details row */}
        <div className="flex items-center gap-2 text-xs text-ink-500 font-sans">
          {/* Host */}
          <div className="w-5 h-5 rounded-full bg-ink-100 overflow-hidden shrink-0 flex items-center justify-center text-[9px] font-bold text-ink-600">
            {event.hostImageUrl
              ? <img src={getImageUrl(event.hostImageUrl)} alt={event.hostName} className="w-full h-full object-cover" />
              : event.hostName?.[0]?.toUpperCase()
            }
          </div>
          <span className="truncate text-ink-600">{event.hostName}</span>
          <span className="text-ink-300">•</span>

          {/* Venue */}
          <svg className="w-3 h-3 shrink-0 text-ink-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
          </svg>
          <span className="truncate">{event.venue}</span>
        </div>

        {/* Meta chips row */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {/* Time */}
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium text-ink-600 bg-parchment-100 font-sans">
            🕐 {format(new Date(event.eventDate), 'h:mm a')}
          </span>

        </div>

        {/* ── CTA Button ── */}
        <div className="mt-auto pt-1 grid grid-cols-2 gap-2">
          <Link
            to={`/events/${event.id}`}
            className="flex items-center justify-center py-2.5 rounded-xl text-sm font-bold border border-ink-900/10 text-ink-700 bg-white hover:bg-parchment-100 transition-colors"
          >
            Details
          </Link>
          <ApplyButton event={event} />
        </div>
      </div>
    </div>
  )
}
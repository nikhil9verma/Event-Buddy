import { useParams, Link, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient, useInfiniteQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { useState, useRef, useEffect } from 'react'
import toast from 'react-hot-toast'
import { eventsApi } from '../api/Endpoints'
import { useAuthStore } from '../store/authStore'
import { getImageUrl } from '../components/event/EventCard'
import type { Event } from '../types'
import ApplyButton from '../components/event/ApplyButton'


export default function EventDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { isAuthenticated, user } = useAuthStore()
  const queryClient = useQueryClient()
  const [comment, setComment] = useState('')

  const { data: event, isLoading, isError } = useQuery<Event>({
    queryKey: ['event', Number(id)],
    queryFn: () => eventsApi.getEvent(Number(id)).then((r: any) => r.data.data ?? null),
    refetchInterval: 30000,
  })

  const loadMoreRef = useRef<HTMLDivElement>(null)

  const { 
    data: commentsData, 
    fetchNextPage, 
    hasNextPage, 
    isFetchingNextPage 
  } = useInfiniteQuery({
    queryKey: ['comments', Number(id)],
    queryFn: ({ pageParam = 0 }) => eventsApi.getComments(Number(id), pageParam, 10).then((r: any) => r.data.data),
    getNextPageParam: (lastPage: any) => {
      if (!lastPage) return undefined;
      const currentPage = lastPage.page?.number ?? lastPage.pageable?.pageNumber ?? 0;
      const totalPages = lastPage.page?.totalPages ?? lastPage.totalPages ?? 0;
      if (currentPage + 1 < totalPages) {
        return currentPage + 1
      }
      return undefined
    },
    initialPageParam: 0,
    enabled: !!id,
  })

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasNextPage && !isFetchingNextPage) {
          fetchNextPage()
        }
      },
      { threshold: 0.1 }
    )

    const currentRef = loadMoreRef.current
    if (currentRef) {
      observer.observe(currentRef)
    }

    return () => {
      if (currentRef) observer.unobserve(currentRef)
    }
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  const allComments = commentsData?.pages.flatMap(page => page.content) || []

  // The event's host or a SUPER_ADMIN can manage it.
  const isHost = !!user && (user.id === event?.hostId || user.role === 'SUPER_ADMIN')

  const commentMutation = useMutation({
    mutationFn: () => eventsApi.addComment(Number(id), comment),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ['comments', Number(id)] })
      const savedComment = comment
      setComment('')
      return { savedComment }
    },
    onSuccess: () => {
      toast.success('Comment posted!')
      queryClient.invalidateQueries({ queryKey: ['comments', Number(id)] })
    },
    onError: (err: any, _variables: any, context: any) => {
      setComment(context?.savedComment || '')
      toast.error(err.response?.data?.message || 'Failed to post comment')
      queryClient.invalidateQueries({ queryKey: ['comments', Number(id)] })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () => eventsApi.deleteEvent(Number(id)),
    onSuccess: () => {
      toast.success('Event deleted successfully')
      queryClient.invalidateQueries({ queryKey: ['events'] })
      navigate('/')
    },
    onError: (err: any) => toast.error(err.response?.data?.message || 'Failed to delete event'),
  })

  if (isLoading) return <div className="page-container py-12"><div className="skeleton h-80 rounded-2xl" /></div>
  if (isError || !event) return (
    <div className="page-container py-20 text-center">
      <span className="text-5xl block mb-4">😕</span>
      <h2 className="font-serif text-2xl text-ink-900 mb-2">Event Not Found</h2>
      <p className="text-ink-600 text-sm mb-6">This event may have been removed or the link is incorrect.</p>
      <Link to="/" className="btn-primary">← Back to Events</Link>
    </div>
  )

  const sortedStages = event.stages ? [...event.stages].sort((a, b) => new Date(a.stageDate).getTime() - new Date(b.stageDate).getTime()) : []

  const generateGCalLink = () => {
    const startStr = new Date(event.eventDate).toISOString().replace(/-|:|\.\d+/g, '')
    const endStr = event.eventEndTime ? new Date(event.eventEndTime).toISOString().replace(/-|:|\.\d+/g, '') : startStr
    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(event.title)}&dates=${startStr}/${endStr}&details=${encodeURIComponent(event.description)}&location=${encodeURIComponent(event.venue)}`
  }

  return (
    <div className="animate-fade-in">
      <div className="relative h-72 md:h-96 w-full bg-ink-900" style={{ backgroundImage: `url(${getImageUrl(event.posterUrl)})`, backgroundSize: 'cover', backgroundPosition: 'center' }}>
        <div className="absolute inset-0 bg-ink-900/60 backdrop-blur-[1px]" />
        <div className="absolute inset-0 flex flex-col justify-end p-8">
          <div className="page-container">
            <h1 className="font-serif text-3xl md:text-4xl text-white max-w-3xl leading-tight">{event.title}</h1>
          </div>
        </div>
      </div>

      <div className="page-container py-10">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          
          {/* ─── LEFT COLUMN (DETAILS) ─── */}
          <div className="lg:col-span-2 space-y-8">
            <div className="card p-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex gap-3 items-start">
                  <span className="text-xl">📅</span>
                  <div>
                    <p className="text-xs text-ink-600/50 uppercase font-bold tracking-wider">Event Date</p>
                    <p className="text-sm font-medium">{format(new Date(event.eventDate), 'EEEE, MMM d, yyyy')}</p>
                    <p className="text-xs text-ink-600 mt-1">{format(new Date(event.eventDate), 'h:mm a')} {event.eventEndTime && `- ${format(new Date(event.eventEndTime), 'h:mm a')}`}</p>
                    
                    <a 
                      href={generateGCalLink()} 
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="inline-block mt-3 text-[10px] font-bold uppercase tracking-wider bg-ink-900/5 hover:bg-ink-900/10 text-ink-900 py-1.5 px-3 rounded-md transition-colors"
                    >
                      + Google Calendar
                    </a>
                  </div>
                </div>
                <div className="flex gap-3 items-start">
                  <span className="text-xl">📍</span>
                  <div>
                    <p className="text-xs text-ink-600/50 uppercase font-bold tracking-wider">Venue</p>
                    <p className="text-sm font-medium">{event.venue}</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="card p-6">
              <h2 className="section-title mb-4 border-b border-ink-900/5 pb-2">About this Event</h2>
              <div className="text-ink-700 font-sans text-sm leading-relaxed whitespace-pre-wrap">
                {event.description}
              </div>
            </div>

            {event.prizes && (
              <div className="card p-6 bg-gold/5 border border-gold/20">
                <h2 className="section-title mb-4 flex items-center gap-2"><span>🏆</span> Rewards & Prizes</h2>
                <div className="text-ink-800 font-sans text-sm leading-relaxed whitespace-pre-wrap">{event.prizes}</div>
              </div>
            )}

            {sortedStages.length > 0 && (
              <div className="card p-6">
                <h2 className="section-title mb-6 border-b border-ink-900/5 pb-2">Event Timeline</h2>
                <div className="relative ml-3">
                  {sortedStages.map((stage, idx) => (
                    <div key={stage.id || idx} className={`relative pl-6 pb-8 ${idx !== sortedStages.length - 1 ? 'border-l-2 border-gold/30' : ''}`}>
                      <div className="absolute -left-[9px] top-1 w-4 h-4 rounded-full bg-gold border-4 border-white shadow-sm" />
                      <p className="text-xs font-bold uppercase tracking-wider text-ink-600/60 mb-1">{format(new Date(stage.stageDate), 'MMM d, h:mm a')}</p>
                      <h3 className="font-serif text-lg text-ink-900">{stage.title}</h3>
                      {stage.description && <p className="text-sm text-ink-700 font-sans mt-1">{stage.description}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="card p-6">
              <h2 className="section-title mb-4">Discussion</h2>
              {isAuthenticated ? (
                <div className="mb-6 space-y-3">
                  <textarea
                    value={comment}
                    onChange={e => setComment(e.target.value)}
                    placeholder="Ask a question or share your thoughts..."
                    rows={3}
                    className="input-field resize-none text-sm"
                  />
                  <button
                    onClick={() => commentMutation.mutate(undefined)}
                    disabled={!comment.trim() || commentMutation.isPending}
                    className="btn-primary text-sm py-2"
                  >
                    {commentMutation.isPending ? 'Posting...' : 'Post Message'}
                  </button>
                </div>
              ) : (
                <p className="text-ink-600/50 text-sm italic mb-6">
                  <Link to="/login" className="text-gold not-italic font-medium hover:underline">Log in</Link> to join the discussion.
                </p>
              )}
               <div className="space-y-4">
                {allComments.map((c: any) => (
                  <div key={c.id} className="flex gap-3 pb-4 border-b border-ink-900/5 last:border-0">
                    <div className="w-8 h-8 bg-ink-900 rounded-full flex items-center justify-center flex-shrink-0">
                      <span className="text-gold text-xs font-serif font-bold">{c.userName[0]?.toUpperCase()}</span>
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-sans font-medium text-sm text-ink-900">{c.userName}</span>
                        <span className="text-xs text-ink-600/40">{format(new Date(c.createdAt), 'MMM d, h:mm a')}</span>
                      </div>
                      <p className="text-ink-700 font-sans text-sm">{c.message}</p>
                    </div>
                  </div>
                ))}
                {allComments.length === 0 && !isFetchingNextPage && <p className="text-ink-600/40 text-sm italic">No messages yet.</p>}
                
                {/* Intersection Observer target */}
                <div ref={loadMoreRef} className="h-4 w-full flex items-center justify-center">
                  {isFetchingNextPage && <span className="text-xs text-ink-500">Loading more...</span>}
                </div>
              </div>
            </div>
          </div>

          {/* ─── RIGHT COLUMN (APPLY & ACTIONS) ─── */}
          <div className="space-y-5">
            <div className="card p-5 sticky top-24">
              <h2 className="font-serif text-lg text-ink-900 mb-1">Interested?</h2>
              <p className="text-xs text-ink-600/60 mb-4">
                Applications are handled by the organizer. The button opens their page in a new tab.
              </p>

              <ApplyButton event={event} variant="detail" canManage={isHost} />

              <dl className="mt-6 pt-4 border-t border-ink-900/5 space-y-3 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-600/60">Starts</dt>
                  <dd className="font-medium text-right">{format(new Date(event.eventDate), 'MMM d, yyyy · h:mm a')}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-600/60">Venue</dt>
                  <dd className="font-medium text-right">{event.venue}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-600/60">Category</dt>
                  <dd className="font-medium text-right">{event.category}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-600/60">Hosted by</dt>
                  <dd className="font-medium text-right">{event.hostName}</dd>
                </div>
              </dl>

              {event.contactEmail && (
                <div className="mt-6 pt-4 border-t border-ink-900/5 text-center">
                  <p className="text-xs text-ink-600/50 mb-1">Questions?</p>
                  <a href={`mailto:${event.contactEmail}`} className="text-sm text-gold hover:text-gold/80 font-medium">✉️ Contact Organizer</a>
                </div>
              )}

              {isHost && (
                <div className="border-t border-ink-900/8 pt-4 mt-4 space-y-3">
                  <Link to={`/events/${event.id}/edit`} className="w-full py-3 rounded-xl border border-ink-900/10 bg-ink-50/50 text-ink-900 hover:bg-ink-100 transition-colors font-medium text-sm flex items-center justify-center gap-2">✏️ Edit Event Details</Link>
                  <button onClick={() => window.confirm('Delete this event? It will be hidden from everyone.') && deleteMutation.mutate()} disabled={deleteMutation.isPending} className="w-full py-3 rounded-xl border border-crimson/10 text-crimson hover:bg-crimson/5 font-medium text-sm flex items-center justify-center gap-2">🗑️ Delete Event</button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

    </div>
  )
}
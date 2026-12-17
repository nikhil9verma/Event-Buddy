import { useNavigate, useParams } from 'react-router-dom'
import { useForm, useFieldArray } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { eventsApi } from '../api/Endpoints'
import { useRef, useState, useMemo } from 'react'
import { getImageUrl } from '../components/event/EventCard'

const createSchema = (isEditing: boolean) => z.object({
  title: z.string().min(5, 'Title must be at least 5 characters'),
  description: z.string()
    .min(20, 'Description must be at least 20 characters')
    .max(2000, 'Description cannot exceed 2000 characters'),
  venue: z.string().min(3, 'Venue is required'),
  category: z.string().min(1, 'Category is required'),
  eventDate: z.string().min(1, 'Event date is required'),
  eventEndTime: z.string().min(1, 'End time is required'),
  applyLink: z.string()
    .trim()
    .min(1, 'Apply link is required')
    .max(2048, 'Apply link is too long')
    .refine((value) => {
      try {
        const url = new URL(value)
        return (url.protocol === 'http:' || url.protocol === 'https:') && !!url.hostname
      } catch {
        return false
      }
    }, 'Enter a full link starting with https:// (e.g. a Google Form)'),

  contactEmail: z.string().email('Please provide a valid email').optional().or(z.literal('')),
  prizes: z.string().optional(),
  
  stages: z.array(
    z.object({
      title: z.string().min(3, 'Stage title is required'),
      description: z.string().optional(),
      stageDate: z.string().min(1, 'Stage date is required'),
    })
  ).optional().default([]),
})
.refine((data) => new Date(data.eventEndTime) > new Date(data.eventDate), {
  message: "End time must be after the start time",
  path: ["eventEndTime"],
})
.refine((data) => isEditing || new Date(data.eventDate) > new Date(), {
  message: "Event date must be in the future",
  path: ["eventDate"],
});

type EventFormInput = z.input<ReturnType<typeof createSchema>>
type EventForm = z.output<ReturnType<typeof createSchema>>

const CATEGORIES = ['Technology', 'Arts & Culture', 'Sports', 'Academic', 'Social', 'Career', 'Health', 'Other']

export default function CreateEventPage() {
  const navigate = useNavigate()
  const { id } = useParams()
  const queryClient = useQueryClient()
  const isEditing = !!id

  const [posterFile, setPosterFile] = useState<File | null>(null)
  const [posterPreview, setPosterPreview] = useState<string>('')
  const posterRef = useRef<HTMLInputElement>(null)

  const [cardFile, setCardFile] = useState<File | null>(null)
  const [cardPreview, setCardPreview] = useState<string>('')
  const cardRef = useRef<HTMLInputElement>(null)

  const { data: existingEvent, isLoading: isEventLoading } = useQuery({
    queryKey: ['event', Number(id)],
    queryFn: () => eventsApi.getEvent(Number(id)).then((r: any) => r.data.data ?? null),
    enabled: isEditing,
  })

  const schema = useMemo(() => createSchema(isEditing), [isEditing])

  const { register, handleSubmit, control, formState: { errors } } = useForm<EventFormInput, any, EventForm>({
    resolver: zodResolver(schema),
    values: existingEvent ? {
      title: existingEvent.title,
      description: existingEvent.description,
      eventDate: existingEvent.eventDate ? existingEvent.eventDate.slice(0, 16) : '',
      eventEndTime: existingEvent.eventEndTime ? existingEvent.eventEndTime.slice(0, 16) : '',
      venue: existingEvent.venue,
      category: existingEvent.category,
      applyLink: existingEvent.applyLink || '',
      contactEmail: existingEvent.contactEmail || '',
      prizes: existingEvent.prizes || '',
      stages: existingEvent.stages?.map((s: any) => ({
        ...s,
        stageDate: s.stageDate ? s.stageDate.slice(0, 16) : ''
      })) || []
    } : undefined,
  })

  const { fields: stageFields, append: appendStage, remove: removeStage } = useFieldArray({
    control,
    name: "stages"
  });

  const createMutation = useMutation({
    mutationFn: async (data: EventForm) => {
      const payload = {
        ...data,
        eventDate: data.eventDate.length === 16 ? data.eventDate + ':00' : data.eventDate,
        eventEndTime: data.eventEndTime.length === 16 ? data.eventEndTime + ':00' : data.eventEndTime,

        stages: data.stages.map(stage => ({
          ...stage,
          stageDate: stage.stageDate.length === 16 ? stage.stageDate + ':00' : stage.stageDate
        }))
      }
      
      const res = isEditing
        ? await eventsApi.updateEvent(Number(id), payload)
        : await eventsApi.createEvent(payload)

      const eventId = res.data.data.id
      if (posterFile && eventId) await eventsApi.uploadPoster(eventId, posterFile)
      if (cardFile && eventId) await eventsApi.uploadCardImage(eventId, cardFile)
      return res
    },
    onSuccess: (res) => {
      toast.success(isEditing ? 'Changes saved successfully! 🎉' : 'Event created! 🎉')
      queryClient.invalidateQueries({ queryKey: ['events'] })
      queryClient.invalidateQueries({ queryKey: ['event', Number(id)] }) 
      navigate(`/events/${res.data.data.id}`)
    },
    onError: (err: any) => {
      const responseData = err.response?.data;
      if (responseData?.data && typeof responseData.data === 'object' && !Array.isArray(responseData.data)) {
        const errorMessages = Object.values(responseData.data).join('\n');
        toast.error(`Error:\n${errorMessages}`, { duration: 5000 });
      } else {
        toast.error(responseData?.message || 'Failed to save event.');
      }
    },
  })

  if (isEditing && isEventLoading) {
    return <div className="page-container py-10 max-w-3xl"><div className="skeleton h-64 w-full rounded-2xl" /></div>
  }

  return (
    <div className="page-container py-10 max-w-3xl animate-fade-in">
      <div className="mb-8">
        <h1 className="font-serif text-3xl text-ink-900">{isEditing ? 'Edit Event' : 'Create New Event'}</h1>
      </div>

      <form onSubmit={handleSubmit((data) => {
        if (!isEditing && !cardFile) {
          toast.error("Please upload a card preview image for the event.");
          return;
        }
        createMutation.mutate(data);
      }, (formErrors) => {
        console.error("Form validation errors:", formErrors);
        const errorKeys = Object.keys(formErrors) as Array<keyof typeof formErrors>;
        if (errorKeys.length > 0) {
          const firstErrorField = errorKeys[0];
          const errorMsg = formErrors[firstErrorField]?.message || 'Please fix the highlighted fields.';
          toast.error(`Form Error: ${errorMsg}`);
        } else {
          toast.error('Please fix validation errors in the form.');
        }
      })} className="space-y-6">
        
        {/* Images */}
        <div className="card p-5 space-y-5">
          <h2 className="font-serif text-lg text-ink-900">Event Images</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            
            {/* Card Image (Required) */}
            <div className="space-y-2">
              <label className="label">Card Image (Required)</label>
              <p className="text-[10px] text-ink-500 mb-2 leading-tight">This image will appear on the small event cards across the site. Recommended size: 800x600.</p>
              <div onClick={() => cardRef.current?.click()} className="group border-2 border-dashed border-ink-900/15 rounded-xl overflow-hidden cursor-pointer hover:border-gold/50 transition-colors relative">
                {cardPreview || existingEvent?.cardImageUrl ? (
                  <>
                    <div className="absolute inset-x-0 top-0 bg-ink-900/60 py-2 text-center text-white text-xs font-medium z-10 opacity-90 group-hover:bg-ink-900/80 transition-all">Click to change card image 📷</div>
                    <img src={cardPreview || getImageUrl(existingEvent?.cardImageUrl) || ''} alt="Card Preview" className="w-full aspect-[3/2] object-contain bg-ink-900/5 group-hover:scale-[1.01] transition-transform" />
                  </>
                ) : (
                  <div className="aspect-[3/2] w-full flex flex-col items-center justify-center gap-2 text-ink-600/40">
                    <span className="text-3xl">🖼</span>
                    <span className="font-sans text-xs">Upload card image</span>
                  </div>
                )}
              </div>
              <input ref={cardRef} type="file" accept="image/*" className="hidden" onChange={e => { const file = e.target.files?.[0]; if (file) { setCardFile(file); setCardPreview(URL.createObjectURL(file)) } }} />
            </div>

            {/* Poster / Hero Image (Optional) */}
            <div className="space-y-2">
              <label className="label">Hero Poster (Optional)</label>
              <p className="text-[10px] text-ink-500 mb-2 leading-tight">This large image appears at the top of the event detail page. Recommended size: 1920x1080.</p>
              <div onClick={() => posterRef.current?.click()} className="group border-2 border-dashed border-ink-900/15 rounded-xl overflow-hidden cursor-pointer hover:border-gold/50 transition-colors relative">
                {posterPreview || existingEvent?.posterUrl ? (
                  <>
                    <div className="absolute inset-x-0 top-0 bg-ink-900/60 py-2 text-center text-white text-xs font-medium z-10 opacity-90 group-hover:bg-ink-900/80 transition-all">Click to change poster 📷</div>
                    <img src={posterPreview || getImageUrl(existingEvent?.posterUrl) || ''} alt="Poster Preview" className="w-full h-32 object-contain bg-ink-900/5 group-hover:scale-[1.01] transition-transform" />
                  </>
                ) : (
                  <div className="h-32 flex flex-col items-center justify-center gap-2 text-ink-600/40">
                    <span className="text-3xl">🏞</span>
                    <span className="font-sans text-xs">Upload hero poster</span>
                  </div>
                )}
              </div>
              <input ref={posterRef} type="file" accept="image/*" className="hidden" onChange={e => { const file = e.target.files?.[0]; if (file) { setPosterFile(file); setPosterPreview(URL.createObjectURL(file)) } }} />
            </div>

          </div>
        </div>

        {/* Details */}
        <div className="card p-5 space-y-4">
          <h2 className="font-serif text-lg text-ink-900">Event Details</h2>
          <input {...register('title')} className="input-field" placeholder="Event Title *" />
          {errors.title && <p className="text-crimson text-xs mt-1">{errors.title.message}</p>}
          
          <textarea {...register('description')} rows={5} className="input-field resize-none" placeholder="Description *" />
          {errors.description && <p className="text-crimson text-xs mt-1">{errors.description.message}</p>}
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            
            {/* ─── FIXED CATEGORY DROPDOWN ─── */}
            <div className="flex flex-col">
              <select {...register('category')} className="input-field cursor-pointer">
                <option value="">Select Category *</option>
                {CATEGORIES.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
              {errors.category && <p className="text-crimson text-xs mt-1">{errors.category.message}</p>}
            </div>

            <input {...register('contactEmail')} type="email" className="input-field" placeholder="Contact Email (Optional)" />
          </div>
          <input {...register('venue')} className="input-field" placeholder="Venue *" />
        </div>

        {/* Logistics */}
        <div className="card p-5 space-y-4">
          <h2 className="font-serif text-lg text-ink-900">Schedule</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Starts At *</label>
              <input {...register('eventDate')} type="datetime-local" className="input-field" />
              {errors.eventDate && <p className="text-crimson text-xs mt-1">{errors.eventDate.message}</p>}
            </div>
            <div>
              <label className="label">Ends At *</label>
              <input {...register('eventEndTime')} type="datetime-local" className="input-field" />
              {errors.eventEndTime && <p className="text-crimson text-xs mt-1">{errors.eventEndTime.message}</p>}
            </div>
          </div>
          
        </div>

        {/* How to apply */}
        <div className="card p-5 space-y-3 border-l-4 border-gold">
          <h2 className="font-serif text-lg text-ink-900">How to Apply</h2>
          <p className="text-xs text-ink-500 leading-relaxed">
            Every event shows an <span className="font-bold">Apply</span> button. Paste the link where people should apply,
            such as a Google Form, Unstop page or your club's registration page. You can change it any time.
          </p>
          <div>
            <label className="label">Apply Link *</label>
            <input {...register('applyLink')} type="url" inputMode="url" className="input-field" placeholder="https://forms.gle/..." />
            {errors.applyLink && <p className="text-crimson text-xs mt-1">{errors.applyLink.message}</p>}
          </div>
        </div>

        {/* Prizes */}
        <div className="card p-5 space-y-4">
          <h2 className="font-serif text-lg text-ink-900">Rewards & Prizes</h2>
          <textarea {...register('prizes')} rows={3} className="input-field resize-none" placeholder="Describe the rewards..." />
        </div>

        {/* Timeline */}
        <div className="card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-lg text-ink-900">Event Timeline / Stages</h2>
            <button type="button" onClick={() => appendStage({ title: '', description: '', stageDate: '' })} className="btn-outline text-xs py-1.5 px-3">+ Add Stage</button>
          </div>
          <div className="space-y-4">
            {stageFields.map((field, index) => (
              <div key={field.id} className="p-4 border border-ink-900/10 rounded-xl relative bg-ink-50/30">
                <button type="button" onClick={() => removeStage(index)} className="absolute top-4 right-4 text-crimson font-bold text-sm">✕</button>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <input {...register(`stages.${index}.title`)} className="input-field" placeholder="Stage Title *" />
                  <div className="flex flex-col">
                    <label className="label text-[10px] mb-1">Stage Date & Time *</label>
                    <input {...register(`stages.${index}.stageDate`)} type="datetime-local" className="input-field" />
                  </div>
                </div>
                <input {...register(`stages.${index}.description`)} className="input-field mt-3" placeholder="Stage Description (Optional)" />
              </div>
            ))}
          </div>
        </div>

        <div className="flex gap-3 justify-end">
          <button type="button" onClick={() => navigate(-1)} className="btn-outline">Cancel</button>
          <button type="submit" disabled={createMutation.isPending} className="btn-gold px-8 flex items-center gap-2">
            {createMutation.isPending ? <div className="w-4 h-4 border-2 border-white/20 border-t-white rounded-full animate-spin" /> : (isEditing ? 'Save Changes' : 'Publish Event →')}
          </button>
        </div>
      </form>
    </div>
  )
}
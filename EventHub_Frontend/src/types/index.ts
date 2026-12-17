export type Role = 'STUDENT' | 'HOST' | 'SUPER_ADMIN'
export type EventStatus = 'ACTIVE' | 'SUSPENDED' | 'COMPLETED'
export type HostRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED'

export interface User {
  id: number
  name: string
  email: string
  course?: string
  batch?: string
  role: Role
  profileImageUrl?: string
  createdAt: string
}

export interface EventStage {
  id?: number;
  title: string;
  description?: string;
  stageDate: string;
}

export interface AuthResponse {
  token: string
  type: string
  userId: number
  course?: string
  batch?: string
  name: string
  email: string
  role: Role
  profileImageUrl?: string
}

export interface Event {
  id: number
  title: string
  description: string
  eventDate: string
  eventEndTime?: string
  venue: string
  category: string
  posterUrl?: string       // hero image — event detail page
  cardImageUrl?: string    // thumbnail — event listing cards
  status: EventStatus
  hostId: number | null
  hostName: string
  hostImageUrl?: string
  createdAt: string
  updatedAt: string
  /** Where people apply for the event (set by the host). Older events may not have one. */
  applyLink: string | null
  contactEmail?: string;
  prizes?: string;
  stages?: EventStage[];
}

export interface HostRequest {
  id: number
  userId: number
  userName: string
  userEmail: string
  status: HostRequestStatus
  rejectionReason?: string
  createdAt: string
  resolvedAt?: string
}

export interface Comment {
  id: number
  userId: number
  userName: string
  userImageUrl?: string
  message: string
  createdAt: string
}

export interface ApiResponse<T> {
  success: boolean
  message?: string
  data: T
  timestamp: string
}

export interface PageResponse<T> {
  content: T[]
  totalElements: number
  totalPages: number
  number: number
  size: number
  first: boolean
  last: boolean
}

export interface EventFilters {
  search?: string
  category?: string
  dateFrom?: string
  dateTo?: string
  page?: number
  size?: number
}
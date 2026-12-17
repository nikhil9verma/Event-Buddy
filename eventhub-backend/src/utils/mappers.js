// Turn database rows into the JSON shapes the frontend expects.

export function toUserResponse(u) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    course: u.course,
    batch: u.batch,
    profileImageUrl: u.profile_image_url,
    createdAt: u.created_at,
  };
}

export function toAuthResponse(u, token) {
  return {
    token,
    type: 'Bearer',
    userId: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    course: u.course,
    batch: u.batch,
    profileImageUrl: u.profile_image_url,
  };
}

/** `e` is an events row joined with host_name / host_image_url; `stages` are event_stages rows. */
export function toEventResponse(e, stages = []) {
  return {
    id: e.id,
    title: e.title,
    description: e.description,
    eventDate: e.event_date,
    eventEndTime: e.event_end_time,
    venue: e.venue,
    category: e.category,
    posterUrl: e.poster_url,
    cardImageUrl: e.card_image_url,
    status: e.status,
    hostId: e.host_id,
    hostName: e.host_id ? e.host_name : 'Deleted User',
    hostImageUrl: e.host_image_url ?? null,
    contactEmail: e.contact_email,
    prizes: e.prizes,
    applyLink: e.apply_link,
    stages: stages.map((s) => ({
      id: s.id,
      title: s.title,
      description: s.description,
      stageDate: s.stage_date,
    })),
    createdAt: e.created_at,
    updatedAt: e.updated_at,
  };
}

export function toCommentResponse(c) {
  return {
    id: c.id,
    userId: c.user_id,
    userName: c.user_name ?? '[Deleted User]',
    userImageUrl: c.user_image_url ?? null,
    message: c.message,
    createdAt: c.created_at,
  };
}

export function toHostRequestResponse(r) {
  return {
    id: r.id,
    userId: r.user_id,
    userName: r.user_name,
    userEmail: r.user_email,
    status: r.status,
    reason: r.reason,
    requestedAt: r.requested_at,
    reviewedAt: r.reviewed_at,
  };
}

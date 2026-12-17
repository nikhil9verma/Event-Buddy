# Plan: remove event registration from Event-Buddy

**Goal:** Event-Buddy becomes an event showcase. People browse and read about events, hosts post and manage them, and logged-in users can comment. Nobody signs up for events inside the app anymore. Instead, every event has an **Apply** button that opens an external link the host sets, such as a Google Form or an Unstop page.

**Scope:** Only the Event-Buddy repo, on branch `claude/intelligent-maxwell-64z792`. Event_Hub is not touched.

## What stays

- User accounts: sign up, login, OTP verification, forgot password, profile, avatar, account deletion
- Event browsing: home page, search, categories, filters, event detail page
- Hosting: create, edit and delete events, poster and card image upload, My Events
- Host requests and the admin dashboard
- Comments, which any logged-in user can now post (the "must be registered" check is removed)

## What gets added: the Apply link
- Every event has an `applyLink`: the URL where people apply.
- The host must fill it in when creating an event and can change it when editing.
- Every event card and event detail page shows an **Apply** button that opens the link in a new tab.

## What gets removed

Removed: event sign-ups (solo, team and "crowd"), team invites, waitlist, seat counts, attendee lists and CSV export, My Registrations, registration analytics, reminder emails, deadline processing, and the "FULL" status.

---

## 1. Backend (`eventhub-backend`)

### Delete these files
| File | Why |
|---|---|
| `entity/Registration.java`, `entity/TeamMember.java` | sign-up records |
| `repository/RegistrationRepository.java`, `repository/TeamMemberRepository.java` | |
| `enums/RegistrationStatus.java` | |
| `controller/RegistrationController.java` | `/registrations/my` |
| `dto/request/TeamRegistrationRequest.java` | |
| `dto/response/RegistrationResponse.java`, `AttendeeResponse.java`, `AnalyticsResponse.java` | |
| `service/EventDeadlineScheduler.java` | only processes team and waitlist deadlines |

### Change these files
- **`entity/Event.java`**
  - Remove: `maxParticipants`, `registrationDeadline`, `requiresRegistration`, `deadlineProcessed`, `reminderSent`, `reminderHours`, `minTeamSize`, `maxTeamSize`, the `registrations` list, and the legacy duplicate columns `startTime`, `endTime`, `capacity`.
  - Keep: title, description, eventDate, eventEndTime, venue, category, posterUrl, cardImageUrl, status, host, contactEmail, prizes, stages, comments and timestamps.
- **`entity/Event.java` (new field)**: add `applyLink`, stored as a `String` up to 2048 characters in an `apply_link` column. The column allows nulls only so that events already in the database still load. New and edited events always have it, because the request requires it.
- **`entity/User.java`**: remove the `registrations` list.
- **`enums/EventStatus.java`**: remove `FULL`, leaving `ACTIVE, SUSPENDED, COMPLETED`.
- **`dto/request/EventRequest.java`**:
  - Remove the sign-up fields and their validation, such as `@Future registrationDeadline` and team sizes.
  - Add `applyLink` as `@NotBlank`, with a check that it is a valid `http://` or `https://` URL.
  - Only http and https are allowed, so a host can't save a `javascript:` link that would run code when someone clicks Apply.
- **`dto/response/EventResponse.java`**: add `applyLink`, and remove `registrationDeadline`, `maxParticipants`, `registrationCount`, `waitlistCount`, `availableSeats`, `requiresRegistration`, `currentUserRegistrationStatus`, `minTeamSize` and `maxTeamSize`.
- **`dto/request/EventFilterRequest.java`**: remove any "has seats" or FULL filter.
- **`service/EventService.java`** (971 lines, expected to end up around 300):
  - Save `applyLink` in create and update, and return it in `toResponse`.
  - Keep: create, update, delete, get by id, list with filters, host's events, poster and card upload, `markExpiredEventsCompleted`, `suspendHostEvents`, `detachHostFromEvents`, `toResponse`.
  - Remove: `registerForEvent`, `cancelRegistration`, accept and decline invites, `getMyTeam`, `addTeamMembers`, team upgrade and downgrade, waitlist promotion, `getMyRegistrations`, `getEventAttendees`, `getAnalytics`, `determineStatus`, `updateEventStatus`, slot counting, and the capacity checks in `updateEvent`.
  - This also fixes the slow event list: about 3 extra database counts per event go away.
- **`controller/EventController.java`**:
  - Remove these endpoints: `/{id}/register` (POST and DELETE), `/{id}/attendees`, `/{id}/attendees/export`, `/{id}/team`, `/{id}/team/accept`, `/{id}/team/add`, `/{id}/team/decline`, `/{id}/analytics`.
- **`repository/EventRepository.java`**:
  - Remove `findByRegistrationDeadlineBeforeAndDeadlineProcessedFalse` and `findEventsForReminder`.
  - Remove `findByIdWithLock`, which was only needed so two people couldn't take the last seat.
- **`scheduler/EventScheduler.java`**: remove `sendEventReminders` and keep `markCompletedEvents`.
- **`service/EmailService.java`**:
  - Keep: OTP, forgot password, event-created confirmation.
  - Remove: registration, waitlist, waitlist promotion, reminder, cancellation and team emails.
- **`service/FeedbackService.java`**: remove the registration check in `addComment`, so any logged-in user can comment.
- **`service/AuthService.java`** (`deleteAccount` and `hardDeleteAccountByEmail`): remove the registration cancel, waitlist and team cleanup. Keep the notification, comment and host-request cleanup.
- **`application.properties`**: remove `app.scheduled.reminder-cron`.

### Notifications: removed too
Every in-app notification is created by registration code: team invites, waitlist, "registered". Once that code is gone, nothing creates notifications. So the plan also removes:
- `Notification` entity, repository, service and controller, and `NotificationResponse`
- the 90-day notification cleanup job
- the notification bell in the frontend (`NotificationPanel.tsx` and its spot in `Layout.tsx`)

*If you'd rather keep the notification system for future features, this step can be skipped.*

### Database ⚠️
- `ddl-auto=update` never drops tables or columns. Existing `NOT NULL` columns such as `max_participants` and `registration_deadline` would make every new event insert fail. That's the same problem as the recent "legacy NOT NULL" fix commits.
- I'll add `eventhub-backend/db/remove-registration.sql`, a one-time script. It drops the `registrations`, `team_members` and `notifications` tables and the removed `events` columns.
- **Event-Buddy must use its own database, not EventHub's.** Running that script on the shared Neon database would break EventHub. The safest option is a new, empty Neon database for Event-Buddy. In that case Hibernate builds the slim schema itself and the script isn't needed at all.

## 2. Frontend (`EventHub_Frontend`)

### Delete these files
- `pages/MyRegistrationsPage.tsx`, `pages/AnalyticsPage.tsx`
- `pages/TeamRegistrationModal.tsx` (an unused duplicate), `components/event/TeamRegistrationModal.tsx`, `components/event/AddTeammateModal.tsx`
- `components/notifications/NotificationPanel.tsx`, as part of removing notifications
- the `recharts` dependency, if only AnalyticsPage uses it

### Change these files
- **`App.tsx`**: remove the `my-registrations` and `events/:id/analytics` routes.
- **`components/layout/Layout.tsx`**: remove the "My Registrations" link and the notification bell.
- **`api/Endpoints.ts`**: remove `register`, `cancelRegistration`, the team endpoints, `getAttendees`, `exportAttendees`, `getMyRegistrations`, `getAnalytics` and the notification calls.
- **`types/index.ts`**: add `applyLink: string | null` to `Event`, and remove `RegistrationStatus`, the registration, attendee, analytics and team types, the sign-up fields on `Event`, and `FULL`.
- **`pages/EventDetailPage.tsx`** (553 lines):
  - The right column becomes an info card: date and time, venue, category, host, contact email and prizes.
  - A large **Apply** button goes at the top of the card. It is an `<a href={applyLink} target="_blank" rel="noopener noreferrer">`.
    - Once an event is completed or suspended, the button is disabled and reads "Event Completed" or "Event Suspended".
    - Older events with no link: visitors see "Apply link coming soon". The host sees "Add an apply link", which goes to Edit.
  - The host and admin actions keep Edit and Delete, and lose "Export attendees".
  - Remove: the register buttons, team widget, waitlist and seat bar, and the two modals.
  - Rename "Attendee Discussion" to "Discussion".
- **`pages/CreateEventPage.tsx`** (also used for Edit):
  - Remove max participants, registration deadline, reminder hours, the crowd-event toggle and team sizes from the form and its Zod checks.
  - Add a required **"Apply link"** field (`z.string().url()`, must start with http or https). It has help text: "Where should people apply? e.g. a Google Form or registration page."
  - When editing, the field is pre-filled with the current link.
- **`components/event/EventCard.tsx`**:
  - Remove the seats/fill bar, the "FULL" or "Waitlist" badges and "Registered" badges.
  - Add a small **Apply** button. It opens the link in a new tab, and clicking it doesn't also open the event page.
- **`components/event/FilterPanel.tsx`** and **`pages/HomePage.tsx`**: remove any seat-availability or FULL filter.
- **`pages/MyEventPage.tsx`**: remove the Analytics link and the registration counts.

## 3. Docs
- **`README.md`**:
  - Remove the registration, waitlist and analytics features and the "Registrations" API table.
  - List only the endpoints that actually exist.
  - Describe the app as an event showcase with host-managed Apply links.
  - Add a note that Event-Buddy needs its own database.

## 4. Verification
1. Backend: `mvn clean compile`, then start it against a local H2 or empty Postgres to confirm the app boots and the schema is created.
2. Smoke test the API:
   - list events, get one event
   - host creates, edits and deletes an event
   - creating an event without `applyLink`, or with a `javascript:` link, is rejected with a 400 error
   - the Apply button opens the host's link
   - a user comments
   - the removed endpoints return 404
3. Frontend: `npx tsc --noEmit -p tsconfig.app.json` and `npm run build`.
4. Open the app in a headless browser and check that the home page, event detail, create event and profile pages render without leftover registration UI.
5. Search the code for `Registration|waitlist|attendee|teamSize|FULL` and confirm nothing is left.

## 5. Delivery
- Make one commit, or two (backend, frontend), on `claude/intelligent-maxwell-64z792` in Event-Buddy and push.
- No pull request unless you ask for one.

**Not in scope:** the security fixes from the earlier analysis (the OTP in responses, the seeded admin password, the OTP brute-force limit). They can follow as a separate change.

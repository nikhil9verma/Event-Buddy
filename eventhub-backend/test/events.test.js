import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { markFinishedEventsCompleted } from '../src/jobs/scheduler.js';
import { ADMIN_EMAIL, ADMIN_PASSWORD, auth, eventBody, setup } from './helpers.js';

describe('events', () => {
  let ctx;
  let host;
  let otherHost;
  let student;
  let eventId;

  before(async () => {
    ctx = await setup();
    host = await ctx.makeHost('Hana Host', 'hana@test.local');
    otherHost = await ctx.makeHost('Omar Host', 'omar@test.local');
    student = await ctx.signUp('Sam Student', 'sam@test.local');
  });
  after(async () => { await ctx.close(); });

  it('lets a host create an event with an apply link', async () => {
    const res = await ctx.api.post('/api/events').set(auth(host.token)).send(eventBody(ctx)).expect(201);
    const e = res.body.data;
    eventId = e.id;
    assert.equal(e.applyLink, 'https://forms.example.com/hackathon');
    assert.equal(e.status, 'ACTIVE');
    assert.equal(e.hostName, 'Hana Host');
    assert.match(e.eventDate, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00$/);
    assert.equal(e.stages.length, 1);
    assert.equal(e.stages[0].title, 'Round 1');
    // No registration fields any more.
    for (const field of ['maxParticipants', 'registrationDeadline', 'registrationCount', 'availableSeats', 'requiresRegistration']) {
      assert.equal(e[field], undefined, `${field} should be gone`);
    }
    assert.ok(ctx.email.sent.some((m) => m.kind === 'event-created' && m.to === 'hana@test.local'));
  });

  it('requires a valid http(s) apply link', async () => {
    for (const applyLink of [undefined, '', 'not a url', 'javascript:alert(1)', 'ftp://files.example.com/x', 'https://']) {
      const res = await ctx.api.post('/api/events').set(auth(host.token)).send(eventBody(ctx, { applyLink })).expect(400);
      assert.equal(res.body.message, 'Validation failed');
      assert.ok(res.body.data.applyLink, `expected applyLink error for ${applyLink}`);
    }
    await ctx.api
      .post('/api/events')
      .set(auth(host.token))
      .send(eventBody(ctx, { title: 'HTTP link event', applyLink: 'http://example.org/apply?x=1' }))
      .expect(201);
  });

  it('checks dates and required fields', async () => {
    const past = await ctx.api.post('/api/events').set(auth(host.token)).send(eventBody(ctx, { eventDate: ctx.inDays(-1).slice(0, 16) })).expect(400);
    assert.ok(past.body.data.eventDate);
    await ctx.api.post('/api/events').set(auth(host.token)).send(eventBody(ctx, { eventEndTime: ctx.inDays(9).slice(0, 16) })).expect(400);
    await ctx.api.post('/api/events').set(auth(host.token)).send(eventBody(ctx, { eventDate: '2027-02-31T10:00' })).expect(400);
    await ctx.api.post('/api/events').set(auth(host.token)).send(eventBody(ctx, { stages: [{ title: 'Old', stageDate: ctx.inDays(-2).slice(0, 16) }] })).expect(400);
    const missing = await ctx.api.post('/api/events').set(auth(host.token)).send({ applyLink: 'https://x.example' }).expect(400);
    for (const field of ['title', 'description', 'eventDate', 'venue', 'category']) assert.ok(missing.body.data[field], field);
  });

  it('defaults the end time to two hours after the start', async () => {
    const res = await ctx.api
      .post('/api/events')
      .set(auth(host.token))
      .send(eventBody(ctx, { title: 'No end time', eventDate: '2030-01-15T22:30', eventEndTime: null }))
      .expect(201);
    assert.equal(res.body.data.eventEndTime, '2030-01-16T00:30:00');
  });

  it('only lets hosts and admins create events', async () => {
    await ctx.api.post('/api/events').set(auth(student.token)).send(eventBody(ctx)).expect(403);
    await ctx.api.post('/api/events').send(eventBody(ctx)).expect(401);
  });

  it('lists and shows events publicly with filters and paging', async () => {
    const all = await ctx.api.get('/api/events').expect(200);
    assert.equal(all.body.data.page.totalElements, 3);
    assert.equal(all.body.data.totalElements, 3);
    assert.ok(all.body.data.content.every((e) => e.applyLink));

    const search = await ctx.api.get('/api/events?search=hackathon').expect(200);
    assert.equal(search.body.data.content.length, 1);
    const wildcard = await ctx.api.get('/api/events?search=%25').expect(200);
    assert.equal(wildcard.body.data.content.length, 0);
    const byCategory = await ctx.api.get('/api/events?category=Sports').expect(200);
    assert.equal(byCategory.body.data.content.length, 0);
    const byDate = await ctx.api.get('/api/events?dateFrom=2030-01-15&dateTo=2030-01-15').expect(200);
    assert.deepEqual(byDate.body.data.content.map((e) => e.title), ['No end time']);

    const paged = await ctx.api.get('/api/events?page=1&size=2').expect(200);
    assert.equal(paged.body.data.content.length, 1);
    assert.equal(paged.body.data.page.totalPages, 2);
    assert.equal(paged.body.data.last, true);

    const one = await ctx.api.get(`/api/events/${eventId}`).expect(200);
    assert.equal(one.body.data.title, 'Campus Hackathon 2027');
    await ctx.api.get('/api/events/999999').expect(404);
    await ctx.api.get('/api/events/abc').expect(404);
  });

  it('lets the owner (or an admin) update an event and its apply link', async () => {
    const res = await ctx.api
      .put(`/api/events/${eventId}`)
      .set(auth(host.token))
      .send(eventBody(ctx, { title: 'Campus Hackathon 2027 (updated)', applyLink: 'https://unstop.example/apply', stages: [] }))
      .expect(200);
    assert.equal(res.body.data.applyLink, 'https://unstop.example/apply');
    assert.equal(res.body.data.stages.length, 0);

    // Another host is turned away with 400 (403 would log them out in the frontend).
    const denied = await ctx.api.put(`/api/events/${eventId}`).set(auth(otherHost.token)).send(eventBody(ctx)).expect(400);
    assert.match(denied.body.message, /not authorized/);
    await ctx.api.put(`/api/events/${eventId}`).set(auth(host.token)).send(eventBody(ctx, { applyLink: 'javascript:void(0)' })).expect(400);

    const admin = await ctx.login(ADMIN_EMAIL, ADMIN_PASSWORD);
    await ctx.api.put(`/api/events/${eventId}`).set(auth(admin)).send(eventBody(ctx, { title: 'Edited by admin' })).expect(200);
  });

  it("shows a host's own events", async () => {
    const mine = await ctx.api.get('/api/events/my-events').set(auth(host.token)).expect(200);
    assert.equal(mine.body.data.totalElements, 3);
    const theirs = await ctx.api.get('/api/events/my-events').set(auth(otherHost.token)).expect(200);
    assert.equal(theirs.body.data.totalElements, 0);
    await ctx.api.get('/api/events/my-events').set(auth(student.token)).expect(403);
  });

  it('uploads poster and card images for the owner only', async () => {
    const file = [Buffer.from('fake'), { filename: 'p.png', contentType: 'image/png' }];
    const poster = await ctx.api.post(`/api/events/${eventId}/poster`).set(auth(host.token)).attach('file', ...file).expect(200);
    assert.match(poster.body.data.posterUrl, /eventhub\/posters\//);
    const card = await ctx.api.post(`/api/events/${eventId}/card-image`).set(auth(host.token)).attach('file', ...file).expect(200);
    assert.match(card.body.data.cardImageUrl, /eventhub\/cards\//);
    await ctx.api.post(`/api/events/${eventId}/poster`).set(auth(otherHost.token)).attach('file', ...file).expect(400);
    const second = await ctx.api.post(`/api/events/${eventId}/poster`).set(auth(host.token)).attach('file', ...file).expect(200);
    assert.ok(ctx.storage.removed.includes(poster.body.data.posterUrl), 'old poster should be removed');
    assert.notEqual(second.body.data.posterUrl, poster.body.data.posterUrl);
  });

  it('lets any logged-in user comment', async () => {
    await ctx.api.post(`/api/events/${eventId}/comments`).send({ message: 'Hi' }).expect(401);
    const c = await ctx.api.post(`/api/events/${eventId}/comments`).set(auth(student.token)).send({ message: '  Looking forward to it!  ' }).expect(201);
    assert.equal(c.body.data.message, 'Looking forward to it!');
    assert.equal(c.body.data.userName, 'Sam Student');
    await ctx.api.post(`/api/events/${eventId}/comments`).set(auth(student.token)).send({ message: '   ' }).expect(400);
    await ctx.api.post(`/api/events/${eventId}/comments`).set(auth(student.token)).send({ message: 'x'.repeat(1001) }).expect(400);
    await ctx.api.post(`/api/events/${eventId}/comments`).set(auth(host.token)).send({ message: 'Second' }).expect(201);

    const list = await ctx.api.get(`/api/events/${eventId}/comments?page=0&size=20`).expect(200);
    assert.equal(list.body.data.page.totalElements, 2);
    assert.equal(list.body.data.content[0].message, 'Second'); // newest first
  });

  it('removed registration endpoints return 404', async () => {
    const t = auth(student.token);
    await ctx.api.post(`/api/events/${eventId}/register`).set(t).expect(404);
    await ctx.api.delete(`/api/events/${eventId}/register`).set(t).expect(404);
    await ctx.api.get(`/api/events/${eventId}/attendees`).set(auth(host.token)).expect(404);
    await ctx.api.get(`/api/events/${eventId}/analytics`).set(auth(host.token)).expect(404);
    await ctx.api.get(`/api/events/${eventId}/team`).set(t).expect(404);
    await ctx.api.get('/api/registrations/my').set(t).expect(404);
    await ctx.api.get('/api/notifications').set(t).expect(404);
  });

  it('marks finished events completed and blocks editing them', async () => {
    await ctx.db.exec(
      `UPDATE events SET event_date = $1, event_end_time = $2 WHERE id = $3`,
      [ctx.inDays(-2), ctx.inDays(-1), eventId],
    );
    assert.equal(await markFinishedEventsCompleted(ctx.db, ctx.config), 1);
    const e = await ctx.api.get(`/api/events/${eventId}`).expect(200);
    assert.equal(e.body.data.status, 'COMPLETED');
    await ctx.api.put(`/api/events/${eventId}`).set(auth(host.token)).send(eventBody(ctx)).expect(400);

    // Completed events are listed after upcoming ones.
    const list = await ctx.api.get('/api/events').expect(200);
    assert.equal(list.body.data.content.at(-1).id, eventId);
  });

  it('soft-deletes events: hidden from lists, comments closed', async () => {
    const created = await ctx.api.post('/api/events').set(auth(host.token)).send(eventBody(ctx, { title: 'To delete' })).expect(201);
    const id = created.body.data.id;
    await ctx.api.delete(`/api/events/${id}`).set(auth(otherHost.token)).expect(400);
    await ctx.api.delete(`/api/events/${id}`).set(auth(host.token)).expect(200);
    const list = await ctx.api.get('/api/events?search=To%20delete').expect(200);
    assert.equal(list.body.data.content.length, 0);
    await ctx.api.post(`/api/events/${id}/comments`).set(auth(student.token)).send({ message: 'hello' }).expect(400);
  });

  it("keeps a deleted host's events manageable by admins only", async () => {
    const temp = await ctx.makeHost('Temp Host', 'temp@test.local');
    const created = await ctx.api.post('/api/events').set(auth(temp.token)).send(eventBody(ctx, { title: 'Orphan' })).expect(201);
    await ctx.api.delete('/api/auth/account').set(auth(temp.token)).expect(200);

    const orphan = await ctx.api.get(`/api/events/${created.body.data.id}`).expect(200);
    assert.equal(orphan.body.data.status, 'SUSPENDED');
    assert.equal(orphan.body.data.hostId, null);
    assert.equal(orphan.body.data.hostName, 'Deleted User');
    await ctx.api.delete(`/api/events/${created.body.data.id}`).set(auth(host.token)).expect(400);
    const admin = await ctx.login(ADMIN_EMAIL, ADMIN_PASSWORD);
    await ctx.api.delete(`/api/events/${created.body.data.id}`).set(auth(admin)).expect(200);
  });

  it('returns JSON errors for bad JSON and unknown routes', async () => {
    const bad = await ctx.api.post('/api/auth/login').set('Content-Type', 'application/json').send('{bad').expect(400);
    assert.equal(bad.body.message, 'Malformed request payload');
    await ctx.api.get('/api/nope').expect(404);
    await ctx.api.get('/api/health').expect(200);
    await ctx.api.get('/api/actuator/health').expect(200);
  });
});

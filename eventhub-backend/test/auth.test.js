import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { ADMIN_EMAIL, ADMIN_PASSWORD, auth, setup } from './helpers.js';

describe('auth and accounts', () => {
  let ctx;
  before(async () => { ctx = await setup(); });
  after(async () => { await ctx.close(); });

  it('signs up with an emailed OTP and never returns the code in the response', async () => {
    const res = await ctx.api
      .post('/api/auth/register')
      .send({ name: 'Asha', email: 'Asha@Test.Local', password: 'password123', course: 'B.Tech', batch: '2025' })
      .expect(201);
    const code = ctx.email.lastCode('asha@test.local');
    assert.match(code, /^\d{6}$/);
    assert.ok(!JSON.stringify(res.body).includes(code), 'OTP leaked in response');

    const verified = await ctx.api
      .post(`/api/auth/verify-registration?email=asha@test.local&otp=${code}`)
      .expect(200);
    assert.equal(verified.body.data.email, 'asha@test.local');
    assert.equal(verified.body.data.role, 'STUDENT');
    assert.equal(verified.body.data.type, 'Bearer');
    assert.ok(verified.body.data.token);

    // The same code can't be used twice.
    await ctx.api.post(`/api/auth/verify-registration?email=asha@test.local&otp=${code}`).expect(400);
  });

  it('rejects a duplicate sign-up and bad input with field errors', async () => {
    await ctx.api
      .post('/api/auth/register')
      .send({ name: 'Asha', email: 'asha@test.local', password: 'password123', course: 'B.Tech', batch: '2025' })
      .expect(400);
    const bad = await ctx.api.post('/api/auth/register').send({ name: 'A', email: 'nope', password: 'short' }).expect(400);
    assert.equal(bad.body.message, 'Validation failed');
    assert.ok(bad.body.data.email && bad.body.data.password && bad.body.data.name && bad.body.data.course);
  });

  it('logs in, returns 400 (not 401) for a wrong password, and refreshes tokens', async () => {
    const token = await ctx.login('asha@test.local', 'password123');
    const wrong = await ctx.api.post('/api/auth/login').send({ email: 'asha@test.local', password: 'wrong-pass' }).expect(400);
    assert.equal(wrong.body.message, 'Invalid email or password');
    await ctx.api.post('/api/auth/login').send({ email: 'nobody@test.local', password: 'whatever1' }).expect(400);

    const refreshed = await ctx.api.post('/api/auth/refresh').set(auth(token)).expect(200);
    assert.equal(typeof refreshed.body.data, 'string');
    await ctx.api.post('/api/auth/refresh').expect(400);
    await ctx.api.post('/api/auth/refresh').set(auth('garbage')).expect(400);
  });

  it('protects profile routes and updates the profile', async () => {
    await ctx.api.get('/api/auth/profile').expect(401);
    const token = await ctx.login('asha@test.local', 'password123');
    const profile = await ctx.api.get('/api/auth/profile').set(auth(token)).expect(200);
    assert.equal(profile.body.data.name, 'Asha');
    assert.equal(profile.body.data.password, undefined);

    const updated = await ctx.api
      .patch('/api/auth/profile')
      .set(auth(token))
      .send({ name: 'Asha K', course: 'M.Tech', batch: '2026' })
      .expect(200);
    assert.equal(updated.body.data.name, 'Asha K');
    assert.ok(updated.body.data.token);
  });

  it('resets a forgotten password and locks the code after 5 wrong guesses', async () => {
    // Unknown emails get the same answer and no email is sent.
    const before = ctx.email.sent.length;
    const unknown = await ctx.api.post('/api/auth/forgot-password?email=ghost@test.local').expect(200);
    assert.equal(ctx.email.sent.length, before);

    const known = await ctx.api.post('/api/auth/forgot-password?email=asha@test.local').expect(200);
    assert.equal(known.body.data, unknown.body.data);
    const code = ctx.email.lastCode('asha@test.local');
    assert.ok(!JSON.stringify(known.body).includes(code));

    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) {
      await ctx.api.post(`/api/auth/reset-password?email=asha@test.local&otp=${wrong}&newPassword=newpassword1`).expect(400);
    }
    const locked = await ctx.api
      .post(`/api/auth/reset-password?email=asha@test.local&otp=${code}&newPassword=newpassword1`)
      .expect(400);
    assert.match(locked.body.message, /Too many incorrect attempts/);

    await ctx.api.post('/api/auth/forgot-password?email=asha@test.local').expect(200);
    const fresh = ctx.email.lastCode('asha@test.local');
    await ctx.api.post(`/api/auth/reset-password?email=asha@test.local&otp=${fresh}&newPassword=short`).expect(400);
    await ctx.api.post(`/api/auth/reset-password?email=asha@test.local&otp=${fresh}&newPassword=newpassword1`).expect(200);
    await ctx.login('asha@test.local', 'newpassword1');
  });

  it('does not accept a code from one flow in another', async () => {
    await ctx.api.post('/api/auth/forgot-password?email=asha@test.local').expect(200);
    const resetCode = ctx.email.lastCode('asha@test.local');
    const token = await ctx.login('asha@test.local', 'newpassword1');
    // A password-reset code is not an email-change code.
    await ctx.api
      .post('/api/auth/profile/email/verify')
      .set(auth(token))
      .send({ newEmail: 'asha@test.local', otp: resetCode })
      .expect(400);
  });

  it('changes email only for the user who asked', async () => {
    const asha = await ctx.login('asha@test.local', 'newpassword1');
    const bob = await ctx.signUp('Bob', 'bob@test.local');
    await ctx.api.post('/api/auth/profile/email/request').set(auth(asha)).send({ newEmail: 'asha.new@test.local' }).expect(200);
    const code = ctx.email.lastCode('asha.new@test.local');

    // Bob can't use Asha's code.
    await ctx.api.post('/api/auth/profile/email/verify').set(auth(bob.token)).send({ newEmail: 'asha.new@test.local', otp: code }).expect(400);
    const done = await ctx.api
      .post('/api/auth/profile/email/verify')
      .set(auth(asha))
      .send({ newEmail: 'asha.new@test.local', otp: code })
      .expect(200);
    assert.equal(done.body.data.email, 'asha.new@test.local');
    await ctx.api.post('/api/auth/profile/email/request').set(auth(bob.token)).send({ newEmail: 'asha.new@test.local' }).expect(400);
  });

  it('changes password only with the current password', async () => {
    const token = await ctx.login('bob@test.local', 'password123');
    await ctx.api.post('/api/auth/password').set(auth(token)).send({ currentPassword: 'nope-nope', newPassword: 'password456' }).expect(400);
    await ctx.api.post('/api/auth/password').set(auth(token)).send({ currentPassword: 'password123', newPassword: 'password456' }).expect(200);
    await ctx.login('bob@test.local', 'password456');
  });

  it('uploads an avatar (image types only)', async () => {
    const token = await ctx.login('bob@test.local', 'password456');
    const res = await ctx.api
      .post('/api/auth/avatar')
      .set(auth(token))
      .attach('file', Buffer.from('fake-png'), { filename: 'a.png', contentType: 'image/png' })
      .expect(200);
    assert.match(res.body.data, /^https:\/\/img\.test\/eventhub\/avatars\//);
    await ctx.api
      .post('/api/auth/avatar')
      .set(auth(token))
      .attach('file', Buffer.from('text'), { filename: 'a.txt', contentType: 'text/plain' })
      .expect(400);
  });

  it('handles host requests: one pending at a time, admin approves, 1-hour wait after rejection', async () => {
    const carol = await ctx.signUp('Carol', 'carol@test.local');
    const admin = await ctx.login(ADMIN_EMAIL, ADMIN_PASSWORD);

    await ctx.api.post('/api/auth/apply-host').set(auth(carol.token)).expect(200);
    await ctx.api.post('/api/auth/apply-host').set(auth(carol.token)).expect(400);
    const pending = await ctx.api.get('/api/admin/host-requests').set(auth(admin)).expect(200);
    const request = pending.body.data.find((r) => r.userEmail === 'carol@test.local');
    assert.equal(request.status, 'PENDING');

    await ctx.api.post(`/api/admin/host-requests/${request.id}/reject`).set(auth(admin)).expect(200);
    await ctx.api.post(`/api/admin/host-requests/${request.id}/approve`).set(auth(admin)).expect(400);
    const wait = await ctx.api.post('/api/auth/apply-host').set(auth(carol.token)).expect(400);
    assert.match(wait.body.message, /wait 1 hour/);

    // Students can't use admin routes.
    await ctx.api.get('/api/admin/host-requests').set(auth(carol.token)).expect(403);
    await ctx.api.get('/api/admin/host-requests').expect(401);
  });

  it('admin lists hosts, demotes a host, and cannot demote a super admin', async () => {
    const admin = await ctx.login(ADMIN_EMAIL, ADMIN_PASSWORD);
    const host = await ctx.makeHost('Dev', 'dev@test.local');
    const hosts = await ctx.api.get('/api/admin/hosts').set(auth(admin)).expect(200);
    assert.ok(hosts.body.data.some((u) => u.email === 'dev@test.local' && u.role === 'HOST'));
    assert.ok(hosts.body.data.some((u) => u.email === ADMIN_EMAIL && u.role === 'SUPER_ADMIN'));

    const demoted = await ctx.api.post(`/api/admin/users/${host.userId}/demote`).set(auth(admin)).expect(200);
    assert.equal(demoted.body.data.role, 'STUDENT');
    const adminRow = hosts.body.data.find((u) => u.email === ADMIN_EMAIL);
    await ctx.api.post(`/api/admin/users/${adminRow.id}/demote`).set(auth(admin)).expect(400);
  });

  it('deletes an account and frees the email', async () => {
    const eve = await ctx.signUp('Eve', 'eve@test.local');
    await ctx.api.delete('/api/auth/account').set(auth(eve.token)).expect(200);
    await ctx.api.get('/api/auth/profile').set(auth(eve.token)).expect(401);
    await ctx.signUp('Eve again', 'eve@test.local');
  });

  it('admin purges a user by email but not themselves', async () => {
    const admin = await ctx.login(ADMIN_EMAIL, ADMIN_PASSWORD);
    await ctx.api.delete('/api/admin/users/purge?email=eve@test.local').set(auth(admin)).expect(200);
    await ctx.api.post('/api/auth/login').send({ email: 'eve@test.local', password: 'password123' }).expect(400);
    await ctx.api.delete(`/api/admin/users/purge?email=${ADMIN_EMAIL}`).set(auth(admin)).expect(400);
  });
});

describe('rate limits', () => {
  let ctx;
  before(async () => { ctx = await setup({ rateLimit: true }); });
  after(async () => { await ctx.close(); });

  it('limits OTP requests per IP', async () => {
    let last;
    for (let i = 0; i < 11; i += 1) {
      last = await ctx.api.post('/api/auth/forgot-password?email=x@test.local');
    }
    assert.equal(last.status, 429);
    assert.equal(last.body.success, false);
  });
});

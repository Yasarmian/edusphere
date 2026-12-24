/**
 * Browser push: subscription API, queueing alongside in-app notifications, and real Web Push delivery
 * (aes128gcm-encrypted payload + VAPID-signed request) to a local stand-in for the push service.
 */
import { createECDH, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import https, { createServer, type Server } from 'node:https';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import webpush from 'web-push';
import { createWorld, World } from './helpers';
import { resetEnvCache } from '../src/config/env';
import { ChannelAdapters, NotifyService } from '../src/common/messaging.service';

let w: World;
let server: Server;
let base = '';
const received: Array<{ path: string; headers: IncomingMessage['headers']; bytes: number }> = [];

const browserKeys = () => {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return { p256dh: ecdh.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') };
};

beforeAll(async () => {
  w = await createWorld();
  // stand-in push service over HTTPS (web-push only speaks https): /ok accepts, /gone answers 410 like an expired subscription.
  // A throwaway self-signed certificate for 127.0.0.1 is trusted by this test process only.
  const dir = mkdtempSync(join(tmpdir(), 'push-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem')], { stdio: 'ignore' });
  const key = readFileSync(join(dir, 'k.pem')); const cert = readFileSync(join(dir, 'c.pem'));
  rmSync(dir, { recursive: true, force: true });
  (https.globalAgent.options as { ca?: Buffer }).ca = cert;
  server = createServer({ key, cert }, (req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      received.push({ path: req.url!, headers: req.headers, bytes: Buffer.concat(chunks).length });
      res.statusCode = req.url!.startsWith('/gone') ? 410 : 201;
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 120_000);

afterAll(async () => {
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  resetEnvCache();
  server?.close();
  await w?.app.close();
});

test('subscription API: https only, scoped to the signed-in user', async () => {
  const admin = await w.login('admin');
  const teacher = await w.login('teacher');
  expect((await admin.post('/api/v1/notifications/push/subscribe', { endpoint: 'http://push.example.com/x', keys: browserKeys() })).status).toBe(400);
  const ok = await admin.post('/api/v1/notifications/push/subscribe', { endpoint: 'https://push.example.com/admin-device', keys: browserKeys(), expirationTime: null });
  expect(ok.status).toBe(201);
  // re-subscribing the same endpoint updates it instead of duplicating it
  expect((await admin.post('/api/v1/notifications/push/subscribe', { endpoint: 'https://push.example.com/admin-device', keys: browserKeys() })).status).toBe(201);
  expect((await admin.get('/api/v1/notifications/push/subscriptions')).body.data).toHaveLength(1);
  // another user cannot remove it
  expect((await teacher.post('/api/v1/notifications/push/unsubscribe', { id: ok.body.data.id })).body.data.removed).toBe(0);
  expect((await admin.post('/api/v1/notifications/push/unsubscribe', { id: ok.body.data.id })).body.data.removed).toBe(1);
});

test('a push message is queued with each in-app notification only for subscribed users who allow push', async () => {
  const notify = w.app.get(NotifyService);
  const user = await w.prisma.user.findFirstOrThrow({ where: { email: { startsWith: 'teacher' } } });
  await w.prisma.pushSubscription.create({ data: { userId: user.id, endpoint: `${base}/ok/teacher`, ...browserKeys() } });
  await notify.toUser(w.institutionId, user.id, 'COURSE_ANNOUNCEMENT', {}, { channels: ['IN_APP'], link: '/lms', fallbackTitle: 'New announcement', fallbackBody: 'Read it in your course' });
  const pushes = await w.prisma.message.findMany({ where: { userId: user.id, channel: 'PUSH' } });
  expect(pushes).toHaveLength(1);
  expect(pushes[0].recipient).toBe('push:/lms');
  // turning push off for that kind of notification stops it
  await w.prisma.notificationPreference.create({ data: { userId: user.id, category: 'COURSE_ANNOUNCEMENT', channel: 'PUSH', enabled: false } });
  await notify.toUser(w.institutionId, user.id, 'COURSE_ANNOUNCEMENT', {}, { channels: ['IN_APP'], fallbackTitle: 'Second', fallbackBody: 'x' });
  expect(await w.prisma.message.count({ where: { userId: user.id, channel: 'PUSH' } })).toBe(1);
});

test('without VAPID keys push is a sandbox; with keys it sends encrypted, signed requests and drops expired subscriptions', async () => {
  const adapters = w.app.get(ChannelAdapters);
  const user = await w.prisma.user.findFirstOrThrow({ where: { email: { startsWith: 'librarian' } } });
  await w.prisma.pushSubscription.createMany({ data: [
    { userId: user.id, endpoint: `${base}/ok/librarian`, ...browserKeys() },
    { userId: user.id, endpoint: `${base}/gone/librarian`, ...browserKeys() },
  ] });
  const msg = { channel: 'PUSH' as const, recipient: 'push:/library', userId: user.id, subject: 'Book due', body: 'Return <b>Physics</b> by Friday' };

  delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY; resetEnvCache();
  expect(await adapters.send(msg)).toEqual({ ok: true, providerRef: 'sandbox' });
  expect(received).toHaveLength(0);

  const keys = webpush.generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = keys.publicKey; process.env.VAPID_PRIVATE_KEY = keys.privateKey; resetEnvCache();
  const r = await adapters.send(msg);
  expect(r).toEqual({ ok: true, providerRef: 'push:1/2' });
  const ok = received.find((x) => x.path === '/ok/librarian')!;
  expect(ok.headers['content-encoding']).toBe('aes128gcm');
  expect(String(ok.headers.authorization)).toMatch(new RegExp(`^vapid t=.+, k=${keys.publicKey}$`));
  expect(ok.bytes).toBeGreaterThan(100);   // encrypted payload, not plain text
  // the 410 subscription was removed; the working one was marked as used
  const left = await w.prisma.pushSubscription.findMany({ where: { userId: user.id } });
  expect(left.map((s) => s.endpoint)).toEqual([`${base}/ok/librarian`]);
  expect(left[0].lastUsedAt).not.toBeNull();
});

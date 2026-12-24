import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { Channel, Prisma } from '@prisma/client';
import nodemailer from 'nodemailer';
import webpush from 'web-push';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { env } from '../config/env';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { StorageService } from './storage.service';

export interface OutboundMessage {
  channel: Channel;
  recipient: string;
  /** For PUSH: the user whose subscribed browsers receive the message. */
  userId?: string | null;
  subject?: string | null;
  body: string;
}

export interface DeliveryResult {
  ok: boolean;
  providerRef?: string;
  error?: string;
}

/** Channel adapters. Sandbox adapters never contact external services. */
/** Notification codes users cannot opt out of. */
export const MANDATORY_CODES = new Set(['ACCOUNT_CREATED', 'VERIFY_EMAIL', 'PASSWORD_RESET']);

@Injectable()
export class ChannelAdapters {
  private readonly logger = new Logger('Channels');
  constructor(private storage: StorageService, private prisma: PrismaService) {}

  async send(m: OutboundMessage): Promise<DeliveryResult> {
    switch (m.channel) {
      case 'PUSH':
        return this.push(m);
      case 'EMAIL':
        return this.email(m);
      case 'SMS':
        return this.sms(m);
      case 'WHATSAPP':
        return this.whatsapp(m);
      default:
        return { ok: true, providerRef: 'in-app' };
    }
  }

  private async email(m: OutboundMessage): Promise<DeliveryResult> {
    if (env().MAIL_DRIVER === 'preview') {
      // Development preview: writes .eml-like HTML files you can open in a browser.
      const dir = join(this.storage.localRoot, 'private', 'mail-preview');
      await mkdir(dir, { recursive: true });
      const file = join(dir, `${Date.now()}-${m.recipient.replace(/[^a-z0-9@.]/gi, '_')}.html`);
      await writeFile(file, `<!-- To: ${m.recipient} -->\n<h3>${m.subject ?? ''}</h3>\n${m.body}`);
      return { ok: true, providerRef: `preview:${file}` };
    }
    try {
      const t = nodemailer.createTransport({
        host: env().SMTP_HOST,
        port: env().SMTP_PORT,
        secure: env().SMTP_PORT === 465,
        auth: env().SMTP_USER ? { user: env().SMTP_USER, pass: env().SMTP_PASS } : undefined,
      });
      const info = await t.sendMail({ from: env().MAIL_FROM, to: m.recipient, subject: m.subject ?? '', html: m.body });
      return { ok: true, providerRef: info.messageId };
    } catch (e) {
      return { ok: false, error: (e as Error).message.slice(0, 300) };
    }
  }

  /**
   * Web Push to every browser the user has subscribed. Without VAPID keys this is a sandbox that only logs.
   * Subscriptions the push service reports as gone (404/410) are deleted.
   */
  private async push(m: OutboundMessage): Promise<DeliveryResult> {
    if (!m.userId) return { ok: false, error: 'Push message without a user' };
    const subs = await this.prisma.pushSubscription.findMany({ where: { userId: m.userId } });
    if (!subs.length) return { ok: true, providerRef: 'no-subscriptions' };
    const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = env();
    if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
      this.logger.log(`[Push sandbox] -> ${subs.length} device(s): ${(m.subject ?? '').slice(0, 60)}`);
      return { ok: true, providerRef: 'sandbox' };
    }
    const payload = JSON.stringify({ title: m.subject ?? 'EduSphere', body: m.body.replace(/<[^>]+>/g, '').slice(0, 300), link: m.recipient.startsWith('push:/') ? m.recipient.slice(5) : '/notifications' });
    let delivered = 0;
    const errors: string[] = [];
    for (const s of subs) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { vapidDetails: { subject: VAPID_SUBJECT, publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY }, TTL: 86_400 });
        delivered++;
        await this.prisma.pushSubscription.update({ where: { id: s.id }, data: { lastUsedAt: new Date() } });
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await this.prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
        else errors.push(`${status ?? ''} ${(e as Error).message}`.trim().slice(0, 120));
      }
    }
    // a device that is gone is not a failure; only retry when every live device failed
    return delivered || !errors.length ? { ok: true, providerRef: `push:${delivered}/${subs.length}` } : { ok: false, error: errors.join('; ') };
  }

  private async sms(m: OutboundMessage): Promise<DeliveryResult> {
    if (env().SMS_DRIVER === 'sandbox') {
      this.logger.log(`[SMS sandbox] -> ${m.recipient.slice(0, 6)}***: ${m.body.slice(0, 60)}`);
      return { ok: true, providerRef: 'sandbox' };
    }
    // Generic HTTP SMS gateway (most Pakistani aggregators accept a JSON/POST API).
    try {
      const res = await fetch(env().SMS_API_URL!, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${env().SMS_API_KEY}` },
        body: JSON.stringify({ to: m.recipient, message: m.body }),
      });
      if (!res.ok) return { ok: false, error: `SMS gateway HTTP ${res.status}` };
      return { ok: true, providerRef: (await res.text()).slice(0, 100) };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  private async whatsapp(m: OutboundMessage): Promise<DeliveryResult> {
    if (env().WHATSAPP_DRIVER === 'sandbox') {
      this.logger.log(`[WhatsApp sandbox] -> ${m.recipient.slice(0, 6)}***: ${m.body.slice(0, 60)}`);
      return { ok: true, providerRef: 'sandbox' };
    }
    // WhatsApp Business Cloud API (Meta). Requires an approved business number and token.
    try {
      const res = await fetch(`https://graph.facebook.com/v21.0/${env().WHATSAPP_PHONE_NUMBER_ID}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${env().WHATSAPP_ACCESS_TOKEN}` },
        body: JSON.stringify({ messaging_product: 'whatsapp', to: m.recipient.replace('+', ''), type: 'text', text: { body: m.body } }),
      });
      const json = (await res.json()) as { messages?: Array<{ id: string }>; error?: { message: string } };
      if (!res.ok) return { ok: false, error: json.error?.message ?? `HTTP ${res.status}` };
      return { ok: true, providerRef: json.messages?.[0]?.id };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }
}

function render(tpl: string, vars: Record<string, string | number | null | undefined>) {
  return tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k: string) => String(vars[k] ?? ''));
}

/**
 * Notification facade: creates in-app notifications immediately and queues
 * outbound email/SMS/WhatsApp in the `messages` table. The worker process
 * delivers queued messages with retries (FOR UPDATE SKIP LOCKED).
 */
@Injectable()
export class NotifyService {
  constructor(private prisma: PrismaService) {}

  async template(institutionId: string, code: string, channel: Channel, locale = 'en') {
    return this.prisma.notificationTemplate.findFirst({ where: { institutionId, code, channel, locale, isActive: true } });
  }

  /** Sends a templated notification to a user across their enabled channels. */
  async toUser(
    institutionId: string,
    userId: string,
    code: string,
    vars: Record<string, string | number | null | undefined>,
    opts: { link?: string; channels?: Channel[]; tx?: Tx; fallbackTitle?: string; fallbackBody?: string } = {},
  ) {
    const db = opts.tx ?? this.prisma;
    const user = await db.user.findUnique({ where: { id: userId }, select: { email: true, phone: true, locale: true } });
    if (!user) return;
    // security messages (sign-up, verification, password reset) ignore opt-outs
    const prefs = MANDATORY_CODES.has(code) ? [] : await db.notificationPreference.findMany({ where: { userId, category: code } });
    const enabled = (c: Channel) => prefs.find((p) => p.channel === c)?.enabled ?? true;
    const channels = opts.channels ?? ['IN_APP', 'EMAIL', 'SMS'];
    for (const ch of channels) {
      if (!enabled(ch)) continue;
      const t = await this.template(institutionId, code, ch, user.locale);
      const title = render(t?.subject ?? opts.fallbackTitle ?? code, vars);
      const body = render(t?.body ?? opts.fallbackBody ?? '', vars);
      if (!body && ch !== 'IN_APP') continue;
      if (ch === 'IN_APP') {
        await db.notification.create({ data: { userId, title, body: body || title, link: opts.link, category: code } });
        // browser push mirrors the in-app notification on devices the user subscribed
        if (enabled('PUSH') && (await db.pushSubscription.count({ where: { userId } }))) {
          await db.message.create({ data: { institutionId, channel: 'PUSH', recipient: `push:${opts.link ?? '/notifications'}`, userId, subject: title, body: body || title, templateCode: code } });
        }
      } else {
        const recipient = ch === 'EMAIL' ? user.email : user.phone;
        if (!recipient || (ch === 'EMAIL' && recipient.endsWith('.invalid'))) continue;
        await db.message.create({ data: { institutionId, channel: ch, recipient, userId, subject: title, body, templateCode: code } });
      }
    }
  }

  async queue(institutionId: string, msgs: Array<OutboundMessage & { userId?: string; batchId?: string; scheduledAt?: Date }>, tx?: Tx) {
    const db = tx ?? this.prisma;
    if (!msgs.length) return 0;
    const r = await db.message.createMany({
      data: msgs.map((m) => ({
        institutionId, channel: m.channel, recipient: m.recipient, subject: m.subject, body: m.body,
        userId: m.userId, batchId: m.batchId, scheduledAt: m.scheduledAt ?? new Date(),
      })) as Prisma.MessageCreateManyInput[],
    });
    return r.count;
  }
}

@Global()
@Module({ providers: [ChannelAdapters, NotifyService], exports: [ChannelAdapters, NotifyService] })
export class MessagingModule {}

'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, BellOff, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@edusphere/ui';
import { api, errorMessage } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';

function keyBytes(base64url: string) {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** Browser (Web Push) notifications for this device, plus the list of the user's subscribed devices. */
export function PushCard() {
  const qc = useQueryClient();
  const cfg = useQuery({ queryKey: ['push-config'], queryFn: () => api.get<{ publicKey: string | null; sandbox: boolean }>('/notifications/push/config') });
  const devices = useQuery({ queryKey: ['push-devices'], queryFn: () => api.get<Array<{ id: string; userAgent: string | null; createdAt: string; lastUsedAt: string | null }>>('/notifications/push/subscriptions') });
  const [here, setHere] = useState<PushSubscription | null>(null);
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    if (!supported()) return;
    setDenied(Notification.permission === 'denied');
    navigator.serviceWorker.getRegistration('/').then((r) => r?.pushManager.getSubscription()).then((s) => setHere(s ?? null)).catch(() => undefined);
  }, []);

  const enable = async () => {
    if (!cfg.data?.publicKey) return;
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { setDenied(perm === 'denied'); toast.error('Notifications were not allowed in this browser'); return; }
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(cfg.data.publicKey) });
      await api.post('/notifications/push/subscribe', sub.toJSON());
      setHere(sub);
      toast.success('Browser notifications are on for this device');
      qc.invalidateQueries({ queryKey: ['push-devices'] });
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  const disable = async () => {
    if (!here) return;
    setBusy(true);
    try {
      await api.post('/notifications/push/unsubscribe', { endpoint: here.endpoint });
      await here.unsubscribe();
      setHere(null);
      toast.success('Browser notifications are off for this device');
      qc.invalidateQueries({ queryKey: ['push-devices'] });
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <Card className="h-fit"><CardHeader><CardTitle className="flex items-center gap-2 text-base">Browser notifications {here ? <Badge variant="success">on here</Badge> : <Badge variant="secondary">off here</Badge>}</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">Get the same alerts as the bell icon on this computer or phone, even when EduSphere is closed.</p>
        {!supported() ? <p>This browser does not support push notifications. On iPhone, add EduSphere to the Home Screen first (Share → Add to Home Screen).</p>
          : cfg.data && !cfg.data.publicKey ? <p>Browser notifications are not set up on this server yet. Ask the administrator to add VAPID keys.</p>
          : denied ? <p>Notifications are blocked for this site. Allow them in the browser's site settings, then reload this page.</p>
          : here ? <Button variant="outline" loading={busy} onClick={disable}><BellOff /> Turn off on this device</Button>
          : <Button loading={busy} disabled={!cfg.data} onClick={enable}><BellRing /> Turn on for this device</Button>}
        {cfg.data?.sandbox && cfg.data.publicKey && <p className="text-xs text-muted-foreground">The server is in sandbox mode: subscriptions are saved but nothing is delivered.</p>}
        {(devices.data?.length ?? 0) > 0 && <div className="space-y-1 border-t pt-2">
          <p className="text-xs font-medium text-muted-foreground">Your subscribed devices</p>
          {devices.data!.map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-2">
              <span className="truncate text-xs" title={d.userAgent ?? ''}>{(d.userAgent ?? 'Unknown browser').replace(/^Mozilla\/5\.0 \(([^)]*)\).*$/, '$1')}<br /><span className="text-muted-foreground">added {fmtDateTime(d.createdAt)}{d.lastUsedAt ? ` · last used ${fmtDateTime(d.lastUsedAt)}` : ''}</span></span>
              <Button size="icon" variant="ghost" aria-label="Remove device" onClick={async () => { await api.post('/notifications/push/unsubscribe', { id: d.id }); qc.invalidateQueries({ queryKey: ['push-devices'] }); if (here) navigator.serviceWorker.getRegistration('/').then((r) => r?.pushManager.getSubscription()).then((s) => setHere(s ?? null)); }}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
        </div>}
      </CardContent>
    </Card>
  );
}

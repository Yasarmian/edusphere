'use client';
import { useQueryClient } from '@tanstack/react-query';
import { Copy, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Field, Input } from '@edusphere/ui';
import { MediaLibrary, type MediaFile } from '@/components/media';
import { Can, ConfirmButton, KeyValue, PageHeader, RequirePerm } from '@/components/page';
import { api, errorMessage } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';

export default function Media() {
  const qc = useQueryClient();
  const [sel, setSel] = useState<MediaFile | null>(null);
  const [alt, setAlt] = useState('');
  const [busy, setBusy] = useState(false);
  const absolute = (u: string) => (u.startsWith('http') ? u : `${window.location.origin}${u}`);
  return (
    <RequirePerm perm="website:read">
      <PageHeader title="Media library" description="Public images and PDFs used on the website. Click a file to copy its link, edit its alt text or delete it." crumbs={[{ label: 'Website' }, { label: 'Media library' }]} />
      <MediaLibrary onSelect={(m) => { setSel(m); setAlt(m.alt ?? ''); }} />
      <Dialog open={!!sel} onOpenChange={() => setSel(null)}><DialogContent wide>{sel && <>
        <DialogHeader><DialogTitle className="truncate">{sel.originalName}</DialogTitle></DialogHeader>
        {sel.mimeType.startsWith('image/') ? <img src={sel.url ?? ''} alt={sel.alt ?? ''} className="max-h-80 w-full rounded border object-contain" /> : <a className="text-primary underline" href={sel.url ?? '#'} target="_blank" rel="noopener">Open PDF</a>}
        <KeyValue items={[['Type', sel.mimeType], ['Size', `${(sel.sizeBytes / 1024).toFixed(0)} KB`], ['Dimensions', sel.width ? `${sel.width} × ${sel.height}px` : '—'], ['Uploaded', fmtDateTime(sel.createdAt)]]} />
        <div className="flex gap-2"><Input readOnly value={sel.url ?? ''} aria-label="File URL" /><Button variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(absolute(sel.url ?? '')); toast.success('Link copied'); } catch { toast.error('Copy failed; select the link and copy it manually'); } }}><Copy /> Copy</Button></div>
        <Can perm="website:update"><Field label="Alt text (describes the image for screen readers and search engines)"><div className="flex gap-2"><Input value={alt} maxLength={200} onChange={(e) => setAlt(e.target.value)} />
          <Button loading={busy} disabled={alt === (sel.alt ?? '')} onClick={async () => { setBusy(true); try { await api.patch(`/media/${sel.id}`, { alt: alt || null }); toast.success('Alt text saved'); qc.invalidateQueries({ queryKey: ['media'] }); setSel({ ...sel, alt }); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }}>Save</Button></div></Field></Can>
        <Can perm="website:delete"><ConfirmButton destructive title="Delete this file?" description="Pages, news or sliders that use this link will show a broken image. This cannot be undone." confirmLabel="Delete" onConfirm={async () => { await api.del(`/media/${sel.id}`); toast.success('File deleted'); setSel(null); qc.invalidateQueries({ queryKey: ['media'] }); }}><Trash2 /> Delete file</ConfirmButton></Can>
      </>}</DialogContent></Dialog>
    </RequirePerm>
  );
}

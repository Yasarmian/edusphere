'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Crop, ImagePlus, Search, Upload } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import Cropper, { type Area } from 'react-easy-crop';
import { toast } from 'sonner';
import { Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, Input, NativeSelect, Pagination, cn } from '@edusphere/ui';
import { api, errorMessage } from '@/lib/api';
import { useDebounced } from './data-table';

export interface MediaFile { id: string; url: string; originalName: string; mimeType: string; width: number | null; height: number | null; alt: string | null; folder: string; sizeBytes: number; createdAt: string }

/** Uploads a file to the media library (public) or private storage and returns the record. */
export async function uploadFile(file: Blob, name: string, opts: { folder?: string; visibility?: 'PUBLIC' | 'PRIVATE'; alt?: string } = {}) {
  const fd = new FormData();
  fd.append('file', file, name);
  const q = new URLSearchParams({ folder: opts.folder ?? 'general', visibility: opts.visibility ?? 'PUBLIC', ...(opts.alt ? { alt: opts.alt } : {}) });
  return api.post<MediaFile & { url: string | null }>(`/media/upload?${q}`, fd);
}

async function cropToBlob(src: string, area: Area, mime: string): Promise<Blob> {
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  const canvas = document.createElement('canvas');
  const maxW = 2000;
  const scale = Math.min(1, maxW / area.width);
  canvas.width = Math.round(area.width * scale);
  canvas.height = Math.round(area.height * scale);
  canvas.getContext('2d')!.drawImage(img, area.x, area.y, area.width, area.height, 0, 0, canvas.width, canvas.height);
  return new Promise((res) => canvas.toBlob((b) => res(b!), mime === 'image/png' ? 'image/png' : 'image/jpeg', 0.9));
}

const ASPECTS: Record<string, number | undefined> = { Free: undefined, '16:9': 16 / 9, '4:3': 4 / 3, '1:1': 1, '3:4': 3 / 4 };

/** Upload with optional crop. Calls onUploaded with the saved media record. */
export function ImageUploader({ folder = 'general', onUploaded, aspect = '16:9' }: { folder?: string; onUploaded: (m: MediaFile) => void; aspect?: keyof typeof ASPECTS }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [ratio, setRatio] = useState<string>(aspect);
  const [area, setArea] = useState<Area | null>(null);
  const [alt, setAlt] = useState('');
  const [busy, setBusy] = useState(false);
  const onCropComplete = useCallback((_: Area, px: Area) => setArea(px), []);
  const pick = (f: File | undefined) => {
    if (!f) return;
    if (f.size > 25 * 1024 * 1024) return toast.error('File is larger than 25 MB');
    setFile(f);
    setSrc(f.type.startsWith('image/') && f.type !== 'image/svg+xml' ? URL.createObjectURL(f) : null);
    setAlt(f.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' '));
  };
  const save = async (withCrop: boolean) => {
    if (!file) return;
    setBusy(true);
    try {
      const blob = withCrop && src && area ? await cropToBlob(src, area, file.type) : file;
      const m = await uploadFile(blob, file.name, { folder, alt });
      toast.success('Uploaded');
      onUploaded(m as MediaFile);
      setFile(null); setSrc(null);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/svg+xml,application/pdf" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      {!file && (
        <button type="button" onClick={() => inputRef.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files[0]); }}
          className="flex w-full flex-col items-center gap-2 rounded-lg border-2 border-dashed p-8 text-sm text-muted-foreground hover:border-primary hover:text-foreground">
          <Upload className="h-6 w-6" />Drop an image or PDF here, or click to choose (max 25 MB)
        </button>
      )}
      {file && (
        <div className="space-y-3">
          {src ? (
            <>
              <div className="relative h-72 overflow-hidden rounded-lg bg-black"><Cropper image={src} crop={crop} zoom={zoom} aspect={ASPECTS[ratio]} onCropChange={setCrop} onZoomChange={setZoom} onCropComplete={onCropComplete} /></div>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <label className="flex items-center gap-2">Zoom <input type="range" min={1} max={3} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} /></label>
                <NativeSelect value={ratio} onChange={(e) => setRatio(e.target.value)} className="w-28">{Object.keys(ASPECTS).map((k) => <option key={k}>{k}</option>)}</NativeSelect>
              </div>
            </>
          ) : <p className="rounded-md bg-muted p-3 text-sm">{file.name}</p>}
          <Input value={alt} onChange={(e) => setAlt(e.target.value)} placeholder="Alternative text (describes the image for screen readers)" />
          <div className="flex gap-2">
            {src && <Button type="button" onClick={() => save(true)} loading={busy}><Crop /> Crop & upload</Button>}
            <Button type="button" variant={src ? 'outline' : 'default'} onClick={() => save(false)} loading={busy}>Upload {src ? 'original' : ''}</Button>
            <Button type="button" variant="ghost" onClick={() => { setFile(null); setSrc(null); }}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Media library grid with search, folder filter and upload. */
export function MediaLibrary({ onSelect, selectable = false }: { onSelect?: (m: MediaFile) => void; selectable?: boolean }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [folder, setFolder] = useState('');
  const s = useDebounced(search);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['media', page, s, folder], queryFn: () => api.paged<MediaFile>('/media', { page, pageSize: 24, search: s || undefined, folder: folder || undefined }) });
  return (
    <div className="space-y-4">
      <ImageUploader folder={folder || 'website'} onUploaded={(m) => { qc.invalidateQueries({ queryKey: ['media'] }); if (selectable) onSelect?.(m); }} aspect="Free" />
      <div className="flex flex-wrap gap-2">
        <div className="relative max-w-xs flex-1"><Search className="absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="ps-8" placeholder="Search files" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
        <NativeSelect className="w-40" value={folder} onChange={(e) => { setFolder(e.target.value); setPage(1); }}><option value="">All folders</option>{['website', 'news', 'events', 'gallery', 'staff', 'general', 'seed'].map((f) => <option key={f}>{f}</option>)}</NativeSelect>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {q.data?.data.map((m) => (
          <button key={m.id} type="button" onClick={() => onSelect?.(m)} className={cn('group overflow-hidden rounded-lg border text-start', selectable && 'hover:ring-2 hover:ring-primary')} title={m.originalName}>
            {m.mimeType.startsWith('image/') ? <img src={m.url} alt={m.alt ?? ''} className="aspect-square w-full object-cover" loading="lazy" /> : <div className="flex aspect-square items-center justify-center bg-muted text-xs">PDF</div>}
            <p className="truncate px-2 py-1 text-xs">{m.originalName}</p>
          </button>
        ))}
      </div>
      {q.data && q.data.meta.totalPages > 1 && <Pagination page={page} totalPages={q.data.meta.totalPages} total={q.data.meta.total} onPage={setPage} />}
    </div>
  );
}

/** URL input with a "choose from library" button. */
export function ImageField({ value, onChange, placeholder }: { value?: string | null; onChange: (v: string | null) => void; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Input value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} placeholder={placeholder ?? 'https://… or choose from library'} />
        <Button type="button" variant="outline" onClick={() => setOpen(true)}><ImagePlus /> Library</Button>
      </div>
      {value && /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(value) && <img src={value} alt="" className="h-20 rounded border object-cover" />}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent wide>
          <DialogHeader><DialogTitle>Media library</DialogTitle></DialogHeader>
          <MediaLibrary selectable onSelect={(m) => { onChange(m.url); setOpen(false); }} />
          <DialogFooter><Button variant="ghost" onClick={() => setOpen(false)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

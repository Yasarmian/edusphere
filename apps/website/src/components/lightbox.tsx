'use client';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

export function Lightbox({ images }: { images: Array<{ id: string; src: string; caption: string | null }> }) {
  const [open, setOpen] = useState<number | null>(null);
  const move = useCallback((d: number) => setOpen((o) => (o === null ? o : (o + d + images.length) % images.length)), [images.length]);
  useEffect(() => {
    if (open === null) return;
    const on = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); if (e.key === 'ArrowRight') move(1); if (e.key === 'ArrowLeft') move(-1); };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [open, move]);
  if (!images.length) return <p className="text-muted-foreground">This album is empty.</p>;
  return (
    <>
      <div className="columns-2 gap-3 md:columns-3 lg:columns-4">
        {images.map((img, i) => (
          <button key={img.id} onClick={() => setOpen(i)} className="mb-3 block w-full overflow-hidden rounded-lg">
            <img src={img.src} alt={img.caption ?? ''} className="w-full transition hover:scale-105" loading="lazy" />
          </button>
        ))}
      </div>
      {open !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4" role="dialog" aria-modal onClick={() => setOpen(null)}>
          <button className="absolute end-4 top-4 text-white" aria-label="Close"><X className="h-8 w-8" /></button>
          <button className="absolute start-4 text-white" aria-label="Previous" onClick={(e) => { e.stopPropagation(); move(-1); }}><ChevronLeft className="h-10 w-10" /></button>
          <figure className="max-h-full max-w-5xl" onClick={(e) => e.stopPropagation()}>
            <img src={images[open].src} alt={images[open].caption ?? ''} className="max-h-[85vh] rounded-lg" />
            {images[open].caption && <figcaption className="mt-2 text-center text-white/80">{images[open].caption}</figcaption>}
          </figure>
          <button className="absolute end-4 text-white" aria-label="Next" onClick={(e) => { e.stopPropagation(); move(1); }}><ChevronRight className="h-10 w-10" /></button>
        </div>
      )}
    </>
  );
}

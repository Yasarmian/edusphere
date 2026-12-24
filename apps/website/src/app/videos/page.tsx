import { api, apiPaged, getLocale, safe, tr } from '@/lib/api';
import { PageHero } from '@/components/site';

export const metadata = { title: 'Video Gallery' };
type G = { id: string; slug: string; title: string; titleUr: string | null };
type Full = { images: Array<{ id: string; videoUrl: string | null; caption: string | null }> };
/** Only embeds from known video hosts are rendered. */
function embed(url: string) {
  const yt = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{11})/);
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}`;
  const vm = url.match(/vimeo\.com\/(\d+)/);
  return vm ? `https://player.vimeo.com/video/${vm[1]}` : null;
}
export default async function Videos() {
  const [res, locale] = await Promise.all([apiPaged<G>('/public/galleries?type=VIDEO&pageSize=20'), getLocale()]);
  const albums = await Promise.all(res.data.map(async (g) => ({ g, full: await safe(api<Full>(`/public/galleries/${g.slug}`), { images: [] }) })));
  return (
    <>
      <PageHero title="Video Gallery" crumbs={[{ label: 'Home', href: '/' }, { label: 'Videos' }]} />
      <div className="container section space-y-12">
        {albums.map(({ g, full }) => (
          <section key={g.id}><h2 className="mb-4 text-xl font-semibold">{tr(g, 'title', locale)}</h2>
            <div className="grid gap-6 md:grid-cols-2">{full.images.map((v) => { const src = v.videoUrl ? embed(v.videoUrl) : null; return src ? <figure key={v.id}><iframe src={src} title={v.caption ?? 'Video'} className="aspect-video w-full rounded-xl" allowFullScreen loading="lazy" />{v.caption && <figcaption className="mt-2 text-sm text-muted-foreground">{v.caption}</figcaption>}</figure> : null; })}</div>
          </section>
        ))}
        {!albums.length && <p className="text-muted-foreground">No videos published yet.</p>}
      </div>
    </>
  );
}

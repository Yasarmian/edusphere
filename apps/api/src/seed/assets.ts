import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';

/** Generates original abstract illustrations (SVG) and a sample prospectus PDF for the demo website. */
export async function generateAssets(storageRoot: string) {
  const dir = join(storageRoot, 'public', 'seed');
  await mkdir(dir, { recursive: true });
  const palettes = [
    ['#0b2545', '#13315c', '#c9a227'], ['#134074', '#0b2545', '#eef4ed'], ['#1d3557', '#457b9d', '#e9c46a'], ['#264653', '#2a9d8f', '#e9c46a'],
    ['#0b2545', '#8da9c4', '#c9a227'], ['#3d405b', '#81b29a', '#f2cc8f'], ['#14213d', '#fca311', '#e5e5e5'], ['#1b4332', '#40916c', '#d8f3dc'],
  ];
  const art = (i: number, w: number, h: number, motif: 'campus' | 'books' | 'lab' | 'sports' | 'people' | 'abstract') => {
    const [a, b, c] = palettes[i % palettes.length];
    const shapes: string[] = [];
    if (motif === 'campus') {
      shapes.push(`<rect x="${w * 0.2}" y="${h * 0.45}" width="${w * 0.6}" height="${h * 0.4}" fill="${c}" opacity="0.92"/>`);
      shapes.push(`<polygon points="${w * 0.15},${h * 0.47} ${w * 0.5},${h * 0.2} ${w * 0.85},${h * 0.47}" fill="${c}" opacity="0.75"/>`);
      for (let k = 0; k < 6; k++) shapes.push(`<rect x="${w * (0.25 + k * 0.09)}" y="${h * 0.55}" width="${w * 0.04}" height="${h * 0.22}" fill="${a}" opacity="0.6"/>`);
      shapes.push(`<rect x="${w * 0.46}" y="${h * 0.68}" width="${w * 0.08}" height="${h * 0.17}" fill="${b}"/>`);
    } else if (motif === 'books') {
      for (let k = 0; k < 7; k++) shapes.push(`<rect x="${w * (0.2 + k * 0.085)}" y="${h * (0.3 + (k % 3) * 0.05)}" width="${w * 0.07}" height="${h * (0.5 - (k % 3) * 0.05)}" rx="6" fill="${k % 2 ? c : '#ffffff'}" opacity="${0.55 + (k % 3) * 0.15}"/>`);
      shapes.push(`<rect x="${w * 0.15}" y="${h * 0.8}" width="${w * 0.7}" height="${h * 0.03}" fill="${c}"/>`);
    } else if (motif === 'lab') {
      shapes.push(`<path d="M${w * 0.44} ${h * 0.2} h${w * 0.12} v${h * 0.2} l${w * 0.12} ${h * 0.4} q0 ${h * 0.08} -${w * 0.08} ${h * 0.08} h-${w * 0.2} q-${w * 0.08} 0 -${w * 0.08} -${h * 0.08} l${w * 0.12} -${h * 0.4} z" fill="${c}" opacity="0.9"/>`);
      for (let k = 0; k < 5; k++) shapes.push(`<circle cx="${w * (0.46 + k * 0.025)}" cy="${h * (0.7 - k * 0.06)}" r="${w * 0.012}" fill="#ffffff" opacity="0.8"/>`);
    } else if (motif === 'sports') {
      shapes.push(`<circle cx="${w * 0.5}" cy="${h * 0.52}" r="${Math.min(w, h) * 0.22}" fill="${c}"/>`);
      shapes.push(`<path d="M${w * 0.5 - Math.min(w, h) * 0.22} ${h * 0.52} Q${w * 0.5} ${h * 0.3} ${w * 0.5 + Math.min(w, h) * 0.22} ${h * 0.52}" stroke="${a}" stroke-width="6" fill="none"/>`);
      shapes.push(`<path d="M${w * 0.5 - Math.min(w, h) * 0.22} ${h * 0.52} Q${w * 0.5} ${h * 0.74} ${w * 0.5 + Math.min(w, h) * 0.22} ${h * 0.52}" stroke="${a}" stroke-width="6" fill="none"/>`);
    } else if (motif === 'people') {
      for (let k = 0; k < 5; k++) {
        const x = w * (0.22 + k * 0.14);
        shapes.push(`<circle cx="${x}" cy="${h * 0.45}" r="${h * 0.07}" fill="${k % 2 ? c : '#ffffff'}" opacity="0.9"/>`);
        shapes.push(`<rect x="${x - h * 0.09}" y="${h * 0.54}" width="${h * 0.18}" height="${h * 0.3}" rx="${h * 0.08}" fill="${k % 2 ? c : '#ffffff'}" opacity="0.75"/>`);
      }
    } else {
      for (let k = 0; k < 9; k++) shapes.push(`<circle cx="${(w * ((k * 37) % 100)) / 100}" cy="${(h * ((k * 53) % 100)) / 100}" r="${(Math.min(w, h) * (8 + (k % 4) * 6)) / 100}" fill="${k % 2 ? c : '#ffffff'}" opacity="${0.12 + (k % 3) * 0.08}"/>`);
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/>${shapes.join('')}<rect y="${h * 0.92}" width="${w}" height="${h * 0.08}" fill="${c}" opacity="0.25"/></svg>`;
  };
  const files: Record<string, string> = {};
  const motifs = ['campus', 'books', 'lab', 'sports', 'people', 'abstract'] as const;
  for (let i = 0; i < 4; i++) files[`slide-${i + 1}.svg`] = art(i, 1600, 700, motifs[i % 4]);
  for (let i = 0; i < 12; i++) files[`photo-${i + 1}.svg`] = art(i + 2, 900, 600, motifs[i % motifs.length]);
  files['logo.svg'] = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><circle cx="60" cy="60" r="56" fill="#0b2545" stroke="#c9a227" stroke-width="6"/><path d="M30 70 L60 40 L90 70 Z" fill="#c9a227"/><rect x="38" y="70" width="44" height="18" fill="#ffffff"/><text x="60" y="104" font-family="Georgia" font-size="11" fill="#ffffff" text-anchor="middle">EST. 2001</text></svg>`;
  for (const [n, c] of Object.entries(files)) await writeFile(join(dir, n), c);

  await new Promise<void>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks: Buffer[] = [];
    doc.on('data', (b) => chunks.push(b));
    doc.on('end', () => writeFile(join(dir, 'prospectus-2026.pdf'), Buffer.concat(chunks)).then(() => resolve(), reject));
    doc.rect(0, 0, doc.page.width, 160).fill('#0b2545');
    doc.fillColor('#c9a227').fontSize(28).text('Prospectus 2026-27', 50, 60);
    doc.fillColor('#ffffff').fontSize(12).text('Al-Noor Model School & College (demonstration institution)', 50, 100);
    doc.fillColor('#111').fontSize(11).text('This is a demonstration prospectus generated by the EduSphere seeder. Replace it from the CMS (Website > Downloads).', 50, 200, { width: 495 });
    doc.end();
  });
  return { dir, files: Object.keys(files) };
}

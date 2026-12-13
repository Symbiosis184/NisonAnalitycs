/** Единый источник SEO-метаданных для книжной версии аналитики. */
export const SITE_URL = 'https://kairi.pro';
export const SITE_NAME = 'Kairi Analytics';

export const SEO_SYMBOLS: ReadonlyArray<{ symbol: string; name: string }> = [
  { symbol: 'BTCUSDT', name: 'Bitcoin' },
  { symbol: 'ETHUSDT', name: 'Ethereum' },
  { symbol: 'SOLUSDT', name: 'Solana' },
  { symbol: 'BNBUSDT', name: 'BNB' },
  { symbol: 'XRPUSDT', name: 'Ripple' },
  { symbol: 'ADAUSDT', name: 'Cardano' },
  { symbol: 'DOGEUSDT', name: 'Dogecoin' },
  { symbol: 'AVAXUSDT', name: 'Avalanche' },
];

export function prettyTicker(symbol: string): string {
  const s = symbol.toUpperCase();
  if (s.endsWith(':STOCK')) return s.slice(0, -':STOCK'.length);
  return s.endsWith('USDT') ? `${s.slice(0, -4)}/USDT` : s;
}

export interface PageMeta {
  title: string;
  description: string;
  path: string;
  changefreq: 'daily' | 'weekly' | 'monthly';
  priority: number;
}

export function dashboardMeta(): PageMeta {
  return {
    title: `${SITE_NAME} — свечной анализ по книгам Стива Нисона`,
    description: 'Свечные модели, книжные зоны поддержки и сопротивления, окна на акциях, SMA10/SMA65 и техники из книги «За гранью японских свечей» без торговых сигналов и проектных баллов.',
    path: '/',
    changefreq: 'daily',
    priority: 1.0,
  };
}

export function analysisMeta(symbol: string): PageMeta {
  const known = SEO_SYMBOLS.find(s => s.symbol === symbol.toUpperCase());
  const ticker = prettyTicker(symbol.toUpperCase());
  const coin = known ? ` ${known.name}` : '';
  return {
    title: `${ticker}${coin} — свечной анализ Нисона | ${SITE_NAME}`,
    description: `График ${ticker}: свечные модели Нисона, их состояние и ценовое подтверждение, фактические границы книжных зон поддержки и сопротивления, SMA10/SMA65 и независимый анализ таймфреймов.`,
    path: `/analysis/${symbol.toUpperCase()}`,
    changefreq: 'daily',
    priority: 0.9,
  };
}

export function allSitemapPages(): PageMeta[] {
  return [dashboardMeta(), ...SEO_SYMBOLS.map(s => analysisMeta(s.symbol))];
}

export function buildSitemapXml(pages: PageMeta[] = allSitemapPages()): string {
  const today = new Date().toISOString().slice(0, 10);
  const urls = pages.map(p =>
    `  <url>\n` +
    `    <loc>${SITE_URL}${p.path}</loc>\n` +
    `    <lastmod>${today}</lastmod>\n` +
    `    <changefreq>${p.changefreq}</changefreq>\n` +
    `    <priority>${p.priority.toFixed(1)}</priority>\n` +
    `  </url>`,
  ).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

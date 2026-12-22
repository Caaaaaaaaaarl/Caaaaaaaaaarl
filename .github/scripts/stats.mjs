// Draws the images the profile README refreshes every day: stats.svg,
// stats-phone.svg and quote.svg. Run by .github/workflows/profile-assets.yml;
// no dependencies.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const USER = process.env.PROFILE_USER || 'Caaaaaaaaaarl';
const OUT_DIR = process.env.OUT_DIR || 'dist';
const headers = { Accept: 'application/vnd.github+json', 'User-Agent': `${USER}-profile-stats` };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

// GitHub's linguist colours for the languages likely to appear.
const COLORS = {
  'C#': '#178600', HTML: '#e34c26', CSS: '#663399', JavaScript: '#f1e05a', TypeScript: '#3178c6',
  Kotlin: '#A97BFF', PHP: '#4F5D95', Java: '#b07219', Python: '#3572A5', SCSS: '#c6538c',
  Dart: '#00B4AB', 'C++': '#f34b7d', Other: '#8b949e'
};

// shortcut: sizes of the private repositories on 22 Dec 2026, which the workflow's token can't read. Measure again when the mix changes.
const PRIVATE_BYTES = {
  TypeScript: 5055004, JavaScript: 4960045, CSS: 732829, Python: 516178, PHP: 311257, 'C#': 204652, HTML: 26494
};

const QUOTES = [
  ['Simplicity is prerequisite for reliability.', 'Edsger W. Dijkstra'],
  ['Talk is cheap. Show me the code.', 'Linus Torvalds'],
  ['Programs must be written for people to read, and only incidentally for machines to execute.', 'Abelson and Sussman, SICP'],
  ['Any fool can write code that a computer can understand. Good programmers write code that humans can understand.', 'Martin Fowler'],
  ['Controlling complexity is the essence of computer programming.', 'Brian Kernighan'],
  ['The most important property of a program is whether it accomplishes the intentions of its user.', 'C. A. R. Hoare'],
  ['Premature optimization is the root of all evil.', 'Donald Knuth']
];

async function api(path, options) {
  const response = await fetch(`https://api.github.com${path}`, { headers, ...options });
  if (!response.ok) throw new Error(`GitHub API ${path} -> ${response.status}`);
  return response.json();
}

const escapeXml = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const compact = n => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n));

function longestStreak(days) {
  let run = 0;
  return days.reduce((longest, count) => Math.max(longest, run = count ? run + 1 : 0), 0);
}
console.assert(longestStreak([1, 0, 2, 3, 0]) === 2 && longestStreak([]) === 0, 'longestStreak is wrong');

const repos = (await api(`/users/${USER}/repos?per_page=100&type=owner`))
  .filter(repo => !repo.fork && repo.name.toLowerCase() !== USER.toLowerCase());

// The calendar on the profile page. It counts private work once "Private contributions" is on.
const query = `{ user(login: "${USER}") { contributionsCollection { contributionCalendar { totalContributions weeks { contributionDays { contributionCount } } } } } }`;
const calendar = (await api('/graphql', { method: 'POST', body: JSON.stringify({ query }) }))
  .data.user.contributionsCollection.contributionCalendar;
const days = calendar.weeks.flatMap(week => week.contributionDays.map(day => day.contributionCount));

const bytes = { ...PRIVATE_BYTES };
for (const languages of await Promise.all(repos.map(repo => api(`/repos/${USER}/${repo.name}/languages`)))) {
  for (const [name, size] of Object.entries(languages)) bytes[name] = (bytes[name] || 0) + size;
}

// Top five languages by size; the rest are grouped as Other.
const total = Object.values(bytes).reduce((sum, size) => sum + size, 0);
const ranked = Object.entries(bytes).sort((a, b) => b[1] - a[1]);
const languages = ranked.slice(0, 5).map(([name, size]) => ({ name, share: size / total }));
const rest = ranked.slice(5).reduce((sum, [, size]) => sum + size, 0);
if (rest > 0) languages.push({ name: 'Other', share: rest / total });

const streak = longestStreak(days);
const tiles = [
  { label: 'Contributions', value: compact(calendar.totalContributions), color: '#3fb950' },
  { label: 'Active days', value: days.filter(Boolean).length, color: '#58a6ff' },
  { label: 'Longest streak', value: streak === 1 ? '1 day' : `${streak} days`, color: '#e3b341' },
  { label: 'Public repositories', value: repos.length, color: '#f778ba' }
];
const summary = `Last 12 months on GitHub: ${tiles.map(tile => `${tile.label.toLowerCase()} ${tile.value}`).join(', ')}`;
const updated = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const PAD = 24;
const GAP = 12;
const TILE_HEIGHT = 66;

function drawStats(width, columns) {
  const inner = width - PAD * 2;
  const tileWidth = (inner - GAP * (columns - 1)) / columns;
  const tileSvg = tiles.map((tile, i) => {
    const x = PAD + (i % columns) * (tileWidth + GAP);
    const y = 58 + Math.floor(i / columns) * (TILE_HEIGHT + GAP);
    return `
    <g class="rise" style="animation-delay:${120 + i * 90}ms">
      <rect x="${x}" y="${y}" width="${tileWidth}" height="${TILE_HEIGHT}" rx="11" fill="#161b22" stroke="#21262d"/>
      <circle cx="${x + 18}" cy="${y + 20}" r="4.5" fill="${tile.color}"/>
      <text x="${x + 30}" y="${y + 24}" class="label">${escapeXml(tile.label)}</text>
      <text x="${x + 16}" y="${y + 54}" class="value">${escapeXml(tile.value)}</text>
    </g>`;
  }).join('');

  const barY = 58 + (tiles.length / columns) * (TILE_HEIGHT + GAP) + 24;
  let offset = PAD;
  const segments = languages.map(language => {
    const segmentWidth = Math.max(language.share * inner, 3);
    const segment = `<rect x="${offset.toFixed(1)}" y="${barY}" width="${segmentWidth.toFixed(1)}" height="10" fill="${COLORS[language.name] || COLORS.Other}"/>`;
    offset += segmentWidth;
    return segment;
  }).join('');

  let legendX = PAD;
  let legendY = barY + 33;
  const legend = languages.map(language => {
    const label = `${language.name} ${(language.share * 100).toFixed(1)}%`;
    if (legendX + 15 + label.length * 7 > width - PAD) { legendX = PAD; legendY += 22; }
    const item = `
    <g class="rise" style="animation-delay:600ms">
      <circle cx="${legendX + 5}" cy="${legendY}" r="5" fill="${COLORS[language.name] || COLORS.Other}"/>
      <text x="${legendX + 15}" y="${legendY + 4}" class="legend">${escapeXml(label)}</text>
    </g>`;
    legendX += 30 + label.length * 7;
    return item;
  }).join('');

  const height = legendY + 27;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-labelledby="stats-title">
  <title id="stats-title">${escapeXml(summary)}</title>
  <defs>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#58a6ff"/><stop offset="0.5" stop-color="#a371f7"/><stop offset="1" stop-color="#f778ba"/>
    </linearGradient>
    <clipPath id="card"><rect width="${width}" height="${height}" rx="16"/></clipPath>
    <clipPath id="bar"><rect x="${PAD}" y="${barY}" width="${inner}" height="10" rx="5"/></clipPath>
  </defs>
  <style>
    text { font-family: 'Segoe UI', Ubuntu, 'Helvetica Neue', Arial, sans-serif; }
    .title { fill: #e6edf3; font-size: 17px; font-weight: 700; }
    .muted { fill: #7d8590; font-size: 12px; }
    .label { fill: #7d8590; font-size: 12px; font-weight: 600; }
    .value { fill: #e6edf3; font-size: 25px; font-weight: 800; }
    .legend { fill: #c9d1d9; font-size: 12px; }
    .rise { animation: rise 0.7s ease-out both; }
    .grow { transform-box: fill-box; transform-origin: left; animation: grow 1.1s ease-out 0.35s both; }
    @keyframes rise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
    @keyframes grow { from { transform: scaleX(0); } to { transform: scaleX(1); } }
    @media (prefers-reduced-motion: reduce) { .rise, .grow { animation: none; } }
  </style>
  <g clip-path="url(#card)">
    <rect width="${width}" height="${height}" fill="#0d1117"/>
    <rect width="${width}" height="3" fill="url(#accent)"/>
    <text x="${PAD}" y="38" class="title">Last 12 months on GitHub</text>
    <text x="${width - PAD}" y="38" class="muted" text-anchor="end">${columns > 2 ? 'Updated ' : ''}${escapeXml(updated)}</text>
    ${tileSvg}
    <text x="${PAD}" y="${barY - 10}" class="label">Most used languages, private work included</text>
    <rect x="${PAD}" y="${barY}" width="${inner}" height="10" rx="5" fill="#21262d"/>
    <g clip-path="url(#bar)"><g class="grow">${segments}</g></g>
    ${legend}
  </g>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="15.5" fill="none" stroke="#30363d"/>
</svg>
`;
}

function drawQuote([quote, author]) {
  const lines = quote.split(' ').reduce((out, word) => {
    const line = `${out.at(-1)} ${word}`.trim();
    return line.length > 44 ? [...out, word] : [...out.slice(0, -1), line];
  }, ['']);
  const height = 84 + lines.length * 27;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 ${height}" width="480" height="${height}" role="img" aria-labelledby="quote-title">
  <title id="quote-title">${escapeXml(`${quote} ${author}`)}</title>
  <style>
    text { font-family: 'Segoe UI', Ubuntu, 'Helvetica Neue', Arial, sans-serif; }
    .quote { fill: #38bdae; font-size: 19px; font-style: italic; }
    .author { fill: #70a5fd; font-size: 15px; }
  </style>
  <rect x="0.5" y="0.5" width="479" height="${height - 1}" rx="15.5" fill="#1a1b27" stroke="#30363d"/>
  ${lines.map((line, i) => `<text x="32" y="${48 + i * 27}" class="quote">${escapeXml(line)}</text>`).join('\n  ')}
  <text x="448" y="${height - 28}" class="author" text-anchor="end">${escapeXml(author)}</text>
</svg>
`;
}

await mkdir(OUT_DIR, { recursive: true });
await writeFile(join(OUT_DIR, 'stats.svg'), drawStats(840, 4));
await writeFile(join(OUT_DIR, 'stats-phone.svg'), drawStats(380, 2));
await writeFile(join(OUT_DIR, 'quote.svg'), drawQuote(QUOTES[Math.floor(Date.now() / 864e5) % QUOTES.length]));
console.log(`${summary}; ${languages.map(language => language.name).join(', ')}`);

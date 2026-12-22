// Draws the pictures the profile README refreshes every day: the year dial
// (year*.svg) and the quote (words*.svg). Run by
// .github/workflows/profile-assets.yml; no dependencies.
//
// Words are drawn as outlines from type.json, because GitHub shows an SVG as a
// picture and a picture cannot load a font.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const USER = process.env.PROFILE_USER || 'Caaaaaaaaaarl';
const OUT_DIR = process.env.OUT_DIR || 'dist';
const headers = { Accept: 'application/vnd.github+json', 'User-Agent': `${USER}-profile-stats` };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

const here = file => new URL(file, import.meta.url);
const TYPE = JSON.parse(await readFile(here('type.json'), 'utf8'));
const CORE_FILM = `data:image/avif;base64,${await readFile(here('core.avif'), 'base64')}`;
const CORE_STILL = `data:image/webp;base64,${await readFile(here('core.webp'), 'base64')}`;

const BASE = '#0d1117', INK = '#eafff9', SOFT = '#a9cfca', GOLD = '#ffc861', TEAL = '#59d6cd';
// Quiet days first, then four steps of a busy one.
const HEAT = ['#2c5c5f', '#d97a22', '#f9a22c', '#ffcb55', '#fff0c2'];

// GitHub's own colours for the languages likely to appear, lifted where they are too dark for this background.
const COLORS = {
  'C#': '#2fae2b', HTML: '#e34c26', CSS: '#8f5fc7', JavaScript: '#f1e05a', TypeScript: '#4a94dd',
  Kotlin: '#A97BFF', PHP: '#7f8fd0', Java: '#c98a3c', Python: '#5a9bd0', SCSS: '#c6538c',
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
const round = n => String(Math.round(n * 10) / 10);

// ---------- words ----------
const glyph = (face, ch) => TYPE[face].glyphs[ch] ?? TYPE[face].glyphs['-'];
const advances = (face, text) => [...text].map((ch, i, all) => glyph(face, ch)[0] + (TYPE[face].kern[ch + all[i + 1]] ?? 0));
const widthOf = (face, text, size) => advances(face, text).reduce((sum, w) => sum + w, 0) * size / 1000;

/** The outline of one line of words, its baseline at y. `turn` bends it round 0,0 instead: the words stand at that angle, `y` away from the middle. */
function words(face, text, size, x, y, { anchor = 'start', turn = null } = {}) {
  const k = size / 1000, step = advances(face, text), total = widthOf(face, text, size);
  let at = x - { start: 0, middle: total / 2, end: total }[anchor];
  return [...text].map((ch, i) => {
    const half = glyph(face, ch)[0] * k / 2, angle = turn === null ? 0 : turn + (at + half) / y, c = Math.cos(angle), s = Math.sin(angle), left = at;
    at += step[i] * k;
    return glyph(face, ch)[1].replace(/(-?\d+) (-?\d+)/g, (_, gx, gy) => {
      const px = gx * k, py = gy * k;
      if (turn === null) return `${round(left + px)} ${round(y + py)}`;
      return `${round((px - half) * c - (py - y) * s)} ${round((px - half) * s + (py - y) * c)}`;
    });
  }).join('');
}

const put = (face, text, size, x, y, fill, options) => `<path d="${words(face, text, size, x, y, options)}" fill="${fill}"/>`;

function wrap(face, text, size, width) {
  const fit = limit => text.split(' ').reduce((lines, word) => {
    const line = `${lines.at(-1)} ${word}`.trim();
    return lines.at(-1) && widthOf(face, line, size) > limit ? [...lines, word] : [...lines.slice(0, -1), line];
  }, ['']);
  const lines = fit(width).length;
  let limit = width;
  while (limit > width * 0.5 && fit(limit - 6).length === lines) limit -= 6; // even lines, so no word is left alone
  return fit(limit);
}

// ---------- numbers ----------
function longestStreak(days) {
  let run = 0;
  return days.reduce((longest, count) => Math.max(longest, run = count ? run + 1 : 0), 0);
}
console.assert(longestStreak([1, 0, 2, 3, 0]) === 2 && longestStreak([]) === 0, 'longestStreak is wrong');

/** 0 for a quiet day, then 1 to 4 by how it compares with the other busy days. */
function heatOf(counts) {
  const busy = counts.filter(Boolean).sort((a, b) => a - b);
  return counts.map(count => (count ? 1 + Math.min(3, Math.floor(busy.lastIndexOf(count) / busy.length * 4)) : 0));
}
console.assert(heatOf([0, 1, 2, 3, 9]).join() === '0,1,2,3,4' && heatOf([5, 0]).join() === '1,0', 'heatOf is wrong');

const repos = (await api(`/users/${USER}/repos?per_page=100&type=owner`))
  .filter(repo => !repo.fork && repo.name.toLowerCase() !== USER.toLowerCase());

// The calendar on the profile page. It counts private work once "Private contributions" is on.
const query = `{ user(login: "${USER}") { contributionsCollection { contributionCalendar { totalContributions weeks { contributionDays { contributionCount date } } } } } }`;
const calendar = (await api('/graphql', { method: 'POST', body: JSON.stringify({ query }) }))
  .data.user.contributionsCollection.contributionCalendar;
const days = calendar.weeks.flatMap(week => week.contributionDays);
const counts = days.map(day => day.contributionCount);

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
const percent = share => (share < 0.01 ? 'under 1%' : `${Math.round(share * 100)}%`);

const active = counts.filter(Boolean).length, streak = longestStreak(counts);
const facts = [
  [compact(calendar.totalContributions), calendar.totalContributions === 1 ? 'contribution' : 'contributions'],
  [String(active), active === 1 ? 'active day' : 'active days'],
  ...(streak > 2 ? [[`${streak} days`, 'longest streak']] : []),
  [String(repos.length), repos.length === 1 ? 'public repository' : 'public repositories']
];
const summary = `Last 12 months on GitHub: ${facts.map(([value, label]) => `${value} ${label}`).join(', ')}. Most used languages: ${languages.map(({ name, share }) => `${name} ${percent(share)}`).join(', ')}`;
const updated = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// ---------- the year dial ----------
const TAU = Math.PI * 2, GATE = TAU * 0.042;         // the opening at the top, where the snake comes and goes
const laneOf = weekday => 100 + weekday * 11.5;      // Sunday inside, Saturday outside
const onDial = (r, angle) => `${round(Math.sin(angle) * r)} ${round(-Math.cos(angle) * r)}`;

function dial(moving) {
  const firstWeekday = new Date(days[0].date).getUTCDay(), weekOf = i => Math.floor((i + firstWeekday) / 7);
  const step = (TAU - GATE) / (weekOf(days.length - 1) + 1), angleOf = week => GATE / 2 + (week + 0.5) * step;
  const heat = heatOf(counts), dots = HEAT.map(() => ''), rays = [];
  days.forEach((day, i) => {
    const at = onDial(laneOf(new Date(day.date).getUTCDay()), angleOf(weekOf(i)));
    dots[heat[i]] += `M${at}h.01`;
    if (heat[i]) rays.push([day.contributionCount, `M${onDial(80, angleOf(weekOf(i)))}L${at}`]);
  });
  const busiest = rays.sort((a, b) => b[0] - a[0]).slice(0, 40).map(ray => ray[1]).join('');

  // Each month's name stands over the middle of its own weeks, and on the lower half it is turned round so it reads upright.
  // A month with under two weeks on the dial has no room for one.
  const months = Map.groupBy(days.map((day, i) => ({ month: day.date.slice(0, 7), week: weekOf(i) })), entry => entry.month);
  const now = days.at(-1).date.slice(0, 7);
  const names = [...months].filter(([, entries]) => entries.length > 13).map(([month, entries]) => {
    const name = new Date(`${month}-15`).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
    const turn = angleOf((entries[0].week + entries.at(-1).week) / 2), low = Math.cos(turn) < 0;
    return `<path d="${words('ring', name, 25, 0, low ? -208 : 189, { anchor: 'middle', turn: low ? turn + Math.PI : turn })}" fill="${month === now ? '#fff3cf' : '#ffcf4a'}"/>`;
  }).join('');

  const lit = level => `<path d="${dots[level]}" stroke="${HEAT[level]}" stroke-width="${4.6 + level * 1.1}"/>`;
  const busy = [1, 2, 3, 4].map(level => dots[level]).join('');
  const circles = [[180.5, 0.7], [183.5, 0.3], [217, 0.75], [220, 0.35]].map(([r, o]) => `<circle r="${r}" stroke-opacity="${o}"/>`).join('');
  const { path, snake, eaten } = moving ? snakePath() : { path: '', snake: '', eaten: '' };
  return `
  <defs>${path}<radialGradient id="ray" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="175"><stop offset=".4" stop-color="#ffb347" stop-opacity=".75"/><stop offset="1" stop-color="#ffb347" stop-opacity=".1"/></radialGradient><radialGradient id="glow"><stop stop-color="#b9fff5" stop-opacity=".6"/><stop offset="1" stop-color="#59d6cd" stop-opacity="0"/></radialGradient>${eaten}</defs>
  <clipPath id="core"><circle r="111"/></clipPath><image href="${moving ? CORE_FILM : CORE_STILL}" x="-112" y="-112" width="224" height="224" clip-path="url(#core)"/>
  <g fill="none" stroke="#ffd98a">${circles}</g>${names}
  <g fill="none" stroke-linecap="round"><path d="${busiest}" stroke="url(#ray)" stroke-width="1.2"/><path d="${dots[0]}" stroke="${HEAT[0]}" stroke-width="3"/><path d="${busy}" stroke="#7c4a1d" stroke-width="3.4"/>
  <g${moving ? ' mask="url(#eaten)"' : ''}><path d="${busy}" stroke="#ff8a24" stroke-opacity=".25" stroke-width="11.4"/>${[1, 2, 3, 4].map(lit).join('')}</g></g>${snake}`;
}

/** The way of the snake: out of the core through the gate, along every lane from Saturday in to Sunday, and home. */
function snakePath() {
  const from = GATE / 2, to = TAU - GATE / 2;
  let d = `M0 -66L0 ${-laneOf(6) + 14}Q0 ${-laneOf(6)} ${onDial(laneOf(6), from)}`;
  for (let lane = 6; lane >= 0; lane--) {
    const out = lane % 2 === 0, r = laneOf(lane), end = out ? to : from;
    d += `A${r} ${r} 0 0 ${out ? 1 : 0} ${onDial(r, Math.PI)}A${r} ${r} 0 0 ${out ? 1 : 0} ${onDial(r, end)}`;
    if (lane) d += `A5.75 5.75 0 0 ${out ? 0 : 1} ${onDial(laneOf(lane - 1), end)}`;
  }
  d += `Q0 ${-laneOf(0)} 0 -66`;
  const LAP = 40, HOME = 0.93;                       // seconds for one round, and the share of it spent on the way
  const move = late => `<animateMotion dur="${LAP}s" begin="${late}s" repeatCount="indefinite" calcMode="linear" keyPoints="0;1;1" keyTimes="0;${HOME};1" rotate="auto"><mpath href="#way"/></animateMotion>`;
  const body = [4.4, 4.2, 4, 3.8, 3.5, 3.2, 2.8, 2.4, 2, 1.6].map((r, i) => `<circle r="${r}" fill="${i < 3 ? '#9ff3e8' : i < 6 ? TEAL : '#3aa9a2'}" opacity="0">${move((i + 1) * 0.045)}<set attributeName="opacity" to="1" begin="${(i + 1) * 0.045}s"/></circle>`).reverse().join('');
  return {
    path: `<path id="way" d="${d}"/>`,
    // Eaten days stay dark behind the snake, then light up again when it is home.
    eaten: `<mask id="eaten" maskUnits="userSpaceOnUse" x="-230" y="-230" width="460" height="460"><rect x="-230" y="-230" width="460" height="460" fill="#fff"/><path d="${d}" pathLength="1" fill="none" stroke="#000" stroke-width="11.5" stroke-dasharray="1 1" stroke-dashoffset="1"><animate attributeName="stroke-dashoffset" dur="${LAP}s" repeatCount="indefinite" values="1;0;0" keyTimes="0;${HOME};1"/><animate attributeName="stroke-opacity" dur="${LAP}s" repeatCount="indefinite" values="1;1;0;0" keyTimes="0;${HOME + 0.01};${HOME + 0.05};1"/></path></mask>`,
    snake: `${body}<g><circle r="13" fill="url(#glow)"/><ellipse rx="6" ry="4.7" fill="#f2fffb"/><circle cx="2.4" cy="-2" r="1" fill="#06343a"/><circle cx="2.4" cy="2" r="1" fill="#06343a"/>${move(0)}</g>`
  };
}

function drawStats(phone, moving) {
  const width = phone ? 380 : 846, cx = phone ? 190 : 238, scale = phone ? 0.84 : 1, cy = phone ? 200 : 240;
  const x = phone ? 24 : 508, inner = phone ? 332 : 300;
  let y = phone ? 432 : 70;
  const parts = [], say = (...args) => parts.push(put(...args));
  const centre = compact(calendar.totalContributions), big = Math.min(38, 38 * 84 / widthOf('display', centre, 38));

  say('display', 'Last 12 months', 27, x - 1, y, INK);
  y += phone ? 46 : 48;
  const rows = phone ? facts : facts.slice(1), column = Math.max(...rows.map(([value]) => widthOf('display', value, 24)));
  for (const [value, label] of rows) { say('display', value, 24, x - 1, y, GOLD); say('text', label, 18, x + column + 13, y, INK); y += 37; }

  y += phone ? 12 : 10;
  say('bold', 'Most used languages', phone ? 18 : 17, x, y, INK); y += 23;
  say('text', 'My private work counts here too', phone ? 17 : 16, x, y, SOFT); y += 17;
  let from = x;
  const room = inner - 3 * (languages.length - 1);
  parts.push(languages.map(({ name, share }) => {
    const w = Math.max(share * room, 4), bar = `<rect x="${round(from)}" y="${y}" width="${round(w)}" height="9" rx="2" fill="${COLORS[name] || COLORS.Other}"/>`;
    from += w + 3;
    return bar;
  }).join(''));
  y += 35;
  languages.forEach(({ name, share }, i) => {
    const left = x + (i % 2) * (inner / 2 + 6), base = y + Math.floor(i / 2) * 26;
    parts.push(`<circle cx="${left + 5}" cy="${base - 5.5}" r="5" fill="${COLORS[name] || COLORS.Other}"/>`);
    say('text', `${name} ${percent(share)}`, phone ? 17 : 16, left + 17, base, INK);
  });
  y += Math.ceil(languages.length / 2) * 26 + 10;
  say('text', `Updated ${updated}`, phone ? 16 : 15, x, y, SOFT);

  const height = phone ? y + 26 : 480, drop = phone ? 0 : Math.round((height - (y - 50 + 6)) / 2) - 50; // beside the dial the words stand in the middle
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-labelledby="t"><title id="t">${escapeXml(summary)}</title>
  <clipPath id="card"><rect width="${width}" height="${height}" rx="14"/></clipPath>
  <g clip-path="url(#card)"><rect width="${width}" height="${height}" fill="${BASE}"/>
  <g transform="translate(${cx} ${cy}) scale(${scale})">${dial(moving)}
  ${put('display', centre, big, 0, phone ? big * 0.36 : big * 0.2, '#fff', { anchor: 'middle' })}${phone ? '' : put('bold', facts[0][1], 14.5, 0, 27, '#ffe9bd', { anchor: 'middle' })}</g>
  <g transform="translate(0 ${drop})">${parts.join('\n  ')}</g></g></svg>
`;
}

// ---------- the quote ----------
function drawQuote([quote, author], phone) {
  const width = phone ? 380 : 846, size = phone ? 19 : 22, lead = size * 1.55, lines = wrap('display', quote, size, phone ? 332 : 720);
  const top = phone ? 50 : 62, end = top + (lines.length - 1) * lead, height = Math.round(end + (phone ? 66 : 76));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-labelledby="t"><title id="t">${escapeXml(`${quote} ${author}`)}</title>
  <defs><radialGradient id="l" gradientUnits="userSpaceOnUse" cx="${width / 2}" cy="0" r="${width / 2}" gradientTransform="matrix(1 0 0 ${round(height / width * 1.5)} 0 0)"><stop stop-color="#1d6f6d" stop-opacity=".55"/><stop offset="1" stop-color="${BASE}" stop-opacity="0"/></radialGradient><linearGradient id="b"><stop stop-color="${TEAL}" stop-opacity="0"/><stop offset=".5" stop-color="#d6fff4"/><stop offset="1" stop-color="${TEAL}" stop-opacity="0"/></linearGradient><clipPath id="card"><rect width="${width}" height="${height}" rx="14"/></clipPath></defs>
  <g clip-path="url(#card)"><rect width="${width}" height="${height}" fill="${BASE}"/><rect width="${width}" height="${height}" fill="url(#l)"/><rect width="${width}" height="1.5" fill="url(#b)"/>
  ${lines.map((line, i) => put('display', line, size, width / 2, top + i * lead, INK, { anchor: 'middle' })).join('')}${put('bold', author, phone ? 18 : 17, width / 2, end + (phone ? 37 : 40), GOLD, { anchor: 'middle' })}</g></svg>
`;
}

await mkdir(OUT_DIR, { recursive: true });
const quote = QUOTES[Math.floor(Date.now() / 864e5) % QUOTES.length];
for (const phone of [false, true]) {
  const name = phone ? '-phone' : '';
  await writeFile(join(OUT_DIR, `year${name}.svg`), drawStats(phone, true));
  await writeFile(join(OUT_DIR, `year${name}-still.svg`), drawStats(phone, false));
  await writeFile(join(OUT_DIR, `words${name}.svg`), drawQuote(quote, phone));
}
console.log(summary);

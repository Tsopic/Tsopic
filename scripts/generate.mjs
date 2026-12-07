#!/usr/bin/env node
// Generates the animated SVGs used by README.md.
//
//   node scripts/generate.mjs                 # live data, needs GITHUB_TOKEN (or GH_TOKEN)
//   node scripts/generate.mjs --fixture f.json  # a saved GraphQL response, for local work
//
// No dependencies. Node 20+.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const LOGIN = process.env.PROFILE_LOGIN || 'Tsopic';
const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', 'assets');

// Technology marks shown under the intro. Path data and brand colours are vendored in icons.json.
const ICONS = JSON.parse(readFileSync(join(HERE, 'icons.json'), 'utf8')).icons;

// What the typing banner cycles through. Keep each line under 54 characters.
const PHRASES = [
  'Tehtu: accounting software for Estonian companies',
  'Alakonnu Ralli: roadbook rally platform',
  'Home Assistant: battery, solar and spot-price control',
];

// GitHub's own text, border and contribution-green colours for each theme.
// Backgrounds stay transparent so the images sit on the page surface; `bg` is
// only used to check that a colour reads against it.
const THEMES = {
  light: { bg: '#ffffff', fg: '#1f2328', muted: '#59636e', grid: '#d1d9e0', accent: '#1a7f37' },
  dark: { bg: '#0d1117', fg: '#f0f6fc', muted: '#9198a1', grid: '#3d444d', accent: '#3fb950' },
};

const SANS = `-apple-system,BlinkMacSystemFont,'Segoe UI','Noto Sans',Helvetica,Arial,sans-serif`;
const MONO = `ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,'Liberation Mono',monospace`;

const QUERY = `query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { contributionCount date } }
      }
    }
  }
}`;

async function load() {
  const i = process.argv.indexOf('--fixture');
  if (i !== -1) return JSON.parse(readFileSync(process.argv[i + 1], 'utf8'));
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (!token) throw new Error('Set GITHUB_TOKEN, or pass --fixture <file>.');
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'profile-assets' },
    body: JSON.stringify({ query: QUERY, variables: { login: LOGIN } }),
  });
  const body = await res.json();
  if (!res.ok || body.errors) throw new Error(`GitHub API: ${res.status} ${JSON.stringify(body.errors ?? body)}`);
  return body;
}

const fmt = (n) => n.toLocaleString('en-US');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const r1 = (n) => Math.round(n * 10) / 10;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function summarise(body) {
  const cal = body.data.user.contributionsCollection.contributionCalendar;
  const days = cal.weeks.flatMap((w) => w.contributionDays);
  // Only whole weeks go on the chart: a part week would read as a drop.
  const weeks = cal.weeks
    .filter((w) => w.contributionDays.length === 7)
    .map((w) => ({
      start: w.contributionDays[0].date,
      total: w.contributionDays.reduce((s, d) => s + d.contributionCount, 0),
    }));
  let streak = 0;
  let longest = 0;
  for (const d of days) {
    streak = d.contributionCount > 0 ? streak + 1 : 0;
    longest = Math.max(longest, streak);
  }
  return {
    total: cal.totalContributions,
    activeDays: days.filter((d) => d.contributionCount > 0).length,
    dayCount: days.length,
    longest,
    weeks,
    busiest: weeks.reduce((a, b) => (b.total > a.total ? b : a)),
  };
}

function activitySvg(s, t) {
  const W = 720;
  const H = 304;
  const plot = { l: 50, r: 640, t: 100, b: 250 };

  // Weekly totals span two orders of magnitude, so the y axis is logarithmic.
  const values = s.weeks.map((w) => Math.max(w.total, 1));
  const lo = Math.log10(Math.min(...values) / 1.6);
  const hi = Math.log10(Math.max(...values) * 1.5);
  const x = (i) => plot.l + (i / (s.weeks.length - 1)) * (plot.r - plot.l);
  const y = (v) => plot.b - ((Math.log10(v) - lo) / (hi - lo)) * (plot.b - plot.t);

  const pts = values.map((v, i) => [r1(x(i)), r1(y(v))]);
  const line = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px} ${py}`).join('');
  const wash = `${line}L${pts.at(-1)[0]} ${plot.b}L${pts[0][0]} ${plot.b}Z`;

  const grid = [];
  for (let p = Math.ceil(lo); p <= Math.floor(hi); p++) {
    const v = 10 ** p;
    const label = v >= 1000 ? `${v / 1000}k` : String(v);
    grid.push(
      `<line x1="${plot.l}" x2="${plot.r}" y1="${r1(y(v))}" y2="${r1(y(v))}" stroke="${t.grid}" stroke-width="1"/>` +
        `<text x="${plot.l - 8}" y="${r1(y(v) + 5)}" text-anchor="end" class="axis">${label}</text>`,
    );
  }

  const months = [];
  let last = -1;
  s.weeks.forEach((w, i) => {
    const m = Number(w.start.slice(5, 7)) - 1;
    if (m !== last && m % 2 === 0 && i > 0 && i < s.weeks.length - 2) {
      months.push(`<text x="${r1(x(i))}" y="${plot.b + 22}" text-anchor="middle" class="axis">${MONTHS[m]}</text>`);
    }
    last = m;
  });

  const peakI = values.indexOf(Math.max(...values));
  const [peakX, peakY] = pts[peakI];
  const peakAnchor = peakX > plot.r - 60 ? 'end' : 'start';
  const peakDx = peakAnchor === 'end' ? -9 : 9;
  const [endX, endY] = pts.at(-1);

  const TILE_X = [0, 212, 392, 562];
  const tiles = [
    [fmt(s.total), 'contributions in a year'],
    [`${s.activeDays} of ${s.dayCount}`, 'active days'],
    [`${s.longest} days`, 'longest streak'],
    [fmt(s.busiest.total), 'busiest week'],
  ]
    .map(
      ([num, label], i) =>
        `<g class="tile" style="animation-delay:${i * 120}ms" transform="translate(${TILE_X[i]},0)">` +
        `<text x="0" y="32" class="num">${num}</text><text x="0" y="56" class="lab">${label}</text></g>`,
    )
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="t d">
<title id="t">Contribution activity for ${LOGIN}</title>
<desc id="d">${fmt(s.total)} contributions in the last 12 months, active on ${s.activeDays} of ${s.dayCount} days, longest streak ${s.longest} days. Line chart of weekly totals on a logarithmic scale; the busiest week had ${fmt(s.busiest.total)}.</desc>
<style>
text{font-family:${SANS};font-variant-numeric:tabular-nums}
.num{font-size:30px;font-weight:600;fill:${t.fg}}
.lab{font-size:15px;fill:${t.muted}}
.axis{font-size:14px;fill:${t.muted}}
.val{font-size:15px;font-weight:600;fill:${t.fg}}
.tile{animation:rise .6s ease-out backwards}
.line{stroke-dasharray:1;animation:draw 2.4s cubic-bezier(.4,0,.2,1) .3s backwards}
.wash{animation:fade 1s ease-out 2.2s backwards}
.mark{animation:fade .4s ease-out 2.6s backwards}
.pulse{transform-box:fill-box;transform-origin:center;animation:pulse 2.4s ease-out 3s infinite}
@keyframes rise{from{opacity:0;transform:translateY(8px)}}
@keyframes draw{from{stroke-dashoffset:1}}
@keyframes fade{from{opacity:0}}
@keyframes pulse{0%{transform:scale(1);opacity:.5}70%,100%{transform:scale(3.2);opacity:0}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}.pulse{display:none}}
</style>
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${t.accent}" stop-opacity=".22"/><stop offset="1" stop-color="${t.accent}" stop-opacity="0"/></linearGradient></defs>
${tiles}
${grid.join('\n')}
<line x1="${plot.l}" x2="${plot.r}" y1="${plot.b}" y2="${plot.b}" stroke="${t.grid}" stroke-width="1"/>
${months.join('')}
<path class="wash" d="${wash}" fill="url(#g)"/>
<path class="line" d="${line}" pathLength="1" fill="none" stroke="${t.accent}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
<g class="mark">
<circle cx="${peakX}" cy="${peakY}" r="4" fill="${t.accent}"/>
<text x="${peakX + peakDx}" y="${peakY - 5}" text-anchor="${peakAnchor}" class="val">${fmt(s.busiest.total)}</text>
<circle class="pulse" cx="${endX}" cy="${endY}" r="4" fill="${t.accent}"/>
<circle cx="${endX}" cy="${endY}" r="4" fill="${t.accent}"/>
<text x="${endX + 9}" y="${endY + 4}" class="val">${fmt(s.weeks.at(-1).total)}</text>
</g>
<text x="${plot.l}" y="${H - 6}" class="axis">Weekly totals on a log scale. Private repositories included.</text>
</svg>
`;
}

function typingSvg(t) {
  const W = 600;
  const H = 36;
  const CW = 10.2; // advance per character; textLength pins it for every font
  const X0 = 26;
  const TYPE = 0.045;
  const HOLD = 2.4;
  const ERASE = 0.02;
  const GAP = 0.35;

  // One shared timeline: at time `at`, phrase `p` shows `k` characters.
  const frames = [];
  let at = 0;
  PHRASES.forEach((text, p) => {
    for (let k = 0; k <= text.length; k++) frames.push({ at: at + k * TYPE, p, k });
    at += text.length * TYPE + HOLD;
    for (let k = text.length - 1; k >= 0; k--) frames.push({ at: at + (text.length - k) * ERASE, p, k });
    at += text.length * ERASE + GAP;
  });
  const total = at;
  const keyTimes = frames.map((f) => (f.at / total).toFixed(4)).join(';');
  const anim = (attr, values) =>
    `<animate attributeName="${attr}" dur="${total.toFixed(2)}s" repeatCount="indefinite" calcMode="discrete" keyTimes="${keyTimes}" values="${values}"/>`;

  const lines = PHRASES.map((text, p) => {
    const widths = frames.map((f) => (f.p === p ? r1(f.k * CW) : 0)).join(';');
    return (
      `<clipPath id="c${p}"><rect x="${X0}" y="0" width="0" height="${H}">${anim('width', widths)}</rect></clipPath>` +
      `<text x="${X0}" y="24" class="ph" textLength="${r1(text.length * CW)}" lengthAdjust="spacing" clip-path="url(#c${p})">${esc(text)}</text>`
    );
  }).join('\n');
  const cursorX = frames.map((f) => r1(X0 + f.k * CW + 2)).join(';');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="t">
<title id="t">Building: ${esc(PHRASES.join('. '))}.</title>
<style>
text{font-family:${MONO};font-size:17px}
.ph{fill:${t.fg}}
.pr{fill:${t.accent};font-weight:600}
.cur{fill:${t.accent};animation:blink 1s steps(2,jump-none) infinite}
.still{display:none}
@keyframes blink{50%{opacity:0}}
@media (prefers-reduced-motion:reduce){.live{display:none}.still{display:inline}}
</style>
<text x="4" y="24" class="pr">&gt;</text>
<g class="live">
${lines}
<rect class="cur" x="${X0}" y="8" width="9" height="20" rx="1">${anim('x', cursorX)}</rect>
</g>
<text class="ph still" x="${X0}" y="24" textLength="${r1(PHRASES[0].length * CW)}" lengthAdjust="spacing">${esc(PHRASES[0])}</text>
</svg>
`;
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (hex) => {
  const [r, g, b] = rgb(hex).map((c) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
};
const mix = (a, b, k) =>
  '#' + rgb(a).map((c, i) => Math.round(c + (rgb(b)[i] - c) * k).toString(16).padStart(2, '0')).join('');

// The brand colour where it reads on this theme's page. A mark that would
// vanish (Railway's near-black on the dark page) takes the text colour; a
// faint one is nudged toward the text colour until it reaches 3:1.
function iconColour(hex, t) {
  if (contrast(hex, t.bg) < 1.6) return t.fg;
  let colour = hex;
  for (let k = 0.1; contrast(colour, t.bg) < 3 && k <= 1; k += 0.1) colour = mix(hex, t.fg, k);
  return colour;
}

const iconSvg = (icon, t) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" role="img" aria-label="${esc(icon.title)}">` +
  `<title>${esc(icon.title)}</title><path fill="${iconColour(icon.hex, t)}" d="${icon.path}"/></svg>\n`;

const summary = summarise(await load());
mkdirSync(OUT, { recursive: true });

// A token that cannot see private contribution counts would redraw the chart
// from public activity alone. Stop instead of publishing that.
try {
  const before = readFileSync(join(OUT, 'activity-light.svg'), 'utf8').match(/<desc id="d">([\d,]+) contributions/);
  const was = before ? Number(before[1].replace(/,/g, '')) : 0;
  if (was && summary.total < was * 0.5 && !process.argv.includes('--force')) {
    throw new Error(`Total fell from ${fmt(was)} to ${fmt(summary.total)}. The token probably cannot read private counts; pass --force if the drop is real.`);
  }
} catch (err) {
  if (err.code !== 'ENOENT') throw err;
}
for (const [name, theme] of Object.entries(THEMES)) {
  writeFileSync(join(OUT, `activity-${name}.svg`), activitySvg(summary, theme));
  writeFileSync(join(OUT, `typing-${name}.svg`), typingSvg(theme));
  mkdirSync(join(OUT, 'icons'), { recursive: true });
  for (const icon of ICONS) writeFileSync(join(OUT, 'icons', `${icon.slug}-${name}.svg`), iconSvg(icon, theme));
}
console.log(
  `${LOGIN}: ${fmt(summary.total)} contributions, ${summary.activeDays}/${summary.dayCount} active days, ` +
    `longest streak ${summary.longest}, ${summary.weeks.length} whole weeks, busiest ${fmt(summary.busiest.total)} (${summary.busiest.start}).`,
);

// Renders the profile header card (4 SVG variants) from live GitHub data.
import { mkdir, writeFile } from "node:fs/promises";

const USER = "anilsoylu";
const NAME = "Anıl Soylu";
const ROLE = "Senior Full-Stack Engineer";
const LOCATION = "İzmir, Türkiye";
const PITCH =
  "I build web and mobile products in TypeScript, and ship LLM features to production.";
const IGNORED_LANGUAGES = new Set(["HTML", "CSS", "Shell", "Dockerfile", "Makefile"]);
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif';

const THEMES = {
  light: { text: "#1f2328", label: "#59636e", bar: "#0969da" },
  dark: { text: "#f0f6fc", label: "#9198a1", bar: "#58a6ff" },
};

// stats: [x, row] slots follow the order streak, best, week, languages, latest.
const LAYOUTS = {
  desk: {
    width: 846, pitchSize: 28, pitchWrap: 48, chartHeight: 64,
    stats: [[0, 0], [120, 0], [240, 0], [400, 0], [650, 0]],
    headerRows: false,
  },
  phone: {
    width: 420, pitchSize: 22, pitchWrap: 32, chartHeight: 56,
    stats: [[0, 0], [210, 0], [0, 1], [0, 2], [210, 1]],
    headerRows: true,
  },
};

const QUERY = `query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC,
                 orderBy: { field: PUSHED_AT, direction: DESC }) {
      nodes {
        name
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name } }
        }
      }
    }
  }
}`;

async function fetchProfile(token) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "User-Agent": "profile-card" },
    body: JSON.stringify({ query: QUERY, variables: { login: USER } }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) {
    throw new Error(`GitHub GraphQL request failed: ${JSON.stringify(json.errors ?? json.message)}`);
  }
  return json.data.user;
}

function streaks(counts) {
  let best = 0;
  let run = 0;
  for (const count of counts) {
    run = count > 0 ? run + 1 : 0;
    best = Math.max(best, run);
  }
  // Today may still be empty; the streak then ends yesterday.
  let i = counts.length - 1;
  if (counts[i] === 0) i--;
  let current = 0;
  while (i >= 0 && counts[i] > 0) {
    current++;
    i--;
  }
  return { current, best };
}

function topLanguages(repos, limit = 3) {
  const sizes = new Map();
  for (const repo of repos) {
    for (const { size, node } of repo.languages.edges) {
      if (IGNORED_LANGUAGES.has(node.name)) continue;
      sizes.set(node.name, (sizes.get(node.name) ?? 0) + size);
    }
  }
  return [...sizes].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([name]) => name);
}

function buildStats(user) {
  const calendar = user.contributionsCollection.contributionCalendar;
  const days = calendar.weeks.flatMap((week) => week.contributionDays);
  const counts = days.map((day) => day.contributionCount);
  const repos = user.repositories.nodes;
  const { current, best } = streaks(counts);
  return {
    days,
    counts,
    total: calendar.totalContributions.toLocaleString("en-US"),
    current,
    best,
    week: counts.slice(-7).reduce((a, b) => a + b, 0),
    languages: topLanguages(repos),
    latest: repos.find((repo) => repo.name !== USER)?.name ?? "-",
    updated: `Updated ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`,
  };
}

const escapeXml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);

const dayCount = (n) => `${n} day${n === 1 ? "" : "s"}`;

const truncate = (s, max) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

function wrap(text, maxChars) {
  const lines = [""];
  for (const word of text.split(" ")) {
    const last = lines.length - 1;
    if (lines[last] && lines[last].length + 1 + word.length > maxChars) lines.push(word);
    else lines[last] = lines[last] ? `${lines[last]} ${word}` : word;
  }
  return lines;
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

function renderBars(stats, layout, baseline) {
  const { days, counts } = stats;
  const cap = Math.max(1, percentile(counts, 0.95));
  const step = layout.width / days.length;
  const barWidth = (step * 0.62).toFixed(2);
  const bars = days.map((day, i) => {
    const h = day.contributionCount === 0 ? 1.5 : Math.max(3, (Math.min(day.contributionCount, cap) / cap) * layout.chartHeight);
    const cls = day.contributionCount === 0 ? "b z" : "b";
    return `<rect class="${cls}" style="--i:${i}" x="${(i * step).toFixed(2)}" y="${(baseline - h).toFixed(2)}" width="${barWidth}" height="${h.toFixed(2)}"/>`;
  });
  const months = days.flatMap((day, i) => {
    const x = i * step;
    if (!day.date.endsWith("-01") || x > layout.width - 24) return [];
    const name = new Date(`${day.date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
    return `<text class="l s" x="${x.toFixed(1)}" y="${baseline + 20}">${name}</text>`;
  });
  return [...bars, ...months].join("\n");
}

function renderCard(stats, layoutName, themeName) {
  const layout = LAYOUTS[layoutName];
  const { width, headerRows } = layout;
  const theme = THEMES[themeName];
  const text = (cls, x, y, content, anchor) =>
    `<text class="${cls}" x="${x}" y="${y}"${anchor ? ` text-anchor="${anchor}"` : ""}>${escapeXml(content)}</text>`;

  const parts = [];
  let y = 16;
  parts.push(text("t s", 0, y, NAME), text("l s", width, y, LOCATION, "end"));
  if (headerRows) {
    y += 22;
    parts.push(text("l s", 0, y, ROLE));
  } else {
    parts.push(text("l s", width / 2, y, ROLE, "middle"));
  }

  y += 40 + layout.pitchSize;
  const lineHeight = Math.round(layout.pitchSize * 1.3);
  const pitchLines = wrap(PITCH, layout.pitchWrap);
  pitchLines.forEach((line, i) => {
    parts.push(`<text class="t p" x="0" y="${y + i * lineHeight}">${escapeXml(line)}</text>`);
  });
  y += (pitchLines.length - 1) * lineHeight + 52;

  const values = [
    ["Current streak", dayCount(stats.current)],
    ["Best streak", dayCount(stats.best)],
    ["This week", `${stats.week} contributions`],
    ["Languages", stats.languages.join(", ")],
    ["Latest work", truncate(stats.latest, 20)],
  ];
  const rowHeight = 50;
  values.forEach(([label, value], i) => {
    const [x, row] = layout.stats[i];
    parts.push(text("l s", x, y + row * rowHeight, label), text("t v", x, y + row * rowHeight + 22, value));
  });
  const rows = Math.max(...layout.stats.map(([, row]) => row)) + 1;
  y += (rows - 1) * rowHeight + 22 + 52;

  parts.push(
    `<text class="l s" x="0" y="${y}"><tspan class="n">${stats.total}</tspan> contributions in the last year</text>`,
    text("l s", width, y, stats.updated, "end"),
  );
  const baseline = y + 24 + layout.chartHeight;
  parts.push(renderBars(stats, layout, baseline));
  const height = baseline + 28;

  const label = `${NAME}, ${ROLE}, ${LOCATION}. ${PITCH} Current streak ${dayCount(stats.current)}, best streak ${dayCount(stats.best)}, ${stats.week} contributions this week, top languages ${stats.languages.join(", ")}, latest work ${stats.latest}. ${stats.total} contributions in the last year. ${stats.updated}.`;
  const css = `
text{font-family:${FONT}}
.s{font-size:13px}.v{font-size:15px;font-weight:600}.p{font-size:${layout.pitchSize}px;font-weight:600}
.t{fill:${theme.text}}.l{fill:${theme.label}}.n{fill:${theme.bar};font-weight:600}
.b{fill:${theme.bar};transform-box:fill-box;transform-origin:bottom;animation:grow .7s ease-out both;animation-delay:calc(var(--i)*2ms)}
.z{opacity:.35}
@keyframes grow{from{transform:scaleY(0)}}
@media (prefers-reduced-motion:reduce){.b{animation:none}}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 -1 ${width} ${height + 1}" role="img" aria-label="${escapeXml(label)}"><style>${css}</style>
${parts.join("\n")}
</svg>
`;
}

const token = process.env.GH_TOKEN;
if (!token) {
  console.error("GH_TOKEN is not set. Run with: GH_TOKEN=$(gh auth token) node scripts/render-card.mjs");
  process.exit(1);
}

const stats = buildStats(await fetchProfile(token));
await mkdir("card", { recursive: true });
for (const layout of Object.keys(LAYOUTS)) {
  for (const theme of Object.keys(THEMES)) {
    await writeFile(`card/${layout}-${theme}.svg`, renderCard(stats, layout, theme));
  }
}
const { days, counts, ...summary } = stats;
console.log(summary);

import { readFile, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';

const baseUrl = (process.env.SPACE_SYNC_API_URL ?? 'http://localhost:3000/api/v1').replace(/\/$/, '');
const email = process.env.SEED_DEMO_EMAIL ?? 'student@example.test';
const password = process.env.SEED_DEMO_PASSWORD ?? 'SpaceSyncDemo123!';
const iterations = Number(process.env.LOAD_ITERATIONS ?? 15);
const concurrency = Number(process.env.LOAD_CONCURRENCY ?? 3);
const maxP95Ms = Number(process.env.LOAD_MAX_P95_MS ?? 1000);
const baselinePath = process.env.BASELINE_JSON;
const outputPath = process.env.OUTPUT_BASELINE_JSON;

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[index] * 100) / 100;
}

async function timedFetch(path, options = {}) {
  const started = performance.now();
  const response = await fetch(`${baseUrl}${path}`, options);
  const durationMs = performance.now() - started;
  await response.arrayBuffer();
  return { status: response.status, durationMs };
}

const loginRes = await fetch(`${baseUrl}/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email, password }),
});
if (loginRes.status !== 201) {
  throw new Error(`Load test login failed with status ${loginRes.status}`);
}
const loginBody = await loginRes.json();
const headers = { authorization: `Bearer ${loginBody.accessToken}` };

const roomsRes = await fetch(`${baseUrl}/rooms`, { headers });
if (roomsRes.status !== 200) {
  throw new Error(`Initial rooms fetch failed with status ${roomsRes.status}`);
}
const rooms = await roomsRes.json();
if (!Array.isArray(rooms) || rooms.length === 0) {
  throw new Error('Seeded staging environment returned no rooms.');
}
const roomId = rooms[0].id;
const startsAt = new Date(Date.now() + 7 * 86_400_000);
startsAt.setUTCHours(2, 0, 0, 0);
const endsAt = new Date(startsAt.getTime() + 3_600_000);
const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

const endpoints = [
  { name: 'health', path: '/health', auth: false },
  { name: 'rooms_paged', path: '/rooms/paged?page=1&limit=20', auth: true },
  {
    name: 'availability_paged',
    path: `/rooms/availability/paged?startsAt=${encodeURIComponent(startsAt.toISOString())}&endsAt=${encodeURIComponent(endsAt.toISOString())}&page=1&limit=20`,
    auth: true,
  },
  {
    name: 'schedule_week',
    path: `/rooms/${encodeURIComponent(roomId)}/schedule/week?start=${today}`,
    auth: true,
  },
  { name: 'reservations_mine_paged', path: '/reservations/mine/paged?page=1&limit=20', auth: true },
];

const resultsByEndpoint = Object.fromEntries(
  endpoints.map((ep) => [ep.name, { latencies: [], statuses: {} }]),
);
let serverErrors = 0;

for (let round = 0; round < iterations; round++) {
  const batch = [];
  for (let worker = 0; worker < concurrency; worker++) {
    const endpoint = endpoints[(round * concurrency + worker) % endpoints.length];
    batch.push(
      timedFetch(endpoint.path, endpoint.auth ? { headers } : {}).then((res) => {
        const bucket = resultsByEndpoint[endpoint.name];
        bucket.latencies.push(res.durationMs);
        bucket.statuses[res.status] = (bucket.statuses[res.status] ?? 0) + 1;
        if (res.status >= 500) serverErrors += 1;
      }),
    );
  }
  await Promise.all(batch);
}

const summary = {
  recordedAt: new Date().toISOString(),
  baseUrl,
  iterations,
  concurrency,
  serverErrors,
  endpoints: Object.fromEntries(
    Object.entries(resultsByEndpoint).map(([name, data]) => [
      name,
      {
        count: data.latencies.length,
        statuses: data.statuses,
        p50Ms: percentile(data.latencies, 50),
        p95Ms: percentile(data.latencies, 95),
        p99Ms: percentile(data.latencies, 99),
      },
    ]),
  ),
};

console.log(JSON.stringify(summary, null, 2));

if (outputPath) {
  await writeFile(outputPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
}

if (serverErrors > 0) {
  console.error(`Load test failed: observed ${serverErrors} 5xx responses.`);
  process.exit(1);
}

if (baselinePath) {
  const baseline = JSON.parse(await readFile(baselinePath, 'utf8'));
  for (const [name, metrics] of Object.entries(summary.endpoints)) {
    const baseP95 = baseline.endpoints?.[name]?.p95Ms;
    if (baseP95 && metrics.p95Ms > Math.max(baseP95 * 2, baseP95 + 150)) {
      console.error(
        `Latency regression on ${name}: p95=${metrics.p95Ms}ms vs baseline=${baseP95}ms`,
      );
      process.exit(1);
    }
  }
} else {
  for (const [name, metrics] of Object.entries(summary.endpoints)) {
    if (metrics.p95Ms > maxP95Ms) {
      console.error(
        `Latency threshold exceeded on ${name}: p95=${metrics.p95Ms}ms > ${maxP95Ms}ms`,
      );
      process.exit(1);
    }
  }
}

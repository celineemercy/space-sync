import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

// Run before dependency installation so a misconfigured APK fails early.
if (process.env.EAS_BUILD_PLATFORM !== 'android' && !process.argv.includes('--check')) process.exit(0);

function fail(message) { console.error(`Android push configuration: ${message}`); process.exit(1); }
let api;
try { api = new URL(process.env.EXPO_PUBLIC_API_URL ?? ''); }
catch { fail('Set EXPO_PUBLIC_API_URL to your deployed HTTPS API ending in /api/v1.'); }
const placeholders = ['your-api-domain', 'example.com', 'example.org', 'example.net', 'localhost', '127.0.0.1', '10.0.2.2'];
const reserved = ['.example', '.invalid', '.test', '.localhost', '.example.com', '.example.org', '.example.net'];
if (api.protocol !== 'https:' || placeholders.includes(api.hostname) || reserved.some((suffix) => api.hostname.endsWith(suffix)) || api.username || api.password || api.search || api.hash || !api.pathname.replace(/\/$/, '').endsWith('/api/v1')) {
  fail('EXPO_PUBLIC_API_URL must be a real deployed HTTPS API ending in /api/v1, without credentials or placeholder hostnames.');
}
const configPath = process.env.GOOGLE_SERVICES_JSON;
if (!configPath || !existsSync(configPath)) fail('Provide the Firebase Android configuration through the GOOGLE_SERVICES_JSON file environment variable.');
let firebase;
try { firebase = JSON.parse(readFileSync(configPath, 'utf8')); }
catch { fail('GOOGLE_SERVICES_JSON must point to valid Firebase Android JSON.'); }
const root = fileURLToPath(new URL('../', import.meta.url));
const app = JSON.parse(readFileSync(resolve(root, 'app.json'), 'utf8')).expo;
const packageName = app.android?.package;
if (!packageName || !Array.isArray(firebase.client) || !firebase.client.some((client) => client.client_info?.android_client_info?.package_name === packageName)) fail('The Firebase Android package does not match this app.');
if (!firebase.project_info?.project_id || !firebase.project_info?.project_number) fail('Firebase project metadata is missing.');
if (!app.extra?.eas?.projectId) fail('An Expo project ID is required for Expo push tokens.');
console.log(`Android push configuration shape verified: ${packageName}, Firebase project ${firebase.project_info.project_id}. API reachability and phone delivery must be tested separately.`);

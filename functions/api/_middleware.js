// Every /api request must carry the yard key (entered once per device, kept in the app).
let cachedHash = null;

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function onRequest({ request, env, next }) {
  const key = request.headers.get('X-Yard-Key') || '';
  if (!cachedHash) {
    const row = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'yard_key_sha256'`).first();
    cachedHash = row?.value || '';
  }
  if (!key || !cachedHash || (await sha256(key.trim().toLowerCase())) !== cachedHash) {
    return Response.json({ error: 'locked' }, { status: 401 });
  }
  return next();
}

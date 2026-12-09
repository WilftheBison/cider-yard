// POST /api/tank/:id/add — add juice, water, sugar, malic acid, SO2 or cider from another tank
const VOLUME = ['juice', 'water', 'cider'];
const ADDITIVE = { sugar: 'kg', malic: 'kg', so2: 'ppm' };
const bad = (msg, status = 400) => Response.json({ error: msg }, { status });
const r1 = n => Math.round(n * 10) / 10;

async function heldBatches(db, tankId) {
  return (await db.prepare(
    `SELECT id, code, volume_l FROM batch_volumes WHERE tank_id = ? AND volume_l > 0 ORDER BY id`
  ).bind(tankId).all()).results;
}

async function newCode(db, tankId, date) {
  const base = `${tankId}-${(date || '').slice(0, 4) || new Date().getFullYear()}`;
  const codes = new Set((await db.prepare(`SELECT code FROM batches WHERE code = ? OR code LIKE ?`)
    .bind(base, base + '-%').all()).results.map(r => r.code));
  if (!codes.has(base)) return base;
  let n = 2; while (codes.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

export async function onRequestPost({ env, params, request }) {
  const db = env.DB;
  let b; try { b = await request.json(); } catch { return bad('Bad request'); }
  const type = b.type, amount = Number(b.amount), date = b.date || new Date().toISOString().slice(0, 10);
  const note = (b.note || '').trim() || null;
  if (!VOLUME.includes(type) && !ADDITIVE[type]) return bad('Unknown addition');
  if (!(amount > 0)) return bad('Enter an amount greater than zero');

  const tank = await db.prepare(`SELECT * FROM tanks WHERE id = ?`).bind(params.id).first();
  if (!tank) return bad('Tank not found', 404);
  const held = await heldBatches(db, tank.id);
  const current = held.reduce((s, h) => s + h.volume_l, 0);
  const now = `datetime('now')`;

  if (VOLUME.includes(type) && current + amount > tank.capacity_l + 0.01)
    return bad(`${tank.id} only has ${r1(tank.capacity_l - current)} L free`);

  const stmts = [];

  if (type === 'juice' || type === 'water') {
    const label = type === 'juice'
      ? ['Apple juice', b.variety && b.variety.trim(), b.sg && `SG ${b.sg}`].filter(Boolean).join(' · ')
      : 'Water';
    if (!held.length) {
      if (type === 'water') return bad(`${tank.id} is empty — add juice or cider first`);
      const code = await newCode(db, tank.id, date);
      stmts.push(db.prepare(
        `INSERT INTO batches (code, tank_id, created_date, variety, initial_sg, current_sg, ferm_status, notes)
         VALUES (?, ?, ?, ?, ?, ?, 'Active', ?)`
      ).bind(code, tank.id, date, b.variety?.trim() || null, b.sg ? Number(b.sg) : null, b.sg ? Number(b.sg) : null, note));
      stmts.push(db.prepare(
        `INSERT INTO movements (date, batch_id, volume_l, kind, note, created_at)
         VALUES (?, (SELECT id FROM batches WHERE code = ?), ?, 'fill', ?, ${now})`
      ).bind(date, code, amount, label + (note ? ` — ${note}` : '')));
    } else {
      stmts.push(db.prepare(
        `INSERT INTO movements (date, batch_id, volume_l, kind, note, created_at) VALUES (?, ?, ?, ?, ?, ${now})`
      ).bind(date, held[0].id, amount, type, label + (note ? ` — ${note}` : '')));
    }
  }

  else if (ADDITIVE[type]) {
    if (!held.length) return bad(`${tank.id} is empty — nothing to add ${type === 'so2' ? 'SO2' : type} to`);
    let detail = null;
    if (type === 'so2') detail = `≈ ${r1(amount * current / 1000 / 0.576)} g potassium metabisulphite for ${Math.round(current)} L`;
    if (type === 'malic') detail = `≈ ${r1(amount * 1000 / current)} g/L`;
    if (type === 'sugar') detail = `≈ +${Math.round(amount / current * 1000 * 0.385)} SG points`;
    stmts.push(db.prepare(
      `INSERT INTO additions (date, batch_id, kind, amount, unit, detail, note) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(date, held[0].id, type, amount, ADDITIVE[type], detail, note));
  }

  else if (type === 'cider') {
    const src = await db.prepare(`SELECT * FROM tanks WHERE id = ?`).bind(b.source || '').first();
    if (!src) return bad('Choose the tank the cider is coming from');
    if (src.id === tank.id) return bad("Source and destination can't be the same tank");
    const srcHeld = await heldBatches(db, src.id);
    const srcVol = srcHeld.reduce((s, h) => s + h.volume_l, 0);
    if (amount > srcVol + 0.01) return bad(`${src.id} only holds ${r1(srcVol)} L`);

    const code = await newCode(db, tank.id, date);
    const tid = ((await db.prepare(`SELECT MAX(transfer_id) m FROM movements`).first())?.m || 0) + 1;
    const parents = [...srcHeld, ...held];
    const total = amount + current;
    const from = [`${amount} L from ${src.id}`, ...held.map(h => `${r1(h.volume_l)} L already in ${tank.id}`)].join(' + ');
    stmts.push(db.prepare(
      `INSERT INTO batches (code, tank_id, created_date, notes) VALUES (?, ?, ?, ?)`
    ).bind(code, tank.id, date, note ? `${from}. ${note}` : from));
    for (const p of parents)
      stmts.push(db.prepare(`INSERT INTO batch_parents VALUES ((SELECT id FROM batches WHERE code = ?), ?)`).bind(code, p.id));
    // Take from source (oldest batch first)
    let left = amount;
    for (const s of srcHeld) {
      if (left <= 0) break;
      const take = Math.min(left, s.volume_l); left -= take;
      stmts.push(db.prepare(
        `INSERT INTO movements (date, batch_id, volume_l, kind, transfer_id, note, created_at) VALUES (?, ?, ?, 'transfer_out', ?, ?, ${now})`
      ).bind(date, s.id, -take, tid, `To ${tank.id} (${code})`));
    }
    // Whatever was already in the destination becomes part of the new batch
    for (const h of held)
      stmts.push(db.prepare(
        `INSERT INTO movements (date, batch_id, volume_l, kind, transfer_id, note, created_at) VALUES (?, ?, ?, 'transfer_out', ?, ?, ${now})`
      ).bind(date, h.id, -h.volume_l, tid, `Combined into ${code}`));
    stmts.push(db.prepare(
      `INSERT INTO movements (date, batch_id, volume_l, kind, transfer_id, note, created_at)
       VALUES (?, (SELECT id FROM batches WHERE code = ?), ?, 'transfer_in', ?, ?, ${now})`
    ).bind(date, code, total, tid, `From ${src.id}` + (held.length ? ` + existing ${tank.id}` : '')));
  }

  await db.batch(stmts);
  return Response.json({ ok: true });
}

// POST /api/tank/:id/edit — correct a tank's details and what's in it (setting volume logs an adjustment)
const bad = (msg, status = 400) => Response.json({ error: msg }, { status });
const txt = v => (v ?? '').toString().trim() || null;
const num = v => (v === '' || v == null || isNaN(Number(v))) ? null : Number(v);

export async function onRequestPost({ env, params, request }) {
  const db = env.DB;
  let body; try { body = await request.json(); } catch { return bad('Bad request'); }
  const tank = await db.prepare(`SELECT * FROM tanks WHERE id = ?`).bind(params.id).first();
  if (!tank) return bad('Tank not found', 404);
  const today = new Date().toISOString().slice(0, 10);
  const stmts = [];

  const t = body.tank || {};
  stmts.push(db.prepare(`UPDATE tanks SET location = ?, status = ?, last_cleaned = ?, notes = ? WHERE id = ?`)
    .bind(txt(t.location), txt(t.status), txt(t.last_cleaned), txt(t.notes), tank.id));

  const b = body.batch;
  if (b) {
    const code = txt(b.code);
    const vol = num(b.volume_l);
    if (vol == null || vol < 0) return bad('Enter a volume (0 or more)');
    if (vol > tank.capacity_l) return bad(`${tank.id} only holds ${tank.capacity_l} L`);
    const fields = [txt(b.variety), txt(b.ferm_status), txt(b.created_date), txt(b.ferm_start), txt(b.ferm_end),
      num(b.initial_sg), num(b.current_sg), num(b.ph), num(b.acidity_gl), txt(b.notes), txt(b.observations)];

    if (b.id) {
      const cur = await db.prepare(`SELECT * FROM batch_volumes WHERE id = ? AND tank_id = ?`).bind(b.id, tank.id).first();
      if (!cur) return bad('Batch not found in this tank');
      if (!code) return bad('Batch code is required');
      if (code !== cur.code && await db.prepare(`SELECT 1 FROM batches WHERE code = ?`).bind(code).first())
        return bad(`Batch code ${code} is already used`);
      stmts.push(db.prepare(
        `UPDATE batches SET code = ?, variety = ?, ferm_status = ?, created_date = ?, ferm_start = ?, ferm_end = ?,
           initial_sg = ?, current_sg = ?, ph = ?, acidity_gl = ?, notes = ?, observations = ? WHERE id = ?`
      ).bind(code, ...fields, cur.id));
      const diff = Math.round((vol - cur.volume_l) * 100) / 100;
      if (diff !== 0)
        stmts.push(db.prepare(
          `INSERT INTO movements (date, batch_id, volume_l, kind, note, created_at) VALUES (?, ?, ?, 'adjust', ?, datetime('now'))`
        ).bind(today, cur.id, diff, `Volume corrected ${Math.round(cur.volume_l)} → ${Math.round(vol)} L`));
    } else if (vol > 0) {
      if (!code) return bad('Batch code is required');
      if (await db.prepare(`SELECT 1 FROM batches WHERE code = ?`).bind(code).first())
        return bad(`Batch code ${code} is already used`);
      stmts.push(db.prepare(
        `INSERT INTO batches (code, tank_id, variety, ferm_status, created_date, ferm_start, ferm_end,
           initial_sg, current_sg, ph, acidity_gl, notes, observations) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(code, tank.id, ...fields));
      stmts.push(db.prepare(
        `INSERT INTO movements (date, batch_id, volume_l, kind, note, created_at)
         VALUES (?, (SELECT id FROM batches WHERE code = ?), ?, 'adjust', 'Contents set by hand', datetime('now'))`
      ).bind(txt(b.created_date) || today, code, vol));
    }
  }
  await db.batch(stmts);
  return Response.json({ ok: true });
}

// GET /api/tank/:id — full history for one tank
export async function onRequestGet({ env, params }) {
  const id = params.id;
  const tank = await env.DB.prepare(`SELECT * FROM tanks WHERE id = ?`).bind(id).first();
  if (!tank) return Response.json({ error: 'Tank not found' }, { status: 404 });

  const batches = await env.DB.prepare(
    `SELECT * FROM batch_volumes WHERE tank_id = ? ORDER BY created_date DESC, id DESC`
  ).bind(id).all();

  const ids = batches.results.map(b => b.id);
  let movements = [], parents = [], additions = [];
  if (ids.length) {
    const ph = ids.map(() => '?').join(',');
    movements = (await env.DB.prepare(
      `SELECT * FROM movements WHERE batch_id IN (${ph}) ORDER BY date DESC, id DESC`
    ).bind(...ids).all()).results;
    additions = (await env.DB.prepare(
      `SELECT * FROM additions WHERE batch_id IN (${ph}) ORDER BY date DESC, id DESC`
    ).bind(...ids).all()).results;
    parents = (await env.DB.prepare(
      `SELECT bp.child_id, p.code, p.tank_id FROM batch_parents bp
         JOIN batches p ON p.id = bp.parent_id WHERE bp.child_id IN (${ph})`
    ).bind(...ids).all()).results;
  }
  return Response.json({ tank, batches: batches.results, movements, parents, additions },
    { headers: { 'Cache-Control': 'no-store' } });
}

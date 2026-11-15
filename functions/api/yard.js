// GET /api/yard — every tank with its batches currently holding liquid
export async function onRequestGet({ env }) {
  const tanks = await env.DB.prepare(
    `SELECT * FROM tanks ORDER BY sort_order`
  ).all();
  const batches = await env.DB.prepare(
    `SELECT id, code, tank_id, created_date, variety, ferm_status, ferm_start, ferm_end,
            initial_sg, current_sg, ph, acidity_gl, notes, volume_l
       FROM batch_volumes
      WHERE volume_l > 0
      ORDER BY created_date`
  ).all();

  const byTank = {};
  for (const b of batches.results) (byTank[b.tank_id] ??= []).push(b);

  const yard = tanks.results.map(t => {
    const held = byTank[t.id] || [];
    return { ...t, volume_l: held.reduce((s, b) => s + b.volume_l, 0), batches: held };
  });
  return Response.json(yard, { headers: { 'Cache-Control': 'no-store' } });
}

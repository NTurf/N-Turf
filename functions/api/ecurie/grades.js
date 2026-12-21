import { json, initDb, noDb } from '../../_auth.js';
import { preparer } from '../../_pmu.js';
import { prepEcurie, classements, GRADES } from '../../_ecurie.js';

// Turf Manager (21/12/2026) : le grade de chaque écurie et de chaque pseudo, pour colorer les noms (public, gardé 15 minutes)
export async function onRequestGet({ env }) {
  if (!env.DB) return noDb();
  await initDb(env.DB); await preparer(env.DB); await prepEcurie(env.DB);
  let grades = {};
  try { grades = (await classements(env.DB)).grades || {}; } catch (e) {}
  return new Response(JSON.stringify({ grades, liste: GRADES }), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300' } });
}

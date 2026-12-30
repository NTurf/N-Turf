// Image du coup de cœur de Bruno Turfiste dans TA-GA-DADA : fabriquée par le
// site à partir de la banque de fonds du personnage et des choix du jour.
import { imageBrunoTurfiste } from '../_bruno_turfiste.js';

export async function onRequestGet({ env, request }) {
  const url = new URL(request.url);
  const jour = url.searchParams.get('d') || '';
  const index = +url.searchParams.get('i');
  const svg = /^\d{4}-\d{2}-\d{2}$/.test(jour) && Number.isInteger(index)
    ? await imageBrunoTurfiste(jour, index, env.DB) : null;
  if (!svg) return new Response('Image introuvable.', { status: 404 });
  return new Response(svg, {
    headers: {
      'content-type': 'image/svg+xml; charset=utf-8',
      'cache-control': 'public, max-age=86400',
    },
  });
}

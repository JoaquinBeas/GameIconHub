'use strict';

const STORE_SEARCH = 'https://store.steampowered.com/api/storesearch/';

/**
 * Busca juegos en la tienda de Steam usando su endpoint JSON público
 * (el mismo que usa el buscador de la web). Sin scraping ni claves.
 */
async function searchGames(term, { fetchImpl = fetch, lang = 'es' } = {}) {
  const q = String(term ?? '').trim();
  if (q.length < 2) return [];

  const url = new URL(STORE_SEARCH);
  url.searchParams.set('term', q.slice(0, 100));
  url.searchParams.set('l', lang === 'en' ? 'english' : 'spanish');
  url.searchParams.set('cc', lang === 'en' ? 'US' : 'ES');

  const res = await fetchImpl(url.toString(), { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Steam search HTTP ${res.status}`);
  const data = await res.json();

  return (data.items || [])
    .filter((it) => it && it.type === 'app' && Number.isInteger(it.id))
    .map((it) => ({
      appid: String(it.id),
      name: String(it.name || ''),
      capsule: typeof it.tiny_image === 'string' ? it.tiny_image : null,
    }));
}

/**
 * Extrae un appid si el usuario pega un número o un enlace de Steam/SteamDB.
 * Sirve para juegos retirados de la tienda, que no salen en la búsqueda por nombre.
 */
function parseAppRef(term) {
  const q = String(term ?? '').trim();
  if (/^\d{1,10}$/.test(q)) return q;
  const m = q.match(/(?:steampowered\.com|steamcommunity\.com|steamdb\.info)\/app\/(\d{1,10})/i);
  return m ? m[1] : null;
}

module.exports = { searchGames, parseAppRef };

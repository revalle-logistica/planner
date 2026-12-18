// ===== Planner Revalle · "planner-rota": rota semanal (01.02.78.03 + janelas) para a tela Minha rota =====
// Só leitura. Aceita o link do vendedor (k) ou a sessão de um usuário ativo (token).
// Link: vê só a unidade e o setor do link. Usuário: vê tudo.
import { createClient } from 'npm:@supabase/supabase-js@2';
function chave_() {
  const k = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'); if (k) return k;
  const s = Deno.env.get('SUPABASE_SECRET_KEYS') || ''; try { const j = JSON.parse(s); return typeof j === 'string' ? j : (j.default || Object.values(j)[0]); } catch (e) { return s; }
}
const SB = createClient(Deno.env.get('SUPABASE_URL')!, chave_(), { auth: { persistSession: false } });
const BUCKET = 'planner-dados';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { ...CORS, 'Content-Type': 'application/json' } });

async function ler(nome: string) {
  const { data, error } = await SB.storage.from(BUCKET).download(nome);
  if (error || !data) throw new Error('not_found: ' + nome);
  return JSON.parse(await data.text());
}
async function quem(b: { k?: string; token?: string }) {
  if (b.k) {
    const { data } = await SB.from('planner_links').select('unb,setor,ativo').eq('token', String(b.k)).maybeSingle();
    if (!data || data.ativo !== 'sim') throw new Error('Link inválido ou desativado. Peça um novo link ao seu GV.');
    return { unb: String(data.unb), setor: String(data.setor) };
  }
  const t = String(b.token || ''); if (!t) throw new Error('auth');
  const { data: s } = await SB.from('planner_sessoes').select('email,expira').eq('token', t).maybeSingle();
  if (!s || s.expira < new Date().toISOString()) throw new Error('auth');
  const { data: u } = await SB.from('planner_usuarios').select('status,perfil').eq('email', s.email).maybeSingle();
  if (!u || u.status !== 'ativo' || !['admin', 'logistica', 'gerente', 'gv', 'sns', 'leitura'].includes(u.perfil)) throw new Error('auth');
  return null; // usuário: vê tudo
}

// ---- sinergia de janela (mesma regra do Janelas BEES: 3 km, 5 PDVs; ou o dia que domina a região)
const RAIO = 3, MIN = 5;
function km(a: number[], b: number[]) { const R = 6371, t = (x: number) => x * Math.PI / 180; const dl = t(b[0] - a[0]), dn = t(b[1] - a[1]); const h = Math.sin(dl / 2) ** 2 + Math.cos(t(a[0])) * Math.cos(t(b[0])) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
const xy = (v: unknown): number[] | null => { if (Array.isArray(v) && v[0] != null && v[1] != null) return [+v[0], +v[1]]; const o = v as { lat?: number; lon?: number; lng?: number }; if (o && o.lat != null && (o.lon ?? o.lng) != null) return [+o.lat, +(o.lon ?? o.lng)!]; return null; };
function okDia(n: number[], d: number, prop: number[]) { if (n[d] >= MIN) return true; for (let i = 0; i < 7; i++) if (i !== d && !prop.includes(i) && n[i] > n[d]) return false; return true; }
// coordenada a partir de um link do Google Maps (inclusive o curto maps.app.goo.gl, que é seguido aqui)
function coordDoTexto(t: string): number[] | null {
  t = decodeURIComponent(t);
  const pads = [/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /@(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+)\s*,\s*\+?(-?\d+\.\d+)/, /(-?\d{1,2}\.\d{3,})\s*,\s*\+?(-?\d{1,3}\.\d{3,})/];
  for (const r of pads) { const m = t.match(r); if (m) return [+m[1], +m[2]]; }
  return null;
}
async function coordDoLink(url: string): Promise<number[] | null> {
  let c = coordDoTexto(url); if (c) return c;
  if (!/^https:\/\/(maps\.app\.goo\.gl|goo\.gl|www\.google\.[a-z.]+\/maps|maps\.google\.[a-z.]+)\//.test(url)) throw new Error('Link não é do Google Maps');
  const r = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0' } });
  c = coordDoTexto(r.url); if (c) return c;
  const html = (await r.text()).slice(0, 400000);
  return coordDoTexto(html.match(/https:\/\/www\.google\.[a-z.]+\/maps[^"'\s]*/)?.[0] || '') || coordDoTexto(html);
}
async function sinergia(b: { cod?: string; lat?: number; lon?: number; url?: string }, unb: string) {
  if (b.url && (b.lat == null || b.lon == null)) { const c = await coordDoLink(String(b.url).trim()); if (!c) throw new Error('Não achei a coordenada nesse link. Abra o ponto no Google Maps e copie o link de novo.'); b.lat = c[0]; b.lon = c[1]; }
  const base = await ler('janelas/base/' + unb + '.json'), C = await ler('rel/coord/' + unb + '.json');
  const cod = String(b.cod || '').replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  let c: number[] | null = null, d = '';
  if (b.lat != null && b.lon != null) c = [+b.lat, +b.lon];
  if (cod) { if (!c) c = xy(C[cod]); d = (base.clientes[cod] || {}).d || ''; }
  if (!c || !isFinite(c[0]) || !isFinite(c[1])) throw new Error(cod ? 'Cliente ' + cod + ' sem coordenada no relatório de clientes' : 'Informe o código do cliente ou a coordenada');
  const n = [0, 0, 0, 0, 0, 0, 0]; let viz = 0;
  for (const k in base.clientes) { if (k === cod) continue; const p = xy(C[k]); if (!p || km(c, p) > RAIO) continue; viz++; [...String(base.clientes[k].d || '')].forEach((x, i) => { if (x === '1') n[i]++; }); }
  const prop = [...d].map((x, i) => x === '1' ? i : -1).filter(i => i >= 0);
  const ok = n.map((_, i) => okDia(n, i, prop));
  let maior = -1; for (let i = 0; i < 6; i++) if (n[i] > 0 && (maior < 0 || n[i] > n[maior])) maior = i;
  // dia de visita (01.02.78.03 da Central) ou informado na consulta
  let vis = String((b as { vis?: string }).vis || '');
  if (!vis.includes('1') && cod) { try { const R = await ler('rel/010278/' + unb + '.json'); const a = (R.clientes || []).find((x: string[]) => String(x[0]) === cod); if (a && a[3]) vis = String(a[3]); } catch (e) { /* sem relatório */ } }
  // melhor dia: o primeiro com sinergia depois da visita (domingo não conta); sem visita, o de mais clientes perto
  let sug = -1, gap = 9;
  for (let x = 0; x < 7; x++) { if (vis[x] !== '1') continue; for (let g = 1; g < 7; g++) { const i = (x + g) % 7; if (i === 6) continue; if (n[i] >= MIN || (n[i] > 0 && ok[i])) { if (g < gap) { gap = g; sug = i; } break; } } }
  if (sug < 0) { for (let i = 0; i < 6; i++) if (n[i] >= MIN && (sug < 0 || n[i] > n[sug])) sug = i; if (sug < 0) sug = maior; }
  return { cod, unb, d, n, ok, sug, maior, vis, viz, coord: c, raio: RAIO, min: MIN, base: base.atualizado || '' };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: true, app: 'planner-rota' });
  try {
    const b = JSON.parse(await req.text() || '{}');
    if (b.action === 'sinergia') { const l = await quem(b); const unb = l ? l.unb : String(b.unb || ''); if (!/^\d+$/.test(unb)) throw new Error('Unidade não informada'); return json({ ok: true, r: await sinergia(b, unb) }); }
    const nome = String(b.name || '');
    if (!/^rota\/sem\/(index|\d{4}-\d{2}-\d{2})\.json$/.test(nome)) throw new Error('Sem permissão para este arquivo');
    const l = await quem(b);
    const o = await ler(nome);
    if (l) {
      if (nome === 'rota/sem/index.json') o.semanas = (o.semanas || []).filter((s: { unidades?: string[] }) => (s.unidades || []).includes(l.unb));
      else { const x = (o.u || {})[l.unb] || { c: [] }; o.u = { [l.unb]: { c: (x.c || []).filter((r: unknown[]) => String(r[1]) === l.setor) } }; }
    }
    return json({ ok: true, content: JSON.stringify(o) });
  } catch (e) { return json({ ok: false, error: String((e as Error)?.message || e) }); }
});

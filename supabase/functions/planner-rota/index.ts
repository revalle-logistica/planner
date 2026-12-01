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
  if (!u || u.status !== 'ativo' || !['admin', 'logistica', 'gerente', 'gv', 'sns'].includes(u.perfil)) throw new Error('auth');
  return null; // usuário: vê tudo
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: true, app: 'planner-rota' });
  try {
    const b = JSON.parse(await req.text() || '{}');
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

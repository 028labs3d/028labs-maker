// Teste de fumaça da interface: serve public/ com os cabeçalhos do _headers (CSP real) e simula
// APENAS a API do Supabase (não testa o Supabase em si — isso é coberto por tests/db).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // Playwright já instalado no ambiente (ou: npm i -D playwright)

const root = path.resolve('public');
const csp = fs.readFileSync(path.join(root, '_headers'), 'utf8').match(/Content-Security-Policy: (.*)/)[1].replace(/https:\/\/\*\.supabase\.co/, 'https://*.supabase.co http://127.0.0.1:*');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const f = path.join(root, u.pathname === '/' ? 'index.html' : u.pathname);
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'content-security-policy': csp });
  fs.createReadStream(f).pipe(res);
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}`;

const UID = '11111111-1111-1111-1111-111111111111';
const db = {
  profiles: [{ id: UID, email: 'maker@teste.dev', display_name: 'Maker', plan: 'pro', is_beta: true, is_admin: true, status: 'active', onboarded: false, plan_expires_at: null }],
  user_settings: [{ config: {} }],
  materials: [{ id: 'm1', nome: 'PLA Preto', tipo: 'PLA', marca: '', peso_rolo: 1000, preco_rolo: 120 }],
  printers: [{ id: 'p1', nome: 'A1', potencia: 95, valor_aquisicao: 3500, vida_util: 8000, manutencao_mensal: 50, horas_mes: 180 }],
  calculations: [],
};
const rpc = {
  admin_stats: { usuarios: 1, beta: 1, pro: 1, suspensos: 0, feedbacks: 0, calculos: 0, config: { invite_only: true, max_users: 50 } },
  admin_list_users: [{ id: UID, email: 'maker@teste.dev', plan: 'pro', is_beta: true, is_admin: true, status: 'active', created_at: '2026-12-01T00:00:00Z', calculos: 0 }],
  admin_list_invites: [], admin_list_feedback: [{ id: 'f', email: '<b>x@y</b>', kind: 'problema', message: '<img src=x onerror=alert(1)>', page: 'calc', created_at: '2026-12-01T00:00:00Z' }],
};
const posts = [], patches = [];
async function supabaseMock(route) {
  const req = route.request(), u = new URL(req.url()), [, , , table] = u.pathname.split('/');
  const single = (req.headers()['accept'] || '').includes('vnd.pgrst.object');
  const json = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
  if (u.pathname.startsWith('/rest/v1/rpc/')) return json(rpc[u.pathname.split('/').pop()] ?? null);
  if (req.method() === 'GET') { const rows = db[table] || []; return json(single ? rows[0] : rows); }
  if (req.method() === 'POST') {
    const rows = [].concat(JSON.parse(req.postData())).map(b => ({ id: table[0] + posts.length + Math.random().toString(36).slice(2, 6), created_at: new Date().toISOString(), ...b }));
    rows.forEach(row => { posts.push({ table, row }); db[table].unshift(row); });
    return json(single ? rows[0] : rows, 201);
  }
  if (req.method() === 'PATCH') {
    const b = JSON.parse(req.postData()); patches.push({ table, row: b });
    const id = u.searchParams.get('id')?.replace(/^eq\./, ''), i = Math.max(0, (db[table] || []).findIndex(r => r.id === id));
    if (db[table]?.[i]) db[table][i] = { ...db[table][i], ...b };
    return json(single ? db[table][i] : []);
  }
  return json({});
}

const browser = await chromium.launch();
const falhas = [];
const check = (cond, msg) => { if (!cond) falhas.push(msg); console.log((cond ? 'ok  ' : 'FAIL') + ' ' + msg); };

for (const vp of [{ width: 1280, height: 900, nome: 'desktop' }, { width: 390, height: 844, nome: 'celular' }]) {
  const ctx = await browser.newContext({ viewport: vp, colorScheme: process.env.ESQUEMA || 'light', permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  const erros = [];
  page.on('console', m => { if (m.type() === 'error') erros.push(m.text()); });
  page.on('pageerror', e => erros.push(e.message));
  page.on('dialog', d => { erros.push('dialog inesperado: ' + d.message()); d.dismiss(); });
  await page.route('https://test.supabase.co/**', supabaseMock);
  await page.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL='https://test.supabase.co'; export const SUPABASE_ANON_KEY='anon-test';" }));

  // Landing + demo
  await page.goto(base + '/');
  check((await page.textContent('#demo-out')).includes('R$'), `[${vp.nome}] landing: demonstração calcula preço`);
  await page.fill('#d-peso', '200');
  check((await page.textContent('#demo-out')).includes('R$'), `[${vp.nome}] landing: demo reage à edição`);
  const largura = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  check(largura, `[${vp.nome}] landing sem rolagem horizontal`);

  for (const p of ['privacidade.html', 'termos.html', 'auth.html', 'auth.html?modo=cadastro', 'auth.html?modo=recuperar']) {
    await page.goto(base + '/' + p);
    check(await page.locator('main h1, form:not(.hidden) h2').first().isVisible(), `[${vp.nome}] ${p} renderiza`);
  }
  await page.goto(base + '/auth.html?convite=ABC123');
  check(await page.isVisible('#f-cadastro') && await page.inputValue('#c-convite') === 'ABC123', `[${vp.nome}] link de convite abre o cadastro já preenchido`);
  await page.click('[data-toggle-senha=c-senha]');
  check(await page.getAttribute('#c-senha', 'type') === 'text', `[${vp.nome}] botão mostrar senha`);
  // Sem sessão: painel redireciona para login
  await page.goto(base + '/app.html');
  await page.waitForURL(/auth\.html/);
  check(true, `[${vp.nome}] painel sem sessão redireciona para login`);

  // Com sessão simulada
  await page.evaluate(uid => localStorage.setItem('sb-test-auth-token', JSON.stringify({ access_token: 'x', refresh_token: 'y', token_type: 'bearer',
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: uid, email: 'maker@teste.dev', aud: 'authenticated' } })), UID);
  await page.goto(base + '/app.html#/visao');
  await page.waitForSelector('text=Primeiros passos');
  check(true, `[${vp.nome}] visão geral com tutorial inicial`);
  for (const r of ['calc', 'historico', 'materiais', 'impressoras', 'config', 'conta', 'feedback', 'admin']) {
    await page.goto(base + '/app.html#/' + r);
    await page.waitForTimeout(150);
    check(await page.locator('.main-head h1').first().isVisible(), `[${vp.nome}] tela ${r} renderiza`);
  }
  check(await page.locator('img[src=x]').count() === 0 && (await page.textContent('#view')).includes('<img src=x'), `[${vp.nome}] admin escapa HTML de feedback (XSS)`);

  // Calculadora: preenche, confere resultado igual ao motor e salva
  await page.goto(base + '/app.html#/calc');
  await page.click('[data-action=novo]');
  const postsAntes = posts.length;
  await page.click('[data-action=salvar-calc]');
  const errosTxt = await page.textContent('#calc-result [role=alert]');
  check(/nome/.test(errosTxt) && /filamento/.test(errosTxt) && /tempo/.test(errosTxt) && posts.length === postsAntes, `[${vp.nome}] salvar vazio mostra a lista de erros e não grava`);
  await page.fill('#c-nome', 'Vaso teste');
  await page.fill('#c-qtd', '4');
  await page.fill('[name^=peso-]', '120');
  await page.fill('#c-h', '5'); await page.fill('#c-m', '30');
  await page.fill('#c-mo', '10');
  const res = (await page.textContent('#calc-result')).replace(/\u00a0/g, ' ');
  check(res.includes('R$ 34,20') && res.includes('R$ 17,90'), `[${vp.nome}] calculadora: custo R$ 34,20 e R$ 17,90/peça (mesmo resultado do motor original)`);
  await page.click('[data-action=salvar-calc]');
  const aviso = await page.waitForSelector('.toast'); const avisoTxt = await aviso.textContent();
  check(avisoTxt === 'Orçamento salvo.', `[${vp.nome}] calculadora: aviso "${avisoTxt}"`);
  const salvo = posts.filter(p => p.table === 'calculations').pop();
  check(salvo && salvo.row.preco === 71.6 && salvo.row.custo_total === 34.2 && salvo.row.input.nome === 'Vaso teste', `[${vp.nome}] calculadora: salva preço, custo e entrada`);
  await page.fill('#c-desc', '40');
  const n = posts.length;
  await page.click('[data-action=salvar-calc]');
  await page.waitForTimeout(400); // dá tempo de um salvamento indevido chegar à API
  const lista = page.locator('#calc-result [role=alert]');
  check(await lista.count() === 1 && (await lista.textContent()).includes('piso') && posts.length === n, `[${vp.nome}] trava do piso impede salvar com desconto excessivo`);
  await page.fill('#c-desc', '');
  check(await lista.count() === 0, `[${vp.nome}] erro some quando corrigido`);
  await page.fill('#c-nome', 'Rascunho em andamento');
  await page.reload(); await page.waitForSelector('#c-nome');
  check(await page.inputValue('#c-nome') === 'Rascunho em andamento', `[${vp.nome}] rascunho sobrevive a recarregar a página`);
  // Pedido: status Aprovado trava o preço; Destravar volta a Orçamento
  await page.fill('#c-nome', 'Vaso teste'); await page.fill('#c-cli', 'Ana Cliente');
  await page.selectOption('#c-status', 'Aprovado');
  await page.click('[data-action=salvar-calc]'); await page.waitForTimeout(300);
  const trav = patches.filter(p => p.table === 'calculations').pop();
  check(trav && trav.row.input.precoTravado?.total === 71.6 && trav.row.input.status === 'Aprovado' && trav.row.input.cliente === 'Ana Cliente', `[${vp.nome}] aprovar trava o preço em R$ 71,60 e salva cliente/status`);
  await page.fill('#c-mo', '60');
  const resT = (await page.textContent('#calc-result')).replace(/\u00a0/g, ' ');
  check(resT.includes('Preço travado em R$ 71,60'), `[${vp.nome}] preço travado não muda quando o custo sobe`);
  await page.fill('#c-mo', '10');
  // WhatsApp e PDF
  await page.click('#calc-result [data-action=whats]'); await page.waitForTimeout(200);
  const zap = await page.evaluate(() => navigator.clipboard.readText());
  check(zap.startsWith('*ORÇAMENTO') && zap.includes('Vaso teste') && zap.replace(/\u00a0/g, ' ').includes('R$ 71,60') && /nº [A-Z0-9]{6}/.test(zap), `[${vp.nome}] WhatsApp: texto com código, produto e valor travado`);
  await page.evaluate(() => { window.print = () => { window.__impresso = true; }; });
  await page.click('#calc-result [data-action=pdf]');
  check(await page.evaluate(() => window.__impresso) && (await page.textContent('#print-area')).includes('Ana Cliente'), `[${vp.nome}] PDF: monta o documento com o cliente e abre a impressão`);
  await page.click('[data-action=destravar]');
  check(await page.inputValue('#c-status') === 'Orçamento' && !(await page.textContent('#calc-result')).includes('Preço travado'), `[${vp.nome}] destravar volta o status para Orçamento`);
  await page.selectOption('#c-status', 'Aprovado'); await page.click('[data-action=salvar-calc]'); await page.waitForTimeout(300);
  // Histórico: busca, filtro e duplicar
  await page.goto(base + '/app.html#/historico');
  check((await page.textContent('#hist-tabela')).includes('Vaso teste') && (await page.textContent('#hist-tabela')).includes('🔒'), `[${vp.nome}] histórico mostra o orçamento salvo com o cadeado`);
  await page.fill('#h-busca', 'ana cli');
  check((await page.textContent('#hist-tabela')).includes('Vaso teste'), `[${vp.nome}] histórico: busca por cliente`);
  await page.fill('#h-busca', 'zzz-nada');
  check((await page.textContent('#hist-tabela')).includes('Nenhum orçamento bate'), `[${vp.nome}] histórico: busca sem resultado avisa`);
  await page.fill('#h-busca', '');
  await page.selectOption('#h-status', 'Entregue');
  check(!(await page.textContent('#hist-tabela')).includes('Vaso teste'), `[${vp.nome}] histórico: filtro de status`);
  await page.selectOption('#h-status', '');
  await page.click('#hist-tabela [data-action=duplicar]'); await page.waitForSelector('#c-nome');
  check(await page.inputValue('#c-nome') === 'Vaso teste' && await page.inputValue('#c-status') === 'Orçamento' && (await page.textContent('.main-head h1')) === 'Novo orçamento', `[${vp.nome}] duplicar abre cópia como novo orçamento`);
  await page.goto(base + '/app.html#/historico');
  const largApp = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  check(largApp, `[${vp.nome}] painel sem rolagem horizontal da página`);
  await page.goto(base + '/app.html#/calc');
  await page.screenshot({ path: `tests/e2e/shot-${vp.nome}.png`, fullPage: false });

  check(erros.length === 0, `[${vp.nome}] sem erros de console/CSP${erros.length ? ': ' + erros.join(' | ') : ''}`);
  await ctx.close();
}
{ // Conta nova, vazia: botão "Começar com exemplos"
  db.materials = []; db.printers = []; db.user_settings = [{ config: {} }];
  const ctx = await browser.newContext(); const page = await ctx.newPage(); const erros = [];
  page.on('pageerror', e => erros.push(e.message));
  await page.route('https://test.supabase.co/**', supabaseMock);
  await page.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL='https://test.supabase.co'; export const SUPABASE_ANON_KEY='anon-test';" }));
  await page.goto(base + '/auth.html');
  await page.evaluate(uid => localStorage.setItem('sb-test-auth-token', JSON.stringify({ access_token: 'x', refresh_token: 'y', token_type: 'bearer',
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: uid, email: 'maker@teste.dev', aud: 'authenticated' } })), UID);
  await page.goto(base + '/app.html#/calc');
  await page.click('[data-action=exemplos]');
  await page.waitForSelector('text=Exemplos criados');
  const novos = posts.filter(p => p.row.nome && p.row.nome.includes('(exemplo)')).map(p => p.table);
  check(novos.filter(t => t === 'materials').length === 2 && novos.includes('printers'), 'conta vazia: exemplos criam 2 filamentos e 1 impressora');
  check((await page.inputValue('#c-imp')) !== '' && (await page.inputValue('select[name^=mat-]')) !== '', 'conta vazia: calculadora já usa os exemplos');
  check(erros.length === 0, 'conta vazia: sem erros de JS' + (erros.length ? ': ' + erros.join(' | ') : ''));
  await ctx.close();
}
await browser.close(); server.close();
if (falhas.length) { console.error(`\n${falhas.length} falha(s)`); process.exit(1); }
console.log('\nTODOS OS TESTES DE INTERFACE PASSARAM');

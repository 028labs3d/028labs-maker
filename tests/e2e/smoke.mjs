// Teste de fumaça da interface: serve public/ com os cabeçalhos do _headers (CSP real) e simula
// APENAS a API do Supabase (não testa o Supabase em si — isso é coberto por tests/db).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // Playwright já instalado no ambiente (ou: npm i -D playwright)
// Custos e margens usa seções recolhíveis: abre todas antes de interagir (o app lembra as abertas)
const abrirCfg = async page => { await page.waitForSelector('details.sec-cfg', { state: 'attached' }); await page.evaluate(() => document.querySelectorAll('details.sec-cfg').forEach(d => { d.open = true; })); await page.waitForTimeout(50); };

const root = path.resolve('public');
const csp = fs.readFileSync(path.join(root, '_headers'), 'utf8').match(/Content-Security-Policy: (.*)/)[1].replace(/https:\/\/\*\.supabase\.co/, 'https://*.supabase.co http://127.0.0.1:*');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let f = path.join(root, u.pathname === '/' ? 'index.html' : u.pathname);
  if (!fs.existsSync(f) && fs.existsSync(f + '.html')) f += '.html'; // como o Cloudflare: /auth/callback → auth/callback.html
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'content-security-policy': csp });
  fs.createReadStream(f).pipe(res);
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}`;

const UID = '11111111-1111-1111-1111-111111111111';
const db = {
  profiles: [{ id: UID, email: 'maker@teste.dev', display_name: 'Maker', plan: 'pro', is_beta: true, is_admin: true, status: 'active', onboarded: false, plan_expires_at: null }],
  user_settings: [{ config: {} }],
  materials: [{ id: 'm1', user_id: UID, nome: 'PLA Preto', tipo: 'PLA', marca: '', peso_rolo: 1000, preco_rolo: 120 }],
  printers: [{ id: 'p1', nome: 'A1', potencia: 95, valor_aquisicao: 3500, vida_util: 8000, manutencao_mensal: 50, horas_mes: 180 }],
  calculations: [],
  feedback: [{ kind: 'sugestao', message: 'Mensagem antiga minha', created_at: '2026-12-01T00:00:00Z' }],
};
const rpc = {
  admin_stats: { usuarios: 1, beta: 1, pro: 1, suspensos: 0, feedbacks: 0, calculos: 0, config: { invite_only: true, max_users: 50 } },
  admin_list_users: [{ id: UID, email: 'maker@teste.dev', plan: 'pro', is_beta: true, is_admin: true, status: 'active', created_at: '2026-12-01T00:00:00Z', calculos: 0 }],
  admin_list_invites: [], admin_list_feedback: [{ id: 'f', email: '<b>x@y</b>', kind: 'problema', message: '<img src=x onerror=alert(1)>', page: 'calc', created_at: '2026-12-01T00:00:00Z' }],
};
const posts = [], patches = [];
const deletes = []; let falharPost = null;
async function supabaseMock(route) {
  const req = route.request(), u = new URL(req.url()), [, , , table] = u.pathname.split('/');
  const single = (req.headers()['accept'] || '').includes('vnd.pgrst.object');
  const json = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
  if (u.pathname.startsWith('/rest/v1/rpc/')) return json(rpc[u.pathname.split('/').pop()] ?? null);
  if (req.method() === 'GET') { const rows = db[table] || []; return json(single ? rows[0] : rows); }
  if (req.method() === 'DELETE') {
    const ids = (u.searchParams.get('id') || '').replace(/^in\.\(|\)$/g, '').replace(/^eq\./, '').split(',');
    deletes.push({ table, ids }); db[table] = (db[table] || []).filter(r => !ids.includes(r.id));
    return json([]);
  }
  if (req.method() === 'POST' && falharPost === table) return json({ code: '23514', message: 'falha simulada' }, 400);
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
  const minT = (await page.textContent('#det-preco')).replace(/\u00a0/g, ' ');
  check(/Negocie entre R\$ [\d,.]+ e R\$ [\d,.]+ por peça/.test(minT), `[${vp.nome}] preço mínimo mostra a faixa de negociação`);
  // WhatsApp e PDF
  await page.fill('#c-prazo', '3 dias úteis'); await page.waitForTimeout(150);
  await page.click('#calc-result [data-action=whats]'); await page.waitForTimeout(200);
  const zap = await page.evaluate(() => navigator.clipboard.readText());
  check(/^Orçamento\nNº: [A-Z0-9]{6}\n\nItens:\n• \d+× Vaso teste — R\$ /.test(zap) && !/[*_]/.test(zap) && /\nTotal: R\$ /.test(zap) && zap.includes('Vaso teste') && zap.replace(/\u00a0/g, ' ').includes('R$ 71,60') && /Nº: [A-Z0-9]{6}/.test(zap), `[${vp.nome}] WhatsApp: texto com código, produto e valor travado`);
  await page.evaluate(() => { window.print = () => { window.__impresso = true; }; });
  await page.click('#calc-result [data-action=pdf]');
  check(await page.evaluate(() => window.__impresso) && (await page.textContent('#print-area')).includes('Ana Cliente') && (await page.textContent('#print-area')).includes('Prazo de entrega: 3 dias úteis') && zap.includes('\nPrazo: 3 dias úteis\n'), `[${vp.nome}] PDF: monta o documento com o cliente e abre a impressão`);
  check(await page.locator('#calc-result .aj-trava [data-action=destravar]').count() === 1 && await page.locator('#calc-result input[type=range]').count() === 0, `[${vp.nome}] aprovado: no lugar da barra aparece a trava com botão para destravar`);
  await page.click('#calc-result .aj-trava [data-action=destravar]');
  check(await page.locator('#calc-result input[type=range]').count() === 1, `[${vp.nome}] destravado: a barra de ajuste volta`);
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
  await page.click('#hist-tabela .menu-acoes > summary >> nth=0');
  check(await page.isVisible('#hist-tabela .menu [data-action=rm-calc].perigo') && (await page.locator('#hist-tabela tbody tr').first().locator('td.acoes > .btn').count()) === 2, 'Histórico: Vender e Abrir visíveis; PDF, Duplicar e Excluir (vermelho) no menu ⋮');
  await page.click('#hist-tabela .menu [data-action=duplicar] >> nth=0'); await page.waitForSelector('#c-nome');
  check(await page.inputValue('#c-nome') === 'Vaso teste' && await page.inputValue('#c-status') === 'Orçamento' && (await page.textContent('.main-head h1')) === 'Novo orçamento', `[${vp.nome}] duplicar abre cópia como novo orçamento`);
  await page.goto(base + '/app.html#/historico');
  // Vendas lançadas uma a uma: a quantidade do lote vira estoque
  await page.locator('#hist-tabela tr', { hasText: 'Vaso teste' }).first().locator('[data-action=vender]').click(); await page.waitForSelector('#form-venda');
  const qMax = +(await page.getAttribute('#v-qtd', 'max'));
  await page.fill('#v-qtd', String(qMax + 1)); await page.fill('#v-valor', '30'); await page.click('#form-venda [type=submit]');
  await page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('Só restam'));
  await page.fill('#v-qtd', '1'); await page.fill('#v-valor', '30'); await page.fill('#v-extra', '2'); await page.click('#form-venda [type=submit]');
  await page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('Venda lançada'));
  const pv = patches.filter(p => p.table === 'calculations').pop()?.row.input;
  check(pv?.vendas?.length === 1 && pv.vendas[0].qtd === 1 && pv.vendas[0].valor === 30 && pv.vendas[0].extra === 2 && typeof pv.vendas[0].lucro === 'number' && pv.status === 'Aprovado' && pv.cliente === 'Ana Cliente', `[${vp.nome}] venda lançada com quantidade, valor, custos e lucro; o orçamento continua com cliente e status`);
  check((await page.textContent('#form-venda')).includes(`vendidas 1 · em estoque ${qMax - 1}`) || qMax === 1, `[${vp.nome}] lote mostra vendidas e estoque`);
  await page.goto(base + '/app.html#/');
  // no celular o orçamento aprovado do teste anterior também conta (pedido inteiro, sem vendas lançadas)
  check((await page.textContent('main')).replace(/\u00a0/g, ' ').includes(vp.nome === 'celular' ? `2 vendas, ${1 + qMax} peças` : '1 venda, 1 peça'), `[${vp.nome}] painel conta a venda lançada`);
  await page.goto(base + '/app.html#/historico'); await page.locator('#hist-tabela tr', { hasText: 'Vaso teste' }).first().locator('[data-action=vender]').click();
  await page.evaluate(() => { window._cf = window.confirm; window.confirm = () => true; }); await page.click('[data-action=rm-venda]');
  await page.waitForFunction(() => document.querySelector('.toast')?.textContent.includes('Venda excluída'));
  check(patches.filter(p => p.table === 'calculations').pop()?.row.input.vendas.length === 0, `[${vp.nome}] excluir venda lançada`);
  await page.evaluate(() => { window.confirm = window._cf; }); await page.click('[data-action=fechar-venda]');
  if (vp.nome === 'celular') check(await page.locator('#hist-tabela td[data-label=Produto]').count() > 0 && !(await page.locator('#hist-tabela thead').isVisible()), '[celular] histórico em cartões (cada célula com o nome da coluna)');
  const largApp = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  check(largApp, `[${vp.nome}] painel sem rolagem horizontal da página`);
  await page.goto(base + '/app.html#/calc');
  check(await page.locator('.calc-bar').isVisible() === (vp.nome === 'celular'), `[${vp.nome}] barra fixa de preço ${vp.nome === 'celular' ? 'aparece' : 'fica oculta'}`);
  await page.screenshot({ path: `tests/e2e/shot-${vp.nome}.png`, fullPage: false });

  check(erros.length === 0, `[${vp.nome}] sem erros de console/CSP${erros.length ? ': ' + erros.join(' | ') : ''}`);
  await ctx.close();
}
{ // Recursos P2: tema, cores por canal, dias, fornadas, kits, composição, faixas, convite, não salvo, sem internet
  db.materials.push({ id: 'm2', nome: 'Azul', tipo: 'PETG', marca: 'Voolt', peso_rolo: 1000, preco_rolo: 110 });
  rpc.admin_list_invites = [{ code: 'ABC123', uses_left: 1, grants_beta: true, note: '', created_at: '2026-12-01T00:00:00Z' }];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage(); const erros = [];
  page.on('pageerror', e => erros.push(e.message));
  page.on('console', m => { if (m.type() === 'error') erros.push(m.text()); });
  await page.route('https://test.supabase.co/**', supabaseMock);
  await page.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL='https://test.supabase.co'; export const SUPABASE_ANON_KEY='anon-test';" }));
  await page.goto(base + '/auth.html?expirou=1');
  check((await page.textContent('#msg')).includes('sessão expirou'), 'P2: login avisa sessão expirada');
  await page.evaluate(uid => localStorage.setItem('sb-test-auth-token', JSON.stringify({ access_token: 'x', refresh_token: 'y', token_type: 'bearer',
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: uid, email: 'maker@teste.dev', aud: 'authenticated' } })), UID);
  const tema = () => page.evaluate(() => document.documentElement.dataset.theme);
  await page.goto(base + '/app.html#/conta'); await page.waitForSelector('#view [data-theme-toggle]');
  const t0 = await tema(); await page.click('#view [data-theme-toggle]'); const t1 = await tema();
  await page.reload(); await page.waitForSelector('#view [data-theme-toggle]'); const t2 = await tema();
  check(t0 === 'light' && t1 === 'dark' && t2 === 'dark', `P2: botão de tema alterna e lembra a escolha (${t0}→${t1}→${t2})`);
  await page.click('#view [data-theme-toggle]');
  // calculadora
  await page.goto(base + '/app.html#/calc'); await page.click('[data-action=novo]');
  check(await page.locator('select[name^=mat-] optgroup[label=PETG]').count() === 1, 'P2: filamentos agrupados por tipo');
  await page.fill('#c-nome', 'P2'); await page.fill('[name^=peso-]', '120'); await page.fill('#c-h', '24'); await page.fill('#c-mo', '10');
  await page.waitForTimeout(100);
  check((await page.textContent('#mat-total')).replace(/\u00a0/g, ' ') === 'Total: 120,00 g' && await page.locator('.line-item .unid').first().textContent() === 'g', 'Material: unidade g no campo e total somado no cabeçalho');
  check(await page.isVisible('#c-cli') && await page.isVisible('#c-data') && await page.getAttribute('#c-obs', 'rows') === '1', 'Pedido: cliente e data sempre visíveis, observações compactas');
  const eq = (await page.textContent('.compo-eq')).replace(/\u00a0/g, ' ').match(/R\$ [\d.]+,\d\d/g).map(x => parseFloat(x.replace(/[R$ .]/g, '').replace(',', '.')));
  check(Math.abs(eq[0] + eq[1] + eq[2] - eq[3]) < 0.02, `Composição: produção + taxas + lucro = preço (${eq.join(' / ')})`);
  const com24h = await page.textContent('#calc-result');
  await page.fill('#c-h', ''); await page.fill('#c-d', '1');
  check(await page.textContent('#calc-result') === com24h, 'P2: 1 dia dá o mesmo resultado que 24 horas');
  const fundo = sel => page.$eval(sel, e => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color].join(' '));
  const canal = async id => { const l = () => page.locator(`#det-preco [data-action=deck][data-canal="${id}"]`); if (!(await l().count())) { await page.click('.canal-tile[data-canal^=canal-mercadolivre]'); await page.waitForTimeout(150); } await l().first().click(); await page.waitForTimeout(150); };
  const acc = sel => page.$eval(sel, e => getComputedStyle(e).getPropertyValue('--acc') + ' ' + getComputedStyle(e).getPropertyValue('--acc2'));
  check(await acc('.canal-tile[data-canal=direta]') === '#833ab4 #e1306c' && await acc('.canal-tile[data-canal=canal-shopee]') === '#ee4d2d #ff7337', 'Canais nas cores oficiais em degradê (Instagram roxo→rosa, Shopee laranja)');
  await canal('canal-mercadolivre');
  check(await page.getAttribute('.resumo-card', 'data-canal') === 'canal-mercadolivre' && await page.locator('.resumo-card.entra').count() === 1 && await page.getAttribute('.canal-tile[data-canal=canal-mercadolivre]', 'aria-pressed') === 'true', 'Canais: clicar no quadro troca o cartão de preço (com animação) e marca o escolhido');
  const azul = await page.$eval('body', e => getComputedStyle(e).getPropertyValue('--blue').trim());
  check(await acc('.canal-tile[data-canal^=canal-mercadolivre]') === '#ffe600 #3483fa' && (await acc('.resumo-card')).replace(/\s/g, '') === azul + azul && (await page.textContent('.simulando')).includes('Mercado Livre'), 'Mercado Livre: cor da marca só no ícone; cartão no azul primário e "Simulando: Mercado Livre"');
  const tileML = await page.textContent('.canal-tile[data-canal^=canal-mercadolivre]');
  check(/Clássico R\$ [\d,.]+ · Premium R\$/.test(tileML.replace(/\u00a0/g, ' ')), 'Mercado Livre: quadro rotula Clássico e Premium');
  await canal('direta');
  await page.fill('#c-qtd', '1'); await page.fill('#c-kits', '3');
  check(!(await page.textContent('#calc-result')).includes('Preço de vitrine do kit') && !(await page.textContent('.canal-tile[data-canal=direta]')).includes('/kit'), 'Kit: pedido de 1 peça não mostra preço de kit');
  await page.fill('#c-qtd', '6'); await page.fill('#c-kits', '1');
  { const rot = await page.textContent('.resumo-rot'), dest = (await page.textContent('.resumo-preco')).replace(/\u00a0/g, ' '), lbl = (await page.textContent('.ajuste label')).replace(/\u00a0/g, ' ');
    check(rot.trim() === 'Preço de vitrine por peça' && /pedido de 6 peças: R\$/.test(dest) && lbl.includes('por peça') && !lbl.includes('kit'), 'Sem kit (kit de 1): destaque e barra por peça'); }
  { const aj = page.locator('#c-ajuste'), vals = (await aj.getAttribute('data-vals')).split(' '), alvo = vals[vals.length - 1];
    await aj.evaluate((el, i) => { el.value = String(i); el.dispatchEvent(new Event('input', { bubbles: true })); }, vals.length - 1);
    const dest = (await page.textContent('.resumo-preco')).replace(/\u00a0/g, ' ');
    check(dest.startsWith('R$ ' + (+alvo).toFixed(2).replace('.', ',')) && dest.includes('pedido de 6 peças'), `Sem kit: ao arrastar a barra o destaque mostra o preço da peça (${dest.slice(0, 40)})`);
    await aj.evaluate(el => el.dispatchEvent(new Event('change', { bubbles: true }))); await page.waitForTimeout(200);
    if (await page.locator('[data-action=aj-reset]').count()) { await page.click('[data-action=aj-reset]'); await page.waitForTimeout(200); } }
  await page.fill('#c-kits', '3'); await page.fill('#c-kit', '4');
  const resK = await page.textContent('#calc-result');
  check(resK.includes('(kit de 4)') && resK.includes('kit de 3:'), 'P2: kits no marketplace e nas redes sociais');
  { const rot = await page.textContent('.resumo-rot'), tile = (await page.textContent('.canal-tile[data-canal=direta]')).replace(/\u00a0/g, ' ');
    check(rot.includes('Preço de vitrine do kit (3 peças)') && /R\$ [\d,.]+ \/kit de 3/.test(tile), 'Kit na venda direta: destaque e quadro mostram o preço do kit'); }
  { const aj = page.locator('#c-ajuste'), vals = (await aj.getAttribute('data-vals')).split(' ');
    await aj.evaluate((el, i) => { el.value = String(i); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, vals.length - 1); await page.waitForTimeout(300);
    const destaque = (await page.textContent('.resumo-preco')).replace(/\u00a0/g, ' '), lbl = (await page.textContent('.ajuste label')).replace(/\u00a0/g, ' ');
    const kitMax = 'R$ ' + (+vals[vals.length - 1]).toFixed(2).replace('.', ',');
    check(await aj.getAttribute('data-div') === '3' && lbl.includes('Preço atual do kit (3 peças)') && destaque.startsWith(kitMax), `Kit: a barra ajusta o preço do kit (${kitMax})`);
    await page.click('[data-action=aj-reset]'); await page.waitForTimeout(200); }
  await page.fill('#c-mo', '12');
  const res12 = (await page.textContent('#det-preco')).replace(/\u00a0/g, ' ');
  check(res12.includes('Lucro no bolso') && res12.includes('Ver detalhes do cálculo') && res12.includes('Total de taxas e despesas') && res12.includes('Para decidir') && res12.includes('Prejuízo só abaixo de') && /Preço (saudável|apertado|arriscado)/.test(res12) && /Preço calculado: R\$ [\d,.]+/.test(res12), 'Resumo do preço sempre visível: vitrine, calculado, taxas e leituras para decidir');
  await page.click('#det-preco .pill:has(input[value=minima])'); await page.waitForTimeout(100);
  check(await page.isChecked('input[name=categoriaVenda][value=minima]') && (await page.textContent('.simulando')).includes('negociação'), 'Venda direta: seletor troca para o preço de negociação no mesmo cartão');
  await page.click('#det-preco .pill:has(input[value=social])'); await page.waitForTimeout(100);
  await page.check('[name=usaLote]'); await page.waitForSelector('#c-cap');
  await page.fill('#c-qtd', '25'); await page.fill('#c-cap', '10');
  const resF = await page.textContent('#calc-result');
  check(resF.includes('Fornada 1') && resF.includes('Fornada 3 (parcial'), 'P2: fornadas sob demanda (2 cheias + 1 parcial)');
  await page.check('[name=completarFornada]');
  check((await page.textContent('#calc-result')).includes('Produção real de 30 peças'), 'P2: completar a fornada mostra o excedente');
  let dialogo = '';
  page.once('dialog', d => { dialogo = d.message(); d.dismiss(); });
  await page.click('.main-head [data-action=novo]'); await page.waitForTimeout(150);
  check(dialogo.includes('não salvas') && await page.inputValue('#c-nome') === 'P2', 'P2: avisa alterações não salvas antes de trocar de orçamento');
  // configurações: soma, faixas e cor do canal
  await page.goto(base + '/app.html#/config'); await abrirCfg(page);
  check((await page.textContent('#view')).includes('Soma atual'), 'P2: configurações mostram a soma dos percentuais');
  await page.click('[data-action=editar-canal][data-id=canal-mercadolivre]');
  for (let i = 0; i < 5; i++) await page.fill(`[name=com-${i}]`, '10');
  await page.fill('[name=cor]', '#00a650');
  await page.click('#form-faixas [type=submit]'); await page.waitForTimeout(300);
  const ml = patches.filter(p => p.table === 'user_settings').pop()?.row.config.canais.find(c => c.id === 'canal-mercadolivre');
  check(ml && ml.faixas.every(f => f.comissao === 0.1) && ml.faixas.length === 5 && ml.faixas[0].taxaPct === 0.5 && ml.cor === '#00a650', 'P2: editor de faixas salva comissão e cor do canal');
  // dicas "?" com balão, dados do negócio, PDF e WhatsApp de orçamento
  const dica = page.locator('label[for=n-prazo] .hint');
  check(await dica.locator('.q').textContent() === '?' && (await dica.locator('.tip').textContent()).includes('dias úteis'), 'Dicas: texto vira "?" com balão');
  await dica.hover(); await page.waitForTimeout(200);
  check(await dica.locator('.tip').evaluate(e => getComputedStyle(e).opacity) === '1', 'Dicas: balão aparece ao passar o mouse');
  await page.fill('#n-neg', 'Loja Teste 3D'); await page.fill('#n-telefone', '(27) 99999-0000');
  await page.fill('#n-prazo', '5 dias úteis'); await page.fill('#n-pagamento', 'Pix'); await page.fill('#n-validade', '10');
  await page.click('[data-form=negocio] [type=submit]'); await page.waitForTimeout(300);
  const neg = patches.filter(p => p.table === 'user_settings').pop()?.row.config;
  check(neg?.negocio === 'Loja Teste 3D' && neg?.orc?.prazo === '5 dias úteis' && neg?.orc?.validade === '10', 'Orçamento: dados do negócio são salvos');
  await page.goto(base + '/app.html#/historico'); await page.waitForSelector('[data-action=whats][data-id]', { state: 'attached' });
  check(/\d+ orçamentos? · valor R\$/.test((await page.textContent('.hist-resumo')).replace(/\u00a0/g, ' ')), 'Histórico: resumo dos itens filtrados');
  await page.click('.menu-acoes > summary >> nth=0'); await page.click('.menu [data-action=whats][data-id] >> nth=0'); await page.waitForTimeout(200);
  const zap2 = await page.evaluate(() => navigator.clipboard.readText());
  check(zap2.startsWith('Loja Teste 3D — Orçamento') && zap2.includes("Prazo: 3 dias úteis") && zap2.includes('Pagamento: Pix'), 'Orçamento: WhatsApp com nome do negócio, prazo e pagamento');
  await page.evaluate(() => { window.print = () => {}; });
  await page.click('.menu-acoes > summary >> nth=0'); await page.click('.menu [data-action=pdf][data-id] >> nth=0');
  const pdfT = await page.textContent('#print-area');
  check(pdfT.includes('Loja Teste 3D') && pdfT.includes('(27) 99999-0000') && pdfT.includes('10 dias') && await page.locator('#print-area .pdf-tab tbody tr').count() === 1, 'Orçamento: PDF com nome, contato, tabela e validade');
  await page.goto(base + '/app.html#/config'); await abrirCfg(page);
  await page.click('[data-action=editar-canal][data-id=canal-mercadolivre-premium]');
  await page.fill('#f-fretea', '79'); await page.fill('#f-fretev', '19.9');
  await page.click('#form-faixas [type=submit]'); await page.waitForTimeout(300);
  const prem = patches.filter(p => p.table === 'user_settings').pop()?.row.config.canais.find(c => c.id === 'canal-mercadolivre-premium');
  check(prem?.freteVendedor === 19.9 && prem?.freteAPartir === 79 && prem?.comissao === 0.17, 'ML: envio padrão do canal é salvo no Premium');
  // admin: copiar link de convite
  await page.goto(base + '/app.html#/admin'); await page.click('[data-action=copiar-convite]'); await page.waitForTimeout(200);
  { const tAdm = await page.textContent('#view'), nUsers = await page.locator('tr[data-user]').count(), nInv = await page.locator('[data-action=copiar-convite]').count();
    const kpi = async l => +(await page.locator('.stat', { hasText: l }).first().locator('.v').textContent());
    check(await kpi('usuários') === nUsers && await kpi('convites com uso') === nInv && (tAdm.includes('Sem expiração') || !(await page.locator('input[name=expires]').evaluateAll(xs => xs.some(x => !x.value)))), 'Admin: KPIs batem com as tabelas e "Sem expiração" quando Pro até está vazio'); }
  await page.goto(base + '/app.html#/impressoras'); await page.waitForTimeout(150);
  check(/R\$ [\d,.]+\/h/.test((await page.textContent('#view')).replace(/\u00a0/g, ' ')), 'Impressoras: custo por hora ao lado do nome');
  await page.goto(base + '/app.html#/conta'); await page.waitForTimeout(150);
  check(await page.locator('.zona-perigo form[data-form=excluir]').count() === 1 && (await page.textContent('#view')).includes('Somados'), 'Conta: importar explica somados × substituídas; excluir conta isolado na zona de perigo');
  await page.goto(base + '/app.html#/config'); await page.waitForTimeout(150);
  check(await page.locator('details.sec-cfg').count() === 4 && await page.locator('details.sec-cfg[open]').count() >= 1, 'Custos e margens: seções recolhíveis (Negócio, Margens e impostos, Canais, Embalagens)');
  check(await page.evaluate(() => navigator.clipboard.readText()) === base + '/auth?convite=ABC123', 'P2: admin copia o link de convite');
  // sem internet
  await ctx.setOffline(true); await page.waitForTimeout(100);
  const off = await page.isVisible('#net-banner');
  await ctx.setOffline(false); await page.waitForTimeout(100);
  check(off && !(await page.isVisible('#net-banner')), 'P2: aviso fixo de sem internet aparece e some');
  // P3: seletor de marketplace no cartão, seções recolhíveis, compras, impressora padrão, feedback, backup
  await page.goto(base + '/app.html#/calc');
  const anuncio = async () => +(await page.getAttribute('.resumo-card', 'data-anuncio'));
  check(await page.locator('.canal-tile[data-canal^=canal-]').count() === 3, 'Canais: quadros Shopee, Mercado Livre (um só) e TikTok Shop');
  // Mercado Livre Clássico × Premium: taxas próprias, envio pago pelo vendedor e comparação
  await canal('canal-mercadolivre');
  const precoCl = await anuncio();
  check((await page.textContent('.resumo-card')).includes('10,0%'), 'ML: Clássico usa a comissão própria (editada para 10% no teste P2)');
  await canal('canal-mercadolivre-premium');
  check(await page.locator('.resumo-card .seg [data-canal=canal-mercadolivre-premium][aria-pressed=true]').count() === 1 && (await page.textContent('.resumo-card')).includes('17,0%') && await anuncio() !== precoCl && await page.inputValue('#c-nome') === 'P2', 'ML: Premium recalcula com a comissão própria sem perder os dados');
  const comp = page.locator('table.comp-ml tbody tr');
  const lucroDe = async nome => { const t = await comp.filter({ hasText: nome }).locator('td').nth(6).textContent(); return parseFloat(t.replace(/[^0-9,-]/g, '').replace(',', '.')); };
  check(await comp.count() === 4 && await lucroDe('Clássico') > await lucroDe('Premium') && await page.locator('table.comp-ml tr.melhor').count() === 1, 'Verificador: os 4 marketplaces no mesmo preço, Clássico lucra mais que Premium');
  // controle deslizante (marketplace): arrastar ao máximo dobra o preço por anúncio e mostra "voltar ao sugerido"
  const sl = page.locator('#c-ajuste');
  const [mn, mx, v0] = await Promise.all(['min', 'max', 'value'].map(k => sl.getAttribute(k)).map(async x => parseFloat(await x)));
  const vals = (await sl.getAttribute('data-vals')).split(' ').map(Number);
  check(mn === 0 && mx === vals.length - 1 && vals.filter(v => Math.abs(v * 100 % 100 - 90) > 0.5).length <= 1, `Ajuste de preço: ${vals.length} paradas, todas em vitrine (,90) além do sugerido`);
  const precoAntes = await page.textContent('.resumo-preco');
  await sl.evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, String(mx));
  await page.waitForTimeout(150);
  check(await page.locator('[data-action=aj-reset]').count() === 1 && (await page.textContent('.resumo-preco')) !== precoAntes, 'Ajuste de preço: no máximo o preço sobe e aparece "voltar ao sugerido"');
  await page.locator('#c-ajuste').evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }, String(mn));
  await page.waitForTimeout(150);
  check(await page.locator('.decidir-box .veredito.warn, .decidir-box .veredito.err').count() === 1 && await page.locator('.decidir li.v-warn, .decidir li.v-err').count() >= 1, 'Para decidir: no preço mínimo o veredito sai de "saudável" (âmbar/vermelho)');
  check(await page.locator('.decidir-box .veredito.err').count() === 1 && (await page.textContent('.decidir-box')).includes('abaixo do piso'), 'Ajuste de preço: a barra desce até 10% abaixo do piso e o Para decidir avisa em vermelho');
  await page.click('[data-action=aj-reset]'); await page.waitForTimeout(120);
  check(await page.locator('[data-action=aj-reset]').count() === 0 && parseFloat(await page.locator('#c-ajuste').getAttribute('value')) === v0, 'Ajuste de preço: voltar ao sugerido restaura o preço');
  const lucros = async () => Promise.all((await comp.all()).map(async tr => parseFloat((await tr.locator('td').nth(6).textContent()).replace(/[^0-9,-]/g, '').replace(',', '.'))));
  const l0 = await lucros();
  check(l0.every((v, i) => !i || l0[i - 1] >= v) && (await comp.first().getAttribute('class')) === 'melhor', 'Verificador: ordenado por lucro (maior primeiro) por padrão');
  await page.click('[data-action=comp-ord][data-col=lucro]'); await page.waitForTimeout(80);
  const l1 = await lucros();
  await page.click('[data-action=comp-ord][data-col=canal]'); await page.waitForTimeout(80);
  const nomes = await comp.locator('td:first-child').allTextContents();
  check(l1.every((v, i) => !i || l1[i - 1] <= v) && nomes[0].includes('Mercado Livre') && await page.getAttribute('th.ord.on', 'aria-sort') === 'ascending', 'Verificador: clicar no título ordena e inverte a coluna');
  await page.click('[data-action=comp-ord][data-col=lucro]'); await page.waitForTimeout(80);
  await page.fill('#c-teste', '84.90'); await page.waitForTimeout(100);
  const ver = (await page.textContent('#comp-tab')).replace(/\u00a0/g, ' ');
  check(ver.includes('Preço testado: R$ 84,90') && ver.includes('Degraus de faixa') && ver.includes('Shopee: vendendo a R$ 79,99') && await page.evaluate(() => document.activeElement?.id) === 'c-teste', 'Verificador: preço testado sem perder o foco e alerta de degrau da Shopee');
  await page.fill('#c-teste', ''); await page.waitForTimeout(100);
  const moAntes = await page.inputValue('#c-mo');
  await page.fill('#c-mo', '300'); await page.fill('#c-fretev', '22'); await page.waitForTimeout(150);
  const det = (await page.textContent('#det-preco')).replace(/\u00a0/g, ' ');
  const precoAnuncio = await anuncio();
  check(precoAnuncio >= 79 && det.includes('Envio pago por você') && !det.includes('Tarifa fixa'), 'ML: envio informado no orçamento entra no cálculo (anúncio acima de R$ 79)');
  check(det.includes('Total de taxas e despesas') && det.includes('Comissão Mercado Livre Premium'), 'ML: detalhamento mostra comissão do canal e custo total da operação');
  await page.fill('#c-fretev', ''); await page.fill('#c-mo', moAntes);
  await canal('canal-shopee');
  check((await page.textContent('.resumo-card')).includes('20,0%'), 'P3: trocar o marketplace no cartão recalcula as taxas');
  // Auditoria matemática: kit sem fração, perfil CPF da Shopee, envio por pedido, margens inválidas
  const txt = async sel => (await page.textContent(sel)).replace(/\u00a0/g, ' ');
  await canal('canal-shopee');
  const qAntes = await page.inputValue('#c-qtd'), kAntes = await page.inputValue('#c-kit');
  await page.fill('#c-qtd', '6'); await page.fill('#c-kit', '5'); await page.waitForTimeout(150);
  check((await txt('#calc-result')).includes('= 2 anúncios, o último com 1 peça'), 'Auditoria: 6 peças em kits de 5 = 2 anúncios inteiros (sem 1,2)');
  const postsKit = posts.length;
  await page.click('#calc-result .row [data-action=salvar-calc]'); await page.waitForTimeout(200);
  check(posts.length === postsKit && (await txt('#calc-result')).includes('não fecha kits de 5'), 'Auditoria: kit incompleto no marketplace bloqueia o salvamento com mensagem clara');
  await page.fill('#c-qtd', '10'); await page.waitForTimeout(150);
  check(!(await txt('#calc-result')).includes('não fecha kits'), 'Auditoria: quantidade múltipla do kit libera');
  const precoCnpj = await anuncio();
  await page.goto(base + '/app.html#/config'); await abrirCfg(page);
  await page.fill('#p-percMargemMinimaMarketplace', '30'); await page.fill('#p-percMargemMarketplace', '25');
  await page.click('form[data-form=params] [type=submit]');
  check(await page.waitForFunction(() => [...document.querySelectorAll('.toast')].some(t => t.textContent.includes('Marketplace: a margem mínima')), null, { timeout: 3000 }).then(() => true, () => false), 'Auditoria: margem mínima do marketplace acima da desejada é bloqueada');
  await page.fill('#p-percMargemMinimaMarketplace', '20');
  await page.selectOption('#p-perfil', 'cpf450'); await page.click('form[data-form=params] [type=submit]'); await page.waitForTimeout(300);
  check(patches.filter(p => p.table === 'user_settings').pop()?.row.config.perfilShopee === 'cpf450', 'Auditoria: perfil de vendedor da Shopee é salvo');
  await page.goto(base + '/app.html#/calc'); await page.waitForTimeout(150);
  check(await anuncio() !== precoCnpj && (await txt('.resumo-card')).match(/\+ R\$ (7,50|19,00|23,00|29,00)/), 'Auditoria: CPF acima de 450 pedidos soma R$ 3 por item na Shopee');
  await page.goto(base + '/app.html#/config'); await abrirCfg(page); await page.selectOption('#p-perfil', 'cnpj'); await page.click('form[data-form=params] [type=submit]'); await page.waitForTimeout(300);
  await page.click('[data-action=editar-canal][data-id=canal-shopee]');
  await page.fill('#f-fretev', '10'); await page.selectOption('#f-freteu', 'pedido');
  await page.click('#form-faixas [type=submit]'); await page.waitForTimeout(300);
  await page.goto(base + '/app.html#/calc'); await page.waitForTimeout(150);
  const detP = await txt('#det-preco');
  check(await anuncio() !== precoCnpj && detP.includes('Envio pago por você (por pedido)') && detP.includes('R$ 10,00') && detP.includes('Valor líquido após taxas'), 'Auditoria: envio por pedido entra uma vez, separado da tarifa');
  await page.goto(base + '/app.html#/config'); await abrirCfg(page); await page.click('[data-action=editar-canal][data-id=canal-shopee]');
  await page.fill('#f-fretev', ''); await page.selectOption('#f-freteu', 'anuncio'); await page.click('#form-faixas [type=submit]'); await page.waitForTimeout(300);
  await page.goto(base + '/app.html#/calc'); await page.waitForTimeout(150);
  await page.fill('#c-qtd', qAntes); await page.fill('#c-kit', kAntes);
  await canal('direta');
  await page.click('details[data-sec=venda] > summary'); await page.waitForTimeout(50);
  await page.reload(); await page.waitForSelector('#calc-form');
  check(!(await page.$eval('details[data-sec=venda]', e => e.open)) && await page.$eval('details[data-sec=extras]', e => e.open), 'P3: seção fechada continua fechada depois de recarregar');
  await page.click('details[data-sec=venda] > summary');
  await page.goto(base + '/app.html#/materiais');
  await page.selectOption('#k-mat', 'm1'); await page.fill('#k-forn', 'Loja X'); await page.fill('#k-peso', '1000'); await page.fill('#k-preco', '130');
  await page.click('[data-form=compra] [type=submit]'); await page.waitForTimeout(300);
  const st = patches.filter(p => p.table === 'user_settings').pop()?.row.config;
  const atual = patches.filter(p => p.table === 'materials').pop()?.row;
  check(st?.compras?.[0]?.fornecedor === 'Loja X' && atual?.preco_rolo === 130 && (await page.textContent('#view')).replace(/\u00a0/g, ' ').includes('R$ 130,00'), 'P3: compra registrada atualiza o preço do filamento');
  await page.goto(base + '/app.html#/config'); await abrirCfg(page);
  check(await page.locator('#p-potenciaPadraoW').count() === 1 && await page.locator('#n-imp').count() === 1, 'P3: impressora de referência e padrão editáveis');
  await page.goto(base + '/app.html#/feedback'); await page.waitForSelector('text=Mensagem antiga minha');
  check(true, 'P3: feedback mostra as mensagens já enviadas');
  await page.goto(base + '/app.html#/conta');
  const [down] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=backup]')]);
  const bk = JSON.parse(fs.readFileSync(await down.path(), 'utf8'));
  check(bk.app === '028labs-maker' && bk.materials.length >= 1 && Array.isArray(bk.calculations) && !JSON.stringify(bk).includes('user_id'), 'P3: backup baixa JSON com os dados e sem user_id');
  const nAntes = posts.filter(p => p.table === 'materials').length;
  page.once('dialog', d => d.accept());
  await page.setInputFiles('#b-arq', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...bk, materials: [{ id: 'velho', nome: 'Importado', tipo: 'PLA', peso_rolo: 1000, preco_rolo: 90, user_id: 'outro' }], printers: [],
    calculations: [{ nome: 'Calc importado', quantidade: 1, categoria: 'social', custo_total: 1, preco: 2, lucro: 1, user_id: 'outro', input: { materiaisItens: [{ lineId: 'a', materialId: 'velho', peso: 10 }] } }] })) });
  await page.waitForSelector('text=Backup importado');
  const imp = posts.filter(p => p.table === 'materials').slice(nAntes)[0]?.row, impCalc = posts.filter(p => p.table === 'calculations').pop()?.row;
  check(imp?.nome === 'Importado' && !('user_id' in imp) && imp.id !== 'velho' && impCalc?.nome === 'Calc importado' && impCalc.input.materiaisItens[0].materialId === imp.id, 'P3: importar backup insere só colunas conhecidas e remapeia o filamento');
  db.materials = db.materials.filter(m => m.nome !== 'Importado'); db.calculations = db.calculations.filter(c => c.nome !== 'Calc importado');
  // backup no formato do app original (pedidos sem "input", tempo em horas, histórico de compras nos filamentos)
  const legado = { app: '028labs-maker', versao: 1, settings: { canais: [{ id: 'canal-fisica', nome: 'Física', comissao: 0, faixas: [{ de: 0, comissao: 0, taxaFixa: 0 }] }] },
    materials: [{ id: 'mx', nome: 'PLA Legado', tipo: 'PLA', marca: 'X', peso_rolo: 1000, preco_rolo: 92, fornecedor: 'Loja', historico: [{ data: '2026-08-07', fornecedor: 'Shopee', precoRolo: 139.99 }, { data: '2026-08-07', fornecedor: 'Shopee', precoRolo: 139.99 }] }],
    printers: [{ id: 'px', nome: 'A1 Legado', potencia: 100, valor_aquisicao: 2799, vida_util: 8000, manutencao_mensal: 45, horas_mes: 150, modelo: 'A1' }],
    calculations: [{ id: 'cx', numero: 1, data: '2026-09-20', cliente: 'Bruno', produto: 'Esfera Legada', quantidade: 1, materiaisItens: [{ lineId: 'l', materialId: 'mx', peso: 290 }], impressoraId: 'px', tempoImpressao: 14.5333, canalVendaId: 'canal-fisica', categoriaVenda: null, status: 'Orçamento', precoTravado: null }] };
  const nC = posts.filter(p => p.table === 'calculations').length;
  page.once('dialog', d => d.accept());
  await page.setInputFiles('#b-arq', { name: 'legado.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legado)) });
  await page.waitForFunction(() => document.body.textContent.includes('Backup importado: 1 filamento(s), 1 impressora'));
  const leg = posts.filter(p => p.table === 'calculations').slice(nC)[0]?.row, legSet = patches.filter(p => p.table === 'user_settings').pop()?.row.config;
  check(leg?.nome === 'Esfera Legada' && leg.preco > 0 && leg.custo_total > 0 && leg.input.horas === 14 && leg.input.minutos === 32 && leg.input.cliente === 'Bruno' && !('produto' in leg.input),
    'Backup: aceita pedidos no formato do app original e recalcula preço e custo');
  check(legSet?.compras?.filter(k => k.fornecedor === 'Shopee').length === 1 && (await page.textContent('#imp-prog')).includes('Pronto'), 'Backup: histórico do filamento vira compras sem repetir e o progresso termina em "Pronto"');
  db.materials = db.materials.filter(m => m.nome !== 'PLA Legado'); db.printers = db.printers.filter(m => m.nome !== 'A1 Legado'); db.calculations = db.calculations.filter(c => c.nome !== 'Esfera Legada');
  // arquivo exportado pelo app original da 028Labs (config, materiais, impressoras, pedidos)
  const original = { config: { precoKWh: 1.2 }, extras: [], canais: legado.settings.canais,
    materiais: [{ id: 'mo', nome: 'PLA Original', tipo: 'PLA', marca: 'Y', pesoRolo: 1000, precoRolo: 80, historico: [] }],
    impressoras: [{ id: 'po', nome: 'A1 Original', potencia: 100, valorAquisicao: 2799, vidaUtil: 8000, manutencaoMensal: 45, horasMes: 150 }],
    pedidos: [{ ...legado.calculations[0], produto: 'Pedido Original', materiaisItens: [{ lineId: 'l', materialId: 'mo', peso: 50 }], impressoraId: 'po' }] };
  const nO = posts.filter(p => p.table === 'calculations').length;
  page.once('dialog', d => d.accept());
  await page.$eval('#imp-prog span', e => { e.textContent = ''; });
  await page.setInputFiles('#b-arq', { name: 'data.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(original)) });
  await page.waitForFunction(() => document.querySelector('#imp-prog')?.textContent.includes('Pronto'));
  const po = posts.filter(p => p.table === 'calculations').slice(nO)[0]?.row, pm = posts.filter(p => p.table === 'materials').pop()?.row;
  check(po?.nome === 'Pedido Original' && po.preco > 0 && pm?.nome === 'PLA Original' && pm.preco_rolo === 80 && po.input.materiaisItens[0].materialId === pm.id, 'Backup: importa direto o arquivo exportado pelo app original');
  db.materials = db.materials.filter(m => m.nome !== 'PLA Original'); db.printers = db.printers.filter(m => m.nome !== 'A1 Original'); db.calculations = db.calculations.filter(c => c.nome !== 'Pedido Original');
  // falha no meio: desfaz o que foi criado e avisa que nada foi importado
  falharPost = 'calculations'; const nD = deletes.length;
  page.once('dialog', d => d.accept());
  await page.setInputFiles('#b-arq', { name: 'legado.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legado)) });
  await page.waitForSelector('text=Nada foi importado'); falharPost = null;
  erros.splice(0, erros.length, ...erros.filter(e => !e.includes('status of 400'))); // erro 400 simulado acima
  const desf = deletes.slice(nD);
  check(desf.some(x => x.table === 'materials') && desf.some(x => x.table === 'printers') && !db.materials.some(m => m.nome === 'PLA Legado') && (await page.textContent('#imp-prog')).includes('detalhe: falha simulada'),
    'Backup: falha no meio desfaz filamentos e impressoras já gravados');
  // Configuração rápida, parâmetros agrupados e painel do negócio
  const tx = async sel => (await page.textContent(sel)).replace(/\u00a0/g, ' ');
  const wizNext = () => page.click('form[data-form=wiz] [type=submit]');
  await page.goto(base + '/app.html#/config'); await abrirCfg(page); await page.waitForTimeout(150);
  check(await page.locator('form[data-form=params] fieldset.grupo').count() === 6, 'Config: parâmetros organizados em 6 grupos');
  { await page.fill('#p-ajusteMaxPct', '150'); await page.fill('#p-ajusteAbaixoPisoPct', '0'); await page.click('form[data-form=params] [type=submit]'); await page.waitForTimeout(300);
    await page.goto(base + '/app.html#/calc'); await page.waitForSelector('#calc-form'); await page.fill('[name^=peso]', '120').catch(() => {}); await page.fill('#c-h', '5'); await page.waitForTimeout(300);
    const esc = (await page.textContent('#aj-esc')).replace(/\u00a0/g, ' ');
    check(esc.includes('(150%)') && esc.includes('(−0%)'), 'Config: limites da barra de ajuste vêm de Custos e margens');
    await page.goto(base + '/app.html#/config'); await abrirCfg(page); await page.fill('#p-ajusteMaxPct', '200'); await page.fill('#p-ajusteAbaixoPisoPct', '10'); await page.click('form[data-form=params] [type=submit]'); await page.waitForTimeout(300); }
  const mkAntes = await page.textContent('#mk-live');
  await page.fill('#p-percMargem', '50'); await page.waitForTimeout(50);
  check((await page.textContent('#mk-live')) !== mkAntes && (await page.textContent('#mk-live')).includes('×'), 'Config: markup explicado e atualizado ao vivo');
  await page.click('.assist-cta a[href="#/assistente"]'); await page.waitForSelector('form[data-form=wiz]');
  await page.fill('#w-conta', '190'); await page.fill('#w-kwhc', '200'); await page.waitForTimeout(50);
  check((await tx('#wiz-prev')).includes('R$ 0,95 por kWh'), 'Assistente: energia calculada pelo valor da conta ÷ kWh');
  await wizNext(); await page.click('label.opc:has(input[value=intermediaria])'); await page.fill('#w-hs', '30'); await page.waitForTimeout(50);
  check((await tx('#wiz-prev')).includes('130 h'), 'Assistente: horas por semana viram horas por mês');
  await wizNext(); await page.fill('#w-cf', '120');
  await wizNext(); await page.click('label.opc:has(input[value=mei])'); await page.waitForTimeout(50);
  check((await tx('#wiz-prev')).includes('DAS do MEI'), 'Assistente: explica o imposto do regime escolhido');
  await wizNext(); await page.click('label.opc:has(input[value=negocio])'); await page.waitForTimeout(50);
  check((await tx('#wiz-prev')).includes('×'), 'Assistente: objetivo mostra o markup resultante');
  await page.click('[data-action=wiz-voltar]');
  check((await tx('.wiz-passos .atual')).includes('Formalização') && await page.isChecked('input[value=mei]'), 'Assistente: voltar mantém as respostas');
  await wizNext(); await wizNext();
  check((await tx('form[data-form=wiz]')).includes('Sugerido') && (await tx('form[data-form=wiz]')).includes('Exemplo'), 'Assistente: revisão compara hoje × sugerido com exemplo de preço');
  await wizNext(); await page.waitForTimeout(300);
  const cfgW = patches.filter(p => p.table === 'user_settings').pop()?.row.config;
  check(cfgW?.params.percMargem === 0.45 && cfgW.params.precoKWh === 0.95 && cfgW.params.horasMesPadrao === 130 && cfgW.params.custosIndiretosHora === Math.round(202 / 130 * 100) / 100
    && cfgW.perfilShopee === 'cnpj' && cfgW.configRapida && page.url().endsWith('#/config'), 'Assistente: salva os parâmetros sugeridos e volta para Custos e margens');
  check(await page.inputValue('#p-percMargem') === '45', 'Config: formulário mostra os valores da configuração rápida');
  await page.goto(base + '/app.html#/visao'); await page.waitForTimeout(150);
  const bars = page.locator('.bi .bi-bar');
  check(await bars.count() === 6 && (await tx('.bi')).includes('faturamento') && (await tx('.bi')).includes('Ver em tabela'), 'Painel do negócio: indicadores, 6 meses de barras e tabela');
  check(await bars.evaluateAll(b => b.every(x => x.style.height.endsWith('%'))), 'Painel do negócio: altura das barras aplicada sem estilo inline (CSP)');
  check(await page.locator('.bi .bi-ref span').count() === 2 && await page.locator('.bi .sub-card').count() === 2, 'Painel do negócio: linhas de referência e cartões simétricos');
  const stSel = page.locator('.st-rapido').first(), stId = await stSel.getAttribute('data-id');
  const stOrig = await stSel.inputValue();
  await stSel.selectOption('Aprovado'); await page.waitForTimeout(250);
  const stRow = patches.filter(x => x.table === 'calculations').pop()?.row;
  check(stRow?.input?.status === 'Aprovado' && stRow.input.precoTravado?.total > 0 && (await page.locator(`.st-rapido[data-id="${stId}"]`).inputValue()) === 'Aprovado', 'Visão geral: status trocado na linha salva e trava o preço');
  await page.locator(`.st-rapido[data-id="${stId}"]`).selectOption(stOrig); await page.waitForTimeout(250);
  check(erros.length === 0, 'P2: sem erros de console' + (erros.length ? ': ' + erros.join(' | ') : ''));
  db.materials = db.materials.filter(m => m.id !== 'm2');
  await ctx.close();
}
{ // Segurança: dados forjados (ex.: backup importado de outra pessoa) não injetam HTML
  const calcsAntes = db.calculations, settingsAntes = db.user_settings, evil = '"><b id=pwn>X</b>';
  db.calculations = [{ id: 'c-evil', nome: 'Pedido', quantidade: 1, categoria: 'social', custo_total: 1, preco: 2, lucro: 1, created_at: '2026-12-01T00:00:00Z',
    input: { nome: 'Pedido', quantidade: evil, dias: evil, pecasPorAnuncio: evil, materiaisItens: [{ lineId: 'x', materialId: 'm1', peso: evil }], precoTravado: { total: 5, data: evil, categoria: '__proto__' } } }];
  db.user_settings = [{ config: { params: { precoKWh: evil }, compras: [{ id: 'k', materialId: 'm1', data: evil, fornecedor: 'x', peso: '<b id=pwn>X</b>', preco: 10 }] } }];
  const ctx = await browser.newContext(); const page = await ctx.newPage(); const erros = [];
  page.on('pageerror', e => erros.push(e.message));
  await page.route('https://test.supabase.co/**', supabaseMock);
  await page.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL='https://test.supabase.co'; export const SUPABASE_ANON_KEY='anon-test';" }));
  await page.goto(base + '/auth.html');
  await page.evaluate(uid => localStorage.setItem('sb-test-auth-token', JSON.stringify({ access_token: 'x', refresh_token: 'y', token_type: 'bearer',
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: uid, email: 'maker@teste.dev', aud: 'authenticated' } })), UID);
  let achou = 0;
  await page.goto(base + '/app.html#/historico'); await page.click('[data-action=abrir]'); await page.waitForSelector('#calc-form'); achou += await page.locator('#pwn').count();
  await page.goto(base + '/app.html#/config'); await abrirCfg(page); await page.waitForSelector('#p-precoKWh'); achou += await page.locator('#pwn').count();
  await page.goto(base + '/app.html#/materiais'); await page.waitForSelector('[data-form=compra]'); achou += await page.locator('#pwn').count();
  check(achou === 0 && erros.length === 0, `segurança: números forjados no orçamento, nas configurações e nas compras não viram HTML${erros.length ? ': ' + erros.join(' | ') : ''}`);
  db.calculations = calcsAntes; db.user_settings = settingsAntes;
  await ctx.close();
}
{ // canais salvos antes da divisão Clássico/Premium continuam com as taxas do usuário
  const antes = db.user_settings;
  db.user_settings = [{ config: { canais: [{ id: 'canal-shopee', nome: 'Shopee', comissao: 0.2, faixas: [{ de: 0, comissao: 0.2, taxaFixa: 4.5 }] }, { id: 'canal-mercadolivre', nome: 'Mercado Livre', comissao: 0.16, faixas: [{ de: 0, comissao: 0.16, taxaFixa: 6.5 }] }] } }];
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  await page.route('https://test.supabase.co/**', supabaseMock);
  await page.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL='https://test.supabase.co'; export const SUPABASE_ANON_KEY='anon-test';" }));
  await page.goto(base + '/auth.html');
  await page.evaluate(uid => localStorage.setItem('sb-test-auth-token', JSON.stringify({ access_token: 'x', refresh_token: 'y', token_type: 'bearer',
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: uid, email: 'maker@teste.dev', aud: 'authenticated' } })), UID);
  await page.goto(base + '/app.html#/config'); await abrirCfg(page); await page.waitForSelector('[data-action=editar-canal]');
  const tab = await page.textContent('#view');
  check(tab.includes('Mercado Livre Clássico') && tab.includes('Mercado Livre Premium') && tab.includes('16,0%') && tab.includes('TikTok Shop') && await page.locator('[data-action=editar-canal]').count() === 4, 'ML: canais antigos viram Clássico (taxas preservadas) + Premium, e ganham o TikTok Shop');
  db.user_settings = antes; await ctx.close();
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
{ // Login com Google: botão pede escopos básicos e volta para /auth/callback; callback valida o código e o destino
  const ctx = await browser.newContext(); const page = await ctx.newPage(); const erros = []; let authorize = null, trocas = 0;
  page.on('pageerror', e => erros.push(e.message));
  await page.route('https://test.supabase.co/**', supabaseMock); // rota mais nova vence: as específicas vêm depois
  await page.route('https://test.supabase.co/auth/v1/authorize**', r => { authorize = new URL(r.request().url()); return r.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }); });
  await page.route('https://test.supabase.co/auth/v1/token**', r => { trocas++; const b = JSON.parse(r.request().postData() || '{}');
    if (b.auth_code !== 'codigo-valido-123') return r.fulfill({ status: 400, contentType: 'application/json', body: '{"error":"invalid_grant","error_description":"bad"}' });
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ access_token: 'x', refresh_token: 'y', token_type: 'bearer', expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: UID, email: 'maker@teste.dev', aud: 'authenticated' } }) }); });
  await page.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL='https://test.supabase.co'; export const SUPABASE_ANON_KEY='anon-test';" }));
  await page.goto(base + '/auth.html?next=' + encodeURIComponent('//evil.com'));
  await page.click('#f-entrar [data-google]'); await page.waitForURL(/authorize/);
  check(authorize && authorize.searchParams.get('provider') === 'google' && authorize.searchParams.get('redirect_to') === base + '/auth/callback'
    && authorize.searchParams.get('scopes') === 'openid email profile' && authorize.searchParams.get('code_challenge_method')?.toLowerCase() === 's256', 'Google: escopos básicos, PKCE S256 e retorno em /auth/callback');
  await page.goto(base + '/404.html');
  check(await page.evaluate(() => sessionStorage.getItem('mk-destino')) === '/app.html', 'Google: destino externo (//evil.com) vira /app.html');
  await page.goto(base + '/auth/callback?code=codigo-falso-999'); await page.waitForURL(/auth\.html\?erro=google/);
  check(await page.isVisible('text=Não foi possível entrar com o Google'), 'Google: código inválido volta ao login com erro');
  await page.goto(base + '/auth/callback?error=server_error&error_description=EMAIL_NAO_VERIFICADO'); await page.waitForURL(/erro=email/);
  check(await page.isVisible('text=e-mail verificado'), 'Google: e-mail não verificado mostra aviso próprio');
  await page.goto(base + '/auth/callback'); await page.waitForURL(/erro=google/);
  check(trocas === 1, 'Google: callback sem código nem tenta trocar');
  await page.goto(base + '/auth.html?next=' + encodeURIComponent('/app.html#/materiais')); await page.click('#f-entrar [data-google]'); await page.waitForURL(/authorize/);
  await page.goto(base + '/auth/callback?code=codigo-valido-123'); await page.waitForURL(/app\.html#\/materiais/);
  check(!page.url().includes('code='), 'Google: código válido entra e volta para a tela pedida (sem o código na URL)');
  check(erros.length === 0, 'Google: sem erros de JS' + (erros.length ? ': ' + erros.join(' | ') : ''));
  await ctx.close();
}
{ // Google sem convite: conta pendente vê só a tela de convite
  const antes = db.profiles; db.profiles = [{ ...antes[0], status: 'pending', is_admin: false }]; rpc.resgatar_convite = 'invalido';
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  await page.route('https://test.supabase.co/**', supabaseMock);
  await page.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL='https://test.supabase.co'; export const SUPABASE_ANON_KEY='anon-test';" }));
  await page.goto(base + '/auth.html');
  await page.evaluate(uid => localStorage.setItem('sb-test-auth-token', JSON.stringify({ access_token: 'x', refresh_token: 'y', token_type: 'bearer',
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: uid, email: 'maker@teste.dev', aud: 'authenticated' } })), UID);
  await page.goto(base + '/app.html#/materiais'); await page.waitForSelector('text=Falta o convite');
  await page.fill('#cv-code', 'ERRADO'); await page.click('[data-form=convite] button[type=submit]');
  await page.waitForSelector('text=Código de convite inválido', { timeout: 5000 }).catch(() => {});
  check(await page.isVisible('text=Código de convite inválido') && (await page.textContent('#view')).includes('Falta o convite'), 'pendente: só vê a tela de convite; código errado avisa');
  db.profiles = antes; delete rpc.resgatar_convite; await ctx.close();
}
{ // Visitante sem login vai ao login guardando a tela pedida
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  await page.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL='https://test.supabase.co'; export const SUPABASE_ANON_KEY='anon-test';" }));
  await page.goto(base + '/app.html#/historico'); await page.waitForURL(/auth\.html\?next=/);
  check(decodeURIComponent(page.url().split('next=')[1]) === '/app.html#/historico', 'anônimo: app manda para o login com next=/app.html#/historico');
  await ctx.close();
}
{ // Login white-label: nome, frase e cor vêm do config.js; logo de outro domínio e cor inválida são ignorados
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  await page.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript', body: "export const SUPABASE_URL='https://test.supabase.co'; export const SUPABASE_ANON_KEY='anon-test'; export const MARCA={nome:'Loja <b>X</b>',frase:'Sua frase',cor:'#ff6600',logo:'https://evil.com/x.png'};" }));
  await page.goto(base + '/auth.html');
  const m = await page.evaluate(() => ({ nome: document.getElementById('marca-nome').innerHTML, frase: document.getElementById('marca-frase').textContent,
    cor: document.getElementById('auth-marca').style.getPropertyValue('--marca'), logo: document.getElementById('marca-logo').getAttribute('src') }));
  check(m.nome === 'Loja &lt;b&gt;X&lt;/b&gt;' && m.frase === 'Sua frase' && m.cor === '#ff6600' && m.logo === 'logo.svg', 'login white-label: nome/frase/cor aplicados como texto; logo externo ignorado');
  check(await page.evaluate(() => { const [a, b] = [...document.querySelectorAll('#f-entrar .btn')].map(e => e.getBoundingClientRect()); return a.width === b.width && a.height === b.height; }), 'login: Entrar e Entrar com Google com mesma largura e altura');
  await ctx.close();
}
await browser.close(); server.close();
if (falhas.length) { console.error(`\n${falhas.length} falha(s)`); process.exit(1); }
console.log('\nTODOS OS TESTES DE INTERFACE PASSARAM');

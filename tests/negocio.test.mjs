import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../public/negocio.js';
import * as E from '../public/engine.js';

test('configuração rápida: energia pela conta, custos fixos por hora, DAS do MEI nos fixos', () => {
  const { params, perfilShopee } = N.configRapida({ conta: 190, kwhConta: 200, horasSemana: 30, custosFixos: 120, regime: 'mei', impressora: 'intermediaria', objetivo: 'extra' });
  assert.equal(params.precoKWh, 0.95);
  assert.equal(params.horasMesPadrao, 130);                       // 30 h × 4,33 semanas
  assert.equal(params.custosIndiretosHora, Math.round((120 + 82) / 130 * 100) / 100);
  assert.equal(params.percImpostos, 0);
  assert.equal(params.valorImpressoraPadrao, 4500);
  assert.equal(perfilShopee, 'cnpj');
  assert.ok(!('nome' in params) && !('desc' in params));
});

test('configuração rápida: CPF acima de 450 pedidos e padrões quando falta resposta', () => {
  assert.equal(N.configRapida({ regime: 'informal', cpf450: true, horasSemana: 10 }).perfilShopee, 'cpf450');
  const { params } = N.configRapida({});
  assert.equal(params.precoKWh, N.KWH_SUGERIDO);
  assert.ok(params.horasMesPadrao >= 1 && Number.isFinite(params.custosIndiretosHora));
});

test('sugestões de margem passam nas validações do motor (mínima ≤ desejada, soma < 100%)', () => {
  for (const reg of Object.keys(N.REGIMES)) for (const obj of Object.keys(N.OBJETIVOS)) {
    const c = { ...E.DEFAULT_CONFIG, ...N.configRapida({ regime: reg, objetivo: obj, horasSemana: 20 }).params };
    assert.ok(c.percMargemMinima <= c.percMargem && c.percMargemMinimaMarketplace <= c.percMargemMarketplace);
    assert.ok(E.somaPercentuais(E.cfgMarketplace(c), 0.2) < 1, `${reg}/${obj}`);
  }
});

test('markup: 1 ÷ (1 − percentuais) e null quando impossível', () => {
  assert.ok(Math.abs(N.markup({ percImpostos: 0.05, percOperacional: 0.05, percMargem: 0.40 }) - 2) < 1e-9);
  assert.equal(N.markup({ percImpostos: 0.5, percOperacional: 0.1, percMargem: 0.4 }), null);
});

test('painel: só aprovados contam como venda; meses, conversão, parados e dicas', () => {
  const c = (status, data, preco, lucro, categoria = 'social', nome = 'Vaso') => ({ nome, quantidade: 1, categoria, preco, lucro, created_at: data + 'T10:00:00Z', input: { status, data } });
  const calcs = [c('Entregue', '2026-12-10', 100, 40), c('Aprovado', '2026-11-03', 200, 30, 'ecommerce', 'Suporte'), c('Orçamento', '2026-12-01', 50, 20),
    c('Orçamento', '2026-12-20', 80, 30), c('Cancelado', '2026-10-01', 70, 20), c('Entregue', '2025-01-01', 999, 1)];
  const p = N.painel(calcs, '2026-12-25');
  assert.equal(p.vendas, 3); assert.equal(p.faturamento, 1299); assert.equal(p.abertos, 2);
  assert.equal(p.parados, 1); assert.equal(p.valorParado, 50);   // 01/12 tem mais de 7 dias; 20/12 não
  assert.equal(p.conversao, 3 / 4);
  assert.deepEqual(p.meses.map(m => m.mes), ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  assert.equal(p.meses[5].faturamento, 100); assert.equal(p.meses[4].lucro, 30);
  assert.equal(p.top[0].nome, 'Vaso');
  const d = N.dicas(N.painel(calcs.slice(0, 5), '2026-12-25'), E.DEFAULT_CONFIG);
  assert.ok(d.some(x => x.includes('sem resposta')) && d.some(x => x.includes('marketplace')), d.join(' | '));
  assert.ok(N.dicas(N.painel([], '2026-12-25'), E.DEFAULT_CONFIG)[0].includes('Aprovado'));
});

test('degrau: R$79,99 na Shopee lucra mais que R$84,90; nada a sugerir longe do degrau', () => {
  const f = E.faixasDoCanal({ faixas: E.FAIXAS_SHOPEE_2026 });
  const pr = E.computePricing(30, E.cfgMarketplace(E.DEFAULT_CONFIG), f, 1);
  const d = N.degrau(pr.breakdown, f, 84.9);
  assert.equal(d.preco, 79.99);
  assert.ok(d.ganho > 0 && Math.abs(d.lucro - pr.breakdown(79.99).lucro) < 1e-9);
  assert.equal(N.degrau(pr.breakdown, f, 95), null);             // R$79,99 lucra menos que R$95
  assert.equal(N.degrau(pr.breakdown, f, 50), null);             // nenhuma faixa abaixo do preço
  const k = N.degrau(E.computePricing(60, E.cfgMarketplace(E.DEFAULT_CONFIG), f, 2).breakdown, f, 84.9, 2);
  assert.equal(k.preco, 79.99);                                  // com 2 anúncios, o preço continua por anúncio
});

test('vendas lançadas: cada venda conta na data dela, sobra vira estoque, sem contar o lote duas vezes', () => {
  const lote = { nome: 'Chaveiro', quantidade: 20, categoria: 'social', preco: 200, lucro: 80, custo_total: 60, created_at: '2026-11-01T00:00:00Z',
    input: { status: 'Em estoque', data: '2026-11-01', vendas: [
      { id: 'a', data: '2026-11-10', qtd: 5, valor: 50, canal: 'direta', lucro: N.lucroVenda({ valor: 50, qtd: 5, custoUnit: 3, pct: 0.13 }) },
      { id: 'b', data: '2026-12-02', qtd: 3, valor: 45, canal: 'canal-shopee', lucro: N.lucroVenda({ valor: 45, qtd: 3, custoUnit: 3, pct: 0.33, fixaPorPeca: 4.5 }) }] } };
  assert.ok(Math.abs(lote.input.vendas[0].lucro - (50 * 0.87 - 15)) < 1e-9);
  assert.ok(Math.abs(lote.input.vendas[1].lucro - (45 * 0.67 - 13.5 - 9)) < 1e-9);
  assert.deepEqual(N.estoqueDe(lote), { vendidas: 8, restante: 12 });
  const p = N.painel([lote], '2026-12-25');
  assert.equal(p.vendas, 2); assert.equal(p.faturamento, 95); assert.equal(p.pecasVendidas, 8);
  assert.equal(p.meses[4].faturamento, 50); assert.equal(p.meses[5].faturamento, 45);
  assert.equal(p.estoque, 12); assert.ok(Math.abs(p.custoEstoque - 36) < 1e-9);
  assert.equal(p.porCategoria.find(x => x.cat === 'ecommerce').n, 1);
  assert.equal(p.abertos, 0); assert.equal(p.conversao, 1);
  assert.ok(N.dicas(p, E.DEFAULT_CONFIG).some(x => x.includes('12 peça(s) em estoque')));
  // lote produzido sem nenhuma venda ainda: tudo em estoque, nada faturado
  const p2 = N.painel([{ ...lote, input: { status: 'Em estoque', data: '2026-12-01' } }], '2026-12-25');
  assert.equal(p2.estoque, 20); assert.equal(p2.faturamento, 0);
});

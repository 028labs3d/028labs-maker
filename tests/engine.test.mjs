import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/engine.js';

test('autotestes originais da calculadora 028Labs (todos passam)', () => {
  const falhas = E.runSelfTests().filter(t => !t.pass);
  assert.deepEqual(falhas, []);
});

test('preço mínimo não é engolido pelos degraus de R$5 (custo R$18,42 → redes sociais R$39,90)', () => {
  const r = E.calcPedidoCore({ quantidade: 1, materiaisItens: [], tempoImpressao: 0, maoObraValor: 18.42 / (1 + E.DEFAULT_CONFIG.percFalha), extrasItens: [], categoriaVenda: 'social' }, { ...E.DEFAULT_CONFIG, custosIndiretosHora: 0 }, null, null);
  assert.ok(r.categorias.minima.preco < r.categorias.social.preco, `mínima ${r.categorias.minima.preco} × social ${r.categorias.social.preco}`);
  assert.ok(r.categorias.minima.preco >= r.categorias.minima.pricing.precoMinimo);
  assert.ok(r.categorias.minima.faixa.de === r.categorias.minima.unit && r.categorias.minima.faixa.ate === r.categorias.social.unit); // negociação = piso da faixa
});

test('caso de referência: 4 peças, 120 g PLA a R$120/kg, 5h30 na A1, mão de obra R$10', () => {
  const mats = [{ id: 'pla', nome: 'PLA', pesoRolo: 1000, precoRolo: 120 }];
  const imp = { id: 'a1', potencia: 95, valorAquisicao: 3500, vidaUtil: 8000, manutencaoMensal: 50, horasMes: 180 };
  const canais = [{ id: 'shopee', nome: 'Shopee', faixas: E.FAIXAS_SHOPEE_2026 }];
  const p = { quantidade: 4, materiaisItens: [{ lineId: '1', materialId: 'pla', peso: 120 }], impressoraId: 'a1',
    tempoImpressao: 5.5, maoObraValor: 10, extrasItens: [], canalVendaId: 'shopee', categoriaVenda: 'social' };
  const r = E.calcPedidoCore(p, E.DEFAULT_CONFIG, null, imp, [], canais, mats);
  // conferido à mão: 15,12 material+perda · 0,627 energia · 3,934 máquina · 10 mão de obra · 3% risco · 3,63 indiretos
  assert.ok(Math.abs(r.custoTotal - 34.2015) < 0.001, `custoTotal ${r.custoTotal}`);
  assert.equal(r.categorias.social.preco, 71.6);      // 4 × 17,90 (vitrine)
  // mínima: 3% abaixo, arredondada para o ,90 de baixo (de real em real), nunca abaixo do piso
  assert.equal(r.categorias.minima.preco, 63.6);      // 4 × 15,90 (piso da faixa)
  assert.ok(r.categorias.minima.preco >= r.categorias.minima.pricing.precoMinimo);
  assert.deepEqual(r.categorias.minima.faixa, { de: 15.9, ate: 17.9 }); // piso 34,20 ÷ 0,57 ÷ 4 = 15,00 → 15,90 até redes sociais 17,90
  assert.equal(r.categorias.ecommerce.precoAnuncio, 29.9); // R$31,07 por anúncio: unidade 1 → desce para 29,90 (piso 27,77)
  assert.ok(r.categorias.ecommerce.preco >= r.categorias.ecommerce.pricing.precoMinimo);
  assert.ok(r.categorias.social.b.lucro > 0);
  assert.ok(r.categorias.social.preco >= r.categorias.social.pricing.precoMinimo);
});

// ---- Auditoria matemática (dez/2026) ----
// 28,23 e 31,03: sem a conferência, a vitrine sobe para 84,90/104,90 (faixa mais cara da Shopee) e a margem cai para 19,9%/23,5%
const calc = (p, cfg = E.DEFAULT_CONFIG, faixas = E.FAIXAS_SHOPEE_2026) =>
  E.calcPedidoCore({ quantidade: 1, materiaisItens: [], tempoImpressao: 0, maoObraValor: 20, extrasItens: [],
    canalVendaId: 'mk', categoriaVenda: 'ecommerce', ...p }, cfg, null, null, [], [{ id: 'mk', nome: 'MK', faixas }], []);

test('kits: anúncios sempre inteiros e sobra sinalizada (kits de 3 e 5)', () => {
  const esperado = { 3: { 1: [1, 1], 4: [2, 1], 5: [2, 2], 6: [2, 0], 9: [3, 0], 10: [4, 1], 11: [4, 2] },
                     5: { 1: [1, 1], 4: [1, 4], 5: [1, 0], 6: [2, 1], 9: [2, 4], 10: [2, 0], 11: [3, 1] } };
  for (const kit of [3, 5]) for (const q of [1, 4, 5, 6, 9, 10, 11]) {
    const e = calc({ quantidade: q, pecasPorAnuncio: kit }).categorias.ecommerce;
    assert.deepEqual([e.anuncios, e.kitIncompleto], esperado[kit][q], `qtd ${q} kit ${kit}`);
    assert.ok(Number.isInteger(e.anuncios));
    const b = e.pricing.breakdown(e.preco);
    assert.ok(Math.abs(b.taxaFixaV / e.anuncios - b.faixa.taxaFixa) < 1e-9, 'tarifa fixa por anúncio inteira');
  }
});

test('custo de produção considera todas as peças, independente do kit', () => {
  assert.equal(calc({ quantidade: 6, pecasPorAnuncio: 5 }).custoTotal, calc({ quantidade: 6, pecasPorAnuncio: 1 }).custoTotal);
});

test('tarifa proporcional ao preço (taxaPct) entra no preço e no detalhamento', () => {
  const faixas = [{ de: 0, comissao: 0.12, taxaPct: 0.5 }, { de: 12.5, comissao: 0.12, taxaFixa: 6.25 }];
  const pr = E.computePricing(3, E.cfgMarketplace(E.DEFAULT_CONFIG), E.faixasDoCanal({ faixas }), 1);
  const b = pr.breakdown(10);
  assert.ok(Math.abs(b.taxaFixaV - 5) < 1e-9, `50% de R$10 = R$5 (veio ${b.taxaFixaV})`);
  assert.match(E.descreverFaixa(E.faixasDoCanal({ faixas })[0]), /50/);
  assert.ok(pr.recomendado.preco > 0 && pr.breakdown(pr.recomendado.preco).margemReal >= E.cfgMarketplace(E.DEFAULT_CONFIG).percMargemMinima - 1e-9);
});

test('margem do marketplace conferida DEPOIS do arredondamento (salto de faixa 79,99 → 80)', () => {
  const apertado = { ...E.DEFAULT_CONFIG, percMargemMinimaMarketplace: E.DEFAULT_CONFIG.percMargemMarketplace };
  for (const [cfg, mo] of [E.DEFAULT_CONFIG, apertado].flatMap(c => [28.23, 31.03, ...Array.from({ length: 200 }, (_, i) => 5 + i * 0.37)].map(mo => [c, mo]))) {
    const r = calc({ maoObraValor: mo }, cfg);
    const e = r.categorias.ecommerce, b = e.pricing.breakdown(e.preco);
    assert.ok(b.margemReal >= E.cfgMarketplace(cfg).percMargemMinima - 1e-9, `mo ${mo}: preço ${e.preco} margem ${b.margemReal}`);
    assert.ok(Math.abs(b.lucro - (e.preco - b.impostoV - b.operacionalV - b.comissaoV - r.custoTotal)) < 1e-6, 'lucro = preço exibido − taxas − custo');
  }
});

test('frete fixo do vendedor entra só no custo do marketplace', () => {
  const sem = calc({ quantidade: 2 }), com = calc({ quantidade: 2, freteVendedorFixo: 20 });
  assert.equal(com.custoTotal, sem.custoTotal);
  assert.equal(com.categorias.social.preco, sem.categorias.social.preco);
  assert.ok(com.categorias.ecommerce.preco > sem.categorias.ecommerce.preco);
  assert.equal(com.categorias.ecommerce.freteFixo, 20);
});

test('configuração impossível: piso inválido nunca vira recomendação', () => {
  const cfg = { ...E.DEFAULT_CONFIG, percMargemMarketplace: 0.9, percMargemMinimaMarketplace: 0.9 };
  const pr = E.computePricing(10, E.cfgMarketplace(cfg), E.faixasDoCanal({ faixas: E.FAIXAS_SHOPEE_2026 }), 1);
  assert.equal(pr.pisoValido, false);
  assert.ok(E.somaPercentuais(E.cfgMarketplace(cfg), 0.2) >= 1);
});

test('custos zerados e valores extremos não quebram o cálculo', () => {
  const z = calc({ maoObraValor: 0 });
  assert.equal(z.custoTotal, 0);
  for (const c of Object.values(z.categorias)) assert.ok(Number.isFinite(c.preco) && c.preco >= 0);
  const g = calc({ quantidade: 100000, maoObraValor: 1e6, pecasPorAnuncio: 7 });
  for (const c of Object.values(g.categorias)) assert.ok(Number.isFinite(c.preco) && c.preco > 0);
});

test('Shopee: transições de faixa 79,99 / 80 / 99,99 / 100 / 199,99 / 200', () => {
  const f = E.faixasDoCanal({ faixas: E.FAIXAS_SHOPEE_2026 });
  const pr = E.computePricing(10, E.cfgMarketplace(E.DEFAULT_CONFIG), f, 1);
  for (const [preco, com, fixa] of [[79.99, .20, 4.5], [80, .14, 16], [99.99, .14, 16], [100, .14, 20], [199.99, .14, 20], [200, .14, 26]]) {
    const b = pr.breakdown(preco);
    assert.equal(b.faixa.comissao, com, `R$${preco}`); assert.equal(b.faixa.taxaFixa, fixa, `R$${preco}`);
  }
});

test('negociação não fica igual ao preço cheio quando a vitrine arredonda para baixo', () => {
  // preço calculado ~R$32/peça vira vitrine R$29,90 (regra x0–x2 desce); o mínimo tem de ser o piso da faixa, abaixo disso
  for (const mo of [20, 24, 27, 30]) {
    const r = E.calcPedidoCore({ quantidade: 2, materiaisItens: [], tempoImpressao: 0, maoObraValor: mo, extrasItens: [], categoriaVenda: 'social' }, { ...E.DEFAULT_CONFIG, custosIndiretosHora: 0 }, null, null, [], [], []);
    const m = r.categorias.minima, s = r.categorias.social;
    assert.equal(m.unit, m.faixa.de); assert.ok(m.preco >= m.pricing.precoMinimo - 1e-9);
    assert.ok(m.unit <= s.unit); if (m.faixa.de < s.unit) assert.ok(m.unit < s.unit, `mo ${mo}: ${m.unit} × ${s.unit}`);
  }
});

test('ajuste manual: kit soma as peças já em vitrine (anúncio = peça × kit)', () => {
  const canais = [{ id: 'shopee', nome: 'Shopee', faixas: E.FAIXAS_SHOPEE_2026 }];
  const base = { quantidade: 4, pecasPorAnuncio: 2, pecasPorKitSocial: 2, materiaisItens: [], tempoImpressao: 0, maoObraValor: 40, extrasItens: [], canalVendaId: 'shopee' };
  const cfg = { ...E.DEFAULT_CONFIG, custosIndiretosHora: 0 };
  const r0 = E.calcPedidoCore({ ...base, categoriaVenda: 'ecommerce' }, cfg, null, null, [], canais, []);
  const u = E.vitrineAcima(r0.categorias.ecommerce.lim.base + 3);
  const r = E.calcPedidoCore({ ...base, categoriaVenda: 'ecommerce', precoAjuste: { categoria: 'ecommerce', unit: u } }, cfg, null, null, [], canais, []);
  assert.equal(r.categorias.ecommerce.kit, 2);
  assert.equal(Math.round(r.categorias.ecommerce.precoAnuncio * 100), Math.round(u * 2 * 100));
  assert.ok(r.categorias.ecommerce.ajustado);
  const s = E.calcPedidoCore({ ...base, categoriaVenda: 'social', precoAjuste: { categoria: 'social', unit: 29.9 } }, cfg, null, null, [], canais, []);
  if (s.categorias.social.lim.min <= 29.9 && s.categorias.social.lim.max >= 29.9) assert.equal(s.categorias.social.precoKit, 59.8);
});

test('kit nas vendas diretas: kits inteiros pelo preço do kit, sobra avulsa; negociação nunca acima do cheio', () => {
  const cfg = E.DEFAULT_CONFIG, mats = [{ id: 'm1', nome: 'PLA', pesoRolo: 1000, precoRolo: 60 }];
  const ped = q => E.calcPedidoCore({ quantidade: q, tempoImpressao: 1.6, materiaisItens: [{ lineId: 'a', materialId: 'm1', peso: 28.23 }],
    pecasPorAnuncio: 1, pecasPorKitSocial: 10, categoriaVenda: 'social' }, cfg, null, null, [], [], mats);
  for (const q of [10, 25, 37]) {
    const { social: s, minima: m } = ped(q).categorias, nk = Math.floor(q / 10);
    assert.ok(Math.abs(s.preco - (nk * s.precoKit + (q - nk * 10) * s.unit)) < 0.011, `pedido ${q}: ${s.preco}`);
    assert.ok(m.precoKit <= s.precoKit + 1e-9 && m.preco <= s.preco + 1e-9, `negociação ${q}: kit ${m.precoKit} > ${s.precoKit}`);
  }
  const p5 = ped(5).categorias.social; // menos peças que um kit: tudo avulso
  assert.ok(Math.abs(p5.preco - 5 * p5.unit) < 0.011);
});

test('barra de ajuste: limites vêm de Custos e margens (padrão 200% e 10% abaixo do piso)', () => {
  const mats = [{ id: 'm1', nome: 'PLA', pesoRolo: 1000, precoRolo: 100 }];
  const ped = cfg => E.calcPedidoCore({ quantidade: 2, tempoImpressao: 3, materiaisItens: [{ lineId: 'a', materialId: 'm1', peso: 80 }], pecasPorAnuncio: 1, pecasPorKitSocial: 1, categoriaVenda: 'social' }, cfg, null, null, [], [], mats).categorias.social.lim;
  const pad = ped(E.DEFAULT_CONFIG), out = ped({ ...E.DEFAULT_CONFIG, ajusteMaxPct: 150, ajusteAbaixoPisoPct: 0 });
  assert.ok(Math.abs(pad.max - pad.base * 2) < 1e-9 && pad.min < pad.piso);
  assert.ok(Math.abs(out.max - out.base * 1.5) < 1e-9 && Math.abs(out.min - Math.floor(out.piso * 100) / 100) < 1e-9);
});

test('barra no kit: ajusta o preço do kit (valor de vitrine do kit) e o pedido cobra esse kit', () => {
  const mats = [{ id: 'm1', nome: 'PLA', pesoRolo: 1000, precoRolo: 60 }];
  const ped = aj => E.calcPedidoCore({ quantidade: 20, tempoImpressao: 1.6, materiaisItens: [{ lineId: 'a', materialId: 'm1', peso: 28.23 }],
    pecasPorAnuncio: 1, pecasPorKitSocial: 10, categoriaVenda: 'social', precoAjuste: aj }, E.DEFAULT_CONFIG, null, null, [], [], mats).categorias.social;
  const s0 = ped(null), K = E.vitrineAcima(s0.lim.baseKit + 1.01);
  const s1 = ped({ categoria: 'social', unit: K / 10, kit: K });
  assert.equal(s1.precoKit, K); assert.ok(Math.abs(s1.preco - 2 * K) < 0.011, `pedido ${s1.preco} ≠ 2 × ${K}`); assert.ok(s1.ajustado);
  assert.ok(!ped({ categoria: 'social', unit: s0.lim.baseKit / 10, kit: s0.lim.baseKit }).ajustado);
});

test('kit só aparece quando o pedido tem um kit inteiro: 1 peça com kit de 10 é venda por peça', () => {
  const mats = [{ id: 'm1', nome: 'PLA', pesoRolo: 1000, precoRolo: 60 }];
  const ped = q => E.calcPedidoCore({ quantidade: q, tempoImpressao: 1.6, materiaisItens: [{ lineId: 'a', materialId: 'm1', peso: 28.23 }],
    pecasPorAnuncio: 1, pecasPorKitSocial: 10, categoriaVenda: 'social' }, E.DEFAULT_CONFIG, null, null, [], [], mats).categorias.social;
  const um = ped(1), dez = ped(10);
  assert.equal(um.kitSocial, 1); assert.equal(um.precoKit, um.unit); assert.ok(Math.abs(um.preco - um.unit) < 0.011);
  assert.equal(dez.kitSocial, 10); assert.ok(dez.precoKit > 0);
});

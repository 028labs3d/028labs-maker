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
  assert.ok(r.categorias.minima.faixa.de < r.categorias.minima.preco && r.categorias.minima.faixa.ate === r.categorias.social.unit);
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
  assert.equal(r.categorias.minima.preco, 67.6);      // 4 × 16,90
  assert.ok(r.categorias.minima.preco >= r.categorias.minima.pricing.precoMinimo);
  assert.deepEqual(r.categorias.minima.faixa, { de: 15.9, ate: 17.9 }); // piso 34,20 ÷ 0,57 ÷ 4 = 15,00 → 15,90 até redes sociais 17,90
  assert.equal(r.categorias.ecommerce.precoAnuncio, 29.9); // R$31,07 por anúncio: unidade 1 → desce para 29,90 (piso 27,77)
  assert.ok(r.categorias.ecommerce.preco >= r.categorias.ecommerce.pricing.precoMinimo);
  assert.ok(r.categorias.social.b.lucro > 0);
  assert.ok(r.categorias.social.preco >= r.categorias.social.pricing.precoMinimo);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/engine.js';

test('autotestes originais da calculadora 028Labs (todos passam)', () => {
  const falhas = E.runSelfTests().filter(t => !t.pass);
  assert.deepEqual(falhas, []);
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
  assert.equal(r.categorias.minima.preco, 71.6);
  assert.equal(r.categorias.ecommerce.precoAnuncio, 34.9);
  assert.ok(r.categorias.social.b.lucro > 0);
  assert.ok(r.categorias.social.preco >= r.categorias.social.pricing.precoMinimo);
});

// Demonstração da landing: o mesmo motor da plataforma, com os parâmetros padrão.
import { calcPedidoCore, DEFAULT_CONFIG, fmtR } from './engine.js';

const $ = id => document.getElementById(id);
const num = id => Math.max(0, parseFloat($(id).value) || 0);

function atualizar() {
  const qtd = Math.max(1, Math.floor(num('d-qtd')));
  const mat = { pesoRolo: 1000, precoRolo: num('d-rolo') };
  const p = { quantidade: qtd, materialId: 'demo', peso: num('d-peso'), tempoImpressao: num('d-tempo'),
    maoObraValor: 0, extrasItens: [], categoriaVenda: 'social' };
  const r = calcPedidoCore(p, DEFAULT_CONFIG, mat, null, [], [], []);
  const s = r.categorias.social;
  $('demo-out').innerHTML = `
    <div class="kv"><span>Custo total de produção</span><b>${fmtR(r.custoTotal)}</b></div>
    <div class="kv"><span>Custo por peça</span><b>${fmtR(r.custoTotal / qtd)}</b></div>
    <div class="kv"><span>Preço sugerido por peça</span><b class="result-big">${fmtR(s.unit)}</b></div>
    <div class="kv"><span>Lucro líquido do pedido</span><b>${fmtR(s.b.lucro)}</b></div>`;
}
$('demo-form').addEventListener('input', atualizar);
atualizar();

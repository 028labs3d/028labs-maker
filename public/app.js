// Painel do MakerLab. Toda autorização real está no banco (RLS + funções); aqui é só interface.
import { sb, configured, esc, msgErro, toast } from './sb.js';
import * as E from './engine.js';
import * as N from './negocio.js';
import { MARCAS, ML_EMBLEMA } from './marcas.js';
const { fmtR, fmtP } = E;

const S = { hist: { busca: '', status: '', ordem: 'recentes' }, user: null, profile: null, settings: {}, materials: [], printers: [], calcs: [], draft: null, editId: null, editRow: null, admin: null, route: 'visao' };
const view = document.getElementById('view');
const LIM = { calculations: 10, materials: 3, printers: 1 };   // espelho dos limites do banco (só para exibição)
const NOME_CAT = { social: 'Redes sociais', minima: 'Preço mínimo', ecommerce: 'Marketplace' };
// shortcut: cliente/data/status/observações/preço travado vivem em calculations.input (jsonb), sem coluna própria; filtrar por status no banco ou fazer relatórios exige promover a coluna (migração 002).
const STATUS = ['Orçamento', 'Aprovado', 'Em produção', 'Finalizado', 'Em estoque', 'Entregue', 'Cancelado'];
const STATUS_TRAVA = ['Aprovado', 'Em produção', 'Finalizado', 'Em estoque', 'Entregue']; // a partir daqui o preço combinado não muda mais ('Em estoque' = lote produzido para vender aos poucos)
const hoje = () => new Date().toISOString().slice(0, 10);
const horasTotais = d => num(d.dias) * 24 + num(d.horas) + num(d.minutos) / 60;
const fmtH = h => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`; };
const HEX = /^#[0-9a-f]{6}$/i;
// Cor do cartão do marketplace: a escolhida no canal ou a da marca (Mercado Livre amarelo, demais laranja).
// cores oficiais: Mercado Livre amarelo (texto no azul da marca, ver textoSobre), Shopee laranja; demais canais grafite
const corCanal = ch => { const t = `${ch?.id || ''} ${ch?.nome || ''}`;
  return HEX.test(ch?.cor || '') ? ch.cor : /mercado\s*livre|mercadolivre/i.test(t) ? '#ffe600' : /shopee/i.test(t) ? '#ee4d2d' : /tiktok/i.test(t) ? '#000000' : '#1c1b19'; };
// Acento de cada canal: par de cores do degradê (cor da marca → segunda cor da marca).
const ACENTO_DIRETA = ['#833ab4', '#e1306c']; // Instagram: roxo → rosa
const acento = ch => { const t = `${ch?.id || ''} ${ch?.nome || ''}`;
  if (HEX.test(ch?.cor || '')) return [ch.cor, ch.cor];
  return /mercado\s*livre|mercadolivre/i.test(t) ? ['#ffe600', '#3483fa'] : /shopee/i.test(t) ? ['#ee4d2d', '#ff7337'] : /tiktok/i.test(t) ? ['#25f4ee', '#fe2c55'] : ['#475569', '#1c1b19']; };
const iconeCanal = ch => { const t = `${ch?.id || ''} ${ch?.nome || ''}`; return /mercado\s*livre|mercadolivre/i.test(t) ? 'ml' : /shopee/i.test(t) ? 'shopee' : /tiktok/i.test(t) ? 'tiktok' : 'loja'; };
const svg = d => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const logo = d => `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
const ICONES = {
  direta: `<span class="duo">${logo(MARCAS.instagram)}${logo(MARCAS.whatsapp)}</span>`,
  shopee: logo(MARCAS.shopee),
  ml: ML_EMBLEMA,
  tiktok: logo(MARCAS.tiktok),
  loja: svg('<path d="M4 9h16l-1-4H5L4 9Z"/><path d="M5 9v10h14V9M9 19v-5h6v5"/>'),
};
const textoSobre = hex => { const n = parseInt(hex.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255) > 150 ? '#2d3277' : '#ffffff'; };
// CSP bloqueia style="" no HTML: as cores vão em data-cor e são aplicadas pelo JS (CSSOM é permitido).
const pct = v => Math.min(100, Math.max(0, +v || 0)) + '%';
const pintar = () => (document.querySelectorAll('[data-h]').forEach(e => { e.style.height = pct(e.dataset.h); }),
  document.querySelectorAll('[data-w]').forEach(e => { e.style.width = pct(e.dataset.w); }),
  document.querySelectorAll('[data-left]').forEach(e => { e.style.left = pct(e.dataset.left); }),
  document.querySelectorAll('[data-acc]').forEach(e => { const [a, b] = e.dataset.acc.split(' '); if (HEX.test(a) && HEX.test(b)) { e.style.setProperty('--acc', a); e.style.setProperty('--acc2', b); } }), // cor do canal só no ícone; destaque da interface é o azul primário
  document.querySelectorAll('[data-cor]').forEach(e => { if (HEX.test(e.dataset.cor)) { e.style.setProperty('--cor', e.dataset.cor); e.style.setProperty('--txt', textoSobre(e.dataset.cor)); e.style.setProperty('--cor2', textoSobre(e.dataset.cor) !== '#ffffff' ? '#ffffff' : parseInt(e.dataset.cor.slice(1), 16) < 0x202020 ? '#5a5a5a' : '#000000'); } }));
// Tabelas viram cartões no celular: cada célula recebe o título da sua coluna.
const rotular = root => root.querySelectorAll('table').forEach(t => { const h = [...t.querySelectorAll('thead th')].map(x => x.textContent.trim()); t.querySelectorAll('tbody tr').forEach(tr => [...tr.children].forEach((td, i) => { td.dataset.label = h[i] || ''; })); });
const SEC_KEY = 'maker_secoes_fechadas';
const fechadas = () => { try { return JSON.parse(localStorage.getItem(SEC_KEY) || '[]'); } catch { return []; } };
const secao = (id, titulo, corpo, cls = 'card') => `<details class="${cls} sec" data-sec="${id}"${fechadas().includes(id) ? '' : ' open'}><summary><h3>${titulo}</h3></summary>${corpo}</details>`;
const ultimoMatKey = () => 'maker_ultimo_mat_' + S.user.id;
const ultimoMat = () => { try { const id = localStorage.getItem(ultimoMatKey()); return S.materials.some(m => m.id === id) ? id : S.materials[0]?.id || ''; } catch { return S.materials[0]?.id || ''; } };
// Valores de referência (variam por categoria, preço e logística): o maker confere no simulador do ML e edita.
// freteAPartir/freteVendedor: envio pago pelo vendedor a partir desse preço do anúncio (frete grátis do ML).
// Referência dez/2026 (fontes secundárias; conferir no simulador oficial): abaixo de R$12,50 o custo fixo é metade do preço;
// R$12,50–29 R$6,25; R$29–50 R$6,50; R$50–79 R$6,75; a partir de R$79 sem custo fixo (frete grátis por conta do vendedor).
const faixasML = c => [{ de: 0, comissao: c, taxaFixa: 0, taxaPct: 0.5 }, { de: 12.5, comissao: c, taxaFixa: 6.25 }, { de: 29, comissao: c, taxaFixa: 6.5 }, { de: 50, comissao: c, taxaFixa: 6.75 }, { de: 79, comissao: c, taxaFixa: 0 }];
const ML_PREMIUM = { id: 'canal-mercadolivre-premium', nome: 'Mercado Livre Premium', comissao: 0.17, faixas: faixasML(0.17), freteAPartir: 79, freteVendedor: 0 };
// Shopee: abaixo de R$9 a tarifa fixa vira metade do preço (no lugar dos R$4,50); a partir de R$500 sem regra confirmada (segue a última faixa).
const DEFAULT_CANAIS = [
  { id: 'canal-shopee', nome: 'Shopee', comissao: 0.20, faixas: [{ de: 0, comissao: 0.20, taxaFixa: 0, taxaPct: 0.5 }, ...E.FAIXAS_SHOPEE_2026.map(f => f.de === 0 ? { ...f, de: 9 } : f)] },
  { id: 'canal-mercadolivre', nome: 'Mercado Livre Clássico', comissao: 0.12, faixas: faixasML(0.12), freteAPartir: 79, freteVendedor: 0 },
  ML_PREMIUM,
];
// TikTok Shop (referência dez/2026, a conferir na central do vendedor): abaixo de R$50 10% + R$4; a partir de R$50 6% + R$6.
// A comissão já inclui 6% do Programa de Frete (SFP); o teto de R$50 do SFP vira a última faixa (6% de R$833,34 = R$50).
const TIKTOK = { id: 'canal-tiktok', nome: 'TikTok Shop', comissao: 0.16, nota: 'Comissão inclui 6% do Programa de Frete (SFP), com teto de R$ 50. Sem SFP, tire 6 pontos de cada faixa e apague a última.',
  faixas: [{ de: 0, comissao: 0.16, taxaFixa: 4 }, { de: 50, comissao: 0.12, taxaFixa: 6 }, { de: 833.34, comissao: 0.06, taxaFixa: 56 }] };
DEFAULT_CANAIS.push(TIKTOK);
// Canais salvos antes do TikTok Shop ganham o canal uma vez (só em memória; grava no próximo salvamento).
function atualizarCanaisTikTok(lista) {
  if (S.settings.tiktokAdicionado) return lista;
  S.settings.tiktokAdicionado = true;
  return lista.some(c => c.id === TIKTOK.id) || lista.length >= 20 ? lista : [...lista, TIKTOK];
}
// Ads e afiliado/criador: % extra sobre a venda, por canal, somado à comissão de todas as faixas no motor.
const extraCanal = ch => Math.min(0.5, Math.max(0, +ch?.percExtra || 0));
const maiorCom = ch => E.maiorComissaoCanal(ch) + extraCanal(ch);
// Canais salvos antes da divisão Clássico/Premium: o "Mercado Livre" vira Clássico (taxas preservadas) e o
// Premium entra logo depois. Só em memória; fica gravado no próximo salvamento das configurações.
function atualizarCanaisML(lista) {
  if (S.settings.mlModalidades || !lista.some(c => c.id === 'canal-mercadolivre')) return lista;
  S.settings.mlModalidades = true;
  return lista.flatMap(c => c.id !== 'canal-mercadolivre' ? [c]
    : [{ freteAPartir: 79, freteVendedor: 0, ...c, nome: c.nome === 'Mercado Livre' ? 'Mercado Livre Clássico' : c.nome },
       ...(lista.some(x => x.id === ML_PREMIUM.id) ? [] : [ML_PREMIUM])]);
}
const ehML = ch => /mercado\s*livre|mercadolivre/i.test(`${ch?.id || ''} ${ch?.nome || ''}`);
// Envio pago pelo vendedor: soma à taxa fixa das faixas a partir de freteAPartir (o motor cobra por anúncio).
// O valor do pedido (d.freteVendedor) substitui o padrão do canal, porque o frete varia com peso e medidas.
const envioCanal = (ch, d) => d?.freteVendedor > 0 ? d.freteVendedor : Math.max(0, +ch?.freteVendedor || 0);
function faixasComEnvio(ch, d) {
  const f = E.faixasDoCanal(ch), lim = Math.max(0, +ch.freteAPartir || 0), v = envioCanal(ch, d);
  if (!(v > 0)) return f;
  return f.flatMap((x, i) => x.de < lim && lim < (f[i + 1]?.de ?? Infinity) ? [x, { ...x, de: lim }] : [x])
    .map(x => x.de >= lim ? { ...x, taxaFixa: x.taxaFixa + v } : x);
}
// Unidade do envio pago pelo vendedor: 'anuncio' (soma à tarifa de cada anúncio, a partir de freteAPartir),
// 'pedido' (uma vez no pedido) ou 'unidade' (por peça). Os dois últimos viram custo fixo do marketplace no motor.
const UNID_FRETE = { anuncio: 'por anúncio vendido', pedido: 'por pedido', unidade: 'por peça' };
const unidFrete = ch => UNID_FRETE[ch?.freteUnidade] ? ch.freteUnidade : 'anuncio';
const freteFixoDe = (ch, d) => { const u = unidFrete(ch), v = envioCanal(ch, d); return u === 'pedido' ? v : u === 'unidade' ? v * (d.quantidade || 1) : 0; };
const ehShopee = ch => /shopee/i.test(`${ch?.id || ''} ${ch?.nome || ''}`);
// CPF com mais de 450 pedidos em 90 dias paga R$3 a mais por item vendido (anúncio) na Shopee; CNPJ e CPF abaixo disso, não.
const SHOPEE_CPF_EXTRA = 3;
const faixasDoMotor = (ch, d) => {
  const extra = ehShopee(ch) && S.settings.perfilShopee === 'cpf450' ? SHOPEE_CPF_EXTRA : 0;
  const pe = extraCanal(ch);
  const base = extra || pe ? { ...ch, faixas: E.faixasDoCanal(ch).map(f => ({ ...f, taxaFixa: f.taxaFixa + extra, comissao: f.comissao + pe })) } : ch;
  return unidFrete(ch) === 'anuncio' ? faixasComEnvio(base, d) : E.faixasDoCanal(base);
};
// parte de envio dentro da taxa fixa calculada pelo motor (para mostrar separado)
const envioDe = (b, ch, d) => { if (unidFrete(ch) !== 'anuncio') return 0; const v = envioCanal(ch, d), t = b.faixa?.taxaFixa || 0; return v > 0 && t > 0 && b.faixa.de >= (+ch?.freteAPartir || 0) ? b.taxaFixaV * Math.min(1, v / t) : 0; };
// Grupos do formulário de parâmetros (a ordem aqui é a ordem na tela)
const GRUPOS_PARAMS = [
  ['Margens de lucro', 'Quanto do preço é lucro de verdade, depois de pagar tudo.', ['percMargem', 'percMargemMinima', 'percMargemMarketplace', 'percMargemMinimaMarketplace']],
  ['Impostos e operação', 'Percentuais tirados do preço de venda.', ['percImpostos', 'percOperacional']],
  ['Custos do negócio', 'O que entra no custo de produção, além de filamento e energia.', ['custosIndiretosHora', 'maoObraPadrao', 'percPerdas', 'percFalha']],
  ['Energia e impressora de referência', 'Usados quando o orçamento não escolhe uma impressora cadastrada.', ['precoKWh', 'potenciaPadraoW', 'valorImpressoraPadrao', 'vidaUtilPadrao', 'manutencaoMensalPadrao', 'horasMesPadrao']],
  ['Descontos', 'Preço mínimo para negociação e atacado nas vendas diretas.', ['descMinima', 'descAtacado', 'atacadoQtdMin']],
  ['Barra de ajuste do preço', 'Até onde a barra da calculadora deixa subir ou descer o preço.', ['ajusteMaxPct', 'ajusteAbaixoPisoPct']],
];
// Mesma regra para o formulário e a configuração rápida; null = válido
function validarParams(c) {
  const maior = Math.max(0, ...canais().map(maiorCom));
  if (E.somaPercentuais(c, 0) >= 1) return 'Vendas diretas: impostos + operação + margem passam de 100%. Reduza algum percentual.';
  if (E.somaPercentuais(E.cfgMarketplace(c), maior) >= 1) return 'Marketplace: impostos + operação + maior comissão + margem passam de 100%. Reduza algum percentual.';
  if (c.percMargemMinima > c.percMargem) return 'Vendas diretas: a margem mínima não pode ser maior que a margem desejada.';
  if (c.percMargemMinimaMarketplace > c.percMargemMarketplace) return 'Marketplace: a margem mínima não pode ser maior que a margem desejada.';
  if (!(c.percMargemMinima > 0) || !(c.percMargemMinimaMarketplace > 0)) return 'A margem mínima precisa ser maior que zero, senão o piso deixa de proteger o lucro.';
  return null;
}
// "R$ 10 de custo vira R$ X": traduz margem em markup para quem não é da área
function textoMarkup(c) {
  const mkD = N.markup(c), mkM = N.markup(c, Math.max(0, ...canais().map(maiorCom)), c.percMargemMarketplace);
  const x = v => v ? `${v.toFixed(2).replace('.', ',')}×` : 'impossível';
  return `Com esses números, o preço fica em cerca de <b>${x(mkD)}</b> o custo de produção nas vendas diretas e <b>${x(mkM)}</b> no marketplace de maior comissão. Exemplo: uma peça que custa R$ 10 fica com preço de vitrine de <b>${mkD ? fmtR(E.arredondar90(10 * mkD, 0)) : '—'}</b> nas redes sociais (calculado: ${mkD ? fmtR(10 * mkD) : '—'}). Margem é a parte do preço que sobra como lucro. Markup é por quanto você multiplica o custo.`;
}
// [chave, rótulo, tipo, dica] — tipo: pct (mostrado em %), brl, num
const PARAMS = [
  ['precoKWh', 'Energia (R$ por kWh)', 'brl', 'Total da conta de luz ÷ kWh consumidos.'],
  ['custosIndiretosHora', 'Custos indiretos (R$ por hora de impressão)', 'brl', 'Internet, software, aluguel… ÷ horas produtivas do mês.'],
  ['maoObraPadrao', 'Mão de obra padrão por cálculo (R$)', 'brl', 'Preenche novos cálculos; ajuste em cada um.'],
  ['percPerdas', 'Perda de material', 'pct', 'Purga, suportes, brim e sobras.'],
  ['percFalha', 'Reserva para falhas', 'pct', 'Reimpressões. Incide só sobre custos produtivos.'],
  ['percImpostos', 'Impostos', 'pct', 'Sobre o preço de venda (ex.: DAS do MEI/Simples).'],
  ['percOperacional', 'Operação', 'pct', 'Reserva sobre a venda para o trabalho de rotina de todo pedido (fatiar, tirar da mesa, embalar, atender). Mão de obra específica de um pedido (pintura, montagem) vai no campo Mão de obra do orçamento, não aqui.'],
  ['percMargem', 'Margem desejada — vendas diretas', 'pct', 'Lucro líquido em redes sociais e WhatsApp.'],
  ['percMargemMinima', 'Margem mínima — vendas diretas', 'pct', 'Define o piso de segurança.'],
  ['percMargemMarketplace', 'Margem desejada — marketplace', 'pct', 'Costuma ser menor que a das vendas diretas, porque a comissão já pesa no preço e o comprador compara anúncios.'],
  ['percMargemMinimaMarketplace', 'Margem mínima — marketplace', 'pct', 'Piso de segurança dos anúncios.'],
  ['descMinima', 'Desconto do preço mínimo no marketplace', 'pct', 'Nas vendas diretas, o preço de negociação é o menor valor que ainda dá a margem mínima.'],
  ['ajusteMaxPct', 'Máximo da barra (% do preço sugerido)', 'int', 'Padrão 200: a barra vai até o dobro do sugerido. Entre 100 e 500.'],
  ['ajusteAbaixoPisoPct', 'Mínimo da barra (% abaixo do piso)', 'int', 'Padrão 10: a barra desce até 10% abaixo do piso de segurança. Entre 0 e 50.'],
  ['descAtacado', 'Desconto de atacado', 'pct', 'Aplicado nas vendas diretas a partir da quantidade abaixo.'],
  ['atacadoQtdMin', 'Atacado a partir de (peças)', 'num', '0 desliga o atacado.'],
  ['potenciaPadraoW', 'Impressora de referência: potência média (W)', 'num', 'Usada quando o orçamento não escolhe impressora.'],
  ['valorImpressoraPadrao', 'Impressora de referência: valor (R$)', 'brl', ''],
  ['vidaUtilPadrao', 'Impressora de referência: vida útil (horas)', 'num', ''],
  ['manutencaoMensalPadrao', 'Impressora de referência: manutenção/mês (R$)', 'brl', ''],
  ['horasMesPadrao', 'Impressora de referência: horas imprimindo/mês', 'num', ''],
];

// ---------- utilidades ----------
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) && n > 0 ? n : 0; };
const r2 = v => Math.round(v * 100) / 100;
const uid = () => Math.random().toString(36).slice(2, 10);
const fmtData = iso => new Date(iso).toLocaleDateString('pt-BR');
const isPro = () => S.profile.plan === 'pro' && (!S.profile.plan_expires_at || new Date(S.profile.plan_expires_at) > new Date());
const ok = r => { if (r.error) throw r.error; return r.data; };
const cfg = () => { // só chaves conhecidas, no tipo do padrão: params vêm do banco ou de um backup importado e vão para value=""
  const p = S.settings.params && typeof S.settings.params === 'object' ? S.settings.params : {};
  return Object.fromEntries(Object.entries(E.DEFAULT_CONFIG).map(([k, def]) => [k, !(k in p) ? def
    : typeof def === 'number' ? (Number.isFinite(+p[k]) ? +p[k] : def) : typeof def === 'boolean' ? !!p[k] : def]));
};
const canais = () => Array.isArray(S.settings.canais) ? (S.settings.canais = atualizarCanaisTikTok(atualizarCanaisML(S.settings.canais))) : DEFAULT_CANAIS;
const extras = () => Array.isArray(S.settings.extras) ? S.settings.extras : [];
const matE = m => ({ id: m.id, nome: m.nome, tipo: m.tipo, pesoRolo: +m.peso_rolo, precoRolo: +m.preco_rolo });
const impE = i => i && ({ id: i.id, nome: i.nome, potencia: +i.potencia, valorAquisicao: +i.valor_aquisicao, vidaUtil: +i.vida_util, manutencaoMensal: +i.manutencao_mensal, horasMes: +i.horas_mes });
const alerta = (t, k = 'err') => `<div class="alert ${k}">${esc(t)}</div>`;
const planBadge = () => `${isPro() ? '<span class="badge pro">Pro</span>' : '<span class="badge">Free</span>'}${S.profile.is_beta ? ' <span class="badge beta">Beta</span>' : ''}`;
async function acao(btn, fn) {
  const txt = btn?.textContent;
  if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); if (btn.type === 'submit') btn.textContent = 'Salvando…'; }
  try { await fn(); } catch (e) { toast(msgErro(e)); } finally { if (btn && btn.isConnected) { btn.disabled = false; btn.removeAttribute('aria-busy'); btn.textContent = txt; } }
}

// ---------- rascunho do cálculo ----------
function emptyDraft() {
  return { nome: '', quantidade: 1, materiaisItens: [{ lineId: uid(), materialId: ultimoMat(), peso: 0 }],
    impressoraId: S.printers.some(i => i.id === S.settings.impressoraPadraoId) ? S.settings.impressoraPadraoId : S.printers[0]?.id || '', dias: 0, horas: 0, minutos: 0,
    usaLote: false, capacidadeFornada: 0, modoProducao: 'sobDemanda', completarFornada: false, pesoFornadaParcialOverride: 0, tempoFornadaParcial: 0,
    pecasPorAnuncio: 1, pecasPorKitSocial: 1, maoObraValor: cfg().maoObraPadrao || 0, extrasItens: [],
    canalVendaId: canais()[0]?.id || '', categoriaVenda: 'social', descontoComercial: 0, freteCliente: 0, freteVendedor: 0, acrescimoPeca: 0,
    cliente: '', data: hoje(), status: 'Orçamento', prazoEntrega: '', observacoes: '', precoTravado: null };
}
function normalizeDraft(d) {
  const base = emptyDraft();
  const x = { ...base, ...(d && typeof d === 'object' ? d : {}) };
  x.materiaisItens = Array.isArray(x.materiaisItens) ? x.materiaisItens : base.materiaisItens;
  x.extrasItens = Array.isArray(x.extrasItens) ? x.extrasItens : [];
  if (!Object.hasOwn(NOME_CAT, x.categoriaVenda)) x.categoriaVenda = 'social';
  if (!STATUS.includes(x.status)) x.status = 'Orçamento';
  x.precoAjuste = x.precoAjuste && ['social', 'ecommerce'].includes(x.precoAjuste.categoria) && num(x.precoAjuste.unit) > 0 ? { categoria: x.precoAjuste.categoria, unit: num(x.precoAjuste.unit), ...(num(x.precoAjuste.kit) > 0 ? { kit: num(x.precoAjuste.kit) } : {}) } : null;
  x.vendas = (Array.isArray(x.vendas) ? x.vendas : []).filter(v => v && typeof v === 'object').slice(0, 100).map(v => ({ id: String(v.id || uid()).slice(0, 20),
    data: /^\d{4}-\d{2}-\d{2}$/.test(v.data) ? v.data : hoje(), qtd: Math.max(1, Math.floor(num(v.qtd))) || 1, valor: num(v.valor), lucro: num(v.lucro), extra: num(v.extra),
    canal: String(v.canal || 'direta').slice(0, 60), canalNome: String(v.canalNome || '').slice(0, 40), cliente: String(v.cliente || '').slice(0, 80) }));
  // O rascunho vem do localStorage, do banco ou de um backup importado: números viram números antes de ir para o HTML.
  ['dias', 'horas', 'minutos', 'maoObraValor', 'descontoComercial', 'freteCliente', 'freteVendedor', 'acrescimoPeca', 'capacidadeFornada', 'pesoFornadaParcialOverride', 'tempoFornadaParcial'].forEach(k => { x[k] = num(x[k]); });
  ['quantidade', 'pecasPorAnuncio', 'pecasPorKitSocial'].forEach(k => { x[k] = Math.max(1, Math.floor(num(x[k]))) || 1; });
  ['nome', 'cliente', 'prazoEntrega', 'observacoes', 'data', 'impressoraId', 'canalVendaId'].forEach(k => { x[k] = String(x[k] ?? ''); });
  x.usaLote = !!x.usaLote; x.completarFornada = !!x.completarFornada;
  x.modoProducao = x.modoProducao === 'compartilhado' ? 'compartilhado' : 'sobDemanda';
  x.materiaisItens = x.materiaisItens.filter(it => it && typeof it === 'object').map(it => ({ lineId: String(it.lineId || uid()), materialId: String(it.materialId || ''), peso: num(it.peso) }));
  x.extrasItens = x.extrasItens.filter(it => it && typeof it === 'object').map(it => ({ lineId: String(it.lineId || uid()), extraId: String(it.extraId || ''), quantidade: num(it.quantidade) }));
  const t = x.precoTravado;
  x.precoTravado = t && typeof t === 'object' && num(t.total) > 0 ? { total: num(t.total), precoBase: num(t.precoBase) || num(t.total),
    categoria: Object.hasOwn(NOME_CAT, t.categoria) ? t.categoria : 'social', data: /^\d{4}-\d{2}-\d{2}$/.test(t.data) ? t.data : hoje() } : null;
  return x;
}
// Rascunho local por usuário: o cálculo em andamento sobrevive a recarregar/fechar a aba (apagado ao sair).
const draftKey = () => 'maker_rascunho_' + S.user.id;
function guardarRascunho() { try { localStorage.setItem(draftKey(), JSON.stringify({ draft: S.draft, editId: S.editId })); } catch { /* armazenamento cheio/bloqueado: segue sem rascunho */ } }
function apagarRascunho() { try { localStorage.removeItem(draftKey()); } catch { /* idem */ } }
function restaurarRascunho() {
  try {
    const g = JSON.parse(localStorage.getItem(draftKey()) || 'null');
    if (g && g.draft) { S.draft = normalizeDraft(g.draft); S.editId = S.calcs.some(c => c.id === g.editId) ? g.editId : null; }
  } catch { apagarRascunho(); }
}
// Tudo que impede salvar, em linguagem do maker (mesmas regras do app original).
// O rascunho fica salvo no navegador; só pergunta antes de TROCAR o orçamento aberto por outro.
const descartar = () => !S.sujo || confirm('Este orçamento tem alterações não salvas. Descartar e continuar?');
function errosCalc(d, r) {
  const e = [];
  if (!d.nome.trim()) e.push('Dê um nome à peça ou pedido.');
  if (!d.materiaisItens.some(it => it.materialId && it.peso > 0)) e.push('Informe pelo menos um filamento com o peso usado.');
  if (!(horasTotais(d) > 0)) e.push('Informe o tempo de impressão.');
  if (d.usaLote && !(d.capacidadeFornada > 0)) e.push('Informe quantas peças cabem em uma fornada.');
  const vendidas = (d.vendas || []).reduce((s, v) => s + v.qtd, 0);
  if (d.quantidade < vendidas) e.push(`Já foram lançadas vendas de ${vendidas} peça(s) deste lote: a quantidade não pode ser menor que isso.`);
  const ecR = r.categorias.ecommerce;
  if (d.categoriaVenda === 'ecommerce') {
    if (E.somaPercentuais(E.cfgMarketplace(cfg()), maiorCom(canais().find(x => x.id === d.canalVendaId))) >= 1 || !ecR.pricing.pisoValido) e.push('Com as taxas deste canal e as margens do marketplace não existe preço que feche a conta: ajuste em Custos e margens.');
    if (ecR.kitIncompleto) e.push(`A quantidade (${d.quantidade}) não fecha kits de ${ecR.kit}: o último anúncio teria só ${ecR.kitIncompleto} peça(s). Use um múltiplo de ${ecR.kit} ou mude as peças por anúncio (a sobra pode virar outro orçamento).`);
  } else if (E.somaPercentuais(cfg(), 0) >= 1 || !r.categorias.social.pricing.pisoValido) e.push('Impostos + operação + margem somam 100% ou mais: ajuste em Custos e margens.');
  if (cfg().impedirPrecoAbaixoMinimo && !r.trava && r.final.abaixoMinimo) e.push('O preço fica abaixo do piso de segurança: reduza o desconto ou desligue essa trava em Custos e margens.');
  return e;
}
const EXEMPLOS = { // mesmos valores iniciais do app original (seedExample)
  materials: [{ nome: 'PLA (exemplo)', tipo: 'PLA', marca: 'Genérico', peso_rolo: 1000, preco_rolo: 100 },
              { nome: 'PETG (exemplo)', tipo: 'PETG', marca: 'Genérico', peso_rolo: 1000, preco_rolo: 120 }],
  printer: { nome: 'Bambu Lab A1 (exemplo)', potencia: 95, valor_aquisicao: 3500, vida_util: 8000, manutencao_mensal: 50, horas_mes: 180 },
  extras: [{ id: 'extra-caixa', nome: 'Caixa pequena', valor: 3.5, tipoCobranca: 'unidade' },
           { id: 'extra-saco', nome: 'Saco plástico', valor: 0.8, tipoCobranca: 'unidade' },
           { id: 'extra-cartao', nome: 'Cartão de agradecimento', valor: 1.5, tipoCobranca: 'unidade' }],
};
const botaoExemplos = () => S.materials.length ? '' : '<button class="btn sm" data-action="exemplos">Começar com exemplos</button>';
// ---------- pedido: código, texto para WhatsApp e PDF ----------
const codigo = id => id ? E.codigoPedido({ id }) : '';
const negocio = () => String(S.settings.negocio || '').trim();
// dados do negócio que saem no orçamento (PDF e WhatsApp): [chave, rótulo, máx., dica, tipo]
const ORC_CAMPOS = [
  ['documento', 'CPF ou CNPJ', 20, 'Opcional.'], ['telefone', 'WhatsApp / telefone', 30, ''],
  ['email', 'E-mail de contato', 120, '', 'email'], ['cidade', 'Cidade / UF', 60, ''],
  ['site', 'Instagram ou site', 120, 'Ex.: @minhaloja3d'],
  ['prazo', 'Prazo de produção', 60, 'Ex.: 5 dias úteis após a aprovação.'],
  ['pagamento', 'Formas de pagamento', 120, 'Ex.: Pix, cartão ou 50% de entrada.'],
  ['validade', 'Validade do orçamento (dias)', 3, 'Padrão: 7 dias.', 'number'],
];
const AVISO_NEGOCIO = ' Dica: preencha os dados do seu negócio em Custos e margens.';
const orc = k => String(S.settings.orc?.[k] ?? '').trim();
const validadeDias = () => Math.min(365, Math.max(1, parseInt(orc('validade'), 10) || 7));
const somarDias = (iso, n) => { const t = new Date(iso + 'T00:00:00'); t.setDate(t.getDate() + n); return t.toLocaleDateString('pt-BR'); };
// subtotal antes do desconto e desconto efetivo (também quando o preço está travado)
const valoresOrc = r => { const desc = r.precoBase - r.final.preco; return { subtotal: r.precoBase, desconto: desc > 0.005 ? desc : 0 }; };
const nomesMateriais = d => [...new Set(d.materiaisItens.map(it => S.materials.find(m => m.id === it.materialId)?.nome).filter(Boolean))];
const prazoDe = d => String(d.prazoEntrega || '').trim() || orc('prazo'); // prazo do pedido; sem ele, o padrão do negócio
function textoWhatsApp(d, r, cod) { // texto puro, sem emoji nem negrito: lê bem em qualquer aparelho
  const neg = negocio(), v = valoresOrc(r), q = d.quantidade, prazo = prazoDe(d), pag = orc('pagamento');
  return [
    neg ? `${neg} — Orçamento` : 'Orçamento',
    cod ? `Nº: ${cod}` : null, '',
    'Itens:',
    `• ${q}× ${d.nome || 'Peça personalizada sob encomenda'} — ${fmtR(v.subtotal / q)}`, '',
    v.desconto ? `Desconto: -${fmtR(v.desconto)}` : null,
    r.freteCliente > 0 ? `Frete: ${fmtR(r.freteCliente)}` : null,
    `Total: ${fmtR(r.totalCliente)}`,
    prazo ? `Prazo: ${prazo}` : null,
    `Validade: ${somarDias(d.data || hoje(), validadeDias())}`,
    pag ? `Pagamento: ${pag}` : null,
  ].filter(l => l !== null).join('\n').replace(/\u00a0/g, ' ');
}
async function copiar(texto) {
  try { await navigator.clipboard.writeText(texto); return true; } catch {
    const ta = document.createElement('textarea'); ta.value = texto; document.body.appendChild(ta); ta.select();
    let okc = false; try { okc = document.execCommand('copy'); } catch { /* sem área de transferência */ } ta.remove(); return okc;
  }
}
function imprimirPdf(d, r, cod) { // só dados do cliente: preço, quantidade e condições; nada de custo, margem ou comissão
  const v = valoresOrc(r), q = d.quantidade, mats = nomesMateriais(d), neg = negocio(), site = orc('site'), validoAte = somarDias(d.data, validadeDias());
  const contato = [orc('telefone'), orc('email'), orc('cidade'), orc('documento')].filter(Boolean);
  const cond = [['Validade', `${validadeDias()} dias (até ${validoAte})`], ['Prazo de entrega', prazoDe(d)], ['Formas de pagamento', orc('pagamento')]].filter(c => c[1]);
  const linha = (rot, val, cls = '') => `<tr class="${cls}"><td>${rot}</td><td class="num">${val}</td></tr>`;
  document.getElementById('print-area').innerHTML = `<div class="pdf-doc">
    <header class="pdf-head">
      <div class="pdf-emp"><div class="pdf-brand">${esc(neg || 'Seu negócio')}</div>${site ? `<div class="pdf-site">${esc(site)}</div>` : ''}
        ${contato.length ? `<div class="pdf-contato">${contato.map(esc).join(' · ')}</div>` : ''}</div>
      <div class="pdf-id"><div class="pdf-title">ORÇAMENTO</div>${cod ? `<div>Nº <b>${esc(cod)}</b></div>` : ''}<div>Emissão: <b>${fmtData(d.data + 'T00:00:00')}</b></div><div>Validade: <b>${validoAte}</b></div></div>
    </header>
    ${d.cliente ? `<section class="pdf-cli"><span class="pdf-rot">Cliente</span><b>${esc(d.cliente)}</b></section>` : ''}
    <table class="pdf-tab"><colgroup><col class="c-desc"><col class="c-qtd"><col class="c-un"><col class="c-tot"></colgroup>
      <thead><tr><th>Descrição</th><th class="ctr">Qtd.</th><th class="num">Valor unit.</th><th class="num">Total</th></tr></thead>
      <tbody><tr><td><b>${esc(d.nome || 'Peça personalizada sob encomenda')}</b><div class="pdf-sub">Impressão 3D${mats.length ? ' · ' + esc(mats.join(', ')) : ''}</div></td>
        <td class="ctr">${q}</td><td class="num">${fmtR(v.subtotal / q)}</td><td class="num">${fmtR(v.subtotal)}</td></tr></tbody></table>
    <table class="pdf-totais"><tbody>
      ${linha('Subtotal', fmtR(v.subtotal))}${v.desconto ? linha('Desconto', '-' + fmtR(v.desconto)) : ''}${r.freteCliente > 0 ? linha('Frete', fmtR(r.freteCliente)) : ''}
      ${linha('TOTAL', fmtR(r.totalCliente), 'pdf-total')}</tbody></table>
    <section class="pdf-cond"><span class="pdf-rot">Condições</span>${cond.map(([k, x]) => `<p><b>${k}:</b> ${esc(x)}</p>`).join('')}</section>
    ${d.observacoes ? `<section class="pdf-cond"><span class="pdf-rot">Observações</span><p class="pdf-obs">${esc(d.observacoes)}</p></section>` : ''}
    <footer class="pdf-foot">Obrigado pela preferência!${neg ? ` • ${esc(neg)}${site ? ` (${esc(site)})` : ''}` : ''}${isPro() ? '' : '<div class="pdf-powered">Powered by MakerLab</div>'}</footer></div>`;
  // título vira o nome sugerido do arquivo; sem o título "Painel - MakerLab" e a URL do app
  const titulo = document.title; document.title = ['Orcamento', cod, d.cliente].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|]/g, '');
  window.addEventListener('afterprint', () => { document.title = titulo; }, { once: true });
  window.print();
}
const pedidoDe = id => { const c = S.calcs.find(x => x.id === id); if (!c) return null; const d = normalizeDraft(structuredClone(c.input)); if (!c.input?.data) d.data = c.created_at.slice(0, 10); return d; };
function calcular(d) {
  const p = { ...d, tempoImpressao: horasTotais(d) };
  const canaisMotor = canais().map(ch => ({ ...ch, faixas: faixasDoMotor(ch, d) }));
  const chEcom = canais().find(x => x.id === d.canalVendaId) || canais()[0];
  p.freteVendedorFixo = chEcom ? freteFixoDe(chEcom, d) : 0;
  return E.calcPedidoCore(p, cfg(), null, impE(S.printers.find(i => i.id === d.impressoraId)), extras(), canaisMotor, S.materials.map(matE));
}
function lerFormCalc(form) {
  const fd = new FormData(form), d = S.draft;
  d.nome = String(fd.get('nome') || '').slice(0, 120);
  d.quantidade = Math.max(1, Math.floor(num(fd.get('quantidade'))) || 1);
  ['dias', 'horas', 'minutos', 'maoObraValor', 'descontoComercial', 'freteCliente', 'freteVendedor', 'acrescimoPeca'].forEach(k => { d[k] = num(fd.get(k)); });
  d.pecasPorAnuncio = Math.max(1, Math.floor(num(fd.get('pecasPorAnuncio'))) || 1);
  d.pecasPorKitSocial = Math.max(1, Math.floor(num(fd.get('pecasPorKitSocial'))) || 1);
  d.usaLote = fd.get('usaLote') === 'on';
  if (form.elements.capacidadeFornada) { // campos de fornada só existem com o modo ligado; desligar não apaga os valores
    d.capacidadeFornada = Math.floor(num(fd.get('capacidadeFornada')));
    d.modoProducao = fd.get('modoProducao') === 'compartilhado' ? 'compartilhado' : 'sobDemanda';
  }
  if (form.elements.pesoFornadaParcialOverride) {
    d.completarFornada = fd.get('completarFornada') === 'on';
    d.pesoFornadaParcialOverride = num(fd.get('pesoFornadaParcialOverride'));
    d.tempoFornadaParcial = num(fd.get('tempoFornadaParcial'));
  }
  d.impressoraId = String(fd.get('impressoraId') || '');
  d.canalVendaId = String(fd.get('canalVendaId') || '');
  const novaCat = String(fd.get('categoriaVenda') || d.categoriaVenda);
  if (novaCat !== d.categoriaVenda) d.precoAjuste = null; // trocar cheio/negociação volta ao preço sugerido
  d.categoriaVenda = novaCat;
  d.cliente = String(fd.get('cliente') || '').slice(0, 120);
  d.data = /^\d{4}-\d{2}-\d{2}$/.test(fd.get('data')) ? fd.get('data') : hoje();
  d.status = STATUS.includes(fd.get('status')) ? fd.get('status') : 'Orçamento';
  d.prazoEntrega = String(fd.get('prazoEntrega') || '').slice(0, 60);
  d.observacoes = String(fd.get('observacoes') || '').slice(0, 1000);
  d.materiaisItens.forEach(it => { it.materialId = String(fd.get('mat-' + it.lineId) || ''); it.peso = num(fd.get('peso-' + it.lineId)); });
  d.extrasItens.forEach(it => { it.extraId = String(fd.get('extra-' + it.lineId) || ''); it.quantidade = num(fd.get('eqtd-' + it.lineId)); });
}

function formFaixas(ch) {
  const linhas = [...E.faixasDoCanal(ch), {}, {}];
  return `<form data-form="faixas" id="form-faixas" class="sub-form mt" novalidate><h3>Editar ${esc(ch.nome)}</h3>
    <div class="grid g2"><div><label for="f-nome">Nome</label><input id="f-nome" name="nome" maxlength="40" value="${esc(ch.nome)}" required></div>
      <div><label for="f-cor">Cor do cartão de preço</label><input id="f-cor" name="cor" type="color" value="${corCanal(ch)}"></div></div>
    <div class="table-wrap mt"><table><thead><tr><th>Preço do anúncio a partir de (R$)</th><th>Comissão (%)</th><th>Taxa fixa por venda (R$)</th><th>Tarifa % do preço</th></tr></thead><tbody>
    ${linhas.map((f, i) => `<tr><td><input name="de-${i}" type="number" min="0" step="0.01" value="${i === 0 ? 0 : f.de ?? ''}"${i === 0 ? ' readonly' : ''} aria-label="Faixa ${i + 1}: a partir de R$"></td>
      <td><input name="com-${i}" type="number" min="0" max="90" step="0.1" value="${f.comissao != null ? r2(f.comissao * 100) : ''}" aria-label="Faixa ${i + 1}: comissão %"></td>
      <td><input name="taxa-${i}" type="number" min="0" step="0.01" value="${f.taxaFixa ?? ''}" aria-label="Faixa ${i + 1}: taxa fixa R$"></td>
      <td><input name="pct-${i}" type="number" min="0" max="90" step="0.1" value="${f.taxaPct ? r2(f.taxaPct * 100) : ''}" aria-label="Faixa ${i + 1}: tarifa em % do preço"></td></tr>`).join('')}
    </tbody></table></div>
    <p class="small muted">A primeira faixa começa em R$ 0. Linhas em branco são ignoradas; esvazie uma linha para removê-la. "Tarifa % do preço" serve para regras como "abaixo de R$ 12,50 o custo fixo é metade do preço" (50).</p>
    <div class="grid g2"><div><label for="f-fretea">Envio pago por você a partir de (R$) <span class="hint">Preço do anúncio a partir do qual você paga o envio (frete grátis). Vazio ou 0 = em qualquer preço.</span></label><input id="f-fretea" name="freteAPartir" type="number" min="0" step="0.01" value="${ch.freteAPartir || ''}"></div>
      <div><label for="f-fretev">Valor do envio por venda (R$) <span class="hint">Padrão do canal. Cada orçamento pode informar outro valor, conforme peso e medidas.</span></label><input id="f-fretev" name="freteVendedor" type="number" min="0" step="0.01" value="${ch.freteVendedor || ''}"></div>
      <div><label for="f-extra">Ads e afiliado (% da venda) <span class="hint">Tráfego pago e comissão de afiliado/criador neste canal (ex.: TikTok). Soma à comissão em todas as faixas.</span></label><input id="f-extra" name="percExtra" type="number" min="0" max="50" step="0.5" value="${ch.percExtra ? r2(ch.percExtra * 100) : ''}"></div>
      <div><label for="f-freteu">O envio é cobrado <span class="hint">Por anúncio: soma à tarifa de cada anúncio vendido (respeita o "a partir de"). Por pedido: uma vez no pedido. Por peça: multiplica pela quantidade.</span></label><select id="f-freteu" name="freteUnidade">${Object.entries(UNID_FRETE).map(([v, l]) => `<option value="${v}"${unidFrete(ch) === v ? ' selected' : ''}>${l}</option>`).join('')}</select></div></div>
    <div class="row"><button class="btn" type="submit">Salvar canal</button><button type="button" class="btn ghost" data-action="cancelar-canal">Cancelar</button></div></form>`;
}

// ---------- configuração rápida (assistente) ----------
const WIZ_PASSOS = ['Energia', 'Impressora', 'Custos fixos', 'Formalização', 'Objetivo', 'Revisão'];
function iniciarWiz() {
  const c = cfg(), prox = (obj, campo, v) => Object.entries(obj).reduce((a, [k, x]) => Math.abs(x[campo] - v) < Math.abs(obj[a][campo] - v) ? k : a, Object.keys(obj)[0]);
  const regime = c.percImpostos > 0 ? 'simples' : S.settings.perfilShopee === 'cnpj' ? 'mei' : 'informal';
  const horasSemana = Math.round((c.horasMesPadrao || 150) / 4.33);
  S.wiz = { passo: 0, r: { kwh: c.precoKWh, conta: '', kwhConta: '', horasSemana, regime, cpf450: S.settings.perfilShopee === 'cpf450',
    custosFixos: Math.max(0, Math.round((c.custosIndiretosHora || 0) * horasSemana * 4.33 - N.REGIMES[regime].dasMensal)),
    impressora: prox(N.PERFIS_IMPRESSORA, 'valorImpressoraPadrao', c.valorImpressoraPadrao), objetivo: prox(N.OBJETIVOS, 'percMargem', c.percMargem) } };
}
function lerWiz(form) {
  const fd = new FormData(form), r = S.wiz.r;
  ['conta', 'kwhConta', 'kwh', 'horasSemana', 'custosFixos'].forEach(k => { if (fd.has(k)) r[k] = num(fd.get(k)); });
  ['impressora', 'regime', 'objetivo'].forEach(k => { if (fd.has(k)) r[k] = fd.get(k); });
  if (form.elements.cpf450) r.cpf450 = fd.get('cpf450') === 'on';
}
const cfgWiz = () => ({ ...cfg(), ...N.configRapida(S.wiz.r).params });
function previaWiz() {
  const p = cfgWiz(), mk = N.markup(p);
  return [`Energia: <b>${fmtR(p.precoKWh)} por kWh</b>${!(S.wiz.r.conta > 0 && S.wiz.r.kwhConta > 0) && !(S.wiz.r.kwh > 0) ? ' (sugestão: média aproximada do Brasil)' : ''}.`,
    `${N.PERFIS_IMPRESSORA[S.wiz.r.impressora].nome}: ${fmtR(p.valorImpressoraPadrao)}, vida útil de ${p.vidaUtilPadrao} h, ${p.horasMesPadrao} h de impressão por mês.`,
    `Custos fixos por hora de impressão: <b>${fmtR(p.custosIndiretosHora)}</b> (${fmtR(p.custosIndiretosHora * p.horasMesPadrao)} ÷ ${p.horasMesPadrao} h).${S.wiz.r.regime === 'mei' ? ' Inclui o DAS do MEI.' : ''}`,
    N.REGIMES[S.wiz.r.regime].nota,
    mk ? `Seu preço nas redes sociais vai ficar em torno de <b>${mk.toFixed(2).replace('.', ',')}×</b> o custo de produção: uma peça que custa ${fmtR(10)} sai por cerca de <b>${fmtR(10 * mk)}</b>.` : 'Com esses percentuais não existe preço possível.',
    ''][S.wiz.passo];
}
const opcoes = (nome, obj, atual) => `<div class="opcoes">${Object.entries(obj).map(([k, o]) => `<label class="opc${atual === k ? ' sel' : ''}"><input type="radio" name="${nome}" value="${k}"${atual === k ? ' checked' : ''}><b>${esc(o.nome)}</b><span class="small muted">${esc(o.desc || o.nota || '')}</span></label>`).join('')}</div>`;
function revisaoWiz() {
  const c = cfg(), n = cfgWiz(), chaves = GRUPOS_PARAMS.flatMap(g => g[2]).filter(k => k in N.configRapida(S.wiz.r).params);
  const fmt = (k, v) => { const t = PARAMS.find(x => x[0] === k)[2]; return t === 'pct' ? fmtP(v) : t === 'brl' ? fmtR(v) : String(v); };
  const shopee = canais().find(ehShopee), ex = 20;
  const soc = E.computePricing(ex, n, E.SEM_TAXA, 1).recomendado.preco, shp = shopee ? E.computePricing(ex, E.cfgMarketplace(n), E.faixasDoCanal(shopee), 1).recomendado.preco : 0;
  return `<div class="table-wrap"><table><thead><tr><th>Parâmetro</th><th class="num">Hoje</th><th class="num">Sugerido</th></tr></thead><tbody>
    ${chaves.filter(k => Math.abs((c[k] || 0) - n[k]) > 1e-9).map(k => `<tr class="mudou"><td>${esc(PARAMS.find(x => x[0] === k)[1])}</td><td class="num">${fmt(k, c[k] || 0)}</td><td class="num"><b>${fmt(k, n[k])}</b></td></tr>`).join('')}
    </tbody></table></div>
    ${chaves.some(k => Math.abs((c[k] || 0) - n[k]) <= 1e-9) ? `<p class="small muted">Sem mudança: ${chaves.filter(k => Math.abs((c[k] || 0) - n[k]) <= 1e-9).map(k => esc(PARAMS.find(x => x[0] === k)[1])).join(', ')}.</p>` : ''}
    <div class="alert info mt">Exemplo: uma peça com custo de produção de <b>${fmtR(ex)}</b> teria preço de vitrine de <b>${fmtR(E.arredondar90(soc, 0))}</b> nas redes sociais (calculado: ${fmtR(soc)})${shp ? ` e <b>${fmtR(E.arredondar90(shp, 0))}</b> na Shopee (calculado: ${fmtR(shp)})` : ''}.</div>
    <p class="small muted">Os demais parâmetros (perdas, reserva para falhas, operação, descontos) continuam como estão. Tudo pode ser ajustado depois em Custos e margens.</p>`;
}

// ---------- painel do negócio ----------
function painelNegocio() {
  const p = N.painel(S.calcs, hoje()), c = cfg(), max = Math.max(...p.meses.map(m => m.faturamento), 1);
  const mesNome = m => new Date(m + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
  const dicas = N.dicas(p, c);
  return `<div class="card bi"><div class="main-head"><h3>Painel do negócio</h3><span class="small muted">Vendas = vendas lançadas no Histórico, ou orçamentos aprovados sem vendas lançadas</span></div>
    <div class="stats">
      <div class="stat"><div class="v">${fmtR(p.faturamento)}</div><div class="l">faturamento (${p.vendas} venda${p.vendas === 1 ? '' : 's'}, ${p.pecasVendidas} peça${p.pecasVendidas === 1 ? '' : 's'})</div></div>
      <div class="stat"><div class="v">${fmtR(p.lucro)}</div><div class="l">lucro líquido</div></div>
      <div class="stat"><div class="v">${p.margem == null ? '—' : fmtP(p.margem)}</div><div class="l">margem real média (meta ${fmtP(c.percMargem)})</div></div>
      <div class="stat"><div class="v">${fmtR(p.ticket)}</div><div class="l">ticket médio</div></div>
      <div class="stat"><div class="v">${p.conversao == null ? '—' : fmtP(p.conversao)}</div><div class="l">orçamentos que viram venda</div></div>
      <div class="stat"><div class="v">${fmtR(p.valorAberto)}</div><div class="l">em aberto (${p.abertos} orçamento${p.abertos === 1 ? '' : 's'})</div></div>
      ${p.estoque ? `<div class="stat"><div class="v">${p.estoque}</div><div class="l">peças em estoque (${fmtR(p.custoEstoque)} de custo)</div></div>` : ''}
    </div>
    <h4>Faturamento por mês</h4>
    ${p.meses.every(m => !m.faturamento) ? '<p class="bi-vazio muted">Sem vendas lançadas no período.</p>' : `<div class="bi-graf"><div class="bi-ref" aria-hidden="true"><span>${fmtR(max)}</span><span>${fmtR(max / 2)}</span></div>
    <div class="bi-bars" role="img" aria-label="Faturamento dos últimos 6 meses: ${p.meses.map(m => `${mesNome(m.mes)} ${fmtR(m.faturamento)}`).join(', ')}">
      ${p.meses.map(m => `<div class="bi-col" title="${mesNome(m.mes)}: faturamento ${fmtR(m.faturamento)} · lucro ${fmtR(m.lucro)} · ${m.n} venda(s)"><span class="small bi-val">${m.faturamento ? fmtR(m.faturamento) : ''}</span><div class="bi-track"><div class="bi-bar" data-h="${(m.faturamento / max * 100).toFixed(1)}"></div></div><span class="small">${mesNome(m.mes)}</span></div>`).join('')}
    </div></div>`}
    <details class="small"><summary>Ver em tabela</summary><div class="table-wrap"><table><thead><tr><th>Mês</th><th class="num">Vendas</th><th class="num">Faturamento</th><th class="num">Lucro</th></tr></thead><tbody>
      ${p.meses.map(m => `<tr><td>${m.mes}</td><td class="num">${m.n}</td><td class="num">${fmtR(m.faturamento)}</td><td class="num">${fmtR(m.lucro)}</td></tr>`).join('')}</tbody></table></div></details>
    <div class="grid g2 mt bi-cartoes"><div class="sub-card"><h4>Por tipo de venda</h4><div class="table-wrap"><table><thead><tr><th>Tipo</th><th class="num">Vendas</th><th class="num">Faturamento</th><th class="num">Margem</th></tr></thead><tbody>
      ${p.porCategoria.map(x => `<tr><td>${NOME_CAT[x.cat]}</td><td class="num">${x.n}</td><td class="num">${fmtR(x.faturamento)}</td><td class="num">${x.margem == null ? '—' : fmtP(x.margem)}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="sub-card"><h4>Produtos que mais dão lucro</h4>${p.top.length ? `<ol class="small">${p.top.map(t => `<li>${esc(t.nome)}: <b>${fmtR(t.lucro)}</b> (${t.n} peça${t.n === 1 ? '' : 's'})</li>`).join('')}</ol>` : '<p class="small muted">Aparece quando houver vendas.</p>'}</div></div>
    ${dicas.length ? `<div class="alert info mt"><b>O que os números dizem</b><ul>${dicas.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}</div>`;
}

// ---------- views ----------
const views = {
  visao() {
    const ult = S.calcs.slice(0, 5);
    return `
    <div class="main-head"><h1>Olá${S.profile.display_name ? ', ' + esc(S.profile.display_name) : ''}!</h1><div>${planBadge()}</div></div>
    ${S.profile.onboarded ? '' : `<div class="card onboarding"><h3>Primeiros passos</h3><ol>
      <li><a href="#/assistente">Faça a configuração rápida</a>: 5 perguntas e o app sugere energia, custos e margens.</li>
      <li>Cadastre seus <a href="#/materiais">filamentos</a> e sua <a href="#/impressoras">impressora</a>.</li>
      <li>Abra a <a href="#/calc">calculadora</a>, informe peso e tempo do fatiador e salve o cálculo.</li></ol>
      <p class="small muted">Prefere começar já calculando? Crie um filamento, uma impressora e embalagens de exemplo e depois troque pelos seus valores.</p>
      <div class="row">${botaoExemplos()}<button class="btn ghost sm" data-action="onboarded">Entendi</button></div></div>`}
    <div class="stats">
      <div class="stat"><div class="v">${S.calcs.length}${isPro() ? '' : ' / ' + LIM.calculations}</div><div class="l">cálculos salvos</div></div>
      <div class="stat"><div class="v">${S.materials.length}${isPro() ? '' : ' / ' + LIM.materials}</div><div class="l">materiais</div></div>
      <div class="stat"><div class="v">${S.printers.length}${isPro() ? '' : ' / ' + LIM.printers}</div><div class="l">impressoras</div></div>
      <div class="stat"><div class="v">${fmtP(cfg().percMargem)}</div><div class="l">margem padrão</div></div>
    </div>
    ${S.profile.onboarded && !S.settings.configRapida && !S.settings.params ? `<div class="card assist-cta"><div><h3>Seus custos ainda estão no padrão</h3><p class="small muted">Em 2 minutos a configuração rápida ajusta energia, custos fixos e margens ao seu negócio.</p></div><a class="btn" href="#/assistente">Configurar agora</a></div>` : ''}
    ${S.calcs.length ? painelNegocio() : ''}
    <div class="card"><div class="main-head"><h3>Últimos cálculos</h3><a class="btn sm" href="#/calc" data-action="novo">+ Novo orçamento</a></div>
      ${ult.length ? tabelaCalcs(ult, false) : '<p class="muted">Nenhum cálculo salvo ainda.</p>'}</div>`;
  },

  calc() {
    if (!S.draft) S.draft = emptyDraft();
    const d = S.draft;
    const cmp = (a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' });
    const grupos = {}; [...S.materials].sort((a, b) => cmp(a.nome, b.nome)).forEach(m => (grupos[m.tipo || 'Outros'] ||= []).push(m));
    const optMat = id => '<option value="">Selecione…</option>' + Object.keys(grupos).sort(cmp).map(t => `<optgroup label="${esc(t)}">${grupos[t].map(m =>
      `<option value="${esc(m.id)}"${m.id === id ? ' selected' : ''}>${esc(m.nome)}${m.marca ? ' · ' + esc(m.marca) : ''}</option>`).join('')}</optgroup>`).join('');
    const sob = d.modoProducao !== 'compartilhado';
    const optExt = id => `<option value="">Selecione…</option>` + extras().map(x => `<option value="${esc(x.id)}"${x.id === id ? ' selected' : ''}>${esc(x.nome)} (${fmtR(x.valor)}${x.tipoCobranca === 'fixo' ? ' fixo' : ' / un.'})</option>`).join('');
    return `
    <div class="main-head"><h1>${S.editId ? 'Orçamento nº ' + codigo(S.editId) : 'Novo orçamento'}</h1>
      <div class="row">${S.editId ? `<button class="btn ghost sm" data-action="duplicar" data-id="${esc(S.editId)}">Duplicar</button>` : ''}<button class="btn sm" data-action="novo">+ Novo orçamento</button></div></div>
    ${S.materials.length ? '' : `<div class="alert warn">Cadastre um filamento em <a href="#/materiais">Materiais</a> ou comece com exemplos editáveis. ${botaoExemplos()}</div>`}
    <form id="calc-form" class="calc-grid" novalidate>
      <div>
        <div class="card"><h3>Pedido</h3>
          <div class="grid g2">
            <div><label for="c-nome">Produto</label><input id="c-nome" name="nome" maxlength="120" value="${esc(d.nome)}" placeholder="Ex.: Vaso geométrico M"></div>
            <div><label for="c-qtd">Quantidade de peças</label><input id="c-qtd" name="quantidade" type="number" min="1" step="1" value="${d.quantidade}" inputmode="numeric"></div>
          </div>
          <div class="grid g2 mt">
            <div><label for="c-cli">Cliente</label><input id="c-cli" name="cliente" maxlength="120" value="${esc(d.cliente)}" autocomplete="off" placeholder="Opcional"></div>
            <div><label for="c-data">Data</label><input id="c-data" name="data" type="date" value="${esc(d.data)}"></div>
            <div><label for="c-status">Status</label><select id="c-status" name="status">${STATUS.map(x => `<option${x === d.status ? ' selected' : ''}>${x}</option>`).join('')}</select></div>
            <div><label for="c-prazo">Prazo de entrega</label><input id="c-prazo" name="prazoEntrega" maxlength="60" value="${esc(d.prazoEntrega)}" autocomplete="off" placeholder="${orc('prazo') ? 'Padrão: ' + esc(orc('prazo')) : 'Ex.: 5 dias úteis'}"></div>
          </div>
          <div class="field mt"><label for="c-obs">Observações</label><textarea id="c-obs" name="observacoes" maxlength="1000" rows="1" class="auto-alt" placeholder="Aparecem no PDF do cliente">${esc(d.observacoes)}</textarea></div></div>
        <div class="card"><div class="card-head"><h3>Material</h3><span class="badge neutro" id="mat-total">Total: ${fmtG(totalG(d))}</span></div><p class="small muted">${d.usaLote ? 'Peso de uma fornada cheia (igual ao fatiador).' : 'Peso total do pedido (igual ao fatiador).'}</p>
          ${d.materiaisItens.map(it => `<div class="line-item">
            <select name="mat-${esc(it.lineId)}" aria-label="Filamento">${optMat(it.materialId)}</select>
            <span class="com-unid"><input name="peso-${esc(it.lineId)}" type="number" min="0" step="0.01" value="${it.peso || ''}" placeholder="0,00" aria-label="Peso em gramas" inputmode="decimal"><span class="unid" aria-hidden="true">g</span></span>
            <button type="button" class="btn ghost sm" data-action="rm-mat" data-id="${esc(it.lineId)}" aria-label="Remover filamento">✕</button></div>`).join('')}
          <button type="button" class="btn ghost sm" data-action="add-mat">+ Filamento</button></div>
        <div class="card"><h3>Impressão</h3>
          <div class="field"><label><input type="checkbox" name="usaLote" data-rerender${d.usaLote ? ' checked' : ''}>Imprimo em fornadas (várias peças juntas na mesma mesa)</label></div>
          <div class="field"><label for="c-imp">Impressora</label><select id="c-imp" name="impressoraId"><option value="">Impressora de referência (Custos e margens)</option>${S.printers.map(i => `<option value="${esc(i.id)}"${i.id === d.impressoraId ? ' selected' : ''}>${esc(i.nome)}</option>`).join('')}</select></div>
          ${d.usaLote ? `<div class="grid g2">
            <div><label for="c-cap">Peças por fornada</label><input id="c-cap" name="capacidadeFornada" type="number" min="1" step="1" value="${d.capacidadeFornada || ''}" inputmode="numeric"></div>
            <div><label for="c-modo">Modo de produção</label><select id="c-modo" name="modoProducao" data-rerender>
              <option value="sobDemanda"${sob ? ' selected' : ''}>Sob demanda: fornadas feitas para este pedido</option>
              <option value="compartilhado"${sob ? '' : ' selected'}>Rateio: fatia de uma fornada já produzida</option></select></div></div>` : ''}
          <p class="small muted mt">${d.usaLote ? 'Tempo de <b>uma fornada cheia</b>:' : 'Tempo de impressão do pedido inteiro:'}</p>
          <div class="grid g3">
            <div><label for="c-d">Dias</label><input id="c-d" name="dias" type="number" min="0" step="1" value="${d.dias || ''}" inputmode="numeric"></div>
            <div><label for="c-h">Horas</label><input id="c-h" name="horas" type="number" min="0" step="1" value="${d.horas || ''}" inputmode="numeric"></div>
            <div><label for="c-m">Minutos</label><input id="c-m" name="minutos" type="number" min="0" max="59" step="1" value="${d.minutos || ''}" inputmode="numeric"></div>
          </div>
          ${d.usaLote && sob ? `<div class="field mt"><label><input type="checkbox" name="completarFornada"${d.completarFornada ? ' checked' : ''}>Completar a última fornada e guardar o excedente em estoque <span class="hint">O orçamento cobra só as peças pedidas.</span></label></div>
            <p class="small muted">Fornada parcial (opcional): valores reais do fatiador. Em branco, o app estima pela proporção.</p>
            <div class="grid g2">
              <div><label for="c-pp">Peso da fornada parcial (g)</label><input id="c-pp" name="pesoFornadaParcialOverride" type="number" min="0" step="1" value="${d.pesoFornadaParcialOverride || ''}" inputmode="decimal"></div>
              <div><label for="c-tp">Tempo da fornada parcial (horas)</label><input id="c-tp" name="tempoFornadaParcial" type="number" min="0" step="0.1" value="${d.tempoFornadaParcial || ''}" inputmode="decimal"></div></div>` : ''}
        </div>
        ${secao('extras', 'Mão de obra e extras', `
          <div class="field"><label for="c-mo">Mão de obra deste pedido (R$) <span class="hint">Pós-processamento, pintura, montagem. Opcional: a taxa de operação já cobre o trabalho básico.</span></label><input id="c-mo" name="maoObraValor" type="number" min="0" step="0.01" value="${d.maoObraValor || ''}" inputmode="decimal"></div>
          ${extras().length ? d.extrasItens.map(it => `<div class="line-item">
            <select name="extra-${esc(it.lineId)}" aria-label="Embalagem ou adicional">${optExt(it.extraId)}</select>
            <input name="eqtd-${esc(it.lineId)}" type="number" min="0" step="1" value="${it.quantidade || ''}" aria-label="Quantidade" inputmode="numeric">
            <button type="button" class="btn ghost sm" data-action="rm-ext" data-id="${esc(it.lineId)}" aria-label="Remover">✕</button></div>`).join('') + '<button type="button" class="btn ghost sm" data-action="add-ext">+ Embalagem / adicional</button>'
            : '<p class="small muted">Embalagens e adicionais podem ser cadastrados em <a href="#/config">Custos e margens</a>.</p>'}
        `)}
        ${secao('venda', 'Venda: desconto, frete e kits', `
          <div class="grid g2">
            <div><label for="c-acr">Acréscimo de mercado (R$ por peça) <span class="hint">Quando o mercado paga mais que o calculado.</span></label><input id="c-acr" name="acrescimoPeca" type="number" min="0" step="0.01" value="${d.acrescimoPeca || ''}" inputmode="decimal"></div>
            <div><label for="c-desc">Desconto neste pedido (R$)</label><input id="c-desc" name="descontoComercial" type="number" min="0" step="0.01" value="${d.descontoComercial || ''}" inputmode="decimal"></div>
            <div><label for="c-frete">Frete cobrado do cliente (R$) <span class="hint">Só vendas diretas.</span></label><input id="c-frete" name="freteCliente" type="number" min="0" step="0.01" value="${d.freteCliente || ''}" inputmode="decimal"></div>
            <div><label for="c-fretev">Envio pago por você no marketplace (R$) <span class="hint">Por venda. Vazio usa o valor do canal. No Mercado Livre, anúncios a partir de R$ 79 têm frete grátis pago em parte pelo vendedor: confira o valor no simulador do ML para o peso e as medidas da peça.</span></label><input id="c-fretev" name="freteVendedor" type="number" min="0" step="0.01" value="${d.freteVendedor || ''}" inputmode="decimal"></div>
            <div><label for="c-kit">Peças por anúncio (marketplace) <span class="hint">Kit: a taxa fixa é cobrada 1× por anúncio.</span></label><input id="c-kit" name="pecasPorAnuncio" type="number" min="1" step="1" value="${d.pecasPorAnuncio}" inputmode="numeric"></div>
            <div><label for="c-kits">Peças por kit (redes sociais) <span class="hint">Só mostra o preço do kit; não muda o pedido.</span></label><input id="c-kits" name="pecasPorKitSocial" type="number" min="1" step="1" value="${d.pecasPorKitSocial}" inputmode="numeric"></div>
          </div>`)}
      </div>
      <div class="calc-result"><div class="card" id="calc-result" aria-live="polite">${resultado()}</div></div>
    </form>`;
  },

  historico() {
    return `<div class="main-head"><h1>Histórico</h1>
      <div class="row"><button class="btn ghost sm" data-action="csv">Exportar CSV${isPro() ? '' : ' (Pro)'}</button><a class="btn sm" href="#/calc" data-action="novo">+ Novo orçamento</a></div></div>
      ${isPro() ? '' : S.calcs.length >= LIM.calculations
        ? `<div class="alert warn">Você usou os ${LIM.calculations} orçamentos salvos do plano Free. Exclua antigos ou <a href="#/feedback">peça o acesso Pro do beta</a>.</div>`
        : alerta(`Plano Free: até ${LIM.calculations} orçamentos salvos (${S.calcs.length} usados).`, 'info')}
      <div class="card"><div class="grid g3">
        <div><label for="h-busca">Buscar</label><input id="h-busca" data-hist="busca" value="${esc(S.hist.busca)}" placeholder="Cliente, produto ou código"></div>
        <div><label for="h-status">Status</label><select id="h-status" data-hist="status"><option value="">Todos</option>${STATUS.map(x => `<option${x === S.hist.status ? ' selected' : ''}>${x}</option>`).join('')}</select></div>
        <div><label for="h-ordem">Ordenar</label><select id="h-ordem" data-hist="ordem"><option value="recentes">Mais recentes primeiro</option><option value="antigos"${S.hist.ordem === 'antigos' ? ' selected' : ''}>Mais antigos primeiro</option></select></div>
      </div></div>
      ${formVenda()}
      <div class="card"><p class="nota-info small"><span aria-hidden="true">ⓘ</span> Orçamentos em aberto são recalculados com seus custos atuais ao abrir. Aprovados (🔒) mantêm o preço travado. A tabela mostra os valores salvos.</p>
      <div id="hist-tabela">${histTabela()}</div></div>`;
  },

  materiais: () => crudView('materials') + compras(),
  impressoras: () => crudView('printers'),

  assistente() {
    if (!S.wiz) iniciarWiz();
    const w = S.wiz, r = w.r, ult = w.passo === WIZ_PASSOS.length - 1;
    const corpo = [
      `<h3>Quanto custa sua energia?</h3><p class="muted">Pegue a última conta de luz: divida o valor total pelos kWh consumidos. Ou deixe em branco para usar a média.</p>
       <div class="grid g3"><div><label for="w-conta">Valor da conta (R$)</label><input id="w-conta" name="conta" type="number" min="0" step="0.01" value="${r.conta || ''}"></div>
       <div><label for="w-kwhc">kWh consumidos no mês</label><input id="w-kwhc" name="kwhConta" type="number" min="0" step="1" value="${r.kwhConta || ''}"></div>
       <div><label for="w-kwh">Ou o valor direto (R$ por kWh)</label><input id="w-kwh" name="kwh" type="number" min="0" step="0.01" value="${r.kwh || ''}"></div></div>`,
      `<h3>Qual é a sua impressora?</h3><p class="muted">Usamos para estimar desgaste e manutenção. Se tiver mais de uma, escolha a que mais trabalha (cadastre todas depois em Impressoras).</p>
       ${opcoes('impressora', N.PERFIS_IMPRESSORA, r.impressora)}
       <div class="grid g3 mt"><div><label for="w-hs">Horas de impressão por semana <span class="hint">Some o tempo de todas as impressões de uma semana normal. Só quem imprime direto passa de 60 h.</span></label><input id="w-hs" name="horasSemana" type="number" min="1" max="168" step="1" value="${r.horasSemana}"></div></div>`,
      `<h3>Quais são seus custos fixos por mês?</h3><p class="muted">Tudo que você paga mesmo sem imprimir nada: internet, software e assinaturas (fatiador, modelos), contador, parte do aluguel, anúncios pagos. O imposto do MEI entra sozinho na próxima etapa.</p>
       <div class="grid g3"><div><label for="w-cf">Total por mês (R$)</label><input id="w-cf" name="custosFixos" type="number" min="0" step="1" value="${r.custosFixos}"></div></div>`,
      `<h3>Como você vende hoje?</h3><p class="muted">Isso define o imposto sobre a venda e o seu perfil na Shopee.</p>
       ${opcoes('regime', N.REGIMES, r.regime)}
       <div class="field mt"><label><input type="checkbox" name="cpf450"${r.cpf450 ? ' checked' : ''}> Vendo pela Shopee como pessoa física e passei de 450 pedidos em 90 dias</label></div>`,
      `<h3>O que você quer com as vendas?</h3><p class="muted">Isso define as margens sugeridas: a parte do preço que sobra como lucro depois de pagar tudo.</p>
       ${opcoes('objetivo', N.OBJETIVOS, r.objetivo)}`,
      `<h3>Confira antes de salvar</h3>${revisaoWiz()}`][w.passo];
    return `<div class="main-head"><h1>Configuração rápida</h1><a class="btn ghost sm" href="#/config">Sair sem salvar</a></div>
      <ol class="wiz-passos" aria-label="Etapas">${WIZ_PASSOS.map((t, i) => `<li class="${i < w.passo ? 'feito' : i === w.passo ? 'atual' : ''}"${i === w.passo ? ' aria-current="step"' : ''}>${t}</li>`).join('')}</ol>
      <form data-form="wiz" class="card wiz" novalidate>${corpo}
        ${ult ? '' : `<p class="small wiz-prev" id="wiz-prev" aria-live="polite">${previaWiz()}</p>`}
        <div class="row">${w.passo ? '<button type="button" class="btn ghost" data-action="wiz-voltar">Voltar</button>' : ''}<button class="btn" type="submit">${ult ? 'Salvar configuração' : 'Próximo'}</button></div></form>`;
  },

  config() {
    const c = cfg(), pro = isPro(), somaCfg = E.somaPercentuais(E.cfgMarketplace(c), Math.max(0, ...canais().map(maiorCom)));
    const sec = (id, tit, sub, corpo) => `<details class="card sec-cfg" id="sec-${id}"${(S.secCfg ||= new Set(['margens'])).has(id) ? ' open' : ''} data-sec="${id}"><summary><span><b>${tit}</b><span class="small muted">${sub}</span></span></summary>${corpo}</details>`;
    const impPad = S.printers.find(i => i.id === S.settings.impressoraPadraoId) || S.printers[0];
    return `<div class="main-head"><h1>Custos e margens</h1></div>
    <p class="small muted">Cada seção tem o próprio botão de salvar e grava só os campos dela.</p>
    ${sec('negocio', 'Negócio', 'Nome, contato e validade do orçamento; impressora padrão', `
    <form data-form="negocio" novalidate><h3 class="sr-only">Dados do seu negócio</h3>
      <p class="muted">Aparecem no PDF e no texto do WhatsApp dos orçamentos.</p>
      <div class="grid g3"><div><label for="n-neg">Nome do negócio</label><input id="n-neg" name="negocio" maxlength="80" value="${esc(S.settings.negocio || '')}"></div>
      ${ORC_CAMPOS.map(([k, l, max, h, t]) => `<div><label for="n-${k}">${l}${h ? `<span class="hint">${h}</span>` : ''}</label><input id="n-${k}" name="${k}" ${t === 'number' ? 'type="number" min="1" max="365" step="1" inputmode="numeric"' : `type="${t || 'text'}" maxlength="${max}"`} value="${esc(orc(k))}"></div>`).join('')}</div>
      <button class="btn mt" type="submit">Salvar dados do negócio</button></form>
    ${S.printers.length ? `<form data-form="impPadrao" class="row mt" novalidate>
      <div><label for="n-imp">Impressora padrão dos novos orçamentos</label><select id="n-imp" name="impressoraPadraoId">${S.printers.map(i => `<option value="${esc(i.id)}"${i.id === S.settings.impressoraPadraoId ? ' selected' : ''}>${esc(i.nome)}</option>`).join('')}</select></div>
      <button class="btn" type="submit">Salvar impressora padrão</button></form>` : ''}`)}
    <div class="card assist-cta"><div><h3>Configuração rápida</h3><p class="small muted">Responda 5 perguntas simples (energia, impressora, custos fixos, formalização e objetivo) e receba valores sugeridos para tudo abaixo.</p></div><a class="btn" href="#/assistente">${S.settings.configRapida ? 'Refazer configuração rápida' : 'Começar configuração rápida'}</a></div>
    ${sec('margens', 'Margens e impostos', 'Margens, impostos, custos do negócio, energia e descontos', `
    <form data-form="params" novalidate><h3 class="sr-only">Parâmetros de custo e preço</h3>
      ${GRUPOS_PARAMS.map(([titulo, sub, chaves], gi) => `<fieldset class="grupo"><legend>${titulo}</legend><p class="small muted">${sub}</p>
        <div class="grid g3">${chaves.map(k => PARAMS.find(x => x[0] === k)).map(([k, l, t, h]) => `<div><label for="p-${k}">${esc(l)}${h ? `<span class="hint">${esc(h)}</span>` : ''}</label>
        <input id="p-${k}" name="${k}" type="number" min="0" step="${t === 'pct' ? '0.1' : t === 'brl' ? '0.01' : '1'}" value="${t === 'pct' ? r2((c[k] || 0) * 100) : (c[k] || 0)}" inputmode="decimal"></div>`).join('')}</div>
        ${gi === 0 ? `<p class="small mk-live" id="mk-live">${textoMarkup(c)}</p>` : ''}
        ${chaves.includes('potenciaPadraoW') && impPad ? `<p class="small"><button type="button" class="btn ghost sm" data-action="usar-imp-padrao">Usar dados de ${esc(impPad.nome)}</button> preenche potência, valor, vida útil, manutenção e horas (salve para gravar).</p>` : ''}</fieldset>`).join('')}
      <p class="small muted">Campos com % são percentuais (ex.: 40 = 40%).</p>
      ${somaCfg >= 1 ? alerta(`Impostos + operação + maior comissão dos canais + margem somam ${fmtP(somaCfg)}: com 100% ou mais não existe preço que feche a conta. Reduza algum percentual.`) : `<p class="small">Soma atual (impostos + operação + maior comissão + margem): <b>${fmtP(somaCfg)}</b> do preço. O resto cobre o custo de produção.</p>`}
      <details><summary>Como esses números viram preço</summary><ul class="small">
        <li><b>Margem desejada × mínima:</b> a desejada gera o preço sugerido; a mínima gera o <b>piso</b>, o menor preço que ainda dá lucro aceitável. Descontos nunca deveriam passar do piso.</li>
        <li><b>Vitrine ,90:</b> os preços sugeridos são arredondados para terminar em ,90 (até R$ 9,50, de R$ 0,10 em R$ 0,10), sem ficar abaixo do piso. Em kit, o pedido cobra os kits inteiros pelo preço do kit.</li>
        <li><b>Reserva para falhas:</b> um percentual sobre material, energia e máquina para pagar reimpressões.</li>
        <li><b>Operação:</b> parte do preço para o trabalho de rotina (fatiar, tirar da mesa, embalar, atender).</li></ul></details>
      <div class="grid g3"><div><label for="p-perfil">Perfil de vendedor na Shopee <span class="hint">CPF com mais de 450 pedidos em 90 dias paga R$ 3 a mais por item vendido. CNPJ não paga esse adicional.</span></label>
        <select id="p-perfil" name="perfilShopee">${[['cnpj', 'CNPJ'], ['cpf', 'CPF (até 450 pedidos em 90 dias)'], ['cpf450', 'CPF (mais de 450 pedidos em 90 dias)']].map(([v, l]) => `<option value="${v}"${(S.settings.perfilShopee || 'cnpj') === v ? ' selected' : ''}>${l}</option>`).join('')}</select></div></div>
      <div class="field"><label><input type="checkbox" name="impedirPrecoAbaixoMinimo"${c.impedirPrecoAbaixoMinimo ? ' checked' : ''}>Não deixar salvar cálculo com preço abaixo do piso de segurança</label></div>
      <div class="row"><button class="btn" type="submit">Salvar margens e impostos</button><button type="button" class="btn ghost" data-action="params-reset">Restaurar padrões</button></div></form>`)}

    ${sec('canais', `Canais de venda ${pro ? '' : '<span class="badge pro">Pro</span>'}`, 'Comissões e tarifas por faixa de preço de cada marketplace', `
      <div class="table-wrap"><table><thead><tr><th>Canal</th><th>Comissão por faixa de preço do anúncio</th><th></th></tr></thead><tbody>
      ${canais().map(ch => `<tr><td><span class="cor-dot" data-cor="${corCanal(ch)}"></span>${esc(ch.nome)}</td><td class="small"><table class="faixas-mini"><tbody>${E.faixasDoCanal(ch).map(f => `<tr><td class="num">≥ ${fmtR(f.de)}</td><td>${esc(E.descreverFaixa(f))}</td></tr>`).join('')}</tbody></table>${extraCanal(ch) ? `<br>+ ${fmtP(extraCanal(ch))} de ads/afiliado` : ''}${ch.nota ? `<br><span class="muted">${esc(ch.nota)}</span>` : ''}${ch.freteVendedor > 0 ? `<br>envio pago por você: ${fmtR(ch.freteVendedor)} ${UNID_FRETE[unidFrete(ch)]}${ch.freteAPartir > 0 && unidFrete(ch) === 'anuncio' ? ` a partir de ${fmtR(ch.freteAPartir)}` : ''}` : ehML(ch) ? '<br><span class="muted">envio: informe no orçamento</span>' : ''}</td>
        <td class="num">${pro ? `<button class="btn ghost sm" data-action="editar-canal" data-id="${esc(ch.id)}">Editar</button> <button class="btn ghost sm" data-action="rm-canal" data-id="${esc(ch.id)}">Remover</button>` : ''}</td></tr>`).join('')}
      </tbody></table></div>
      ${pro && canais().some(x => x.id === S.editCanal) ? formFaixas(canais().find(x => x.id === S.editCanal)) : ''}
      ${pro ? `<form data-form="canal" class="row" novalidate>
        <div><label for="ch-nome">Novo canal</label><input id="ch-nome" name="nome" maxlength="40" required></div>
        <div><label for="ch-com">Comissão (%)</label><input id="ch-com" name="comissao" type="number" min="0" max="90" step="0.1" inputmode="decimal"></div>
        <div><label for="ch-taxa">Taxa fixa por venda (R$)</label><input id="ch-taxa" name="taxaFixa" type="number" min="0" step="0.01" inputmode="decimal"></div>
        <button class="btn" type="submit">Adicionar</button></form>
        <p class="small"><button class="btn link" data-action="canais-reset">Restaurar Shopee e Mercado Livre (Clássico e Premium) padrão</button></p>`
        : '<p class="small muted">Tabelas de referência 2026: as taxas variam por categoria e logística. Editar canais faz parte do plano Pro.</p>'}
    `)}

    ${sec('extras', `Embalagens e adicionais ${pro ? '' : '<span class="badge pro">Pro</span>'}`, 'Caixas, sacos, brindes: por unidade ou fixo por pedido', `
      ${extras().length ? `<div class="table-wrap"><table><thead><tr><th>Item</th><th class="num">Valor</th><th>Cobrança</th><th></th></tr></thead><tbody>
        ${extras().map(x => `<tr><td>${esc(x.nome)}</td><td class="num">${fmtR(x.valor)}</td><td>${x.tipoCobranca === 'fixo' ? 'Fixo por pedido' : 'Por unidade'}</td>
        <td class="num"><button class="btn ghost sm" data-action="rm-extra" data-id="${esc(x.id)}">Remover</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">Nenhum item cadastrado.</p>'}
      ${pro ? `<form data-form="extra" class="row" novalidate>
        <div><label for="x-nome">Item</label><input id="x-nome" name="nome" maxlength="60" required placeholder="Caixa kraft P"></div>
        <div><label for="x-valor">Valor (R$)</label><input id="x-valor" name="valor" type="number" min="0" step="0.01" inputmode="decimal"></div>
        <div><label for="x-tipo">Cobrança</label><select id="x-tipo" name="tipoCobranca"><option value="unidade">Por unidade</option><option value="fixo">Fixo por pedido</option></select></div>
        <button class="btn" type="submit">Adicionar</button></form>` : '<p class="small muted">Disponível no plano Pro.</p>'}
    `)}`;
  },

  conta() {
    const p = S.profile;
    return `<div class="main-head"><h1>Conta e plano</h1></div>
    <div class="grid g2 backup">
      <div class="card"><h3>Baixar cópia de segurança</h3>
        <p class="small">Um arquivo (.json) com seus filamentos, impressoras, orçamentos e configurações. Guarde em lugar seguro.</p>
        <button class="btn ghost" data-action="backup">Baixar backup</button></div>
      <div class="card"><h3>Importar backup</h3>
        <ul class="small lista-import"><li><b>Somados</b> aos seus: filamentos, impressoras e orçamentos (nada é apagado).</li><li><b>Substituídas:</b> as configurações de custos, margens e canais.</li></ul>
        <input id="b-arq" class="sr-only" type="file" accept="application/json,.json" data-backup><label for="b-arq" class="btn ghost">Escolher arquivo e importar</label>
        <div id="imp-prog" class="imp-prog" role="status" aria-live="polite" hidden><progress max="100" value="0"></progress><span></span></div></div></div>
    <div class="card row"><div><h3>Aparência</h3><p class="small muted">Escolha o tema claro ou escuro. Vale para este navegador.</p></div><button type="button" class="btn ghost" data-theme-toggle>Tema</button></div>
    <div class="card"><h3>Plano atual: ${planBadge()}</h3>
      ${isPro() ? `<p>Você tem acesso a todos os recursos Pro${p.plan_expires_at ? ` até ${fmtData(p.plan_expires_at)}` : ''}.${p.is_beta ? ' Obrigado por testar o beta!' : ''}</p>`
        : `<p>Plano Free: até ${LIM.calculations} cálculos salvos, ${LIM.materials} materiais e ${LIM.printers} impressora. Assinaturas Pro estarão disponíveis em breve.</p>`}</div>
    <form data-form="perfil" class="card" novalidate><h3>Dados</h3>
      <div class="grid g2"><div><label>E-mail</label><input value="${esc(S.user.email)}" disabled></div>
      <div><label for="a-nome">Como quer ser chamado(a)</label><input id="a-nome" name="display_name" maxlength="80" value="${esc(p.display_name || '')}"></div></div>
      <button class="btn" type="submit">Salvar</button></form>
    <form data-form="senha" class="card" novalidate><h3>Alterar senha</h3>
      <div class="row"><div><label for="a-senha">Nova senha <span class="hint">Mínimo de 8 caracteres.</span></label><input id="a-senha" name="senha" type="password" minlength="8" autocomplete="new-password"></div>
      <button class="btn" type="submit">Alterar senha</button></div></form>
    <div class="card row"><div><h3>Sair</h3><p class="small muted">Encerra a sessão neste navegador. Seus dados continuam salvos.</p></div><button class="btn ghost" data-action="sair">Sair</button></div>
    <div class="card zona-perigo"><h3>Zona de perigo</h3>
      <p class="small">Excluir a conta apaga <b>para sempre</b> seus orçamentos, filamentos, impressoras e configurações. Baixe um backup antes, se quiser guardar algo.</p>
      <form data-form="excluir" class="row" novalidate><div><label for="a-del">Para confirmar, digite EXCLUIR</label><input id="a-del" name="confirma" autocomplete="off"></div>
      <button class="btn danger" type="submit">Excluir conta</button></form></div>`;
  },

  feedback() {
    return `<div class="main-head"><h1>Enviar feedback</h1></div>
    <form data-form="feedback" class="card" novalidate>
      <p class="muted">Encontrou um problema ou tem uma ideia? Conte pra gente. Lemos todas as mensagens.</p>
      <div class="field"><label for="f-kind">Tipo</label><select id="f-kind" name="kind"><option value="sugestao">Sugestão</option><option value="problema">Problema</option><option value="outro">Outro</option></select></div>
      <div class="field"><label for="f-msg">Mensagem</label><textarea id="f-msg" name="message" maxlength="2000" required></textarea></div>
      <button class="btn" type="submit">Enviar</button></form>
    <div class="card"><h3>Suas mensagens</h3>${S.meusFeedbacks == null ? (carregarFeedbacks(), '<p class="muted">Carregando…</p>')
      : S.meusFeedbacks.length ? S.meusFeedbacks.map(f => `<div class="kv"><span>${esc(f.message)}</span><b class="small">${{ sugestao: 'Sugestão', problema: 'Problema' }[f.kind] || 'Outro'} · ${fmtData(f.created_at)}</b></div>`).join('')
      : '<p class="muted small">Você ainda não enviou mensagens.</p>'}</div>`;
  },

  admin() {
    if (!S.profile.is_admin) return alerta('Acesso restrito.');
    if (!S.admin) { carregarAdmin(); return '<p class="muted">Carregando…</p>'; }
    const { stats: st, users, invites, feedback } = S.admin;
    return `<div class="main-head"><h1>Administração</h1><button class="btn ghost sm" data-action="admin-reload">Atualizar</button></div>
    ${(() => { // KPIs contados das mesmas listas exibidas abaixo, para não divergir das tabelas
      const hojeS = hoje(), proAtivo = u => u.plan === 'pro' && (!u.plan_expires_at || u.plan_expires_at.slice(0, 10) >= hojeS);
      const k = [[users.length, 'usuários'], [users.filter(u => u.is_beta).length, 'beta testers'], [users.filter(proAtivo).length, 'com Pro ativo'],
        [users.filter(u => u.status === 'suspended').length, 'suspensos'], [users.filter(u => u.status === 'pending').length, 'pendentes'], [invites.filter(i => i.uses_left > 0).length, 'convites com uso'],
        [users.reduce((t, u) => t + (Number(u.calculos) || 0), 0), 'cálculos'], [feedback.length, 'feedbacks']];
      return `<div class="stats">${k.map(([v, l]) => `<div class="stat"><div class="v">${v}</div><div class="l">${l}</div></div>`).join('')}</div>`; })()}
    <form data-form="admin-config" class="card row" novalidate>
      <div><label><input type="checkbox" name="invite_only"${st.config.invite_only ? ' checked' : ''}>Cadastro só com convite</label></div>
      <div><label for="ad-max">Limite de usuários <span class="hint">Vazio = sem limite.</span></label><input id="ad-max" name="max_users" type="number" min="0" step="1" value="${st.config.max_users ?? ''}"></div>
      <button class="btn" type="submit">Salvar</button></form>
    <div class="card"><h3>Convites</h3>
      <form data-form="admin-invite" class="row" novalidate>
        <div><label for="ad-uses">Usos</label><input id="ad-uses" name="uses" type="number" min="1" max="1000" value="1"></div>
        <div><label for="ad-note">Observação</label><input id="ad-note" name="note" maxlength="200" placeholder="Para quem é"></div>
        <div><label><input type="checkbox" name="beta" checked>Beta (Pro grátis)</label></div>
        <button class="btn" type="submit">Gerar convite</button></form>
      <div class="table-wrap"><table><thead><tr><th>Código</th><th class="num">Usos restantes</th><th>Beta</th><th>Observação</th><th>Criado</th></tr></thead><tbody>
      ${invites.map(i => `<tr><td><code>${esc(i.code)}</code></td><td class="num">${i.uses_left}</td><td>${i.grants_beta ? 'sim' : 'não'}</td><td>${esc(i.note || '')}</td><td>${fmtData(i.created_at)}</td>
        <td class="num">${i.uses_left > 0 ? `<button class="btn ghost sm" data-action="copiar-convite" data-code="${esc(i.code)}">Copiar link</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>
    <div class="card"><h3>Usuários</h3><div class="table-wrap"><table><thead><tr><th>E-mail</th><th>Desde</th><th class="num">Cálculos</th><th>Plano</th><th>Pro até</th><th>Beta</th><th>Status</th><th></th></tr></thead><tbody>
      ${users.map(u => `<tr data-user="${esc(u.id)}"><td>${esc(u.email)}${u.is_admin ? ' <span class="badge">admin</span>' : ''}</td><td>${fmtData(u.created_at)}</td><td class="num">${u.calculos}</td>
        <td><select name="plan" aria-label="Plano"><option value="free"${u.plan === 'free' ? ' selected' : ''}>Free</option><option value="pro"${u.plan === 'pro' ? ' selected' : ''}>Pro</option></select></td>
        <td><input name="expires" type="date" aria-label="Pro até" value="${u.plan_expires_at ? u.plan_expires_at.slice(0, 10) : ''}">${u.plan_expires_at ? '' : '<span class="small muted sem-exp">Sem expiração</span>'}</td>
        <td><input name="beta" type="checkbox" aria-label="Beta"${u.is_beta ? ' checked' : ''}></td>
        <td><select name="status" aria-label="Status">${u.status === 'pending' ? '<option value="pending" selected>Pendente (sem convite)</option>' : ''}<option value="active"${u.status === 'active' ? ' selected' : ''}>Ativo</option><option value="suspended"${u.status === 'suspended' ? ' selected' : ''}>Suspenso</option></select></td>
        <td><button class="btn sm" data-action="admin-save" data-id="${esc(u.id)}">Salvar</button></td></tr>`).join('')}</tbody></table></div></div>
    <div class="card"><h3>Feedbacks</h3>${feedback.length ? feedback.map(f => `<div class="kv"><span><span class="badge">${esc(f.kind)}</span> ${esc(f.message)}<br><span class="small muted">${esc(f.email)} · ${fmtData(f.created_at)}${f.page ? ' · ' + esc(f.page) : ''}</span></span></div>`).join('') : '<p class="muted">Nenhum feedback ainda.</p>'}</div>`;
  },
};

const dataPedido = c => c.input?.data || c.created_at.slice(0, 10);
// ---------- vendas lançadas (cada venda de um orçamento ou lote, com o valor real) ----------
// Taxas estimadas pelo canal no preço de cada peça: impostos + operação (+ comissão, tarifa % e ads/afiliado do marketplace).
function taxasVenda(canal, valor, qtd) {
  const c = cfg(), ch = canal === 'direta' ? null : canais().find(x => x.id === canal);
  let pct = (c.percImpostos || 0) + (c.percOperacional || 0), fixaPorPeca = 0;
  if (ch) {
    const fs = E.faixasDoCanal(ch), f = fs.filter(x => x.de <= valor / qtd + 1e-9).pop() || fs[0];
    pct += f.comissao + (f.taxaPct || 0) + extraCanal(ch);
    fixaPorPeca = f.taxaFixa + (ehShopee(ch) && S.settings.perfilShopee === 'cpf450' ? SHOPEE_CPF_EXTRA : 0);
  }
  return { ch, pct, fixaPorPeca };
}
function formVenda() {
  const c = S.calcs.find(x => x.id === S.vendaId); if (!c) return '';
  const { vendidas, restante } = N.estoqueDe(c), vs = N.vendasDe(c), unit = (+c.preco || 0) / (+c.quantidade || 1), q0 = Math.max(1, restante);
  return `<form data-form="venda" id="form-venda" class="card" novalidate><div class="main-head"><h3>Lançar venda · ${esc(c.nome)} <code>${codigo(c.id)}</code></h3><button type="button" class="btn ghost sm" data-action="fechar-venda">Fechar</button></div>
    <p class="small muted">Produzidas <b>${c.quantidade}</b> · vendidas <b>${vendidas}</b> · em estoque <b>${restante}</b>. Lance cada venda separadamente, com o valor que você realmente recebeu: é isso que alimenta o Painel do negócio.</p>
    ${restante ? `<div class="grid g3">
      <div><label for="v-data">Data da venda</label><input id="v-data" name="data" type="date" value="${hoje()}" required></div>
      <div><label for="v-qtd">Peças vendidas</label><input id="v-qtd" name="qtd" type="number" min="1" max="${restante}" step="1" value="${q0}"></div>
      <div><label for="v-valor">Valor total recebido (R$) <span class="hint">Quanto o cliente pagou pelas peças, sem o frete que ele pagou. Sugestão: ${fmtR(unit)} por peça.</span></label><input id="v-valor" name="valor" type="number" min="0" step="0.01" value="${r2(unit * q0)}"></div>
      <div><label for="v-canal">Onde vendeu</label><select id="v-canal" name="canal"><option value="direta">Venda direta (redes sociais / WhatsApp)</option>${canais().map(ch => `<option value="${esc(ch.id)}"${c.categoria === 'ecommerce' && ch.id === c.input?.canalVendaId ? ' selected' : ''}>${esc(ch.nome)}</option>`).join('')}</select></div>
      <div><label for="v-cli">Cliente (opcional)</label><input id="v-cli" name="cliente" maxlength="80" value="${esc(c.input?.cliente || '')}"></div>
      <div><label for="v-extra">Outros custos desta venda (R$) <span class="hint">Envio pago por você, brinde, cupom. Sai do lucro.</span></label><input id="v-extra" name="extra" type="number" min="0" step="0.01" value=""></div></div>
      <button class="btn" type="submit">Lançar venda</button>` : alerta('Todas as peças deste lote já foram vendidas.', 'info')}
    ${vs.length ? `<h4 class="mt">Vendas lançadas</h4><div class="table-wrap"><table><thead><tr><th>Data</th><th class="num">Peças</th><th class="num">Valor</th><th>Canal</th><th>Cliente</th><th class="num">Lucro estimado</th><th></th></tr></thead><tbody>
      ${vs.map(v => `<tr><td>${fmtData(v.data + 'T00:00:00')}</td><td class="num">${v.qtd}</td><td class="num">${fmtR(+v.valor)}</td><td>${esc(v.canalNome || 'Venda direta')}</td><td>${esc(v.cliente || '')}</td><td class="num${v.lucro < 0 ? ' neg' : ''}">${fmtR(+v.lucro)}</td><td class="num"><button type="button" class="btn ghost sm" data-action="rm-venda" data-id="${esc(v.id)}">Excluir</button></td></tr>`).join('')}
      </tbody></table></div><p class="small muted">Lucro estimado = valor − impostos, operação e taxas do canal − custo de produção das peças − outros custos.</p>` : ''}</form>`;
}
async function salvarVendas(c, input) {
  ok(await sb.from('calculations').update({ input }).eq('id', c.id));
  c.input = input;
  if (S.editId === c.id && S.draft) Object.assign(S.draft, { vendas: input.vendas, status: input.status, precoTravado: input.precoTravado });
  render(); document.getElementById('form-venda')?.scrollIntoView({ block: 'nearest' });
}
function histTabela() {
  const q = S.hist.busca.trim().toLowerCase();
  const rows = S.calcs.filter(c => (!S.hist.status || (c.input?.status || 'Orçamento') === S.hist.status)
      && (!q || [c.nome, c.input?.cliente, codigo(c.id)].some(v => String(v || '').toLowerCase().includes(q))))
    .sort((a, b) => (dataPedido(b).localeCompare(dataPedido(a)) || b.created_at.localeCompare(a.created_at)) * (S.hist.ordem === 'antigos' ? -1 : 1));
  if (!rows.length) return `<p class="muted">${S.calcs.length ? 'Nenhum orçamento bate com a busca ou o filtro.' : 'Nenhum orçamento salvo ainda.'}</p>`;
  const tot = rows.reduce((t, c) => ({ v: t.v + (+c.preco || 0), l: t.l + (+c.lucro || 0) }), { v: 0, l: 0 });
  return `<p class="small muted hist-resumo">${rows.length} orçamento${rows.length === 1 ? '' : 's'} · valor ${fmtR(tot.v)} · lucro ${fmtR(tot.l)}${tot.v > 0 ? ` (${fmtP(tot.l / tot.v)})` : ''}</p>${tabelaCalcs(rows, true)}`;
}
function tabelaCalcs(rows, acoes) {
  // acoes = Histórico (Vender/Abrir + menu ⋮); sem ações = Visão geral (status trocado direto na linha)
  const mg = c => +c.preco > 0 ? ` <span class="small muted">(${fmtP(+c.lucro / +c.preco)})</span>` : '';
  return `<div class="table-wrap"><table class="t-calcs"><thead><tr><th>Código</th><th>Data</th><th>Cliente</th><th>Produto</th><th class="num">Qtd</th><th class="num">Valor</th><th class="num">Lucro</th><th>Status</th>${acoes ? '<th class="num">Ações</th>' : ''}</tr></thead><tbody>
    ${rows.map(c => { const st = c.input?.status || 'Orçamento', id = esc(c.id), trav = !!c.input?.precoTravado; return `<tr><td><code>${codigo(c.id)}</code></td><td>${fmtData(dataPedido(c) + 'T00:00:00')}</td><td>${esc(c.input?.cliente || '')}</td><td>${esc(c.nome)}</td>
      <td class="num">${c.quantidade}${N.vendasDe(c).length ? ` <span class="small muted">(${N.estoqueDe(c).vendidas} vend.)</span>` : ''}</td><td class="num">${trav ? '<span class="trava" title="Preço travado: não muda com os custos" aria-label="Preço travado">🔒</span> ' : ''}${fmtR(+c.preco)}</td><td class="num${+c.lucro < 0 ? ' neg' : ''}">${fmtR(+c.lucro)}${mg(c)}</td>
      <td>${acoes ? `<span class="badge${st === 'Cancelado' ? ' off' : ''}">${esc(st)}</span>` : `<select class="st-rapido" data-id="${id}" aria-label="Status de ${esc(c.nome)}">${STATUS.map(x => `<option${x === st ? ' selected' : ''}>${x}</option>`).join('')}</select>`}</td>
      ${acoes ? `<td class="num acoes">${st !== 'Cancelado' ? `<button class="btn sm" data-action="vender" data-id="${id}">Vender</button> ` : ''}<button class="btn ghost sm" data-action="abrir" data-id="${id}">Abrir</button>
        <details class="menu-acoes"><summary class="btn ghost sm" aria-label="Mais ações">⋮</summary><div class="menu" role="menu">
          <button type="button" role="menuitem" data-action="whats" data-id="${id}">Copiar para WhatsApp</button><button type="button" role="menuitem" data-action="pdf" data-id="${id}">Gerar PDF</button>
          <button type="button" role="menuitem" data-action="duplicar" data-id="${id}">Duplicar</button><button type="button" role="menuitem" class="perigo" data-action="rm-calc" data-id="${id}">Excluir</button></div></details></td>` : ''}</tr>`; }).join('')}
  </tbody></table></div>${acoes ? '' : '<p class="small muted">Ao mudar para Aprovado (ou depois), o preço fica travado no valor salvo.</p>'}`;
}

// Mesmo produto, quantidade e preço por anúncio em todos os canais; avisa quando ficar logo abaixo de um degrau de faixa lucra mais.
function tabelaComparacao(d, ec, lista) {
  const pa = S.precoTeste > 0 ? S.precoTeste : ec.precoAnuncio, q = ec.anuncios || 1;
  const linhas = lista.map(ch => {
    const e2 = calcular({ ...d, canalVendaId: ch.id }).categorias.ecommerce, b = e2.pricing.breakdown(pa * q), env = envioDe(b, ch, d);
    return { ch, b, tar: b.taxaFixaV - env, env: env + e2.freteFixo, deg: N.degrau(e2.pricing.breakdown, E.faixasDoCanal(e2.canal), pa, q) };
  });
  const melhor = linhas.reduce((a, x) => x.b.lucro > a.b.lucro ? x : a);
  const degraus = linhas.filter(x => x.deg);
  // ordenação por coluna (clique no título); padrão: maior lucro primeiro
  const o = S.compOrd || { col: 'lucro', dir: -1 }, val = {
    canal: x => x.ch.nome.toLowerCase(), comissao: x => x.b.comissaoPctV, tarifa: x => x.tar, envio: x => x.env,
    taxas: x => x.b.comissaoPctV + x.tar + x.env, lucro: x => x.b.lucro, margem: x => x.b.margemReal }[o.col] || (x => x.b.lucro);
  linhas.sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * o.dir);
  const th = (col, rot, num = true) => `<th class="${num ? 'num ' : ''}ord${o.col === col ? ' on' : ''}" aria-sort="${o.col === col ? (o.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-action="comp-ord" data-col="${col}">${rot}${o.col === col ? (o.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`;
  return `<div class="table-wrap"><table class="comp-ml"><thead><tr>${th('canal', 'Canal', false)}<th>Faixa aplicada</th>${th('comissao', 'Comissão')}${th('tarifa', 'Tarifa fixa')}${th('envio', 'Envio')}${th('taxas', 'Total de taxas')}${th('lucro', 'Lucro líquido')}${th('margem', 'Margem')}</tr></thead><tbody>
    ${linhas.map(x => `<tr${x === melhor ? ' class="melhor"' : ''}><td><span class="cor-dot" data-cor="${corCanal(x.ch)}"></span>${esc(x.ch.nome)}${x === melhor ? ' <span class="badge">maior lucro</span>' : ''}${x.deg ? ' <span class="badge warn">perto de degrau</span>' : ''}</td><td class="small">${esc(E.descreverFaixa(x.b.faixa))}</td><td class="num">${fmtR(x.b.comissaoPctV)} (${fmtP(x.b.faixa.comissao)})</td><td class="num">${fmtR(x.tar)}</td><td class="num">${fmtR(x.env)}</td><td class="num">${fmtR(x.b.comissaoPctV + x.tar + x.env)}</td><td class="num${x.b.lucro < 0 ? ' neg' : ''}">${fmtR(x.b.lucro)}</td><td class="num">${fmtP(x.b.margemReal)}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="small muted">Preço testado: ${fmtR(pa)} por anúncio${q > 1 ? ` × ${q} anúncios` : ''}. O lucro já desconta custo de produção, impostos, operação, comissão (com ads/afiliado do canal), tarifas e envio.${linhas.some(x => ehML(x.ch)) ? ' O Premium do ML cobra mais, mas oferece parcelamento sem juros e mais exposição.' : ''}</p>
    ${degraus.length ? `<div class="alert warn"><b>Degraus de faixa</b><ul>${degraus.map(x => `<li>${esc(x.ch.nome)}: vendendo a <b>${fmtR(x.deg.preco)}</b> por anúncio você lucra <b>${fmtR(x.deg.ganho)}</b> a mais${q > 1 ? ' no pedido' : ''}, porque fica abaixo da faixa seguinte.</li>`).join('')}</ul></div>` : ''}`;
}
// Resumo didático do preço escolhido + leituras para decidir (lucro por hora, equilíbrio, piso, efeito do desconto)
// Composição do preço: produção + taxas + lucro = preço (mesmos valores do detalhamento abaixo)
function composicao(custo, taxas, fb) {
  const p = fb.preco > 0 ? fb.preco : 1, w = v => (Math.max(0, v) / p * 100).toFixed(1);
  return `<div class="compo" aria-label="Composição do preço">
    <div class="resumo-tiles t3"><div><span class="small"><i class="dot c-prod"></i>Custo de produção</span><b>${fmtR(custo)}</b></div>
      <div><span class="small"><i class="dot c-tax"></i>Taxas e despesas</span><b>${fmtR(taxas)}</b></div>
      <div><span class="small"><i class="dot c-luc"></i>Lucro no bolso</span><b class="${fb.lucro < 0 ? 'neg' : 'luc'}">${fb.lucro < 0 ? '⚠ ' : ''}${fmtR(fb.lucro)}</b> <span class="small">(${fmtP(fb.margemReal)})</span></div></div>
    ${fb.lucro >= 0 ? `<div class="compo-bar" aria-hidden="true"><span class="c-prod" data-w="${w(custo)}"></span><span class="c-tax" data-w="${w(taxas)}"></span><span class="c-luc" data-w="${w(fb.lucro)}"></span></div>` : ''}
  </div>`;
}
// Controle deslizante do preço: do mínimo (margem mínima) até 200% do sugerido, por peça ou por anúncio.
function ajusteHtml(r, mk) {
  const k = mk ? 'ecommerce' : 'social', c = r.categorias[k], lim = c.lim;
  // aprovado = preço combinado com o cliente; a barra só volta depois de destravar (senão ela mexeria sem efeito)
  if (r.trava) return `<p class="aj-trava small">🔒 Preço travado em <b>${fmtR(r.trava.total)}</b> porque o orçamento foi aprovado. <button type="button" class="btn link" data-action="destravar">Destravar para ajustar o preço</button></p>`;
  if (!lim || !(lim.max > lim.min)) return '';
  // venda direta em kit: a barra anda pelo preço do kit (paradas de vitrine do kit); senão, por peça/anúncio
  const kitS = !mk && c.kitSocial > 1 && lim.baseKit > 0, f = kitS ? c.kitSocial : 1, base = kitS ? lim.baseKit : lim.base;
  const lo = lim.min * f, hi = lim.max * f, piso = lim.piso * f;
  // paradas da barra = só valores de vitrine entre o mínimo e o máximo; o sugerido entra mesmo que não seja vitrine
  const vals = []; for (let v = E.vitrineAcima(lo); v <= hi + 1e-9 && vals.length < 400; v = E.vitrineAcima(v + 0.01)) vals.push(v);
  if (!vals.some(v => Math.abs(v - base) < 0.005)) { vals.push(Math.round(base * 100) / 100); vals.sort((a, b) => a - b); }
  const u = mk ? c.precoAnuncio / (lim.kit || 1) : r.categoria === 'minima' ? (kitS ? r.categorias.minima.precoKit : r.categorias.minima.unit) : kitS ? c.precoKit : c.unit;
  const i = vals.reduce((m, v, j) => Math.abs(v - u) < Math.abs(vals[m] - u) ? j : m, 0), kit = mk ? lim.kit || 1 : c.kitSocial || 1;
  const pos = v => { const j = vals.findIndex(x => x >= v - 0.005); return ((j < 0 ? vals.length - 1 : j) / Math.max(1, vals.length - 1) * 100).toFixed(1); };
  const lado = v => +pos(v) < 15 ? ' esq' : +pos(v) > 85 ? ' dir' : ''; // rótulo não sai do cartão nas pontas
  const rotulo = v => kitS ? `${fmtR(v)} · ${fmtR(v / kit)} por peça` : `${fmtR(v)}${kit > 1 ? ` · kit de ${kit}: ${fmtR(v * kit)}` : ''}`;
  return `<div class="ajuste"><label for="c-ajuste" class="small">${kitS ? `Preço atual do kit (${kit} peças)` : 'Preço atual por peça'}: <b id="aj-val">${rotulo(vals[i])}</b> <span class="muted" id="aj-luc">lucro ${fmtR(r.final.lucro)} (${fmtP(r.final.margemReal)})</span>
      ${c.ajustado ? `<button type="button" class="btn link" data-action="aj-reset">Voltar ao sugerido (${fmtR(base)})</button>` : ''}</label>
    <div class="aj-trilho"><span class="aj-marca sug${lado(base)}" data-left="${pos(base)}"><span>Sugerido ${fmtR(base)}</span></span>
    <input type="range" id="c-ajuste" data-cat="${k}" data-kit="${kit}" data-div="${f}" data-vals="${vals.join(' ')}" min="0" max="${vals.length - 1}" step="1" value="${i}" aria-valuetext="${fmtR(vals[i])}" aria-describedby="aj-esc">
    <span class="aj-marca min${lado(piso)}" data-left="${pos(piso)}"><span>Mínimo ${fmtR(piso)}</span></span></div>
    <div class="aj-esc small" id="aj-esc"><span>${fmtR(lo)} (−${cfg().ajusteAbaixoPisoPct}%)</span><span>${fmtR(hi)} (${cfg().ajusteMaxPct}%)</span></div></div>`;
}
function resumoPreco(d, r, c, ec, envF, fixoF, cat, kitS, canaisEcom, custoLinhas = '') {
  const fb = r.final, q = r.qtd || 1, mk = r.categoria === 'ecommerce', ch = mk ? ec.canal : null;
  const ex = mk ? extraCanal(ch) : 0, adsV = fb.preco * ex, taxas = fb.preco - fb.lucro - r.custoTotal;
  const pricing = r.categorias[r.categoria].pricing, meta = mk ? E.cfgMarketplace(c) : c;
  const cc = r.categorias[r.categoria], real = (cc.bruto || 0) * (mk ? cc.anuncios || 1 : q); // preço calculado, antes da vitrine
  let lo = 0, hi = Math.max(fb.preco, r.custoTotal) * 4 + 100; // equilíbrio: menor preço sem prejuízo (busca binária)
  for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (pricing.breakdown(m).lucro < 0) lo = m; else hi = m; }
  const horas = r.tempoImpressaoTotal || horasTotais(d) * q, porReal = 1 - (c.percImpostos || 0) - (c.percOperacional || 0) - (mk ? fb.faixa.comissao + (fb.faixa.taxaPct || 0) : 0);
  const linha = (rot, v, pct) => v > 0.005 ? `<div class="kv"><span>${rot}${pct != null ? ` (${fmtP(pct)})` : ''}</span><b>${fmtR(v)}</b></div>` : '';
  const ok = fb.margemReal + 1e-9 >= meta.percMargem, baixo = fb.margemReal < meta.percMargemMinima - 1e-9;
  const pill = (id, rot) => `<label class="pill${d.categoriaVenda === id ? ' on' : ''}"><input type="radio" name="categoriaVenda" value="${id}"${d.categoriaVenda === id ? ' checked' : ''}>${rot} <b>${fmtR(cat[id].unit)}</b></label>`;
  // Quadros de canal em cima (o escolhido com borda em degradê) e um cartão neutro com o preço; a cor do canal fica nos detalhes.
  const id = mk && ch ? ch.id : 'direta', todos = [{ id: 'direta', nome: 'Venda direta', sub: cat.social.kitSocial > 1 ? `${fmtR(cat.social.precoKit)} /kit de ${cat.social.kitSocial}` : `${fmtR(cat.social.unit)} /peça`, ac: ACENTO_DIRETA, ic: 'direta' },
    ...canaisEcom.map(x => { const e = x.id === id ? ec : calcular({ ...d, categoriaVenda: 'ecommerce', canalVendaId: x.id }).categorias.ecommerce;
      return { id: x.id, nome: x.nome, sub: `${fmtR(e.precoAnuncio)} /anúncio${e.kit > 1 ? ` (kit de ${e.kit})` : ''}`, ac: acento(x), ic: iconeCanal(x), preco: e.precoAnuncio }; })];
  const modalidade = m => esc(m.nome.replace(/^mercado\s*livre\s*[-—]?\s*/i, '') || m.nome);
  // Mercado Livre Clássico e Premium viram um quadro só; a modalidade escolhe-se dentro do cartão
  const mls = todos.filter(x => x.ic === 'ml'), mlSel = mls.find(x => x.id === id) || mls[0];
  const quadros = todos.filter(x => x.ic !== 'ml' || x === mlSel).map(x => x.ic === 'ml' && mls.length > 1
    ? { ...x, nome: 'Mercado Livre', sub: mls.map(m => `${modalidade(m)} ${fmtR(m.preco)}`).join(' · ') } : x);
  const anim = S.deckAnim === id || (mlSel && S.deckAnim === mlSel.id && mls.some(m => m.id === id)) ? ' entra' : ''; S.deckAnim = null;
  const frente = todos.find(x => x.id === id) || todos[0], selQ = frente.ic === 'ml' ? mlSel.id : frente.id;
  return `<div id="det-preco" class="mt">
    <div class="canais-sel" role="group" aria-label="Canal de venda">${quadros.map(x => `<button type="button" class="canal-tile t-${x.ic}${x.id === selQ ? ' sel' : ''}" data-action="deck" data-canal="${esc(x.id)}" data-acc="${x.ac.join(' ')}" aria-pressed="${x.id === selQ}">
      <span class="ic${x.ic === 'ml' ? ' propria' : ''}">${ICONES[x.ic]}</span><span class="tx"><b>${esc(x.nome)}</b><span class="small">${x.sub}</span></span></button>`).join('')}</div>
    <div class="resumo resumo-card t-${frente.ic}${anim}" data-canal="${esc(frente.id)}"${mk ? ` data-anuncio="${ec.precoAnuncio}"` : ''}>
    <input type="hidden" name="canalVendaId" value="${esc(mk && ch ? ch.id : d.canalVendaId)}">${mk ? '<input type="hidden" name="categoriaVenda" value="ecommerce">' : ''}
    <div class="resumo-top"><span class="simulando">Simulando: <b>${mk && ch ? esc(ch.nome) : `Venda direta · ${r.categoria === 'minima' ? 'negociação' : 'preço cheio'}`}</b></span><span class="badge">${mk ? esc(E.descreverFaixa(fb.faixa)) : 'sem comissão'}</span></div>
    ${(() => { const kS = cat.social.kitSocial, ck = cat[r.categoria], emKit = !mk && !r.trava && kS > 1 && ck?.precoKit > 0; // kit: o destaque é o preço do kit
      return emKit ? `<span class="small resumo-rot">Preço de vitrine do kit (${kS} peças)</span>
    <div class="resumo-preco">${fmtR(ck.precoKit)} <span class="small">${fmtR(ck.precoKit / kS)} por peça${q !== kS ? ` · pedido de ${q} peças: ${fmtR(fb.preco)}` : ''}</span></div>`
      : !mk && !r.trava && q > 1 ? `<span class="small resumo-rot">Preço de vitrine por peça</span>
    <div class="resumo-preco">${fmtR(ck.unit)} <span class="small">pedido de ${q} peças: ${fmtR(fb.preco)}</span></div>` // sem kit: a vitrine é o preço da peça
      : `<span class="small resumo-rot">Preço de vitrine</span>
    <div class="resumo-preco">${fmtR(fb.preco)}${q > 1 ? ` <span class="small">${fmtR(fb.preco / q)} por peça</span>` : ''}</div>`; })()}
    ${ajusteHtml(r, mk)}
    ${frente.ic === 'ml' && mls.length > 1 ? `<div class="seg" role="group" aria-label="Modalidade do anúncio">${mls.map(m => `<button type="button" class="pill${m.id === id ? ' on' : ''}" data-action="deck" data-canal="${esc(m.id)}" aria-pressed="${m.id === id}">${modalidade(m)} <b>${fmtR(m.preco)}</b></button>`).join('')}</div>` : ''}
    ${mk ? '' : `<div class="seg">${pill('social', 'Preço cheio')}${pill('minima', 'Negociação')}</div>
      <p class="small resumo-real">Negocie entre <b>${fmtR(cat.minima.faixa.de)}</b> e <b>${fmtR(cat.minima.faixa.ate)}</b> por peça${kitS(cat[r.categoria])}</p>`}
    ${composicao(r.custoTotal, taxas, fb)}
    <details class="det-custos"${S.detAberto ? ' open' : ''}><summary><span>Ver detalhes do cálculo</span></summary>
    ${real > 0 ? `<p class="small calc-real resumo-real">Preço calculado: <b>${fmtR(real)}</b>. ${r.trava ? 'O preço está travado no valor combinado.' : r.descontoComercial > 0 ? `Com o desconto de ${fmtR(r.descontoComercial)}.` : Math.abs(fb.preco - real) < 0.005 ? '' : `O arredondamento para a vitrine ${fb.preco > real ? 'soma' : 'tira'} <b>${fmtR(Math.abs(fb.preco - real))}</b> ${fb.preco > real ? 'ao' : 'do'} seu preço.`}</p>` : ''}
    <p class="small compo-eq">${fmtR(r.custoTotal)} de produção + ${fmtR(taxas)} de taxas ${fb.lucro < 0 ? '−' : '+'} ${fmtR(Math.abs(fb.lucro))} de lucro = <b>${fmtR(fb.preco)}</b></p>
    <h4 class="det-h">Custo de produção</h4>${custoLinhas}
    <h4 class="det-h">Taxas e despesas</h4>
    ${linha(`Comissão ${mk && ch ? esc(ch.nome) : ''}`, fb.comissaoPctV - adsV, mk ? fb.faixa.comissao - ex : null)}
    ${linha('Ads e afiliado', adsV, ex)}
    ${linha('Tarifa fixa', fb.taxaFixaV - envF)}
    ${linha(`Envio pago por você (${UNID_FRETE[unidFrete(ch)]})`, envF + fixoF)}
    ${linha('Impostos', fb.impostoV, c.percImpostos || 0)}
    ${linha('Operação', fb.operacionalV, c.percOperacional || 0)}
    <div class="kv total"><span>Total de taxas e despesas</span><b>${fmtR(taxas)}</b></div>
    <div class="kv"><span>Valor líquido após taxas (paga a produção e o lucro)</span><b>${fmtR(fb.preco - taxas)}</b></div>
    </details>
    ${r.freteCliente > 0 ? `<div class="kv"><span>Total cobrado do cliente (frete de ${fmtR(r.freteCliente)} não é lucro)</span><b>${fmtR(r.totalCliente)}</b></div>` : ''}
    </div>
    ${paraDecidir(fb, pricing, meta, hi, horas, porReal, q)}
    <p class="small muted">Preço de vitrine é o calculado arredondado para terminar em ,90 (por peça ou kit nas vendas diretas, por anúncio no marketplace); até R$ 9,50 arredonda de R$ 0,10 em R$ 0,10. Nunca fica abaixo do piso. É o valor que você anuncia; lucro e taxas acima já usam ele.</p></div></div>`;
}
// Validações do preço atual: verde = ok, âmbar = atenção, vermelho = problema; cada uma com a leitura e o que fazer.
function paraDecidir(fb, pricing, meta, hi, horas, porReal, q) {
  // preço que atinge a margem-alvo (busca binária no mesmo breakdown usado no lucro)
  const precoPara = alvo => { let lo = 0, up = Math.max(fb.preco, 1) * 4; for (let i = 0; i < 50; i++) { const m = (lo + up) / 2; if (pricing.breakdown(m).margemReal < alvo) lo = m; else up = m; } return up; };
  const pp = v => q > 1 ? ` (${fmtR(v / q)} por peça)` : '', margem = fb.margemReal, piso = pricing.precoMinimo, folgaPiso = fb.preco - piso, folgaEq = fb.preco - hi;
  const itens = [];
  if (margem + 1e-9 >= meta.percMargem) itens.push(['ok', `Margem de <b>${fmtP(margem)}</b> atinge a meta de ${fmtP(meta.percMargem)}.`, 'Preço saudável: dá para manter ou testar um pouco acima.']);
  else if (margem + 1e-9 >= meta.percMargemMinima) { const alvo = precoPara(meta.percMargem); itens.push(['warn', `Margem de <b>${fmtP(margem)}</b> está abaixo da meta de ${fmtP(meta.percMargem)}.`, `Para chegar na meta, cobre <b>${fmtR(alvo)}</b>${pp(alvo)}, ou aceite a margem menor se o objetivo for volume.`]); }
  else { const alvo = precoPara(meta.percMargemMinima); itens.push(['err', `Margem de <b>${fmtP(margem)}</b> está abaixo da mínima de ${fmtP(meta.percMargemMinima)}.`, `Suba para pelo menos <b>${fmtR(alvo)}</b>${pp(alvo)} ou reduza custos (material, tempo, embalagem).`]); }
  if (folgaPiso >= -0.005) itens.push(['ok', `<b>${fmtR(folgaPiso)}</b> acima do piso de segurança (${fmtR(piso)}).`, folgaPiso > 0.005 ? `Desconto máximo sem passar da margem mínima: <b>${fmtR(folgaPiso)}</b>${pp(folgaPiso)}.` : 'Sem espaço para desconto: qualquer abatimento fica abaixo da margem mínima.']);
  else itens.push(['err', `<b>${fmtR(-folgaPiso)}</b> abaixo do piso de segurança (${fmtR(piso)}).`, 'Não dê desconto; reveja o preço antes de fechar.']);
  if (folgaEq > 0) itens.push([folgaEq / fb.preco < 0.15 ? 'warn' : 'ok', `Prejuízo só abaixo de <b>${fmtR(hi)}</b>${pp(hi)}: folga de ${fmtP(folgaEq / fb.preco)} no preço atual.`, folgaEq / fb.preco < 0.15 ? 'Folga curta: um imprevisto (falha, frete, devolução) já come o lucro.' : 'Boa proteção contra imprevistos.']);
  else itens.push(['err', `Neste preço você <b>paga para vender</b> (equilíbrio em ${fmtR(hi)}).`, 'Suba o preço ou não aceite o pedido.']);
  if (horas > 0) itens.push(['info', `Lucro por hora de impressão: <b>${fmtR(fb.lucro / horas)}</b> (${fmtH(horas)} de máquina).`, 'Compare entre peças: as de maior lucro por hora merecem prioridade na fila da impressora.']);
  if (porReal > 0) itens.push(['info', `Cada R$ 1,00 de desconto tira <b>${fmtR(porReal)}</b> do seu lucro.`, '']);
  const ruim = itens.some(x => x[0] === 'err'), atencao = itens.some(x => x[0] === 'warn');
  const veredito = ruim ? ['err', 'Preço arriscado'] : atencao ? ['warn', 'Preço apertado'] : ['ok', 'Preço saudável'];
  const ic = { ok: '✓', warn: '!', err: '✕', info: 'i' };
  return `<div class="resumo decidir-box"><div class="decidir-top"><h4>Para decidir</h4><span class="veredito ${veredito[0]}">${ic[veredito[0]]} ${veredito[1]}</span></div>
    <ul class="decidir">${itens.map(([t, txt, dica]) => `<li class="v-${t}"><span class="v-ic" aria-hidden="true">${ic[t]}</span><div>${txt}${dica ? `<span class="small v-dica">${dica}</span>` : ''}</div></li>`).join('')}</ul>`;
}
function resultado() {
  const d = S.draft, r = calcular(d), c = cfg();
  const soma = d.categoriaVenda === 'ecommerce' ? E.somaPercentuais(E.cfgMarketplace(c), maiorCom(canais().find(x => x.id === d.canalVendaId))) : E.somaPercentuais(c, 0);
  const avisos = [];
  const erros = S.calcErros ? errosCalc(d, r) : [];
  S.calcErros = erros.length ? erros : null;
  if (erros.length) avisos.push(`<div class="alert err" role="alert"><b>Para salvar, corrija:</b><ul>${erros.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`);
  if (soma >= 1) avisos.push(alerta(d.categoriaVenda === 'ecommerce' ? 'Impostos + operação + comissão + margem do marketplace somam 100% ou mais. Ajuste em Custos e margens.' : 'Impostos + operação + margem somam 100% ou mais. Ajuste em Custos e margens.'));
  if (!d.materiaisItens.some(it => it.materialId && it.peso > 0)) avisos.push(alerta('Informe filamento e peso para incluir o custo do material.', 'warn'));
  if (!(horasTotais(d) > 0)) avisos.push(alerta('Informe o tempo de impressão para incluir energia e máquina.', 'warn'));
  const cat = r.categorias;
  const canaisEcom = canais().filter(ch => E.faixasDoCanal(ch).some(f => f.comissao > 0 || f.taxaFixa > 0));
  const ec = cat.ecommerce, pl = r.producaoLote, fb = r.final, q = r.qtd || 1;
  const envF = r.categoria === 'ecommerce' ? envioDe(fb, ec.canal, d) : 0;
  const fixoF = r.categoria === 'ecommerce' ? ec.freteFixo || 0 : 0;
  if (d.categoriaVenda === 'ecommerce' && ec.kitIncompleto) avisos.push(alerta(`${d.quantidade} peças em kits de ${ec.kit} = ${ec.anuncios} anúncios, o último com ${ec.kitIncompleto} peça(s). As tarifas são cobradas por anúncio inteiro.`, 'warn'));
  if (!ec.pricing.pisoValido) avisos.push(alerta('Marketplace: com essas taxas nenhuma faixa de preço atinge a margem mínima. O preço mostrado não é recomendação.'));
  const tabComp = d.categoriaVenda === 'ecommerce' && canaisEcom.length > 1 ? `<h3 class="mt">Verificador: todos os marketplaces no mesmo preço</h3>
    <div class="grid g3"><div><label for="c-teste">Testar outro preço por anúncio (R$) <span class="hint">Simulação: não muda o orçamento. Vazio = preço sugerido de ${fmtR(ec.precoAnuncio)}.</span></label><input id="c-teste" type="number" min="0" step="0.01" value="${S.precoTeste || ''}" inputmode="decimal"></div></div>
    <div id="comp-tab">${tabelaComparacao(d, ec, canaisEcom)}</div>` : '';  const kitS = c => cat.social.kitSocial > 1 ? ` · kit de ${cat.social.kitSocial}: ${fmtR(c.precoKit)}` : '';
  const producao = !pl?.usaLote ? '' : pl.modo === 'compartilhado'
    ? `<h3 class="mt">Produção</h3><p class="small">Rateio: ${fmtP(pl.participacaoTotal || 0)} de uma fornada${pl.fornadasCompletas > 0 ? ` (${pl.fornadasCompletas} completa(s) + ${pl.pecasResiduais} peça(s))` : ''} · material ${r.pesoTotal.toFixed(0)} g · tempo ${fmtH(r.tempoImpressaoTotal)}</p>`
    : `<h3 class="mt">Produção</h3>${pl.fornadas.map(f => `<div class="kv"><span>Fornada ${f.numero}${f.tipo === 'parcial' ? ' (parcial' + (f.estimado ? ', estimada' : '') + ')' : f.completada ? ' (completada)' : ''}</span><b>${f.unidades} peça(s) · ${f.peso.toFixed(0)} g · ${fmtH(f.tempo)}</b></div>`).join('')}
      ${pl.excedente > 0 ? `<p class="small muted">Produção real de ${pl.producaoTotal} peças; o custo das ${pl.excedente} extras fica no estoque.</p>` : ''}`;
  // custo de produção mostrado dentro do cartão do preço (uma linha por item, só os que têm valor)
  const custoLinhas = [['Filamento', r.custoMaterial], [`Perdas de material (${fmtP(c.percPerdas)})`, r.perdaMaterial], ['Energia', r.custoEnergia], ['Depreciação da impressora', r.custoDepreciacao],
    ['Manutenção', r.custoManutencao], ['Mão de obra', r.maoObraTotal], ['Reserva para falhas', r.custoRisco], ['Embalagens e adicionais', r.custoExtrasItens], ['Custos indiretos', r.custosIndiretos]]
    .filter(([, v]) => v > 0.005).map(([rot, v]) => `<div class="kv"><span>${rot}</span><b>${fmtR(v)}</b></div>`).join('')
    + `<div class="kv sub"><span>Custo de produção${r.qtd > 1 ? ` · ${fmtR(r.custoTotal / r.qtd)} por peça` : ''}</span><b>${fmtR(r.custoTotal)}</b></div>`;
  return `${avisos.join('')}
    <h3>Preço de venda</h3>
    ${r.atacadoAtivo ? alerta(`Desconto de atacado de ${fmtP(c.descAtacado)} aplicado nas vendas diretas.`, 'info') : ''}
    ${r.descontoComercial > 0 || r.freteCliente > 0 ? `<div class="kv"><span>Total ao cliente (com desconto/frete)</span><b>${fmtR(r.totalCliente)}</b></div>
      <div class="kv"><span>Lucro após desconto</span><b>${fmtR(r.final.lucro)}</b></div>` : ''}
    ${r.trava ? `<div class="alert info">🔒 Preço travado em <b>${fmtR(r.trava.total)}</b> (${NOME_CAT[r.trava.categoria]}) desde ${fmtData(r.trava.data + 'T00:00:00')}. Mudanças de custo não alteram o valor combinado; o lucro mostrado usa os custos atuais.
      <br><button type="button" class="btn link" data-action="destravar">Destravar e recalcular</button></div>` : ''}
    ${r.final.abaixoMinimo && !r.trava ? alerta('Com este desconto o preço fica abaixo do piso de segurança.') : ''}
    ${resumoPreco(d, r, c, ec, envF, fixoF, cat, kitS, canaisEcom, custoLinhas)}
    ${producao}
    ${tabComp}
    <div class="row"><button type="button" class="btn" data-action="salvar-calc"${soma >= 1 ? ' disabled' : ''}>${S.editId ? 'Salvar alterações' : 'Salvar orçamento'}</button>
      <button type="button" class="btn ghost" data-action="whats">Copiar para WhatsApp</button>
      <button type="button" class="btn ghost" data-action="pdf">Gerar PDF</button></div>
    <div class="calc-bar"><div><b>${fmtR(fb.preco / q)}</b> <span class="small">por peça · total ${fmtR(r.totalCliente)}</span></div><button type="button" class="btn" data-action="salvar-calc"${soma >= 1 ? ' disabled' : ''}>Salvar</button></div>`;
}

// ---------- CRUD de materiais e impressoras (um só renderizador) ----------
const CRUD = {
  materials: { titulo: 'Materiais', singular: 'filamento', fields: [
      ['nome', 'Nome', 'text', 'PLA Preto 1,75 mm', 80], ['tipo', 'Tipo', 'text', 'PLA, PETG, ABS…', 30], ['marca', 'Marca', 'text', '', 60],
      ['peso_rolo', 'Peso do rolo (g)', 'num', '1000'], ['preco_rolo', 'Preço pago no rolo (R$)', 'num', '']],
    col: m => `${fmtR(+m.preco_rolo)} / ${m.peso_rolo} g · ${fmtR(+m.preco_rolo / +m.peso_rolo * 1000)}/kg` },
  printers: { titulo: 'Impressoras', singular: 'impressora', fields: [
      ['nome', 'Nome', 'text', 'Bambu Lab A1', 80], ['potencia', 'Potência média (W)', 'num', '95', 0, 'Consumo médio imprimindo, não o pico da fonte.'],
      ['valor_aquisicao', 'Valor pago (R$)', 'num', '3500'], ['vida_util', 'Vida útil estimada (horas)', 'num', '8000', 0, 'Base do rateio da depreciação.'],
      ['manutencao_mensal', 'Manutenção por mês (R$)', 'num', '50'], ['horas_mes', 'Horas imprimindo por mês', 'num', '180']],
    col: i => { const h = E.custoHoraImpressora(impE(i)), en = (+i.potencia || 0) / 1000 * (cfg().precoKWh || 0);
      return `${i.potencia} W · energia ${fmtR(en)} + depreciação ${fmtR(h.dep)} + manutenção ${fmtR(h.man)} por hora`; },
    destaque: i => `${fmtR(E.custoHoraImpressora(impE(i)).total + (+i.potencia || 0) / 1000 * (cfg().precoKWh || 0))}/h` },
};
const lista = t => t === 'materials' ? S.materials : S.printers;
// shortcut: compras ficam em user_settings.config (limite de 200 e dos 32 KB do jsonb); tabela própria quando houver relatórios de compras.
const listaCompras = () => (Array.isArray(S.settings.compras) ? S.settings.compras : []).filter(k => k && typeof k === 'object')
  .map(k => ({ id: String(k.id || ''), materialId: String(k.materialId || ''), data: /^\d{4}-\d{2}-\d{2}$/.test(k.data) ? k.data : hoje(), fornecedor: String(k.fornecedor ?? ''), peso: num(k.peso) || 1, preco: num(k.preco) }));
function compras() {
  const nomeMat = id => S.materials.find(m => m.id === id)?.nome || '(removido)';
  return `<div class="card"><h3>Registro de compras</h3>
    <p class="small muted">Anote cada rolo comprado: o histórico mostra quanto o quilo custou ao longo do tempo e pode atualizar o preço do filamento.</p>
    ${S.materials.length ? `<form data-form="compra" novalidate><div class="grid g3">
      <div><label for="k-mat">Filamento</label><select id="k-mat" name="materialId">${S.materials.map(m => `<option value="${esc(m.id)}">${esc(m.nome)}</option>`).join('')}</select></div>
      <div><label for="k-data">Data</label><input id="k-data" name="data" type="date" value="${hoje()}"></div>
      <div><label for="k-forn">Fornecedor</label><input id="k-forn" name="fornecedor" maxlength="60" placeholder="Loja, site…"></div>
      <div><label for="k-peso">Peso comprado (g)</label><input id="k-peso" name="peso" type="number" min="1" step="1" value="1000" inputmode="numeric"></div>
      <div><label for="k-preco">Preço pago (R$)</label><input id="k-preco" name="preco" type="number" min="0" step="0.01" inputmode="decimal"></div>
      <div><label class="mt"><input type="checkbox" name="atualizar" checked>Atualizar o preço do filamento</label></div></div>
      <button class="btn" type="submit">Registrar compra</button></form>` : '<p class="muted small">Cadastre um filamento acima para registrar compras.</p>'}
    ${listaCompras().length ? `<div class="table-wrap mt"><table><thead><tr><th>Data</th><th>Filamento</th><th>Fornecedor</th><th class="num">Peso</th><th class="num">Preço</th><th class="num">R$/kg</th><th></th></tr></thead><tbody>
      ${listaCompras().map(k => `<tr><td>${fmtData(k.data + 'T00:00:00')}</td><td>${esc(nomeMat(k.materialId))}</td><td>${esc(k.fornecedor)}</td><td class="num">${k.peso} g</td><td class="num">${fmtR(k.preco)}</td>
        <td class="num">${fmtR(k.preco / k.peso * 1000)}</td><td class="num"><button class="btn ghost sm" data-action="rm-compra" data-id="${esc(k.id)}">Excluir</button></td></tr>`).join('')}</tbody></table></div>` : ''}</div>`;
}
function crudView(t) {
  const C = CRUD[t], rows = lista(t), ed = S.editRow && S.editRow.t === t ? S.editRow.row : null;
  return `<div class="main-head"><h1>${C.titulo}</h1></div>
    ${isPro() ? '' : alerta(`Plano Free: até ${LIM[t]} ${t === 'materials' ? 'materiais' : 'impressora'} (${rows.length} usados).`, 'info')}
    <div class="card">${rows.length ? `<div class="table-wrap"><table><tbody>${rows.map(r => `<tr><td><b>${esc(r.nome)}</b>${r.tipo ? ' <span class="badge">' + esc(r.tipo) + '</span>' : ''}${C.destaque ? ` <span class="badge neutro" title="Custo por hora de máquina">${C.destaque(r)}</span>` : ''}<br><span class="small muted">${C.col(r)}</span></td>
      <td class="num"><button class="btn ghost sm" data-action="crud-edit" data-t="${t}" data-id="${esc(r.id)}">Editar</button> <button class="btn ghost sm" data-action="crud-rm" data-t="${t}" data-id="${esc(r.id)}">Excluir</button></td></tr>`).join('')}</tbody></table></div>`
      : `<p class="muted">Nenhum(a) ${C.singular} cadastrado(a).</p>`}</div>
    <form data-form="crud" data-t="${t}" class="card" novalidate><h3>${ed ? 'Editar' : 'Adicionar'} ${C.singular}</h3>
      <div class="grid g3">${C.fields.map(([k, l, ty, ph, max, hint]) => `<div><label for="f-${k}">${l}${hint ? `<span class="hint">${hint}</span>` : ''}</label>
        <input id="f-${k}" name="${k}" ${ty === 'num' ? 'type="number" min="0" step="0.01" inputmode="decimal"' : `maxlength="${max}"`} placeholder="${ph ? 'ex.: ' + esc(ph) : ''}" value="${ed ? esc(ed[k]) : ''}"></div>`).join('')}</div>
      <div class="row"><button class="btn" type="submit">${ed ? 'Salvar alterações' : 'Adicionar'}</button>${ed ? '<button type="button" class="btn ghost" data-action="crud-cancel">Cancelar</button>' : ''}</div></form>`;
}

// ---------- render e roteamento ----------
function render() {
  S.route = (location.hash.slice(2) || 'visao').split('?')[0];
  if (!views[S.route]) S.route = 'visao';
  if (S.route !== 'assistente') S.wiz = null; // sair do assistente descarta as respostas
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.getAttribute('href') === '#/' + S.route));
  view.innerHTML = views[S.route]();
  pintar(); rotular(view); window.makerTema?.();
  if (S.route === 'calc') guardarRascunho();
}
const totalG = d => (d.materiaisItens || []).reduce((t, it) => t + (num(it.peso) || 0), 0);
const fmtG = v => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' g';
function renderResultado() {
  const el = document.getElementById('calc-result'); if (!el) return;
  el.innerHTML = resultado(); pintar();
  const t = document.getElementById('mat-total'); if (t) t.textContent = 'Total: ' + fmtG(totalG(S.draft));
}

async function carregar() {
  const uidUser = S.user.id;
  const [p, st, m, i, c] = await Promise.all([
    sb.from('profiles').select('*').eq('id', uidUser).single(),
    sb.from('user_settings').select('config').eq('user_id', uidUser).maybeSingle(),
    sb.from('materials').select('*').order('nome'),
    sb.from('printers').select('*').order('nome'),
    sb.from('calculations').select('*').order('created_at', { ascending: false }).limit(1000),
  ]);
  S.profile = ok(p);
  if (S.profile.status !== 'active') return;
  S.settings = (ok(st) || {}).config || {};
  S.materials = ok(m); S.printers = ok(i); S.calcs = ok(c);
}
async function carregarFeedbacks() {
  try { S.meusFeedbacks = ok(await sb.from('feedback').select('kind,message,created_at').order('created_at', { ascending: false }).limit(20)); }
  catch { S.meusFeedbacks = []; }
  if (S.route === 'feedback') render();
}
async function carregarAdmin() {
  try {
    const [stats, users, invites, feedback] = await Promise.all(['admin_stats', 'admin_list_users', 'admin_list_invites', 'admin_list_feedback'].map(f => sb.rpc(f)));
    S.admin = { stats: ok(stats), users: ok(users), invites: ok(invites), feedback: ok(feedback) };
  } catch (e) { S.admin = null; view.innerHTML = alerta(msgErro(e)); return; }
  if (S.route === 'admin') render();
}
async function salvarSettings() {
  ok(await sb.from('user_settings').update({ config: S.settings, updated_at: new Date().toISOString() }).eq('user_id', S.user.id));
}

// ---------- ações ----------
const actions = {
  async sair() { S.saindo = true; apagarRascunho(); await sb.auth.signOut(); location.replace('./'); },
  async exemplos() {
    if (S.materials.length) return;
    const mats = ok(await sb.from('materials').insert(EXEMPLOS.materials).select());
    const imps = S.printers.length ? [] : [ok(await sb.from('printers').insert(EXEMPLOS.printer).select().single())];
    if (!extras().length) { S.settings.extras = EXEMPLOS.extras; await salvarSettings(); }
    S.materials = mats; S.printers = [...S.printers, ...imps];
    const d = S.draft;
    if (d) { d.materiaisItens.forEach(it => { if (!it.materialId) it.materialId = mats[0].id; }); if (!d.impressoraId && S.printers[0]) d.impressoraId = S.printers[0].id; }
    toast('Exemplos criados. Edite com os seus valores em Materiais e Impressoras.'); render();
  },
  async onboarded() { ok(await sb.from('profiles').update({ onboarded: true }).eq('id', S.user.id)); S.profile.onboarded = true; render(); },
  async 'copiar-convite'(b) { toast(await copiar(`${location.origin}/auth?convite=${encodeURIComponent(b.dataset.code)}`) ? 'Link de convite copiado. Envie para o beta tester.' : 'Não foi possível copiar neste navegador.'); },
  'editar-canal'(b) { S.editCanal = b.dataset.id; render(); document.getElementById('form-faixas')?.scrollIntoView({ block: 'center' }); },
  'cancelar-canal'() { S.editCanal = null; render(); },
  backup() {
    const limpa = r => { const { user_id, ...x } = r; return x; };
    const dados = { app: '028labs-maker', /* id do formato de backup: mantido para importar arquivos antigos */ versao: 1, exportado_em: new Date().toISOString(), settings: S.settings,
      materials: S.materials.map(limpa), printers: S.printers.map(limpa), calculations: S.calcs.map(limpa) };
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([JSON.stringify(dados, null, 1)], { type: 'application/json' })), download: `makerlab-backup-${hoje()}.json` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  },
  async 'rm-compra'(b) { S.settings.compras = listaCompras().filter(k => k.id !== b.dataset.id); await salvarSettings(); render(); },
  novo() { if (!descartar()) return; S.precoTeste = 0; S.draft = emptyDraft(); S.editId = null; S.sujo = false; if (S.route === 'calc') render(); },
  'add-mat'() { S.draft.materiaisItens.push({ lineId: uid(), materialId: ultimoMat(), peso: 0 }); render(); },
  'rm-mat'(b) { S.draft.materiaisItens = S.draft.materiaisItens.filter(x => x.lineId !== b.dataset.id); render(); },
  'add-ext'() { S.draft.extrasItens.push({ lineId: uid(), extraId: extras()[0]?.id || '', quantidade: 1 }); render(); },
  'rm-ext'(b) { S.draft.extrasItens = S.draft.extrasItens.filter(x => x.lineId !== b.dataset.id); render(); },
  async 'salvar-calc'() {
    const d = S.draft; let r = calcular(d);
    if (errosCalc(d, r).length) { S.calcErros = true; renderResultado(); document.querySelector('#calc-result .alert.err')?.scrollIntoView({ block: 'center' }); return; }
    if (S.editId) d.vendas = S.calcs.find(c => c.id === S.editId)?.input?.vendas || d.vendas; // vendas lançadas no histórico valem mais que o rascunho
    if (!STATUS_TRAVA.includes(d.status)) d.precoTravado = null;
    else if (!d.precoTravado) d.precoTravado = { total: r.final.preco, precoBase: r.precoBase, categoria: r.categoria, data: hoje() };
    r = calcular(d);
    const row = { nome: d.nome.trim(), quantidade: d.quantidade, categoria: r.categoria, custo_total: r2(r.custoTotal), preco: r2(r.final.preco), lucro: r2(r.final.lucro), input: d };
    const saved = ok(S.editId ? await sb.from('calculations').update(row).eq('id', S.editId).select().single()
      : await sb.from('calculations').insert(row).select().single());
    S.calcs = [saved, ...S.calcs.filter(c => c.id !== saved.id)];
    S.editId = saved.id; S.sujo = false; toast('Orçamento salvo.'); render();
    try { const m = d.materiaisItens.find(it => it.materialId)?.materialId; if (m) localStorage.setItem(ultimoMatKey(), m); } catch { /* sem armazenamento */ }
  },
  abrir(b) { const d = pedidoDe(b.dataset.id); if (!d || !descartar()) return; S.sujo = false; S.precoTeste = 0; S.draft = d; S.editId = b.dataset.id; location.hash = '#/calc'; },
  destravar() { const d = S.draft; d.precoTravado = null; if (STATUS_TRAVA.includes(d.status)) d.status = 'Orçamento'; render(); },
  duplicar(b) {
    const proprio = b.dataset.id === S.editId && S.route === 'calc';
    const d = proprio ? structuredClone(S.draft) : pedidoDe(b.dataset.id); if (!d || (!proprio && !descartar())) return; S.sujo = false;
    Object.assign(d, { status: 'Orçamento', precoTravado: null, data: hoje(), vendas: [] });
    d.materiaisItens.forEach(it => { it.lineId = uid(); }); d.extrasItens.forEach(it => { it.lineId = uid(); });
    S.draft = d; S.editId = null; S.calcErros = null; toast('Cópia criada. Ajuste e salve como um novo orçamento.');
    if (S.route === 'calc') render(); else location.hash = '#/calc';
  },
  async whats(b) {
    const id = b.dataset.id, d = id ? pedidoDe(id) : S.draft, cod = codigo(id || S.editId);
    toast(await copiar(textoWhatsApp(d, calcular(d), cod)) ? `Texto copiado. Cole na conversa do WhatsApp.${negocio() ? '' : AVISO_NEGOCIO}` : 'Não foi possível copiar neste navegador.');
  },
  pdf(b) { const id = b.dataset.id, d = id ? pedidoDe(id) : S.draft; if (!negocio()) toast(AVISO_NEGOCIO.trim()); imprimirPdf(d, calcular(d), codigo(id || S.editId)); },
  async 'rm-calc'(b) {
    if (!confirm('Excluir este cálculo?')) return;
    ok(await sb.from('calculations').delete().eq('id', b.dataset.id));
    S.calcs = S.calcs.filter(c => c.id !== b.dataset.id); if (S.editId === b.dataset.id) S.editId = null; render();
  },
  csv() {
    if (!isPro()) return toast('Exportação em CSV faz parte do plano Pro.');
    // Prefixo ' evita injeção de fórmulas ao abrir no Excel/Sheets.
    const cel = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const linhas = [['codigo', 'data', 'cliente', 'produto', 'quantidade', 'status', 'preco_escolhido', 'custo_total', 'valor', 'lucro'],
      ...S.calcs.map(c => [codigo(c.id), dataPedido(c), c.input?.cliente || '', c.nome, c.quantidade, c.input?.status || 'Orçamento', NOME_CAT[c.categoria], c.custo_total, c.preco, c.lucro])];
    const blob = new Blob(['﻿' + linhas.map(l => l.map(cel).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'makerlab-historico.csv'; a.click(); URL.revokeObjectURL(a.href);
  },
  'crud-edit'(b) { S.editRow = { t: b.dataset.t, row: lista(b.dataset.t).find(x => x.id === b.dataset.id) }; render(); document.querySelector('form[data-form=crud] input')?.focus(); },
  'crud-cancel'() { S.editRow = null; render(); },
  async 'crud-rm'(b) {
    if (!confirm('Excluir? Cálculos salvos que usam este item continuam no histórico.')) return;
    const t = b.dataset.t; ok(await sb.from(t).delete().eq('id', b.dataset.id));
    S[t] = lista(t).filter(x => x.id !== b.dataset.id); render();
  },
  'comp-ord'(b) {
    const col = b.dataset.col, o = S.compOrd || { col: 'lucro', dir: -1 };
    // mesma coluna inverte; coluna nova começa do maior (canal: A→Z)
    S.compOrd = o.col === col ? { col, dir: -o.dir } : { col, dir: col === 'canal' ? 1 : -1 };
    const el = document.getElementById('comp-tab'); if (!el) return;
    const d = S.draft, r = calcular(d); el.innerHTML = tabelaComparacao(d, r.categorias.ecommerce, canais().filter(ch => E.faixasDoCanal(ch).some(f => f.comissao > 0 || f.taxaFixa > 0))); pintar(); rotular(el);
    el.querySelector(`[data-col="${col}"]`)?.focus();
  },
  'usar-imp-padrao'() {
    const i = S.printers.find(x => x.id === S.settings.impressoraPadraoId) || S.printers[0]; if (!i) return;
    const set = (k, v) => { const el = document.getElementById('p-' + k); if (el && v != null) el.value = v; };
    set('potenciaPadraoW', i.potencia); set('valorImpressoraPadrao', i.valor_aquisicao); set('vidaUtilPadrao', i.vida_util); set('manutencaoMensalPadrao', i.manutencao_mensal); set('horasMesPadrao', i.horas_mes);
    toast(`Dados de ${i.nome} preenchidos. Clique em "Salvar margens e impostos" para gravar.`);
  },
  'aj-reset'() { S.draft.precoAjuste = null; S.sujo = true; renderResultado(); guardarRascunho(); },
  deck(b) {
    const d = S.draft, k = b.dataset.canal;
    d.precoAjuste = null;
    if (k === 'direta') { if (d.categoriaVenda === 'ecommerce') d.categoriaVenda = 'social'; } else Object.assign(d, { categoriaVenda: 'ecommerce', canalVendaId: k });
    S.sujo = true; S.deckAnim = k; renderResultado(); guardarRascunho();
  },
  vender(b) { S.vendaId = b.dataset.id; render(); const f = document.getElementById('form-venda'); f?.scrollIntoView({ block: 'start' }); f?.querySelector('input')?.focus(); },
  'fechar-venda'() { S.vendaId = null; render(); },
  async 'rm-venda'(b) {
    const c = S.calcs.find(x => x.id === S.vendaId); if (!c || !confirm('Excluir esta venda lançada?')) return;
    await salvarVendas(c, { ...c.input, vendas: N.vendasDe(c).filter(v => v.id !== b.dataset.id) }); toast('Venda excluída.');
  },
  'wiz-voltar'() { lerWiz(document.querySelector('form[data-form=wiz]')); S.wiz.passo = Math.max(0, S.wiz.passo - 1); render(); },
  async 'params-reset'() { if (!confirm('Restaurar os parâmetros padrão?')) return; delete S.settings.params; await salvarSettings(); toast('Parâmetros restaurados.'); render(); },
  async 'rm-canal'(b) { S.settings.canais = canais().filter(c => c.id !== b.dataset.id); await salvarSettings(); render(); },
  async 'canais-reset'() { delete S.settings.canais; await salvarSettings(); render(); },
  async 'rm-extra'(b) { S.settings.extras = extras().filter(x => x.id !== b.dataset.id); await salvarSettings(); render(); },
  'admin-reload'() { S.admin = null; render(); },
  async 'admin-save'(b) {
    const tr = b.closest('tr'), q = n => tr.querySelector(`[name=${n}]`);
    ok(await sb.rpc('admin_update_user', { target: b.dataset.id, new_plan: q('plan').value, new_is_beta: q('beta').checked,
      new_status: q('status').value, new_expires_at: q('expires').value ? q('expires').value + 'T23:59:59Z' : null }));
    toast('Usuário atualizado.'); S.admin = null; render();
  },
};

// Importa um backup: só colunas conhecidas, ids novos e referências (filamento/impressora) remapeadas.
// Pedido no formato do app original (campos soltos, sem "input"): vira o rascunho do Maker.
function pedidoImportado(c) {
  const x = c.input && typeof c.input === 'object' ? { ...c.input } : { ...c };
  x.nome = String(x.nome || x.produto || c.nome || 'Orçamento importado').slice(0, 120);
  if (x.horas == null && x.minutos == null && x.dias == null && num(x.tempoImpressao) > 0) {
    const min = Math.round(num(x.tempoImpressao) * 60); x.horas = Math.floor(min / 60); x.minutos = min % 60;
  }
  delete x.produto; delete x.tempoImpressao; delete x.id; delete x.numero; delete x.materialId; delete x.peso;
  return normalizeDraft(x);
}
// Histórico de compras dos filamentos do app original vira o registro de compras (sem repetições).
const comprasDoHistorico = mats => { const vistos = new Set(); return mats.flatMap(m => (Array.isArray(m.historico) ? m.historico : []).map(h => ({
  id: uid(), materialId: m.id, data: /^\d{4}-\d{2}-\d{2}$/.test(h.data) ? h.data : hoje(), fornecedor: String(h.fornecedor || '').slice(0, 60), peso: num(m.peso_rolo) || 1000, preco: num(h.precoRolo),
})).filter(k => k.preco > 0 && !vistos.has(k.materialId + k.data + k.fornecedor + k.preco) && vistos.add(k.materialId + k.data + k.fornecedor + k.preco))); };
function progresso(txt, pct) {
  const el = document.getElementById('imp-prog'); if (!el) return;
  el.hidden = pct == null && !txt; el.classList.toggle('erro', pct == null && !!txt);
  el.querySelector('progress').hidden = pct == null; el.querySelector('progress').value = pct ?? 0; el.querySelector('span').textContent = txt;
}
// Exportação do app original da 028Labs ({ config, materiais, impressoras, extras, canais, pedidos }) → backup do Maker
const doAppOriginal = o => ({ app: '028labs-maker', versao: 1,
  settings: { params: o.config || {}, extras: Array.isArray(o.extras) ? o.extras : [], ...(Array.isArray(o.canais) ? { canais: o.canais } : {}) },
  materials: (o.materiais || []).map(m => ({ id: m.id, nome: m.nome, tipo: m.tipo || '', marca: m.marca || '', peso_rolo: m.pesoRolo, preco_rolo: m.precoRolo, historico: m.historico })),
  printers: (o.impressoras || []).map(i => ({ id: i.id, nome: i.nome, potencia: i.potencia, valor_aquisicao: i.valorAquisicao, vida_util: i.vidaUtil, manutencao_mensal: i.manutencaoMensal, horas_mes: i.horasMes })),
  calculations: Array.isArray(o.pedidos) ? o.pedidos : [] });
async function importarBackup(file) {
  const falha = m => { progresso(m, null); toast(m); }; // fica escrita na tela; não passa pelo tradutor de erros
  if (file.size > 3e6) return falha('Arquivo grande demais para um backup (máx. 3 MB).');
  progresso('Lendo o arquivo…', 5);
  let b; try { b = JSON.parse(await file.text()); } catch { return falha('Arquivo inválido: não é um arquivo de backup (.json) legível.'); }
  if (b && !b.app && Array.isArray(b.materiais) && Array.isArray(b.pedidos)) b = doAppOriginal(b);
  if (b?.app !== '028labs-maker' || !Array.isArray(b.materials) || !Array.isArray(b.printers) || !Array.isArray(b.calculations)) return falha('Este arquivo não é um backup do MakerLab nem uma exportação da calculadora 028Labs.');
  if (!confirm(`Importar ${b.materials.length} filamento(s), ${b.printers.length} impressora(s) e ${b.calculations.length} orçamento(s)? As configurações atuais serão substituídas.`)) return progresso('', null);
  const pick = (r, ks) => Object.fromEntries(ks.filter(k => r[k] != null).map(k => [k, r[k]]));
  const settingsB = b.settings && typeof b.settings === 'object' && !Array.isArray(b.settings) ? { ...b.settings } : null;
  const criados = { calculations: [], printers: [], materials: [] };
  try {
    // 1) monta os orçamentos e recalcula preço/custo/lucro com os dados do próprio backup, antes de gravar
    progresso('Conferindo os orçamentos…', 15);
    const antes = { settings: S.settings, materials: S.materials, printers: S.printers };
    let calcs;
    try {
      if (settingsB) S.settings = settingsB;
      S.materials = b.materials; S.printers = b.printers;
      calcs = b.calculations.map(c => { const d = pedidoImportado(c), r = calcular(d);
        return { d, row: { nome: d.nome.trim() || 'Orçamento importado', quantidade: d.quantidade, categoria: r.categoria, custo_total: r2(r.custoTotal), preco: r2(r.final.preco), lucro: r2(r.final.lucro) } }; });
    } finally { Object.assign(S, antes); }
    // 2) grava em lotes; se algo falhar, apaga o que este import criou
    const lote = async (t, rows) => rows.length ? ok(await sb.from(t).insert(rows).select('id')) : [];
    progresso(`Importando ${b.materials.length} filamento(s)…`, 35);
    const novosM = await lote('materials', b.materials.map(r => pick(r, ['nome', 'tipo', 'marca', 'peso_rolo', 'preco_rolo'])));
    criados.materials = novosM.map(x => x.id);
    const mapM = Object.fromEntries(b.materials.map((r, k) => [r.id, novosM[k].id]));
    progresso(`Importando ${b.printers.length} impressora(s)…`, 55);
    const novosP = await lote('printers', b.printers.map(r => pick(r, ['nome', 'potencia', 'valor_aquisicao', 'vida_util', 'manutencao_mensal', 'horas_mes'])));
    criados.printers = novosP.map(x => x.id);
    const mapP = Object.fromEntries(b.printers.map((r, k) => [r.id, novosP[k].id]));
    progresso(`Importando ${calcs.length} orçamento(s)…`, 75);
    const novosC = await lote('calculations', calcs.map(({ d, row }) => ({ ...row, input: { ...d, impressoraId: mapP[d.impressoraId] || '',
      materiaisItens: d.materiaisItens.map(it => ({ ...it, materialId: mapM[it.materialId] || '' })) } })));
    criados.calculations = novosC.map(x => x.id);
    if (settingsB) {
      progresso('Salvando as configurações…', 90);
      const compras = [...(Array.isArray(settingsB.compras) ? settingsB.compras : []), ...comprasDoHistorico(b.materials)].slice(0, 200);
      S.settings = { ...settingsB, compras: compras.map(k => ({ ...k, materialId: mapM[k.materialId] || k.materialId })) };
      if (mapP[S.settings.impressoraPadraoId]) S.settings.impressoraPadraoId = mapP[S.settings.impressoraPadraoId];
      await salvarSettings();
    }
  } catch (e) {
    progresso('Desfazendo a importação…', 100);
    for (const t of ['calculations', 'printers', 'materials']) if (criados[t].length) await sb.from(t).delete().in('id', criados[t]);
    const det = String(e?.message || e || '').slice(0, 160);
    return falha(`Nada foi importado. ${msgErro(e)}${det && !msgErro(e).includes(det) ? ` (detalhe: ${det})` : ''}`);
  }
  await carregar(); render(); progresso('Pronto!', 100);
  toast(`Backup importado: ${b.materials.length} filamento(s), ${b.printers.length} impressora(s) e ${b.calculations.length} orçamento(s).`);
}
const forms = {
  async convite(fd) {
    const codigo = String(fd.get('codigo') || '').trim().slice(0, 40); if (!codigo) return toast('Informe o código de convite.');
    const r = ok(await sb.rpc('resgatar_convite', { codigo }));
    if (r !== 'ok') return toast('Código de convite inválido ou já utilizado.');
    sessionStorage.removeItem('mk-convite'); location.reload();
  },
  async compra(fd) {
    const materialId = String(fd.get('materialId') || ''), peso = num(fd.get('peso')), preco = num(fd.get('preco'));
    if (!S.materials.some(m => m.id === materialId) || !(peso > 0) || !(preco > 0)) return toast('Informe filamento, peso e preço pago.');
    if (listaCompras().length >= 200) return toast('Limite de 200 compras registradas. Exclua as mais antigas.');
    const data = /^\d{4}-\d{2}-\d{2}$/.test(fd.get('data')) ? fd.get('data') : hoje();
    S.settings.compras = [{ id: uid(), materialId, data, fornecedor: String(fd.get('fornecedor') || '').trim().slice(0, 60), peso, preco }, ...listaCompras()]
      .sort((a, b) => b.data.localeCompare(a.data));
    await salvarSettings();
    if (fd.get('atualizar')) {
      const n = ok(await sb.from('materials').update({ peso_rolo: peso, preco_rolo: preco }).eq('id', materialId).select().single());
      S.materials = S.materials.map(m => m.id === materialId ? n : m);
    }
    toast(fd.get('atualizar') ? 'Compra registrada e preço do filamento atualizado.' : 'Compra registrada.'); render();
  },
  async impPadrao(fd) { const id = String(fd.get('impressoraPadraoId') || ''); if (!S.printers.some(i => i.id === id)) return; S.settings.impressoraPadraoId = id; await salvarSettings(); toast('Impressora padrão salva.'); },
  async negocio(fd) {
    S.settings.negocio = String(fd.get('negocio') || '').trim().slice(0, 80);
    S.settings.orc = Object.fromEntries(ORC_CAMPOS.map(([k, , max]) => [k, String(fd.get(k) || '').trim().slice(0, max)]));
    await salvarSettings(); toast('Dados do negócio salvos.');
  },
  async params(fd) {
    const params = {};
    PARAMS.forEach(([k, , t]) => { const v = num(fd.get(k)); params[k] = t === 'pct' ? Math.min(v, 95) / 100 : v; });
    params.ajusteMaxPct = Math.round(Math.min(500, Math.max(100, params.ajusteMaxPct || 200))); params.ajusteAbaixoPisoPct = Math.round(Math.min(50, Math.max(0, params.ajusteAbaixoPisoPct)));
    params.impedirPrecoAbaixoMinimo = !!fd.get('impedirPrecoAbaixoMinimo');
    const c = { ...E.DEFAULT_CONFIG, ...params };
    const erro = validarParams(c); if (erro) return toast(erro);
    S.settings.perfilShopee = ['cnpj', 'cpf', 'cpf450'].includes(fd.get('perfilShopee')) ? fd.get('perfilShopee') : 'cnpj';
    S.settings.params = params; await salvarSettings(); toast('Parâmetros salvos.');
  },
  async venda(fd) {
    const c = S.calcs.find(x => x.id === S.vendaId); if (!c) return;
    const { restante } = N.estoqueDe(c), qtd = Math.floor(num(fd.get('qtd'))), valor = num(fd.get('valor')), data = String(fd.get('data') || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return toast('Informe a data da venda.');
    if (!(qtd >= 1)) return toast('Informe quantas peças foram vendidas.');
    if (qtd > restante) return toast(`Só restam ${restante} peça(s) deste lote.`);
    if (!(valor > 0)) return toast('Informe o valor recebido.');
    const canal = String(fd.get('canal') || 'direta'), t = taxasVenda(canal, valor, qtd);
    if (canal !== 'direta' && !t.ch) return toast('Escolha onde a venda foi feita.');
    const extra = Math.max(0, num(fd.get('extra')));
    const lucro = r2(N.lucroVenda({ valor, qtd, custoUnit: (+c.custo_total || 0) / (+c.quantidade || 1), pct: t.pct, fixaPorPeca: t.fixaPorPeca }) - extra);
    const vendas = [...N.vendasDe(c), { id: uid(), data, qtd, valor: r2(valor), canal, canalNome: t.ch ? t.ch.nome.slice(0, 40) : 'Venda direta', cliente: String(fd.get('cliente') || '').trim().slice(0, 80), extra: r2(extra), lucro }];
    // shortcut: vendas ficam no input do orçamento (jsonb de até 32 KB; ~200 bytes por venda, 100 cabem com folga); tabela própria se um lote precisar de mais
    if (vendas.length > 100) return toast('Limite de 100 vendas por lote. Duplique o orçamento para começar um novo lote.');
    const st = c.input?.status || 'Orçamento', abrir = st === 'Orçamento' || st === 'Cancelado';
    await salvarVendas(c, { ...c.input, vendas, ...(abrir ? { status: 'Aprovado', precoTravado: c.input?.precoTravado || { total: +c.preco, precoBase: +c.preco, categoria: c.categoria, data: hoje() } } : {}) });
    toast('Venda lançada.');
  },
  async wiz(fd, f) {
    lerWiz(f);
    if (S.wiz.passo < WIZ_PASSOS.length - 1) { S.wiz.passo++; render(); return; }
    const { params, perfilShopee } = N.configRapida(S.wiz.r), novo = { ...(S.settings.params || {}), ...params };
    const erro = validarParams({ ...E.DEFAULT_CONFIG, ...novo }); if (erro) return toast(erro);
    S.settings.params = novo; S.settings.perfilShopee = perfilShopee; S.settings.configRapida = hoje();
    await salvarSettings(); S.wiz = null; toast('Configuração salva. Ajuste o que quiser em Custos e margens.'); location.hash = '#/config';
  },
  async faixas(fd) {
    const nome = String(fd.get('nome') || '').trim().slice(0, 40), cor = String(fd.get('cor') || '');
    if (!nome) return toast('Informe o nome do canal.');
    const faixas = [];
    for (let i = 0; fd.has('de-' + i) && i < 20; i++) {
      const de = i === 0 ? 0 : num(fd.get('de-' + i)), comissao = Math.min(num(fd.get('com-' + i)), 90) / 100, taxaFixa = num(fd.get('taxa-' + i)), taxaPct = Math.min(num(fd.get('pct-' + i)), 90) / 100;
      if (i === 0 || de > 0 || fd.get('com-' + i) !== '' || fd.get('taxa-' + i) !== '' || taxaPct > 0) faixas.push({ de, comissao, taxaFixa, ...(taxaPct > 0 ? { taxaPct } : {}) });
    }
    if (new Set(faixas.map(f => f.de)).size !== faixas.length) return toast('Duas faixas começam no mesmo valor. Ajuste o "a partir de".');
    if (faixas.every(f => f.comissao + (f.taxaPct || 0) >= 0.95)) return toast('Comissão + tarifa % somam 95% ou mais em todas as faixas: não sobra preço possível.');
    const freteUnidade = UNID_FRETE[fd.get('freteUnidade')] ? fd.get('freteUnidade') : 'anuncio', percExtra = Math.min(num(fd.get('percExtra')), 50) / 100;
    if (faixas.every(f => f.comissao + (f.taxaPct || 0) + percExtra >= 0.95)) return toast('Comissão + tarifa % + ads/afiliado somam 95% ou mais em todas as faixas.');
    const id = S.editCanal;
    const freteAPartir = num(fd.get('freteAPartir')), freteVendedor = num(fd.get('freteVendedor'));
    S.settings.canais = canais().map(x => x.id === id ? { ...x, nome, cor: HEX.test(cor) ? cor : undefined, faixas, comissao: Math.max(...faixas.map(f => f.comissao)), freteAPartir, freteVendedor, freteUnidade, percExtra } : x);
    S.editCanal = null; await salvarSettings(); toast('Canal salvo.'); render();
  },
  async canal(fd) {
    const nome = String(fd.get('nome') || '').trim().slice(0, 40), comissao = Math.min(num(fd.get('comissao')), 90) / 100, taxaFixa = num(fd.get('taxaFixa'));
    if (!nome) return toast('Informe o nome do canal.');
    if (canais().length >= 20) return toast('Limite de 20 canais.');
    S.settings.canais = [...canais(), { id: 'canal-' + uid(), nome, comissao, faixas: [{ de: 0, comissao, taxaFixa }] }];
    await salvarSettings(); render();
  },
  async extra(fd) {
    const nome = String(fd.get('nome') || '').trim().slice(0, 60);
    if (!nome) return toast('Informe o nome do item.');
    if (extras().length >= 50) return toast('Limite de 50 itens.');
    S.settings.extras = [...extras(), { id: 'extra-' + uid(), nome, valor: num(fd.get('valor')), tipoCobranca: fd.get('tipoCobranca') === 'fixo' ? 'fixo' : 'unidade' }];
    await salvarSettings(); render();
  },
  async crud(fd, form) {
    const t = form.dataset.t, row = {};
    for (const [k, l, ty] of CRUD[t].fields) {
      row[k] = ty === 'num' ? num(fd.get(k)) : String(fd.get(k) || '').trim();
      if (k === 'nome' && !row[k]) return toast(`Informe: ${l}.`);
    }
    if (t === 'materials' && !(row.peso_rolo > 0)) return toast('Informe o peso do rolo em gramas.');
    if (t === 'printers' && (!(row.vida_util > 0) || !(row.horas_mes > 0))) return toast('Vida útil e horas por mês precisam ser maiores que zero.');
    if (t === 'printers' && row.horas_mes > 744) return toast('Um mês tem no máximo 744 horas.');
    const ed = S.editRow && S.editRow.t === t ? S.editRow.row : null;
    const saved = ok(ed ? await sb.from(t).update(row).eq('id', ed.id).select().single() : await sb.from(t).insert(row).select().single());
    S[t] = [...lista(t).filter(x => x.id !== saved.id), saved].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    S.editRow = null; toast('Salvo.'); render();
  },
  async perfil(fd) {
    const display_name = String(fd.get('display_name') || '').trim().slice(0, 80);
    ok(await sb.from('profiles').update({ display_name }).eq('id', S.user.id)); S.profile.display_name = display_name; toast('Dados salvos.');
  },
  async senha(fd, form) {
    const password = String(fd.get('senha') || '');
    if (password.length < 8) return toast('A senha precisa ter pelo menos 8 caracteres.');
    ok(await sb.auth.updateUser({ password })); form.reset(); toast('Senha alterada.');
  },
  async excluir(fd) {
    if (fd.get('confirma') !== 'EXCLUIR') return toast('Digite EXCLUIR para confirmar.');
    ok(await sb.rpc('delete_my_account')); apagarRascunho(); await sb.auth.signOut(); location.replace('./');
  },
  async feedback(fd, form) {
    const message = String(fd.get('message') || '').trim();
    if (message.length < 3) return toast('Escreva sua mensagem.');
    ok(await sb.from('feedback').insert({ kind: fd.get('kind'), message: message.slice(0, 2000), page: S.lastRoute || null }));
    form.reset(); toast('Obrigado! Feedback enviado.'); S.meusFeedbacks = null; render();
  },
  async 'admin-config'(fd) {
    const max = String(fd.get('max_users') || '').trim();
    ok(await sb.rpc('admin_set_config', { new_invite_only: !!fd.get('invite_only'), new_max_users: max === '' ? null : Math.floor(num(max)) }));
    toast('Configuração salva.'); S.admin = null; render();
  },
  async 'admin-invite'(fd) {
    const code = ok(await sb.rpc('admin_create_invite', { uses: Math.max(1, Math.floor(num(fd.get('uses')))), beta: !!fd.get('beta'), note: String(fd.get('note') || '').slice(0, 200) || null }));
    S.admin = null; render(); toast('Convite criado: ' + code);
  },
};

view.addEventListener('click', e => {
  const b = e.target.closest('[data-action]');
  if (b && actions[b.dataset.action]) { if (b.tagName !== 'A') e.preventDefault(); acao(b, () => actions[b.dataset.action](b)); }
});
document.querySelector('.side-foot').addEventListener('click', e => { if (e.target.closest('[data-action=sair]')) actions.sair(); });
view.addEventListener('submit', e => {
  const f = e.target.closest('form[data-form]');
  if (!f) { e.preventDefault(); return; }
  e.preventDefault(); acao(f.querySelector('button[type=submit]'), () => forms[f.dataset.form](new FormData(f), f));
});
view.addEventListener('click', e => { // seções recolhíveis: lembra quais o maker fechou
  const det = e.target.closest('summary')?.parentElement; if (!det?.dataset.sec) return;
  setTimeout(() => { const f = new Set(fechadas()); det.open ? f.delete(det.dataset.sec) : f.add(det.dataset.sec); try { localStorage.setItem(SEC_KEY, JSON.stringify([...f])); } catch { /* sem armazenamento */ } });
});
document.addEventListener('click', e => document.querySelectorAll('details.menu-acoes[open]').forEach(m => { if (!m.contains(e.target) || e.target.closest('.menu button')) m.open = false; }));
view.addEventListener('toggle', e => { if (e.target.classList?.contains('sec-cfg')) (S.secCfg ||= new Set(['margens']))[e.target.open ? 'add' : 'delete'](e.target.dataset.sec); }, true); // seções abertas continuam abertas ao salvar
view.addEventListener('toggle', e => { if (e.target.classList?.contains('det-custos')) S.detAberto = e.target.open; }, true); // lembra aberto/fechado entre recálculos
const valAjuste = el => num(el.dataset.vals.split(' ')[Math.round(num(el.value))]);
const draftAjuste = el => { const v = valAjuste(el), dv = num(el.dataset.div) || 1; return { ...S.draft, precoAjuste: { categoria: el.dataset.cat, unit: v / dv, ...(dv > 1 ? { kit: v } : {}) }, categoriaVenda: el.dataset.cat === 'ecommerce' ? 'ecommerce' : 'social' }; };
view.addEventListener('change', e => {
  if (e.target.matches('.st-rapido')) { const c = S.calcs.find(x => x.id === e.target.dataset.id), st = e.target.value; if (!c || !STATUS.includes(st)) return;
    const trava = STATUS_TRAVA.includes(st) ? c.input?.precoTravado || { total: +c.preco, precoBase: +c.preco, categoria: c.categoria, data: hoje() } : null;
    acao(null, async () => { await salvarVendas(c, { ...c.input, status: st, precoTravado: trava }); toast(`Status: ${st}${trava ? ' (preço travado)' : ''}.`); }); return; }
  if (e.target.id === 'c-ajuste') { S.draft = draftAjuste(e.target); S.sujo = true; renderResultado(); guardarRascunho(); document.getElementById('c-ajuste')?.focus(); return; }
  const f = e.target.matches('[data-backup]') && e.target.files[0]; if (!f) return;
  acao(null, () => importarBackup(f)).finally(() => { e.target.value = ''; });
});
const autoAlt = el => { el.style.height = 'auto'; el.style.height = el.scrollHeight + 2 + 'px'; };
view.addEventListener('focusin', e => { if (e.target.classList?.contains('auto-alt')) autoAlt(e.target); });
view.addEventListener('input', e => {
  if (e.target.classList?.contains('auto-alt')) autoAlt(e.target);
  if (e.target.id === 'c-ajuste') { // prévia leve enquanto arrasta (o resto atualiza ao soltar)
    const r = calcular(draftAjuste(e.target)), set = (sel, t) => { const x = document.querySelector(sel); if (x) x.textContent = t; };
    const v = valAjuste(e.target), k = num(e.target.dataset.kit); e.target.setAttribute('aria-valuetext', fmtR(v));
    const dv = num(e.target.dataset.div) || 1; set('#aj-val', dv > 1 ? `${fmtR(v)} · ${fmtR(v / dv)} por peça` : fmtR(v) + (k > 1 ? ` · kit de ${k}: ${fmtR(v * k)}` : '')); { const rp = document.querySelector('.resumo-preco'), q = Math.max(1, num(S.draft.quantidade)); // venda direta: destaque = kit (dv>1) ou peça, como no resumo
      if (rp) rp.innerHTML = e.target.dataset.cat === 'ecommerce' ? fmtR(r.final.preco) : dv > 1 ? `${fmtR(v)} <span class="small">${fmtR(v / dv)} por peça</span>` : `${fmtR(v)}${q > 1 ? ` <span class="small">pedido de ${q} peças: ${fmtR(r.final.preco)}</span>` : ''}`; } set('#aj-luc', `lucro ${fmtR(r.final.lucro)} (${fmtP(r.final.margemReal)})`);
    return; }
  if (e.target.dataset.hist) { S.hist[e.target.dataset.hist] = e.target.value; const t = document.getElementById('hist-tabela'); t.innerHTML = histTabela(); rotular(t); return; }
  if (e.target.id === 'c-teste') { S.precoTeste = num(e.target.value); const d = S.draft, r = calcular(d), el = document.getElementById('comp-tab');
    if (el) { el.innerHTML = tabelaComparacao(d, r.categorias.ecommerce, canais().filter(ch => E.faixasDoCanal(ch).some(f => f.comissao > 0 || f.taxaFixa > 0))); pintar(); rotular(el); } return; }
  const fp = e.target.closest('form[data-form=params]');
  if (fp) { const fd = new FormData(fp), c = { ...cfg() }; PARAMS.forEach(([k, , t]) => { if (fd.has(k)) c[k] = t === 'pct' ? num(fd.get(k)) / 100 : num(fd.get(k)); }); document.getElementById('mk-live').innerHTML = textoMarkup(c); return; }
  if (e.target.closest('form[data-form=wiz]')) { lerWiz(e.target.closest('form')); const pv = document.getElementById('wiz-prev'); if (pv) pv.innerHTML = previaWiz(); return; }
  const f = e.target.closest('#calc-form'); if (!f) return;
  S.sujo = true;
  if (e.target.matches('[data-rerender]')) { lerFormCalc(f); render(); return; }
  lerFormCalc(f); renderResultado(); guardarRascunho(); // só 'input' (não 'change'): redesenhar no blur engoliria o clique em Salvar
});
window.addEventListener('hashchange', () => { S.lastRoute = S.route; S.editRow = null; S.vendaId = null; render(); view.focus(); });

// ---------- início ----------
(async function boot() {
  if (!configured) { view.innerHTML = alerta('Plataforma ainda não configurada: preencha public/config.js (veja docs/DEPLOY.md).', 'warn'); return; }
  const { data } = await sb.auth.getSession();
  if (!data.session) return location.replace('auth.html?next=' + encodeURIComponent(location.pathname + location.hash)); // volta para a tela pedida
  S.user = data.session.user;
  // Sessão encerrada sem clicar em Sair = expirou: volta ao login avisando que o rascunho foi mantido.
  sb.auth.onAuthStateChange((ev, session) => { if (ev === 'SIGNED_OUT' || !session) location.replace(S.saindo ? './' : 'auth.html?expirou=1'); });
  const net = document.getElementById('net-banner');
  const rede = () => net.classList.toggle('hidden', navigator.onLine);
  addEventListener('offline', rede); addEventListener('online', rede); rede();
  document.getElementById('side-email').textContent = S.user.email;
  try { await carregar(); } catch (e) { view.innerHTML = alerta(msgErro(e)); return; }
  if (S.profile.status === 'pending') { // entrou pelo Google sem convite: sem acesso até resgatar um
    const sug = sessionStorage.getItem('mk-convite') || '';
    if (sug) { // convite digitado em "Criar conta com Google": resgata sozinho (uma vez)
      sessionStorage.removeItem('mk-convite');
      try { if (ok(await sb.rpc('resgatar_convite', { codigo: sug })) === 'ok') return location.reload(); } catch {}
    }
    view.innerHTML = `<div class="card narrow-card"><h2>Falta o convite</h2><p>O MakerLab está em beta fechado. Informe o código de convite para liberar sua conta.</p>
      <form data-form="convite" class="row" novalidate><div><label for="cv-code">Código de convite</label><input id="cv-code" name="codigo" maxlength="40" autocomplete="off" required value="${esc(sug)}"></div>
      <button class="btn" type="submit">Liberar acesso</button></form><p class="small"><button class="btn link" data-action="sair">Sair</button></p></div>`;
    return;
  }
  if (S.profile.status !== 'active') {
    view.innerHTML = `<div class="card"><h2>Conta suspensa</h2><p>Seu acesso está suspenso. Se acha que é um engano, responda o e-mail de convite.</p><button class="btn" data-action="sair">Sair</button></div>`;
    return;
  }
  if (S.profile.is_admin) document.getElementById('nav-admin').classList.remove('hidden');
  restaurarRascunho();
  render();
})();

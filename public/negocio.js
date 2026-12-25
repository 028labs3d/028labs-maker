// Apoio ao negócio (puro, sem DOM): sugestões da configuração rápida e indicadores do painel.
// Valores sugeridos são pontos de partida, não regra: o maker ajusta em Custos e margens.

export const KWH_SUGERIDO = 0.95; // média aproximada da tarifa residencial com impostos (dez/2026); varia por distribuidora

export const PERFIS_IMPRESSORA = {
  entrada: { nome: 'Entrada', desc: 'Até cerca de R$ 2.500. Impressoras compactas de mesa.',
    potenciaPadraoW: 100, valorImpressoraPadrao: 2000, vidaUtilPadrao: 5000, manutencaoMensalPadrao: 30 },
  intermediaria: { nome: 'Intermediária', desc: 'De R$ 2.500 a R$ 6.000. Fechadas ou mais rápidas, uso diário.',
    potenciaPadraoW: 150, valorImpressoraPadrao: 4500, vidaUtilPadrao: 8000, manutencaoMensalPadrao: 50 },
  profissional: { nome: 'Profissional', desc: 'Acima de R$ 6.000. Uso intenso, materiais técnicos.',
    potenciaPadraoW: 250, valorImpressoraPadrao: 9000, vidaUtilPadrao: 10000, manutencaoMensalPadrao: 90 },
};

export const REGIMES = {
  informal: { nome: 'Pessoa física (sem CNPJ)', percImpostos: 0, dasMensal: 0, perfilShopee: 'cpf',
    nota: 'Sem imposto sobre a venda por enquanto. Se as vendas crescerem, o MEI costuma ser o próximo passo.' },
  mei: { nome: 'MEI', percImpostos: 0, dasMensal: 82, perfilShopee: 'cnpj',
    nota: 'O DAS do MEI é um valor fixo por mês (cerca de R$ 82), então entra nos custos fixos e não como % da venda.' },
  simples: { nome: 'Simples Nacional (ME)', percImpostos: 0.06, dasMensal: 0, perfilShopee: 'cnpj',
    nota: '6% é uma estimativa conservadora da faixa inicial. A alíquota real depende do anexo e do faturamento: confirme com seu contador.' },
};

export const OBJETIVOS = {
  hobby: { nome: 'Hobby que se paga', desc: 'Quero cobrir os custos e sobrar um pouco para novos filamentos.',
    percMargem: 0.30, percMargemMinima: 0.20, percMargemMarketplace: 0.20, percMargemMinimaMarketplace: 0.15 },
  extra: { nome: 'Renda extra', desc: 'Vendo com frequência e quero um lucro que valha meu tempo.',
    percMargem: 0.40, percMargemMinima: 0.30, percMargemMarketplace: 0.25, percMargemMinimaMarketplace: 0.20 },
  negocio: { nome: 'Negócio principal', desc: 'É minha fonte de renda: preciso pagar meu salário e reinvestir.',
    percMargem: 0.45, percMargemMinima: 0.35, percMargemMarketplace: 0.30, percMargemMinimaMarketplace: 0.22 },
};

const r2 = v => Math.round(v * 100) / 100;
const semDesc = ({ nome, desc, ...v }) => v;

// respostas → parâmetros (só as chaves que a configuração rápida decide)
export function configRapida(r) {
  const horasMesPadrao = Math.min(744, Math.max(1, Math.round((+r.horasSemana || 0) * 4.33)));
  const reg = REGIMES[r.regime] || REGIMES.informal, obj = OBJETIVOS[r.objetivo] || OBJETIVOS.extra;
  const kwh = +r.conta > 0 && +r.kwhConta > 0 ? r.conta / r.kwhConta : +r.kwh > 0 ? +r.kwh : KWH_SUGERIDO;
  const fixos = Math.max(0, +r.custosFixos || 0) + reg.dasMensal;
  return {
    params: { precoKWh: r2(kwh), horasMesPadrao, custosIndiretosHora: r2(fixos / horasMesPadrao), percImpostos: reg.percImpostos,
      ...semDesc(PERFIS_IMPRESSORA[r.impressora] || PERFIS_IMPRESSORA.entrada), ...semDesc(obj) },
    perfilShopee: reg.perfilShopee === 'cpf' && r.cpf450 ? 'cpf450' : reg.perfilShopee,
  };
}

// quantas vezes o custo de produção vira preço (sem arredondamento nem tarifa fixa); null = impossível
export function markup(cfg, comissao = 0, margem = cfg.percMargem) {
  const d = 1 - (cfg.percImpostos || 0) - (cfg.percOperacional || 0) - comissao - (margem || 0);
  return d > 0 ? 1 / d : null;
}

export const STATUS_VENDA = ['Aprovado', 'Em produção', 'Finalizado', 'Entregue'];
const statusDe = c => c.input?.status || 'Orçamento';
const dataDe = c => c.input?.data || String(c.created_at || '').slice(0, 10);

// Vendas lançadas uma a uma (input.vendas). Lucro estimado na hora do lançamento:
// valor − valor × (impostos + operação + comissão %) − tarifa fixa por peça − custo de produção das peças.
export function lucroVenda({ valor, qtd, custoUnit, pct = 0, fixaPorPeca = 0 }) {
  return valor * (1 - pct) - fixaPorPeca * qtd - custoUnit * qtd;
}
export const vendasDe = c => Array.isArray(c.input?.vendas) ? c.input.vendas : [];
export function estoqueDe(c) {
  const vendidas = vendasDe(c).reduce((s, v) => s + (+v.qtd || 0), 0);
  return { vendidas, restante: Math.max(0, (+c.quantidade || 0) - vendidas) };
}
// Cada venda vira um evento; orçamento aprovado sem vendas lançadas conta como uma venda do pedido inteiro.
function eventos(calcs) {
  return calcs.flatMap(c => vendasDe(c).length
    ? vendasDe(c).map(v => ({ nome: c.nome, data: v.data, preco: +v.valor || 0, lucro: +v.lucro || 0, qtd: +v.qtd || 0, categoria: v.canal === 'direta' ? 'social' : 'ecommerce' }))
    : STATUS_VENDA.includes(statusDe(c)) ? [{ nome: c.nome, data: dataDe(c), preco: +c.preco || 0, lucro: +c.lucro || 0, qtd: +c.quantidade || 0, categoria: c.categoria }] : []);
}

// indicadores dos orçamentos salvos; hoje = 'AAAA-MM-DD'
export function painel(calcs, hoje) {
  const vendas = eventos(calcs);
  const vendeu = c => vendasDe(c).length || STATUS_VENDA.includes(statusDe(c));
  const abertos = calcs.filter(c => statusDe(c) === 'Orçamento' && !vendeu(c));
  const cancelados = calcs.filter(c => statusDe(c) === 'Cancelado' && !vendeu(c));
  const soma = (l, k) => l.reduce((s, c) => s + (+c[k] || 0), 0);
  // estoque: produção marcada "Em estoque" ou com vendas lançadas, menos o que já saiu
  const lotes = calcs.filter(c => statusDe(c) === 'Em estoque' || vendasDe(c).length);
  const estoque = lotes.reduce((s, c) => s + estoqueDe(c).restante, 0);
  const custoEstoque = lotes.reduce((s, c) => s + estoqueDe(c).restante * ((+c.custo_total || 0) / (+c.quantidade || 1)), 0);
  const faturamento = soma(vendas, 'preco'), lucro = soma(vendas, 'lucro');
  const [a, m] = hoje.split('-').map(Number);
  const meses = Array.from({ length: 6 }, (_, i) => { const d = new Date(Date.UTC(a, m - 6 + i, 1)); return d.toISOString().slice(0, 7); })
    .map(mes => { const l = vendas.filter(c => String(c.data).startsWith(mes)); return { mes, faturamento: soma(l, 'preco'), lucro: soma(l, 'lucro'), n: l.length }; });
  const porCategoria = ['social', 'minima', 'ecommerce'].map(cat => { const l = vendas.filter(c => c.categoria === cat); const f = soma(l, 'preco');
    return { cat, n: l.length, faturamento: f, lucro: soma(l, 'lucro'), margem: f > 0 ? soma(l, 'lucro') / f : null }; });
  const prod = {};
  vendas.forEach(c => { const p = prod[c.nome] ||= { nome: c.nome, lucro: 0, n: 0 }; p.lucro += c.lucro; p.n += c.qtd; });
  const limite = new Date(Date.parse(hoje + 'T00:00:00Z') - 7 * 864e5).toISOString().slice(0, 10);
  const parados = abertos.filter(c => dataDe(c) < limite);
  const decididos = calcs.filter(vendeu).length + cancelados.length;
  return { vendas: vendas.length, faturamento, lucro, margem: faturamento > 0 ? lucro / faturamento : null,
    ticket: vendas.length ? faturamento / vendas.length : 0, conversao: decididos ? calcs.filter(vendeu).length / decididos : null,
    estoque, custoEstoque, pecasVendidas: soma(vendas, 'qtd'),
    abertos: abertos.length, valorAberto: soma(abertos, 'preco'), parados: parados.length, valorParado: soma(parados, 'preco'),
    meses, porCategoria, top: Object.values(prod).sort((x, y) => y.lucro - x.lucro).slice(0, 5) };
}

const pct = v => `${(v * 100).toFixed(0)}%`;
const brl = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
// leituras em linguagem simples para quem não é da área de negócios
export function dicas(p, cfg) {
  const out = [];
  if (!p.vendas) out.push('Quando um orçamento for aceito, mude o status para "Aprovado". É isso que faz o painel contar como venda.');
  if (p.margem != null && p.margem < (cfg.percMargemMinima || 0)) out.push(`Sua margem real média (${pct(p.margem)}) está abaixo da mínima configurada (${pct(cfg.percMargemMinima)}). Descontos e preços travados podem estar comendo o lucro.`);
  const [dir, mk] = [p.porCategoria.filter(c => c.cat !== 'ecommerce' && c.n), p.porCategoria.find(c => c.cat === 'ecommerce' && c.n)];
  const fDir = dir.reduce((s, c) => s + c.faturamento, 0), lDir = dir.reduce((s, c) => s + c.lucro, 0);
  if (mk && fDir > 0 && mk.margem < lDir / fDir - 0.05) out.push(`No marketplace sua margem média é ${pct(mk.margem)}, contra ${pct(lDir / fDir)} nas vendas diretas. Vale levar clientes recorrentes para o WhatsApp.`);
  if (p.parados) out.push(`${p.parados} orçamento(s) sem resposta há mais de 7 dias (${brl(p.valorParado)}). Um lembrete no WhatsApp costuma destravar.`);
  if (p.conversao != null && p.vendas + 0 >= 3 && p.conversao < 0.3) out.push(`Só ${pct(p.conversao)} dos orçamentos decididos viraram venda. Reveja o prazo, o preço ou a forma de apresentar o orçamento.`);
  if (p.estoque > 0) out.push(`${p.estoque} peça(s) em estoque (${brl(p.custoEstoque)} de custo parado). Vale divulgar ou montar kits.`);
  if (p.top[0]?.lucro > 0) out.push(`Seu produto mais lucrativo é "${p.top[0].nome}" (${brl(p.top[0].lucro)} de lucro). Divulgue mais ou crie variações dele.`);
  return out;
}

// Degrau de faixa: quando ficar R$0,01 abaixo do início de uma faixa dá MAIS lucro que o preço atual
// (ex.: Shopee R$79,99 × R$84,90). breakdown = pricing.breakdown do canal; faixas = as do motor; preço por anúncio.
export function degrau(breakdown, faixas, precoAnuncio, anuncios = 1) {
  const atual = breakdown(precoAnuncio * anuncios).lucro;
  let melhor = null;
  for (const f of faixas) {
    const p = Math.round((f.de - 0.01) * 100) / 100;
    if (!(f.de > 0) || p <= 0 || p >= precoAnuncio) continue;
    const l = breakdown(p * anuncios).lucro;
    if (l > atual + 0.005 && (!melhor || l > melhor.lucro)) melhor = { preco: p, lucro: l, ganho: l - atual };
  }
  return melhor;
}

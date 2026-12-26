// Motor de cálculo do MakerLab.
// Extraído de 028labs3d/028labs3d.github.io@14f8706 (index.html) por scripts/extract-engine.sh. Desvios do original: procure "MAKER".
// Não edite as fórmulas aqui sem rodar `npm test` (autotestes originais + casos de referência).
const fmtR = n => (isFinite(n)?n:0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const fmtP = n => ((isFinite(n)?n:0)*100).toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})+'%';
const DEFAULT_CONFIG = {
  // Energia — valor de referência inicial, não é tarifa oficial fixa.
  // Ajuste pelo valor efetivamente pago na sua conta de luz.
  precoKWh: 1.20,

  // Impressora padrão (usado só quando um pedido não tem impressora selecionada) — Bambu Lab A1.
  // 95W é consumo médio de impressão, NÃO a potência máxima da fonte (1300W@220V / 350W@110V é pico, não uso contínuo).
  potenciaPadraoW: 95,
  valorImpressoraPadrao: 3500, // preço de referência da A1 no Brasil — varia por loja/promoção/frete/AMS Lite
  vidaUtilPadrao: 8000,        // premissa de rateio de depreciação, não uma garantia de vida útil real
  manutencaoMensalPadrao: 50,
  horasMesPadrao: 180,         // ~6h/dia x 30 dias — parâmetro de rateio, não promessa de uso constante

  // Mão de obra — valor fixo por pedido (sem detalhar tarefa/hora). Este é só o valor sugerido
  // que preenche novos orçamentos; ajuste por pedido conforme o trabalho real de cada peça.
  maoObraPadrao: 0,

  // Custos indiretos / overhead — rateio de despesas administrativas (internet, software, espaço etc.),
  // nunca duplica energia, depreciação, manutenção ou material, que já são calculados à parte.
  // Calibrado com o overhead real do 028Labs: produção no quarto (sem espaço alugado), único custo
  // fixo é a internet (R$119/mês) ÷ ~180h produtivas/mês ≈ R$0,66/h. Ajuste aqui se seu overhead mudar
  // (novo espaço, novos assinaturas, etc.) — um valor genérico como R$10/h infla demais peças pequenas
  // e rápidas (chaveiros, vasos) para bem acima do preço de mercado.
  custosIndiretosHora: 0.66,

  // Perdas e risco — reservas médias, não previsão exata por peça
  percPerdas: 0.05,  // 5% de perda de material (purgas, suportes, brim, sobras)
  percFalha: 0.03,   // 3% de reserva para falhas/reimpressões (não é previsão de que 3% das peças vão falhar)

  // Tributação / margem — estimativas iniciais, ajuste conforme seu regime tributário e canal de venda
  percImpostos: 0.06,
  // Operação e mão de obra: % do preço de venda reservado pra pagar o trabalho (fatiar, tirar da
  // mesa, acabamento, embalar, atender) e a operação. Como é % do preço, se dilui sozinho entre
  // trabalhos curtos e longos — não precisa lançar mão de obra pedido a pedido.
  percOperacional: 0.07,
  percMargem: 0.40, // margem padrão das vendas diretas (redes sociais)
  // Piso de segurança: o menor preço aceitável, que ainda garante esta margem líquida.
  // Nenhum desconto (promoção, atacado, venda mínima, desconto em R$) deve passar dele.
  percMargemMinima: 0.30,
  // Marketplace tem margem própria (sobre o preço final): ganha-se no volume, e a margem cheia
  // ali também incidiria sobre as taxas da plataforma. Os valores acima valem só para vendas diretas.
  percMargemMarketplace: 0.25,
  percMargemMinimaMarketplace: 0.20,
  percComissao: 0, // mantido por compatibilidade (usado só pelos testes internos abaixo)
  // Comissão por canal: agora é um catálogo (aba "Canais de Venda"), igual Embalagens/Adicionais —
  // veja state.canais e seedExample() mais abaixo.

  // Embalagens são cadastradas e escolhidas por item no próprio orçamento (aba Embalagens) — não há
  // mais um valor fixo aqui, para não somar em dobro com os itens escolhidos.

  // Descontos comerciais
  descPromocional: 0.10,
  descAtacado: 0.15,
  ajusteMaxPct: 200, // barra de ajuste do preço: até este % do sugerido
  ajusteAbaixoPisoPct: 10, // e até este % abaixo do piso de segurança
  atacadoQtdMin: 20, // a partir desta quantidade, redes sociais e venda mínima ganham o desconto de atacado (descAtacado)
  descMinima: 0.03, // Venda mínima = preço de redes sociais com este desconto (clientes frequentes, negociação)

  // Segurança comercial — ativado por padrão: não deixa salvar promo/atacado abaixo do preço mínimo
  impedirPrecoAbaixoMinimo: true
};

const FAIXAS_SHOPEE_2026 = [
  { de:0,   comissao:0.20, taxaFixa:4.50 },
  { de:80,  comissao:0.14, taxaFixa:16 },
  { de:100, comissao:0.14, taxaFixa:20 },
  { de:200, comissao:0.14, taxaFixa:26 },
];
function faixasMercadoLivre(comissao){
  // Abaixo de R$79 o ML cobra um custo por unidade (desde mar/2026 varia com peso/medidas;
  // ~R$6,50 é a referência para itens leves). Acima de R$79 não há custo fixo (o frete é à parte).
  return [ { de:0, comissao, taxaFixa:6.50 }, { de:79, comissao, taxaFixa:0 } ];
}
// Canais salvos antes das faixas existirem ganham a tabela atual uma única vez (só quando o campo
// "faixas" nunca existiu — se você editar ou apagar as faixas, isso é respeitado).

// ==================================================================
// MOTOR DE CÁLCULO
// DADOS → CUSTOS DIRETOS → RISCO → CUSTOS INDIRETOS → CUSTO TOTAL
// → PREÇO MÍNIMO → PREÇO RECOMENDADO → DESCONTOS → MARGENS RESULTANTES
// ==================================================================
function precoGrama(m){ return m.pesoRolo > 0 ? m.precoRolo / m.pesoRolo : 0; }
function custoHoraImpressora(imp){
  const dep = imp.vidaUtil > 0 ? imp.valorAquisicao / imp.vidaUtil : 0;
  const man = imp.horasMes > 0 ? imp.manutencaoMensal / imp.horasMes : 0;
  return { dep, man, total: dep + man };
}
// Comissão do canal escolhido no pedido, consultando o catálogo (aba "Canais de Venda").
// Sem canal definido ou canal removido do catálogo, comissão cai pra 0% — mesmo comportamento
// de antes de canais existirem.
function faixasDoCanal(canal){
  if (!canal) return [{ de:0, comissao:0, taxaFixa:0 }];
  const f = (Array.isArray(canal.faixas) && canal.faixas.length) ? canal.faixas : [{ de:0, comissao:canal.comissao||0, taxaFixa:canal.taxaFixa||0 }];
  // MAKER: taxaPct = tarifa "fixa" proporcional ao preço do anúncio (ex.: ML abaixo de R$12,50 cobra 50% do preço)
  const out = f.map(x=>({ de:Math.max(0,+x.de||0), comissao:Math.max(0,+x.comissao||0), taxaFixa:Math.max(0,+x.taxaFixa||0), taxaPct:Math.min(0.95, Math.max(0,+x.taxaPct||0)) })).sort((a,b)=>a.de-b.de);
  out[0].de = 0; // a primeira faixa sempre começa em R$0
  return out;
}
const SEM_TAXA = [{ de:0, comissao:0, taxaFixa:0 }];
// Texto digitado (nomes, cliente, observações) entra no HTML sempre escapado: aspas ou "<" num
// nome não quebram mais a tela.
// Código do pedido para o cliente: 6 letras/números (sem 0/O, 1/I/L, que confundem), gerado a
// partir do id interno — fica igual em todos os aparelhos e nunca muda. A numeração 1, 2, 3
// continua existindo só por dentro, para ordenar a lista.
const ALFABETO_COD = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
function codigoPedido(p){
  const base = String((p && (p.id || p.numero)) ?? '');
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i=0; i<base.length; i++){
    const c = base.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 + c, 2246822519) >>> 0;
  }
  let n = (h1 ^ Math.imul(h2, 2654435761)) >>> 0, out = '';
  for (let i=0; i<6; i++){
    if (i === 3) n = (n ^ h2) >>> 0;
    out += ALFABETO_COD[n % 31]; n = Math.floor(n / 31);
  }
  return out;
}
function esc(v){ return String(v ?? '').replace(/[&<>"']/g, c=>({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]); }
// Preço de vitrine:
//  - abaixo de R$ 30: termina em ,90             → 12,40 → 12,90 · 0,93 → 1,90
//  - a partir de R$ 30: termina em 4,90 ou 9,90   → 71,41 → 74,90 · 31,00 → 34,90
//  - se o preço passa só um pouquinho (até 2%) de um preço de vitrine, arredonda PARA BAIXO
//    → 30,00 → 29,90 · 70,50 → 69,90 — mas nunca abaixo do piso de segurança (parâmetro `piso`).
const VITRINE_LIMITE_49 = 30;   // a partir daqui: finais 4,90 / 9,90
const VITRINE_TOLERANCIA = 0.02; // até 2% acima de um preço de vitrine → desce para ele
const r2 = v => Math.round(v * 100) / 100;
// MAKER: abaixo de R$9,50 arredonda em degraus de R$0,10 (acima disso, ,90); o ,90 de real em real pulava demais
// (R$0,59 virava R$0,90 e a barra de ajuste ficava com uma parada só).
const VITRINE_CENTAVOS = 9.5;
const acima10 = v => r2(Math.ceil(v * 10 - 1e-6) / 10), abaixo10 = v => r2(Math.floor(v * 10 + 1e-6) / 10);
function vitrineAcima(v){
  if (v <= VITRINE_CENTAVOS + 1e-9) return acima10(v);
  const n = Math.floor(v + 1e-9);
  const x90 = r2((n + 0.9) + 1e-9 >= v ? n + 0.9 : n + 1.9);
  if (x90 < VITRINE_LIMITE_49) return x90;
  return r2(4.9 + 5 * Math.max(0, Math.ceil((v - 4.9) / 5 - 1e-9)));
}
function vitrineAbaixo(v){
  if (v < VITRINE_CENTAVOS) return abaixo10(v);
  if (v >= VITRINE_LIMITE_49) return r2(4.9 + 5 * Math.floor((v - 4.9) / 5 + 1e-9));
  const n = Math.floor(v + 1e-9);
  return Math.max(VITRINE_CENTAVOS, r2(n + 0.9 <= v + 1e-9 ? n + 0.9 : n - 0.1)); // R$9,50 é a última parada de 10 centavos
}
// MAKER (desvio do original): o preço mínimo usa ,90 de real em real. Com os degraus de R$5 acima de R$30,
// o desconto da venda mínima era engolido (R$39,19 −3% = R$38,01 voltava para R$39,90, igual às redes sociais).
const finoAcima90 = v => { if (v <= VITRINE_CENTAVOS + 1e-9) return acima10(v); const n = Math.floor(v + 1e-9); return r2(n + 0.9 + 1e-9 >= v ? n + 0.9 : n + 1.9); };
const finoAbaixo90 = v => { if (v < VITRINE_CENTAVOS) return abaixo10(v); const n = Math.floor(v + 1e-9); return Math.max(VITRINE_CENTAVOS, r2(n + 0.9 <= v + 1e-9 ? n + 0.9 : n - 0.1)); };
function arredondarMinima(v, piso){ return v > 0 ? Math.max(finoAbaixo90(v), finoAcima90(piso || 0)) : 0; }
function arredondar90(v, piso){
  if (!(v > 0)) return 0;
  if (v < VITRINE_CENTAVOS) return Math.max(acima10(v), acima10(piso || 0));
  // MAKER (desvio do original): acima de R$30 (finais 4,90/9,90), desce para a vitrine de baixo quando a
  // unidade passa dela em até 2 (x0–x2 → x9,90 anterior; x5–x7 → x4,90) e sobe nos demais (x3–x4, x8–x9).
  if (v >= VITRINE_LIMITE_49) { const ab = vitrineAbaixo(v); return v - ab < 3.1 - 1e-9 && ab + 1e-9 >= (piso || 0) ? ab : vitrineAcima(Math.max(v, piso || 0)); }
  const abaixo = vitrineAbaixo(v);
  // acima de R$9,50 não desce para R$9,50: vai para R$9,90
  if (abaixo > 0 && abaixo > VITRINE_CENTAVOS + 1e-9 && v - abaixo <= v * VITRINE_TOLERANCIA + 1e-9 && abaixo + 1e-9 >= (piso || 0)) return abaixo;
  return vitrineAcima(v);
}
// Kit nas redes sociais: arredonda o total para BAIXO (vitrine imediatamente abaixo), como desconto
// para incentivar a compra de mais peças. Se o piso impedir, usa a menor vitrine acima do piso.
// Não sai mais caro que as peças avulsas, a não ser que o piso impeça (aí fica na menor vitrine acima do piso).
function precoKitSocial(brutoKit, pisoKit, avulsoKit){
  if (!(brutoKit > 0)) return 0;
  const ok = v => v > 0 && v + 1e-9 >= (pisoKit||0);
  let v = vitrineAbaixo(brutoKit);
  if (!ok(v)) v = vitrineAcima(pisoKit);
  // Mais caro que as avulsas? desce para a vitrine abaixo delas, se o piso deixar; senão fica na vitrine
  // (o kit sempre termina em valor de vitrine, mesmo que passe alguns centavos das avulsas).
  if (avulsoKit > 0 && v > avulsoKit + 1e-9){ const a = vitrineAbaixo(avulsoKit); if (ok(a)) v = a; }
  return r2(v);
}
function canalCobraTaxa(canal){ return !!canal && faixasDoCanal(canal).some(f=>f.comissao>0 || f.taxaFixa>0); }
function faixasDoCanalId(canalVendaId, canaisCat){ return faixasDoCanal((canaisCat||[]).find(c=>c.id===canalVendaId)); }
function faixaParaPreco(faixas, precoItem){ let f = faixas[0]; faixas.forEach(x=>{ if (precoItem >= x.de - 1e-9) f = x; }); return f; }
function maiorComissaoCanal(canal){ return faixasDoCanal(canal).reduce((m,f)=>Math.max(m,f.comissao),0); }
function descreverFaixa(f){ if (!(f.comissao>0) && !(f.taxaFixa>0) && !(f.taxaPct>0)) return 'sem taxa'; return `${fmtP(f.comissao)}${f.taxaFixa>0?` + ${fmtR(f.taxaFixa)} por venda`:''}${f.taxaPct>0?` + tarifa de ${fmtP(f.taxaPct)} do preço`:''}`; }
// Mantida por compatibilidade: comissão percentual da primeira faixa.
function comissaoDoCanal(canalVendaId, canaisCat){ return faixasDoCanalId(canalVendaId, canaisCat)[0].comissao; }

// Config do marketplace: mesma config, mas com a margem e o piso próprios do marketplace.
function cfgMarketplace(cfg){
  return { ...cfg,
    percMargem: cfg.percMargemMarketplace ?? DEFAULT_CONFIG.percMargemMarketplace,
    percMargemMinima: cfg.percMargemMinimaMarketplace ?? DEFAULT_CONFIG.percMargemMinimaMarketplace };
}
function margemPisoCategoria(categoria, cfg){ return categoria==='ecommerce' ? cfgMarketplace(cfg).percMargemMinima : (cfg.percMargemMinima||0); }
// Maior soma de percentuais entre vendas diretas e marketplace (precisa ficar abaixo de 100%).
function somaPercentuais(cfg, maiorComissao){
  const base = (cfg.percImpostos||0)+(cfg.percOperacional||0);
  return Math.max(base + (cfg.percMargem||0), base + maiorComissao + cfgMarketplace(cfg).percMargem);
}

// Pura: preço TOTAL a partir de um custo total já fechado.
//   preço = custo + impostos + operação/mão de obra + comissão do canal + lucro
//   impostos, operação, comissão % e margem são % do PREÇO; a taxa fixa do canal é R$ por item.
//   → preço = (custo + qtd × taxaFixa) ÷ (1 − impostos − operação − comissão − margem)
// Com faixas, a comissão depende do preço de cada item (preço ÷ qtd); o motor testa cada faixa e
// fica com o menor preço que atinge a margem e cai dentro da própria faixa. Se o preço calculado
// "pula" a faixa (ex.: daria R$79,99 numa faixa e R$80 na outra), usa o início da faixa seguinte,
// que garante margem igual ou maior que a desejada.
// `faixas` e `qtd` são opcionais (sem eles, usa cfg.percComissao sem taxa fixa — usado pelos testes).
function computePricing(custoTotal, cfg, faixas, qtd){
  faixas = (faixas && faixas.length) ? faixas : [{ de:0, comissao: cfg.percComissao||0, taxaFixa:0 }];
  const q = Math.max(1, qtd||0);
  const percFixos = (cfg.percImpostos||0) + (cfg.percOperacional||0);
  const margem = cfg.percMargem||0;

  function resolver(percMargem){
    let melhor = null;
    faixas.forEach((f,i)=>{
      const denom = 1 - percFixos - f.comissao - (f.taxaPct||0) - percMargem;
      if (denom <= 0) return;
      const P = (custoTotal + q*f.taxaFixa) / denom;
      const cand = Math.max(P, f.de*q);
      const prox = faixas[i+1];
      if (prox && cand/q >= prox.de - 1e-9) return; // esse preço já cairia na faixa seguinte
      if (melhor === null || cand < melhor) melhor = cand;
    });
    return melhor;
  }
  const precoMinimoRes = resolver(cfg.percMargemMinima||0);
  const precoRecRes = resolver(margem);
  const percentuaisValidos = precoRecRes !== null;
  const precoMinimo = precoMinimoRes ?? 0;
  const precoRecomendado = precoRecRes ?? 0;

  function breakdown(preco){
    const f = faixaParaPreco(faixas, preco/q);
    const impostoV = preco * (cfg.percImpostos||0);
    const operacionalV = preco * (cfg.percOperacional||0);
    const comissaoPctV = preco * f.comissao;
    const taxaFixaV = preco > 0 ? q * f.taxaFixa + preco * (f.taxaPct||0) : 0;
    const comissaoV = comissaoPctV + taxaFixaV;
    const lucro = preco - custoTotal - impostoV - operacionalV - comissaoV;
    const margemReal = preco > 0 ? lucro / preco : 0;
    const markup = custoTotal > 0 ? (preco / custoTotal - 1) : 0;
    const abaixoMinimo = preco < precoMinimo - 1e-9;
    return { preco, impostoV, operacionalV, comissaoV, comissaoPctV, taxaFixaV, faixa:f, lucro, margemReal, markup, abaixoMinimo };
  }

  const recomendado = breakdown(precoRecomendado);
  const promocional = breakdown(precoRecomendado * (1 - (cfg.descPromocional||0)));
  const atacado = breakdown(precoRecomendado * (1 - (cfg.descAtacado||0)));

  // MAKER: pisoValido=false quando nenhuma faixa atinge a margem mínima (precoMinimo 0 NÃO é recomendação)
  return { precoMinimo, recomendado, promocional, atacado, percentuaisValidos, pisoValido: precoMinimoRes !== null, breakdown };
}

// Gera a lista individual de fornadas (Prioridade 1 do documento de spec): cada fornada cheia
// vira um item da lista; se sobrar resto, vira uma fornada PARCIAL (editável) — a menos que
// "completarFornada" esteja marcado, caso em que essa última fornada também é tratada como
// cheia (produção extra vira excedente/estoque, sem alterar a quantidade comercial do pedido).
function calcularProducaoLote(p){
  if (!p.usaLote || !(p.capacidadeFornada > 0)){
    return { usaLote:false, modo:'semLote', fornadas:[], producaoTotal:0, excedente:0, numFornadasCheias:0, restante:0, capacidade:0, completar:false, participacaoTotal:0, participacaoPct:0, fornadasCompletas:0, pecasResiduais:0 };
  }
  const qtd = Math.max(0, p.quantidade||0);
  const capacidade = Math.max(1, Math.floor(p.capacidadeFornada));

  if (p.modoProducao === 'compartilhado'){
    // Rateio de uma fornada já existente/planejada pra outros fins: este pedido não gera uma fornada
    // nova — ele toma uma fatia proporcional (participação) da fornada cheia (capacidade peças) já
    // conhecida. Nunca cobra o custo integral da fornada, nunca cria "fornada parcial" própria, e o
    // recurso de "completar fornada" não se aplica aqui (não há produção nova sendo decidida).
    // Quando o pedido rateado é MAIOR que uma fornada só (ex.: 25 peças rateadas de fornadas de 10),
    // a participação vira múltiplos inteiros de fornada + uma fração residual — nunca um percentual
    // "escondido" acima de 100% sem explicação: fornadasCompletas e pecasResiduais deixam isso claro
    // pra interface montar "2 fornadas completas + 5 peças da 3ª", em vez de só um número solto.
    const fornadasCompletas = Math.floor(qtd / capacidade);
    const pecasResiduais = qtd % capacidade;
    const fracaoResidual = capacidade>0 ? pecasResiduais/capacidade : 0;
    const participacaoTotal = fornadasCompletas + fracaoResidual; // fração TOTAL usada no cálculo de custo (pode passar de 100%)
    const participacaoPct = capacidade>0 ? Math.min(1, qtd/capacidade) : 0; // só a fração de UMA fornada — usado quando cabe numa fornada só (fornadasCompletas===0)
    return { usaLote:true, modo:'compartilhado', fornadas:[], producaoTotal:qtd, excedente:0,
      numFornadasCheias:0, restante:0, capacidade, completar:false, participacaoTotal, participacaoPct, fornadasCompletas, pecasResiduais };
  }

  // modo 'sobDemanda' (padrão) — lógica existente preservada integralmente.
  const numFornadasCheias = Math.floor(qtd / capacidade);
  const restante = qtd % capacidade;
  const completar = !!p.completarFornada && restante > 0;

  const fornadas = [];
  for (let i=0; i<numFornadasCheias; i++) fornadas.push({ numero: i+1, unidades: capacidade, tipo:'cheia' });
  if (restante > 0){
    if (completar) fornadas.push({ numero: numFornadasCheias+1, unidades: capacidade, tipo:'cheia', completada:true });
    else fornadas.push({ numero: numFornadasCheias+1, unidades: restante, tipo:'parcial' });
  }
  const producaoTotal = fornadas.reduce((s,f)=>s+f.unidades, 0);
  return { usaLote:true, modo:'sobDemanda', fornadas, producaoTotal, excedente: producaoTotal-qtd, numFornadasCheias, restante, capacidade, completar, participacaoTotal:0, participacaoPct:0, fornadasCompletas:0, pecasResiduais:0 };
}
function calcPedidoCore(p, cfg, mat, imp, extrasCat, canaisCat, materiaisCat){
  extrasCat = extrasCat || [];
  canaisCat = canaisCat || [];
  materiaisCat = materiaisCat || [];
  const qtd = Math.max(0, p.quantidade||0);
  const producaoLote = calcularProducaoLote(p);

  // ---- material: lista de filamentos usados. Pedidos de antes dessa lista existir (um materialId +
  // um peso só) continuam funcionando automaticamente, sem precisar migrar nada.
  const itensMaterial = (p.materiaisItens && p.materiaisItens.length)
    ? p.materiaisItens
    : [{ lineId:'legacy', materialId: p.materialId||'', peso: p.peso||0 }];

  let pesoTotal = 0;
  let custoMaterial = 0;
  let tempoImpressaoTotal = 0;
  let detalheMateriaisItens;

  if (!producaoLote.usaLote){
    // Sem lote: o peso de cada item já é o total gasto pra produzir o pedido inteiro, e o tempo
    // informado já é o total de impressão — exatamente como o fatiador mostra pra essa leva.
    detalheMateriaisItens = itensMaterial.map(it => {
      const matItem = (it.lineId === 'legacy') ? mat : materiaisCat.find(m => m.id === it.materialId);
      const pesoTotalItem = Math.max(0, it.peso||0);
      const pgItem = matItem ? precoGrama(matItem) : 0;
      const custoItem = pesoTotalItem * pgItem;
      pesoTotal += pesoTotalItem;
      custoMaterial += custoItem;
      return { lineId: it.lineId, materialId: it.materialId, pesoTotalItem, precoGrama: pgItem, custoItem, nome: matItem?matItem.nome:'' };
    });
    tempoImpressaoTotal = Math.max(0, p.tempoImpressao||0);
  } else {
    // Com lote: o peso de cada item e o tempo informados são sempre os de UMA FORNADA CHEIA
    // (capacidade peças) — a referência é a mesma nos dois modos de produção; o que muda é como
    // o pedido consome essa referência.
    let pesoFornadaCheiaTotal = 0;
    const detalheFornadaCheia = itensMaterial.map(it => {
      const matItem = (it.lineId === 'legacy') ? mat : materiaisCat.find(m => m.id === it.materialId);
      const pesoItem = Math.max(0, it.peso||0);
      const pgItem = matItem ? precoGrama(matItem) : 0;
      pesoFornadaCheiaTotal += pesoItem;
      return { lineId: it.lineId, materialId: it.materialId, pesoItem, precoGrama: pgItem, nome: matItem?matItem.nome:'' };
    });
    const custoMaterialFornadaCheia = detalheFornadaCheia.reduce((s,d)=>s+d.pesoItem*d.precoGrama, 0);
    const tempoFornadaCheia = Math.max(0, p.tempoImpressao||0);
    const precoMedioGramaFornada = pesoFornadaCheiaTotal>0 ? custoMaterialFornadaCheia/pesoFornadaCheiaTotal : 0;

    if (producaoLote.modo === 'compartilhado'){
      // Rateio: este pedido é só uma FATIA (participacaoTotal) da fornada cheia já existente — não
      // cria fornada nova, não cobra o peso/tempo integral, não usa fornada parcial nem completar.
      const participacao = producaoLote.participacaoTotal;
      pesoTotal = pesoFornadaCheiaTotal * participacao;
      tempoImpressaoTotal = tempoFornadaCheia * participacao;
      custoMaterial = custoMaterialFornadaCheia * participacao;
      detalheMateriaisItens = detalheFornadaCheia.map(d => ({
        lineId: d.lineId, materialId: d.materialId, pesoTotalItem: d.pesoItem*participacao,
        precoGrama: d.precoGrama, custoItem: d.pesoItem*participacao*d.precoGrama, nome: d.nome
      }));
    } else {
      // sobDemanda: fornadas cheias usam os valores da fornada cheia; a fornada parcial usa o valor
      // REAL informado pelo usuário se houver (pesoFornadaParcialOverride/tempoFornadaParcial), senão
      // uma ESTIMATIVA proporcional — a purga/brim/aquecimento não caem necessariamente na mesma
      // proporção, por isso a estimativa é só um ponto de partida, substituível pelos números reais.
      const { capacidade } = producaoLote;
      producaoLote.fornadas = producaoLote.fornadas.map(f => {
        if (f.tipo === 'cheia'){
          return { ...f, peso: pesoFornadaCheiaTotal, tempo: tempoFornadaCheia, custo: custoMaterialFornadaCheia, estimado:false };
        }
        const fracao = capacidade>0 ? (f.unidades/capacidade) : 0;
        const temOverridePeso = p.pesoFornadaParcialOverride>0;
        const temOverrideTempo = p.tempoFornadaParcial>0;
        const peso = temOverridePeso ? p.pesoFornadaParcialOverride : pesoFornadaCheiaTotal*fracao;
        const tempo = temOverrideTempo ? p.tempoFornadaParcial : tempoFornadaCheia*fracao;
        return { ...f, peso, tempo, custo: peso*precoMedioGramaFornada, estimado: !(temOverridePeso && temOverrideTempo) };
      });

      pesoTotal = producaoLote.fornadas.reduce((s,f)=>s+f.peso, 0);
      tempoImpressaoTotal = producaoLote.fornadas.reduce((s,f)=>s+f.tempo, 0);
      custoMaterial = producaoLote.fornadas.reduce((s,f)=>s+f.custo, 0);

      // Detalhamento por filamento: cada fornada cheia conta o peso real; a fatia de cada fornada
      // (inclusive a parcial) é distribuída entre os filamentos na mesma proporção da fornada cheia.
      detalheMateriaisItens = detalheFornadaCheia.map(d => {
        const pesoTotalItem = pesoFornadaCheiaTotal>0
          ? producaoLote.fornadas.reduce((s,f)=> s + f.peso*(d.pesoItem/pesoFornadaCheiaTotal), 0)
          : 0;
        return { lineId: d.lineId, materialId: d.materialId, pesoTotalItem, precoGrama: d.precoGrama, custoItem: pesoTotalItem*d.precoGrama, nome: d.nome };
      });

      // Completar fornada: as peças extras vão pro estoque e serão vendidas depois — o cliente paga
      // só a parte das peças que pediu (mesma regra do rateio). Antes, o custo das peças extras
      // entrava inteiro neste orçamento.
      if (producaoLote.completar && producaoLote.producaoTotal > 0){
        const fator = qtd / producaoLote.producaoTotal;
        producaoLote.fatorCobrado = fator;
        pesoTotal *= fator; tempoImpressaoTotal *= fator; custoMaterial *= fator;
        detalheMateriaisItens = detalheMateriaisItens.map(d=>({ ...d, pesoTotalItem:d.pesoTotalItem*fator, custoItem:d.custoItem*fator }));
      }
    }
  }

  // ---- custos diretos ----
  const perdaMaterial = custoMaterial * (cfg.percPerdas||0);
  const custoMaterialFinal = custoMaterial + perdaMaterial;

  const potencia = imp ? imp.potencia : cfg.potenciaPadraoW;
  const custoEnergia = (potencia/1000) * tempoImpressaoTotal * (cfg.precoKWh||0);

  const depHora = imp ? custoHoraImpressora(imp).dep : ((cfg.valorImpressoraPadrao||0)/(cfg.vidaUtilPadrao||1));
  const manHora = imp ? custoHoraImpressora(imp).man : ((cfg.manutencaoMensalPadrao||0)/(cfg.horasMesPadrao||1));
  const custoDepreciacao = tempoImpressaoTotal * depHora;
  const custoManutencao = tempoImpressaoTotal * manHora;
  const custoMaquina = custoDepreciacao + custoManutencao;

  // ---- mão de obra: valor fixo por pedido, sem detalhar tarefa por tarefa ----
  const maoObraTotal = Math.max(0, p.maoObraValor||0);

  // ---- risco de falha/reimpressão (sobre custos produtivos, nunca sobre impostos/comissão/margem) ----
  const custoProdutivoAntesRisco = custoMaterialFinal + custoEnergia + custoMaquina + maoObraTotal;
  const custoRisco = custoProdutivoAntesRisco * (cfg.percFalha||0);
  const custoProdutivoAposRisco = custoProdutivoAntesRisco + custoRisco;

  // ---- embalagens e adicionais (catálogo único "Extras"). "unidade" multiplica pela quantidade
  // escolhida naquele item; "fixo" cobra uma vez só, independente da quantidade informada. ----
  const custoExtrasItens = (p.extrasItens||[]).reduce((soma, it) => {
    const e = extrasCat.find(x => x.id === it.extraId);
    if (!e) return soma;
    const qtdItem = Math.max(0, it.quantidade||0);
    const valorItem = e.tipoCobranca === 'fixo' ? e.valor : e.valor * qtdItem;
    return soma + valorItem;
  }, 0);

  // ---- custos indiretos rateados sobre o tempo de máquina ----
  const custosIndiretos = tempoImpressaoTotal * (cfg.custosIndiretosHora||0);

  // ---- custo total real ----
  const custoTotal = custoProdutivoAposRisco + custoExtrasItens + custosIndiretos;

  // ---- os 3 preços de venda ----
  //  E-commerce: com as taxas do marketplace escolhido (Shopee, Mercado Livre…)
  //  Redes sociais: venda direta (Instagram, WhatsApp), sem taxa de marketplace
  //  Venda mínima: o preço de redes sociais com um pequeno desconto (cfg.descMinima)
  const canalSel = canaisCat.find(c=>c.id===p.canalVendaId);
  const canalEcom = canalCobraTaxa(canalSel) ? canalSel : (canaisCat.find(canalCobraTaxa) || null);
  // Kit: no marketplace a taxa fixa e a faixa de comissão valem por ANÚNCIO vendido. Um kit de 5
  // chaveiros paga a taxa fixa uma vez só — por isso o marketplace calcula sobre qtd ÷ peças do kit.
  const kit = Math.max(1, Math.floor(p.pecasPorAnuncio||1));
  // MAKER: anúncios sempre inteiros (6 peças em kits de 5 = 2 anúncios, não 1,2); kitIncompleto sinaliza a sobra
  // para a interface bloquear o salvamento — a quantidade nunca é alterada aqui.
  const anuncios = qtd > 0 ? Math.ceil(qtd / kit - 1e-9) : 0;
  const kitIncompleto = qtd > 0 ? qtd % kit : 0;
  // MAKER: frete pago pelo vendedor por pedido/por unidade (valor já resolvido pela interface): custo só do marketplace
  const freteFixoEcom = Math.max(0, +p.freteVendedorFixo || 0);
  const pricingEcom = computePricing(custoTotal + freteFixoEcom, cfgMarketplace(cfg), faixasDoCanal(canalEcom), anuncios);
  const pricingSocial = computePricing(custoTotal, cfg, SEM_TAXA, qtd);
  // Atacado automático: só nas vendas diretas (redes sociais e mínima), a partir de N peças.
  const atacadoAtivo = (cfg.atacadoQtdMin||0) > 0 && qtd >= cfg.atacadoQtdMin && (cfg.descAtacado||0) > 0;
  const fatorAtacado = atacadoAtivo ? 1 - cfg.descAtacado : 1;
  // Acréscimo de mercado (R$ por peça): quando o preço calculado fica bem abaixo do que o mercado
  // cobra, soma um valor fixo por peça aos 3 preços, antes do arredondamento de vitrine. Fica fora
  // do desconto de atacado e só aumenta o preço (o piso de segurança continua valendo).
  const acrescimoPeca = Math.max(0, p.acrescimoPeca||0);
  const socialUnitBruto = qtd > 0 ? pricingSocial.recomendado.preco * fatorAtacado / qtd + acrescimoPeca : 0;
  // Todos os preços de vitrine terminam em ,90 — por peça nas vendas diretas, por anúncio no marketplace.
  const pisoAnuncio = anuncios > 0 ? pricingEcom.precoMinimo / anuncios : 0;
  const pisoPecaSocial = qtd > 0 ? pricingSocial.precoMinimo / qtd : 0;
  let precoAnuncio = anuncios > 0 ? arredondar90(pricingEcom.recomendado.preco / anuncios + acrescimoPeca * kit, pisoAnuncio) : 0;
  // MAKER: com faixas, subir de preço pode cair numa faixa mais cara; confere a margem DEPOIS do arredondamento
  // e sobe de vitrine até respeitar a margem mínima do marketplace (o preço exibido é o usado no lucro).
  const margemMinEcom = cfgMarketplace(cfg).percMargemMinima || 0;
  for (let i = 0; i < 60 && precoAnuncio > 0 && pricingEcom.pisoValido && pricingEcom.breakdown(precoAnuncio * anuncios).margemReal < margemMinEcom - 1e-9; i++) precoAnuncio = vitrineAcima(precoAnuncio + 0.01);
  // Kit nas redes sociais: só informativo (valor de vitrine do kit), não muda o total do pedido.
  // kit só vale quando o pedido tem pelo menos um kit inteiro; abaixo disso é venda por peça (sem preço de kit na tela)
  const kitConfig = Math.max(1, Math.floor(p.pecasPorKitSocial||1)), kitSocial = qtd >= kitConfig ? kitConfig : 1;
  const fatorMinima = 1 - (cfg.descMinima||0);
  // Venda mínima no marketplace: o anúncio com o mesmo desconto da venda mínima, nunca abaixo do piso do marketplace.
  const precoAnuncioMinimo = anuncios > 0 ? arredondar90((pricingEcom.recomendado.preco / anuncios) * fatorMinima + acrescimoPeca * kit, pisoAnuncio) : 0;
  const categorias = {
    ecommerce: { id:'ecommerce', pricing: pricingEcom, preco: precoAnuncio * anuncios, canal: canalEcom, kit, precoAnuncio, anuncios, kitIncompleto, freteFixo: freteFixoEcom,
      bruto: anuncios > 0 ? pricingEcom.recomendado.preco / anuncios + acrescimoPeca * kit : 0 }, // MAKER: preço calculado por anúncio, antes da vitrine
    social:    { id:'social',    pricing: pricingSocial, bruto: socialUnitBruto, preco: arredondar90(socialUnitBruto, pisoPecaSocial) * qtd,
                 kitSocial, precoKit: 0 },
    minima:    { id:'minima',    pricing: pricingSocial, bruto: socialUnitBruto * fatorMinima, preco: Math.min(arredondarMinima(socialUnitBruto * fatorMinima, pisoPecaSocial), arredondar90(socialUnitBruto, pisoPecaSocial)) * qtd,
                 kitSocial, precoKit: 0,
                 ecom: { canal: canalEcom, kit, precoAnuncio: precoAnuncioMinimo, abaixoPiso: precoAnuncioMinimo < pisoAnuncio - 1e-9 } },
  };
  Object.values(categorias).forEach(c=>{ c.b = c.pricing.breakdown(c.preco); c.unit = qtd>0 ? c.preco/qtd : 0; });
  // MAKER: faixa de negociação por peça — do menor ,90 que respeita a margem mínima até o preço de redes sociais
  categorias.minima.faixa = { de: qtd > 0 ? Math.min(finoAcima90(pisoPecaSocial + acrescimoPeca), categorias.social.unit) : 0, ate: categorias.social.unit };
  // MAKER: o preço de negociação é o piso da faixa (menor ,90 que ainda dá a margem mínima). Antes saía do preço
  // calculado com desconto e, quando a vitrine arredondava para baixo, ficava igual ao preço cheio.
  if (qtd > 0) { const m = categorias.minima; m.preco = m.faixa.de * qtd; m.b = m.pricing.breakdown(m.preco); m.unit = m.faixa.de;
    m.precoKit = precoKitSocial(m.faixa.de * kitSocial, pisoPecaSocial * kitSocial, m.faixa.de * kitSocial); }
  categorias.social.precoKit = precoKitSocial(socialUnitBruto * kitSocial, pisoPecaSocial * kitSocial, categorias.social.unit * kitSocial);
  if (!(qtd > 0)) categorias.minima.precoKit = 0;
  if (kitSocial === 1) { categorias.social.precoKit = categorias.social.unit; if (qtd > 0) categorias.minima.precoKit = categorias.minima.unit; } // sem kit: "kit" = 1 peça
  // MAKER: controle deslizante — limites por peça (venda direta) e por anúncio (marketplace): do mínimo com margem
  // mínima até 200% do sugerido. p.precoAjuste = { categoria: 'social'|'ecommerce', unit } troca o preço da categoria.
  // limites da barra (Custos e margens): até X% abaixo do piso (o "Para decidir" avisa em vermelho) e até Y% do sugerido
  const DESC_ABAIXO_PISO = Math.min(50, Math.max(0, cfg.ajusteAbaixoPisoPct ?? 10)) / 100, MAX_AJ = Math.min(500, Math.max(100, cfg.ajusteMaxPct ?? 200)) / 100;
  categorias.social.lim = { min: Math.floor(categorias.minima.faixa.de * (1 - DESC_ABAIXO_PISO) * 100) / 100, piso: categorias.minima.faixa.de, base: categorias.social.unit, max: categorias.social.unit * MAX_AJ, baseKit: categorias.social.precoKit };
  // marketplace: a barra anda por PEÇA (anúncio = peça × kit), para o kit somar peças já em valor de vitrine
  const pisoPc = Math.min(precoAnuncio, Math.ceil(pisoAnuncio * 100 - 1e-6) / 100) / kit;
  categorias.ecommerce.lim = { min: Math.floor(pisoPc * (1 - DESC_ABAIXO_PISO) * 100) / 100, piso: pisoPc, base: precoAnuncio / kit, max: precoAnuncio / kit * MAX_AJ, kit };
  const aj = p.precoAjuste;
  if (aj && (aj.categoria === 'social' || aj.categoria === 'ecommerce') && aj.unit > 0 && qtd > 0) {
    const c = categorias[aj.categoria], eco = aj.categoria === 'ecommerce', u = Math.round(Math.min(c.lim.max, Math.max(c.lim.min, aj.unit)) * 100) / 100;
    c.ajustado = Math.abs(u - c.lim.base) > 0.004; c.preco = u * (eco ? kit * anuncios : qtd); c.b = c.pricing.breakdown(c.preco); c.unit = c.preco / qtd;
    if (eco) c.precoAnuncio = u * kit; else c.precoKit = u * kitSocial; // kit ajustado = soma das peças em vitrine
    // venda direta em kit: a barra anda pelo preço do KIT (valor de vitrine do kit, não peça × kit)
    if (!eco && kitSocial > 1 && aj.kit > 0) {
      c.precoKit = r2(Math.min(c.lim.max * kitSocial, Math.max(c.lim.min * kitSocial, aj.kit))); c.unit = r2(c.precoKit / kitSocial);
      c.preco = c.unit * qtd; c.b = c.pricing.breakdown(c.preco); c.ajustado = Math.abs(c.precoKit - c.lim.baseKit) > 0.004;
    }
  }
  // MAKER: venda direta em kit cobra os kits inteiros pelo preço do kit e só as peças que sobram como avulsas
  // (antes o pedido somava as avulsas e o preço do kit era só informativo).
  // negociação nunca acima do preço cheio (o kit cheio arredonda para baixo e pode passar o de negociação)
  if (categorias.minima.precoKit > categorias.social.precoKit) categorias.minima.precoKit = categorias.social.precoKit;
  if (kitSocial > 1 && qtd >= kitSocial) for (const c of [categorias.social, categorias.minima]) {
    const nk = Math.floor(qtd / kitSocial);
    if (c.precoKit > 0) { c.preco = r2(nk * c.precoKit + (qtd - nk * kitSocial) * c.unit); c.b = c.pricing.breakdown(c.preco); }
  }
  const trava = (p.precoTravado && p.precoTravado.total > 0) ? p.precoTravado : null;
  const categoria = trava && categorias[trava.categoria] ? trava.categoria
    : (categorias[p.categoriaVenda] ? p.categoriaVenda : 'social'); // orçamento é venda direta: padrão redes sociais
  const cat = categorias[categoria];
  const pricing = cat.pricing;
  const precoUnitario = qtd > 0 ? pricing.recomendado.preco / qtd : 0;
  // Desconto comercial (R$) dado neste orçamento: sai do lucro real.
  const descontoComercial = Math.max(0, p.descontoComercial||0);
  // Preço travado (pedido aprovado): o valor combinado com o cliente não muda mais; o lucro mostrado
  // continua usando os custos atuais, para você ver se o pedido ainda compensa.
  const precoBase = trava ? (trava.precoBase || trava.total) : cat.preco;
  const final = pricing.breakdown(trava ? trava.total : Math.max(0, precoBase - descontoComercial));
  const precoUnitarioFinal = qtd > 0 ? final.preco / qtd : 0;
  const precoAtualSemTrava = Math.max(0, cat.preco - descontoComercial);
  // Frete de envio: repasse ao cliente, só nas vendas diretas (no marketplace quem cobra é a plataforma).
  const freteCliente = categoria === 'ecommerce' ? 0 : Math.max(0, p.freteCliente||0);
  const totalCliente = final.preco + freteCliente;

  return {
    qtd, pesoTotal, tempoImpressaoTotal, producaoLote,
    custoMaterial, perdaMaterial, custoMaterialFinal, detalheMateriaisItens,
    custoEnergia, custoDepreciacao, custoManutencao, custoMaquina,
    maoObraTotal,
    custoProdutivoAntesRisco, custoRisco, custoProdutivoAposRisco,
    custoExtrasItens, custosIndiretos,
    custoTotal, precoUnitario, precoUnitarioFinal, precoBase, descontoComercial, acrescimoPeca, final, categorias, categoria, atacadoAtivo,
    trava, precoAtualSemTrava, freteCliente, totalCliente,
    ...pricing
  };
}

function pedidoTeste(overrides){
  return {
    quantidade:1, materialId:'', peso:0, materiaisItens:[], impressoraId:'', tempoImpressao:0,
    maoObraValor:0, extrasItens:[], canalVendaId:'',
    ...overrides
  };
}
function runSelfTests(){
  const out = [];
  const push = (name, pass, detail) => out.push({ name, pass, detail });

  // Teste 1 — preço recomendado
  {
    const cfg = { ...DEFAULT_CONFIG, percImpostos:0.06, percOperacional:0, percComissao:0, percMargem:0.30 };
    const r = computePricing(100, cfg);
    push('Teste 1 — Preço recomendado (custo 100, imposto 6%, margem 30%)',
      Math.abs(r.recomendado.preco - 156.25) < 0.01,
      `esperado R$156,25 — obtido R$${r.recomendado.preco.toFixed(2)}`);

    // Teste 2 — margem real
    push('Teste 2 — Margem líquida real do preço recomendado = 30%',
      Math.abs(r.recomendado.margemReal - 0.30) < 0.001,
      `obtido ${(r.recomendado.margemReal*100).toFixed(2)}%`);

    // Teste 3 — desconto promocional reduz margem
    push('Teste 3 — Desconto promocional reduz a margem líquida',
      r.promocional.margemReal < r.recomendado.margemReal,
      `recomendada ${(r.recomendado.margemReal*100).toFixed(1)}% vs promocional ${(r.promocional.margemReal*100).toFixed(1)}%`);
  }

  // Teste 4 — alerta de preço abaixo do mínimo
  {
    const cfg = { ...DEFAULT_CONFIG, percImpostos:0.06, percOperacional:0, percComissao:0, percMargem:0.30, descPromocional:0.90 };
    const r = computePricing(100, cfg);
    push('Teste 4 — Preço abaixo do mínimo gera alerta',
      r.promocional.abaixoMinimo === true,
      `preço promocional R$${r.promocional.preco.toFixed(2)} vs mínimo R$${r.precoMinimo.toFixed(2)}`);
  }

  // Teste 5 — peso total é a soma dos filamentos da lista, SEM multiplicar por quantidade
  // (peso já é o total gasto pra produzir o pedido inteiro, do jeito que o fatiador mostra)
  {
    const cfg = { ...DEFAULT_CONFIG };
    const materiaisCat = [{ id:'m1', pesoRolo:1000, precoRolo:100 }, { id:'m2', pesoRolo:1000, precoRolo:200 }];
    const p = pedidoTeste({ quantidade:10, materiaisItens:[{ lineId:'a', materialId:'m1', peso:80 }, { lineId:'b', materialId:'m2', peso:20 }] });
    const r = calcPedidoCore(p, cfg, null, null, [], [], materiaisCat);
    push('Teste 5 — Peso total = soma dos itens (80g+20g=100g), não multiplica pela quantidade (10)',
      Math.abs(r.pesoTotal - 100) < 0.01,
      `pesoTotal = ${r.pesoTotal.toFixed(0)}g (esperado 100g, NUNCA 1000g)`);
    push('Teste 5b — Custo de material = 80×0,10 + 20×0,20 = 12,00',
      Math.abs(r.custoMaterial - 12) < 0.01,
      `custoMaterial = R$${r.custoMaterial.toFixed(2)} (esperado R$12,00)`);
  }

  // Teste 6 — tempo de impressão total é o valor informado diretamente, sem multiplicar por quantidade
  {
    const cfg = { ...DEFAULT_CONFIG };
    const p = pedidoTeste({ quantidade:15, tempoImpressao:3 });
    const r = calcPedidoCore(p, cfg, null, null);
    push('Teste 6 — Tempo de impressão total = valor informado (3h), não multiplica por quantidade (15)',
      Math.abs(r.tempoImpressaoTotal - 3) < 0.001,
      `tempoImpressaoTotal = ${r.tempoImpressaoTotal.toFixed(2)}h (esperado 3h, NUNCA 45h)`);
  }

  // Teste 7 — mão de obra é um valor fixo, entra certinho no custo produtivo
  {
    const cfg = { ...DEFAULT_CONFIG, percFalha:0, percPerdas:0, custosIndiretosHora:0 };
    const p = pedidoTeste({ quantidade:1, maoObraValor:37.5 });
    const r = calcPedidoCore(p, cfg, null, null);
    push('Teste 7 — Mão de obra fixa (R$37,50) entra no custo produtivo sem alterações',
      Math.abs(r.maoObraTotal - 37.5) < 0.001 && Math.abs(r.custoProdutivoAntesRisco - 37.5) < 0.001,
      `maoObraTotal = R$${r.maoObraTotal.toFixed(2)} (esperado R$37,50)`);
  }

  // Teste 8 — risco de falha aplicado só sobre material+energia+máquina+mão de obra (nunca sobre extras/indiretos)
  {
    const cfg = { ...DEFAULT_CONFIG, percFalha:0.05, percPerdas:0, custosIndiretosHora:100 };
    const mat = { pesoRolo:1000, precoRolo:100 }; // R$0,10/g
    const extrasCat = [{ id:'caixa', nome:'Caixa', valor:1000, tipoCobranca:'fixo' }]; // valor exagerado de propósito p/ o teste
    const p = pedidoTeste({ quantidade:1, materialId:'m', peso:1000, maoObraValor:0, extrasItens:[{ lineId:'x', extraId:'caixa', quantidade:1 }] });
    const r = calcPedidoCore(p, cfg, mat, null, extrasCat);
    push('Teste 8 — Risco de falha (5%) incide só sobre custo produtivo (R$100 material), não sobre extras/indiretos',
      Math.abs(r.custoRisco - 5) < 0.01,
      `custoRisco = R$${r.custoRisco.toFixed(2)} (esperado R$5,00 — 5% de R$100 de material, ignorando os R$1000 de extras)`);
  }

  // Teste 9 — extras: "fixo" cobra uma vez só; "unidade" multiplica pela quantidade do item
  {
    const cfg = { ...DEFAULT_CONFIG, percFalha:0, percPerdas:0, custosIndiretosHora:0 };
    const extrasCat = [
      { id:'caixa', nome:'Caixa', valor:3, tipoCobranca:'unidade' },
      { id:'garantia', nome:'Garantia', valor:10, tipoCobranca:'fixo' },
    ];
    const p = pedidoTeste({ quantidade:1, extrasItens:[{ lineId:'a', extraId:'caixa', quantidade:4 }, { lineId:'b', extraId:'garantia', quantidade:1 }] });
    const r = calcPedidoCore(p, cfg, null, null, extrasCat);
    push('Teste 9 — Extras: 4 caixas a R$3 (unidade) + garantia fixa R$10 = R$22',
      Math.abs(r.custoExtrasItens - 22) < 0.01,
      `custoExtrasItens = R$${r.custoExtrasItens.toFixed(2)} (esperado R$22,00)`);
  }

  // Teste 10 — comissão do canal de venda escolhido é a que entra no preço
  {
    const cfg = { ...DEFAULT_CONFIG, percImpostos:0, percMargem:0 };
    const canaisCat = [{ id:'shopee', nome:'Shopee', comissao:0.20 }];
    const p = pedidoTeste({ quantidade:1, canalVendaId:'shopee', maoObraValor:50, categoriaVenda:'ecommerce' });
    const r = calcPedidoCore(p, cfg, null, null, [], canaisCat);
    push('Teste 10 — Comissão do canal (Shopee 20%) aplicada no preço recomendado',
      Math.abs(r.recomendado.comissaoV / r.recomendado.preco - 0.20) < 0.001,
      `comissão proporcional obtida ${((r.recomendado.comissaoV/r.recomendado.preco)*100).toFixed(1)}% (esperado 20%)`);
  }

  // Teste 11 — preço unitário = preço total recomendado ÷ quantidade
  {
    const cfg = { ...DEFAULT_CONFIG };
    const mat = { pesoRolo:1000, precoRolo:100 };
    const p = pedidoTeste({ quantidade:4, materialId:'m', peso:400, tempoImpressao:2 });
    const r = calcPedidoCore(p, cfg, mat, null);
    push('Teste 11 — Preço unitário = preço total ÷ quantidade',
      Math.abs(r.precoUnitario - r.recomendado.preco/4) < 0.001,
      `precoUnitario = R$${r.precoUnitario.toFixed(2)} vs total/4 = R$${(r.recomendado.preco/4).toFixed(2)}`);
  }

  // Teste 12 — modelo legado (materialId + peso direto, sem materiaisItens) continua funcionando
  {
    const cfg = { ...DEFAULT_CONFIG, percPerdas:0 };
    const mat = { pesoRolo:1000, precoRolo:100 };
    const p = pedidoTeste({ quantidade:1, materialId:'m-legado', peso:250 });
    const r = calcPedidoCore(p, cfg, mat, null);
    push('Teste 12 — Pedido no formato antigo (um material + um peso) calcula igual antes',
      Math.abs(r.pesoTotal - 250) < 0.01 && Math.abs(r.custoMaterial - 25) < 0.01,
      `pesoTotal = ${r.pesoTotal.toFixed(0)}g, custoMaterial = R$${r.custoMaterial.toFixed(2)} (esperado 250g / R$25,00)`);
  }

  // Teste 13 — rateio de lote: fornada cheia de 15 peças, cliente quer só 5 (sem imprimir de novo)
  {
    const cfg = { ...DEFAULT_CONFIG };
    const materiaisCat = [{ id:'m1', pesoRolo:1000, precoRolo:100 }]; // R$0,10/g
    const p = pedidoTeste({ quantidade:5, usaLote:true, capacidadeFornada:15, tempoImpressao:3,
      materiaisItens:[{ lineId:'a', materialId:'m1', peso:150 }] });
    const r = calcPedidoCore(p, cfg, null, null, [], [], materiaisCat);
    push('Teste 13 — Rateio de lote (fornada de 15, cliente quer 5): peso e tempo proporcionais',
      Math.abs(r.pesoTotal - 50) < 0.01 && Math.abs(r.tempoImpressaoTotal - 1) < 0.01,
      `pesoTotal=${r.pesoTotal}g (esp. 50g), tempoTotal=${r.tempoImpressaoTotal}h (esp. 1h)`);
  }

  // Teste 14 — múltiplas fornadas cheias + fornada parcial, SEM override (estimativa proporcional)
  {
    const cfg = { ...DEFAULT_CONFIG };
    const materiaisCat = [{ id:'m1', pesoRolo:1000, precoRolo:100 }];
    const p = pedidoTeste({ quantidade:25, usaLote:true, capacidadeFornada:10, tempoImpressao:2,
      materiaisItens:[{ lineId:'a', materialId:'m1', peso:120 }] });
    const r = calcPedidoCore(p, cfg, null, null, [], [], materiaisCat);
    push('Teste 14 — 25 peças / fornada de 10 / sem override: 2 fornadas cheias + 1 parcial estimada',
      r.producaoLote.numFornadasCheias===2 && r.producaoLote.restante===5
        && Math.abs(r.pesoTotal - 300) < 0.01 && Math.abs(r.tempoImpressaoTotal - 5) < 0.01,
      `fornadas=${r.producaoLote.numFornadasCheias}, restante=${r.producaoLote.restante}, pesoTotal=${r.pesoTotal}g (esp. 300g), tempoTotal=${r.tempoImpressaoTotal}h (esp. 5h)`);
  }

  // Teste 15 — mesma coisa, mas COM peso/tempo reais da fornada parcial (não deve usar a estimativa proporcional)
  {
    const cfg = { ...DEFAULT_CONFIG };
    const materiaisCat = [{ id:'m1', pesoRolo:1000, precoRolo:100 }];
    const p = pedidoTeste({ quantidade:25, usaLote:true, capacidadeFornada:10, tempoImpressao:2,
      materiaisItens:[{ lineId:'a', materialId:'m1', peso:120 }],
      pesoFornadaParcialOverride:70, tempoFornadaParcial:1.3 });
    const r = calcPedidoCore(p, cfg, null, null, [], [], materiaisCat);
    push('Teste 15 — Fornada parcial com valores reais informados (70g/1,3h) ignora a estimativa proporcional (60g/1h)',
      Math.abs(r.pesoTotal - 310) < 0.01 && Math.abs(r.tempoImpressaoTotal - 5.3) < 0.01,
      `pesoTotal=${r.pesoTotal}g (esp. 310g, NUNCA 300g), tempoTotal=${r.tempoImpressaoTotal}h (esp. 5,3h, NUNCA 5h)`);
  }

  // Teste 16 — modo lote desligado continua exatamente como o modelo simples (sem fornadas)
  {
    const cfg = { ...DEFAULT_CONFIG };
    const materiaisCat = [{ id:'m1', pesoRolo:1000, precoRolo:100 }];
    const p = pedidoTeste({ quantidade:10, materiaisItens:[{ lineId:'a', materialId:'m1', peso:80 }], tempoImpressao:2 });
    const r = calcPedidoCore(p, cfg, null, null, [], [], materiaisCat);
    push('Teste 16 — Sem modo lote: peso/tempo continuam sendo o total informado, sem multiplicar por quantidade',
      Math.abs(r.pesoTotal - 80) < 0.01 && Math.abs(r.tempoImpressaoTotal - 2) < 0.01,
      `pesoTotal=${r.pesoTotal}g (esp. 80g), tempoTotal=${r.tempoImpressaoTotal}h (esp. 2h)`);
  }

  // Teste 17 — lista de fornadas: pedido 20 / capacidade 10 / fornada 100g,2h -> 2 fornadas cheias, 200g, 4h
  {
    const cfg = { ...DEFAULT_CONFIG };
    const materiaisCat = [{ id:'m1', pesoRolo:1000, precoRolo:100 }];
    const p = pedidoTeste({ quantidade:20, usaLote:true, capacidadeFornada:10, tempoImpressao:2,
      materiaisItens:[{ lineId:'a', materialId:'m1', peso:100 }] });
    const r = calcPedidoCore(p, cfg, null, null, [], [], materiaisCat);
    push('Teste 17 — 20 peças / fornada de 10 (100g,2h) = 2 fornadas cheias, 200g, 4h',
      r.producaoLote.fornadas.length===2 && r.pesoTotal===200 && r.tempoImpressaoTotal===4,
      `fornadas=${r.producaoLote.fornadas.length}, peso=${r.pesoTotal}g, tempo=${r.tempoImpressaoTotal}h`);
  }

  // Teste 18 — fornada parcial: estimativa proporcional por padrão, valores reais têm prioridade quando informados
  {
    const cfg = { ...DEFAULT_CONFIG };
    const materiaisCat = [{ id:'m1', pesoRolo:1000, precoRolo:100 }];
    const pEstimado = pedidoTeste({ quantidade:25, usaLote:true, capacidadeFornada:10, tempoImpressao:2,
      materiaisItens:[{ lineId:'a', materialId:'m1', peso:120 }] });
    const rEstimado = calcPedidoCore(pEstimado, cfg, null, null, [], [], materiaisCat);
    const parcialEst = rEstimado.producaoLote.fornadas.find(f=>f.tipo==='parcial');
    push('Teste 18a — Fornada parcial sem override: estimativa proporcional (60g/1h) marcada como estimada',
      Math.abs(parcialEst.peso-60)<0.01 && Math.abs(parcialEst.tempo-1)<0.01 && parcialEst.estimado===true,
      `peso=${parcialEst.peso}g, tempo=${parcialEst.tempo}h, estimado=${parcialEst.estimado}`);

    const pReal = pedidoTeste({ quantidade:25, usaLote:true, capacidadeFornada:10, tempoImpressao:2,
      materiaisItens:[{ lineId:'a', materialId:'m1', peso:120 }], pesoFornadaParcialOverride:70, tempoFornadaParcial:1+20/60 });
    const rReal = calcPedidoCore(pReal, cfg, null, null, [], [], materiaisCat);
    push('Teste 18b — Fornada parcial com valores reais (70g/1h20): total final 310g/5h20, não a estimativa',
      Math.abs(rReal.pesoTotal-310)<0.01 && Math.abs(rReal.tempoImpressaoTotal-(5+20/60))<0.01,
      `pesoTotal=${rReal.pesoTotal.toFixed(1)}g, tempoTotal=${rReal.tempoImpressaoTotal.toFixed(2)}h`);
  }

  // Teste 19 — completar fornada: produção real 30, quantidade comercial continua 25, excedente 5
  {
    const cfg = { ...DEFAULT_CONFIG };
    const materiaisCat = [{ id:'m1', pesoRolo:1000, precoRolo:100 }];
    const p = pedidoTeste({ quantidade:25, usaLote:true, capacidadeFornada:10, tempoImpressao:2, completarFornada:true,
      materiaisItens:[{ lineId:'a', materialId:'m1', peso:120 }] });
    const r = calcPedidoCore(p, cfg, null, null, [], [], materiaisCat);
    push('Teste 19 — Completar fornada: produção 30, pedido comercial 25, excedente 5, preço/peça sobre 25',
      r.producaoLote.producaoTotal===30 && r.producaoLote.excedente===5 && r.qtd===25,
      `produção=${r.producaoLote.producaoTotal}, excedente=${r.producaoLote.excedente}, qtd comercial=${r.qtd}`);
  }

  // Teste 20 — modoProducao 'compartilhado': rateio de fornada existente, sem criar fornada nova
  {
    const cfg = { ...DEFAULT_CONFIG };
    const materiaisCat = [{ id:'m1', pesoRolo:1000, precoRolo:100 }];
    const p = pedidoTeste({ quantidade:5, usaLote:true, capacidadeFornada:15, modoProducao:'compartilhado', tempoImpressao:14+32/60,
      materiaisItens:[{ lineId:'a', materialId:'m1', peso:290 }] });
    const r = calcPedidoCore(p, cfg, null, null, [], [], materiaisCat);
    push('Teste 20 — Rateio (5 de 15 = 33,33%): sem fornada nova, peso/tempo proporcionais, quantidade comercial preservada',
      r.producaoLote.modo==='compartilhado' && r.producaoLote.fornadas.length===0 && Math.abs(r.producaoLote.participacaoPct-1/3)<0.001
        && Math.abs(r.pesoTotal-290/3)<0.01 && r.qtd===5,
      `modo=${r.producaoLote.modo}, fornadasNovas=${r.producaoLote.fornadas.length}, participação=${(r.producaoLote.participacaoPct*100).toFixed(2)}%, peso=${r.pesoTotal.toFixed(2)}g, qtd=${r.qtd}`);
  }

  // Teste 21 — modoProducao efetivamente muda o comportamento (estrutura de fornadas diferente,
  // mesmo quando o resultado numérico coincide no caso simples sem override)
  {
    const cfg = { ...DEFAULT_CONFIG };
    const materiaisCat = [{ id:'m1', pesoRolo:1000, precoRolo:100 }];
    const base = { quantidade:5, usaLote:true, capacidadeFornada:20, tempoImpressao:10, materiaisItens:[{ lineId:'a', materialId:'m1', peso:200 }] };
    const rSobDemanda = calcPedidoCore(pedidoTeste({ ...base, modoProducao:'sobDemanda' }), cfg, null, null, [], [], materiaisCat);
    const rCompartilhado = calcPedidoCore(pedidoTeste({ ...base, modoProducao:'compartilhado' }), cfg, null, null, [], [], materiaisCat);
    push('Teste 21 — modoProducao muda a estrutura do cálculo (fornada nova vs. rateio de existente)',
      rSobDemanda.producaoLote.modo==='sobDemanda' && rSobDemanda.producaoLote.fornadas.length===1
        && rCompartilhado.producaoLote.modo==='compartilhado' && rCompartilhado.producaoLote.fornadas.length===0,
      `sobDemanda: modo=${rSobDemanda.producaoLote.modo}, fornadas=${rSobDemanda.producaoLote.fornadas.length} | compartilhado: modo=${rCompartilhado.producaoLote.modo}, fornadas=${rCompartilhado.producaoLote.fornadas.length}`);
  }

  // Teste 22 — rateio nunca cobra o custo integral da fornada de referência
  {
    const cfg = { ...DEFAULT_CONFIG };
    const materiaisCat = [{ id:'m1', pesoRolo:1000, precoRolo:100 }];
    const imp = { valorAquisicao:3000, vidaUtil:8000, potencia:100, manutencaoMensal:50, horasMes:150 };
    const pCheia = pedidoTeste({ quantidade:15, usaLote:true, capacidadeFornada:15, modoProducao:'sobDemanda', tempoImpressao:14+32/60, materiaisItens:[{ lineId:'a', materialId:'m1', peso:290 }] });
    const rCheia = calcPedidoCore(pCheia, cfg, null, imp, [], [], materiaisCat);
    const pRateio = pedidoTeste({ quantidade:5, usaLote:true, capacidadeFornada:15, modoProducao:'compartilhado', tempoImpressao:14+32/60, materiaisItens:[{ lineId:'a', materialId:'m1', peso:290 }] });
    const rRateio = calcPedidoCore(pRateio, cfg, null, imp, [], [], materiaisCat);
    const custoIntegral = rCheia.custoMaterial + rCheia.custoEnergia + rCheia.custoMaquina;
    const custoRateio = rRateio.custoMaterial + rRateio.custoEnergia + rRateio.custoMaquina;
    push('Teste 22 — Custo do rateio (5 de 15) ≈ 1/3 do custo integral da fornada, nunca o custo cheio',
      Math.abs(custoRateio - custoIntegral/3) < 0.05,
      `custo integral=R$${custoIntegral.toFixed(2)}, custo rateado=R$${custoRateio.toFixed(2)} (esperado ~R$${(custoIntegral/3).toFixed(2)})`);
  }

  // Teste 23 — rateio maior que uma fornada: 20/10 = 2 fornadas completas (200%), sem resto
  {
    const cfg = { ...DEFAULT_CONFIG };
    const materiaisCat = [{ id:'m1', pesoRolo:1000, precoRolo:100 }];
    const p = pedidoTeste({ quantidade:20, usaLote:true, capacidadeFornada:10, modoProducao:'compartilhado', tempoImpressao:2,
      materiaisItens:[{ lineId:'a', materialId:'m1', peso:100 }] });
    const r = calcPedidoCore(p, cfg, null, null, [], [], materiaisCat);
    push('Teste 23 — Rateio 20/10: 2 fornadas completas (200%), peso 200g, tempo 4h — nunca uma fornada só com 200%',
      r.producaoLote.fornadasCompletas===2 && r.producaoLote.pecasResiduais===0 && r.producaoLote.participacaoTotal===2
        && r.pesoTotal===200 && r.tempoImpressaoTotal===4,
      `fornadasCompletas=${r.producaoLote.fornadasCompletas}, pecasResiduais=${r.producaoLote.pecasResiduais}, participação=${(r.producaoLote.participacaoTotal*100)}%, peso=${r.pesoTotal}g, tempo=${r.tempoImpressaoTotal}h`);
  }

  // Teste 24 — rateio 25/10: 2 fornadas completas + 5 peças residuais (250%), representado corretamente
  {
    const cfg = { ...DEFAULT_CONFIG };
    const materiaisCat = [{ id:'m1', pesoRolo:1000, precoRolo:100 }];
    const p = pedidoTeste({ quantidade:25, usaLote:true, capacidadeFornada:10, modoProducao:'compartilhado', tempoImpressao:2,
      materiaisItens:[{ lineId:'a', materialId:'m1', peso:100 }] });
    const r = calcPedidoCore(p, cfg, null, null, [], [], materiaisCat);
    push('Teste 24 — Rateio 25/10: 2 fornadas completas + 5 peças residuais (250%), peso 250g, tempo 5h',
      r.producaoLote.fornadasCompletas===2 && r.producaoLote.pecasResiduais===5 && r.producaoLote.participacaoTotal===2.5
        && r.pesoTotal===250 && r.tempoImpressaoTotal===5,
      `fornadasCompletas=${r.producaoLote.fornadasCompletas}, pecasResiduais=${r.producaoLote.pecasResiduais}, participação=${(r.producaoLote.participacaoTotal*100)}%, peso=${r.pesoTotal}g, tempo=${r.tempoImpressaoTotal}h`);
  }

  // Teste 25 — conservação de custo: rateios que somam uma fornada cheia (10/10) custam exatamente
  // o mesmo que a fornada cheia (5/10 + 5/10 = 10/10) — nunca duplicado, nunca perdido
  {
    const cfg = { ...DEFAULT_CONFIG };
    const materiaisCat = [{ id:'m1', pesoRolo:1000, precoRolo:100 }];
    const imp = { valorAquisicao:3000, vidaUtil:8000, potencia:100, manutencaoMensal:50, horasMes:150 };
    const rateio = (qtd) => calcPedidoCore(
      pedidoTeste({ quantidade:qtd, usaLote:true, capacidadeFornada:10, modoProducao:'compartilhado', tempoImpressao:2, materiaisItens:[{ lineId:'a', materialId:'m1', peso:100 }] }),
      cfg, null, imp, [], [], materiaisCat
    );
    const custoProdutivo = r => r.custoMaterial + r.custoEnergia + r.custoMaquina;
    const custoCheia = custoProdutivo(rateio(10));
    const custoSoma = custoProdutivo(rateio(5)) + custoProdutivo(rateio(5));
    push('Teste 25 — Conservação de custo: 5/10 + 5/10 ratados separadamente = custo de uma fornada cheia (10/10), sem duplicar',
      Math.abs(custoCheia - custoSoma) < 0.001,
      `custo fornada cheia=R$${custoCheia.toFixed(4)}, soma de dois rateios de 5=R$${custoSoma.toFixed(4)}`);
  }

  // Teste 26 — modo sob demanda 25/10 não é afetado pela lógica de rateio (continua 10+10+5)
  {
    const cfg = { ...DEFAULT_CONFIG };
    const materiaisCat = [{ id:'m1', pesoRolo:1000, precoRolo:100 }];
    const p = pedidoTeste({ quantidade:25, usaLote:true, capacidadeFornada:10, modoProducao:'sobDemanda', tempoImpressao:2,
      materiaisItens:[{ lineId:'a', materialId:'m1', peso:100 }] });
    const r = calcPedidoCore(p, cfg, null, null, [], [], materiaisCat);
    push('Teste 26 — Sob demanda 25/10 continua 10+10+5 (lógica antiga intacta, sem interferência do rateio)',
      JSON.stringify(r.producaoLote.fornadas.map(f=>f.unidades)) === JSON.stringify([10,10,5]),
      `fornadas=${JSON.stringify(r.producaoLote.fornadas.map(f=>f.unidades))} (esperado [10,10,5])`);
  }

  // Teste 27 — operação e mão de obra como % do preço (7%)
  {
    const cfg = { ...DEFAULT_CONFIG, percImpostos:0.06, percOperacional:0.07, percMargem:0.30 };
    const r = computePricing(100, cfg);
    push('Teste 27 — Operação/mão de obra 7%: preço = 100 ÷ (1 − 6% − 7% − 30%) = R$175,44, margem real 30%',
      Math.abs(r.recomendado.preco - 100/0.57) < 0.01 && Math.abs(r.recomendado.operacionalV/r.recomendado.preco - 0.07) < 1e-9 && Math.abs(r.recomendado.margemReal - 0.30) < 1e-9,
      `preço R$${r.recomendado.preco.toFixed(2)}, operação ${fmtP(r.recomendado.operacionalV/r.recomendado.preco)}, margem ${fmtP(r.recomendado.margemReal)}`);
  }

  // Teste 28 — Shopee item barato: 20% + R$4,50 por item
  {
    const cfg = { ...DEFAULT_CONFIG, percImpostos:0, percOperacional:0, percMargem:0.30 };
    const r = computePricing(5, cfg, FAIXAS_SHOPEE_2026, 1);
    push('Teste 28 — Shopee, custo R$5: preço = (5 + 4,50) ÷ (1 − 20% − 30%) = R$19,00, comissão R$8,30, margem 30%',
      Math.abs(r.recomendado.preco - 19) < 0.01 && Math.abs(r.recomendado.comissaoV - 8.30) < 0.01 && Math.abs(r.recomendado.margemReal - 0.30) < 1e-9,
      `preço R$${r.recomendado.preco.toFixed(2)}, comissão R$${r.recomendado.comissaoV.toFixed(2)}, margem ${fmtP(r.recomendado.margemReal)}`);
  }

  // Teste 29 — taxa fixa da Shopee é por ITEM: 10 peças pagam 10 × R$4,50
  {
    const cfg = { ...DEFAULT_CONFIG, percImpostos:0, percOperacional:0, percMargem:0.30 };
    const r = computePricing(50, cfg, FAIXAS_SHOPEE_2026, 10);
    push('Teste 29 — Shopee, 10 peças, custo R$50: taxa fixa 10 × R$4,50 = R$45, preço R$190 (R$19/peça)',
      Math.abs(r.recomendado.taxaFixaV - 45) < 0.01 && Math.abs(r.recomendado.preco - 190) < 0.01,
      `taxa fixa R$${r.recomendado.taxaFixaV.toFixed(2)}, preço R$${r.recomendado.preco.toFixed(2)}`);
  }

  // Teste 30 — salto de faixa: o preço calculado não cabe na faixa barata e fica abaixo da cara →
  // usa o início da faixa seguinte, com margem igual ou maior que a desejada
  {
    const cfg = { ...DEFAULT_CONFIG, percImpostos:0, percOperacional:0, percMargem:0.30 };
    const faixas = [{ de:0, comissao:0.20, taxaFixa:0 }, { de:100, comissao:0.10, taxaFixa:0 }];
    const r = computePricing(55, cfg, faixas, 1);
    push('Teste 30 — Salto de faixa (custo 55): faixa 20% daria R$110 (fora), faixa 10% daria R$91,67 (fora) → R$100, margem ≥ 30%',
      Math.abs(r.recomendado.preco - 100) < 0.01 && r.recomendado.margemReal >= 0.30 - 1e-9,
      `preço R$${r.recomendado.preco.toFixed(2)}, margem ${fmtP(r.recomendado.margemReal)}`);
  }

  // Teste 31 — completar fornada não cobra do cliente o custo das peças de estoque
  {
    const cfg = { ...DEFAULT_CONFIG };
    const materiaisCat = [{ id:'m1', pesoRolo:1000, precoRolo:100 }];
    const base = { quantidade:25, usaLote:true, capacidadeFornada:10, tempoImpressao:2, materiaisItens:[{ lineId:'a', materialId:'m1', peso:120 }] };
    const rSo = calcPedidoCore(pedidoTeste(base), cfg, null, null, [], [], materiaisCat);
    const rCompl = calcPedidoCore(pedidoTeste({ ...base, completarFornada:true }), cfg, null, null, [], [], materiaisCat);
    push('Teste 31 — Completar fornada (30 produzidas, 25 vendidas): cliente paga só 25/30 do custo (300g, 5h), igual a produzir só 25',
      Math.abs(rCompl.pesoTotal - 300) < 0.01 && Math.abs(rCompl.tempoImpressaoTotal - 5) < 0.01 && Math.abs(rCompl.custoTotal - rSo.custoTotal) < 0.01,
      `peso cobrado ${rCompl.pesoTotal.toFixed(0)}g, tempo ${rCompl.tempoImpressaoTotal.toFixed(2)}h, custo R$${rCompl.custoTotal.toFixed(2)} vs R$${rSo.custoTotal.toFixed(2)}`);
  }

  // Teste 32 — desconto comercial sai do lucro
  {
    const cfg = { ...DEFAULT_CONFIG, percFalha:0, percPerdas:0, custosIndiretosHora:0 };
    const r = calcPedidoCore(pedidoTeste({ quantidade:1, maoObraValor:50, descontoComercial:10 }), cfg, null, null);
    push('Teste 32 — Desconto comercial de R$10 reduz o total e o lucro (antes só aparecia no PDF)',
      Math.abs(r.final.preco - (r.precoBase - 10)) < 0.001 && r.final.lucro < r.categorias[r.categoria].b.lucro,
      `total R$${r.precoBase.toFixed(2)} → R$${r.final.preco.toFixed(2)}, lucro R$${r.categorias[r.categoria].b.lucro.toFixed(2)} → R$${r.final.lucro.toFixed(2)}`);
  }

  // Teste 32b — acréscimo de mercado soma R$ por peça aos 3 preços (antes do arredondamento)
  {
    const cfg = { ...DEFAULT_CONFIG, percFalha:0, percPerdas:0, custosIndiretosHora:0 };
    const base = { quantidade:10, maoObraValor:50 };
    const r0 = calcPedidoCore(pedidoTeste(base), cfg, null, null);
    const r5 = calcPedidoCore(pedidoTeste({ ...base, acrescimoPeca:5 }), cfg, null, null);
    const dS = r5.categorias.social.unit - r0.categorias.social.unit;
    const dM = r5.categorias.minima.unit - r0.categorias.minima.unit;
    push('Teste 32b — Acréscimo de mercado de R$5/peça sobe redes sociais e mínima (≈R$5, com arredondamento de vitrine) e aumenta o lucro',
      dS >= 3 && dS <= 7.5 && dM >= 3 && dM <= 7.5 && r5.final.lucro > r0.final.lucro,
      `redes sociais ${fmtR(r0.categorias.social.unit)} → ${fmtR(r5.categorias.social.unit)}, mínima ${fmtR(r0.categorias.minima.unit)} → ${fmtR(r5.categorias.minima.unit)}`);
  }

  // Teste 33 — preço mínimo de venda garante a margem mínima (30%), não "zero de lucro"
  {
    const cfg = { ...DEFAULT_CONFIG, percImpostos:0.06, percOperacional:0.07, percMargem:0.40, percMargemMinima:0.30 };
    const r = computePricing(100, cfg);
    const m = r.breakdown(r.precoMinimo);
    push('Teste 33 — Preço mínimo = 100 ÷ (1 − 6% − 7% − 30%) = R$175,44, com margem real de 30%',
      Math.abs(r.precoMinimo - 100/0.57) < 0.01 && Math.abs(m.margemReal - 0.30) < 1e-9,
      `mínimo R$${r.precoMinimo.toFixed(2)}, margem ${fmtP(m.margemReal)}`);
  }

  // Teste 34 — os 3 preços de venda: e-commerce, redes sociais e mínima
  {
    const cfg = { ...DEFAULT_CONFIG, percFalha:0, percPerdas:0, custosIndiretosHora:0, descMinima:0.03 };
    const canaisCat = [{ id:'shopee', nome:'Shopee', faixas: FAIXAS_SHOPEE_2026 }];
    const base = { quantidade:2, maoObraValor:50, canalVendaId:'shopee' };
    const rE = calcPedidoCore(pedidoTeste({ ...base, categoriaVenda:'ecommerce' }), cfg, null, null, [], canaisCat);
    const rS = calcPedidoCore(pedidoTeste({ ...base, categoriaVenda:'social' }), cfg, null, null, [], canaisCat);
    const rM = calcPedidoCore(pedidoTeste({ ...base, categoriaVenda:'minima' }), cfg, null, null, [], canaisCat);
    const termina90 = v => Math.abs(Math.round(v*100) % 100 - 90) < 1e-6;
    push('Teste 34 — 3 preços: marketplace (com taxas) > redes sociais (sem taxas) ≥ mínima, todos terminando em ,90 por peça',
      rE.final.preco > rS.final.preco && Math.abs(rS.final.comissaoV) < 1e-9 && rM.final.preco <= rS.final.preco
        && termina90(rE.precoUnitarioFinal) && termina90(rS.precoUnitarioFinal) && termina90(rM.precoUnitarioFinal),
      `e-commerce R$${rE.final.preco.toFixed(2)} · redes sociais R$${rS.final.preco.toFixed(2)} · mínima R$${rM.final.preco.toFixed(2)}`);
  }

  // Teste 35 — arredondamento de vitrine: sempre ,90 e sempre para cima
  {
    const casos = [[0.93,1.00],[0.587,0.60],[4.95,5.00],[5.30,5.30],[9.46,9.50],[9.60,9.90],[12.40,12.90],[13.00,12.90],[25.10,24.90],[28.10,27.90],[28.60,28.90],[30.00,29.90],[30.50,29.90],[31.00,29.90],[71.41,69.90],[70.50,69.90],[100,99.90],[119.90,119.90],
      // MAKER: acima de R$30 desce até 2 unidades além da vitrine de baixo, sobe nos demais
      [33.50,34.90],[34.95,34.90],[36.40,34.90],[37.99,34.90],[38.00,39.90],[38.01,39.90],[42.30,39.90],[43.10,44.90]];
    const travado = Math.abs(arredondar90(30.00, 29.95) - 34.90) < 1e-9; // não desce abaixo do piso
    const ok = travado && casos.every(([v,esp]) => Math.abs(arredondar90(v) - esp) < 1e-9);
    push('Teste 35 — Vitrine: ,90 abaixo de R$30 (desce até 2%); 4,90/9,90 a partir de R$30 (desce até 2 unidades, x0–x2 e x5–x7) sem furar o piso',
      ok, casos.map(([v])=>`${fmtR(v)}→${fmtR(arredondar90(v))}`).join(' · '));
  }

  // Teste 36 — kit no marketplace: 30 chaveiros em kits de 5 pagam 6 taxas fixas, não 30
  {
    const cfg = { ...DEFAULT_CONFIG, percImpostos:0, percOperacional:0, percMargem:0.30 };
    const canaisCat = [{ id:'shopee', nome:'Shopee', faixas: FAIXAS_SHOPEE_2026 }];
    const base = { quantidade:30, maoObraValor:27, canalVendaId:'shopee', categoriaVenda:'ecommerce' };
    const r1 = calcPedidoCore(pedidoTeste(base), cfg, null, null, [], canaisCat);
    const r5 = calcPedidoCore(pedidoTeste({ ...base, pecasPorAnuncio:5 }), cfg, null, null, [], canaisCat);
    push('Teste 36 — Kit de 5 no marketplace: 6 taxas fixas (R$27) em vez de 30 (R$135) e preço por peça bem menor',
      Math.abs(r5.final.taxaFixaV - 27) < 0.01 && Math.abs(r1.final.taxaFixaV - 135) < 0.01 && r5.final.preco < r1.final.preco,
      `sem kit: taxa fixa R$${r1.final.taxaFixaV.toFixed(2)}, total R$${r1.final.preco.toFixed(2)} · kit de 5: taxa fixa R$${r5.final.taxaFixaV.toFixed(2)}, total R$${r5.final.preco.toFixed(2)}`);
  }

  // Teste 36b — marketplace com margem própria (25%, piso 20%); vendas diretas seguem com 40%/30%
  {
    const cfg = { ...DEFAULT_CONFIG, percImpostos:0.06, percOperacional:0.07, percMargem:0.40, percMargemMinima:0.30,
      percMargemMarketplace:0.25, percMargemMinimaMarketplace:0.20, percFalha:0, atacadoQtdMin:0 };
    const canaisCat = [{ id:'shopee', nome:'Shopee', faixas: FAIXAS_SHOPEE_2026 }];
    const base = { quantidade:4, pecasPorAnuncio:4, maoObraValor:32.87, canalVendaId:'shopee' };
    const re = calcPedidoCore(pedidoTeste({ ...base, categoriaVenda:'ecommerce' }), cfg, null, null, [], canaisCat);
    const rs = calcPedidoCore(pedidoTeste({ ...base, categoriaVenda:'social' }), cfg, null, null, [], canaisCat);
    const me = re.final.margemReal, ms = rs.final.margemReal;
    const pisoE = re.breakdown(re.precoMinimo).margemReal, pisoS = rs.breakdown(rs.precoMinimo).margemReal;
    push('Teste 36b — Kit de 4 na Shopee com margem de marketplace 25% (piso 20%); redes sociais seguem em 40% (piso 30%)',
      me > 0.23 && me < 0.27 && ms > 0.38 && Math.abs(pisoE - 0.20) < 1e-6 && Math.abs(pisoS - 0.30) < 1e-6,
      `kit ${fmtR(re.final.preco)} (margem ${fmtP(me)}, lucro ${fmtR(re.final.lucro)}) · redes ${fmtR(rs.final.preco)} (margem ${fmtP(ms)}, lucro ${fmtR(rs.final.lucro)})`);
  }

  // Teste 36c — venda mínima mostra também o mínimo do marketplace (−descMinima, nunca abaixo do piso) e kit nas redes
  {
    const cfg = { ...DEFAULT_CONFIG, percImpostos:0.06, percOperacional:0.07, percMargem:0.40, percMargemMinima:0.30,
      percMargemMarketplace:0.25, percMargemMinimaMarketplace:0.20, percFalha:0, atacadoQtdMin:0, descMinima:0.03 };
    const canaisCat = [{ id:'shopee', nome:'Shopee', faixas: FAIXAS_SHOPEE_2026 }];
    const r = calcPedidoCore(pedidoTeste({ quantidade:4, pecasPorAnuncio:4, pecasPorKitSocial:4, maoObraValor:32.87, canalVendaId:'shopee', categoriaVenda:'social' }), cfg, null, null, [], canaisCat);
    const m = r.categorias.minima, e = m.ecom;
    const margemE = r.categorias.ecommerce.pricing.breakdown(e.precoAnuncio).margemReal;
    push('Teste 36c — Venda mínima: marketplace abaixo do preço normal e acima do piso; kit de 4 nas redes',
      e.precoAnuncio < r.categorias.ecommerce.precoAnuncio && margemE >= 0.20 - 1e-9 && m.precoKit > 0 && m.precoKit <= r.categorias.social.precoKit
        && Math.abs(r.final.preco - r.categorias.social.preco) < 1e-9,
      `marketplace mínimo ${fmtR(e.precoAnuncio)} (margem ${fmtP(margemE)}) · kit redes ${fmtR(r.categorias.social.precoKit)}, mínimo ${fmtR(m.precoKit)}`);
  }

  // Teste 36d — kit nas redes: total arredondado para baixo (vitrine), nunca abaixo do piso nem acima das avulsas
  {
    const cfg = { ...DEFAULT_CONFIG, percImpostos:0.06, percOperacional:0.07, percMargem:0.40, percMargemMinima:0.30, descMinima:0.03, atacadoQtdMin:0 };
    const vitrine = v => { const c = Math.round(v*100); return v < 30 ? c % 100 === 90 : c % 500 === 490; };
    const falhas = [];
    [3, 5.5, 8.2, 12, 20, 33].forEach(custo => [2,3,4,5,6,10].forEach(kit => {
      const r = calcPedidoCore(pedidoTeste({ quantidade:kit, pecasPorKitSocial:kit, maoObraValor:custo*kit, categoriaVenda:'social' }), cfg, null, null);
      ['social','minima'].forEach(id => {
        const c = r.categorias[id], pisoKit = r.categorias.social.pricing.precoMinimo;
        const avulso = c.unit * kit, podeDescer = vitrineAbaixo(avulso) + 1e-9 >= pisoKit;
        if (!vitrine(c.precoKit) || c.precoKit < pisoKit - 1e-9 || (podeDescer && c.precoKit > avulso + 1e-9)) falhas.push(`${id} custo ${custo} kit ${kit}: ${c.precoKit}`);
      });
    }));
    push('Teste 36d — Kit nas redes: sempre vitrine, para baixo, acima do piso e não mais caro que as avulsas quando o piso deixa', !falhas.length, falhas.slice(0,3).join(' · ') || '72 kits conferidos');
  }

  // Teste 37 — atacado automático nas vendas diretas a partir da quantidade mínima
  {
    const cfg = { ...DEFAULT_CONFIG, atacadoQtdMin:20, descAtacado:0.10 };
    const r19 = calcPedidoCore(pedidoTeste({ quantidade:19, maoObraValor:190, categoriaVenda:'social' }), cfg, null, null);
    const r20 = calcPedidoCore(pedidoTeste({ quantidade:20, maoObraValor:200, categoriaVenda:'social' }), cfg, null, null);
    push('Teste 37 — Atacado: 20 peças ganham −10% por peça em redes sociais; 19 peças não',
      !r19.atacadoAtivo && r20.atacadoAtivo && r20.precoUnitarioFinal < r19.precoUnitarioFinal,
      `19 peças: ${fmtR(r19.precoUnitarioFinal)}/peça · 20 peças: ${fmtR(r20.precoUnitarioFinal)}/peça`);
  }

  // Teste 38 — textos com aspas e "<" não quebram a página
  {
    const t = esc(`Filamento 1,75" <Azul> & 'Verde'`);
    push('Teste 38 — Nomes com aspas, < e & são escapados antes de ir para a tela',
      !/[<>"']/.test(t) && t.includes('&quot;') && t.includes('&lt;'), t);
  }

  // Teste 39 — preço travado: mudar o custo não altera o valor combinado
  {
    const cfg = { ...DEFAULT_CONFIG };
    const mat = { pesoRolo:1000, precoRolo:100 };
    const base = { quantidade:1, materialId:'m', peso:200, tempoImpressao:2, categoriaVenda:'social' };
    const r0 = calcPedidoCore(pedidoTeste(base), cfg, mat, null);
    const travado = pedidoTeste({ ...base, precoTravado:{ total:r0.final.preco, precoBase:r0.precoBase, categoria:'social', data:'2026-12-12' } });
    const matCaro = { pesoRolo:1000, precoRolo:200 };
    const r1 = calcPedidoCore(travado, cfg, matCaro, null);
    push('Teste 39 — Preço travado: filamento dobra de preço e o total do pedido aprovado continua o mesmo (o lucro mostra o impacto)',
      Math.abs(r1.final.preco - r0.final.preco) < 1e-9 && r1.final.lucro < r0.final.lucro && r1.precoAtualSemTrava > r0.final.preco,
      `travado ${fmtR(r1.final.preco)} · com custo novo sairia ${fmtR(r1.precoAtualSemTrava)} · lucro ${fmtR(r0.final.lucro)} → ${fmtR(r1.final.lucro)}`);
  }

  // Teste 40 — frete de envio: soma no total do cliente, não no lucro; não vale no marketplace
  {
    const cfg = { ...DEFAULT_CONFIG };
    const canaisCat = [{ id:'shopee', nome:'Shopee', faixas: FAIXAS_SHOPEE_2026 }];
    const base = { quantidade:1, maoObraValor:30, canalVendaId:'shopee', freteCliente:18.5 };
    const rS = calcPedidoCore(pedidoTeste({ ...base, categoriaVenda:'social' }), cfg, null, null, [], canaisCat);
    const rS0 = calcPedidoCore(pedidoTeste({ ...base, categoriaVenda:'social', freteCliente:0 }), cfg, null, null, [], canaisCat);
    const rE = calcPedidoCore(pedidoTeste({ ...base, categoriaVenda:'ecommerce' }), cfg, null, null, [], canaisCat);
    push('Teste 40 — Frete de R$18,50: soma no total das vendas diretas, não muda o lucro e não entra no marketplace',
      Math.abs(rS.totalCliente - (rS.final.preco + 18.5)) < 1e-9 && Math.abs(rS.final.lucro - rS0.final.lucro) < 1e-9 && rE.freteCliente === 0,
      `redes sociais: ${fmtR(rS.final.preco)} + frete = ${fmtR(rS.totalCliente)} · marketplace: frete ${fmtR(rE.freteCliente)}`);
  }

  return out;
}


export { arredondar90, vitrineAcima, vitrineAbaixo, codigoPedido, DEFAULT_CONFIG, FAIXAS_SHOPEE_2026, faixasMercadoLivre, SEM_TAXA, precoGrama, custoHoraImpressora, faixasDoCanal, computePricing, calcularProducaoLote, calcPedidoCore, somaPercentuais, maiorComissaoCanal, cfgMarketplace, descreverFaixa, fmtR, fmtP, esc, runSelfTests };

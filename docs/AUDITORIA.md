# Etapa 1 — Auditoria do projeto original

Origem: `028labs3d/028labs3d.github.io` @ `14f8706` (somente leitura, nada foi alterado lá).

## O que existe
- **Um único `index.html` (3.007 linhas, 223 KB)**: CSS + HTML + JS inline, sem build, sem dependências externas.
- Dados no `localStorage` com sincronização opcional num `data.json` de um repositório GitHub via **token pessoal digitado no navegador** (ferramenta de uso próprio, de um único usuário).
- Abas: novo orçamento, histórico de pedidos (status, preço travado), materiais (com registro de compras), impressoras, extras (embalagens/adicionais), canais de venda (faixas de comissão), configurações, GitHub, testes internos.
- **46 autotestes internos** (`runSelfTests`) cobrindo o motor.

## Motor de cálculo (linhas 855–1263) — puro, sem DOM
Fluxo: `DADOS → CUSTOS DIRETOS → RISCO → INDIRETOS → CUSTO TOTAL → PREÇO MÍNIMO → PREÇO RECOMENDADO → DESCONTOS → MARGENS`

| Componente | Fórmula |
|---|---|
| Material | Σ peso(g) × preço do rolo ÷ peso do rolo; + `percPerdas` (5%) |
| Energia | potência(W)/1000 × horas × R$/kWh |
| Depreciação | horas × valor da impressora ÷ vida útil(h) |
| Manutenção | horas × manutenção mensal ÷ horas/mês |
| Mão de obra | valor fixo por pedido |
| Risco de falha | `percFalha` (3%) × (material + energia + máquina + mão de obra) |
| Extras | por unidade × qtd, ou fixo por pedido |
| Indiretos | horas × R$/h |
| **Preço** | (custo + qtd × taxa fixa do canal) ÷ (1 − impostos − operação − comissão − margem), testando cada faixa de comissão |
| Piso | mesma fórmula com a margem mínima |
| Vitrine | arredonda para ,90 (< R$30) ou 4,90/9,90; desce até 2% se não romper o piso |

Três preços por pedido: **redes sociais**, **mínimo** (−3%) e **marketplace** (margem própria, comissão/taxa fixa por anúncio, kits). Extras do motor: produção em fornadas/lote, atacado automático, acréscimo de mercado, frete, desconto, preço travado.

## Riscos de migração identificados
1. **Lógica de UI e motor no mesmo arquivo** → resolvido extraindo as linhas exatas (`scripts/extract-engine.sh`) sem editar; os 46 autotestes passam no Node.
2. **Token do GitHub no navegador** e dados num JSON público/privado → descartado; substituído por Supabase Auth + RLS.
3. **Valores padrão calibrados para a operação da 028Labs** (A1, R$0,66/h de indiretos, Nova Venécia) → mantidos como ponto de partida editável por usuário.
4. **Taxas de marketplace datadas (2026)** → avisadas na interface e nos termos.
5. Nenhum segredo, token ou dado pessoal encontrado no código para copiar.

## Decisões
- Reaproveitar o motor **intacto**; nova interface só para os recursos do MVP.
- Recursos do original que o motor suporta mas a nova interface ainda não expõe: fornadas/lote, kits, preço travado, status de pedido, PDF/WhatsApp, registro de compras de filamento, faixas de comissão editáveis.

# Auditoria matemática (dez/2026)

Desvios do motor original ficam marcados com `MAKER` em `public/engine.js`. Rodar `scripts/extract-engine.sh` de novo apaga esses desvios.

## Fórmulas

- **Custo de produção** = filamento + perdas + energia + depreciação + manutenção + mão de obra do pedido + reserva de falhas + embalagens/adicionais + custos indiretos (R$/h × horas).
- **Preço** (por faixa de taxa do canal): `P = (custo + frete fixo do vendedor + anúncios × taxaFixa) / (1 − impostos − operação − comissão − taxaPct − margem)`. Faixas com denominador ≤ 0 são puladas. Se nenhuma faixa fecha a conta na margem mínima, `pisoValido = false`: a interface avisa e bloqueia o salvamento (o preço 0 nunca vira recomendação).
- **Tarifas por anúncio** = `comissão × preço + anúncios × taxaFixa + taxaPct × preço`.
- **Lucro** = preço − impostos − operação − comissão − tarifas − frete do vendedor − custo de produção. O frete pago pelo cliente aparece só no "total cobrado do cliente". Ele não entra no lucro.
- **Kits**: `anúncios = teto(quantidade ÷ peças por anúncio)`. Quando sobram peças (`kitIncompleto`), a venda em marketplace mostra o aviso e não salva, e a quantidade nunca é alterada. A sobra pode virar outro orçamento.
- **Arredondamento**: vitrine ,90/,4,90, nunca abaixo do piso. No marketplace, depois do arredondamento, o preço sobe de vitrine enquanto a margem real ficar abaixo da mínima. Isso pode acontecer quando o arredondamento cai numa faixa mais cara: na Shopee, R$84,90 em vez de R$79,90 derrubava a margem para 19,9% com mínima de 25%.

## Mão de obra × operação × indiretos

| Parâmetro | O que cobre | Base |
|---|---|---|
| Operação (`percOperacional`) | rotina de todo pedido: fatiar, tirar da mesa, embalar, atender | % do preço |
| Mão de obra (`maoObraValor`, no orçamento) | trabalho específico do pedido: pintura, montagem, modelagem | R$ por pedido |
| Custos indiretos (`custosIndiretosHora`) | internet, software, aluguel | R$ por hora de impressão |
| Máquina | energia, depreciação, manutenção da impressora | por hora de impressão |

`maoObraPadrao` (Custos e margens) só preenche o campo Mão de obra dos novos orçamentos; o valor usado no cálculo é sempre o do orçamento.

## Canais (padrões para quem ainda não salvou os próprios canais)

Valores de **referência**. Vêm de fontes secundárias, porque os sites oficiais não abriram neste ambiente. Variam por categoria, logística e data. Todos são editáveis em *Custos e margens → Canais de venda*. Canais já salvos não são sobrescritos.

| Canal | Faixas (a partir do preço do anúncio) |
|---|---|
| Mercado Livre Clássico 12% / Premium 17% | até R$12,50: tarifa de 50% do preço · R$12,50: R$6,25 · R$29: R$6,50 · R$50: R$6,75 · R$79: sem tarifa fixa (frete grátis por conta do vendedor) |
| Shopee | até R$9: 20% + 50% do preço · R$9: 20% + R$4,50 · R$80: 14% + R$16 · R$100: 14% + R$20 · R$200–R$499,99: 14% + R$26 · acima de R$500: **não confirmado**, segue a última faixa |
| Shopee, perfil CPF com mais de 450 pedidos em 90 dias | + R$3 por item vendido (anúncio), em todas as faixas. CNPJ e CPF abaixo do limite não pagam. |

**Envio pago pelo vendedor**: o valor vem do padrão do canal ou do orçamento, e a unidade é escolhida no canal.
- *Por anúncio*: soma à tarifa de cada anúncio, a partir do "a partir de".
- *Por pedido*: uma vez.
- *Por peça*: × quantidade.

Os dois últimos entram como custo fixo do marketplace.

## Validações

- Ao salvar *Custos e margens*, cada caso é validado separadamente. Vendas diretas e marketplace precisam ter soma de impostos + operação + (maior comissão) + margem abaixo de 100% e margem mínima entre zero e a margem desejada.
- Faixas: o canal é recusado se comissão + tarifa % ≥ 95% em todas as faixas.
- No orçamento, a soma é conferida com a margem da categoria escolhida (antes o marketplace usava a margem das vendas diretas).

## Limitações

- Diferenças por categoria, peso e medidas não são calculadas. O maker ajusta a comissão do canal e informa o frete no orçamento.
- Regras de frete grátis do ML mudam conforme reputação e tipo de envio (Full/Flex). O motor só aplica o limiar "a partir de" no modo *por anúncio*.
- Orçamentos antigos não são alterados no banco. Ao abrir um orçamento de marketplace salvo com kit incompleto, ele é recalculado com anúncios inteiros (exceto se o preço estiver travado) e só pode ser salvo de novo com uma quantidade que feche os kits.

## Testes (executados em 19/12/2026)

- `npm test`: 11 testes. Os autotestes originais passam. Os novos cobrem: kits 3 e 5 × quantidades 1, 4, 5, 6, 9, 10, 11; tarifa % do preço; margem depois do arredondamento (com os casos reais 28,23/31,03); frete fixo; piso inválido; custos zerados e extremos; transições de faixa da Shopee. Testes de mutação confirmam que eles pegam: anúncio fracionado, falta de conferência da margem, tarifa % ignorada.
- `tests/e2e/smoke.mjs` (tema claro e escuro): kit incompleto bloqueia, margem mínima > desejada bloqueada, perfil CPF salvo e aplicado, envio por pedido separado.
- `npm run test:db`: passa. Nenhuma migração foi necessária (as configurações ficam em `user_settings.config`, jsonb).

# Apoio ao negócio (dez/2026)

`public/negocio.js` é puro e testado em `tests/negocio.test.mjs`.

- **Configuração rápida** (`#/assistente`): 5 perguntas (energia, impressora, custos fixos, formalização, objetivo) e uma revisão que só mostra o que muda.
  - Energia = conta ÷ kWh. Sem resposta, usa a sugestão de R$ 0,95, média aproximada.
  - Horas/mês = horas por semana × 4,33.
  - Custos indiretos/h = (custos fixos + DAS do MEI, cerca de R$ 82) ÷ horas/mês.
  - Impostos: 0% para pessoa física e MEI. No Simples, 6% é uma estimativa conservadora, a ser confirmada com o contador.
  - Margens por objetivo:

    | Objetivo | Diretas (desejada/mínima) | Marketplace (desejada/mínima) |
    |---|---|---|
    | Hobby | 30/20 | 20/15 |
    | Renda extra | 40/30 | 25/20 |
    | Negócio | 45/35 | 30/22 |

  - Perfis de impressora (valor, W, vida útil e manutenção): Entrada 2.000/100/5.000/30, Intermediária 4.500/150/8.000/50, Profissional 9.000/250/10.000/90.
  - Antes de salvar, passa pelas mesmas validações do formulário. São todos valores de partida, editáveis.
- **Markup ao vivo** nas margens: `1 ÷ (1 − impostos − operação − comissão − margem)`, sem arredondamento nem tarifa fixa.
- **Painel do negócio** (Visão geral). Conta como venda o orçamento Aprovado, Em produção, Finalizado ou Entregue. Mostra:
  - Faturamento, lucro, margem real e ticket médio.
  - Conversão: vendas ÷ (vendas + cancelados).
  - Valor em aberto e faturamento dos últimos 6 meses.
  - Vendas por tipo e os 5 produtos com mais lucro.
  - Dicas: margem abaixo da mínima, marketplace com margem bem menor que as vendas diretas, orçamentos parados há mais de 7 dias, conversão abaixo de 30%, produto campeão.
  - Limites: só considera os orçamentos carregados (até 1.000) e a data é a do orçamento, não a da entrega.

# Verificador, TikTok Shop e resumo do preço (dez/2026)

- **TikTok Shop** (canal padrão, referência a conferir na central do vendedor). Abaixo de R$50: 10% + R$4. A partir de R$50: 6% + R$6. As faixas já somam 6% do Programa de Frete (SFP); o teto de R$50 do SFP vira a faixa de R$833,34 (6% + R$56). Quem já tinha canais salvos ganha o TikTok uma vez (`tiktokAdicionado`).
- **Ads e afiliado por canal** (`percExtra`): somado à comissão de todas as faixas no motor; no resumo aparece separado.
- **Verificador**: todos os marketplaces com o mesmo produto, quantidade e preço por anúncio (sugerido ou testado). Mostra faixa aplicada, comissão, tarifa, envio, total de taxas, lucro e margem. O preço testado é só simulação e não vai para o orçamento.
- **Degrau** (`degrau()` em `negocio.js`): para cada faixa abaixo do preço testado, compara o lucro a R$0,01 abaixo do início dela; avisa quando é maior (ex.: Shopee R$79,99 × R$84,90).
- **Venda direta num cartão**: preço cheio ou de negociação por um seletor. As categorias salvas continuam `social` e `minima`.
- **Resumo do preço**: preço de vitrine em destaque, preço calculado (antes do ,90) abaixo, custo × lucro, cada taxa, total de taxas, valor líquido.
- **Para decidir**: margem × meta, lucro por hora de máquina, equilíbrio (lucro zero, busca binária sobre o mesmo cálculo), piso, quanto cada R$1 de desconto tira do lucro (1 − impostos − operação − comissão − tarifa %).

# Vendas lançadas e estoque (dez/2026)

- **Botão Vender** no Histórico: cada venda de um orçamento ou lote é lançada separadamente, com data, peças, valor recebido, canal, cliente e outros custos. As vendas ficam em `input.vendas` do próprio orçamento, então não precisa de migração. O limite é de 100 vendas por lote, por causa do jsonb de 32 KB.
- **Status "Em estoque"**: para um lote produzido para a própria loja. As peças ainda não vendidas aparecem no Painel como estoque, com o custo parado.
- **Lucro estimado de cada venda**: valor × (1 − impostos − operação − comissão − tarifa % − ads) − tarifa fixa × peças − custo de produção das peças − outros custos. As taxas são as do canal no preço por peça e ficam gravadas no lançamento; mudar as taxas depois não reescreve vendas antigas.
- **Painel**: uma venda lançada conta na data dela. Um orçamento aprovado sem vendas lançadas continua contando como uma venda do pedido inteiro, como antes. Assim nada é contado duas vezes.
- Lançar a primeira venda de um orçamento em aberto o aprova e trava o preço. A quantidade não pode ficar menor que o total já vendido.

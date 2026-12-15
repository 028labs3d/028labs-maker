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

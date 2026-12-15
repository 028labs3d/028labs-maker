# Pendências de UX — 028Labs Maker

Levantamento de dez/2026: comparação tela a tela do app original (`028labs3d.github.io`, `index.html`) com o Maker publicado.
**Nada aqui foi executado ainda.** Prioridade: **P1** = atrapalha o beta · **P2** = importante · **P3** = depois.
Esforço: **P** pequeno (< 1h) · **M** médio · **G** grande.

O motor de cálculo já suporta tudo do original. As pendências abaixo são só de **interface**.

## A. Identidade visual (combinado para depois)
| # | Item | Notas |
|---|---|---|
| A1 ✅ | Aplicar a logo oficial | Arquivo em `docs/brand/logo-028labs.svg` (traço preto, 1024×1024). Precisa de: versão **branca** para o topo/menu azul-marinho, recorte do símbolo para o favicon, `viewBox` recortado (há muita margem). Substitui o quadrado "028" do topo, menu, auth e favicon. |
| A2 ✅ | Revisar paleta e contraste | Ajustar as cores para uma UX mais apropriada (hierarquia dos 3 preços, destaque do preço escolhido, estados de alerta). Conferir contraste AA. |
| A3 ✅ | Tema escuro | Botão "Tema claro/escuro" no topo, no menu e em Conta; a escolha fica no navegador. Sem escolha, segue o sistema. O PDF sai sempre claro. |
| A4 ✅ | Cores dos cartões de preço como no original | Redes sociais rosa, preço mínimo verde-azulado, marketplace na cor do canal (Mercado Livre amarelo com texto azul, demais laranja). A cor de cada canal pode ser trocada em Custos e margens → Editar. |
| A5 ✅ | Seletor de marketplace dentro do cartão de preço | Como no original: o cartão do marketplace tem um menu para alternar entre Shopee, Mercado Livre e canais próprios. |

## B. Fluxos do original que não foram trazidos
| # | Fluxo | Original | Maker hoje | Prio | Esf. |
|---|---|---|---|---|---|
| B1 ✅ | **Orçamento como pedido**: cliente, data, código do pedido (6 letras), observações | ✓ | Só "nome da peça" | P1 | M |
| B2 ✅ | **Status do pedido** (Orçamento → Aprovado → Em produção → Finalizado → Entregue / Cancelado) | ✓ | — | P1 | M |
| B3 ✅ | **Preço travado** ao aprovar + "Destravar e recalcular" | ✓ | Reabrir sempre recalcula com custos atuais | P1 | M |
| B4 ✅ | **Enviar ao cliente**: copiar texto para WhatsApp e gerar PDF (com observações, layout de impressão) | ✓ | — | P1 | M |
| B5 ✅ | **Trava do piso**: bloquear salvar abaixo do piso (opção `impedirPrecoAbaixoMinimo`) + lista de erros ao salvar | ✓ | Só alerta; salva mesmo abaixo do piso e sem tempo/impressora | P1 | P |
| B6 ✅ | **Rascunho autosalvo** (não perde o orçamento ao recarregar/fechar) | ✓ localStorage | Perde ao recarregar | P1 | P |
| B7 ✅ | **Histórico**: busca (cliente, produto, código), filtro por status, ordenação, **duplicar** | ✓ | Lista simples | P1 | M |
| B8 ✅ | "Como o preço foi calculado": impostos, operação, comissão, taxa fixa, lucro por preço | ✓ (`<details>`) | Só custos; composição do preço ausente | P2 | P |
| B9 ✅ | **Barra fixa no celular** com preço por peça + Salvar | ✓ | Resultado fica no fim da página no celular | P2 | P |
| B10 ✅ | Tempo em **dias / horas / minutos** (impressões > 24h) | ✓ | Só horas + minutos (funciona, menos prático) | P2 | P |
| B11 ✅ | **Produção em fornadas** (capacidade, sob demanda × rateio, completar fornada) | ✓ | — | P2 | G |
| B12 ✅ | **Kits**: peças por anúncio (marketplace) e kit nas redes sociais | ✓ | — | P2 | M |
| B13 ✅ | Escolha de filamento por **tipo × cor** e lembrar o último usado | ✓ | Select simples | P2 | P |
| B14 ✅ | Editor de **faixas de comissão** por canal (de R$, %, taxa fixa) | ✓ | Só canal de faixa única; padrão não editável | P2 | M |
| B15 ✅ | Tabelas viram **cartões no celular** | ✓ | Tabelas com rolagem lateral | P2 | P |
| B16 ✅ | Textos de ajuda das Configurações (vitrine ,90, margem × piso, reserva de falhas) e aviso de soma ≥ 100% na própria tela | ✓ | Dicas curtas; aviso só na calculadora | P2 | P |
| B17 ✅ | Seções recolhíveis no orçamento (extras, cliente/frete/desconto) | ✓ | Tudo aberto | P3 | P |
| B18 ✅ | Filamentos: **registro de compras** (fornecedor, data, histórico de preços) | ✓ | Só preço atual | P3 | M |
| B19 ✅ | Impressoras: impressora de referência editável e impressora padrão dos novos orçamentos (campo "modelo" separado não foi criado: o nome já cobre) | ✓ | Padrão fixo (Bambu Lab A1) | P3 | P |
| B20 ✅ | Backup: exportar/importar JSON | ✓ | Dados no banco; CSV só do histórico (Pro) | P3 | P |

## C. Lacunas novas do SaaS (não existiam no original)
| # | Item | Prio | Esf. |
|---|---|---|---|
| C1 ✅ | **Primeiro uso vazio**: conta nova não tem filamento nem impressora (o original vinha com exemplos — `seedExample`). Criar exemplos editáveis no cadastro ou botão "começar com exemplos". | P1 | P |
| C2 ✅ | Auth: **reenviar e-mail de confirmação**, mostrar/ocultar senha, estado "carregando" nos botões, preencher convite pela URL (`/auth?modo=cadastro&convite=CODIGO`) | P1 | P |
| C3 ✅ | Admin: botão **copiar link de convite** pronto (usa C2) | P2 | P |
| C4 ✅ | Aviso de **alterações não salvas** ao sair da calculadora | P2 | P |
| C5 ✅ | Limite do plano atingido: mensagem com caminho claro (ex.: "liberar Pro no beta" → feedback) | P2 | P |
| C6 ✅ | Sessão expirada / sem internet: aviso fixo e nova tentativa, em vez de só toast | P2 | P |
| C7 ✅ | Página 404 própria e estados de carregamento nas telas | P3 | P |
| C8 ✅ | Feedback: confirmação com histórico do que a pessoa já enviou | P3 | P |

## Ordem sugerida
1. ~~**Pacote P1 rápido** (P): B5, B6, C1, C2~~ ✅ feito em dez/2026.
2. ✅ **Pacote "pedido"**: B1, B2, B3, B4, B7. Feito sem migração: cliente, data, status, observações e preço travado ficam no `input` (jsonb) do cálculo. Quando houver relatórios por status no banco, promover `status` a coluna (migração `002`).
3. **Identidade visual** (A1–A3) junto com B8, B9, B15, B16, B17 (todos de layout).
4. Recursos avançados: B11, B12, B13, B14, depois P3.

# Auditoria de segurança — 028Labs Maker

Data: 16/12/2026. Revisão manual de todo o repositório (banco, frontend, cabeçalhos, autenticação, backup), sem agentes automáticos. Cada achado foi confirmado com teste local; nada foi testado contra o Supabase ou o site de produção.

Atacantes considerados: visitante anônimo, maker logado (inclusive Free tentando virar Pro) e alguém que entrega um arquivo de backup forjado a uma vítima.

## Achados e correções

| # | Achado | Gravidade | Situação |
|---|---|---|---|
| 1 | **Limites do plano furáveis com gravações simultâneas.** A checagem conta os registros e depois insere; duas gravações ao mesmo tempo contam o mesmo total. Teste local: usuário Free com limite de 3 materiais ficou com 4. O mesmo vale para orçamentos (10) e feedback (10/dia). | Baixa (fura uma regra comercial, não expõe dados) | Corrigido em `supabase/migrations/002_seguranca.sql` (trava por usuário). **Precisa rodar no Supabase.** Teste: `ok 12` em `npm run test:db`. |
| 2 | **Injeção de HTML por dados forjados.** Números do orçamento (quantidade, dias, peso…), parâmetros de custo e compras de filamento iam para o HTML sem escape. Caminho real: a vítima importa um backup preparado por outra pessoa. A CSP bloqueou a execução de script no teste (`script executou: false`), então o efeito fica em conteúdo falso na tela (links ou textos), sem roubo de sessão. | Baixa | Corrigido no site: os dados são convertidos para número e texto ao carregar (`normalizeDraft`, `cfg`, `listaCompras`). Teste de interface "segurança: números forjados…". |
| 3 | **`is_pro(uuid)` respondia sobre qualquer usuário** para quem estivesse logado (só com o id, que não aparece em lugar nenhum). | Informativa | Permissão revogada na `002`. Teste: `ok 13`. |

## O que foi verificado e está correto

- **RLS em todas as tabelas**; cada maker só lê e altera os próprios registros; `user_id` imutável; convites e configuração global inacessíveis pela API.
- **Plano, admin e status** não são graváveis pelo usuário (permissão por coluna); funções de admin conferem `is_admin()` no banco; admin não consegue se suspender nem se promover por ali.
- **Cadastro só com convite**, contado dentro do banco e serializado; limite de usuários respeitado.
- **Funções `security definer`** todas com `search_path` fixo; permissões de execução revogadas por padrão e liberadas uma a uma.
- **Frontend:** textos do usuário escapados (`esc`), avisos com `textContent`, telas de admin escapam e-mail, convites e feedback (teste de XSS existente). Redirecionamentos do login vão sempre para endereços fixos.
- **Cabeçalhos:** CSP sem script/estilo inline, `frame-ancestors 'none'`, `form-action 'self'`, imagens só do próprio site, HSTS, nosniff.
- **Segredos:** nenhum no repositório nem no histórico do git. `config.js` tem só a chave publishable (pública por natureza).
- **Backup:** importação aceita só colunas conhecidas, gera ids novos e não aceita `user_id` do arquivo.

## Para o dono conferir no painel (fora do código)

1. **Supabase → Authentication → Providers → Email:** "Confirm email" ligado; senha mínima **8** (o site pede 8, mas só o servidor garante); "Leaked password protection" ligado, se disponível no plano gratuito.
2. **Supabase → Authentication → URL Configuration:** só o endereço do site em Site URL e Redirect URLs.
3. **Supabase → Authentication:** considerar "Secure password change" (pede reautenticação para trocar a senha com sessão aberta).
4. **Tabelas novas no futuro:** o Supabase dá permissões padrão a tabelas e funções novas. Toda migração nova precisa repetir o padrão da `001`: `enable row level security`, políticas e `revoke`/`grant` explícitos.
5. **E-mail do perfil:** se um usuário trocar o e-mail pelo Supabase, o painel de admin continua mostrando o antigo. Não é falha de acesso, só informação desatualizada.

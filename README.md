# 028Labs Maker

Plataforma de precificação e gestão de custos para makers de impressão 3D.

> Precifique suas peças 3D com mais segurança, controle seus custos e saiba quanto realmente ganha em cada venda.

## Como funciona
- **Site estático** (`public/`): HTML + JavaScript puro, sem build e sem framework. Hospedado no Cloudflare Pages.
- **Supabase**: autenticação (e-mail/senha, recuperação de senha) e Postgres. **Toda regra de segurança está no banco**: RLS por usuário, limites de plano, convites, suspensão e funções administrativas (`supabase/migrations/001_init.sql`). O navegador nunca decide plano nem permissão.
- **Motor de cálculo** (`public/engine.js`): extraído sem alterações da calculadora original da 028Labs.

## Estrutura
```
public/                 site publicado
  index.html demo.js    landing com demonstração da calculadora
  auth.html  auth.js    entrar, cadastro com convite, recuperar/criar senha
  app.html   app.js     painel: visão geral, calculadora, histórico, materiais, impressoras,
                        custos e margens, conta e plano, feedback, administração
  engine.js             motor de cálculo (original)
  sb.js config.js       cliente Supabase e configuração pública
  _headers              CSP e cabeçalhos de segurança
supabase/migrations/    esquema, RLS, funções e GRANTs
tests/                  fórmulas (node:test), banco (Postgres real), interface (Playwright)
docs/                   AUDITORIA.md, DEPLOY.md
```

## Planos
| | Free | Pro |
|---|---|---|
| Calculadora completa | ✓ | ✓ |
| Cálculos salvos | 10 | ilimitado* |
| Materiais / impressoras | 3 / 1 | ilimitado* |
| Canais e extras personalizados, CSV | — | ✓ |

\*teto anti-abuso: 5.000 cálculos, 500 materiais/impressoras. Limites aplicados no banco. Beta testers convidados recebem Pro grátis. Campos `plan_period`/`plan_expires_at` já preparam assinaturas mensais/anuais; **não há pagamento** nesta fase.

## Beta e administração
- Cadastro só com convite (`invite_only`) e limite de usuários (`max_users`), configuráveis no painel admin.
- Admin (definido só pelo banco): lista usuários, libera/expira Pro, marca beta, suspende, gera convites, lê feedbacks.

## Testes
```bash
npm test            # fórmulas: 46 autotestes originais + caso de referência conferido à mão
npm run test:db     # Postgres real: isolamento, RLS, planos, convites, admin, suspensão, exclusão
npm run test:e2e    # Playwright: todas as telas, CSP, console, desktop e celular (API simulada)
```

Publicação: veja [docs/DEPLOY.md](docs/DEPLOY.md).

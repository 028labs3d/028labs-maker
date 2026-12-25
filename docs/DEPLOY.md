# Publicação (Supabase + Cloudflare Pages) — tudo em planos gratuitos

Nenhum serviço pede cartão. Não use trials que viram cobrança.

## 1. Supabase (banco + autenticação)
1. Crie um projeto em supabase.com (plano Free, região São Paulo).
2. **SQL Editor** → cole e rode `supabase/migrations/001_init.sql` e, depois, `supabase/migrations/002_seguranca.sql` (cada arquivo uma vez, em ordem).
3. Crie o primeiro convite (no SQL Editor):
   `insert into public.invites (code, uses_left, grants_beta, note) values ('ESCOLHA-UM-CODIGO', 1, true, 'dono');`
4. **Authentication → URL Configuration**: *Site URL* = endereço do Pages (ex.: `https://makerlab.028labs.workers.dev`); em *Redirect URLs* adicione `https://SEU-DOMINIO/app.html` e `https://SEU-DOMINIO/auth.html`.
5. **Authentication → Providers → Email**: mantenha *Confirm email* ligado; senha mínima 8.
6. Cadastre-se no site com o convite, confirme o e-mail e vire admin (SQL Editor):
   `update public.profiles set is_admin = true, plan = 'pro' where email = 'SEU-EMAIL';`
7. **Project Settings → API**: copie a *Project URL* e a *anon/publishable key* para `public/config.js`. **Nunca** use a `service_role` key no site.

## 2. Cloudflare Pages (hospedagem)
1. Workers & Pages → *Create* → importar o repositório `028labs-maker` (worker `makerlab`) (o `wrangler.jsonc` publica só `public/`).
2. Build command: *(vazio)* · Deploy command: `npx wrangler deploy` (padrão). No fluxo antigo de Pages: output directory `public`.
3. HTTPS e os cabeçalhos de segurança (`public/_headers`: CSP, HSTS, anti-iframe) são aplicados automaticamente.

## 3. Opcional
- **Cloudflare Turnstile**: o cadastro já exige convite e o Supabase limita tentativas de login. Se aparecer abuso, ligue *Authentication → Attack Protection → CAPTCHA (Turnstile)* no Supabase e adicione o widget no `auth.html` (precisa liberar `challenges.cloudflare.com` na CSP).
- **E-mail**: o SMTP embutido do Supabase tem limite baixo de envios por hora (serve para o beta). Para crescer, configure SMTP próprio (ex.: Resend/Brevo, que têm planos gratuitos).

## Limites dos planos gratuitos (consultados em dez/2026 — confira antes de lançar)
| Serviço | Limite Free | Ponto de atenção / migração |
|---|---|---|
| Supabase | 500 MB de banco, 50 mil usuários ativos/mês, 5 GB de tráfego, 2 projetos | **Projeto pausa após 7 dias sem uso** — no beta, entre ao menos 1×/semana ou suba para o Pro (US$ 25/mês) antes de ter usuários reais. **Sem backups** no Free: exporte o banco periodicamente. |
| Supabase (projetos novos após 30/05/2026) | GRANTs explícitos obrigatórios para a API | Já incluídos na migração. |
| Cloudflare Pages | 500 builds/mês, banda ilimitada, 20 mil arquivos | Sem risco para este site estático. |

Estimativa: cada cálculo salvo ocupa ~1–3 KB → 500 MB comportam centenas de milhares de cálculos.

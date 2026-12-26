# Login com Google

## Como funciona

- Site estático no Cloudflare Workers (arquivos estáticos de `public/`, `wrangler.jsonc`). Não tem Functions nem servidor próprio. O "backend" é o Supabase: Auth, Postgres e RLS.
- O botão "Entrar com Google" (`public/auth.js`) chama `signInWithOAuth` com PKCE (S256) e os escopos `openid email profile`. O retorno vai sempre para `/auth/callback`.
- `public/auth/callback.html` + `callback.js` fazem o seguinte, nesta ordem:
  1. tiram o `code` da URL;
  2. validam o formato do código;
  3. trocam o código pela sessão (`exchangeCodeForSession`), o que só funciona no navegador que guardou o verificador PKCE;
  4. só então redirecionam para o destino pedido, que passa por `destinoSeguro()` (`public/destino.js`): só caminho interno, sem `//`, sem protocolo e sem barra invertida.
- Beta fechado:
  - Quem entra pelo Google sem convite vira `status = 'pending'`. O RLS bloqueia todos os dados e o app mostra só a tela "Falta o convite".
  - O resgate do convite é feito por `resgatar_convite()` no banco, com até 10 erros por hora.
  - Quem informa o convite em "Criar conta com Google" é liberado automaticamente no primeiro acesso: o app resgata o convite guardado na aba. Se o convite falhar, o app mostra a tela do convite.
- E-mail não verificado: um gatilho em `auth.users` e `auth.identities` recusa provedor social com `email_verified` diferente de `true` (erro `EMAIL_NAO_VERIFICADO`, sem o e-mail na mensagem).
- Isolamento:
  - `materials`, `printers`, `calculations` e `user_settings` têm `user_id NOT NULL` com default `auth.uid()`, FK com `ON DELETE CASCADE`, índices por usuário e dono imutável.
  - Policies separadas para SELECT, INSERT, UPDATE e DELETE com `(select auth.uid()) = user_id`.
  - Um id de outro usuário simplesmente não aparece: o PostgREST devolve vazio, sem revelar que o registro existe.

### Por que não `@supabase/ssr` e cookies HttpOnly

Não existe servidor para ler cookies: o site é 100% estático. Pôr um Worker na frente só para isso acrescentaria código, custo de manutenção e superfície de ataque, para proteger contra um risco que o CSP estrito já reduz: só scripts do próprio site, nenhum inline.

A sessão fica no `localStorage`, como no login por e-mail que já existia. Vale migrar para cookies quando houver um Worker com lógica própria, como pagamentos ou webhooks.

## Rodar no Supabase (SQL Editor)

1. Rode `supabase/migrations/003_login_google.sql` inteiro.
   - É idempotente e não apaga dados.
   - Não precisa de backfill: o `user_id` já era obrigatório desde a 001, então não existe registro órfão.
2. Se aparecer o aviso "Sem permissão para gatilho em auth.identities", tudo bem: o Supabase já só vincula identidades por e-mail verificado.
3. Confira com:

```sql
select tablename, policyname, cmd from pg_policies where schemaname = 'public' order by 1, 3;
select tgname from pg_trigger where tgname = 'exigir_email_verificado';
```

## Configuração (uma vez)

### Google Cloud Console

1. APIs e serviços → **Tela de consentimento OAuth**:
   - tipo **Externo**;
   - nome "MakerLab";
   - e-mail de suporte;
   - domínio autorizado `supabase.co` (e o seu, se tiver);
   - links da política de privacidade (`/privacidade.html`) e dos termos (`/termos.html`);
   - escopos apenas `openid`, `.../auth/userinfo.email` e `.../auth/userinfo.profile`.
2. Com só esses escopos básicos, o Google não exige verificação de app sensível.
   - "Publicar app" tira o limite de 100 usuários de teste.
   - Sem publicar, cadastre os beta testers em "Usuários de teste".
3. **Credenciais → Criar ID do cliente OAuth → Aplicativo da Web**:
   - Origens JavaScript autorizadas: `https://makerlab.028labs.workers.dev`
   - URIs de redirecionamento autorizados: `https://auneiwfndudraxmjdbxy.supabase.co/auth/v1/callback`
4. Copie o *Client ID* e o *Client secret*. O secret vai **só** no Supabase, nunca no repositório nem no site.

### Supabase Dashboard

1. Authentication → **Providers → Google**: ative e cole o Client ID e o Client secret.
2. Authentication → **URL Configuration**:
   - **Site URL**: `https://makerlab.028labs.workers.dev`
   - **Redirect URLs** (exatas, sem curinga):
     - `https://makerlab.028labs.workers.dev/auth/callback`
     - `https://makerlab.028labs.workers.dev/app.html`
     - `https://makerlab.028labs.workers.dev/auth.html?modo=nova-senha`
3. Authentication → **Rate Limits**: mantenha os padrões. Eles limitam login, troca de código e envio de e-mails por IP.

### Cloudflare

- Não há variável nova.
- `public/config.js` continua só com a URL e a chave **publicável** (que é pública por natureza).
- A `service_role` nunca entra no site.

## O que os testes cobrem

| Verificação | Onde |
|---|---|
| Anônimo bloqueado nas tabelas e RPCs; app manda para o login com `next` | `tests/db/rls_test.sql` (10), e2e "anônimo" |
| IDOR: ler, alterar ou apagar registro de outro usuário pelo id | `rls_test.sql` (17) e (3, 4) |
| Google sem convite fica pendente e sem acesso; resgate com limite de tentativas | `rls_test.sql` (14, 15), e2e "pendente" |
| `email_verified` falso recusado (cadastro e vínculo) | `rls_test.sql` (16), e2e "e-mail não verificado" |
| Escopos básicos, PKCE S256, `redirect_to` = `/auth/callback` | e2e "Google" |
| Código inválido ou ausente não entra; código válido volta à tela pedida sem `code` na URL | e2e "Google" |
| Open redirect (`//evil.com`, `/\evil`, `https:`, `javascript:` …) | `tests/destino.test.mjs`, e2e |
| `Cache-Control: no-store` em `/auth*`, `/auth/*` e `/app*` | `public/_headers` (conferir após o deploy: `curl -sI …/auth/callback`) |
| Migração 003 roda duas vezes sem erro | `scripts/test-db.sh` (ok 0) |

## Riscos que continuam

- **Sessão no `localStorage`**: um XSS leria o token. A mitigação é CSP sem inline e todo texto passando por `esc()`.
- **Previews do Cloudflare** (`*.workers.dev` de versões): não estão nas Redirect URLs, então o login Google não funciona neles. Isso é intencional, para não liberar curinga. Para testar num preview, adicione a URL exata temporariamente e remova depois.
- **Rate limit** fica no Supabase Auth (por IP) e no banco (planos, feedback, convites). Não há WAF próprio: o plano grátis do Cloudflare tem limites.
- **Tela de consentimento**:
  - em modo "Teste", só usuários cadastrados entram e o token expira em 7 dias;
  - publicada, qualquer conta Google cria um perfil `pending`, que não vê dados nem ocupa vaga do beta.
- **Vínculo automático**: o Supabase junta a conta Google com uma conta de e-mail e senha de mesmo e-mail (verificado). Quem já tinha conta passa a entrar pelos dois métodos.

## White-label da tela de login

Em `public/config.js`, exporte opcionalmente:

```js
export const MARCA = { nome: 'Minha Loja', frase: 'Sua frase curta', cor: '#ff6600', logo: '/marcas/minha-loja.svg' };
```

Regras:
- `logo` precisa ser um arquivo do próprio site, porque o CSP bloqueia imagens de outros domínios.
- `cor` precisa estar no formato `#rrggbb`.
- O texto é aplicado só como texto, nunca como HTML.

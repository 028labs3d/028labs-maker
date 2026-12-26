// Callback do Google (PKCE): valida o código, troca pela sessão e só então redireciona para um caminho interno.
import { configured, clientePkce } from '../sb.js';
import { destinoSeguro } from '../destino.js';

const q = new URLSearchParams(location.search), code = q.get('code') || '';
history.replaceState(null, '', location.pathname); // tira o código da barra (e do histórico) antes de qualquer coisa
const falhar = tipo => location.replace('/auth.html?erro=' + tipo);

(async () => {
  if (!configured) return falhar('google');
  // Erro devolvido pelo Supabase (ex.: gatilho recusou e-mail não verificado). Não registra o texto: pode ter dados da conta.
  if (q.get('error')) return falhar(/EMAIL_NAO_VERIFICADO/.test(q.get('error_description') || '') ? 'email' : 'google');
  if (!/^[\w-]{8,200}$/.test(code)) return falhar('google');
  const { error } = await clientePkce().auth.exchangeCodeForSession(code);
  if (error) return falhar('google');
  const destino = destinoSeguro(sessionStorage.getItem('mk-destino'));
  sessionStorage.removeItem('mk-destino');
  location.replace(destino);
})();

// Cliente Supabase compartilhado + utilidades de interface.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const configured = !SUPABASE_URL.includes('SEU-PROJETO') && !SUPABASE_ANON_KEY.includes('SUA-ANON');
export const sb = configured ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
// Login com Google usa PKCE (o código volta para /auth/callback e só vira sessão neste navegador, com o verificador
// guardado aqui). Cliente separado para não mudar o fluxo dos links de e-mail (confirmação e nova senha).
// Mesma chave de armazenamento: a sessão trocada no callback é a que o app lê.
export const clientePkce = () => window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { flowType: 'pkce', detectSessionInUrl: false } });

export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Traduz erros do Supabase/banco em mensagens que o maker entende (sem expor detalhes internos).
export function msgErro(e) {
  const m = String((e && (e.message || e.error_description)) || e || '');
  const lim = m.match(/LIMITE_PLANO:(\w+):(\d+)/);
  if (lim) {
    const nome = { calculations: 'cálculos salvos', materials: 'materiais', printers: 'impressoras' }[lim[1]] || 'registros';
    return `Seu plano Free permite até ${lim[2]} ${nome}. Exclua algum item ou peça o acesso Pro do beta em Enviar feedback.`;
  }
  const map = [
    ['LIMITE_FEEDBACK', 'Você já enviou muitas mensagens hoje. Tente de novo amanhã.'],
    ['CONVITE_INVALIDO', 'Código de convite inválido ou já utilizado.'],
    ['BETA_LOTADO', 'As vagas do beta estão preenchidas no momento.'],
    ['MUITAS_TENTATIVAS', 'Muitas tentativas com código errado. Espere uma hora e tente de novo.'],
    ['Database error saving new user', 'Não foi possível criar a conta: confira o código de convite.'],
    ['Invalid login credentials', 'E-mail ou senha incorretos.'],
    ['Email not confirmed', 'Confirme seu e-mail pelo link que enviamos antes de entrar.'],
    ['User already registered', 'Já existe uma conta com este e-mail. Tente entrar ou recuperar a senha.'],
    ['Password should be', 'A senha precisa ter pelo menos 8 caracteres.'],
    ['rate limit', 'Muitas tentativas seguidas. Aguarde alguns minutos.'],
    ['NAO_AUTORIZADO', 'Você não tem permissão para esta ação.'],
    ['NAO_PODE_SUSPENDER', 'Você não pode suspender a própria conta.'],
    ['row-level security', 'Ação não permitida para esta conta.'],
    ['check constraint', 'Algum valor está fora do permitido. Confira os campos.'],
    ['Failed to fetch', 'Sem conexão com o servidor. Verifique sua internet.'],
    ['JWT expired', 'Sua sessão expirou. Entre de novo.'],
  ];
  const hit = map.find(([k]) => m.toLowerCase().includes(k.toLowerCase()));
  if (hit) return hit[1];
  console.warn('erro não mapeado:', m.slice(0, 200));
  return 'Algo deu errado. Tente novamente em instantes.';
}

export function toast(text) {
  const el = document.createElement('div');
  el.className = 'toast'; el.setAttribute('role', 'status'); el.textContent = text;
  document.body.appendChild(el); setTimeout(() => el.remove(), 2600);
}

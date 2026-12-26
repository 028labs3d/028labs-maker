import { sb, configured, msgErro, clientePkce } from './sb.js';
import { destinoSeguro } from './destino.js';
import * as CONFIG from './config.js';

// White-label: config.js pode exportar MARCA = { nome, logo, cor, frase }. Valores validados; texto só via textContent.
(m => {
  if (!m || typeof m !== 'object') return;
  const $ = id => document.getElementById(id);
  if (typeof m.nome === 'string' && m.nome.trim()) { $('marca-nome').textContent = m.nome.trim().slice(0, 40); $('marca-logo').alt = m.nome.trim().slice(0, 40); }
  if (typeof m.frase === 'string' && m.frase.trim()) $('marca-frase').textContent = m.frase.trim().slice(0, 140);
  // logo do próprio site (o CSP img-src 'self' bloqueia imagens de outros domínios)
  if (typeof m.logo === 'string' && /^\/(?![\/\\])[\w./-]+$/.test(m.logo)) $('marca-logo').src = m.logo;
  if (typeof m.cor === 'string' && /^#[0-9a-f]{6}$/i.test(m.cor)) $('auth-marca').style.setProperty('--marca', m.cor);
})(CONFIG.MARCA);

const msg = document.getElementById('msg');
const show = (text, kind = 'err') => { msg.innerHTML = ''; const d = document.createElement('div'); d.className = `alert ${kind}`; d.textContent = text; msg.appendChild(d); };
const modos = ['entrar', 'cadastro', 'recuperar', 'nova-senha'];
const params = new URLSearchParams(location.search);
let modo = params.get('modo');
const destino = destinoSeguro(params.get('next')); // para onde voltar depois do login (só caminho interno)
const conviteUrl = (params.get('convite') || '').trim().slice(0, 40); // link de convite: /auth?convite=CODIGO
if (conviteUrl && !modo) modo = 'cadastro';
if (!modos.includes(modo)) modo = 'entrar';
if (/type=recovery/.test(location.hash)) modo = 'nova-senha';

function abrir(m) {
  document.querySelectorAll('form[data-modo]').forEach(f => f.classList.toggle('hidden', f.dataset.modo !== m));
  document.title = { entrar: 'Entrar', cadastro: 'Criar conta', recuperar: 'Recuperar senha', 'nova-senha': 'Nova senha' }[m] + ' — MakerLab';
}
abrir(modo);
if (conviteUrl) document.getElementById('c-convite').value = conviteUrl;
if (params.get('erro') === 'google') show('Não foi possível entrar com o Google. Tente de novo; se continuar, use e-mail e senha.');
if (params.get('erro') === 'email') show('Sua conta Google precisa ter o e-mail verificado para entrar.');
if (params.get('expirou')) show('Sua sessão expirou. Entre de novo: o orçamento em andamento continua guardado.', 'info');

document.addEventListener('click', e => {
  const b = e.target.closest('[data-toggle-senha]'); if (!b) return;
  const input = document.getElementById(b.dataset.toggleSenha), mostrar = input.type === 'password';
  input.type = mostrar ? 'text' : 'password';
  b.textContent = mostrar ? 'Ocultar' : 'Mostrar'; b.setAttribute('aria-label', mostrar ? 'Ocultar senha' : 'Mostrar senha'); b.setAttribute('aria-pressed', String(mostrar));
});

// Reenvio da confirmação: aparece após o cadastro e quando o login acusa e-mail não confirmado.
let emailPendente = '';
const reenviar = document.getElementById('reenviar'), btnReenviar = document.getElementById('btn-reenviar');
function oferecerReenvio(email) { emailPendente = email; reenviar.classList.remove('hidden'); }
btnReenviar.addEventListener('click', async () => {
  btnReenviar.disabled = true;
  const { error } = await sb.auth.resend({ type: 'signup', email: emailPendente, options: { emailRedirectTo: new URL('app.html', location.href).href } });
  if (error) { show(msgErro(error)); btnReenviar.disabled = false; return; }
  show('E-mail reenviado. Confira também a caixa de spam.', 'ok');
  setTimeout(() => { btnReenviar.disabled = false; }, 60000); // evita estourar o limite de envios do Supabase
});

if (!configured) show('Plataforma ainda não configurada (config.js).', 'warn');
else {
  sb.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY') abrir('nova-senha'); });
  if (modo === 'entrar' || modo === 'cadastro') sb.auth.getSession().then(({ data }) => { if (data.session) location.replace(destino); });
}

const validEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

async function enviar(form, fn) {
  const btn = form.querySelector('button[type=submit]'), texto = btn.textContent;
  btn.disabled = true; btn.textContent = 'Aguarde…'; msg.innerHTML = '';
  try { await fn(new FormData(form)); } catch (e) { show(msgErro(e)); } finally { btn.disabled = false; btn.textContent = texto; }
}
const ok = r => { if (r.error) throw r.error; return r.data; };

document.getElementById('f-entrar').addEventListener('submit', e => { e.preventDefault(); enviar(e.target, async fd => {
  const email = String(fd.get('email')).trim(), password = String(fd.get('senha'));
  if (!validEmail(email) || !password) return show('Informe e-mail e senha.');
  const r = await sb.auth.signInWithPassword({ email, password });
  if (r.error && /not confirmed/i.test(r.error.message)) oferecerReenvio(email);
  ok(r);
  location.replace(destino);
}); });

document.getElementById('f-cadastro').addEventListener('submit', e => { e.preventDefault(); enviar(e.target, async fd => {
  const code = String(fd.get('convite')).trim(), email = String(fd.get('email')).trim(), password = String(fd.get('senha'));
  if (!code) return show('Informe o código de convite.');
  if (!validEmail(email)) return show('Informe um e-mail válido.');
  if (password.length < 8) return show('A senha precisa ter pelo menos 8 caracteres.');
  if (!fd.get('aceite')) return show('Você precisa aceitar os termos para continuar.');
  const st = ok(await sb.rpc('check_invite', { code }));
  if (st === 'lotado') return show('As vagas do beta estão preenchidas no momento.');
  if (st !== 'ok') return show('Código de convite inválido ou já utilizado.');
  const data = ok(await sb.auth.signUp({ email, password,
    options: { data: { invite_code: code }, emailRedirectTo: new URL('app.html', location.href).href } }));
  if (data.session) return location.replace('app.html');
  e.target.reset();
  show('Conta criada! Enviamos um link de confirmação para o seu e-mail (veja também o spam).', 'ok');
  oferecerReenvio(email);
}); });

document.getElementById('f-recuperar').addEventListener('submit', e => { e.preventDefault(); enviar(e.target, async fd => {
  const email = String(fd.get('email')).trim();
  if (!validEmail(email)) return show('Informe um e-mail válido.');
  ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: new URL('auth.html?modo=nova-senha', location.href).href }));
  // Mesma resposta exista ou não a conta (não revela quem é cliente).
  show('Se houver uma conta com este e-mail, você receberá o link em instantes.', 'ok');
}); });

document.getElementById('f-nova-senha').addEventListener('submit', e => { e.preventDefault(); enviar(e.target, async fd => {
  const password = String(fd.get('senha'));
  if (password.length < 8) return show('A senha precisa ter pelo menos 8 caracteres.');
  const { data } = await sb.auth.getSession();
  if (!data.session) return show('O link expirou. Peça um novo em "Esqueci minha senha".');
  ok(await sb.auth.updateUser({ password }));
  show('Senha alterada! Redirecionando…', 'ok');
  setTimeout(() => location.replace('app.html'), 1200);
}); });

// Login com Google (escopos básicos). O convite e o destino ficam guardados nesta aba até o callback.
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-google]'); if (!b || !configured) return;
  const cad = document.getElementById('f-cadastro'), code = String(cad.querySelector('[name=convite]').value || '').trim().slice(0, 40);
  if (b.hasAttribute('data-cadastro')) {
    if (!code) return show('Informe o código de convite.');
    if (!cad.querySelector('[name=aceite]').checked) return show('Você precisa aceitar os termos para continuar.');
    const st = ok(await sb.rpc('check_invite', { code }));
    if (st === 'lotado') return show('As vagas do beta estão preenchidas no momento.');
    if (st !== 'ok') return show('Código de convite inválido ou já utilizado.');
  }
  sessionStorage.setItem('mk-destino', destino);
  if (code) sessionStorage.setItem('mk-convite', code); else sessionStorage.removeItem('mk-convite');
  b.disabled = true;
  const { error } = await clientePkce().auth.signInWithOAuth({ provider: 'google',
    options: { redirectTo: new URL('/auth/callback', location.origin).href, scopes: 'openid email profile', queryParams: { prompt: 'select_account' } } });
  if (error) { b.disabled = false; show(msgErro(error)); }
});

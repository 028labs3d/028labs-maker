import { sb, configured, msgErro } from './sb.js';

const msg = document.getElementById('msg');
const show = (text, kind = 'err') => { msg.innerHTML = ''; const d = document.createElement('div'); d.className = `alert ${kind}`; d.textContent = text; msg.appendChild(d); };
const modos = ['entrar', 'cadastro', 'recuperar', 'nova-senha'];
const params = new URLSearchParams(location.search);
let modo = params.get('modo');
const conviteUrl = (params.get('convite') || '').trim().slice(0, 40); // link de convite: /auth?convite=CODIGO
if (conviteUrl && !modo) modo = 'cadastro';
if (!modos.includes(modo)) modo = 'entrar';
if (/type=recovery/.test(location.hash)) modo = 'nova-senha';

function abrir(m) {
  document.querySelectorAll('form[data-modo]').forEach(f => f.classList.toggle('hidden', f.dataset.modo !== m));
  document.title = { entrar: 'Entrar', cadastro: 'Criar conta', recuperar: 'Recuperar senha', 'nova-senha': 'Nova senha' }[m] + ' — 028Labs Maker';
}
abrir(modo);
if (conviteUrl) document.getElementById('c-convite').value = conviteUrl;
if (params.get('expirou')) show('Sua sessão expirou. Entre de novo: o orçamento em andamento continua guardado.', 'info');

document.addEventListener('click', e => {
  const b = e.target.closest('[data-toggle-senha]'); if (!b) return;
  const input = document.getElementById(b.dataset.toggleSenha), mostrar = input.type === 'password';
  input.type = mostrar ? 'text' : 'password';
  b.textContent = mostrar ? 'Ocultar senha' : 'Mostrar senha'; b.setAttribute('aria-pressed', String(mostrar));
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
  if (modo === 'entrar' || modo === 'cadastro') sb.auth.getSession().then(({ data }) => { if (data.session) location.replace('app.html'); });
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
  location.replace('app.html');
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

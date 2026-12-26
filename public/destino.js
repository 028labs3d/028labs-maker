// Destino depois do login: só caminho interno ("/app.html#/materiais"). Qualquer outra coisa vai para o painel.
// Bloqueia open redirect: "//site", "/\site", "https://", "javascript:", barras invertidas e caracteres de controle.
export function destinoSeguro(v, padrao = '/app.html') {
  const s = String(v ?? '');
  if (!s.startsWith('/') || s.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(s) || s.length > 200) return padrao;
  try { const u = new URL(s, 'https://interno.invalid'); return u.origin === 'https://interno.invalid' ? u.pathname + u.search + u.hash : padrao; }
  catch { return padrao; }
}

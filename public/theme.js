// Tema claro/escuro: escolha do usuário (localStorage) ou, sem escolha, o do sistema.
// Script clássico no <head> para aplicar antes de pintar a página (sem "piscar").
(function () {
  var KEY = 'maker_tema', root = document.documentElement, mq = matchMedia('(prefers-color-scheme: dark)');
  function salvo() { try { return localStorage.getItem(KEY); } catch (_) { return null; } }
  function atual() { return salvo() || (mq.matches ? 'dark' : 'light'); }
  function aplicar() {
    var t = atual(); root.dataset.theme = t;
    document.querySelectorAll('[data-theme-toggle]').forEach(function (b) {
      b.innerHTML = t === 'dark' ? '<span aria-hidden="true">☀</span><span class="tt-label"> Tema claro</span>' : '<span aria-hidden="true">☾</span><span class="tt-label"> Tema escuro</span>';
      b.setAttribute('aria-label', t === 'dark' ? 'Mudar para o tema claro' : 'Mudar para o tema escuro');
    });
  }
  aplicar();
  document.addEventListener('DOMContentLoaded', aplicar);
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-theme-toggle]'); if (!b) return;
    try { localStorage.setItem(KEY, atual() === 'dark' ? 'light' : 'dark'); } catch (_) { /* sem armazenamento: vale só nesta página */ }
    aplicar();
  });
  mq.addEventListener('change', aplicar);
  window.makerTema = aplicar; // o painel chama depois de redesenhar botões
})();

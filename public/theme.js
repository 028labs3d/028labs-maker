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

  // Dicas dos campos: <span class="hint">texto</span> vira um "?" com balão (mouse em cima, Tab ou toque).
  // O texto continua no rótulo para leitores de tela; só fica invisível até o foco/hover.
  function dicas() {
    document.querySelectorAll('.hint:not([data-ok])').forEach(function (h) {
      var tip = document.createElement('span'), q = document.createElement('span');
      tip.className = 'tip'; tip.textContent = h.textContent.trim();
      q.className = 'q'; q.setAttribute('aria-hidden', 'true'); q.textContent = '?';
      h.textContent = ''; h.append(q, tip); h.tabIndex = 0; h.dataset.ok = '';
    });
  }
  new MutationObserver(dicas).observe(root, { childList: true, subtree: true });
  function lado(e) { // abre o balão para o lado com mais espaço
    var h = e.target.closest && e.target.closest('.hint'); if (h) h.classList.toggle('dir', h.getBoundingClientRect().left > innerWidth / 2);
  }
  document.addEventListener('mouseover', lado); document.addEventListener('focusin', lado);
  document.addEventListener('click', function (e) { // tocar no "?" dentro do rótulo não marca/foca o campo
    var h = e.target.closest && e.target.closest('.hint'); if (h) { e.preventDefault(); h.focus(); }
  }, true);
})();

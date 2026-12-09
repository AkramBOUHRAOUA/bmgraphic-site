// Runs before the page is drawn to avoid a flash of the wrong theme.
(function () {
  var d = document.documentElement;
  d.classList.remove('no-js');
  var t = null;
  try { t = localStorage.getItem('bmg-theme'); } catch (e) { /* ignore */ }
  if (t !== 'light' && t !== 'dark') t = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  d.setAttribute('data-theme', t);
  var tax = null;
  try { tax = localStorage.getItem('bmg-tax'); } catch (e) { /* ignore */ }
  d.setAttribute('data-tax', tax === 'ht' ? 'ht' : 'ttc');
})();

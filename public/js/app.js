(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var euro = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
  var csrfMeta = $('meta[name="csrf-token"]');

  var root = document.documentElement;
  var store = function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } };

  // Mobile menu
  var toggle = $('.nav-toggle');
  var nav = $('#cat-nav');
  if (toggle && nav) {
    // While the menu is open the page behind it must not scroll: the page is locked and the menu
    // scrolls by itself, within the height left under the header.
    var fitMenu = function () {
      if (nav.classList.contains('open')) nav.style.maxHeight = Math.max(200, window.innerHeight - nav.getBoundingClientRect().top) + 'px';
    };
    var setMenu = function (open) {
      nav.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      root.classList.toggle('menu-open', open);
      if (open) fitMenu(); else nav.style.maxHeight = '';
    };
    toggle.addEventListener('click', function () { setMenu(!nav.classList.contains('open')); });
    nav.addEventListener('click', function (e) { if (e.target.closest('a')) setMenu(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && nav.classList.contains('open')) { setMenu(false); toggle.focus(); } });
    window.addEventListener('resize', function () {
      if (getComputedStyle(toggle).display === 'none') setMenu(false); else fitMenu();
    });
  }

  // "Produits" mega menu (all categories)
  var megaBtn = $('.mega-toggle');
  var mega = $('#mega-menu');
  if (megaBtn && mega) {
    var setMega = function (open) {
      mega.hidden = !open;
      megaBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    megaBtn.addEventListener('click', function (e) { e.stopPropagation(); setMega(mega.hidden); });
    document.addEventListener('click', function (e) { if (!mega.hidden && !mega.contains(e.target)) setMega(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !mega.hidden) { setMega(false); megaBtn.focus(); } });
  }

  // Light / dark theme
  $$('.theme-toggle').forEach(function (b) {
    b.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      store('bmg-theme', next);
    });
  });

  // Prices with or without VAT
  var taxButtons = $$('.tax-toggle [data-tax]');
  var setTax = function (mode) {
    root.setAttribute('data-tax', mode);
    taxButtons.forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.tax === mode ? 'true' : 'false'); });
  };
  taxButtons.forEach(function (b) {
    b.addEventListener('click', function () { setTax(b.dataset.tax); store('bmg-tax', b.dataset.tax); });
  });
  setTax(root.getAttribute('data-tax') || 'ttc');

  // Scroll reveal animations
  var revealed = $$('.reveal, .reveal-stagger');
  if ('IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } });
    // threshold 0: a long grid (83 products on one phone column) never shows 8 % of itself
    // in the viewport, so a higher threshold would leave it hidden forever.
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0 });
    revealed.forEach(function (el) { io.observe(el); });
  } else {
    revealed.forEach(function (el) { el.classList.add('in'); });
  }

  // Cookie choice (stored in localStorage, not in a cookie). The only optional content is TikTok's
  // video player: with "yes", the videos of the home page load by themselves. The choice is asked
  // again after 6 months (CNIL recommendation) and can be changed on the /cookies page.
  var loadTikTokPlayers = null; // set by the home page code below
  var tiktokChoice = function () {
    try {
      var c = JSON.parse(localStorage.getItem('bmg-consent') || 'null');
      return c && (c.tiktok === 'yes' || c.tiktok === 'no') && Date.now() - c.at < 182 * 864e5 ? c.tiktok : null;
    } catch (e) { return null; }
  };
  var setTikTokChoice = function (v) {
    try { localStorage.setItem('bmg-consent', JSON.stringify({ tiktok: v, at: Date.now() })); } catch (e) { /* ignore */ }
    try { localStorage.removeItem('bmg-cookie-notice'); } catch (e) { /* ignore */ }
    var st = $('#tiktok-status');
    if (st) st.textContent = v === 'yes' ? 'acceptées : les vidéos se chargent automatiquement.' : 'refusées : les vidéos ne se chargent que si vous cliquez dessus.';
  };
  var notice = $('#cookie-notice');
  if (notice) {
    if (!tiktokChoice()) notice.hidden = false;
    $('#cookie-refuse').addEventListener('click', function () { setTikTokChoice('no'); notice.hidden = true; });
    $('#cookie-tiktok').addEventListener('click', function () {
      setTikTokChoice('yes'); notice.hidden = true;
      if (loadTikTokPlayers) loadTikTokPlayers();
    });
  }
  // /cookies page: change the choice.
  var stEl = $('#tiktok-status');
  if (stEl) {
    var cur = tiktokChoice();
    stEl.textContent = cur === 'yes' ? 'acceptées : les vidéos se chargent automatiquement.' : cur === 'no' ? 'refusées : les vidéos ne se chargent que si vous cliquez dessus.' : 'pas encore choisi.';
    $('#tiktok-accept').addEventListener('click', function () { setTikTokChoice('yes'); if (notice) notice.hidden = true; });
    $('#tiktok-withdraw').addEventListener('click', function () { setTikTokChoice('no'); if (notice) notice.hidden = true; });
  }

  // Auto refresh (order waiting for payment confirmation)
  var refresh = $('meta[name="auto-refresh"]');
  if (refresh) setTimeout(function () { location.reload(); }, Number(refresh.content) * 1000);

  // Invoice print
  var printBtn = $('#print-btn');
  if (printBtn) printBtn.addEventListener('click', function () { window.print(); });

  // ---------- Configurator ----------
  var form = $('#config-form');
  if (form) {
    var statusBox = $('#quote-status');
    var resultBox = $('#quote-result');
    var btn = $('#quote-btn');
    var pollTimer = null;
    var countdown = null;

    var collect = function () {
      var vars = {};
      $$('[name]', form).forEach(function (el) {
        var field = el.closest('.field');
        if (field && field.hidden) return;
        if (el.type === 'checkbox') vars[el.name] = el.checked ? el.value : '0';
        else vars[el.name] = el.value;
      });
      var q = $('[data-quantity]', form);
      return { slug: form.dataset.slug, variables: vars, quantity: q ? q.value : undefined };
    };

    var showStatus = function (html) { statusBox.innerHTML = html; statusBox.hidden = false; };
    var clearMsgs = function () { $$('.field-msg', form).forEach(function (m) { m.hidden = true; m.textContent = ''; m.className = 'field-msg'; }); };
    var fieldMsg = function (id, text, cls) {
      var f = form.querySelector('[data-var="' + id + '"] .field-msg');
      if (!f) return false;
      f.textContent = text; f.hidden = false; if (cls) f.classList.add(cls);
      return true;
    };

    var applyResult = function (r) {
      // Hide options that do not apply to this configuration, refresh available values.
      Object.keys(r.shown_variables || {}).forEach(function (id) {
        var f = form.querySelector('[data-var="' + id + '"]');
        if (f) f.hidden = r.shown_variables[id] === false;
      });
      Object.keys(r.variable_values || {}).forEach(function (id) {
        var sel = form.querySelector('select[name="' + id + '"]');
        if (!sel) return;
        var current = sel.value;
        var values = r.variable_values[id];
        sel.innerHTML = '';
        Object.keys(values).forEach(function (k) {
          var o = document.createElement('option');
          o.value = k; o.textContent = values[k];
          if (k === current) o.selected = true;
          sel.appendChild(o);
        });
      });
      Object.keys(r.alerts || {}).forEach(function (id) { fieldMsg(id, r.alerts[id]); });
      Object.keys(r.infos || {}).forEach(function (id) { fieldMsg(id, r.infos[id], 'info'); });
    };

    // ---------- Price grid (quantities x delays), like on Realisaprint ----------
    var gridBox = $('#quote-grid');
    var gridData = null;
    var dateFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit' });
    var qtyFmt = new Intl.NumberFormat('fr-FR');
    var esc = function (s) { var d = document.createElement('div'); d.textContent = String(s == null ? '' : s); return d.innerHTML; };
    var days = function (n) { return n + ' jour' + (n > 1 ? 's' : '') + ' ouvré' + (n > 1 ? 's' : ''); };
    var fmtDate = function (iso) { return dateFmt.format(new Date(iso + 'T12:00:00')); };

    var showFiles = function (list) {
      var files = $('#q-files');
      files.innerHTML = '';
      if (list && list.length) {
        var h = document.createElement('p'); h.className = 'file-spec';
        h.textContent = 'Fichiers à fournir : ' + list.map(function (f) { return f.type + ' (' + f.width + ' x ' + f.height + ' cm, ' + String(f.ext).toUpperCase() + ')'; }).join(' ; ') + '. Le gabarit sera disponible dans votre panier.';
        files.appendChild(h);
      }
    };

    var selectCell = function (delayKey, qty) {
      var r = gridData && gridData.result;
      if (!r) return;
      var cell = r.cells[delayKey] && r.cells[delayKey][qty];
      if (!cell || cell.error) return;
      var delay = r.delays.filter(function (d) { return d.key === delayKey; })[0];
      $$('.price-grid .cell', gridBox).forEach(function (b) {
        var on = b.dataset.delay === delayKey && Number(b.dataset.qty) === Number(qty);
        b.classList.toggle('selected', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      var put = function (id, v) { var el = $(id); if (el) el.textContent = euro.format(v); };
      put('#q-ht', cell.ht); put('#q-ht2', cell.ht);
      put('#q-ttc', cell.ttc); put('#q-ttc2', cell.ttc); put('#q-vat', cell.vat);
      $('#q-qty').textContent = qtyFmt.format(qty) + ' ex.';
      $('#q-delai').textContent = (delay ? delay.label : '') + ', livré vers le ' + fmtDate(cell.date);
      $('#q-fab').textContent = days(cell.fab);
      $('#q-liv').textContent = days(cell.liv);
      $('#q-details').textContent = (r.details ? r.details + '\n' : '') + 'Quantité : ' + qty;
      showFiles(r.files);
      $('#q-id').value = gridData.id;
      $('#q-delay').value = delayKey;
      $('#q-qty-in').value = qty;
      resultBox.hidden = false;
    };

    var renderGrid = function (q, final) {
      var r = q.result;
      gridData = q;
      var delays = r.delays.filter(function (d) { return d.ok; });
      var head = '<tr><th scope="col">Quantité</th>' + delays.map(function (d) {
        return '<th scope="col" class="delay-' + esc(d.code) + '">' + esc(d.label) + (d.code === 'std' ? '<span class="grid-badge">Le moins cher</span>' : '') + '</th>';
      }).join('') + '</tr>';
      var body = r.quantities.map(function (qty) {
        return '<tr' + (qty === r.requested ? ' class="asked"' : '') + '><th scope="row">' + qtyFmt.format(qty) + '</th>' + delays.map(function (d) {
          var c = r.cells[d.key] && r.cells[d.key][qty];
          var td = '<td class="delay-' + esc(d.code) + '">';
          if (!c) return td + (final ? '<span class="cell-none">–</span>' : '<span class="cell-wait" aria-label="Calcul en cours"></span>') + '</td>';
          if (c.error) return td + '<span class="cell-none">–</span></td>';
          return td + '<button type="button" class="cell" aria-pressed="false" data-delay="' + esc(d.key) + '" data-qty="' + qty + '">' +
            '<span class="cell-price"><span class="p-ttc">' + euro.format(c.ttc) + '</span><span class="p-ht">' + euro.format(c.ht) + '</span></span>' +
            '<span class="cell-date">' + esc(fmtDate(c.date)) + '</span></button></td>';
        }).join('') + '</tr>';
      }).join('');
      var selected = $('.price-grid .cell.selected', gridBox);
      var keep = selected ? { d: selected.dataset.delay, q: Number(selected.dataset.qty) } : null;
      $('thead', gridBox).innerHTML = head;
      $('tbody', gridBox).innerHTML = body;
      gridBox.hidden = false;
      form.closest('.configurator').classList.add('has-grid');
      if (keep) selectCell(keep.d, keep.q);
      else if (r.cells[r.default_delay] && r.cells[r.default_delay][r.requested] && !r.cells[r.default_delay][r.requested].error) selectCell(r.default_delay, r.requested);
    };
    if (gridBox) gridBox.addEventListener('click', function (e) {
      var b = e.target.closest('.cell');
      if (b) selectCell(b.dataset.delay, Number(b.dataset.qty));
    });

    var done = function (q) {
      clearInterval(countdown);
      btn.disabled = false;
      btn.textContent = gridBox ? 'Mettre à jour les prix' : 'Recalculer mon prix';
      if (q.status === 'error') { showStatus('<div class="alert alert-error">Le calcul du prix a échoué. Merci de réessayer.</div>'); return; }
      var r = q.result;
      applyResult(r);
      if (r.ok && r.grid) {
        statusBox.hidden = true;
        renderGrid(q, true);
        if (!$('.price-grid .cell', gridBox)) {
          gridBox.hidden = true; resultBox.hidden = true;
          showStatus('<div class="alert alert-error">Aucun tarif disponible pour cette configuration. Modifiez vos options ou contactez-nous pour un devis.</div>');
        }
        return;
      }
      if (!r.ok) {
        showStatus('<div class="alert alert-error"></div>');
        $('.alert', statusBox).textContent = (r.error || 'Configuration impossible.').replace(/^Erreur lors de la [^:]+: /, '') + ' Modifiez vos options ou contactez-nous pour un devis.';
        return;
      }
      statusBox.hidden = true;
      var put = function (id, v) { var el = $(id); if (el) el.textContent = euro.format(v); };
      put('#q-ht', r.retail_ht); put('#q-ht2', r.retail_ht);
      put('#q-ttc', r.retail_ttc); put('#q-ttc2', r.retail_ttc); put('#q-vat', r.retail_vat);
      $('#q-fab').textContent = r.delai_fab + ' jour' + (r.delai_fab > 1 ? 's' : '') + ' ouvré' + (r.delai_fab > 1 ? 's' : '') + (r.delai ? ' (' + r.delai + ')' : '');
      $('#q-liv').textContent = r.delai_liv + ' jour' + (r.delai_liv > 1 ? 's' : '') + ' ouvré' + (r.delai_liv > 1 ? 's' : '');
      $('#q-details').textContent = r.details;
      showFiles(r.files);
      if ($('#q-qty')) $('#q-qty').textContent = qtyFmt.format(r.quantity) + ' ex.';
      if ($('#q-delai')) $('#q-delai').textContent = r.delai || '–';
      $('#q-id').value = q.id;
      resultBox.hidden = false;
      resultBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };

    var poll = function (id) {
      fetch('/api/quotes/' + id, { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (q) {
          if (q.status === 'done' || q.status === 'error') return done(q);
          // Grid: show every price as soon as it arrives.
          if (q.result && q.result.ok && q.result.grid) { statusBox.hidden = true; renderGrid(q, false); }
          pollTimer = setTimeout(function () { poll(id); }, q.result && q.result.grid ? 700 : 1500);
        })
        .catch(function () { pollTimer = setTimeout(function () { poll(id); }, 3000); });
    };

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      clearTimeout(pollTimer); clearInterval(countdown); clearMsgs();
      resultBox.hidden = true;
      if (gridBox) { gridBox.hidden = true; gridData = null; }
      btn.disabled = true;
      btn.textContent = 'Calcul en cours…';
      fetch('/api/quotes', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-Token': csrfMeta ? csrfMeta.content : '' },
        body: JSON.stringify(collect())
      }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          if (!res.ok) throw new Error(res.j.error || 'Erreur');
          var wait = Math.max(1, res.j.wait || 1);
          var render = function () {
            showStatus('<div class="spinner"></div><strong>Nous calculons votre prix…</strong><br><span class="small muted">' +
              (wait > 3 ? 'Temps d\'attente estimé : ' + wait + ' s. Merci de patienter, ne quittez pas la page.' : 'Quelques secondes…') + '</span>');
          };
          render();
          countdown = setInterval(function () { if (wait > 1) { wait--; render(); } }, 1000);
          poll(res.j.id);
        })
        .catch(function (err) {
          btn.disabled = false; btn.textContent = 'Calculer mon prix';
          showStatus('<div class="alert alert-error"></div>');
          $('.alert', statusBox).textContent = err.message;
        });
    });

    // Any change invalidates the displayed price.
    form.addEventListener('change', function () {
      if (!resultBox.hidden || (gridBox && !gridBox.hidden)) {
        resultBox.hidden = true;
        if (gridBox) gridBox.hidden = true;
        btn.textContent = gridBox ? 'Mettre à jour les prix' : 'Recalculer mon prix';
      }
    });
  }

  // ---------- File upload with progress ----------
  $$('.upload-form').forEach(function (f) {
    var input = $('.file-input', f);
    var bar = $('progress', f);
    var msg = $('.upload-msg', f);
    input.addEventListener('change', function () {
      if (!input.files.length) return;
      var data = new FormData();
      data.append('file', input.files[0]);
      var xhr = new XMLHttpRequest();
      xhr.open('POST', f.action);
      xhr.setRequestHeader('Accept', 'application/json');
      bar.hidden = false; bar.value = 0; msg.textContent = 'Envoi…'; msg.className = 'upload-msg small';
      xhr.upload.onprogress = function (e) { if (e.lengthComputable) bar.value = Math.round(e.loaded / e.total * 100); };
      xhr.onload = function () {
        var res = {};
        try { res = JSON.parse(xhr.responseText); } catch (e) { /* ignore */ }
        if (xhr.status === 200) { msg.textContent = 'Fichier reçu ✔'; location.reload(); }
        else { bar.hidden = true; msg.textContent = res.error || 'Échec de l\'envoi.'; msg.className = 'upload-msg small error'; input.value = ''; }
      };
      xhr.onerror = function () { bar.hidden = true; msg.textContent = 'Erreur réseau, merci de réessayer.'; msg.className = 'upload-msg small error'; };
      xhr.send(data);
    });
  });

  // ---------- Checkout toggles ----------
  var ship = $('.shipping-fields');
  if (ship) {
    var updateShip = function () {
      var other = $('input[name="shipping_same"][value="0"]').checked;
      ship.classList.toggle('open', other);
    };
    $$('input[name="shipping_same"]').forEach(function (r) { r.addEventListener('change', updateShip); });
    updateShip();
  }
  var pro = $('.pro-only');
  if (pro) {
    var updatePro = function () { pro.classList.toggle('open', $('input[name="type"][value="pro"]').checked); };
    $$('input[name="type"]').forEach(function (r) { r.addEventListener('change', updatePro); });
    updatePro();
  }
  // Home: the TikTok player loads only when the visitor asks (no third-party cookie before).
  var tiktokSrc = function (id, muted) {
    return 'https://www.tiktok.com/player/v1/' + id + '?autoplay=1&loop=1&rel=0&music_info=0&description=0' + (muted ? '&muted=1' : '');
  };
  var playAll = $('[data-play-all]');
  var live = $('.at-live');
  if (playAll && live) loadTikTokPlayers = function () {
    if (!live.hidden) return;
    var seen = {};
    $$('.at-reel [data-tiktok]').forEach(function (b) {
      var id = b.getAttribute('data-tiktok');
      if (seen[id] || !/^\d{15,25}$/.test(id)) return;
      seen[id] = true;
      var f = document.createElement('iframe');
      f.src = tiktokSrc(id, true);
      f.title = 'Vidéo TikTok';
      f.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture';
      // The site sends no Referer (Referrer-Policy: no-referrer); TikTok's player refuses to play without one.
      f.referrerPolicy = 'strict-origin-when-cross-origin';
      f.loading = 'lazy';
      live.appendChild(f);
    });
    live.hidden = false;
    $('.at-reel').hidden = true;
    playAll.parentNode.hidden = true;
  };
  if (loadTikTokPlayers) {
    playAll.addEventListener('click', loadTikTokPlayers);
    if (tiktokChoice() === 'yes') loadTikTokPlayers();
  }
  var modal = $('#at-modal');
  if (modal) {
    var frame = $('.at-modal-frame', modal);
    var lastFocus = null;
    var closeModal = function () {
      modal.hidden = true; frame.innerHTML = ''; document.body.classList.remove('modal-open');
      if (lastFocus) lastFocus.focus();
    };
    var tiktokLink = $('.at-modal-tiktok', modal);
    var openModal = function (b, el) {
      lastFocus = b;
      $$('.at-clip-video').forEach(function (v) { v.pause(); });
      frame.innerHTML = ''; frame.appendChild(el);
      modal.hidden = false; document.body.classList.add('modal-open');
      $('.at-modal-close', modal).focus();
    };
    $$('[data-tiktok]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-tiktok');
        if (!/^\d{15,25}$/.test(id)) return;
        var f = document.createElement('iframe');
        f.src = tiktokSrc(id, false);
        f.title = 'Vidéo TikTok';
        f.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture';
        // The site sends no Referer (Referrer-Policy: no-referrer); TikTok's player refuses to play without one.
        f.referrerPolicy = 'strict-origin-when-cross-origin';
        if (tiktokLink) tiktokLink.hidden = true;
        openModal(b, f);
      });
    });
    // Videos hosted by the site: native player, with sound.
    $$('[data-video]').forEach(function (b) {
      b.addEventListener('click', function () {
        var src = b.getAttribute('data-video');
        if (!/^\/media\/site\/tiktok-video-\d+\.mp4/.test(src)) return;
        var v = document.createElement('video');
        v.src = src; v.controls = true; v.autoplay = true; v.loop = true; v.playsInline = true;
        if (tiktokLink) tiktokLink.hidden = false;
        openModal(b, v);
      });
    });
    $('.at-modal-close', modal).addEventListener('click', closeModal);
    modal.addEventListener('click', function (e) { if (e.target === modal) closeModal(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !modal.hidden) closeModal(); });
  }
  // Home: hosted videos play silently in the reel while they are on screen (not with reduced motion or data saver).
  var reelVideos = $$('.at-clip-video');
  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var saveData = navigator.connection && navigator.connection.saveData;
  if (reelVideos.length && !calm && !saveData && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting && (!modal || modal.hidden)) { var p = e.target.play(); if (p && p.catch) p.catch(function () {}); } else e.target.pause();
      });
    }, { threshold: 0.4 });
    reelVideos.forEach(function (v) { io.observe(v); });
  }
  // Home: photo slider (one photo at a time, arrows, dots, swipe, autoplay paused on hover/focus).
  var slider = $('[data-slider]');
  if (slider) {
    var track = $('.at-slides', slider);
    var slides = $$('.at-slide', slider);
    var dots = $$('.at-dots button', slider);
    var current = 0;
    var go = function (i) {
      current = (i + slides.length) % slides.length;
      track.scrollTo({ left: slides[current].offsetLeft, behavior: 'smooth' });
    };
    $('.prev', slider).addEventListener('click', function () { go(current - 1); });
    $('.next', slider).addEventListener('click', function () { go(current + 1); });
    dots.forEach(function (d, i) { d.addEventListener('click', function () { go(i); }); });
    track.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); go(current + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(current - 1); }
    });
    var onScroll = null;
    track.addEventListener('scroll', function () {
      clearTimeout(onScroll);
      onScroll = setTimeout(function () {
        current = Math.round(track.scrollLeft / track.clientWidth);
        dots.forEach(function (d, i) { if (i === current) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); });
      }, 80);
    }, { passive: true });
    var paused = false;
    ['mouseenter', 'focusin', 'touchstart'].forEach(function (ev) { slider.addEventListener(ev, function () { paused = true; }, { passive: true }); });
    ['mouseleave', 'focusout'].forEach(function (ev) { slider.addEventListener(ev, function () { paused = false; }); });
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!still && slides.length > 1) setInterval(function () { if (!paused && !document.hidden) go(current + 1); }, 5000);
  }
  // Buttons that ask for confirmation first (data-confirm="Question ?").
  $$('button[data-confirm]').forEach(function (b) {
    b.addEventListener('click', function (e) { if (!window.confirm(b.getAttribute('data-confirm'))) e.preventDefault(); });
  });
  // Product page: thumbnails switch the main photo.
  var galleryMain = $('[data-gallery-main]');
  if (galleryMain) {
    $$('[data-gallery-src]').forEach(function (b, i, all) {
      b.addEventListener('click', function () {
        galleryMain.src = b.getAttribute('data-gallery-src');
        all.forEach(function (o) { o.removeAttribute('aria-current'); });
        b.setAttribute('aria-current', 'true');
      });
    });
  }
})();

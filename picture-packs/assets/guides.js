// The Picture Packs pages' only script (Update 32; on kivorastudios.online since Update 32.1). The pages read fine
// without it; this just:
//  1. swaps in the game's live numbers (prices, odds, rewards) from its public settings,
//  2. shows ads in the marked spots when ads are switched on in Admin → Ads, except to premium players,
//  3. turns "Play free" into "Open the game" for someone already signed in,
//  4. on the museum page, hangs every photo players have voted into the museum, a page at a time.
// The game's public Supabase address comes from the game's own config.js, loaded just before this. Who's here comes
// from a small cookie the game sets for the whole kivorastudios.online site (pp_who: s signed in, p premium, a admin).
(function () {
  'use strict';
  var cfg = window.PP_CONFIG || {};
  var base = String(cfg.supabaseUrl || '').replace(/\/$/, '');
  var key = String(cfg.supabaseKey || '');
  var GAME = document.documentElement.getAttribute('data-game') || 'https://play.kivorastudios.online';
  var ready = /^https:\/\//.test(base) && !!key;

  var m = document.cookie.match(/(?:^|;\s*)pp_who=([a-z]*)/);
  var who = m ? m[1] : '';
  var signedIn = who.indexOf('s') >= 0, premium = who.indexOf('p') >= 0, admin = who.indexOf('a') >= 0;

  // 3. signed-in players go straight into the game
  if (signedIn) {
    var links = document.querySelectorAll('[data-play]');
    for (var i = 0; i < links.length; i++) {
      links[i].setAttribute('href', GAME + '/#/');
      if (links[i].classList.contains('g-play')) links[i].textContent = 'Open the game';
    }
  }

  function get(path) {
    return fetch(base + '/rest/v1/' + path, { headers: { apikey: key } })
      .then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }
  function rpc(fn, args) {
    return fetch(base + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify(args) })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }
  function fmt(v) {
    if (typeof v !== 'number' || !isFinite(v)) return null;
    return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }

  var museumBox = document.querySelector('[data-museum]');
  if (museumBox) museum(museumBox);
  if (!ready) return;

  Promise.all([get('settings?id=eq.1&select=*'), get('rarities?select=id,drop_rate,recycle_value,royalty,trade_fee')]).then(function (res) {
    var s = res[0] && res[0][0];
    var rar = {};
    (res[1] || []).forEach(function (r) { rar[r.id] = r; });
    // 1. live numbers
    if (s) {
      var spots = document.querySelectorAll('[data-s]');
      for (var i = 0; i < spots.length; i++) {
        var path = spots[i].getAttribute('data-s').split('.');
        var v = s[path[0]];
        if (path.length > 1 && Array.isArray(v)) v = v[Number(path[1])];
        var t = fmt(typeof v === 'string' ? Number(v) : v);
        if (t !== null) spots[i].textContent = t;
      }
    }
    var rs = document.querySelectorAll('[data-r]');
    for (var j = 0; j < rs.length; j++) {
      var p = rs[j].getAttribute('data-r').split('.');
      var row = rar[p[0]];
      var val = row ? fmt(Number(row[p[1]])) : null;
      if (val !== null) rs[j].textContent = val;
    }
    // 2. ads
    if (!s || premium) return;                                     // premium means no ads, here too
    var mode = s.ads_mode, client = String(s.ads_client || '').trim(), slot = String(s.ads_banner_slot || '').trim();
    if ((mode !== 'on' && mode !== 'admins') || !/^ca-pub-\d{10,20}$/.test(client) || !slot) return;
    var test = mode === 'admins';
    if (test && !admin) return;                                    // "admins only": test ads for admins
    var spotsAd = document.querySelectorAll('[data-ad]');
    if (!spotsAd.length) return;
    var sc = document.createElement('script');
    sc.async = true;
    sc.crossOrigin = 'anonymous';
    sc.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(client);
    document.head.appendChild(sc);
    window.adsbygoogle = window.adsbygoogle || [];
    for (var k = 0; k < spotsAd.length; k++) {
      var box = spotsAd[k];
      box.innerHTML = '<span class="g-ad-label">Advertisement</span>';
      var ins = document.createElement('ins');
      ins.className = 'adsbygoogle';
      ins.style.display = 'block';
      ins.setAttribute('data-ad-client', client);
      ins.setAttribute('data-ad-slot', slot);
      ins.setAttribute('data-ad-format', 'auto');
      ins.setAttribute('data-full-width-responsive', 'true');
      if (test) ins.setAttribute('data-adtest', 'on');
      box.appendChild(ins);
      try { window.adsbygoogle.push({}); } catch (e) { /* Google's script reports its own problems */ }
    }
  });

  // 4. the museum
  function museum(box) {
    var status = box.querySelector('[data-museum-status]');
    var grid = box.querySelector('[data-museum-grid]');
    var more = box.querySelector('[data-museum-more]');
    var RARITY = { common: 'Common', uncommon: 'Uncommon', rare: 'Rare', epic: 'Epic', legendary: 'Legendary', mythic: 'Mythic' };
    var PAGE = 24, last = null, shown = 0, total = 0, dialog = null;

    function el(tag, cls, text) {
      var e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    }
    function photo(path) {
      return base + '/storage/v1/object/public/cards/' + String(path).split('/').map(encodeURIComponent).join('/');
    }
    function day(d) {
      var t = new Date(d + 'T12:00:00');
      return isNaN(t) ? d : t.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    }
    function by(x) { return x.creator ? 'by ' + x.creator : 'by a former player'; }
    function votes(x) {
      return x.voters > 0 ? x.votes + ' of ' + x.voters + (x.voters === 1 ? ' vote' : ' votes') : x.votes + (x.votes === 1 ? ' vote' : ' votes');
    }
    function rarityName(r) { return RARITY[r] || (r ? r.charAt(0).toUpperCase() + r.slice(1) : ''); }
    function say(text, retry) {
      status.textContent = text;
      if (retry) {
        var b = el('button', null, 'Try again');
        b.type = 'button';
        b.addEventListener('click', function () { status.textContent = 'Loading the museum’s photos…'; load(); });
        status.appendChild(b);
      }
    }
    function counted() {
      say(total === 1 ? '1 photo so far, newest first.' : total.toLocaleString('en-US') + ' photos so far, newest first.');
    }

    function open(x) {
      if (!dialog || typeof dialog.showModal !== 'function') { window.open(photo(x.image_path || x.thumb_path), '_blank', 'noopener'); return; }
      var img = dialog.querySelector('img');
      img.src = photo(x.image_path || x.thumb_path);
      img.alt = x.title;
      dialog.querySelector('h2').textContent = x.title;
      dialog.querySelector('.g-lb-by').textContent = by(x);
      var desc = dialog.querySelector('.g-lb-desc');
      desc.textContent = x.description || '';
      desc.hidden = !x.description;
      dialog.querySelector('.g-lb-meta').textContent = 'Chosen ' + day(x.day) + ' from the ' + x.set_name + ' pack, with ' + votes(x) + '. ' + rarityName(x.rarity) + ' card.';
      dialog.showModal();
    }
    function makeDialog() {
      var d = el('dialog', 'g-lightbox');
      d.setAttribute('aria-labelledby', 'g-lb-title');
      d.innerHTML = '<div class="g-lb"><div class="g-lb-photo"><img alt=""></div><div class="g-lb-text">'
        + '<button type="button" class="g-lb-close" aria-label="Close">×</button>'
        + '<h2 id="g-lb-title"></h2><p class="g-lb-by"></p><p class="g-lb-desc"></p><p class="g-lb-meta"></p></div></div>';
      d.querySelector('.g-lb-close').addEventListener('click', function () { d.close(); });
      d.addEventListener('click', function (e) { if (e.target === d) d.close(); });
      document.body.appendChild(d);
      return d;
    }

    function hang(x) {
      var li = el('li', 'g-ex g-r-' + String(x.rarity || 'common').replace(/[^a-z]/g, ''));
      var btn = el('button', 'g-ex-open');
      btn.type = 'button';
      btn.setAttribute('aria-label', 'See “' + x.title + '” larger');
      var img = el('img');
      img.src = photo(x.thumb_path);
      img.alt = x.title;
      img.loading = 'lazy';
      img.decoding = 'async';
      btn.appendChild(img);
      btn.addEventListener('click', function () { open(x); });
      var label = el('div', 'g-label');
      label.appendChild(el('p', 'g-ex-title', x.title));
      label.appendChild(el('p', 'g-ex-by', by(x)));
      var when = el('p', 'g-ex-day');
      var t = el('time', null, day(x.day));
      t.setAttribute('datetime', x.day);
      when.appendChild(t);
      label.appendChild(when);
      label.appendChild(el('p', 'g-ex-votes', votes(x)));
      label.appendChild(el('p', 'g-ex-rar', rarityName(x.rarity)));
      li.appendChild(btn);
      li.appendChild(label);
      grid.appendChild(li);
    }

    function load() {
      if (!ready) { say('The museum couldn’t load just now. You can also see it inside the game.'); return; }
      more.disabled = true;
      rpc('public_museum', { p_before: last, p_limit: PAGE }).then(function (r) {
        var list = (r && r.exhibits) || [];
        total = Number(r && r.total) || 0;
        list.forEach(hang);
        shown += list.length;
        if (list.length) last = list[list.length - 1].day;
        if (!shown) say('The museum is empty for now. The first photo goes in when the first museum vote ends.');
        else counted();
        more.hidden = !(r && r.more);
        more.disabled = false;
      }).catch(function () {
        more.disabled = false;
        if (shown) { counted(); more.hidden = false; return; }
        say('The museum couldn’t load just now.', true);
      });
    }

    dialog = typeof HTMLDialogElement === 'function' ? makeDialog() : null;
    more.addEventListener('click', load);
    load();
  }
})();

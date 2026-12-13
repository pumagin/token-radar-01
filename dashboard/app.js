// Token Launch Radar page: renders window.RADAR (written by main.ts into ../data.js).
// Board of every pre-token protocol ranked by implied value, sortable columns,
// search + category/chain/signal filters, and a detail drawer with the model
// arithmetic and the costed farm plan for the selected protocol.
(function () {
  'use strict';
  var R = window.RADAR;
  var rows = R.rows;
  var $ = function (id) { return document.getElementById(id); };

  function money(usd) {
    if (usd >= 1e9) return '$' + (usd / 1e9).toFixed(2) + 'B';
    if (usd >= 1e6) return '$' + (usd / 1e6).toFixed(1) + 'M';
    if (usd >= 1e3) return '$' + Math.round(usd / 1e3) + 'k';
    return '$' + usd;
  }
  function pct(x) {
    if (x === null) return '<span class="flat">—</span>';
    var cls = x > 0.05 ? 'up' : x < -0.05 ? 'down' : 'flat';
    return '<span class="' + cls + '">' + (x > 0 ? '+' : '') + x.toFixed(1) + '%</span>';
  }
  function ageLabel(days) {
    if (days === null) return '—';
    if (days < 60) return days + 'd';
    if (days < 730) return Math.round(days / 30.4) + 'mo';
    return (days / 365).toFixed(1) + 'y';
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Header: what the snapshot held, and what the radar did with it.
  $('stats').innerHTML =
    stat(rows.length, 'pre-token ranked') +
    stat(R.watchlist_size + '/' + R.watchlist_size, 'watchlist covered') +
    stat(R.trading, 'already trading') +
    stat(R.set_aside, 'products set aside');
  function stat(v, label) {
    return '<div class="stat"><b>' + v + '</b><span>' + label + '</span></div>';
  }
  $('model-strip').innerHTML =
    'Snapshot ' + esc(R.as_of) + ' · ' + esc(R.source) + '. &nbsp;Model: <code>implied = TVL × category multiple × momentum × tenure × breadth × size</code> — ' +
    'the multiple is the median market-cap/TVL of traded peers in the same category (global median ' +
    R.global_multiple.toFixed(2) + '×), momentum reads the 7-day TVL change, tenure how long the protocol has run ' +
    'with no token recorded. Wrapped, staked and bridged products of tokens that already trade are set aside, not ranked. ' +
    'Implied value is this board’s claim, not a prediction that a token will launch.';

  // Filters.
  function fillSelect(id, values, allLabel) {
    var sel = $(id);
    sel.innerHTML = '<option value="">' + allLabel + '</option>' +
      values.map(function (v) { return '<option>' + esc(v) + '</option>'; }).join('');
  }
  function uniq(list) { return Array.from(new Set(list)).sort(); }
  fillSelect('cat', uniq(rows.map(function (r) { return r.category; })), 'All categories');
  fillSelect('chain', uniq(rows.flatMap(function (r) { return r.chains; })), 'All chains');
  fillSelect('signal', uniq(rows.flatMap(function (r) { return r.signals; })), 'All signals');

  var COLUMNS = [
    { key: 'rank', label: '#' },
    { key: 'name', label: 'Protocol' },
    { key: 'tvl_usd', label: 'TVL' },
    { key: 'change_7d', label: '7d' },
    { key: 'age_days', label: 'No-token age' },
    { key: 'chains', label: 'Chains' },
    { key: 'implied_value_usd', label: 'Implied value' },
    { key: 'score', label: 'Radar score' },
  ];
  var sortKey = 'rank';
  var sortDir = 1;
  var selected = rows[0].slug;

  function renderHead() {
    $('head-row').innerHTML = COLUMNS.map(function (c) {
      var arrow = sortKey === c.key ? ' <span class="arrow">' + (sortDir > 0 ? '▲' : '▼') + '</span>' : '';
      return '<th data-key="' + c.key + '">' + c.label + arrow + '</th>';
    }).join('');
    Array.prototype.forEach.call($('head-row').children, function (th) {
      th.addEventListener('click', function () {
        var key = th.getAttribute('data-key');
        if (sortKey === key) sortDir = -sortDir;
        else { sortKey = key; sortDir = key === 'name' ? 1 : -1; if (key === 'rank') sortDir = 1; }
        render();
      });
    });
  }

  function visible() {
    var q = $('q').value.trim().toLowerCase();
    var cat = $('cat').value, chain = $('chain').value, signal = $('signal').value;
    var watchOnly = $('watch-only').checked;
    var out = rows.filter(function (r) {
      if (watchOnly && !r.watchlist) return false;
      if (cat && r.category !== cat) return false;
      if (chain && r.chains.indexOf(chain) < 0) return false;
      if (signal && r.signals.indexOf(signal) < 0) return false;
      if (q) {
        var hay = (r.name + ' ' + r.slug + ' ' + r.category + ' ' + r.chains.join(' ')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    out.sort(function (a, b) {
      var x = a[sortKey], y = b[sortKey];
      if (sortKey === 'chains') { x = a.chains.length; y = b.chains.length; }
      if (x === null) x = -Infinity;
      if (y === null) y = -Infinity;
      if (typeof x === 'string') return sortDir * x.localeCompare(y);
      return sortDir * (x - y) || a.rank - b.rank;
    });
    return out;
  }

  function tags(r) {
    return r.signals.slice(0, 3).map(function (s) {
      return '<span class="tag ' + s + '">' + s + '</span>';
    }).join('');
  }

  function renderRows(list) {
    if (list.length === 0) {
      $('rows').innerHTML = '<tr><td colspan="8" class="empty">No protocol matches those filters.</td></tr>';
      return;
    }
    $('rows').innerHTML = list.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '"' + (r.slug === selected ? ' class="selected"' : '') + '>' +
        '<td class="rank">' + r.rank + '</td>' +
        '<td class="proto"><span class="name">' + esc(r.name) + '</span>' +
          (r.watchlist ? ' <span class="star" title="On the house watchlist">★</span>' : '') + tags(r) +
          '<div class="sub">' + esc(r.category) + ' · ' + esc(r.chains.slice(0, 3).join(', ')) +
          (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</div></td>' +
        '<td>' + money(r.tvl_usd) + '</td>' +
        '<td>' + pct(r.change_7d) + '</td>' +
        '<td>' + ageLabel(r.age_days) + '</td>' +
        '<td>' + r.chains.length + '</td>' +
        '<td class="value">' + money(r.implied_value_usd) + '</td>' +
        '<td><span class="scorebar"><i style="width:' + r.score + '%"></i></span>' + r.score + '</td></tr>';
    }).join('');
    Array.prototype.forEach.call($('rows').children, function (tr) {
      tr.addEventListener('click', function () {
        selected = tr.getAttribute('data-slug');
        render();
      });
    });
  }

  function factorRow(label, note, value) {
    return '<tr><td>' + label + ' <span style="color:var(--faint)">' + note + '</span></td><td>×' +
      value.toFixed(3) + '</td></tr>';
  }

  function renderDetail() {
    var r = rows.find(function (x) { return x.slug === selected; }) || rows[0];
    var peerNote = r.peers > 0
      ? r.peers + ' traded ' + r.category + (r.peers === 1 ? ' peer' : ' peers') + ' in the snapshot'
      : 'no traded ' + r.category + ' peer; global median used';
    $('detail').innerHTML =
      '<div class="kicker">Rank #' + r.rank + ' of ' + rows.length + (r.watchlist ? ' · ★ watchlist' : ' · below the watchlist floor') + '</div>' +
      '<h2>' + esc(r.name) + '</h2>' +
      '<div class="meta">' + esc(r.category) + ' · ' + esc(r.chains.join(', ')) + '</div>' +
      '<div class="big">' + money(r.implied_value_usd) + ' <small>implied token value</small></div>' +
      '<div class="facts">' +
        fact('TVL', money(r.tvl_usd)) +
        fact('7-day TVL', r.change_7d === null ? 'unreported' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') +
        fact('Tracked since', r.listed_at || 'unreported') +
        fact('No-token age', ageLabel(r.age_days)) +
        fact('Radar score', r.score + ' / 100') +
        fact('Token recorded', 'none on DefiLlama') +
      '</div>' +
      '<h3>How the value is derived</h3>' +
      '<table class="math">' +
        '<tr><td>TVL</td><td>' + money(r.tvl_usd) + '</td></tr>' +
        factorRow('Category multiple', '(' + peerNote + ')', r.multiple) +
        factorRow('Momentum', '(7-day TVL change, damped)', r.factors.momentum) +
        factorRow('Tenure', '(time running with no token)', r.factors.tenure) +
        factorRow('Breadth', '(' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ')', r.factors.breadth) +
        factorRow('Size damping', '(multiple shrinks as TVL grows)', r.factors.size) +
        '<tr><td><b>Implied value</b></td><td>' + money(r.implied_value_usd) + '</td></tr>' +
      '</table>' +
      '<h3>Farm plan</h3>' +
      '<ol class="plan">' + r.plan.map(function (s) {
        return '<li>' + esc(s.text) + '<span class="cost">Cost: ' + esc(s.cost) + ' · Time: ' + esc(s.time) + '</span></li>';
      }).join('') + '</ol>' +
      '<div class="plan-total">Total commitment: <b>' + esc(r.plan_cost) + '</b> working capital over <b>' +
        esc(r.plan_time) + '</b>, plus a few dollars of gas a week. Sized to register on a ' + money(r.tvl_usd) +
        ' protocol without becoming its exit liquidity.</div>';
    function fact(label, value) {
      return '<div class="fact"><span>' + label + '</span><b>' + esc(value) + '</b></div>';
    }
  }

  function render() {
    renderHead();
    var list = visible();
    renderRows(list);
    $('count').innerHTML = 'Showing <b>' + list.length + '</b> of ' + rows.length + ' pre-token protocols';
    renderDetail();
  }

  ['q', 'cat', 'chain', 'signal', 'watch-only'].forEach(function (id) {
    $(id).addEventListener('input', render);
    $(id).addEventListener('change', render);
  });

  // Deep links for screenshots and sharing: ?q=…&cat=…&chain=…&signal=…&watch=1&open=<slug>
  var params = new URLSearchParams(location.search);
  if (params.get('q')) $('q').value = params.get('q');
  if (params.get('cat')) $('cat').value = params.get('cat');
  if (params.get('chain')) $('chain').value = params.get('chain');
  if (params.get('signal')) $('signal').value = params.get('signal');
  if (params.get('watch')) $('watch-only').checked = true;
  if (params.get('open') && rows.some(function (r) { return r.slug === params.get('open'); })) {
    selected = params.get('open');
  }

  $('foot').textContent =
    'The watchlist floor is $' + (R.floor_usd / 1e6) + 'M TVL; protocols below it are ranked on the same model, ' +
    'because the floor is where the house started reading, not where a launch stops mattering. ' +
    '“Records no token” is DefiLlama’s record, not proof none exists. Farming steps are a plan, not financial advice: ' +
    'capital at risk, smart-contract risk, and a token may never launch.';
  render();
})();

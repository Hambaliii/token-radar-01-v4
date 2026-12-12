// Token Launch Radar v4 — dashboard renderer.
//
// This script is deliberately small in scope: it renders one frozen data
// payload (window.RADAR_DATA, produced by the Node program in main.ts) into
// the static shell in index.html. It performs no network access, loads no
// external assets, and never recomputes the model. Every number shown here
// is either copied verbatim from the payload or derived by presentation
// arithmetic that a reader can reproduce from the printed inputs (medians
// of printed peer ratios, sums of printed expected values, log-scale bar
// widths, and SVG coordinates for the peer scatter).
//
// DOM ids and CSS classes follow the index.html / app.css contract.
// Screenshot params: ?detail=<rank>, ?wl=1, ?lane=traded|aside.
// Every payload string is escaped through esc() before interpolation.

(function () {
  "use strict";

  var D = window.RADAR_DATA;
  if (!D) {
    return;
  }

  var totals = D.totals || {};
  var model = D.model || {};
  var rows = D.rows || [];
  var lanes = D.lanes || [];
  var terms = model.terms || {};
  var termTests = model.term_tests || {};
  var validation = model.validation || {};
  var odds = model.odds || {};
  var heldout = odds.heldout || {};
  var bootstrap = model.bootstrap || {};

  // ---------------------------------------------------------------------
  // Small DOM helpers
  // ---------------------------------------------------------------------

  function el(id) {
    return document.getElementById(id);
  }

  function setHtml(id, html) {
    var node = el(id);
    if (node) {
      node.innerHTML = html;
    }
    return node;
  }

  function setText(id, text) {
    var node = el(id);
    if (node) {
      node.textContent = text;
    }
    return node;
  }

  // ---------------------------------------------------------------------
  // Escaping and number formatting
  // ---------------------------------------------------------------------

  // Escape the five HTML-significant characters. Applied to every string
  // that originates in the payload, without exception.
  function esc(value) {
    if (value === null || value === undefined) {
      return "";
    }
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function isNum(n) {
    return typeof n === "number" && isFinite(n);
  }

  // Compact money for headline figures: $1.23B / $45.6M / $789K / $12.34.
  // One decimal once the mantissa reaches two digits, two decimals below
  // that, so columns of figures keep a roughly constant width.
  function fmtBig(n) {
    if (!isNum(n)) {
      return "—";
    }
    if (n < 0) {
      return "-" + fmtBig(-n);
    }
    var abs = Math.abs(n);
    if (abs >= 1e9) {
      var vb = n / 1e9;
      return "$" + (vb >= 10 ? vb.toFixed(1) : vb.toFixed(2)) + "B";
    }
    if (abs >= 1e6) {
      var vm = n / 1e6;
      return "$" + (vm >= 10 ? vm.toFixed(1) : vm.toFixed(2)) + "M";
    }
    if (abs >= 1e3) {
      var vk = n / 1e3;
      return "$" + (vk >= 10 ? vk.toFixed(1) : vk.toFixed(2)) + "K";
    }
    return "$" + n.toFixed(2);
  }

  // Insert thousands separators into a digit string (no sign, no dot).
  function groupDigits(digits) {
    var out = "";
    var rest = digits;
    while (rest.length > 3) {
      out = "," + rest.slice(rest.length - 3) + out;
      rest = rest.slice(0, rest.length - 3);
    }
    return rest + out;
  }

  // Full money with comma grouping. Amounts of $100 or more print as whole
  // dollars; smaller amounts print two decimals, and the decimals are
  // dropped entirely when they would be exactly zero ($50, not $50.00).
  // Negatives render as -$1,234.
  function fmtMoney(n) {
    if (!isNum(n)) {
      return "—";
    }
    var sign = n < 0 ? "-" : "";
    var abs = Math.abs(n);
    if (abs >= 100) {
      return sign + "$" + groupDigits(String(Math.round(abs)));
    }
    if (abs % 1 === 0) {
      return sign + "$" + groupDigits(String(abs));
    }
    var fixed = abs.toFixed(2);
    var dot = fixed.indexOf(".");
    var whole = fixed.slice(0, dot);
    var frac = fixed.slice(dot + 1);
    return sign + "$" + groupDigits(whole) + "." + frac;
  }

  // Plain grouped integer for counts (scanned protocols, bin sizes, ...).
  function fmtInt(n) {
    if (!isNum(n)) {
      return "—";
    }
    var sign = n < 0 ? "-" : "";
    return sign + groupDigits(String(Math.round(Math.abs(n))));
  }

  // Probability as a percentage with one decimal: 0.546 -> "54.6%".
  function pct(x) {
    if (!isNum(x)) {
      return "—";
    }
    return (x * 100).toFixed(1) + "%";
  }

  // Signed percentage-point style value for 7-day TVL change. The payload
  // stores change_7d already in percent units, so no scaling happens here.
  function pp(v) {
    if (!isNum(v)) {
      return "—";
    }
    return (v >= 0 ? "+" : "") + v.toFixed(1) + "%";
  }

  // Four-decimal fixed value used for errors, Brier, and AUC figures.
  function num4(x) {
    if (!isNum(x)) {
      return "—";
    }
    return x.toFixed(4);
  }

  // Signed four-decimal delta used in the term ablation table. A leading
  // plus makes improvements and regressions scannable at a glance.
  function delta4(x) {
    if (!isNum(x)) {
      return "—";
    }
    return (x > 0 ? "+" : "") + x.toFixed(4);
  }

  // Ratio rendered as a multiplier: 1.234 -> "1.23x".
  function ratioX(x) {
    if (!isNum(x)) {
      return "—";
    }
    return x.toFixed(2) + "x";
  }

  // Multiplier with an explicit "x" prefix, for validation improvement
  // factors: 1.09 -> "x1.09".
  function timesX(x) {
    if (!isNum(x)) {
      return "—";
    }
    return "x" + x.toFixed(2);
  }

  function catLabel(category) {
    return category === null || category === undefined || category === ""
      ? "(uncategorised)"
      : String(category);
  }

  function sameCategory(a, b) {
    var na = a === null || a === undefined ? null : a;
    var nb = b === null || b === undefined ? null : b;
    return na === nb;
  }

  // Median of a numeric array; returns null for an empty array so callers
  // can fall back to a printed payload value instead of inventing one.
  function median(values) {
    var clean = values.filter(isNum).slice().sort(function (a, b) {
      return a - b;
    });
    if (clean.length === 0) {
      return null;
    }
    var mid = Math.floor(clean.length / 2);
    if (clean.length % 2 === 1) {
      return clean[mid];
    }
    return (clean[mid - 1] + clean[mid]) / 2;
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function truncate(text, maxLen) {
    var s = String(text === null || text === undefined ? "" : text);
    return s.length > maxLen ? s.slice(0, maxLen) : s;
  }

  // Kept-term verdicts come from term_tests, falling back to terms.
  var TERM_KEYS = ["momentum", "seasoning", "breadth"];

  function termKept(key) {
    if (termTests[key] && typeof termTests[key].kept === "boolean") {
      return termTests[key].kept;
    }
    if (terms[key] && typeof terms[key].kept === "boolean") {
      return terms[key].kept;
    }
    return false;
  }

  function keptTermCount() {
    var count = 0;
    TERM_KEYS.forEach(function (key) {
      if (termKept(key)) {
        count += 1;
      }
    });
    return count;
  }

  // Shipped-coefficient summary from the surviving terms.
  function shippedCoefficientsText() {
    var parts = [];
    if (termKept("seasoning") && terms.seasoning) {
      parts.push(
        "seasoning A=" + terms.seasoning.A + " tau=" + terms.seasoning.tau
      );
    }
    if (termKept("momentum") && terms.momentum) {
      parts.push("momentum slope=" + terms.momentum.slope);
    }
    if (termKept("breadth") && terms.breadth) {
      parts.push("breadth per_chain=" + terms.breadth.per_chain);
    }
    if (parts.length === 0) {
      return "no adjustment terms shipped";
    }
    return parts.join(" · ");
  }

  // Factor text restricted to shipped (kept) terms.
  function keptFactorsText(row) {
    var parts = [];
    if (termKept("momentum")) {
      parts.push("momentum " + ratioX(row.momentum_factor));
    }
    if (termKept("seasoning")) {
      parts.push("seasoning " + ratioX(row.seasoning_factor));
    }
    if (termKept("breadth")) {
      parts.push("breadth " + ratioX(row.breadth_factor));
    }
    if (parts.length === 0) {
      return "no kept terms";
    }
    return parts.join(" · ");
  }

  function droppedFactorsText(row) {
    var parts = [];
    if (!termKept("momentum")) {
      parts.push("momentum " + ratioX(row.momentum_factor));
    }
    if (!termKept("seasoning")) {
      parts.push("seasoning " + ratioX(row.seasoning_factor));
    }
    if (!termKept("breadth")) {
      parts.push("breadth " + ratioX(row.breadth_factor));
    }
    return parts.join(" · ");
  }

  // ---------------------------------------------------------------------
  // Header and integrity strip
  // ---------------------------------------------------------------------

  function renderHeader() {
    setText("asof", "As of " + (D.as_of || ""));
    setText("sourceline", "Source: " + (D.source || ""));
  }

  // One statistic box inside the strip: a label, a headline value, and a
  // small sub-line that says where the headline came from. The strip uses
  // plain divs; app.css lays .strip out as a row of boxes.
  function stripBox(label, value, sub) {
    return (
      "<div><span>" + esc(label) + "</span><strong>" + esc(value) +
      "</strong><span>" + esc(sub) + "</span></div>"
    );
  }

  function renderStrip() {
    var boardRows = isNum(totals.board_rows) ? totals.board_rows : rows.length;
    var traded = isNum(totals.traded) ? totals.traded : 0;
    var aside = isNum(totals.aside) ? totals.aside : 0;
    var laneLine =
      fmtInt(boardRows) + " board + " + fmtInt(traded) + " traded + " +
      fmtInt(aside) + " set aside";

    var reasons = totals.aside_reasons || {};
    var reasonLine =
      "Set aside: excluded category " + fmtInt(reasons.excluded_category) +
      " · superseded version " + fmtInt(reasons.superseded_version) +
      " · wrapped/staked " + fmtInt(reasons.wrapped_or_staked) +
      " · exchange product " + fmtInt(reasons.exchange_product);

    var watchlistText =
      fmtInt(totals.watchlist_covered) + "/" + fmtInt(totals.watchlist);

    var html = "";
    html += stripBox("Scanned", fmtInt(totals.scanned), laneLine);
    html += stripBox("Watchlist covered", watchlistText, "watchlist protocols on the board");
    html += stripBox("Ground truth", fmtInt(model.ground_truth), "traded protocols with a market cap");
    html += stripBox("Categories priced", fmtInt(model.categories_priced), "categories with a comp ratio");
    html += stripBox("Global ratio", num4(model.global_ratio), "median mcap/TVL across ground truth");
    html += stripBox("Combined expected", fmtBig(totals.combined_expected_usd), "sum of board expected values");
    html += "<p>" + esc(reasonLine) + "</p>";
    html +=
      "<p>Combined TVL " + esc(fmtBig(totals.combined_tvl_usd)) +
      " · combined implied " + esc(fmtBig(totals.combined_implied_usd)) + ".</p>";

    setHtml("strip", html);
  }

  // ---------------------------------------------------------------------
  // Held-out evidence band
  // ---------------------------------------------------------------------

  // One block in a .valgrid: label, big value, explanatory sub-line.
  function vblock(label, value, sub) {
    return (
      '<div class="vblock"><span>' + esc(label) + "</span><strong>" +
      esc(value) + "</strong><span>" + esc(sub) + "</span></div>"
    );
  }

  function termTestRow(key) {
    var test = termTests[key] || {};
    var kept = termKept(key);
    var verdict = kept ? "<strong>KEPT</strong>" : "DROPPED";
    return (
      "<tr><td>" + esc(key) + "</td><td>" + esc(delta4(test.wf_delta)) +
      "</td><td>" + esc(delta4(test.loco_delta)) + "</td><td>" + verdict +
      "</td></tr>"
    );
  }

  function renderHeldout() {
    var wf = validation.walk_forward || {};
    var brierSub =
      "n=" + fmtInt(heldout.n_test) + " · positives " +
      fmtInt(heldout.positives) + " · base rate " + pct(heldout.base_rate);
    var wfSub =
      "vs category-only " + num4(wf.male_category) + " (" +
      timesX(wf.x_category) + ") · TVL-only " + num4(wf.male_tvl) +
      " (" + timesX(wf.x_tvl) + ")";

    var html = "";
    html += "<h2>Held-out evidence</h2>";
    html += '<div class="valgrid">';
    html += vblock("Brier", num4(heldout.brier), brierSub);
    html += vblock("AUC", num4(heldout.auc), "held-out launch-odds ranking quality");
    html += vblock("WF median MALE", num4(wf.male_model), wfSub);
    html += vblock(
      "Terms kept",
      keptTermCount() + " of " + TERM_KEYS.length,
      "terms surviving the two-test ablation"
    );
    html += "</div>";

    html += "<h3>Term ablation (two independent held-out tests)</h3>";
    html += "<table><thead><tr>";
    html += "<th>Term</th><th>WF delta</th><th>LOCO delta</th><th>Verdict</th>";
    html += "</tr></thead><tbody>";
    TERM_KEYS.forEach(function (key) {
      html += termTestRow(key);
    });
    html += "</tbody></table>";

    html +=
      "<p>A term is kept only if removing it worsens held-out error on " +
      "BOTH tests.</p>";
    html +=
      "<p>Shipped coefficients: " + esc(shippedCoefficientsText()) + ".</p>";
    html +=
      "<p>Positive delta = removing the term raised held-out error.</p>";

    setHtml("heldout", html);
  }

  // ---------------------------------------------------------------------
  // Validation band
  // ---------------------------------------------------------------------

  function validationBlock(label, split) {
    var s = split || {};
    var sub =
      "category-only " + num4(s.male_category) + " · TVL-only " +
      num4(s.male_tvl);
    return vblock(label, num4(s.male_model), sub);
  }

  function renderValidation() {
    var html = "";
    html += "<h2>Validation (median |log10 error|, lower is better)</h2>";
    html += '<div class="valgrid">';
    html += validationBlock("Walk-forward", validation.walk_forward);
    html += validationBlock("Leave-one-category-out", validation.loco);
    html += validationBlock("In-sample", validation.insample);
    html += "</div>";
    setHtml("validation", html);
  }

  // ---------------------------------------------------------------------
  // Odds calibration line
  // ---------------------------------------------------------------------

  function binRangeText(bin) {
    return pct(bin.lo) + "–" + pct(bin.hi);
  }

  function renderOdds() {
    var bins = odds.bins || [];
    var html = "";
    html +=
      "<p>Launch-odds calibration: mean absolute error " +
      esc(num4(odds.mean_abs_calibration_error)) + " across 10 bins " +
      "(leave-one-out).</p>";
    function binsTable(list) {
      var t = "<table style=\"flex:1\"><thead><tr><th>Bin</th><th>n</th><th>Predicted</th><th>Actual</th></tr></thead><tbody>";
      list.forEach(function (bin) {
        t += "<tr><td>" + esc(binRangeText(bin)) + "</td><td>" + esc(fmtInt(bin.n)) + "</td><td>" + esc(pct(bin.predicted)) + "</td><td>" + esc(pct(bin.actual)) + "</td></tr>";
      });
      return t + "</tbody></table>";
    }
    html += "<div style=\"display:flex;gap:28px;align-items:flex-start\">" + binsTable(bins.slice(0, 5)) + binsTable(bins.slice(5)) + "</div>";
    setHtml("oddsline", html);
  }

  // ---------------------------------------------------------------------
  // Top five cards
  // ---------------------------------------------------------------------

  function topFiveCard(row) {
    var html = '<div data-rank="' + esc(row.rank) + '">';
    html += "<strong>#" + esc(row.rank) + "</strong>";
    html += "<h3>" + esc(row.name) + "</h3>";
    html += "<p>" + esc(catLabel(row.category)) + "</p>";
    html +=
      "<p><strong>" + esc(fmtBig(row.expected_value_usd)) +
      "</strong> expected</p>";
    html += "<p>Launch odds " + esc(pct(row.launch_odds)) + "</p>";
    html +=
      "<p>rank range " + esc(row.rank_lo) + "–" + esc(row.rank_hi) + "</p>";
    html += "<p>" + esc(row.slug) + "</p>";
    html += "</div>";
    return html;
  }

  function renderTopFive() {
    var top = rows.slice(0, 5);
    var html = "<h2>Top five by expected value</h2>";
    top.forEach(function (row) {
      html += topFiveCard(row);
    });
    var host = setHtml("topfive", html);
    if (host) {
      var cards = host.querySelectorAll("[data-rank]");
      Array.prototype.forEach.call(cards, function (card) {
        card.addEventListener("click", function () {
          var rank = Number(card.getAttribute("data-rank"));
          var row = findRowByRank(rank);
          if (row) {
            renderDetail(row);
          }
        });
      });
    }
  }

  function findRowByRank(rank) {
    for (var i = 0; i < rows.length; i += 1) {
      if (rows[i].rank === rank) {
        return rows[i];
      }
    }
    return null;
  }

  // ---------------------------------------------------------------------
  // Filter state and category select
  // ---------------------------------------------------------------------

  var state = {
    search: "",
    category: "",
    watchlistOnly: false,
    lane: "board"
  };

  // Category options from board rows, alphabetical; null uses __null__.
  function populateCategories() {
    var select = el("catselect");
    if (!select) {
      return;
    }
    var seen = {};
    var names = [];
    var hasNull = false;
    rows.forEach(function (row) {
      if (row.category === null || row.category === undefined) {
        hasNull = true;
      } else if (!seen[row.category]) {
        seen[row.category] = true;
        names.push(row.category);
      }
    });
    names.sort(function (a, b) {
      return String(a).localeCompare(String(b));
    });

    var html = '<option value="">All categories</option>';
    names.forEach(function (name) {
      html +=
        '<option value="' + esc(name) + '">' + esc(name) + "</option>";
    });
    if (hasNull) {
      html += '<option value="__null__">(uncategorised)</option>';
    }
    select.innerHTML = html;
  }

  function matchesSearch(item) {
    if (!state.search) {
      return true;
    }
    var haystack = [
      item.name || "",
      item.slug || "",
      catLabel(item.category),
      item.category || ""
    ].join(" ").toLowerCase();
    return haystack.indexOf(state.search) !== -1;
  }

  function matchesCategory(row) {
    if (!state.category) {
      return true;
    }
    if (state.category === "__null__") {
      return row.category === null || row.category === undefined;
    }
    return row.category === state.category;
  }

  function filteredRows() {
    return rows.filter(function (row) {
      if (!matchesSearch(row)) {
        return false;
      }
      if (!matchesCategory(row)) {
        return false;
      }
      if (state.watchlistOnly && !row.on_watchlist) {
        return false;
      }
      return true;
    });
  }

  function filteredLanes() {
    return lanes.filter(function (lane) {
      if (lane.lane !== state.lane) {
        return false;
      }
      return matchesSearch(lane);
    });
  }

  // ---------------------------------------------------------------------
  // Board table
  // ---------------------------------------------------------------------

  function boardRowHtml(row) {
    var chainList = row.chains || [];
    var chains = chainList.slice(0, 4).join(", ") + (chainList.length > 4 ? " +" + (chainList.length - 4) + " more" : "");
    var smallLine =
      esc(row.slug) + " · " + esc(catLabel(row.category)) +
      (chains ? " · " + esc(chains) : "");
    var wlBadge = row.on_watchlist ? ' <span class="wl">WL</span>' : "";

    var html = '<tr data-rank="' + esc(row.rank) + '">';
    html +=
      "<td>" + esc(row.rank) + '<div class="range">' + esc(row.rank_lo) +
      "–" + esc(row.rank_hi) + "</div></td>";
    html +=
      "<td><strong>" + esc(row.name) + "</strong>" + wlBadge + "<br><span>" +
      smallLine + "</span></td>";
    html += "<td>" + esc(fmtBig(row.tvl_usd)) + "</td>";
    html += "<td>" + esc(pp(row.change_7d)) + "</td>";
    html +=
      "<td>" + esc(ratioX(row.comp_ratio)) + " · " + esc(fmtInt(row.comp_count)) +
      " peers</td>";
    html += "<td>" + esc(fmtBig(row.raw_implied_usd)) + "</td>";
    html += "<td>" + esc(pct(row.launch_odds)) + "</td>";
    html += "<td>" + esc(fmtBig(row.expected_value_usd)) + "</td>";
    html += "<td>" + esc(fmtMoney(row.ev_per_hour_usd)) + "</td>";
    html += "</tr>";
    html +=
      '<tr class="eq"><td colspan="9" class="eq">' + esc(row.equation) +
      "</td></tr>";
    return html;
  }

  function renderBoardTable() {
    var visible = filteredRows();
    var boardTotal = isNum(totals.board_rows) ? totals.board_rows : rows.length;

    var html = '<table class="board"><thead><tr>';
    html +=
      "<th>Rank</th><th>Protocol</th><th>TVL</th><th>7d</th><th>Comp</th>" +
      "<th>Implied</th><th>Odds</th><th>Expected</th><th>EV/hr</th>";
    html += "</tr></thead><tbody>";
    visible.forEach(function (row) {
      html += boardRowHtml(row);
    });
    html += "</tbody></table>";

    if (visible.length === 0) {
      html +=
        "<p>No board protocols match the current filters. Clear the " +
        "search text, choose All categories, or switch the watchlist " +
        "filter off to see the full board again.</p>";
    }
    html += "<p>Click any row for the factor build-up, peers, calibration bin, and farm plan.</p>";

    var host = setHtml("boardwrap", html);
    setText(
      "boardcount",
      "Showing " + visible.length + " of " + boardTotal
    );

    if (host) {
      var mainRows = host.querySelectorAll("tr[data-rank]");
      Array.prototype.forEach.call(mainRows, function (tr) {
        tr.addEventListener("click", function () {
          var rank = Number(tr.getAttribute("data-rank"));
          var row = findRowByRank(rank);
          if (row) {
            renderDetail(row);
          }
        });
      });
    }
  }

  // ---------------------------------------------------------------------
  // Lanes table (traded / set aside)
  // ---------------------------------------------------------------------

  function laneRowHtml(lane) {
    var symbol = lane.symbol ? esc(lane.symbol) : "—";
    var mcap = isNum(lane.mcap_usd) ? esc(fmtBig(lane.mcap_usd)) : "—";
    var ratio = isNum(lane.ratio) ? esc(ratioX(lane.ratio)) : "—";
    var html = "<tr>";
    html +=
      "<td><strong>" + esc(lane.name) + "</strong><br><span>" +
      esc(lane.slug) + "</span></td>";
    html += "<td>" + esc(catLabel(lane.category)) + "</td>";
    html += "<td>" + esc(fmtBig(lane.tvl_usd)) + "</td>";
    html += "<td>" + esc(lane.reason || "") + "</td>";
    html += "<td>" + symbol + "</td>";
    html += "<td>" + mcap + "</td>";
    html += "<td>" + ratio + "</td>";
    html += "</tr>";
    return html;
  }

  function renderLanesTable() {
    var visible = filteredLanes();
    var laneTotal =
      state.lane === "traded"
        ? isNum(totals.traded)
          ? totals.traded
          : visible.length
        : isNum(totals.aside)
          ? totals.aside
          : visible.length;

    var intro =
      state.lane === "traded"
        ? "Traded protocols already have a token and a market cap; they " +
          "form the ground truth the comp ratios are measured from, so " +
          "they never appear on the board."
        : "Set-aside protocols were scanned but excluded from pricing " +
          "for a recorded reason: an excluded category, a superseded " +
          "version, a wrapped or staked form, or an exchange product.";

    var html = "<p>" + esc(intro) + "</p>";
    html += '<table class="lanes"><thead><tr>';
    html +=
      "<th>Protocol</th><th>Category</th><th>TVL</th><th>Reason</th>" +
      "<th>Symbol</th><th>MCap</th><th>Ratio</th>";
    html += "</tr></thead><tbody>";
    visible.forEach(function (lane) {
      html += laneRowHtml(lane);
    });
    html += "</tbody></table>";

    if (visible.length === 0) {
      html +=
        "<p>No protocols in this lane match the current search text.</p>";
    }

    setHtml("boardwrap", html);
    setText("boardcount", "Showing " + visible.length + " of " + laneTotal);
  }

  function renderTable() {
    if (state.lane === "traded" || state.lane === "aside") {
      renderLanesTable();
    } else {
      renderBoardTable();
    }
  }

  // ---------------------------------------------------------------------
  // Detail panel: factor build-up and calibration (left column)
  // ---------------------------------------------------------------------

  // Log-scaled bar widths: log10 values, 0.5 padding, clamped 2–100%.
  function factorStages(row) {
    var stages = [
      { label: "TVL", value: row.tvl_usd },
      { label: "Base = TVL x comp", value: row.base_value_usd },
      { label: "After terms", value: row.raw_implied_usd },
      { label: "Expected = raw x odds", value: row.expected_value_usd }
    ];
    var logs = stages
      .map(function (s) {
        return isNum(s.value) && s.value > 0 ? Math.log10(s.value) : null;
      })
      .filter(function (v) {
        return v !== null;
      });
    var minLog = logs.length ? Math.min.apply(null, logs) - 0.5 : 0;
    var maxLog = logs.length ? Math.max.apply(null, logs) + 0.5 : 1;
    var span = maxLog - minLog || 1;

    return stages.map(function (stage) {
      var width = 2;
      if (isNum(stage.value) && stage.value > 0) {
        width = clamp(((Math.log10(stage.value) - minLog) / span) * 100, 2, 100);
      }
      return { label: stage.label, value: stage.value, width: width };
    });
  }

  function factorBuildupHtml(row) {
    var stages = factorStages(row);
    var html = "<h3>Factor build-up</h3>";
    stages.forEach(function (stage, index) {
      var note = "";
      if (index === 1) {
        note = " (" + ratioX(row.comp_ratio) + " · " + fmtInt(row.comp_count) + " peers)";
      }
      if (index === 2) {
        note = " (" + keptFactorsText(row) + ")";
      }
      if (index === 3) {
        note = " (odds " + pct(row.launch_odds) + ")";
      }
      html += '<div class="fbrow">';
      html += "<span>" + esc(stage.label) + "</span>";
      html +=
        '<span><span class="fvalue" style="width:' +
        stage.width.toFixed(1) + '%"></span></span>';
      html += "<span>" + esc(fmtBig(stage.value)) + esc(note) + "</span>";
      html += "</div>";
    });

    var dropped = droppedFactorsText(row);
    if (dropped) {
      html +=
        "<p>Dropped terms (computed for the ablation, not applied): " +
        esc(dropped) + ". Removing either dropped term did not worsen " +
        "held-out error on both tests, so the shipped value ignores " +
        "them.</p>";
    }
    return html;
  }

  function calibrationHtml(row) {
    var bins = odds.bins || [];
    var subjectBin = clamp(Math.floor((row.launch_odds || 0) * 10), 0, 9);
    var html = "<h3>Odds calibration (subject bin highlighted)</h3>";
    html +=
      "<p>This protocol's launch odds of " + esc(pct(row.launch_odds)) +
      " fall in bin " + esc(subjectBin + 1) + " of 10. The highlighted " +
      "row is the leave-one-out track record for held-out protocols " +
      "whose forecasts landed in the same bin.</p>";
    html += '<table class="calib"><thead><tr>';
    html += "<th>Bin</th><th>n</th><th>Predicted</th><th>Actual</th>";
    html += "</tr></thead><tbody>";
    bins.forEach(function (bin, index) {
      var hi = index === subjectBin ? ' data-hi="1"' : "";
      html += "<tr>";
      html += "<td" + hi + ">" + esc(binRangeText(bin)) + "</td>";
      html += "<td" + hi + ">" + esc(fmtInt(bin.n)) + "</td>";
      html += "<td" + hi + ">" + esc(pct(bin.predicted)) + "</td>";
      html += "<td" + hi + ">" + esc(pct(bin.actual)) + "</td>";
      html += "</tr>";
    });
    html += "</tbody></table>";
    return html;
  }

  function detailLeftHtml(row) {
    var chains = (row.chains || []).join(", ");
    var listedText = row.listed_at ? String(row.listed_at) : "listing date n/a";
    var ageText = isNum(row.age_days)
      ? "age " + fmtInt(row.age_days) + " days"
      : "age n/a";
    var metaLine =
      esc(row.slug) + " · " + esc(catLabel(row.category)) +
      (chains ? " · " + esc(chains) : "") + " · " + esc(listedText) +
      " · " + esc(ageText);
    var wlBadge = row.on_watchlist ? ' <span class="wl">WL</span>' : "";

    var html = "<div>";
    html += '<button type="button" data-close-detail="1">Close detail</button>';
    html += "<h2>#" + esc(row.rank) + " " + esc(row.name) + wlBadge + "</h2>";
    html += "<p>" + metaLine + "</p>";
    html +=
      "<p>Bootstrap rank range (" + esc(fmtInt(bootstrap.replicates)) +
      " replicates): " + esc(row.rank_lo) + "–" + esc(row.rank_hi) +
      " — point rank #" + esc(row.rank) + "</p>";
    html += '<div class="eq">' + esc(row.equation) + "</div>";
    html += factorBuildupHtml(row);
    html += calibrationHtml(row);
    html += "</div>";
    return html;
  }

  // Detail right column: category context, peers, scatter, farm plan.
  function categoryContextHtml(row) {
    var same = rows.filter(function (r) { return sameCategory(r.category, row.category); });
    var sorted = same.slice().sort(function (a, b) { return b.expected_value_usd - a.expected_value_usd; });
    var pos = 0;
    sorted.forEach(function (r, i) { if (r.slug === row.slug) { pos = i + 1; } });
    var tradedRatios = lanes.filter(function (l) {
      return l.lane === "traded" && sameCategory(l.category, row.category) && isNum(l.ratio);
    }).map(function (l) { return Math.min(10, Math.max(0.01, l.ratio)); });
    var med = median(tradedRatios);
    var medText = med !== null ? ratioX(med) : ratioX(row.comp_ratio) + " (comp ratio; no traded median in category)";
    var combined = same.reduce(function (sum, r) { return sum + (isNum(r.expected_value_usd) ? r.expected_value_usd : 0); }, 0);
    var html = "<h3>Category context</h3><ul>";
    html += "<li>Position: " + esc(pos) + " of " + esc(same.length) + " in " + esc(catLabel(row.category)) + " by expected value</li>";
    html += "<li>Median traded ratio in category (winsorized): " + esc(medText) + "</li>";
    html += "<li>Global ratio: " + esc(num4(model.global_ratio)) + "</li>";
    html += "<li>Comp ratio used: " + esc(ratioX(row.comp_ratio)) + " · " + esc(fmtInt(row.comp_count)) + " peers · " + esc(row.comp_source || "") + "</li>";
    html += "<li>Combined expected in category: " + esc(fmtBig(combined)) + "</li>";
    html += "<li>TVL " + esc(fmtBig(row.tvl_usd)) + " · 7d " + esc(pp(row.change_7d)) + " · odds " + esc(pct(row.launch_odds)) + "</li>";
    html += "</ul>";
    return html;
  }

  function peersHtml(row) {
    var peers = (row.peers || []).slice(0, 3);
    var html = "<h3>Category peers</h3>";
    html += '<table class="peers"><thead><tr><th>Peer</th><th>TVL</th><th>MCap</th><th>Ratio</th></tr></thead><tbody>';
    peers.forEach(function (p) {
      html += "<tr><td><strong>" + esc(p.name) + "</strong><br><span>" + esc(p.slug) + "</span></td><td>" + esc(fmtBig(p.tvl_usd)) + "</td><td>" + esc(fmtBig(p.mcap_usd)) + "</td><td>" + esc(ratioX(p.ratio)) + "</td></tr>";
    });
    html += "</tbody></table>";
    html += "<p>Peers are traded protocols in the same category; their mcap/TVL ratios feed the winsorized median behind the comp ratio.</p>";
    return html;
  }

  function scatterHtml(row) {
    var W = 520, H = 340, L = 58, R = 14, T = 14, B = 42;
    var pw = W - L - R, ph = H - T - B;
    var pts = [];
    (row.peers || []).forEach(function (p) {
      if (isNum(p.tvl_usd) && isNum(p.mcap_usd) && p.tvl_usd > 0 && p.mcap_usd > 0) {
        pts.push({ x: Math.log10(p.tvl_usd), y: Math.log10(p.mcap_usd), name: p.name, subject: false });
      }
    });
    if (isNum(row.tvl_usd) && isNum(row.raw_implied_usd) && row.tvl_usd > 0 && row.raw_implied_usd > 0) {
      pts.push({ x: Math.log10(row.tvl_usd), y: Math.log10(row.raw_implied_usd), name: row.name, subject: true });
    }
    if (!pts.length) { return "<h3>Peer scatter</h3><p>No plottable peers.</p>"; }
    var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
    var xmin = Math.min.apply(null, xs) - 0.3, xmax = Math.max.apply(null, xs) + 0.3;
    var ymin = Math.min.apply(null, ys) - 0.3, ymax = Math.max.apply(null, ys) + 0.3;
    if (xmax - xmin < 0.6) { xmax += 0.3; xmin -= 0.3; }
    if (ymax - ymin < 0.6) { ymax += 0.3; ymin -= 0.3; }
    function X(v) { return L + ((v - xmin) / (xmax - xmin)) * pw; }
    function Y(v) { return T + ph - ((v - ymin) / (ymax - ymin)) * ph; }
    function f2(v) { return v.toFixed(1); }
    var guide = isNum(row.comp_ratio) && row.comp_ratio > 0 ? Math.log10(row.comp_ratio) : 0;
    var gx1 = xmin, gy1 = xmin + guide, gx2 = xmax, gy2 = xmax + guide;
    var html = "<h3>Peer scatter (log–log)</h3>";
    html += '<svg class="scatter" viewBox="0 0 520 340" width="520" height="340" role="img" aria-label="Peer scatter for ' + esc(row.name) + '">';
    html += '<defs><clipPath id="scatterclip"><rect x="' + L + '" y="' + T + '" width="' + pw + '" height="' + ph + '"/></clipPath></defs>';
    var i, tv, tx, ty;
    for (i = 0; i <= 3; i += 1) {
      tv = xmin + ((xmax - xmin) * i) / 3; tx = X(tv);
      html += '<line x1="' + f2(tx) + '" y1="' + T + '" x2="' + f2(tx) + '" y2="' + (T + ph) + '" stroke="currentColor" stroke-opacity="0.12"/>';
      html += '<text x="' + f2(tx) + '" y="' + (T + ph + 16) + '" text-anchor="middle" font-size="10">' + esc(fmtBig(Math.pow(10, tv))) + "</text>";
      tv = ymin + ((ymax - ymin) * i) / 3; ty = Y(tv);
      html += '<line x1="' + L + '" y1="' + f2(ty) + '" x2="' + (L + pw) + '" y2="' + f2(ty) + '" stroke="currentColor" stroke-opacity="0.12"/>';
      html += '<text x="' + (L - 6) + '" y="' + f2(ty + 3) + '" text-anchor="end" font-size="10">' + esc(fmtBig(Math.pow(10, tv))) + "</text>";
    }
    html += '<line x1="' + L + '" y1="' + (T + ph) + '" x2="' + (L + pw) + '" y2="' + (T + ph) + '" stroke="currentColor"/>';
    html += '<line x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + (T + ph) + '" stroke="currentColor"/>';
    html += '<g clip-path="url(#scatterclip)"><line x1="' + f2(X(gx1)) + '" y1="' + f2(Y(gy1)) + '" x2="' + f2(X(gx2)) + '" y2="' + f2(Y(gy2)) + '" stroke="#888" stroke-dasharray="5 4"/></g>';
    pts.forEach(function (p) {
      var cx = X(p.x), cy = Y(p.y);
      var flip = (cx - L) > 0.7 * pw;
      var anchor = flip ? "end" : "start";
      var lx = flip ? cx - 7 : cx + 7;
      var label = esc(truncate(p.name, 14));
      if (p.subject) {
        html += '<circle cx="' + f2(cx) + '" cy="' + f2(cy) + '" r="5.5" fill="#c0392b" data-subject="1"/>';
        html += '<text x="' + f2(lx) + '" y="' + f2(cy - 6) + '" text-anchor="' + anchor + '" font-size="11" data-subject="1">' + label + "</text>";
      } else {
        html += '<circle cx="' + f2(cx) + '" cy="' + f2(cy) + '" r="4" fill="#2e6da4"/>';
        html += '<text x="' + f2(lx) + '" y="' + f2(cy - 6) + '" text-anchor="' + anchor + '" font-size="11">' + label + "</text>";
      }
    });
    html += '<text x="' + f2(L + pw / 2) + '" y="335" text-anchor="middle" font-size="11">log10 TVL (USD)</text>';
    html += '<text x="14" y="' + f2(T + ph / 2) + '" text-anchor="middle" font-size="11" transform="rotate(-90 14 ' + f2(T + ph / 2) + ')">log10 market cap (USD)</text>';
    html += "</svg>";
    html += "<p>Dashed guide: mcap = TVL x comp ratio (" + esc(ratioX(row.comp_ratio)) + "). The subject sits at its TVL and raw implied value; peers sit at their real market caps.</p>";
    return html;
  }

  function farmHtml(row) {
    var effort = row.effort || {};
    var html = '<div class="farm">';
    html += "<h3>Farm plan — deposit " + esc(fmtMoney(row.deposit_usd)) + " · EV " + esc(fmtMoney(row.ev_per_hour_usd)) + "/hr</h3>";
    html += "<p>" + esc(effort.cost_text || "") + " · " + esc(effort.total_hours) + " h total · setup " + esc(effort.setup_minutes) + " min · weekly " + esc(effort.weekly_minutes) + " min · horizon " + esc(effort.horizon_weeks) + " weeks</p>";
    html += "<p>EV per hour assumes the farmer share recorded in the model (" + esc(pct(model.farmer_share_assumption)) + ") and spreads expected value over total effort hours. Deposit bands and gas follow the chain the protocol lives on.</p>";
    html += "<ol>";
    (row.farm_steps || []).forEach(function (step) { html += "<li>" + esc(step) + "</li>"; });
    html += "</ol></div>";
    return html;
  }

  function detailRightHtml(row) {
    return "<div>" + categoryContextHtml(row) + peersHtml(row) + scatterHtml(row) + farmHtml(row) + "</div>";
  }

  function renderDetail(row) {
    var host = el("detail");
    if (!host || !row) { return; }
    host.innerHTML = detailLeftHtml(row) + detailRightHtml(row);
    host.removeAttribute("hidden");
    var closeBtn = host.querySelector("[data-close-detail]");
    if (closeBtn) {
      closeBtn.addEventListener("click", function () { host.setAttribute("hidden", ""); });
    }
    if (host.scrollIntoView) { host.scrollIntoView({ behavior: "smooth", block: "start" }); }
  }

  // Controls, query params, initial paint.
  function bindControls() {
    var search = el("search"), cat = el("catselect"), wl = el("wlonly"), lane = el("laneselect");
    if (search) { search.addEventListener("input", function () { state.search = search.value.trim().toLowerCase(); renderTable(); }); }
    if (cat) { cat.addEventListener("change", function () { state.category = cat.value; renderTable(); }); }
    if (wl) { wl.addEventListener("change", function () { state.watchlistOnly = !!wl.checked; renderTable(); }); }
    if (lane) { lane.addEventListener("change", function () { state.lane = lane.value; renderTable(); }); }
  }

  function applyQueryParams() {
    var params = new URLSearchParams(window.location.search);
    if (params.get("wl") === "1") {
      state.watchlistOnly = true;
      var wl = el("wlonly");
      if (wl) { wl.checked = true; }
    }
    var lane = params.get("lane");
    if (lane === "traded" || lane === "aside" || lane === "board") {
      state.lane = lane;
      var laneEl = el("laneselect");
      if (laneEl) { laneEl.value = lane; }
    }
    return params;
  }

  function init() {
    renderHeader();
    renderStrip();
    renderHeldout();
    renderValidation();
    renderOdds();
    renderTopFive();
    populateCategories();
    bindControls();
    var params = applyQueryParams();
    renderTable();
    var detailRank = params.get("detail");
    if (detailRank) {
      var row = findRowByRank(Number(detailRank));
      if (row) { renderDetail(row); }
    }
  }

  init();
})();

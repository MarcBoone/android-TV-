/* Gezinsagenda. Bewust ouderwets JavaScript: sommige TV's hebben een oude ingebouwde browser. */
(function () {
  var hub = window.Hub;
  function $(id) { return document.getElementById(id); }

  // ------------------------------------------------------------------ gezin
  // Wie bij een afspraak hoort, halen we uit de titel: "Voetbal Tobias", "Tandarts mama".
  var PEOPLE = [
    { id: "tobias", name: "Tobias", color: "#4fc3f7", words: ["tobias"] },
    { id: "david",  name: "David",  color: "#ffb74d", words: ["david"] },
    { id: "herma",  name: "Herma",  color: "#f48fb1", words: ["herma", "mama"] },
    { id: "marc",   name: "Marc",   color: "#81c784", words: ["marc", "papa"] },
    { id: "gezin",  name: "Gezin",  color: "#b39ddb", words: ["gezin", "iedereen", "allemaal"] }
  ];
  var BY_ID = {};
  PEOPLE.forEach(function (p) { BY_ID[p.id] = p; });

  var HOMEWORK = /huiswerk|toets|proefwerk|overhoring|werkstuk|spreekbeurt|\bso\b|\bleren\b/i;

  var DAYS = ["zo", "ma", "di", "wo", "do", "vr", "za"];
  var DAYS_LONG = ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"];
  var MONTHS = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
  var MONTHS_LONG = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus",
    "september", "oktober", "november", "december"];

  function two(n) { return (n < 10 ? "0" : "") + n; }
  function dayStart(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  // ------------------------------------------------------------------ schalen
  function fit() {
    var frame = $("frame");
    frame.scrollLeft = 0; frame.scrollTop = 0;
    var w = frame.clientWidth, h = frame.clientHeight;
    if (!w || !h) return;
    var k = Math.min(w / 1920, h / 1080);
    var t = "translate(" + (w - 1920 * k) / 2 + "px," + (h - 1080 * k) / 2 + "px) scale(" + k + ")";
    $("stage").style.webkitTransform = t; $("stage").style.transform = t;
    var m = navigator.userAgent.match(/Chrome\/(\d+)/);
    $("debug").textContent = w + "x" + h + " · dpr " + (window.devicePixelRatio || 1) +
      " · schaal " + k.toFixed(2) + " · Chrome " + (m ? m[1] : "?");
  }
  fit();
  window.addEventListener("resize", fit);
  window.addEventListener("load", fit);
  setTimeout(fit, 500);

  window.onerror = function (msg) { $("debug").textContent += " · fout: " + msg; };

  // ------------------------------------------------------------------ instellingen
  function getConfig(k) {
    if (hub && hub.getConfig) return hub.getConfig(k);
    try { return localStorage.getItem(k) || ""; } catch (e) { return ""; }
  }
  function setConfig(k, v) {
    if (hub && hub.setConfig) hub.setConfig(k, v);
    else try { localStorage.setItem(k, v); } catch (e) { }
  }

  // "Herma: https://..." -> { owner: "herma", url: "https://..." }
  function calendars() {
    var out = [];
    getConfig("calendars").split(/\n/).forEach(function (line) {
      line = line.trim();
      if (!line) return;
      var m = /^([^:]+?)\s*:\s*((?:https?|webcal):\/\/\S+)$/i.exec(line);
      var owner = null, url = line;
      if (m && !/^(https?|webcal)$/i.test(m[1])) {
        url = m[2];
        var who = m[1].toLowerCase();
        PEOPLE.forEach(function (p) { if (p.words.indexOf(who) >= 0 || p.id === who) owner = p.id; });
      }
      if (/^(https?|webcal):\/\//i.test(url)) out.push({ url: url, owner: owner });
    });
    return out;
  }

  // ------------------------------------------------------------------ agenda ophalen
  var feeds = {};          // url -> { text, ok, error }
  var pending = {};        // id -> callback
  var seq = 0;
  // De app meldt dat er via de telefoon nieuwe agenda-links zijn opgeslagen.
  window.__hubConfigChanged = function () {
    feeds = {};
    if (view === "settings") history.back(); else render();
    refresh();
  };
  window.__hubFetchDone = function (id, ok, text) {
    var cb = pending[id];
    delete pending[id];
    if (cb) cb(ok, text);
  };

  function fetchText(url, cb) {
    if (hub && hub.fetchText) {
      var id = "f" + (++seq);
      pending[id] = cb;
      hub.fetchText(id, url);
    } else {
      cb(false, "alleen in de TV-app");
    }
  }

  function refresh() {
    var cals = calendars();
    if (!cals.length) { render(); return; }
    var left = cals.length;
    cals.forEach(function (c) {
      fetchText(c.url, function (ok, text) {
        if (ok && text.indexOf("BEGIN:VCALENDAR") >= 0) feeds[c.url] = { text: text, ok: true };
        else feeds[c.url] = { text: feeds[c.url] ? feeds[c.url].text : "", ok: false,
                              error: ok ? "geen agenda gevonden op dit adres" : text };
        if (--left === 0) {
          var n = new Date();
          $("status").textContent = "Bijgewerkt om " + two(n.getHours()) + ":" + two(n.getMinutes());
          render();
        }
      });
    });
  }

  // ------------------------------------------------------------------ afspraken
  function who(ev, owner) {
    var title = ev.title, found = [];
    PEOPLE.forEach(function (p) {
      p.words.forEach(function (w) {
        var re = new RegExp("(^|[^a-zà-ÿ])" + w + "(?=$|[^a-zà-ÿ])", "i");
        if (re.test(title)) {
          if (found.indexOf(p.id) < 0) found.push(p.id);
          title = title.replace(re, "$1");
        }
      });
    });
    // Losse leestekens die overblijven na het weghalen van de naam opruimen.
    title = title.replace(/\s{2,}/g, " ").replace(/^[\s:,\-–]+|[\s:,\-–]+$/g, "").replace(/\(\s*\)/g, "")
      .replace(/\s+([:,])/g, "$1").replace(/^[\s:,\-–]+|[\s:,\-–]+$/g, "");
    if (!found.length) found.push(owner || "gezin");
    return { people: found, title: title || ev.title };
  }

  function demoEvents(from) {
    function at(dayOffset, h, m, title, dur) {
      var s = addDays(from, dayOffset); s.setHours(h, m || 0);
      return { title: title, start: s, end: new Date(s.getTime() + (dur || 60) * 60000), allDay: false };
    }
    function allDay(dayOffset, title) {
      var s = addDays(from, dayOffset);
      return { title: title, start: s, end: addDays(s, 1), allDay: true };
    }
    return [
      at(0, 16, 0, "Voetbal Tobias", 90), at(2, 16, 0, "Voetbal Tobias", 90), at(5, 9, 30, "Wedstrijd Tobias", 120),
      allDay(1, "Huiswerk David: wiskunde H3"), at(3, 13, 0, "Toets aardrijkskunde David"),
      at(1, 15, 30, "Zwemles David", 45), at(4, 15, 30, "Zwemles David", 45),
      allDay(2, "Huiswerk Tobias: lezen"),
      at(0, 19, 30, "Yoga mama"), at(3, 10, 0, "Tandarts Herma"), at(1, 20, 0, "Vergadering papa"),
      at(4, 18, 0, "Padel Marc"), at(5, 18, 0, "Etentje oma (iedereen)", 180), at(6, 11, 0, "Verjaardag opa (gezin)", 240)
    ];
  }

  // Alle afspraken per persoon per dag: { persoonId: { dagIndex: [items] } }
  function collect(from, days) {
    var to = addDays(from, days);
    var cals = calendars(), list = [], demo = false;
    if (!cals.length) {
      demo = true;
      demoEvents(from).forEach(function (e) { list.push({ ev: e, owner: null }); });
    } else {
      cals.forEach(function (c) {
        var f = feeds[c.url];
        if (!f || !f.text) return;
        try {
          ICal.events(f.text, from, to).forEach(function (e) { list.push({ ev: e, owner: c.owner }); });
        } catch (err) { f.ok = false; f.error = "kon agenda niet lezen"; }
      });
    }
    var grid = {};
    PEOPLE.forEach(function (p) { grid[p.id] = {}; });
    list.forEach(function (item) {
      var e = item.ev, w = who(e, item.owner);
      for (var i = 0; i < days; i++) {
        var ds = addDays(from, i), de = addDays(from, i + 1);
        if (e.start < de && (e.end > ds || (e.end - e.start === 0 && e.start >= ds))) {
          w.people.forEach(function (pid) {
            (grid[pid][i] = grid[pid][i] || []).push({ ev: e, title: w.title, first: e.start >= ds });
          });
        }
      }
    });
    return { grid: grid, demo: demo };
  }

  function evHtml(item, color) {
    var e = item.ev, t = "";
    if (!e.allDay && item.first) t = two(e.start.getHours()) + ":" + two(e.start.getMinutes());
    var icon = HOMEWORK.test(e.title) ? "📚 " : "";
    return '<div class="ev" style="border-color:' + color + '">' +
      (t ? '<span class="t">' + t + "</span>" : "") + icon + esc(item.title) + "</div>";
  }

  // ------------------------------------------------------------------ weergave
  var view = "week", personId = null, lastFocusRow = null;
  var weekOffset = 0;   // 0 = deze week, -1 = vorige, 1 = volgende

  function mondayOf(d) { return addDays(dayStart(d), -((d.getDay() + 6) % 7)); }
  function isoWeek(d) {
    var t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 3 - ((d.getDay() + 6) % 7));
    var jan4 = new Date(t.getFullYear(), 0, 4);
    return 1 + Math.round(((t - jan4) / 86400000 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
  }
  function sameDay(a, b) { return a.getTime() === b.getTime(); }
  function dayLabel(d, today, long) {
    var name = (long ? DAYS_LONG : DAYS)[d.getDay()] + " " + d.getDate() + " " + MONTHS[d.getMonth()];
    return sameDay(d, today) ? "Vandaag · " + name : name;
  }
  function weekTitle(monday, weeks) {
    var last = addDays(monday, 7 * weeks - 1);
    var rel = weekOffset === 0 ? "deze week" : weekOffset === -1 ? "vorige week" : weekOffset === 1 ? "volgende week"
      : weekOffset > 0 ? "over " + weekOffset + " weken" : Math.abs(weekOffset) + " weken geleden";
    return "Week " + isoWeek(monday) + (weeks > 1 ? "–" + isoWeek(last) : "") + " · " +
      monday.getDate() + " " + MONTHS[monday.getMonth()] + " – " + last.getDate() + " " + MONTHS[last.getMonth()] +
      ' <span class="rel' + (weekOffset ? " away" : "") + '">(' + rel + ")</span>";
  }

  function render() {
    var now = new Date(), today = dayStart(now);
    var cals = calendars();
    var errors = cals.filter(function (c) { return feeds[c.url] && !feeds[c.url].ok; });
    var notice = "";
    if (!cals.length) notice = "Dit is een voorbeeld. Koppel jullie Google Agenda via het tandwiel (rechtsonder).";
    else if (errors.length) notice = errors.length + " agenda('s) konden niet geladen worden: " +
      esc(feeds[errors[0].url].error || "onbekende fout");
    $("notice").innerHTML = notice;
    $("notice").style.display = notice ? "block" : "none";

    var monday = addDays(mondayOf(today), 7 * weekOffset);
    $("thisWeek").style.display = weekOffset ? "" : "none";
    if (view === "week") renderWeek(monday, today);
    if (view === "person") renderPerson(monday, today);
  }

  function renderWeek(monday, today) {
    var data = collect(monday, 7).grid;
    var h = '<div class="wtitle">' + weekTitle(monday, 1) + '</div><div class="wrow head"><div></div>';
    for (var i = 0; i < 7; i++) {
      var d = addDays(monday, i);
      h += '<div class="dayhead' + (sameDay(d, today) ? " today" : "") + '">' + dayLabel(d, today) + "</div>";
    }
    h += "</div>";
    PEOPLE.forEach(function (p) {
      h += '<div class="wrow" tabindex="0" data-person="' + p.id + '">' +
        '<div class="name"><span class="dot" style="background:' + p.color + '"></span>' + p.name + "</div>";
      for (var i = 0; i < 7; i++) {
        var items = data[p.id][i] || [];
        var d = addDays(monday, i);
        h += '<div class="cell' + (sameDay(d, today) ? " today" : d < today ? " past" : "") + '">';
        var max = 4;
        items.slice(0, items.length > max ? max - 1 : max).forEach(function (it) { h += evHtml(it, p.color); });
        if (items.length > max) h += '<div class="more">+' + (items.length - max + 1) + " meer</div>";
        h += "</div>";
      }
      h += "</div>";
    });
    var focusedPerson = document.activeElement && document.activeElement.getAttribute &&
      document.activeElement.getAttribute("data-person");
    $("week").innerHTML = h;
    var again = focusedPerson || lastFocusRow;
    if (again && (!document.activeElement || document.activeElement === document.body || focusedPerson)) {
      var el = document.querySelector('.wrow[data-person="' + again + '"]');
      if (el) focusEl(el);
    }
  }

  function renderPerson(monday, today) {
    var p = BY_ID[personId];
    if (!p) { go(""); return; }
    var data = collect(monday, 14).grid[p.id];
    var h = '<h2 id="ptitle" tabindex="0"><span class="dot" style="background:' + p.color + '"></span>' + p.name +
      '<span class="wsub">' + weekTitle(monday, 2) + '</span>' +
      '<span class="hint">◀ ▶ ander gezinslid · Terug: hele gezin</span></h2><div class="pgrid">';
    for (var i = 0; i < 14; i++) {
      var d = addDays(monday, i);
      h += '<div class="pday' + (sameDay(d, today) ? " today" : d < today ? " past" : "") + '"><h3>' +
        dayLabel(d, today, true) + "</h3>";
      var items = data[i] || [];
      if (!items.length) h += '<div class="empty">—</div>';
      items.forEach(function (it) { h += evHtml(it, p.color); });
      h += "</div>";
    }
    $("person").innerHTML = h + "</div>";
  }

  function changeWeek(delta) {
    weekOffset = delta === 0 ? 0 : weekOffset + delta;
    render();
  }

  function show(v) {
    view = v;
    ["week", "person", "settings"].forEach(function (id) {
      $(id).className = "view" + (id === v ? " on" : "");
    });
    $("title").textContent = v === "settings" ? "Instellingen" : "Gezinsagenda";
    document.querySelector("footer").style.display = v === "settings" ? "none" : "flex";
  }

  // Navigatie via het #-deel van het adres, zodat de Terug-knop van de afstandsbediening werkt.
  function go(hash) { location.hash = hash; }
  function route() {
    var hsh = location.hash.replace(/^#/, "");
    if (hsh.indexOf("p=") === 0) {
      personId = hsh.substring(2);
      show("person"); render();
      if ($("ptitle")) focusEl($("ptitle"));
    } else if (hsh === "instellingen") {
      show("settings");
      $("links").value = getConfig("calendars");
      var info = null;
      try { info = hub && hub.setupInfo ? JSON.parse(hub.setupInfo()) : null; } catch (e) { }
      if (info && info.url) {
        var link = info.url + "/?code=" + info.code;
        var qr = "";
        try {
          var q = qrcode(0, "M"); q.addData(link); q.make();
          qr = '<div class="qr">' + q.createSvgTag({ cellSize: 8, margin: 2, scalable: true }) + "</div>";
        } catch (e) { }
        $("phone").innerHTML = qr + "<div><b>Scan deze QR-code met je telefoon</b><br>" +
          "(op dezelfde wifi als de TV), plak de agenda-link en kies Opslaan.<br>" +
          '<span class="small">Of open ' + esc(info.url) + " en vul code " + esc(info.code) + " in.</span></div>";
      } else {
        $("phone").innerHTML = hub && !hub.setupInfo
          ? "Werk de app eerst bij (knop onderaan) om dit vanaf je telefoon te kunnen doen."
          : "Geen netwerkadres gevonden: is de TV verbonden met wifi?";
      }
      $("saveStatus").textContent = "";
      focusEl($("cancel"));   // niet het tekstvak, anders schuift het TV-toetsenbord meteen in beeld
    } else {
      show("week"); render();
      var row = document.querySelector('.wrow[data-person="' + (lastFocusRow || "tobias") + '"]') ||
                document.querySelector(".wrow[tabindex]");
      if (row) focusEl(row);
    }
  }
  window.addEventListener("hashchange", route);

  // ------------------------------------------------------------------ klok
  function tick() {
    var n = new Date();
    $("clock").textContent = two(n.getHours()) + ":" + two(n.getMinutes());
    $("date").textContent = DAYS_LONG[n.getDay()] + " " + n.getDate() + " " + MONTHS_LONG[n.getMonth()];
  }
  var lastDay = new Date().getDate();
  setInterval(function () {
    tick();
    if (new Date().getDate() !== lastDay) { lastDay = new Date().getDate(); render(); }
  }, 10000);
  tick();

  // ------------------------------------------------------------------ knoppen
  $("version").textContent = hub ? "App " + hub.appVersion() : "Browser-voorbeeld";
  $("update").onclick = function () { if (hub) hub.checkForUpdate(); };
  $("reload").onclick = function () { $("status").textContent = "Verversen…"; refresh(); };
  $("openSettings").onclick = function () { go("instellingen"); };
  $("prevWeek").onclick = function () { changeWeek(-1); };
  $("nextWeek").onclick = function () { changeWeek(1); };
  $("thisWeek").onclick = function () { changeWeek(0); };
  $("cancel").onclick = function () { history.back(); };
  $("save").onclick = function () {
    setConfig("calendars", $("links").value.trim());
    feeds = {};
    var n = calendars().length;
    $("saveStatus").textContent = n ? "Opgeslagen: " + n + " agenda('s). Laden…" : "Opgeslagen (geen agenda's).";
    refresh();
    setTimeout(function () { history.back(); }, 1200);
  };
  $("week").addEventListener("click", function (e) {
    var t = e.target;
    while (t && t !== this && !(t.getAttribute && t.getAttribute("data-person"))) t = t.parentNode;
    if (t && t !== this) { lastFocusRow = t.getAttribute("data-person"); go("p=" + lastFocusRow); }
  });

  if (hub && hub.lastCrash) {
    var crash = hub.lastCrash();
    if (crash) {
      $("crash").textContent = "De app is eerder vastgelopen. Maak een foto hiervan voor Claude:\n\n" + crash;
      $("crash").style.display = "block";
      setTimeout(function () { $("crash").style.display = "none"; }, 60000);
    }
  }

  // ------------------------------------------------------------------ afstandsbediening
  function focusables() {
    var sel = "#" + view + " [tabindex='0'], #" + view + " button, #" + view + " textarea, footer button";
    return Array.prototype.slice.call(document.querySelectorAll(sel))
      .filter(function (el) { return el.offsetParent !== null; });   // verborgen knoppen overslaan
  }
  function focusEl(el) {
    try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
    var fr = $("frame"); fr.scrollLeft = 0; fr.scrollTop = 0;
    if (el.getAttribute("data-person")) lastFocusRow = el.getAttribute("data-person");
  }
  var DIRS = { 37: [-1, 0], 38: [0, -1], 39: [1, 0], 40: [0, 1] };
  document.addEventListener("keydown", function (e) {
    if ($("crash").style.display === "block") { $("crash").style.display = "none"; e.preventDefault(); return; }
    var code = e.keyCode || { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Enter: 13 }[e.key];
    var d = DIRS[code];
    var cur = document.activeElement;
    if (cur && cur.tagName === "TEXTAREA" && d) {
      // In het tekstvak: alleen eruit als de cursor helemaal aan het begin of eind staat.
      var atEnd = cur.selectionStart >= cur.value.length, atStart = cur.selectionEnd === 0;
      if (!((code === 40 && atEnd) || (code === 38 && atStart))) return;
    }
    if (!d) {
      if (code === 13 && cur && cur.tagName !== "BUTTON" && cur.tagName !== "TEXTAREA" && cur.click) {
        e.preventDefault(); cur.click();
      }
      return;
    }
    e.preventDefault();
    if (view === "person" && (code === 37 || code === 39) && cur && cur.id === "ptitle") {
      // Links/rechts: naar het vorige/volgende gezinslid (zonder extra stap in de Terug-geschiedenis).
      var ids = PEOPLE.map(function (p) { return p.id; });
      var next = ids[(ids.indexOf(personId) + (code === 39 ? 1 : ids.length - 1)) % ids.length];
      lastFocusRow = next;
      location.replace("#p=" + next);
      return;
    }
    if (view === "week" && (code === 37 || code === 39) && cur && cur.getAttribute && cur.getAttribute("data-person")) {
      changeWeek(code === 39 ? 1 : -1);
      return;
    }
    if (view === "week" && code === 40 && cur && cur.getAttribute && cur.getAttribute("data-person") &&
        !(cur.nextElementSibling && cur.nextElementSibling.getAttribute("data-person"))) {
      focusEl($("prevWeek"));   // onderste rij -> eerste knop onderin
      return;
    }
    var list = focusables();
    if (!cur || cur === document.body || list.indexOf(cur) < 0) { if (list.length) focusEl(list[0]); return; }
    var c = cur.getBoundingClientRect(), cx = c.left + c.width / 2, cy = c.top + c.height / 2;
    var best = null, bestScore = Infinity;
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (el === cur) continue;
      var r = el.getBoundingClientRect(), dx = r.left + r.width / 2 - cx, dy = r.top + r.height / 2 - cy;
      if (dx * d[0] + dy * d[1] <= 10) continue;                 // ligt niet in de gekozen richting
      // Afstand tussen de randen: in de richting zelf, en opzij (0 als ze elkaar overlappen).
      var gapAlong = d[0] > 0 ? r.left - c.right : d[0] < 0 ? c.left - r.right
                   : d[1] > 0 ? r.top - c.bottom : c.top - r.bottom;
      var overlap = d[0] ? (r.top < c.bottom && r.bottom > c.top) : (r.left < c.right && r.right > c.left);
      var gapSide = overlap ? 0 : d[0] ? Math.max(r.top - c.bottom, c.top - r.bottom)
                                       : Math.max(r.left - c.right, c.left - r.right);
      // Links/rechts alleen binnen dezelfde "lijn" (bv. de knoppenbalk onderin).
      if (d[0] && !overlap) continue;
      var score = Math.max(gapAlong, 0) + 2 * gapSide + (overlap ? 0 : 100000)
        + 0.1 * Math.abs(dx * d[1] + dy * d[0]);                // bij gelijkspel: wat het meest recht ervoor ligt
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (best) focusEl(best);
  });

  // ------------------------------------------------------------------ start
  route();
  refresh();
  setInterval(refresh, 10 * 60 * 1000);
})();

/*
 * Kleine iCal-lezer (zoals Google Agenda die levert): losse en herhalende afspraken,
 * hele-dag-afspraken, uitzonderingen en verplaatste herhalingen.
 * Bewust ouderwets JavaScript zodat het ook op oudere TV-browsers werkt.
 */
var ICal = (function () {

  function unfold(text) {
    return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  }

  function unescapeText(v) {
    return v.replace(/\\n/gi, "\n").replace(/\\,/g, ",").replace(/\;/g, ";").replace(/\\\\/g, "\\");
  }

  // "DTSTART;TZID=Europe/Amsterdam:20261201T160000" -> { name, params, value }
  function parseLine(line) {
    var colon = -1, inQuote = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if (ch === '"') inQuote = !inQuote;
      else if (ch === ":" && !inQuote) { colon = i; break; }
    }
    if (colon < 0) return null;
    var head = line.substring(0, colon).split(";");
    var params = {};
    for (var j = 1; j < head.length; j++) {
      var eq = head[j].indexOf("=");
      if (eq > 0) params[head[j].substring(0, eq).toUpperCase()] = head[j].substring(eq + 1);
    }
    return { name: head[0].toUpperCase(), params: params, value: line.substring(colon + 1) };
  }

  // Tijden zonder "Z" behandelen we als lokale tijd: de TV staat in dezelfde tijdzone als het gezin.
  function parseDate(value, params) {
    var m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/.exec(value);
    if (!m) return null;
    var y = +m[1], mo = +m[2] - 1, d = +m[3];
    if (!m[4] || (params && params.VALUE === "DATE")) return { date: new Date(y, mo, d), allDay: true };
    var h = +m[4], mi = +m[5], s = +(m[6] || 0);
    if (m[7]) return { date: new Date(Date.UTC(y, mo, d, h, mi, s)), allDay: false };
    return { date: new Date(y, mo, d, h, mi, s), allDay: false };
  }

  function parseDuration(v) {
    var m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v);
    if (!m) return 0;
    var ms = ((+(m[2] || 0) * 7 + +(m[3] || 0)) * 86400 + +(m[4] || 0) * 3600 + +(m[5] || 0) * 60 + +(m[6] || 0)) * 1000;
    return m[1] === "-" ? -ms : ms;
  }

  function parseRule(v) {
    var r = {};
    var parts = v.split(";");
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].split("=");
      if (kv.length === 2) r[kv[0].toUpperCase()] = kv[1];
    }
    return r;
  }

  function key(d) { return d.getTime(); }

  var DAYCODES = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }

  // Alle begintijden van een herhalende afspraak die vóór 'to' vallen.
  function expand(start, rule, to) {
    var out = [];
    var freq = rule.FREQ, interval = +(rule.INTERVAL || 1);
    var count = rule.COUNT ? +rule.COUNT : Infinity;
    var until = rule.UNTIL ? parseDate(rule.UNTIL).date : null;
    if (until && /^\d{8}$/.test(rule.UNTIL)) until = addDays(until, 1);
    var end = until && until < to ? until : to;   // na dit moment hoeven we niet verder te zoeken
    var n = 0, guard = 0;

    function push(d) {
      if (d < start) return true;            // vóór de eerste keer: telt niet mee
      if (++n > count) return false;
      if (until && d > until) return false;
      if (d >= to) return false;
      out.push(d);
      return true;
    }

    if (freq === "WEEKLY") {
      var days = rule.BYDAY ? rule.BYDAY.split(",").map(function (x) { return DAYCODES[x.slice(-2)]; })
                            : [start.getDay()];
      days.sort(function (a, b) { return ((a + 6) % 7) - ((b + 6) % 7); });  // week begint op maandag
      var weekStart = addDays(start, -((start.getDay() + 6) % 7));
      while (guard++ < 2000) {
        for (var i = 0; i < days.length; i++) {
          var d = addDays(weekStart, (days[i] + 6) % 7);
          d.setHours(start.getHours(), start.getMinutes(), start.getSeconds(), 0);
          if (!push(d)) return out;
        }
        weekStart = addDays(weekStart, 7 * interval);
        if (weekStart > end) return out;
      }
      return out;
    }

    var cur = new Date(start.getTime());
    while (guard++ < 5000) {
      var d2 = new Date(cur.getTime());
      if (freq === "MONTHLY" && rule.BYDAY) {
        // bv. 1MO (eerste maandag) of -1FR (laatste vrijdag)
        var bm = /^(-?\d)?(\w\w)$/.exec(rule.BYDAY);
        if (bm) {
          var nth = +(bm[1] || 1), dow = DAYCODES[bm[2]];
          var first = new Date(cur.getFullYear(), cur.getMonth(), 1, start.getHours(), start.getMinutes());
          if (nth > 0) {
            d2 = addDays(first, (dow - first.getDay() + 7) % 7 + (nth - 1) * 7);
          } else {
            var last = new Date(cur.getFullYear(), cur.getMonth() + 1, 0, start.getHours(), start.getMinutes());
            d2 = addDays(last, -((last.getDay() - dow + 7) % 7));
          }
          if (d2.getMonth() !== cur.getMonth()) d2 = null;
        }
      }
      if (d2 && !push(d2)) return out;
      if (freq === "DAILY") cur.setDate(cur.getDate() + interval);
      else if (freq === "MONTHLY") cur.setMonth(cur.getMonth() + interval);
      else if (freq === "YEARLY") cur.setFullYear(cur.getFullYear() + interval);
      else return out;
      if (cur > end) return out;
    }
    return out;
  }

  /**
   * Leest een iCal-tekst en geeft alle afspraken die (deels) tussen from en to vallen:
   * [{ title, uid, start: Date, end: Date, allDay, description, location }]
   */
  function events(text, from, to) {
    var lines = unfold(text);
    var raw = [], cur = null, depth = 0;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (line === "BEGIN:VEVENT") { cur = { exdates: {} }; depth = 0; continue; }
      if (!cur) continue;
      if (line.indexOf("BEGIN:") === 0) { depth++; continue; }   // bv. VALARM
      if (line.indexOf("END:") === 0 && line !== "END:VEVENT") { depth--; continue; }
      if (line === "END:VEVENT") { raw.push(cur); cur = null; continue; }
      if (depth > 0) continue;
      var p = parseLine(line);
      if (!p) continue;
      switch (p.name) {
        case "SUMMARY": cur.title = unescapeText(p.value); break;
        case "DESCRIPTION": cur.description = unescapeText(p.value); break;
        case "LOCATION": cur.location = unescapeText(p.value); break;
        case "UID": cur.uid = p.value; break;
        case "STATUS": cur.status = p.value; break;
        case "DTSTART": cur.start = parseDate(p.value, p.params); break;
        case "DTEND": cur.end = parseDate(p.value, p.params); break;
        case "DURATION": cur.duration = parseDuration(p.value); break;
        case "RRULE": cur.rule = parseRule(p.value); break;
        case "RECURRENCE-ID": cur.recurrenceId = parseDate(p.value, p.params); break;
        case "EXDATE":
          var vals = p.value.split(",");
          for (var k = 0; k < vals.length; k++) {
            var ex = parseDate(vals[k], p.params);
            if (ex) cur.exdates[key(ex.date)] = true;
          }
          break;
      }
    }

    // Verplaatste of aangepaste losse keren van een herhaling.
    var overrides = {};
    raw.forEach(function (e) {
      if (e.recurrenceId && e.uid) overrides[e.uid + "|" + key(e.recurrenceId.date)] = true;
    });

    var out = [];
    raw.forEach(function (e) {
      if (!e.start || e.status === "CANCELLED") return;
      var len = e.end ? e.end.date - e.start.date : (e.duration || (e.start.allDay ? 86400000 : 0));
      var starts = e.rule && !e.recurrenceId
        ? expand(e.start.date, e.rule, to)
        : [e.start.date];
      starts.forEach(function (s) {
        if (e.rule && !e.recurrenceId) {
          if (e.exdates[key(s)] || overrides[e.uid + "|" + key(s)]) return;
        }
        var end = new Date(s.getTime() + len);
        if (end <= from && !(len === 0 && s >= from) || s >= to) return;
        out.push({
          title: e.title || "(zonder titel)", uid: e.uid || "",
          start: s, end: end, allDay: e.start.allDay,
          description: e.description || "", location: e.location || ""
        });
      });
    });
    out.sort(function (a, b) { return a.start - b.start || (b.allDay ? 1 : 0) - (a.allDay ? 1 : 0); });
    return out;
  }

  return { events: events };
})();

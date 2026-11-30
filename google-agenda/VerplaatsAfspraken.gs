/**
 * Gezinshub: afspraken van Google Home naar de juiste agenda verplaatsen.
 *
 * Google Home zet een afspraak die je inspreekt altijd in je eigen (hoofd)agenda.
 * Dit script kijkt elke 5 minuten in die agenda en verplaatst afspraken met een naam
 * in de titel naar de agenda van dat gezinslid:
 *
 *   "Tandarts Tobias"            -> agenda Tobias
 *   "Zwemles David"              -> agenda David
 *   "Kapper mama" / "... Herma"  -> agenda Herma
 *   "Etentje oma iedereen"       -> gezinsagenda (ook bij "gezin", "allemaal",
 *                                   of als er twee of meer namen in staan)
 *   "Padel papa" / zonder naam   -> blijft gewoon in jouw agenda
 *
 * De agenda's worden op naam gevonden ("Tobias", "David", "Herma", en voor het gezin een
 * agenda met "Gezin" of "Familie" in de naam). Heet een agenda anders, vul de naam dan
 * hieronder in bij AGENDA_NAMEN.
 *
 * INSTALLEREN (één keer):
 *  1. Ga naar https://script.google.com en kies "Nieuw project".
 *  2. Haal de voorbeeldcode weg en plak dit hele bestand erin. Sla op (Ctrl+S).
 *  3. Klik links bij "Services" op het plusje, kies "Google Calendar API" en klik "Toevoegen".
 *     Gebeurt er niets bij het plusje? Klik links op het tandwiel (Projectinstellingen), vink
 *     "appsscript.json-manifestbestand weergeven in editor" aan, ga terug naar de editor (<>),
 *     open appsscript.json en vervang alles door de inhoud van google-agenda/appsscript.json.
 *  4. Kies bovenaan de functie "controleer" en klik "Uitvoeren". Geef toestemming
 *     (bij "Google heeft deze app niet geverifieerd": Geavanceerd -> Ga naar ... -> Toestaan).
 *     Onderaan zie je welke agenda's gevonden zijn en wat er verplaatst zou worden.
 *     Er wordt dan nog niets verplaatst.
 *  5. Klopt het? Kies de functie "installeer" en klik "Uitvoeren". Klaar.
 *
 * Stoppen: kies de functie "stop" en klik "Uitvoeren".
 */

// Laat leeg om de agenda automatisch op naam te zoeken, of vul de exacte naam van de agenda in.
var AGENDA_NAMEN = {
  tobias: "",
  david: "",
  herma: "",
  gezin: ""
};

// Welke woorden in de titel bij wie horen (hetzelfde als op de TV).
var PERSONEN = [
  { id: "tobias", woorden: ["tobias"] },
  { id: "david",  woorden: ["david"] },
  { id: "herma",  woorden: ["herma", "mama"] },
  { id: "marc",   woorden: ["marc", "papa"] },          // blijft in jouw eigen agenda
  { id: "gezin",  woorden: ["gezin", "iedereen", "allemaal"] }
];

// Waar we op zoeken als AGENDA_NAMEN leeg is.
var ZOEK_OP = {
  tobias: ["tobias"],
  david:  ["david"],
  herma:  ["herma", "mama"],
  gezin:  ["gezin", "familie", "family", "iedereen"]
};

/** Stap 4: laat zien wat er zou gebeuren, zonder iets te verplaatsen. */
function controleer() {
  verplaats_(true);
}

/** Stap 5: elke 5 minuten automatisch laten draaien (en meteen één keer). */
function installeer() {
  stop();
  ScriptApp.newTrigger("verplaatsAfspraken").timeBased().everyMinutes(5).create();
  Logger.log("Geïnstalleerd: elke 5 minuten worden afspraken verplaatst.");
  verplaatsAfspraken();
}

/** Automatisch draaien uitzetten. */
function stop() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "verplaatsAfspraken") ScriptApp.deleteTrigger(t);
  });
  Logger.log("Automatisch verplaatsen staat uit.");
}

/** Wordt elke 5 minuten aangeroepen. */
function verplaatsAfspraken() {
  verplaats_(false);
}

// ---------------------------------------------------------------------------------------

function verplaats_(proef) {
  if (typeof Calendar === "undefined") {
    throw new Error("Voeg eerst de 'Google Calendar API' toe bij Services (stap 3).");
  }
  var agendas = zoekAgendas_(proef);
  var nu = new Date();
  var vanaf = new Date(nu.getTime() - 24 * 3600 * 1000);       // ook wat vandaag al begonnen is
  var tot = new Date(nu.getTime() + 400 * 24 * 3600 * 1000);   // ruim een jaar vooruit

  var pageToken, aantal = 0;
  do {
    var res = Calendar.Events.list("primary", {
      timeMin: vanaf.toISOString(),
      timeMax: tot.toISOString(),
      singleEvents: false,       // herhalende afspraken als geheel verplaatsen
      showDeleted: false,
      maxResults: 250,
      pageToken: pageToken
    });
    (res.items || []).forEach(function (ev) {
      if (ev.status === "cancelled" || ev.recurringEventId) return;  // losse keer uit een reeks
      if (ev.organizer && !ev.organizer.self) return;                 // uitnodiging van iemand anders
      var doel = doelVoor_(ev.summary || "");
      if (!doel) return;
      var agenda = agendas[doel];
      var wanneer = ev.start ? (ev.start.dateTime || ev.start.date) : "";
      if (!agenda) {
        Logger.log("Overgeslagen (geen agenda voor " + doel + "): " + ev.summary + " " + wanneer);
        return;
      }
      if (proef) {
        Logger.log("Zou verplaatsen naar " + agenda.naam + ": " + ev.summary + " " + wanneer);
      } else {
        try {
          Calendar.Events.move("primary", ev.id, agenda.id);
          Logger.log("Verplaatst naar " + agenda.naam + ": " + ev.summary + " " + wanneer);
        } catch (e) {
          Logger.log("Kon niet verplaatsen: " + ev.summary + " (" + e.message + ")");
        }
      }
      aantal++;
    });
    pageToken = res.nextPageToken;
  } while (pageToken);

  if (proef) Logger.log(aantal ? aantal + " afspraak/afspraken zouden verplaatst worden."
                               : "Er staat nu niets in jouw agenda dat verplaatst hoeft te worden.");
}

// Bij wie hoort deze titel? Geeft "tobias", "david", "herma", "gezin" of null (blijft staan).
function doelVoor_(titel) {
  var gevonden = [];
  PERSONEN.forEach(function (p) {
    p.woorden.forEach(function (w) {
      var re = new RegExp("(^|[^a-zà-ÿ])" + w + "(?=$|[^a-zà-ÿ])", "i");
      if (re.test(titel) && gevonden.indexOf(p.id) < 0) gevonden.push(p.id);
    });
  });
  if (gevonden.indexOf("gezin") >= 0 || gevonden.length >= 2) return "gezin";
  if (gevonden.length === 1 && gevonden[0] !== "marc") return gevonden[0];
  return null;
}

// Zoekt de agenda's van de gezinsleden op naam: { tobias: { id, naam }, ... }
function zoekAgendas_(proef) {
  var lijst = [], pageToken;
  do {
    var res = Calendar.CalendarList.list({ minAccessRole: "writer", pageToken: pageToken });
    (res.items || []).forEach(function (c) {
      if (!c.primary) lijst.push({ id: c.id, naam: c.summaryOverride || c.summary || "" });
    });
    pageToken = res.nextPageToken;
  } while (pageToken);

  var out = {};
  Object.keys(ZOEK_OP).forEach(function (id) {
    var vast = (AGENDA_NAMEN[id] || "").trim().toLowerCase();
    var match = null;
    if (vast) {
      match = lijst.filter(function (c) { return c.naam.trim().toLowerCase() === vast; })[0];
    } else {
      // Eerst een agenda die precies zo heet, anders een waar het woord in voorkomt.
      ZOEK_OP[id].forEach(function (w) {
        if (match) return;
        match = lijst.filter(function (c) { return c.naam.trim().toLowerCase() === w; })[0];
      });
      ZOEK_OP[id].forEach(function (w) {
        if (match) return;
        var re = new RegExp("(^|[^a-zà-ÿ])" + w + "(?=$|[^a-zà-ÿ])", "i");
        match = lijst.filter(function (c) { return re.test(c.naam); })[0];
      });
    }
    if (match) out[id] = match;
    if (proef) Logger.log(id + ": " + (match ? "agenda \"" + match.naam + "\"" : "GEEN agenda gevonden"));
  });
  return out;
}

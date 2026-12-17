/* The Pineywoods Ledger: weather bar and Weather page. Data: National Weather Service (api.weather.gov), loaded in the reader's browser. */
(function () {
  "use strict";
  var API = "https://api.weather.gov";
  var TOWNS = [
    { name: "Lufkin", lat: 31.3382, lon: -94.7291 },
    { name: "Nacogdoches", lat: 31.6035, lon: -94.6555 },
    { name: "Huntington", lat: 31.2774, lon: -94.5744 }
  ];
  var SEV = { Extreme: 0, Severe: 1, Moderate: 2, Minor: 3, Unknown: 4 };

  function store(kind) { try { return window[kind]; } catch (e) { return null; } }
  function cacheGet(kind, key, maxAgeMs) {
    var s = store(kind); if (!s) return null;
    try { var v = JSON.parse(s.getItem(key)); if (v && Date.now() - v.t < maxAgeMs) return v.d; } catch (e) {}
    return null;
  }
  function cacheSet(kind, key, data) {
    var s = store(kind); if (!s) return;
    try { s.setItem(key, JSON.stringify({ t: Date.now(), d: data })); } catch (e) {}
  }
  function get(url) {
    return fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function pt(t) { return t.lat.toFixed(4) + "," + t.lon.toFixed(4); }
  function mapLink(t) { return "https://forecast.weather.gov/MapClick.php?lat=" + t.lat + "&lon=" + t.lon; }

  // The points lookup rarely changes: keep it a week. Forecasts: 20 minutes. Alerts: always fresh.
  function forecastUrl(t) {
    var key = "pwl-wx-pt-" + t.name, hit = cacheGet("localStorage", key, 7 * 864e5);
    if (hit) return Promise.resolve(hit);
    return get(API + "/points/" + pt(t)).then(function (j) {
      var u = j.properties && j.properties.forecast; if (!u) throw new Error("no forecast url");
      cacheSet("localStorage", key, u); return u;
    });
  }
  function forecast(t) {
    var key = "pwl-wx-fc-" + t.name, hit = cacheGet("sessionStorage", key, 20 * 6e4);
    if (hit) return Promise.resolve(hit);
    return forecastUrl(t).then(get).then(function (j) {
      var p = (j.properties && j.properties.periods) || [];
      var d = { updated: j.properties.updateTime || j.properties.generatedAt || null,
        periods: p.slice(0, 7).map(function (x) {
          return { name: x.name, temp: x.temperature, unit: x.temperatureUnit, short: x.shortForecast, detail: x.detailedForecast };
        }) };
      if (!d.periods.length) throw new Error("no periods");
      cacheSet("sessionStorage", key, d); return d;
    });
  }
  function alerts() {
    return Promise.all(TOWNS.map(function (t) {
      return get(API + "/alerts/active?point=" + pt(t)).then(function (j) { return j.features || []; });
    })).then(function (lists) {
      var seen = {}, out = [];
      lists.forEach(function (l) { l.forEach(function (f) {
        var p = f.properties || {}; var id = p.id || f.id;
        if (!id || seen[id]) return; seen[id] = 1; out.push(p);
      }); });
      out.sort(function (a, b) {
        var wa = /Warning/.test(a.event) ? 0 : /Watch/.test(a.event) ? 1 : 2, wb = /Warning/.test(b.event) ? 0 : /Watch/.test(b.event) ? 1 : 2;
        return wa - wb || (SEV[a.severity] || 4) - (SEV[b.severity] || 4);
      });
      return out;
    });
  }
  function when(iso) {
    if (!iso) return "";
    var d = new Date(iso); if (isNaN(d)) return "";
    return d.toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", hour: "numeric", minute: "2-digit" });
  }
  function urgent(a) { return /Warning|Watch/.test(a.event || ""); }

  // ---------- the slim bar on every page ----------
  function bar(box) {
    var line = el("div", "wx-in");
    line.appendChild(el("span", "wx-label", "Weather"));
    box.textContent = ""; box.appendChild(line);
    var fail = function () {
      line.textContent = "";
      var a = el("a", "wx-more", "Weather from the National Weather Service \u2192"); a.href = "/weather/";
      line.appendChild(a);
    };
    Promise.all(TOWNS.map(function (t) { return forecast(t).catch(function () { return null; }); })).then(function (fs) {
      if (!fs.some(Boolean)) return fail();
      var first = fs.filter(Boolean)[0].periods[0].name;
      line.appendChild(el("span", "wx-when", first));
      TOWNS.forEach(function (t, i) {
        var f = fs[i]; if (!f) return;
        var p = f.periods[0], s = el("span", "wx-town");
        s.appendChild(el("b", null, t.name + " " + p.temp + "\u00b0"));
        s.appendChild(el("span", "wx-short", " " + p.short));
        line.appendChild(s);
      });
      var a = el("a", "wx-more", "Forecast \u2192"); a.href = "/weather/"; line.appendChild(a);
    });
    alerts().then(function (list) {
      var hot = list.filter(urgent); if (!hot.length) return;
      var top = hot[0], warn = el("a", "wx-alert");
      warn.href = "/weather/#alerts";
      var until = when(top.ends || top.expires);
      warn.textContent = "\u26a0 " + top.event + (until ? " until " + until : "") +
        (hot.length > 1 ? " (and " + (hot.length - 1) + " more)" : "") + ". Details \u2192";
      box.insertBefore(warn, box.firstChild);
    }).catch(function () {});
  }

  // ---------- the Weather page ----------
  function page(root) {
    var alertBox = root.querySelector("#alerts-list"), towns = root.querySelector("#towns");
    function drawAlerts() {
      alerts().then(function (list) {
        alertBox.textContent = "";
        if (!list.length) { alertBox.appendChild(el("p", "wx-none", "No active watches, warnings or advisories for Lufkin, Nacogdoches or Huntington right now.")); return; }
        list.forEach(function (a) {
          var c = el("div", "wx-card wx-alertcard" + (urgent(a) ? " hot" : ""));
          c.appendChild(el("h3", null, a.event || "Alert"));
          var meta = [a.areaDesc, a.severity && a.severity !== "Unknown" ? a.severity : "", (a.ends || a.expires) ? "Until " + when(a.ends || a.expires) : ""].filter(Boolean).join(" \u00b7 ");
          if (meta) c.appendChild(el("p", "wx-meta", meta));
          if (a.headline) c.appendChild(el("p", "wx-head", a.headline));
          if (a.description) c.appendChild(el("p", "wx-text", a.description));
          if (a.instruction) c.appendChild(el("p", "wx-text wx-do", a.instruction));
          alertBox.appendChild(c);
        });
      }).catch(function () {
        alertBox.textContent = "";
        var p = el("p", "wx-none", "Alerts didn't load. Check ");
        var a = el("a", null, "weather.gov"); a.href = "https://www.weather.gov/shv/"; p.appendChild(a); p.appendChild(document.createTextNode(" directly."));
        alertBox.appendChild(p);
      });
    }
    function drawTowns() {
      towns.textContent = "";
      TOWNS.forEach(function (t) {
        var c = el("div", "wx-card"); c.appendChild(el("h3", null, t.name));
        var body = el("div", "wx-body", "Loading\u2026"); c.appendChild(body);
        var src = el("p", "wx-meta"); var a = el("a", null, "Full forecast at weather.gov"); a.href = mapLink(t); src.appendChild(a); c.appendChild(src);
        towns.appendChild(c);
        forecast(t).then(function (f) {
          body.textContent = "";
          body.appendChild(el("p", "wx-detail", f.periods[0].name + ": " + f.periods[0].detail));
          var ul = el("ul", "wx-periods");
          f.periods.slice(1).forEach(function (p) {
            var li = el("li"); li.appendChild(el("b", null, p.name)); li.appendChild(el("span", "wx-t", p.temp + "\u00b0" + (p.unit || "")));
            li.appendChild(el("span", null, p.short)); ul.appendChild(li);
          });
          body.appendChild(ul);
          if (f.updated) body.appendChild(el("p", "wx-meta", "Forecast issued " + when(f.updated)));
        }).catch(function () { body.textContent = "The forecast didn't load. Use the weather.gov link below."; });
      });
    }
    drawAlerts(); drawTowns();
    setInterval(drawAlerts, 5 * 6e4);
  }

  function start() {
    var b = document.getElementById("wx"); if (b) bar(b);
    var p = document.getElementById("wx-page"); if (p) page(p);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();

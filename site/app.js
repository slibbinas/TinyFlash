// TinyFlash - vienas diegiklio puslapis visiems produktams. Produktas renkamas is kelio (/tinylaser),
// parametro ?product= arba korteliu; viskas, kas skiriasi tarp produktu, gyvena profiles/<id>.json.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var profiles = {}, order = [], cur = null, releases = [];
  var SIZES = { "4MB": 4 << 20, "8MB": 8 << 20, "16MB": 16 << 20 };

  // Zurnalas (V 2026-12-05, pagal Connect eilutes logika): [Copy log] kaireje, salia „Show log · N lines“; langelis po eilute.
  var logLines = 0;
  function log(msg) {
    var t = new Date().toTimeString().slice(0, 8);
    $("log").textContent += "[" + t + "] " + msg + "\n";
    $("log").scrollTop = $("log").scrollHeight;
    logLines++;
    $("logInfo").textContent = " · " + logLines + (logLines === 1 ? " line" : " lines");
  }
  // Naujas etapas (kitas produktas ar naujas prisijungimas, V 2026-12-05): zurnalas, „error“ ir eiluciu skaicius is naujo,
  // kad sena klaida neliktu prie naujo bandymo. Ankstesni irasus galima nusikopijuoti pries tai.
  function clearLog() {
    $("log").textContent = "";
    logLines = 0;
    $("logInfo").textContent = "";
    $("logErr").hidden = true;
    $("logBox").open = false;
    $("log").hidden = true;
  }
  // Klaida: zurnalas atsiveria pats ir nuslenka iki paskutines eilutes, eiluteje raudonas „error“.
  function logError() {
    $("logErr").hidden = false;
    $("logBox").open = true;
    $("log").hidden = false;
    $("log").scrollTop = $("log").scrollHeight;
    requestAnimationFrame(function () { $("log").scrollTop = $("log").scrollHeight; });
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function photo(p, cls) {
    return p.image ? '<img src="/' + esc(p.image) + '" alt="' + esc(p.name) + '">'
      : '<span class="ph ' + (cls || "") + '">photo<br>coming</span>';
  }

  // Kuris produktas: kelias /<id>, tada ?product=<id>.
  function wanted() {
    var seg = location.pathname.replace(/^\/+|\/+$/g, "").toLowerCase();
    if (profiles[seg]) return seg;
    var q = (new URLSearchParams(location.search).get("product") || "").toLowerCase();
    return profiles[q] ? q : null;
  }

  function drawPicker() {
    $("pick").innerHTML = order.map(function (id) {
      var p = profiles[id];
      var l = p.links || {}, a = [];
      if (l.home) a.push('<a href="' + esc(l.home) + '">About</a>');
      if (l.manual) a.push('<a href="' + esc(l.manual) + '">Manual</a>');
      a.push('<a href="https://github.com/' + esc(p.releases.repo) + '/releases">Releases</a>');
      if (l.issues) a.push('<a href="' + esc(l.issues) + '">Report a problem</a>');
      var on = !!(cur && cur.id === id);
      return '<li class="' + (on ? "on" : "") + '"><button type="button" role="radio" aria-checked="' + on + '" data-id="' + id + '">' +
        photo(p) + '<span><b>' + esc(p.name) + '</b><small>' + esc(p.tagline) + '</small>' +
        '<small class="spec">' + esc(p.chip) + ' · ' + esc(p.flash.size.replace("MB", " MB")) + ' flash · USB ' + esc(p.usb.bridge) + '</small></span></button>' +
        '<p class="links">' + a.join(" · ") + '</p></li>';
    }).join("");
  }

  // Kitas produktas = naujas etapas: nieko is ankstesnio (zurnalo, rezultato, failu, kopiju saraso, laidos,
  // „Stable/Beta“ ir „From a file“ pasirinkimo) nelieka. Ta pati kortele dar karta - nieko nekeicia.
  function select(id, push) {
    if (cur && cur.id === id) return;
    cur = profiles[id];
    clearLog();
    clearResult();
    slow = false;
    state(idleText());
    log("Selected " + cur.name + ".");
    if (buildsMissing[id]) log("Version list of " + cur.name + " is not published yet - versions are shown only for published releases.");
    document.querySelector('input[name="src"][value="release"]').checked = true;
    document.querySelector('input[name="ch"][value="stable"]').checked = true;
    $("srcFile").hidden = true; $("srcRelease").hidden = false;
    drawPicker();
    $("devWarn").hidden = !cur.warning;
    $("devWarn").textContent = cur.warning || "";
    var qs = cur.quickstart;
    $("devQs").hidden = !qs;
    $("devQs").innerHTML = qs ? "New to " + esc(cur.name) + '? <a href="' + esc(qs.url) + '">' + esc(qs.label) + " ›</a>" : "";
    document.querySelectorAll(".fsz").forEach(function (e) { e.textContent = cur.flash.size.replace("MB", " MB"); });
    $("fallback").innerHTML = (cur.fallbacks || []).length ? "Other ways to flash " + esc(cur.name) + ": " +
      cur.fallbacks.map(function (f) { return '<a href="' + esc(f[1]) + '">' + esc(f[0]) + "</a>"; }).join(" · ") + "." : "";
    document.title = cur.name + " firmware flasher - TinyOwl";
    $("bootHelp").hidden = !cur.bootTool;
    $("bootHelp").open = false;
    if (cur.bootTool) $("bootTool").href = "/" + cur.bootTool;
    $("devIcon").src = cur.icon ? "/" + cur.icon : "";
    $("devIcon").hidden = !cur.icon;
    $("devName").textContent = cur.name;
    if (push && location.protocol.indexOf("http") === 0) {
      var u = new URL(location.href);
      u.pathname = "/" + id;
      u.searchParams.delete("product");
      history.replaceState(null, "", u.href);
    }
    $("fwCheck").textContent = ""; $("bkCheck").textContent = ""; bkSeq++; bkOk = null;
    $("fwFile").value = ""; $("bkFiles").value = "";
    bkChosen = null; $("bkList").hidden = true; $("bkList").innerHTML = "";
    releases = [];
    labels();
    loadReleases();
  }

  // Laidu sarasas: api.github.com leidzia skaityti is narsykles (CORS *). Pacius failus imsim per tarpininka (W6).
  function loadReleases() {
    var repo = cur.releases.repo, asset = cur.releases.full.asset;
    $("relSel").innerHTML = "<option>Loading…</option>";
    $("relInfo").textContent = "";
    fetch("https://api.github.com/repos/" + repo + "/releases?per_page=50")
      .then(function (r) { if (!r.ok) throw new Error("GitHub " + r.status); return r.json(); })
      .then(function (list) {
        if (cur.releases.repo !== repo) return;
        releases = list.filter(function (r) { return !r.draft && r.assets.some(function (a) { return a.name === asset; }); });
        drawReleases();
      })
      .catch(function (e) {
        if (cur.releases.repo !== repo) return;
        releases = [];
        $("relSel").innerHTML = "<option>No releases yet</option>";
        labels();
        log("Releases of " + repo + ": " + e.message);
      });
  }
  function drawReleases() {
    var beta = document.querySelector('input[name="ch"]:checked').value === "beta";
    var list = releases.filter(function (r) { return r.prerelease === beta; });
    if (!list.length) {
      $("relSel").innerHTML = "<option>No " + (beta ? "beta" : "stable") + " releases yet</option>";
      $("relInfo").textContent = "";
      return;
    }
    $("relSel").innerHTML = list.map(function (r, i) {
      return '<option value="' + r.id + '">' + esc(r.tag_name) + " · " + r.published_at.slice(0, 10) + (i === 0 ? " (newest)" : "") + "</option>";
    }).join("");
    showRelease();
    labels();
  }
  function showRelease() {
    var r = releases.filter(function (x) { return String(x.id) === $("relSel").value; })[0];
    if (!r) return;
    var a = r.assets.filter(function (x) { return x.name === cur.releases.full.asset; })[0];
    $("relInfo").innerHTML = esc(a.name) + ", " + (a.size / 1048576).toFixed(2) + " MB · <a href=\"" + esc(r.html_url) + "\">What's new</a>";
  }

  // ESP32 atvaizdu atpazinimas: 0xE9 atvaizdo antraste (lusto ID 12-13 baitai), 0xAA50 skaidiniu lentele.
  // Arduino atvaizdu esp_app_desc_t neturi musu vardo ir versijos (ten „arduino-lib-builder“), tad versija
  // randama pagal ELF SHA-256 (esp_app_desc_t.app_elf_sha256, 0xB0 nuo programos pradzios) produkto builds.json,
  // o gamyklinis firmware - pagal profilio zyme (pvz. „Firmware:V1.0.6“).
  var builds = {};
  function hex(b) { return Array.prototype.map.call(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }
  function appDesc(b, off) {
    if (b[off] !== 0xE9) return null;
    var d = off + 0x20, a = { chipId: b[off + 12] | (b[off + 13] << 8) };
    if (b[d] === 0x32 && b[d + 1] === 0x54 && b[d + 2] === 0xCD && b[d + 3] === 0xAB) a.elfSha = hex(b.subarray(off + 0xB0, off + 0xD0));
    return a;
  }
  // Versiju sarasas kraunamas visiems produktams (kito produkto atvaizdui atpazinti), bet zurnale minimas tik pasirinkto.
  var buildsMissing = {};
  function loadBuilds() {
    order.forEach(function (id) {
      var u = profiles[id].identify && profiles[id].identify.builds;
      if (!u || builds[id]) return;
      builds[id] = {};
      fetch(u).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (m) { builds[id] = m; })
        .catch(function () { buildsMissing[id] = true; if (cur && cur.id === id) log("Version list of " + cur.name + " is not published yet - versions are shown only for published releases."); });
    });
  }
  // Kieno firmware: musu laidos (bet kurio produkto builds.json) arba gamyklinis pagal zyme.
  function whatFirmware(b, a) {
    var hit = null, txt = null;
    order.forEach(function (id) {
      var m = builds[id];
      if (!hit && a && a.elfSha && m && m[a.elfSha]) hit = { ours: id === cur.id, other: id !== cur.id, id: id, text: profiles[id].name + " " + m[a.elfSha] };
    });
    if (hit) return hit;
    order.forEach(function (id) {
      var v = profiles[id].identify && profiles[id].identify.vendor;
      if (hit || !v) return;
      txt = txt || new TextDecoder("latin1").decode(b);
      var m = new RegExp(v.marker).exec(txt);
      if (m) hit = { vendor: true, id: id, text: v.name + " " + (m[1] || "") };
    });
    return hit;
  }
  function mb(n) { return (n / 1048576).toFixed(2) + " MB"; }
  function fsz() { return cur.flash.size.replace("MB", " MB"); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
  // ESP atvaizdo vientisumas: segmentai telpa, XOR kontrolinis baitas (0xEF), pridetas SHA-256 (jei pazymetas 23 baite).
  // Bootloader'iui SHA netikrinamas: irasius gamyklini (Hanboost) jo antrastes baitai pakeisti, o SHA - ne.
  function imageOk(b, off, noSha) {
    var segs = b[off + 1], pos = off + 24, x = 0xEF;
    if (segs < 1 || segs > 16) return Promise.resolve(false);
    for (var i = 0; i < segs; i++) {
      if (pos + 8 > b.length) return Promise.resolve(false);
      var len = u32(b, pos + 4);
      pos += 8;
      if (pos + len > b.length) return Promise.resolve(false);
      for (var k = pos; k < pos + len; k++) x ^= b[k];
      pos += len;
    }
    pos = off + (((pos - off) + 1 + 15) & ~15);
    if (pos > b.length || b[pos - 1] !== x) return Promise.resolve(false);
    if (!b[off + 23] || noSha) return Promise.resolve(true);
    if (pos + 32 > b.length) return Promise.resolve(false);
    return crypto.subtle.digest("SHA-256", b.subarray(off, pos)).then(function (h) { return hex(new Uint8Array(h)) === hex(b.subarray(pos, pos + 32)); });
  }
  function inspect(b) {
    var max = SIZES[cur.flash.size];
    if (b.length > max) return Promise.resolve({ ok: false, msg: "Too big for " + cur.name + ": " + mb(b.length) + ", the flash is " + fsz() + "." });
    var full = b.length > 0x10000 && b[0x1000] === 0xE9 && b[0x8000] === 0xAA && b[0x8001] === 0x50;
    var off = full ? 0x10000 : 0, a = appDesc(b, off);
    if (!a) return Promise.resolve({ ok: false, msg: full ? "Full image without an app at 0x10000." : "Not an ESP32 firmware image." });
    return Promise.all([full ? imageOk(b, 0x1000, true) : true, imageOk(b, off)]).then(function (ok) {
      if (!ok[0] || !ok[1]) return { ok: false, msg: "The image is damaged or cut short (" + (ok[0] ? "app" : "bootloader") + " check failed)." };
      return full ? { ok: true, offset: 0, app: a, msg: "Full image (bootloader + partitions + app), written at 0x0. Erases WiFi and settings." }
        : { ok: true, offset: 0x10000, app: a, msg: "App image, written at 0x10000. Settings stay." };
    });
  }
  function describe(r, b) {
    var s = r.msg;
    if (!r.ok) return s;
    if (r.app.chipId !== 0) { r.ok = false; return s + " Built for another chip than " + cur.chip + "."; }
    var w = whatFirmware(b, r.app);
    if (w && w.vendor) { r.ok = false; return s + " This is the " + w.text + " - put it back from the Restore tab."; }
    if (w && w.other) { r.ok = false; return s + " This is " + w.text + ", not " + cur.name + " - pick " + profiles[w.id].name + " above."; }
    if (w) return s + " Contains " + w.text + ".";
    r.warn = true;
    return s + " Not a published " + cur.name + " release (own build?) - install only if you know what it is.";
  }
  function readFile(f) { return f.arrayBuffer().then(function (x) { return new Uint8Array(x); }); }

  var fwSeen = null; // paskutines failo patikros rezultatas: { f, r } - veiksmo eilutes santraukai
  function checkFw() {
    var f = $("fwFile").files[0], out = $("fwCheck");
    fwSeen = null;
    if (!f) { out.textContent = ""; return; }
    var pid = cur.id;
    readFile(f).then(function (b) {
      return inspect(b).then(function (r) {
        if (cur.id !== pid || $("fwFile").files[0] !== f) return;
        var s = describe(r, b);
        out.className = "check " + (!r.ok ? "bad" : r.warn ? "warn" : "ok");
        out.textContent = (!r.ok ? "✗ " : r.warn ? "! " : "✓ ") + f.name + ": " + s;
        log("File " + f.name + " (" + b.length + " B): " + s);
        fwSeen = { f: f, r: r };
        labels();
      });
    });
  }

  function sha256hex(b) {
    return crypto.subtle.digest("SHA-256", b).then(function (h) {
      return Array.prototype.map.call(new Uint8Array(h), function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
    });
  }
  // Kopijos patikra: dydis = flash dydis, SHA-256 = paso, ne kito produkto, MAC = prijungto irenginio (jei prijungta).
  // Grazina { ok, warn, msg, bytes, name, fw }; ta pacia naudoja ir rodymas, ir grazinimas.
  // ---- Kopijos pasirinkimas: aplankas su kopiju sarasu (V 2026-12-05: du failus zymeti su Ctrl - neaisku) ----
  // Narsykle is vieno pasirinkto failo gretimo neperskaito, tad renkamas aplankas: randami .bin, kuriu dydis = flash
  // dydis, ir ju pasai (tas pats vardas, .json). Kito irenginio ar produkto kopijos rodomos, bet pasirinkti negalima.
  var bkChosen = null; // { bin: File, json: File|null, when: string }
  function chooseBackupFolder() {
    window.showDirectoryPicker({ id: "tinyflash-backup", mode: "read" }).then(function (dir) {
      var files = {};
      var it = dir.values();
      function next() {
        return it.next().then(function (r) {
          if (r.done) return;
          if (r.value.kind === "file") files[r.value.name] = r.value;
          return next();
        });
      }
      return next().then(function () { return listBackups(dir.name, files); });
    }, function () { /* langas uzdarytas - nieko nekeiciam */ });
  }
  function listBackups(dirName, files) {
    var need = SIZES[cur.flash.size], pid = cur.id;
    var bins = Object.keys(files).filter(function (n) { return /\.bin$/i.test(n); });
    return Promise.all(bins.map(function (n) {
      var jn = n.replace(/\.bin$/i, ".json");
      return files[n].getFile().then(function (bf) {
        if (bf.size !== need) return null;
        var row = { bin: bf, json: null, pass: null, name: n };
        if (!files[jn]) return row;
        return files[jn].getFile().then(function (jf) {
          row.json = jf;
          return jf.text().then(JSON.parse).then(function (p) { row.pass = p; }, function () { row.pass = "bad"; }).then(function () { return row; });
        });
      });
    })).then(function (rows) {
      if (cur.id !== pid) return;
      rows = rows.filter(Boolean).sort(function (a, b) {
        var da = a.pass && a.pass.date || "", db = b.pass && b.pass.date || "";
        return db.localeCompare(da) || b.name.localeCompare(a.name);
      });
      var ul = $("bkList");
      ul.innerHTML = "";
      ul.hidden = false;
      bkChosen = null; bkSeq++; bkOk = null;
      $("bkCheck").textContent = "";
      labels();
      if (!rows.length) {
        ul.innerHTML = "<li class=\"none\">No " + esc(fsz()) + " backups in folder „" + esc(dirName) + "“.</li>";
        return;
      }
      rows.forEach(function (r) {
        var p = r.pass && r.pass !== "bad" ? r.pass : null;
        var other = p && p.product && p.product !== cur.id ? profiles[p.product] ? profiles[p.product].name : p.product : null;
        var sameDev = p && p.mac && dev && p.mac.toLowerCase() === String(dev.mac).toLowerCase();
        var when = p && p.date ? new Date(p.date).toLocaleString() : r.name;
        var who = !p ? "no passport - can't check the device" : other ? other + " backup" : sameDev ? "this device" : "another device (MAC " + (p.mac || "?") + ")";
        var li = document.createElement("li");
        var b = document.createElement("button");
        b.type = "button";
        b.disabled = !!other || (p && !sameDev);
        b.innerHTML = "<b>" + esc(when) + "</b><span>" + esc(who) + (p && p.firmware ? " · " + esc(p.firmware) : "") + "</span><small>" + esc(r.name) + "</small>";
        b.addEventListener("click", function () {
          ul.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-pressed", x === b); });
          bkChosen = { bin: r.bin, json: r.json, when: when };
          checkBackup();
          labels();
        });
        li.appendChild(b);
        ul.appendChild(li);
      });
    });
  }
  function backupFiles() {
    if (bkChosen) return bkChosen;
    var fs = Array.prototype.slice.call($("bkFiles").files);
    return { bin: fs.filter(function (f) { return /\.bin$/i.test(f.name); })[0], json: fs.filter(function (f) { return /\.json$/i.test(f.name); })[0] || null, any: fs.length };
  }
  function backupVerdict() {
    var sel = backupFiles(), bin = sel.bin, js = sel.json;
    if (!bin) return Promise.resolve(sel.any ? { ok: false, msg: "Pick the backup .bin file." } : null);
    return Promise.all([readFile(bin), js ? js.text().then(JSON.parse).catch(function () { return "bad"; }) : null]).then(function (x) {
      var b = x[0], pass = x[1], v = { ok: true, bytes: b, name: bin.name };
      if (b.length !== SIZES[cur.flash.size]) {
        v.ok = false; v.msg = bin.name + " is " + mb(b.length) + ", a " + cur.name + " backup is exactly " + fsz() + ".";
        return v;
      }
      return sha256hex(b).then(function (h) {
        // Trumpai (V 2026-12-05): data, MAC ir failas matyti kopiju saraso eiluteje.
        var w = whatFirmware(b, appDesc(b, 0x10000)), size = fsz();
        v.fw = w;
        log("Backup " + bin.name + " sha256 " + h);
        if (w && w.other) { v.ok = false; v.msg = "This backup holds " + w.text + " - pick " + profiles[w.id].name + " above."; return v; }
        if (pass === "bad") { v.ok = false; v.msg = "The .json passport can't be read."; return v; }
        if (pass && pass.sha256 && pass.sha256.toLowerCase() !== h) {
          v.ok = false; v.msg = "The backup doesn't match its passport (SHA-256 differs) - the file is damaged or from another backup."; return v;
        }
        var fwTxt = !bkChosen && w ? " Contains " + w.text + "." : "";
        var s;
        if (!pass) { v.warn = true; s = "Backup, " + size + ", without a passport - can't check it's from this device." + fwTxt; }
        else if (dev && pass.mac && pass.mac.toLowerCase() !== String(dev.mac).toLowerCase()) {
          v.warn = true; s = "Backup of ANOTHER device (MAC " + pass.mac + "), " + size + ", SHA-256 matches the passport." + fwTxt;
        } else s = "Backup of " + (dev ? "this device" : "MAC " + (pass.mac || "?")) + ", " + size + ", SHA-256 matches the passport." + fwTxt;
        v.msg = s;
        return v;
      });
    });
  }
  var bkSeq = 0, bkOk = null; // bkOk: paskutines kopijos patikros rezultatas (null - nepasirinkta ar tikrinama)
  function checkBackup() {
    var out = $("bkCheck"), my = ++bkSeq;
    bkOk = null;
    backupVerdict().then(function (v) {
      if (my !== bkSeq) return;
      bkOk = !!(v && v.ok);
      lockButtons();
      if (!v) { out.textContent = ""; return; }
      out.className = "check " + (!v.ok ? "bad" : v.warn ? "warn" : "ok");
      out.textContent = (!v.ok ? "✗ " : v.warn ? "! " : "✓ ") + v.msg;
    });
  }

  // ---- Eiga ir busena (V 2026-12-05) ----
  // Kol neprisijungta, veiksmai uzrakinti (#lock). Vykstant veiksmui - #run (antraste, juosta, skaiciai);
  // baigus - #result (kas padaryta, kur failai, kitas zingsnis mygtukais). #connState - tik rysio busena.
  var esp = null, dev = null, busy = false, slow = false;
  var IDLE_TEXT = "Plug the device in with a USB data cable, then click Connect and pick its port.";
  function idleText() { return cur && cur.cables ? cur.cables.connect : IDLE_TEXT; }
  var CANCEL = "cancelled";
  // Connect eilute (K2, V 2026-12-05): mygtukas pirmas kaireje (Connect oranzinis / Disconnect raudonas konturinis),
  // tada [ikona] Vardas · busena; ikona pilka, kol neprisijungta. Po vardu - #connState: patarimas, detales ar klaida.
  function connView(on) {
    $("devIcon").classList.toggle("on", on);
    var st = $("connStatus");
    st.textContent = on ? "✓ connected" : "not connected";
    st.classList.toggle("ok", on);
    var b = $("connect");
    b.textContent = on ? "Disconnect" : "Connect";
    b.className = on ? "btn-dis" : "btn";
  }
  function state(t) {
    var el = $("connState"), cls = /^✓/.test(t) ? "ok" : /^✗/.test(t) ? "bad" : "";
    el.textContent = t;
    ["ok", "bad"].forEach(function (c) { el.classList.toggle(c, c === cls); });
  }
  function showLock() {
    $("lock").hidden = !!dev;
    $("actions").hidden = !dev;
  }
  function progress(title, done, total, info) {
    $("result").hidden = true;
    $("run").hidden = false;
    $("runTitle").textContent = title;
    $("runBar").style.width = (total ? Math.floor(done * 100 / total) : 0) + "%";
    $("runInfo").textContent = info || "";
  }
  // kind: "ok" | "bad" | "" (neutralu, pvz. atsaukta); next: [{ label, fn }]
  function result(kind, title, text, next) {
    $("run").hidden = true;
    var box = $("result");
    box.hidden = false;
    ["ok", "bad"].forEach(function (c) { box.classList.toggle(c, c === kind); });
    $("resTitle").textContent = title;
    $("resText").textContent = text || "";
    var n = $("resNext");
    n.innerHTML = "";
    (next || []).forEach(function (x, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = i === 0 ? "btn" : "btn2";
      b.textContent = x.label;
      b.addEventListener("click", x.fn);
      n.appendChild(b);
    });
  }
  function clearResult() { $("run").hidden = true; $("result").hidden = true; }
  var CONNECT_AGAIN = { label: "Connect again", fn: function () { connect(); } };
  // Kopijavimas su atsakymu ant paties mygtuko (V 2026-12-05: paspaudus nesimate, ar nukopijuota).
  function copyLog(btn) {
    var was = btn.textContent;
    navigator.clipboard.writeText($("log").textContent).then(function () {
      btn.textContent = "✓ Copied"; btn.classList.add("copied");
    }, function () {
      btn.textContent = "Copy failed"; btn.classList.add("copyfail");
    }).then(function () {
      setTimeout(function () { btn.textContent = was; btn.classList.remove("copied", "copyfail"); }, 2000);
    });
  }
  var COPY_LOG = { label: "Copy log", fn: function () { copyLog(this); } };

  // Apsauga nuo isejimo (V 2026-12-05): kol rasoma ar skaitoma, ekranas neuzgesta (Wake Lock), o uzdarant
  // ar perkraunant puslapi narsykle klausia (beforeunload). Nuorodos i kitus adresus visada atsiveria naujoje
  // korteleje, kad paspaudus „Manual“ ar „Releases“ rysys su irenginiu nenutruktu.
  var wake = null;
  function keepAwake(on) {
    if (!navigator.wakeLock) return;
    if (on && !wake && document.visibilityState === "visible") {
      navigator.wakeLock.request("screen").then(function (w) {
        wake = w;
        w.addEventListener("release", function () { if (wake === w) wake = null; });
        if (!busy) keepAwake(false);
      }).catch(function () {});
    } else if (!on && wake) {
      var w = wake; wake = null; w.release().catch(function () {});
    }
  }
  function setBusy(b) {
    busy = b;
    keepAwake(b);
    $("connect").disabled = b;
    $("bootConnect").disabled = b || !!dev;
    $("pick").querySelectorAll("button").forEach(function (x) { x.disabled = b || !!dev; });
    lockButtons();
    document.querySelectorAll(".tabs button").forEach(function (x) { x.disabled = b && x.getAttribute("aria-selected") !== "true"; });
  }
  function tabs(name) {
    if (busy) return;
    document.querySelectorAll(".tabs button").forEach(function (b) { b.setAttribute("aria-selected", b.dataset.tab === name); });
    document.querySelectorAll(".panel").forEach(function (p) { p.hidden = p.dataset.panel !== name; });
    clearResult();
  }
  // Veiksmo eilutes (B, V 2026-12-05): mygtuku tekstai pastovus, o santrauka salia sako, kas bus padaryta.
  function summary(id, title, sub) { $(id + "T").textContent = title; $(id + "S").innerHTML = sub; }
  function wipeText(full, size) {
    var keep = $("keep").checked;
    if (full && !keep) return "Full image, " + mb(size) + ' · <span class="bad">WiFi and settings are erased</span>';
    return (full ? "App only" : "App image, " + mb(size)) + ' · <span class="ok">settings kept</span>';
  }
  // Veiksmai - tik prisijungus ir ne darbo metu. Install ir Restore - tik kai yra ka irasyti ir patikra praejo
  // (V 2026-12-05: be pasirinktos kopijos Restore rode klaida).
  function lockButtons() {
    document.querySelectorAll(".panel .need-conn").forEach(function (x) { x.disabled = busy || !dev; });
    var inOk;
    if (document.querySelector('input[name="src"]:checked').value === "file") {
      var f = $("fwFile").files[0];
      inOk = !!(f && fwSeen && fwSeen.f === f && fwSeen.r.ok);
    } else inOk = releases.some(function (x) { return String(x.id) === $("relSel").value; });
    if (!inOk) $("inBtn").disabled = true;
    if (bkOk !== true) $("rsBtn").disabled = true;
  }
  function labels() {
    if (!cur) return;
    lockButtons();
    summary("bk", "Whole " + fsz() + " flash → " + (window.showDirectoryPicker ? "a folder you choose" : "your downloads"), "Two files: .bin and its .json passport");
    var file = document.querySelector('input[name="src"]:checked').value === "file";
    if (file) {
      var f = $("fwFile").files[0], seen = fwSeen && fwSeen.f === f ? fwSeen.r : null;
      if (!f) summary("in", "No file picked", "Pick a .bin file above");
      else if (!seen) summary("in", f.name, "Checking the file…");
      else if (!seen.ok) summary("in", f.name, '<span class="bad">This file can\'t be installed - see above</span>');
      else summary("in", f.name, wipeText(seen.offset === 0, f.size));
    } else {
      var r = releases.filter(function (x) { return String(x.id) === $("relSel").value; })[0];
      var a = r && r.assets.filter(function (x) { return x.name === cur.releases.full.asset; })[0];
      if (!r) summary("in", "No release to install", "");
      else summary("in", cur.name + " " + r.tag_name + " · " + (r.prerelease ? "beta" : "stable"), wipeText(true, a.size));
    }
    var bf = backupFiles().bin;
    if (bkChosen) summary("rs", "Backup of " + bkChosen.when, "Replaces everything on the device, settings and WiFi too");
    else if (bf) summary("rs", bf.name, "Replaces everything on the device, settings and WiFi too");
    else summary("rs", "No backup picked", window.showDirectoryPicker ? "Choose the backup folder and pick a backup above" : "Pick the backup files above");
  }
  // „start here“: irenginyje ne musu firmware ir siame prisijungime kopijos dar nera.
  function recommend() {
    var tab = document.querySelector('.tabs button[data-tab="backup"]');
    tab.classList.toggle("rec", !!dev && !(dev.fw && dev.fw.ours) && !dev.backedUp);
  }

  // ---- Grazinimas: visa kopija atgal nuo 0x0 (ir nustatymai, kokie buvo kopijoje) ----
  function restore() {
    if (!dev || busy) return;
    var label = "", writing = false;
    setBusy(true);
    clearResult();
    backupVerdict().then(function (v) {
      if (!v) throw new Error(window.showDirectoryPicker ? "Choose the backup folder and pick a backup in the list." : "Pick the backup .bin file and its .json passport.");
      if (!v.ok) throw new Error(v.msg);
      label = v.name;
      if (v.warn && !confirm(v.msg + "\n\nRestore it anyway?")) throw new Error(CANCEL);
      if (!confirm("Restore " + v.name + (v.fw ? " (" + v.fw.text + ")" : "") + " to " + cur.name + " (MAC " + dev.mac + ")?\n" +
        "Everything on the device is replaced, settings too, by what the backup holds. " + mb(v.bytes.length) +
        ".\n\nDon't unplug the device until it is done.")) throw new Error(CANCEL);
      log("Restoring " + v.name + ": " + mb(v.bytes.length) + " at 0x0");
      var t0 = Date.now();
      writing = true;
      progress("Restoring - don't unplug", 0, 1, "Starting…");
      return dev.loader.writeFlash({
        fileArray: [{ data: v.bytes, address: 0 }], flashMode: "keep", flashFreq: "keep", flashSize: "keep", eraseAll: false, compress: true,
        calculateMD5Hash: md5hex,
        reportProgress: function (i, done, all) {
          progress("Restoring - don't unplug", done, all, Math.floor(done * 100 / all) + " % written");
          if (done >= all) progress("Checking what was written…", 1, 1, "");
        },
      }).then(function () { log("Restored and verified in " + Math.round((Date.now() - t0) / 1000) + " s."); });
    }).then(function () {
      return disconnect(true).then(function () {
        result("ok", "✓ " + label + " restored and verified", "The device restarts now with what the backup holds.", [CONNECT_AGAIN]);
      });
    }).catch(function (e) { failed("Restore", e, "Connect and restore again before using the device.", writing); });
  }

  // Bendras klaidu kelias: atsaukta - nieko neirasyta; klaida rasant - atsijungiam; patikros klaida - liekam prisijunge.
  function failed(what, e, advice, wrote) {
    var msg = e && e.message ? e.message : String(e);
    if (msg === CANCEL) {
      log(what + " cancelled.");
      setBusy(false);
      result("", what + " cancelled", "Nothing was written to the device.");
      return;
    }
    log(what + " failed: " + msg);
    if (dev && wrote) {
      disconnect(true).then(function () { result("bad", "✗ " + what + " failed", msg + " " + advice, [CONNECT_AGAIN, COPY_LOG]); logError(); });
      return;
    }
    setBusy(false);
    result("bad", "✗ " + msg, "", [COPY_LOG]);
    logError();
  }

  // ---- Diegimas (laida per /gh tarpininka arba failas diske) ----
  // MD5 (RFC 1321): esptool-js tikrina irasyta turini tik tada, kai jam duodama sinchronine MD5 funkcija.
  var MD5_S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21], MD5_K = [];
  for (var k = 0; k < 64; k++) MD5_K[k] = Math.floor(Math.abs(Math.sin(k + 1)) * 4294967296) >>> 0;
  function md5hex(bytes) {
    var n = bytes.length, len = (((n + 8) >>> 6) + 1) * 64, p = new Uint8Array(len);
    p.set(bytes); p[n] = 0x80;
    var dv = new DataView(p.buffer);
    dv.setUint32(len - 8, (n * 8) >>> 0, true);
    dv.setUint32(len - 4, Math.floor(n / 0x20000000), true);
    var h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476], M = new Array(16);
    for (var off = 0; off < len; off += 64) {
      for (var j = 0; j < 16; j++) M[j] = dv.getUint32(off + j * 4, true);
      var A = h[0], B = h[1], C = h[2], D = h[3];
      for (var i = 0; i < 64; i++) {
        var F, g, r = i >> 4;
        if (r === 0) { F = (B & C) | (~B & D); g = i; }
        else if (r === 1) { F = (D & B) | (~D & C); g = (5 * i + 1) & 15; }
        else if (r === 2) { F = B ^ C ^ D; g = (3 * i + 5) & 15; }
        else { F = C ^ (B | ~D); g = (7 * i) & 15; }
        F = (F + A + MD5_K[i] + M[g]) >>> 0;
        A = D; D = C; C = B;
        var s = MD5_S[r * 4 + (i & 3)];
        B = (B + ((F << s) | (F >>> (32 - s)))) >>> 0;
      }
      h[0] = (h[0] + A) >>> 0; h[1] = (h[1] + B) >>> 0; h[2] = (h[2] + C) >>> 0; h[3] = (h[3] + D) >>> 0;
    }
    var out = new Uint8Array(16), ov = new DataView(out.buffer);
    h.forEach(function (x, q) { ov.setUint32(q * 4, x, true); });
    return hex(out);
  }

  function installSource() {
    if (document.querySelector('input[name="src"]:checked').value === "file") {
      var f = $("fwFile").files[0];
      if (!f) return Promise.reject(new Error("Pick a firmware file first."));
      return readFile(f).then(function (b) { return { bytes: b, name: f.name }; });
    }
    var r = releases.filter(function (x) { return String(x.id) === $("relSel").value; })[0];
    if (!r) return Promise.reject(new Error("No release picked."));
    var asset = cur.releases.full.asset;
    progress("Downloading " + cur.name + " " + r.tag_name + "…", 0, 1, "");
    return fetch("/gh/" + cur.releases.repo + "/" + r.tag_name + "/" + asset).then(function (res) {
      if (!res.ok) throw new Error("Download failed (" + res.status + ").");
      return res.arrayBuffer();
    }).then(function (x) { return { bytes: new Uint8Array(x), name: cur.name + " " + r.tag_name }; });
  }
  function samePartitions(a, b) {
    return a.length === b.length && a.every(function (p, i) { return p.type === b[i].type && p.sub === b[i].sub && p.offset === b[i].offset && p.size === b[i].size; });
  }
  // Ka rasyti: visa atvaizda nuo 0x0 (trina nustatymus) arba tik programa i pirma OTA skaidini + isvalytas otadata.
  function writePlan(r, b) {
    var app0 = dev.parts.filter(function (p) { return p.type === 0 && (p.sub === 0x10 || p.sub === 0x00); })[0];
    var ota = dev.parts.filter(function (p) { return p.type === 1 && p.sub === 0; })[0];
    var keep = $("keep").checked, files;
    if (keep && !(dev.fw && dev.fw.ours) && !confirm("The device runs an unknown build. Its settings may not suit the new firmware.\n\nKeep them anyway?")) throw new Error(CANCEL);
    if (r.offset === 0 && !keep) return { files: [{ data: b, address: 0 }], what: "full image, settings erased", keep: false };
    if (!app0 || !ota) throw new Error("Can't find the app partition on the device - untick „Keep my settings“.");
    if (r.offset === 0) {
      if (!samePartitions(parseParts(b.subarray(0x8000, 0x8C00)), dev.parts)) throw new Error("This firmware uses another partition layout - untick „Keep my settings“ to install it.");
      files = [{ data: b.slice(app0.offset, Math.min(b.length, app0.offset + app0.size)), address: app0.offset }];
    } else {
      if (b.length > app0.size) throw new Error("The app doesn't fit the app partition (" + mb(b.length) + " > " + mb(app0.size) + ").");
      files = [{ data: b, address: app0.offset }];
    }
    files.push({ data: new Uint8Array(ota.size).fill(0xFF), address: ota.offset });
    return { files: files, what: "app only, settings kept", keep: true };
  }
  function install() {
    if (!dev || busy) return;
    var label = "", plan = null, writing = false;
    setBusy(true);
    clearResult();
    installSource().then(function (src) {
      label = src.name;
      return inspect(src.bytes).then(function (r) {
        var s = describe(r, src.bytes);
        // Su „Keep my settings“ irasoma tik programa - pilno atvaizdo „Erases WiFi“ cia netiesa.
        log("Install " + src.name + ": " + ($("keep").checked ? s.replace(" Erases WiFi and settings.", "") : s));
        if (!r.ok) throw new Error(s);
        if (r.warn && !confirm(s + "\n\nInstall it anyway?")) throw new Error(CANCEL);
        if (!(dev.fw && dev.fw.ours) && !dev.backedUp &&
          !confirm("You have no backup of this device yet. Without one you can't go back to the firmware it runs now.\n\nInstall anyway?")) throw new Error(CANCEL);
        plan = writePlan(r, src.bytes);
        var total = plan.files.reduce(function (n, f) { return n + f.data.length; }, 0);
        if (!confirm("Install " + src.name + " on " + cur.name + " (MAC " + dev.mac + ")?\n" + plan.what + ", " + mb(total) +
          ".\n\nDon't unplug the device until it is done.")) throw new Error(CANCEL);
        log("Writing " + plan.what + ": " + plan.files.map(function (f) { return mb(f.data.length) + " at 0x" + f.address.toString(16); }).join(", "));
        var t0 = Date.now(), n = plan.files.length;
        writing = true;
        progress("Installing - don't unplug", 0, 1, "Starting…");
        return dev.loader.writeFlash({
          fileArray: plan.files, flashMode: "keep", flashFreq: "keep", flashSize: "keep", eraseAll: false, compress: true,
          calculateMD5Hash: md5hex,
          reportProgress: function (i, done, all) {
            progress("Installing - don't unplug", i * all + done, n * all, (n > 1 ? "Part " + (i + 1) + " of " + n + ": " : "") + Math.floor(done * 100 / all) + " % written");
          },
        }).then(function () { log("Written and verified in " + Math.round((Date.now() - t0) / 1000) + " s."); });
      });
    }).then(function () {
      return disconnect(true).then(function () {
        result("ok", "✓ " + label + " installed and verified",
          (plan.keep ? "Your settings were kept." : "Settings were erased: the device starts its setup again.") + " The device restarts now.", [CONNECT_AGAIN]);
      });
    }).catch(function (e) { failed("Install", e, "The device may not start - connect and install again, or restore your backup.", writing); });
  }

  // ---- Rysys su irenginiu (esptool-js 0.7.1, vendor/) ----
  // dev: { transport, loader, chip, mac, flashSize, parts, appOffset, fw, backedUp } kol prisijungta.
  function lib() {
    return esp ? Promise.resolve(esp) : import("/vendor/esptool-js-0.7.1.js").then(function (m) { esp = m; return m; });
  }
  var terminal = { clean: function () {}, writeLine: function (s) { log(s); }, write: function (s) { if (String(s).trim()) log(String(s).trim()); } };

  // Skaidiniu lentele 0x8000 (32 baitu irasai, zyme 0xAA50) ir otadata (0xE000/0xF000): kuri programa aktyvi.
  function parseParts(b) {
    var out = [];
    for (var o = 0; o + 32 <= b.length && b[o] === 0xAA && b[o + 1] === 0x50; o += 32) {
      var name = ""; for (var i = 12; i < 28 && b[o + i]; i++) name += String.fromCharCode(b[o + i]);
      out.push({ name: name, type: b[o + 2], sub: b[o + 3], offset: u32(b, o + 4), size: u32(b, o + 8) });
    }
    return out;
  }
  function activeApp(parts, ota) {
    var apps = parts.filter(function (p) { return p.type === 0 && p.sub >= 0x10 && p.sub < 0x20; });
    var seq = [u32(ota, 0), u32(ota, 0x1000)].filter(function (s, i) { return s && s !== 0xFFFFFFFF && u32(ota, i * 0x1000 + 28) !== 0xFFFFFFFF; });
    if (apps.length && seq.length) return apps[(Math.max.apply(null, seq) - 1) % apps.length];
    return parts.filter(function (p) { return p.type === 0; })[0] || null;
  }

  // esptool-js 0.7.1 readFlash() neperskaito stub'o atsiunciamo 16 baitu MD5 kadro po duomenu: jis lieka buferyje,
  // ir kita komanda gauna ji vietoj atsakymo („Serial data stream stopped“, esptool-js PR #274, CH340).
  // Cia ji perskaitom ir palyginam su gautais duomenimis - kaip daro Python esptool.
  function readChecked(L, addr, size, cb) {
    return L.readFlash(addr, size, cb).then(function (data) {
      return L.transport.read(L.FLASH_READ_TIMEOUT).then(function (digest) {
        if (digest.length !== 16) throw new Error("Unexpected answer after reading flash (" + digest.length + " bytes instead of the 16-byte checksum).");
        if (hex(digest) !== md5hex(data)) throw new Error("Read check failed at 0x" + addr.toString(16) + " (MD5 differs) - noise on the USB line, try again.");
        return data;
      });
    });
  }

  // ESP32 perjungimas i boot rezima per DTR / RTS. esptool-js daro 7 bandymus, pakaitomis su 50 ir 550 ms pauze.
  // Pirmi du - iprasta esptool-js seka. Toliau poromis pakaitomis: kita tvarka (RTS pirma, tada DTR) ir iprasta.
  // Windows Chrome abu signalus nustato dviem kvietimais net per viena setSignals (DTR, tada RTS), todel
  // tarpine busena priklauso nuo tvarkos. tries kaupia, ka lustas issiunte po kiekvieno reset.
  // ESP32 atpazinimui esptool-js jungiasi antra karta: tada pradedama nuo suveikusios sekos.
  function bootReset(m, tries) {
    function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    var first = false;
    return function (tr, delay) {
      if (tries.length) { first = tries[tries.length - 1].alt; tries.length = 0; }
      var usual = new m.ClassicReset(tr, delay), port = tr.device;
      function rtsFirst() {
        return port.setSignals({ dataTerminalReady: false, requestToSend: true })
          .then(function () { return wait(100); })
          .then(function () { return Promise.all([port.setSignals({ requestToSend: false }), port.setSignals({ dataTerminalReady: true })]); })
          .then(function () { return wait(delay); })
          .then(function () { return port.setSignals({ dataTerminalReady: false, requestToSend: false }); });
      }
      return { reset: function () {
        var alt = (Math.floor(tries.length / 2) % 2 === 1) !== first;
        tr.flushInput();
        return (alt ? rtsFirst() : usual.reset()).then(function () {
          var s = Array.from(tr.peek(), function (b) { return String.fromCharCode(b); }).join("");
          var boot = /boot:(0x[0-9a-f]{1,2})/i.exec(s);
          tries.push({ alt: alt, how: (alt ? "RTS first" : "standard") + ", " + delay + " ms", bytes: s.length, boot: boot ? boot[1] : "", download: /waiting for download/.test(s) });
        });
      } };
    };
  }
  // Ka rodo nepavyke bandymai: zurnalui, kad is jo matytusi, kur luzta.
  function bootReport(tries) {
    tries.forEach(function (a, i) {
      log("Try " + (i + 1) + " (" + a.how + "): " + (a.download ? "boot mode " + a.boot + ", but no answer" : a.boot ? "normal start, boot:" + a.boot : a.bytes ? a.bytes + " bytes, no boot message" : "nothing received"));
    });
    if (tries.some(function (a) { return a.download; })) log("The chip enters boot mode but does not answer: the line from the computer to the device does not work.");
    else if (tries.some(function (a) { return a.boot; })) log("The chip restarts, but normally instead of entering boot mode.");
    else if (tries.some(function (a) { return a.bytes; })) log("The chip sends data, but no restart was seen.");
    else log("Nothing was received from the chip after the reset.");
  }

  // Kiek kartu is viso jungiamasi vienu Connect. 2026-12-12 viena T1 Pro boot rezimo nepasieke per 7 bandymus,
  // o perkrovus ir is naujo atidarius prievada prisijunge is karto.
  var ROUNDS = 3;

  // ready: lusta i boot rezima jau perjunge atskira programele (profilio bootTool), tad jungiamasi be reset.
  function connect(ready) {
    if (dev) { disconnect(true); return; }
    if (!cur) { log("Pick your device first."); return; }
    if (!("serial" in navigator)) { log("Web Serial is not available in this browser."); return; }
    var port, tries = [], baud = slow ? cur.usb.baudSafe : cur.usb.baud;
    navigator.serial.requestPort().then(function (p) {
      port = p;
      clearLog();
      log(cur.name + ": connecting" + (ready ? " in boot mode, without a reset" : "") + (slow ? " at the slower " + baud + " baud" : "") + ".");
      // Kopiju sarasas zymi „this device“ pagal prijungto MAC - naujam prisijungimui ji reikia rinkti is naujo.
      bkChosen = null; $("bkList").hidden = true; $("bkList").innerHTML = ""; $("bkCheck").textContent = ""; $("bkFiles").value = ""; bkSeq++; bkOk = null;
      clearResult();
      setBusy(true);
      state("Connecting…");
      return lib();
    }).then(function open(m, round) {
      round = round || 1;
      tries = [];
      var transport = new m.Transport(port, false);
      var loader = new m.ESPLoader({ transport: transport, baudrate: baud, terminal: terminal, serialOptions: { bufferSize: 65536 }, resetConstructors: { classicReset: bootReset(m, tries) } });
      dev = { transport: transport, loader: loader, port: port };
      return loader.main(ready ? "no_reset" : "default_reset").catch(function (e) {
        if (ready || !/Failed to connect with the device/.test(e && e.message)) throw e;
        bootReport(tries);
        if (round === ROUNDS) throw e;
        log("No connection yet - restarting the device and trying again (" + (round + 1) + " of " + ROUNDS + ").");
        state("Connecting… attempt " + (round + 1) + " of " + ROUNDS);
        return hardReset(transport).catch(function () {})
          .then(function () { return transport.disconnect(); }).catch(function () {})
          .then(function () { return new Promise(function (r) { setTimeout(r, 1500); }); })
          .then(function () { return open(m, round + 1); });
      });
    }).then(function (chipName) {
      dev.chip = chipName;
      if (!ready) log("Boot mode entered with the reset: " + tries[tries.length - 1].how + ".");
      return dev.loader.chip.readMac(dev.loader);
    }).then(function (mac) {
      dev.mac = mac;
      return dev.loader.detectFlashSize();
    }).then(function (size) {
      dev.flashSize = size;
      log("Connected at " + baud + " baud: " + dev.chip + ", MAC " + dev.mac + ", flash " + (size || "unknown"));
      var problem = mismatch();
      if (problem) throw new Error(problem);
      return identify();
    }).then(function () {
      setBusy(false);
      connView(true);
      $("bootHelp").open = false;
      showLock();
      recommend();
      labels();
    }).catch(function (e) {
      if (!port) { log("No port picked."); return; }
      var msg = e && e.message ? e.message : String(e);
      log("Connection failed: " + msg);
      // Pirmas rysys visada 115200 greiciu, todel letesnis greitis cia nepadetu.
      if (!slow && !/Failed to connect with the device/.test(msg) && /timeout|timed out|sync|serial data stream|No serial data/i.test(msg)) { slow = true; msg += " - click Connect again, the next try uses the slower " + cur.usb.baudSafe + " baud."; }
      if (cur.bootTool && !(dev && dev.chip)) $("bootHelp").open = true;
      if (ready && /Failed to connect with the device/.test(msg)) msg = "The device is not in boot mode. Run the boot helper again, then click Connect in boot mode.";
      // Laidai kalti tik tada, kai is lusto negauta nieko.
      else if (cur.cables && !(dev && dev.chip) && !tries.some(function (a) { return a.bytes; })) { log(cur.cables.error); msg += (/[.!?]$/.test(msg) ? " " : ". ") + cur.cables.error; }
      disconnect(true, "✗ " + msg).then(logError);
    });
  }
  // Ar prijungtas tas irenginys, kurio profilis pasirinktas: lustas ir flash dydis.
  function mismatch() {
    if (dev.loader.chip.CHIP_NAME !== cur.chip) return "This is an " + dev.loader.chip.CHIP_NAME + ", " + cur.name + " runs on an " + cur.chip + ".";
    if (!dev.flashSize) return "Can't read the flash size - check the cable and try again.";
    if (dev.flashSize !== cur.flash.size) {
      var other = order.filter(function (id) { return profiles[id].flash.size === dev.flashSize && profiles[id].chip === cur.chip; });
      return "This device has " + dev.flashSize.replace("MB", " MB") + " flash, " + cur.name + " has " + fsz() + "." +
        (other.length === 1 ? " Is it a " + profiles[other[0]].name + "? Pick it above." : " Is this the right device?");
    }
    return "";
  }
  // Kas idiegta: skaidiniu lentele, otadata ir aktyvios programos antraste (0x100 baitu) -> builds.json.
  function identify() {
    var L = dev.loader;
    state("Reading what is installed…");
    return readChecked(L, 0x8000, 0xC00).then(function (pt) {
      dev.parts = parseParts(pt);
      return readChecked(L, 0xE000, 0x2000);
    }).then(function (ota) {
      var app = activeApp(dev.parts, ota);
      dev.appOffset = app ? app.offset : 0x10000;
      return readChecked(L, dev.appOffset, 0x100);
    }).then(function (h) {
      var a = appDesc(h, 0), w = a ? whatFirmware(h, a) : null;
      dev.fw = w;
      var now = w ? w.text : a ? "unknown build (not a published " + cur.name + " release: an own build or the original firmware)" : "no firmware found";
      log("Partitions: " + dev.parts.map(function (p) { return p.name + "@0x" + p.offset.toString(16); }).join(", ") + "; active app at 0x" + dev.appOffset.toString(16));
      state(dev.chip + " · " + dev.flashSize.replace("MB", " MB") + " flash · MAC " + dev.mac + " · now: " + now);
      if (w && w.other) throw new Error("This device runs " + w.text + " - pick " + profiles[w.id].name + " above.");
      $("keep").disabled = !!(w && w.vendor);
      if (!w || !w.ours) log("Tip: make a backup before installing - it is the only way back.");
    });
  }
  // Perkrovimas i iprasta darba. esptool-js 0.7.1 HardReset (be USB OTG) tik palaukia ir nuleidzia RTS - EN impulso
  // nebuna, ir 2026-12-05 printeris po diegimo liko stub'e (juodas ekranas, padejo tik maitinimo perjungimas).
  // Kaip Python esptool: GPIO0 aukstas (DTR=0), EN zemyn 100 ms (RTS=1), tada EN aukstyn (RTS=0).
  function hardReset(tr) {
    log("Restarting the device (EN pulse via RTS)...");
    function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    return tr.setDTR(false).then(function () { return tr.setRTS(true); })
      .then(function () { return wait(100); })
      .then(function () { return tr.setRTS(false); })
      .then(function () { return wait(50); });
  }
  // reset: grazina irengini i iprasta paleidima; note: rysio eilute vietoj iprastos.
  function disconnect(reset, note) {
    var d = dev;
    dev = null;
    connView(false);
    $("keep").checked = false; $("keep").disabled = true;
    labels();
    showLock();
    recommend();
    var p = Promise.resolve();
    if (d && reset) p = hardReset(d.transport).catch(function (e) { log("Reset failed: " + e.message + " - switch the device off and on."); });
    return p.then(function () { return d ? d.transport.disconnect().catch(function () {}) : null; }).then(function () {
      setBusy(false);
      state(note || idleText());
      if (reset && d) log("Disconnected, the device restarts normally.");
    });
  }

  // ---- Kopija: visas flash -> .bin + .json pasas ----
  // Abu failai rasomi i viena naudotojo pasirinkta aplanka (File System Access): du atskiri atsisiuntimai
  // Chrome antrajam klausia leidimo arba „Save as“ lango, ir 2026-12-05 pasas taip ir neissisaugojo.
  function save(dir, name, data, type) {
    if (dir) {
      return dir.getFileHandle(name, { create: true }).then(function (fh) { return fh.createWritable(); })
        .then(function (w) { return w.write(new Blob([data], { type: type })).then(function () { return w.close(); }); })
        .catch(function (e) { log("Can't write " + name + " into the folder (" + e.message + ") - downloading it instead."); return save(null, name, data, type); });
    }
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([data], { type: type }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
    return Promise.resolve();
  }
  function stampLocal(d) {
    function z(n) { return ("0" + n).slice(-2); }
    return d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + "-" + z(d.getHours()) + z(d.getMinutes());
  }
  function backup() {
    if (!dev || busy) return;
    clearResult();
    // Aplanka klausiam iskart paspaudus (narsykle leidzia tik tada), ne po 3 min skaitymo.
    var pick = window.showDirectoryPicker ? window.showDirectoryPicker({ id: "tinyflash-backup", mode: "readwrite" }) : Promise.resolve(null);
    pick.then(function (dir) { runBackup(dir); }, function () {
      log("No folder picked - nothing was read.");
      result("", "No folder picked", "Nothing was read. Click „" + $("bkBtn").textContent + "“ and choose a folder for the backup.");
    });
  }
  function runBackup(dir) {
    if (!dev || busy) return;
    var size = SIZES[dev.flashSize], t0 = Date.now(), last = 0;
    setBusy(true);
    log("Backup: reading " + fsz() + (dir ? " into folder „" + dir.name + "“" : "") + "…");
    progress("Backing up - don't unplug", 0, size, "Starting…");
    readChecked(dev.loader, 0, size, function (pkt, got, total) {
      if (got - last < 65536 && got < total) return;
      last = got;
      var s = (Date.now() - t0) / 1000, left = got ? Math.round(s * (total - got) / got) : 0;
      progress("Backing up - don't unplug", got, total, mb(got) + " of " + mb(total) + " · " + Math.floor(got * 100 / total) + " % · about " + left + " s left");
    }).then(function (b) {
      var secs = Math.round((Date.now() - t0) / 1000);
      progress("Saving the backup…", 1, 1, "");
      return sha256hex(b).then(function (h) {
        var w = whatFirmware(b, appDesc(b, dev.appOffset));
        var d = new Date();
        var base = cur.id + "-backup-" + dev.mac.replace(/:/g, "") + "-" + stampLocal(d);
        var pass = { tool: "TinyOwl firmware flasher", product: cur.id, chip: dev.chip, mac: dev.mac, flashSize: dev.flashSize,
          size: b.length, sha256: h, firmware: w ? w.text : "unknown", date: d.toISOString(), readSeconds: secs };
        return save(dir, base + ".bin", b, "application/octet-stream").then(function () {
          return save(dir, base + ".json", JSON.stringify(pass, null, 2) + "\n", "application/json");
        }).then(function () {
          dev.backedUp = true;
          log("Backup done in " + secs + " s: " + base + ".bin + .json, sha256 " + h + (w ? ", " + w.text : ""));
          setBusy(false);
          recommend();
          result("ok", "✓ Backup saved", (dir ? "Folder „" + dir.name + "“: " : "Your downloads: ") + base + ".bin + .json · " +
            fsz() + ", read in " + secs + " s, checked. Keep both files together.",
            [{ label: "Next: Install firmware →", fn: function () { tabs("install"); } }, { label: "Disconnect", fn: function () { disconnect(true); } }]);
        });
      });
    }).catch(function (e) {
      var msg = e && e.message ? e.message : String(e);
      log("Backup failed: " + msg);
      var tip = slow ? "" : " The next connection uses the slower " + cur.usb.baudSafe + " baud.";
      slow = true;
      disconnect(true).then(function () { result("bad", "✗ Backup failed", msg + tip, [CONNECT_AGAIN, COPY_LOG]); logError(); });
    });
  }

  function init() {
    $("noserial").hidden = "serial" in navigator;
    showLock();
    labels();
    $("pick").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-id]");
      if (b) select(b.dataset.id, true);
    });
    document.querySelectorAll(".tabs button").forEach(function (b) { b.addEventListener("click", function () { tabs(b.dataset.tab); }); });
    document.querySelectorAll('input[name="src"]').forEach(function (r) {
      r.addEventListener("change", function () { var f = r.value === "file"; $("srcFile").hidden = !f; $("srcRelease").hidden = f; labels(); });
    });
    document.querySelectorAll('input[name="ch"]').forEach(function (r) { r.addEventListener("change", function () { drawReleases(); labels(); }); });
    $("relSel").addEventListener("change", function () { showRelease(); labels(); });
    $("fwFile").addEventListener("change", function () { checkFw(); labels(); });
    $("bkFiles").addEventListener("change", function () { bkChosen = null; checkBackup(); labels(); });
    $("keep").addEventListener("change", labels);
    $("bkDir").addEventListener("click", chooseBackupFolder);
    if (!window.showDirectoryPicker) { $("bkDir").hidden = true; $("bkPick").hidden = false; }
    $("connect").addEventListener("click", function () { connect(); });
    $("bootConnect").addEventListener("click", function () { connect(true); });
    $("bkBtn").addEventListener("click", backup);
    $("inBtn").addEventListener("click", install);
    $("rsBtn").addEventListener("click", restore);
    window.addEventListener("beforeunload", function (e) { if (busy) { e.preventDefault(); e.returnValue = ""; } });
    document.addEventListener("visibilitychange", function () { if (busy && document.visibilityState === "visible") keepAwake(true); });
    document.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("a[href]");
      if (!a || a.hasAttribute("download")) return;
      var u;
      try { u = new URL(a.href, location.href); } catch (x) { return; }
      if (u.host === location.host) return;
      a.target = "_blank";
      a.rel = "noopener";
    });
    // Istrauktas laidas: kol niekas nevyksta - atsijungiam ir sakom; vykstant darbui klaida ateina is paties darbo.
    if ("serial" in navigator) navigator.serial.addEventListener("disconnect", function (e) {
      if (!dev || e.target !== dev.port || busy) return;
      log("The device was unplugged.");
      clearResult();
      disconnect(false, "✗ The device was unplugged - plug it in and click Connect.");
    });
    $("copyLog").addEventListener("click", function () { copyLog(this); });
    $("logBox").addEventListener("toggle", function () { $("log").hidden = !$("logBox").open; if ($("logBox").open) $("log").scrollTop = $("log").scrollHeight; });

    fetch("/profiles/index.json").then(function (r) { return r.json(); }).then(function (ids) {
      order = ids;
      return Promise.all(ids.map(function (id) { return fetch("/profiles/" + id + ".json").then(function (r) { return r.json(); }); }));
    }).then(function (list) {
      list.forEach(function (p) { profiles[p.id] = p; });
      var w = wanted();
      if (w) select(w, false); else drawPicker();
      loadBuilds();
      if (!w) log("Pick your device.");
    }).catch(function (e) { log("Can't load device profiles: " + e.message); });
  }
  init();
})();

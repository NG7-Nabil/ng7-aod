/* NG7 AOD web — the clock itself is copied verbatim from the NG7 site
   (app.js: ss stars, ticks, date letters, drawRing physics, updateClock).
   Glue around it is new: prefs/lang stubs, companion ring canvas,
   battery, wake lock, fullscreen, install prompt, service worker. */
"use strict";
/* error handling: never let one failure stop the clock */
window.addEventListener("error", function (e) { e.preventDefault(); });
window.addEventListener("unhandledrejection", function (e) { e.preventDefault(); });
var prefs = { clockStars: true, reduceMotion: false };
var lang = "en";
  var ssEl = document.getElementById("screensaver");
  var ssDate = document.getElementById("ssDate");
  var ssFace = document.getElementById("ssFace");
  var ssHour = document.getElementById("ssHour");
  var ssMinute = document.getElementById("ssMinute");
  var ssSecond = document.getElementById("ssSecond");
  /* v97 stars in the clock background: full-screen deterministic
     field behind the dial (the opaque clock page hid the sky, so
     the background was empty black), gradual fade, gentle twinkle */
  var ssBgStars = document.getElementById("ssBgStars");
  if (ssBgStars) {
    var bseed = 1234567;
    var brnd = function () { bseed = (bseed * 16807) % 2147483647; return bseed / 2147483647; };
    for (var bi = 0; bi < 160; bi++) {
      var bstar = document.createElement("i");
      var bsz = brnd() < 0.10 ? 2.5 : brnd() < 0.38 ? 1.7 : 1.1;
      bstar.className = "ss-bg-star";
      bstar.style.left = (brnd() * 100).toFixed(2) + "%";
      bstar.style.top = (brnd() * 100).toFixed(2) + "%";
      bstar.style.width = bsz + "px"; bstar.style.height = bsz + "px";
      bstar.style.opacity = (0.35 + brnd() * 0.65).toFixed(2);
      if (bsz > 2) bstar.style.boxShadow = "0 0 7px rgba(255,255,255,.85)";
      ssBgStars.appendChild(bstar);
    }
  }
  /* stars inside the dial: deterministic field, space touch */
  var ssStars = document.getElementById("ssStars");
  if (ssStars) {
    var seed = 7;
    var rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (var si = 0; si < 90; si++) {
      var ang = rnd() * Math.PI * 2, rad = Math.sqrt(rnd()) * 47;
      var star = document.createElement("i");
      var sz = rnd() < 0.14 ? 2.8 : rnd() < 0.45 ? 1.9 : 1.2; /* v97 centre stars clearer */
      star.className = "ss-star";
      star.style.left = (50 + Math.cos(ang) * rad) + "%";
      star.style.top = (50 + Math.sin(ang) * rad) + "%";
      star.style.width = sz + "px"; star.style.height = sz + "px";
      star.style.opacity = (0.45 + rnd() * 0.55).toFixed(2); /* v97 brighter */
      if (sz > 2) star.style.boxShadow = "0 0 6px rgba(255,255,255,.8)";
      star._hx = Math.cos(ang) * rad / 50; star._hy = Math.sin(ang) * rad / 50;
      star._ox = 0; star._oy = 0;
      ssStars.appendChild(star);
    }
  }
  /* analog face: 60 fine ticks, 12 longer hour marks, no numerals */
  if (ssFace) for (var ti = 0; ti < 60; ti++) {
    var tick = document.createElement("i");
    tick.className = "ss-tick" + (ti % 5 === 0 ? " ss-tick-hour" : "");
    tick.style.transform = "rotate(" + (ti * 6) + "deg)";
    ssFace.appendChild(tick);
  }
  /* v92 ONE star circle around the clock: the companion stars
     travel to it, orbit it and glide back (restored after v91
     deleted the wrong circle). The second, fixed ring circle is
     deleted outright. ringR is
     just the dial radius for date/logo/inside-star physics. */
  var ssClockEl = ssEl ? ssEl.querySelector(".ss-clock") : null;
  var ringR = 0, ringLast = 0;
  var handAng = { h: 0, m: 0, s: 0 };
  var ssPointer = { x: -9999, y: -9999, down: false, moved: false, dx: 0, dy: 0 };
  /* v84 fixed date, rubber letters + liquid-glass logo glow.
     The date itself never moves: only each letter squashes in place
     when a hand passes it (PC and phone alike). */
  var datePhys = { glow: 0, glowV: 0 };
  var dateLetters = [];
  function cacheDateLetters() {
    if (!ssDate || !ringR) return;
    dateLetters.forEach(function (L) {
      L.x = ssDate.offsetLeft + L.el.offsetLeft + L.el.offsetWidth / 2 - ringR;
      L.y = ssDate.offsetTop + L.el.offsetTop + L.el.offsetHeight / 2 - ringR;
    });
  }
  function buildDateLetters(text) {
    if (!ssDate) return;
    ssDate.textContent = "";
    ssDate.setAttribute("aria-label", text);
    ssDate.setAttribute("dir", /[\u0600-\u06FF]/.test(text) ? "rtl" : "ltr");
    ssDate.style.transform = ""; /* v84 the date stays exactly in place */
    dateLetters = [];
    var chars = Array.from(text);
    var dual = "بتثجحخسشصضطظعغفقكلمنهيئپچگڤ";
    chars.forEach(function (ch, i) {
      var el = document.createElement("span");
      el.className = "ss-date-letter";
      el.setAttribute("aria-hidden", "true");
      if (ch === " ") el.textContent = "\u00a0";
      else {
        /* ZWJ keeps Arabic letters joined while each letter squashes */
        var prev = chars[i - 1] || "", next = chars[i + 1] || "";
        el.textContent = (dual.indexOf(prev) > -1 ? "\u200d" : "") + ch +
          (dual.indexOf(ch) > -1 && next && next !== " " ? "\u200d" : "");
      }
      ssDate.appendChild(el);
      dateLetters.push({ el: el, x: 0, y: 0, p: 0, v: 0, ux: 1, uy: 0 });
    });
    cacheDateLetters();
  }
  function ringResize() {
    if (!ssClockEl) return;
    ringR = (ssClockEl.clientWidth || 320) / 2;
    cacheDateLetters(); /* v84 letter homes follow the dial size, never drift */
  }
  /* v85 segment distance into a reused record: the old version
     allocated ~750 objects per clock frame (stars x hands + letters) */
  var segOut = { d: 0, dx: 0, dy: 0 };
  function segDist(px, py, tx, ty) {
    var tt = Math.max(0, Math.min(1, (px * tx + py * ty) / (tx * tx + ty * ty || 1)));
    segOut.dx = px - tx * tt; segOut.dy = py - ty * tt;
    segOut.d = Math.sqrt(segOut.dx * segOut.dx + segOut.dy * segOut.dy);
    return segOut;
  }
  var clockHands = [
    { len: 1.30, tip: 0.84, rad: 0.42, pow: 4500, sweep: 1300, squash: 1 },
    { len: 1.08, tip: 0.72, rad: 0.36, pow: 2600, sweep: 500, squash: 0.82 },
    { len: 0.80, tip: 0.48, rad: 0.32, pow: 2000, sweep: 220, squash: 0.68 }
  ];
  function drawRing(nowMs) {
    if (!ringR) return; var drawStars = prefs.clockStars !== false; /* v79 date moves even if clock stars off; v92 inside-dial stars only, companion circle lives in the orb */
    var dt = Math.min(0.05, ringLast ? (nowMs - ringLast) / 1000 : 0.016);
    ringLast = nowMs;
    var calm = !!prefs.reduceMotion;
    /* hand tips: hour .48R, minute .72R, second .84R (hand heights) */
    /* v85 hand records preallocated, fields updated in place.
       v92 hands drive inside-dial stars, date letters and the
       reflection behind the glass logo frame. */
    var hands = clockHands;
    drawRing._ha = drawRing._ha || [0, 0, 0]; /* v94 no array per frame */
    var handAngles = drawRing._ha;
    handAngles[0] = handAng.s; handAngles[1] = handAng.m; handAngles[2] = handAng.h;
    for (var hi = 0; hi < 3; hi++) {
      var hh = hands[hi], ha = handAngles[hi];
      hh.tx = Math.sin(ha) * ringR * hh.len; hh.ty = -Math.cos(ha) * ringR * hh.len;
      hh.dx = Math.sin(ha) * ringR * hh.tip; hh.dy = -Math.cos(ha) * ringR * hh.tip;
      hh.radPx = ringR * hh.rad; hh.rad62 = hh.radPx * 0.62; /* v94 */
      hh.ux = Math.cos(ha); hh.uy = Math.sin(ha);
      hh.rx = Math.sin(ha); hh.ry = -Math.cos(ha);
    }
    /* v68 stars inside the dial flee the hands crossing them */
    if (ssStars && !calm && drawStars) {
      var kids = ssStars.children;
      var physSteps = dt > 0.02 ? 3 : 1, physH = dt / physSteps; /* v99 substep under hitches */
      var idamp = Math.exp(-physH * 7.0); /* stronger damping: no tremble */ /* v94 once per frame, was per star */
      for (var ki = 0; ki < kids.length; ki++) {
        var el = kids[ki];
        if (el._hx === undefined) continue;
        var px = el._hx * ringR + el._ox, py = el._hy * ringR + el._oy;
        var fx = -el._ox * 2.2, fy = -el._oy * 2.2;
        for (var hj = 0; hj < hands.length; hj++) {
          var hsd = segDist(px, py, hands[hj].tx, hands[hj].ty);
          if (hsd.d < hands[hj].rad62 && hsd.d > 0.01) {
            var hf = (1 - hsd.d / hands[hj].rad62);
            fx += hsd.dx / hsd.d * hf * hf * 260;
            fy += hsd.dy / hsd.d * hf * hf * 260;
          }
        }
        /* v97 centre stars flee the mouse/finger too, spring home */
        var pdx = px - ssPointer.x, pdy = py - ssPointer.y;
        var pd2 = pdx * pdx + pdy * pdy, prad = ringR * 0.42;
        if (pd2 < prad * prad) {
          var pd = Math.sqrt(pd2) || 0.01;
          var pf = 1 - pd / prad;
          fx += pdx / pd * pf * pf * 3400;
          fy += pdy / pd * pf * pf * 3400;
        }
        for (var ps = 0; ps < physSteps; ps++) { /* v99 */
          el._ox += fx * physH; el._oy += fy * physH;
          el._ox *= idamp; el._oy *= idamp; /* v76 same feel at any fps */
        }
        var qx = Math.round(el._ox * 4) / 4, qy = Math.round(el._oy * 4) / 4;
        if (el._qx !== qx || el._qy !== qy) {
          el._qx = qx; el._qy = qy;
          el.style.transform = (qx || qy)
            ? "translate(" + qx + "px," + qy + "px)" : "";
        }
      }
    }
    /* v84 the date never moves from its place. Only the letters
       squash like rubber as a hand passes over them: compressed
       along the hand, bulging sideways, springing back in place.
       No translation, no pointer effect — hands only, PC + phone.
       A hand behind the NG7 mark still glows/refracts liquid glass. */
    if (ssDate && ssFace) {
      var glowTarget = 0;
      if (!calm) for (var dh = 0; dh < hands.length; dh++) {
        var msd = segDist(0, ringR * 0.38, hands[dh].tx, hands[dh].ty); /* v97 pill logo centre */
        var mrad = ringR * 0.36; /* v97 pill half-width + reflection reach */
        if (msd.d < mrad) glowTarget = Math.max(glowTarget, Math.pow(1 - msd.d / mrad, 1.5));
      }
      var squashRad = ringR * 0.13; /* v89 only when a hand truly touches the letter */
      for (var li = 0; li < dateLetters.length; li++) {
        var L = dateLetters[li], target = 0;
        if (!calm) for (var lh = 0; lh < hands.length; lh++) {
          var lsd = segDist(L.x, L.y, hands[lh].dx, hands[lh].dy);
          if (lsd.d < squashRad) {
            var q = 1 - lsd.d / squashRad;
            var t2 = hands[lh].squash * q * q * (3 - 2 * q); /* smooth in/out */
            if (t2 > target) { target = t2; L.ux = hands[lh].rx; L.uy = hands[lh].ry; }
          }
        }
        /* v89 watery, light only (Nabil: date went crooked). Soft
           spring, no overshoot past straight, tiny amplitude and
           shear capped ~0.9deg — a ripple, never a bend. zero translation: in place */
        var lSteps = dt > 0.02 ? 3 : 1, lH = dt / lSteps; /* v99 no low-fps wobble */
        for (var ls = 0; ls < lSteps; ls++) {
          L.v += ((target - L.p) * 90 - 19 * L.v) * lH;
          L.p = Math.max(0, Math.min(1, L.p + L.v * lH));
        }
        if (L.p > 0.004 || Math.abs(L.v) > 0.01) {
          var k = 0.07 * L.p, bulge = 0.05 * L.p;
          var ma = 1 - k * L.ux * L.ux + bulge * L.uy * L.uy;
          var md = 1 - k * L.uy * L.uy + bulge * L.ux * L.ux;
          var mb = -(k + bulge) * L.ux * L.uy * 0.25;
          var tr = "matrix(" + ma.toFixed(3) + "," + mb.toFixed(3) + "," +
            mb.toFixed(3) + "," + md.toFixed(3) + ",0,0)";
          if (L._tr !== tr) { L._tr = tr; L.el.style.transform = tr; } /* v89 no redundant writes */
        } else if (L._tr) { L._tr = ""; L.el.style.transform = ""; }
      }
      /* glow eases in/out smoothly, never pops */
      var gSteps = dt > 0.02 ? 3 : 1, gH = dt / gSteps; /* v99 */
      for (var gs = 0; gs < gSteps; gs++) {
        datePhys.glowV += ((glowTarget - datePhys.glow) * 26 - datePhys.glowV * 8) * gH;
        datePhys.glow = Math.max(0, Math.min(1, datePhys.glow + datePhys.glowV * gH));
      }
      var glowQ = Math.round(datePhys.glow * 200) / 200;
      if (datePhys.glowQ !== glowQ) {
        datePhys.glowQ = glowQ;
        ssFace.style.setProperty("--mark-glow", glowQ.toFixed(3));
        ssFace.style.setProperty("--mark-skew", (glowQ * 0.6).toFixed(2) /* v89 light refraction, no crooked logo */ + "deg");
      }
    }
  }
  var ssRect = null;

  var ssLastMin = "";
  function updateClock() {
    var now = new Date();
    var sec = now.getSeconds() + now.getMilliseconds() / 1000;
    var min = now.getMinutes() + sec / 60;
    var hr = (now.getHours() % 12) + min / 60;
    if (window.__introK !== undefined && window.__introK < 1) {
      hr *= window.__introK; min *= window.__introK; sec *= window.__introK;
    }
    handAng.h = hr * Math.PI / 6; handAng.m = min * Math.PI / 30; handAng.s = sec * Math.PI / 30;
    /* v89 quantised hand writes: hour/minute barely move per frame,
       writing 3 transforms 60x/s was pure style churn. Second hand
       stays a smooth sweep, rounded to 0.01deg. */
    var hTr = "rotate(" + Math.round(hr * 6000) / 200 + "deg)";
    if (updateClock._h !== hTr) { updateClock._h = hTr; if (ssHour) ssHour.style.transform = hTr; }
    var mTr = "rotate(" + Math.round(min * 600) / 100 + "deg)";
    if (updateClock._m !== mTr) { updateClock._m = mTr; if (ssMinute) ssMinute.style.transform = mTr; }
    if (ssSecond) ssSecond.style.transform = "rotate(" + Math.round(sec * 600) / 100 + "deg)";
    var minKey = now.getHours() + ":" + now.getMinutes() + ":" + lang;
    if (minKey !== ssLastMin) {
      ssLastMin = minKey;
      if (ssFace) ssFace.setAttribute("aria-label",
        String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0"));
      var loc = lang === "ar" ? "ar" : lang === "fr" ? "fr-FR" : "en-GB";
      try {
        buildDateLetters(new Intl.DateTimeFormat(loc,
          { weekday: "long", day: "numeric", month: "long" }).format(now));
      } catch (e) { buildDateLetters(now.toDateString()); }
    }
  }

  /* ---- AOD glue (new) ---- */
  var ssDigital = document.getElementById("ssDigital");
  var lastDigital = "";
  function updateDigital(now) {
    var t = String(now.getHours()).padStart(2, "0") + ":" +
            String(now.getMinutes()).padStart(2, "0");
    if (t !== lastDigital) { lastDigital = t; ssDigital.textContent = t; }
  }

  /* companion stars: one circle orbiting the clock frame, fleeing the
     finger and springing back with no snap (same feel as the site orb) */
  var ringCv = document.getElementById("ringFront");
  var ringCtx = ringCv.getContext("2d");
  var ringStars = [];
  var starSprite = document.createElement("canvas");
  starSprite.width = starSprite.height = 64;
  (function(){ var g=starSprite.getContext("2d");
    var gr=g.createRadialGradient(32,32,0,32,32,32);
    gr.addColorStop(0,"rgba(255,255,255,1)");
    gr.addColorStop(.25,"rgba(255,255,255,.85)");
    gr.addColorStop(.55,"rgba(230,236,248,.28)");
    gr.addColorStop(1,"rgba(230,236,248,0)");
    g.fillStyle=gr; g.fillRect(0,0,64,64); })();
  (function makeRing() {
    var seed = 777;
    var rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    var N = innerWidth < 700 ? 140 : 320; /* power: fewer sprites, same circle */
    for (var i = 0; i < N; i++) {
      ringStars.push({
        a: (i / N) * Math.PI * 2 + (rnd() - .5) * .05,
        lane: 1.032 + (rnd() - .5) * .016,
        sp: 6.283185307179586 / 60, /* exactly second-hand speed: one turn per minute */
        s: (innerWidth < 700 ? 1.14 : .85) + rnd() * 1.55,
        o: .5 + rnd() * .5, tw: rnd() * 6.283,
        ox: 0, oy: 0, ovx: 0, ovy: 0
      });
    }
  })();
  var driftX = 0, driftY = 0, driftTX = 0, driftTY = 0, lastDriftMin = -1;

  /* ---- charging animation (option 1: star burst + energy ring) ---- */
  var charge = { on: false, level: 0, burst: 0, burstAt: 0, seen: false };
  var burstParts = [], flowParts = [], shockwaves = [];
  function startChargeBurst() {
    charge.burst = 1; charge.burstAt = performance.now();
    shockwaves.push({ t0: performance.now() });
    setTimeout(function () { shockwaves.push({ t0: performance.now() }); }, 260);
    for (var i = 0; i < 80; i++) {
      burstParts.push({
        a: Math.random() * Math.PI * 2,
        delay: Math.random() * 900,
        dur: 1300 + Math.random() * 1100,
        lane: 1.0 + Math.random() * 0.09,
        s: 1.1 + Math.random() * 2.8,
        sway: (Math.random() - .5) * 90,
        t0: performance.now()
      });
    }
  }
  function drawCharging(nowMs, cx, cy) {
    if (!charge.on && charge.burst <= 0 && !burstParts.length && !shockwaves.length) return;
    var t = nowMs / 1000;
    /* burst eases out over ~2.4s, direct, no rebound */
    var bt = (nowMs - charge.burstAt) / 2400;
    charge.burst = bt >= 1 ? 0 : Math.pow(1 - bt, 2);
    /* faint full track + energy arc showing the real level */
    if (charge.on) {
      var R = ringR * 0.955;
      ringCtx.lineWidth = 2;
      ringCtx.strokeStyle = "rgba(255,255,255,.10)";
      ringCtx.beginPath(); ringCtx.arc(cx, cy, R, 0, 6.2832); ringCtx.stroke();
      var pulse = .9 + .1 * Math.sin(t * 2.6);
      var gk = Math.round(cx)+":"+Math.round(cy)+":"+Math.round(R);
      if (drawCharging._gk !== gk) {
        drawCharging._gk = gk;
        var g = ringCtx.createLinearGradient(cx - R, cy, cx + R, cy);
        g.addColorStop(0, "rgba(190,198,212,.72)");
        g.addColorStop(.5, "rgba(255,255,255,.95)");
        g.addColorStop(1, "rgba(215,220,230,.76)");
        drawCharging._grad = g;
      }
      var grad = drawCharging._grad;
      ringCtx.lineWidth = 5;
      ringCtx.lineCap = "round";
      ringCtx.strokeStyle = grad;
      ringCtx.beginPath();
      ringCtx.arc(cx, cy, R, -Math.PI / 2,
        -Math.PI / 2 + Math.max(.004, charge.level) * Math.PI * 2);
      ringCtx.stroke();
      ringCtx.shadowBlur = 0;
      /* comet head racing along the arc while charging */
      var ca = -Math.PI / 2 + ((t * .55) % 1) * Math.max(.004, charge.level) * Math.PI * 2;
      var hx2 = cx + Math.cos(ca) * R, hy2 = cy + Math.sin(ca) * R;
      ringCtx.globalAlpha = .9;
      ringCtx.fillStyle = "#fff";
      ringCtx.beginPath(); ringCtx.arc(hx2, hy2, 4.5, 0, 6.2832); ringCtx.fill();
      ringCtx.globalAlpha = .25;
      ringCtx.beginPath(); ringCtx.arc(hx2, hy2, 11, 0, 6.2832); ringCtx.fill();
      ringCtx.globalAlpha = 1;
      /* continuous energy flow: sparks rise from the cable point
         at the bottom of the screen up into the dial */
      if (Math.random() < .35 && flowParts.length < 55)
        flowParts.push({ x: cx + (Math.random() - .5) * 46, y: innerHeight + 6,
          v: 260 + Math.random() * 340, s: .7 + Math.random() * 1.8,
          sway: Math.random() * 6.283 });
      for (var fi = flowParts.length - 1; fi >= 0; fi--) {
        var fp = flowParts[fi];
        fp.y -= fp.v * 0.016;
        fp.x += Math.sin(t * 5 + fp.sway) * .7;
        var fade = Math.max(0, Math.min(1, (fp.y - (cy + ringR * .55)) / (ringR * .8)));
        ringCtx.globalAlpha = .75 * fade;
        ringCtx.fillStyle = "#fff";
        ringCtx.beginPath(); ringCtx.arc(fp.x, fp.y, fp.s / 2, 0, 6.2832); ringCtx.fill();
        if (fp.y < cy + ringR * .5) flowParts.splice(fi, 1);
      }
      ringCtx.globalAlpha = 1;
    } else {
      flowParts.length = 0;
    }
    /* shockwaves expanding from the dial on plug-in */
    for (var wi = shockwaves.length - 1; wi >= 0; wi--) {
      var wp = (nowMs - shockwaves[wi].t0) / 1500;
      if (wp >= 1) { shockwaves.splice(wi, 1); continue; }
      var wr = ringR * (1.02 + wp * 1.15);
      ringCtx.lineWidth = 2.5 * (1 - wp) + .5;
      ringCtx.strokeStyle = "rgba(255,255,255," + (.5 * (1 - wp)) + ")";
      ringCtx.beginPath(); ringCtx.arc(cx, cy, wr, 0, 6.2832); ringCtx.stroke();
    }
    /* burst stars: stream from the cable point into the ring */
    for (var bi = burstParts.length - 1; bi >= 0; bi--) {
      var bp = burstParts[bi];
      var age = nowMs - bp.t0 - bp.delay;
      if (age < 0) continue;
      var k = age / bp.dur;
      if (k >= 1) { burstParts.splice(bi, 1); continue; }
      var e = 1 - Math.pow(1 - k, 3); /* fast launch, soft landing, no rebound */
      var sx = cx, sy = innerHeight + 10;
      var tx = cx + Math.cos(bp.a) * ringR * bp.lane;
      var ty = cy + Math.sin(bp.a) * ringR * bp.lane;
      var mx = (sx + tx) / 2 + bp.sway, my = (sy + ty) / 2;
      var u = 1 - e;
      var bx = u * u * sx + 2 * u * e * mx + e * e * tx;
      var by = u * u * sy + 2 * u * e * my + e * e * ty;
      var e2 = 1 - Math.pow(1 - Math.max(0, k - .025), 3), u2 = 1 - e2;
      var px2 = u2 * u2 * sx + 2 * u2 * e2 * mx + e2 * e2 * tx;
      var py2 = u2 * u2 * sy + 2 * u2 * e2 * my + e2 * e2 * ty;
      ringCtx.globalAlpha = Math.sin(Math.min(1, k) * Math.PI) * .55;
      ringCtx.strokeStyle = "#fff"; ringCtx.lineWidth = bp.s * .55;
      ringCtx.beginPath(); ringCtx.moveTo(px2, py2); ringCtx.lineTo(bx, by); ringCtx.stroke();
      ringCtx.globalAlpha = Math.sin(Math.min(1, k) * Math.PI) * .95;
      ringCtx.fillStyle = "#fff";
      ringCtx.beginPath(); ringCtx.arc(bx, by, bp.s / 2, 0, 6.2832); ringCtx.fill();
    }
    ringCtx.shadowBlur = 0;
    ringCtx.globalAlpha = 1;
  }
  function drawCompanion(nowMs, dt) {
    var W = innerWidth, H = innerHeight;
    var dpr = 1; /* DPR scaling made tiny stars tremble on POCO */
    if (ringCv.width !== Math.round(W*dpr) || ringCv.height !== Math.round(H*dpr)) {
      ringCv.width = Math.round(W*dpr); ringCv.height = Math.round(H*dpr);
      ringCv.style.width = W+"px"; ringCv.style.height = H+"px";
      drawCompanion._r = null;
    }
    ringCtx.setTransform(dpr,0,0,dpr,0,0);
    ringCtx.clearRect(0, 0, W, H);
    if (!ssClockEl || !ringR) return;
    if (!drawCompanion._r || drawCompanion._w !== W || drawCompanion._h !== H) {
      drawCompanion._r = ssClockEl.getBoundingClientRect();
      drawCompanion._w = W; drawCompanion._h = H;
    }
    var rect = drawCompanion._r;
    var cx = rect.left + rect.width / 2 + driftX, cy = rect.top + rect.height / 2 + driftY;
    var t = nowMs / 1000;
    for (var i = 0; i < ringStars.length; i++) {
      var st = ringStars[i];
      st.a += st.sp * dt; /* always second-hand speed */
      var hx = cx + Math.cos(st.a) * ringR * st.lane;
      var hy = cy + Math.sin(st.a) * ringR * st.lane;
      var px = hx + st.ox, py = hy + st.oy;
      /* flee the finger, spring home, damped: glide, never snap */
      var fx = -st.ox * 2.6, fy = -st.oy * 2.6;
      var pdx = px - (cx + ssPointer.x), pdy = py - (cy + ssPointer.y);
      var pd2 = pdx * pdx + pdy * pdy, prad = ringR * 0.42;
      if (ssPointer.x > -9000 && pd2 < prad * prad) {
        var pd = Math.sqrt(pd2) || 0.01, pf = 1 - pd / prad;
        fx += pdx / pd * pf * pf * 1700;
        fy += pdy / pd * pf * pf * 1700;
      }
      var damp = Math.exp(-dt * 4.2);
      st.ovx = Math.max(-260, Math.min(260, (st.ovx + fx * dt) * damp));
      st.ovy = Math.max(-260, Math.min(260, (st.ovy + fy * dt) * damp));
      st.ox += st.ovx * dt; st.oy += st.ovy * dt;
      var tw = 1; /* no twinkle: it read as trembling */
      ringCtx.globalAlpha = Math.max(0, Math.min(1, st.o * tw * (1 + charge.burst * .6)));
      var sd = Math.max(3, st.s * 3.2);
      ringCtx.drawImage(starSprite, hx + st.ox - sd/2, hy + st.oy - sd/2, sd, sd);
    }
    ringCtx.globalAlpha = 1;
    drawCharging(nowMs, cx, cy);
  }

  /* burn-in drift: whole column moves a few px each minute */
  var aodCol = document.getElementById("aodCol");
  function updateDrift(now) {
    /* stars glide to the drift target over ~10s, never jump */
    driftX += (driftTX - driftX) * 0.004;
    driftY += (driftTY - driftY) * 0.004;
    if (Math.abs(driftTX-driftX) > 0.01 || Math.abs(driftTY-driftY) > 0.01)
      aodCol.style.transform = "translate3d(calc(-50% + " + driftX.toFixed(2) + "px),calc(-50% + " + driftY.toFixed(2) + "px),0)";
    if (now.getMinutes() === lastDriftMin) return;
    lastDriftMin = now.getMinutes();
    var steps = [[0,0],[3,1],[-2,3],[2,-3],[-3,-1],[1,2],[-1,-2]];
    var s = steps[now.getMinutes() % steps.length];
    driftTX = s[0]; driftTY = s[1]; /* target only; applied every frame below */
  }

  /* battery / charging */
  var batteryText = document.getElementById("batteryText");
  var bolt = document.getElementById("bolt");
  function showBattery(b) {
    var wasCharging = charge.on;
    charge.on = !!b.charging && Math.round(b.level * 100) < 100; /* full = not actively charging */
    charge.level = b.level;
    document.getElementById("batteryPill").classList.toggle("charging", charge.on);
    if (charge.on && (!wasCharging || !charge.seen)) startChargeBurst();
    charge.seen = true;
    var pct = Math.round(b.level * 100);
    bolt.hidden = !charge.on;
    batteryText.textContent = pct + "%" + (pct >= 100 ? " · ممتلئ" : "");
    try { localStorage.setItem("ng7-aod-battery", batteryText.textContent); } catch (e) {}
  }
  try {
    var lastBat = localStorage.getItem("ng7-aod-battery");
    if (lastBat) batteryText.textContent = lastBat;
  } catch (e) {}
  /* native app battery bridge (independent APK) */
  window.__ng7BatteryUpdate = function () {
    if (window.__ng7Battery) showBattery(window.__ng7Battery);
  };
  if (window.__ng7Battery) showBattery(window.__ng7Battery);
  else if (navigator.getBattery) {
    navigator.getBattery().then(function (b) {
      showBattery(b);
      b.addEventListener("levelchange", function () { showBattery(b); });
      b.addEventListener("chargingchange", function () { showBattery(b); });
    }).catch(function () { batteryText.textContent = "الشحن غير متاح هنا"; });
  } else {
    batteryText.textContent = "الشحن غير متاح في هذا المتصفح";
  }

  /* keep screen on + fullscreen on tap, double-tap exits fullscreen */
  var wakeLock = null;
  function requestWake() {
    if (!navigator.wakeLock) return;
    navigator.wakeLock.request("screen").then(function (wl) {
      wakeLock = wl;
      wl.addEventListener("release", function () { wakeLock = null; });
    }).catch(function () {});
  }
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) requestWake();
  });
  var resizeTimer = null;
  addEventListener("resize", function () {
    document.body.classList.add("resizing");
    ssRect = null; drawCompanion._r = null; ringResize();
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      document.body.classList.remove("resizing");
      ssRect = null; ringResize();
    }, 320);
  }, { passive: true });

  /* install prompt */
  var deferredInstall = null;
  var installBtn = document.getElementById("install");
  addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferredInstall = e;
    installBtn.hidden = false;
  });
  installBtn.addEventListener("click", function (e) {
    e.stopPropagation();
    if (!deferredInstall) return;
    deferredInstall.prompt();
    deferredInstall.userChoice.then(function () {
      deferredInstall = null; installBtn.hidden = true;
    });
  });
  addEventListener("appinstalled", function () { installBtn.hidden = true; });

  if ("serviceWorker" in navigator) {
    var refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (refreshing) return;
      refreshing = true;
      location.reload(); /* new version took over: load it automatically */
    });
    navigator.serviceWorker.register("sw.js").then(function (reg) {
      /* offline cache only, no update checks */
    }).catch(function () {});
  }

  /* entry: clock assembles in detail, then ready — every entry */
  function playIntro() {
    document.body.classList.remove("intro");
    void document.body.offsetWidth;
    document.body.classList.add("intro");
    var introStart = performance.now();
    window.__introK = 0;
    (function introSweep() {
      var k = Math.min(1, (performance.now() - introStart) / 2400);
      window.__introK = k < .5 ? 4*k*k*k : 1 - Math.pow(-2*k+2, 3)/2;
      if (k < 1) requestAnimationFrame(introSweep);
    
  /* double-tap in the SAME spot exits the app (Android double-tap slop) */
  var lastTap = 0, lastX = -9999, lastY = -9999;
  document.addEventListener("pointerup", function (e) {
    var now = Date.now();
    var dx = e.clientX - lastX, dy = e.clientY - lastY;
    if (now - lastTap < 350 && dx * dx + dy * dy < 48 * 48 && window.NG7Native) {
      document.body.style.transition = "opacity .15s";
      document.body.style.opacity = "0";
      NG7Native.exit();
    }
    lastTap = now; lastX = e.clientX; lastY = e.clientY;
  });
})();
    clearTimeout(playIntro._t);
    playIntro._t = setTimeout(function () {
      document.body.classList.remove("intro");
    }, 2800);
  }
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) playIntro();
  });
  window.addEventListener("pageshow", playIntro);
  document.querySelectorAll(".ss-tick").forEach(function (tick, i) {
    tick.style.animationDelay = (0.25 + i * 0.014) + "s";
  });
  playIntro();
  ringResize();
  var lastFrame = 0, lastTouch = Date.now();
  document.addEventListener("pointerdown", function () { lastTouch = Date.now(); });
  document.addEventListener("pointermove", function () { lastTouch = Date.now(); }, { passive: true });
  function frame(ts) {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    /* smoothness first: ~60fps always, 30fps only in idle saver
       (unplugged + untouched 45s). Hidden tab: rAF pauses itself. */
    var idleSaver = Date.now() - lastTouch > 20000 && !document.body.classList.contains('intro');
    var minGap = idleSaver ? 33.333 : 0; /* every refresh: 60/120Hz, no skipped frames */
    if (ts - lastFrame < minGap) return;
    var rawDt = Math.min(0.033, lastFrame ? (ts - lastFrame) / 1000 : 0.016);
    frame._dt = frame._dt ? frame._dt + (rawDt - frame._dt) * 0.35 : rawDt;
    var dt = frame._dt;
    lastFrame = ts;
    var now = new Date();
    updateClock();
    updateDigital(now);
    updateDrift(now);
    drawRing(ts || performance.now());
    drawCompanion(ts || performance.now(), dt);
  }
  requestAnimationFrame(frame);
  requestWake();
  /* true fullscreen like a real app: hide status + nav bars */
  function goFullscreen() {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen)
      document.documentElement.requestFullscreen({ navigationUI: "hide" })
        .catch(function () {
          document.documentElement.requestFullscreen().catch(function () {});
        });
  }
  goFullscreen();
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) goFullscreen();
  });

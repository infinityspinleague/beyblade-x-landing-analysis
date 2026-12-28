/* ==========================================================================
   InfinitySpin v13 — Clean UI Shell Controller
   4-Tab Router · Haptics · Shutter Sync · Align Drawer · PWA SW v13
   ========================================================================== */
(function () {
  'use strict';

  var TAB_IDS = ['camera', 'library', 'gauge', 'settings'];
  var activeTab = 'camera';
  var TIP_KEY = 'isV13FirstTipDismissed';
  var toastTimer = null;

  function $(id) { return document.getElementById(id); }

  function haptic(ms) {
    try {
      if (navigator.vibrate) navigator.vibrate(ms || 10);
    } catch (e) {}
  }

  function showToast(msg, ms) {
    var t = $('appToast');
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, ms || 2200);
  }

  /* ---- 4-Tab Router ---- */
  function switchTab(name, opts) {
    if (TAB_IDS.indexOf(name) === -1) name = 'camera';
    opts = opts || {};
    var prev = activeTab;
    activeTab = name;

    document.querySelectorAll('.tab-btn[data-tab]').forEach(function (btn) {
      var on = btn.getAttribute('data-tab') === name;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });

    TAB_IDS.forEach(function (id) {
      var view = $('tab-' + id);
      if (view) view.classList.toggle('active', id === name);
    });

    if (prev !== name && !opts.silent) haptic(8);

    // Pause live detection when leaving camera tab (prevents wasted GPU/battery)
    if (prev === 'camera' && name !== 'camera' && window.__v13Api) {
      var st = window.__v13Api.getState();
      if (st && st.detecting) window.__v13Api.stopDetection(false);
    }

    // Stop gauge demo when leaving gauge tab
    if (prev === 'gauge' && name !== 'gauge' && window.__beyGauge && window.__beyGauge.stopDemo) {
      window.__beyGauge.stopDemo();
    }

    // Close align drawer when switching tabs
    if (name !== 'camera') setAlignDrawer(false);

    // Tab enter hooks
    if (name === 'library' && window.__v13Api && !opts.skipRefresh) {
      window.__v13Api.refreshLibrary();
      var lp = $('libraryPanel');
      if (lp) lp.hidden = false;
    }
    if (name === 'gauge' && window.__beyGauge && window.__beyGauge.renderInline) {
      window.__beyGauge.renderInline();
    }
  }

  function setAlignDrawer(open) {
    var d = $('v13AlignDrawer');
    var btn = $('dockAlignBtn');
    if (d) d.hidden = !open;
    if (btn) btn.classList.toggle('active', !!open);
  }

  /* ---- Update Storage Bar & Library Badge ---- */
  function updateStorageUi(libCount, libMax) {
    var count = Number(libCount) || 0;
    var max = Number(libMax) || 5;
    var txt = $('v13StorageText');
    var fill = $('v13StorageFill');
    var badge = $('libTabBadge');
    if (txt) txt.textContent = count + ' / ' + max + ' 條';
    if (fill) fill.style.width = Math.min(100, (count / Math.max(1, max)) * 100) + '%';
    if (badge) {
      badge.textContent = String(count);
      badge.hidden = count <= 0;
    }
  }

  /* ---- Live Shutter & Idle Hero Sync with cv-engine.js ---- */
  function syncCameraChrome() {
    var shutter = $('v13ShutterBtn');
    var core = $('v13ShutterCore');
    var hero = $('camIdleHero');
    var pill = $('statusPill');
    var mainBtn = $('mainBtn');

    var camActive = false;
    var detecting = false;
    var demoRunning = false;
    var recording = false;
    if (window.__v13Api && window.__v13Api.getState) {
      var st = window.__v13Api.getState();
      camActive = !!st.camActive;
      detecting = !!st.detecting;
      demoRunning = !!st.demoRunning;
      recording = !!st.recording;
      updateStorageUi(st.libCount, st.libMax);
    }

    var vid = $('cam');
    if (!camActive && vid && vid.srcObject && vid.videoWidth > 0) camActive = true;

    var isIdle = !(camActive || detecting || demoRunning);
    var forcedLand = !!(window.__v13Api && window.__v13Api.getState && window.__v13Api.getState().forcedLandscape);
    var stageEl = $('stage');
    if (stageEl) stageEl.classList.toggle('cam-is-idle', isIdle);
    if (hero) hero.hidden = !isIdle;
    var rb = $('recBadge');
    if (rb) rb.hidden = isIdle;
    var tip = $('firstVisitTip');
    if (tip && !isIdle) tip.hidden = true;

    var immersive = (!isIdle || forcedLand) && activeTab === 'camera';
    document.body.classList.toggle('cam-immersive', immersive);
    var exitBtn = $('v14ExitCamBtn');
    if (exitBtn) exitBtn.hidden = !immersive;
    syncRotateBtn();

    if (shutter && core) {
      shutter.classList.toggle('cam-ready', camActive && !detecting && !recording);
      shutter.classList.toggle('recording', detecting || recording);
      if (detecting || recording) {
        core.textContent = '停止';
        shutter.setAttribute('aria-label', '停止並出報告');
      } else if (camActive) {
        core.textContent = '開始';
        shutter.setAttribute('aria-label', '開始偵測及錄影');
      } else {
        core.textContent = '開鏡頭';
        shutter.setAttribute('aria-label', '開啟鏡頭');
      }
    }

    if (pill) {
      pill.classList.toggle('rec', recording);
      pill.classList.toggle('on', camActive && !recording);
    }

    // Mirror aria-label onto mainBtn if needed
    if (mainBtn && mainBtn.textContent && !camActive && /停止/.test(mainBtn.textContent)) {
      shutter && shutter.classList.add('recording');
    }
  }

  function arrowForRailDeg(d) {
    var n = ((Math.round(d / 90) * 90) % 360 + 360) % 360;
    return n === 90 ? '→' : n === 180 ? '↓' : n === 270 ? '←' : '↑';
  }
  function getCurRailDeg() {
    return (window.__v13Api && window.__v13Api.getRailRot) ? window.__v13Api.getRailRot() : 0;
  }
  function syncRotateBtn() {
    var b = $('v14RotateBtn');
    if (!b) return;
    var deg = getCurRailDeg();
    var snap = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
    b.classList.toggle('active', snap !== 0);
    b.textContent = '⟳ ' + arrowForRailDeg(snap);
    b.setAttribute('aria-label', '轉動軌道方向，目前 ' + snap + ' 度');
  }
  function cycleOrientLock() {
    haptic(10);
    var cur = getCurRailDeg();
    var snap = ((Math.round(cur / 90) * 90) % 360 + 360) % 360;
    var next = (snap + 90) % 360;
    if (window.__v13Api && window.__v13Api.setRailRot) {
      window.__v13Api.setRailRot(next);
    }
    var valEl = $('v15RailRotVal');
    var fOut = $('v15RailFineOut');
    var fRng = $('v15RailFineRange');
    if (valEl) valEl.textContent = next + '° ' + arrowForRailDeg(next);
    if (fOut) fOut.textContent = '0°';
    if (fRng) fRng.value = '0';
    document.querySelectorAll('[data-rail-rot]').forEach(function (btn) {
      btn.classList.toggle('active', Number(btn.getAttribute('data-rail-rot')) === next);
    });
    syncRotateBtn();
    showToast('軌道方向：' + arrowForRailDeg(next) + ' ' + next + '°', 1300);
  }

  /* ---- Wire Bridges from cv-engine.js / cloud.js ---- */
  window.__v13Hooks = {
    onOpenLibrary: function () {
      switchTab('library', { silent: true, skipRefresh: true });
    },
    onOpenUpload: function () {
      switchTab('library', { silent: true, skipRefresh: true });
      var up = $('uploadPanel');
      if (up) up.hidden = false;
    },
    onOpenCloud: function () {
      switchTab('settings', { silent: true });
    },
    onLibraryUpdated: function (libCount, libMax) {
      updateStorageUi(libCount, libMax);
    },
    onReportShown: function () {
      haptic(18);
      setAlignDrawer(false);
    }
  };

  /* ---- Wire Interactions ---- */
  function wire() {
    // Bottom tab buttons
    document.querySelectorAll('.tab-btn[data-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.getAttribute('data-tab'));
      });
    });

    // Camera Shutter -> clicks hidden #mainBtn so cv-engine handles full lifecycle cleanly
    var triggerMain = function () {
      haptic(14);
      var mb = $('mainBtn');
      if (mb) mb.click();
      setTimeout(syncCameraChrome, 120);
    };
    var shutter = $('v13ShutterBtn');
    if (shutter) shutter.addEventListener('click', triggerMain);

    var idleOpen = $('idleOpenCamBtn');
    if (idleOpen) idleOpen.addEventListener('click', triggerMain);

    // Upload jump buttons
    var openUploadChooser = function () {
      haptic(10);
      switchTab('library');
      var inp = $('uploadInput');
      if (inp) inp.click();
    };
    ['idleUploadBtn', 'dockUploadBtn', 'v13UploadHeroBtn'].forEach(function (id) {
      var b = $(id);
      if (b) b.addEventListener('click', openUploadChooser);
    });

    // Align drawer toggle
    var dockAlign = $('dockAlignBtn');
    if (dockAlign) dockAlign.addEventListener('click', function () {
      haptic(8);
      var d = $('v13AlignDrawer');
      setAlignDrawer(d ? d.hidden : true);
    });
    var drawerClose = $('alignDrawerCloseBtn');
    if (drawerClose) drawerClose.addEventListener('click', function () { setAlignDrawer(false); });

    // Demo trigger on camera top bar
    var demoBtn = $('v13DemoBtn');
    if (demoBtn) demoBtn.addEventListener('click', function () {
      haptic(10);
      var db = $('demoLaunchBtn');
      if (db) db.click();
      setTimeout(syncCameraChrome, 120);
    });

    // Refresh library
    var libRef = $('libRefreshBtn');
    if (libRef) libRef.addEventListener('click', function () {
      if (window.__v13Api && window.__v13Api.refreshLibrary) window.__v13Api.refreshLibrary();
      showToast('已更新影片庫');
    });

    // Setup guide button in Settings → Advanced
    var guideBtn = $('v13SetupGuideBtn');
    if (guideBtn) guideBtn.addEventListener('click', function () {
      showToast('擺位：盤闊 70–90% · 45–70° · 光線均勻', 3200);
    });

    // Dual/single quick toggle sync label polish
    var dt = $('dualToggleBtn');
    if (dt) {
      dt.addEventListener('click', function () {
        haptic(8);
        setTimeout(function () {
          dt.classList.toggle('active', dt.getAttribute('aria-pressed') === 'true');
        }, 30);
      });
    }

    // Manual rotate lock (直 0° -> 橫 90° -> 橫 270°)
    var rotBtn = $('v14RotateBtn');
    if (rotBtn) rotBtn.addEventListener('click', cycleOrientLock);

    // Exit immersive full-screen camera mode
    var exitBtn = $('v14ExitCamBtn');
    if (exitBtn) exitBtn.addEventListener('click', function () {
      haptic(10);
      if (window.__v13Api) {
        if (window.__v13Api.stopCamera) window.__v13Api.stopCamera();
        if (window.__v13Api.applyOrientLock) window.__v13Api.applyOrientLock('auto');
      }
      document.body.classList.remove('cam-immersive');
      setAlignDrawer(false);
      setTimeout(syncCameraChrome, 100);
    });

    // Independent rail rotation: 4 cardinal buttons (0/90/180/270) + ±45° fine slider
    var railBaseDeg = 0;
    function arrowForDeg(d) {
      var n = ((Math.round(d / 90) * 90) % 360 + 360) % 360;
      return n === 90 ? '→' : n === 180 ? '↓' : n === 270 ? '←' : '↑';
    }
    function syncRailRotUi(base, fine) {
      var total = ((base + fine) % 360 + 360) % 360;
      var valEl = $('v15RailRotVal');
      var fOut = $('v15RailFineOut');
      var fRng = $('v15RailFineRange');
      if (valEl) valEl.textContent = Math.round(total) + '° ' + arrowForDeg(total);
      if (fOut) fOut.textContent = (fine > 0 ? '+' : '') + fine + '°';
      if (fRng && !fRng.matches(':active')) fRng.value = String(fine);
      document.querySelectorAll('[data-rail-rot]').forEach(function (btn) {
        btn.classList.toggle('active', Number(btn.getAttribute('data-rail-rot')) === base);
      });
    }
    function applyRailRot(base, fine) {
      railBaseDeg = ((base % 360) + 360) % 360;
      var total = ((railBaseDeg + fine) % 360 + 360) % 360;
      if (window.__v13Api && window.__v13Api.setRailRot) {
        window.__v13Api.setRailRot(total);
      }
      syncRailRotUi(railBaseDeg, fine);
    }
    document.querySelectorAll('[data-rail-rot]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        haptic(10);
        var deg = Number(btn.getAttribute('data-rail-rot')) || 0;
        applyRailRot(deg, 0);
      });
    });
    var fineInp = $('v15RailFineRange');
    if (fineInp) fineInp.addEventListener('input', function () {
      applyRailRot(railBaseDeg, Number(fineInp.value) || 0);
    });
    if (window.__v13Api && window.__v13Api.getRailRot) {
      var curRot = window.__v13Api.getRailRot();
      var base0 = ((Math.round(curRot / 90) * 90) % 360 + 360) % 360;
      var fine0 = curRot - base0;
      if (fine0 > 180) fine0 -= 360;
      if (fine0 < -180) fine0 += 360;
      railBaseDeg = base0;
      syncRailRotUi(base0, Math.max(-45, Math.min(45, fine0)));
    }

    // First-visit 1-line tip
    var tip = $('firstVisitTip');
    var tipClose = $('firstVisitTipClose');
    try {
      if (tip && !localStorage.getItem(TIP_KEY)) tip.hidden = false;
    } catch (e) {}
    if (tipClose) tipClose.addEventListener('click', function () {
      if (tip) tip.hidden = true;
      try { localStorage.setItem(TIP_KEY, '1'); } catch (e) {}
    });

    // FrameFix "跳去落點" button handler (moved cleanly from stray patch script)
    document.addEventListener('click', function (ev) {
      if (ev.target && ev.target.id === 'ffJumpLandBtn') {
        var v = $('ffVideo');
        var scrub = $('ffScrub');
        var r = (typeof window.__lastReportLandingT === 'number') ? window.__lastReportLandingT : 0;
        if (v && !v.hidden && v.src) {
          v.pause();
          var targetT = Math.max(0, r - 0.35);
          try { v.currentTime = targetT; } catch (e) {}
          if (scrub) scrub.value = String(targetT);
        }
      }
    });

    // PWA Install prompt + Service Worker v13
    var installBtn = $('pwaInstallBtn');
    var isStandalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;
    var deferredPrompt = null;
    var isIos = /iP(hone|ad|od)/i.test(navigator.userAgent || '') && !window.MSStream;
    if (installBtn && !isStandalone && isIos) installBtn.hidden = false;

    window.addEventListener('beforeinstallprompt', function (ev) {
      ev.preventDefault();
      deferredPrompt = ev;
      if (installBtn && !isStandalone) installBtn.hidden = false;
    });
    window.addEventListener('appinstalled', function () {
      deferredPrompt = null;
      if (installBtn) installBtn.hidden = true;
    });
    if (installBtn) {
      installBtn.addEventListener('click', function () {
        if (deferredPrompt) {
          deferredPrompt.prompt();
          deferredPrompt.userChoice.then(function () {
            deferredPrompt = null;
            installBtn.hidden = true;
          }).catch(function () {});
          return;
        }
        showToast(isIos ? 'Safari 底部「分享」→「加入主畫面」' : '瀏覽器選單 →「安裝應用程式」', 3600);
      });
    }

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.protocol === 'http:')) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function () {});
      });
    }

    // Periodic lightweight chrome sync (4 fps, negligible CPU)
    setInterval(syncCameraChrome, 250);
    syncCameraChrome();
  }

  window.__v13Ui = {
    switchTab: switchTab,
    setAlignDrawer: setAlignDrawer,
    showToast: showToast,
    syncCameraChrome: syncCameraChrome
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
  else wire();
})();

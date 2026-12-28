(function(){
  "use strict";
  var LOG_KEY = 'beySpinLog';
  var MAX_SCALE = 16000;
  var REDLINE_SP = 12000;
  var BX09_SERVICE = '55c4f000-f8eb-11ec-b939-0242ac120002';
  var BX09_WRITE_UUID = '55c4f001-f8eb-11ec-b939-0242ac120002';
  var BX09_NOTIFY_UUID = '55c4f002-f8eb-11ec-b939-0242ac120002';

  var st = {
    open: false,
    mode: 'analog',
    currentSp: 0,
    displaySp: 0,
    animRaf: null,
    log: [],
    bleDevice: null,
    bleWrite: null,
    bleNotify: null,
    lastCounter: null,
    demoTimer: null,
    rxBuf: []
  };

  function loadLog(){
    try {
      var arr = JSON.parse(localStorage.getItem(LOG_KEY) || '[]');
      st.log = Array.isArray(arr) ? arr : [];
    } catch(e){ st.log = []; }
  }
  function saveLog(){
    try {
      var realOnly = st.log.filter(function(r){ return r && r.source !== 'demo'; });
      localStorage.setItem(LOG_KEY, JSON.stringify(realOnly.slice(0, 200)));
    } catch(e){}
  }
  function spClass(sp, maxSp){
    if (maxSp > 0 && sp >= maxSp && sp >= 1000) return 'pb';
    if (sp >= REDLINE_SP) return 'high';
    if (sp >= 10000) return 'good';
    return '';
  }
  function spColorHex(sp, maxSp){
    if (maxSp > 0 && sp >= maxSp && sp >= 1000) return '#FFD95E';
    if (sp >= REDLINE_SP) return '#FF6B35';
    if (sp >= 10000) return '#35E065';
    return '#26E6FF';
  }
  function stats(){
    var real = st.log.filter(function(r){ return isFinite(r.sp) && r.sp > 0; });
    if (!real.length) return { count:0, max:0, avg:0 };
    var max = 0, sum = 0;
    real.forEach(function(r){ if (r.sp > max) max = r.sp; sum += r.sp; });
    return { count:real.length, max:max, avg:Math.round(sum / real.length) };
  }

  /* Pure SVG 7-segment digit renderer (offline, zero external fonts) */
  var SEG_MAP = {
    '0':'abcdef', '1':'bc', '2':'abged', '3':'abgcd', '4':'fgbc',
    '5':'afgcd', '6':'afgecd', '7':'abc', '8':'abcdefg', '9':'abcdfg', '-': 'g'
  };
  function render7SegSvg(text, cx, cy, digitW, digitH, gap, color){
    var s = String(text);
    var totalW = s.length * digitW + Math.max(0, s.length - 1) * gap;
    var x0 = cx - totalW / 2;
    var y0 = cy - digitH / 2;
    var t = Math.max(2.6, digitW * 0.17);
    var out = '';
    for (var i = 0; i < s.length; i++){
      var ch = s[i];
      var mask = SEG_MAP[ch] || '';
      var x = x0 + i * (digitW + gap);
      var hw = digitW - t, hh = (digitH - t) / 2;
      var segs = {
        a: 'M'+(x+t*0.6)+','+y0+' h'+(hw-t*0.2)+' l'+(t*0.4)+','+(t*0.5)+' l-'+(t*0.4)+','+(t*0.5)+' h-'+(hw-t*0.2)+' l-'+(t*0.4)+',-'+(t*0.5)+' Z',
        b: 'M'+(x+digitW)+','+(y0+t*0.6)+' v'+(hh-t*0.3)+' l-'+(t*0.5)+','+(t*0.4)+' l-'+(t*0.5)+',-'+(t*0.4)+' v-'+(hh-t*0.3)+' l'+(t*0.5)+',-'+(t*0.4)+' Z',
        c: 'M'+(x+digitW)+','+(y0+hh+t*0.8)+' v'+(hh-t*0.3)+' l-'+(t*0.5)+','+(t*0.4)+' l-'+(t*0.5)+',-'+(t*0.4)+' v-'+(hh-t*0.3)+' l'+(t*0.5)+',-'+(t*0.4)+' Z',
        d: 'M'+(x+t*0.6)+','+(y0+digitH)+' h'+(hw-t*0.2)+' l'+(t*0.4)+',-'+(t*0.5)+' l-'+(t*0.4)+',-'+(t*0.5)+' h-'+(hw-t*0.2)+' l-'+(t*0.4)+','+(t*0.5)+' Z',
        e: 'M'+x+','+(y0+hh+t*0.8)+' v'+(hh-t*0.3)+' l'+(t*0.5)+','+(t*0.4)+' l'+(t*0.5)+',-'+(t*0.4)+' v-'+(hh-t*0.3)+' l-'+(t*0.5)+',-'+(t*0.4)+' Z',
        f: 'M'+x+','+(y0+t*0.6)+' v'+(hh-t*0.3)+' l'+(t*0.5)+','+(t*0.4)+' l'+(t*0.5)+',-'+(t*0.4)+' v-'+(hh-t*0.3)+' l-'+(t*0.5)+',-'+(t*0.4)+' Z',
        g: 'M'+(x+t*0.6)+','+(y0+hh+t*0.15)+' h'+(hw-t*0.2)+' l'+(t*0.4)+','+(t*0.45)+' l-'+(t*0.4)+','+(t*0.45)+' h-'+(hw-t*0.2)+' l-'+(t*0.4)+',-'+(t*0.45)+' Z'
      };
      ['a','b','c','d','e','f','g'].forEach(function(k){
        var on = mask.indexOf(k) >= 0;
        out += '<path d="' + segs[k] + '" fill="' + (on ? color : 'rgba(255,255,255,0.055)') + '"/>';
      });
    }
    return out;
  }

  function polar(cx, cy, r, deg){
    var rad = (deg - 90) * Math.PI / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  }
  function arcPath(cx, cy, r, a0, a1){
    var p0 = polar(cx, cy, r, a0), p1 = polar(cx, cy, r, a1);
    var large = Math.abs(a1 - a0) > 180 ? 1 : 0;
    return 'M ' + p0.x.toFixed(1) + ' ' + p0.y.toFixed(1) +
      ' A ' + r + ' ' + r + ' 0 ' + large + ' 1 ' + p1.x.toFixed(1) + ' ' + p1.y.toFixed(1);
  }

  function drawGauge(val){
    var layer = document.getElementById('sgGaugeLayer');
    if (!layer) return;
    var s = stats();
    var sp = Math.max(0, Math.round(val));
    var frac = Math.max(0, Math.min(1, sp / MAX_SCALE));
    var cx = 180, cy = 162, rOuter = 132;
    var aStart = -132, aEnd = 132; /* 264 deg sports-car sweep */
    var aVal = aStart + (aEnd - aStart) * frac;
    var aRed = aStart + (aEnd - aStart) * (REDLINE_SP / MAX_SCALE);
    var accent = spColorHex(sp, s.max);
    var parts = [];

    /* Outer track ring */
    parts.push('<path d="' + arcPath(cx, cy, rOuter, aStart, aEnd) +
      '" fill="none" stroke="' + (st.mode === 'digital' ? '#FFFFFF' : '#253142') +
      '" stroke-width="' + (st.mode === 'digital' ? '4.5' : '14') + '" stroke-linecap="round"/>');

    /* Redline zone band (12k - 16k SP) */
    parts.push('<path d="' + arcPath(cx, cy, st.mode === 'digital' ? rOuter - 10 : rOuter, aRed, aEnd) +
      '" fill="none" stroke="' + (st.mode === 'digital' ? '#C92A1D' : 'rgba(255,68,45,0.38)') +
      '" stroke-width="' + (st.mode === 'digital' ? '11' : '14') + '" stroke-linecap="butt"/>');

    /* Analog glowing progress arc + tip glow */
    if (st.mode === 'analog' && frac > 0.005){
      parts.push('<path d="' + arcPath(cx, cy, rOuter, aStart, aVal) +
        '" fill="none" stroke="url(#sgCyanGrad)" stroke-width="14" stroke-linecap="round" filter="url(#sgGlow)"/>');
      var tip = polar(cx, cy, rOuter, aVal);
      parts.push('<circle cx="' + tip.x.toFixed(1) + '" cy="' + tip.y.toFixed(1) +
        '" r="11" fill="' + accent + '" opacity="0.32" filter="url(#sgGlow)"/>');
      parts.push('<circle cx="' + tip.x.toFixed(1) + '" cy="' + tip.y.toFixed(1) +
        '" r="5.5" fill="#FFFFFF"/>');
    }

    /* Fine ticks & numeric labels (0, 2k, ..., 16k) */
    var tickCount = 64;
    for (var i = 0; i <= tickCount; i++){
      var tf = i / tickCount;
      var ang = aStart + (aEnd - aStart) * tf;
      var isMajor = (i % 8 === 0);
      var isMid = (i % 4 === 0);
      var r1 = st.mode === 'digital' ? rOuter - 4 : rOuter - 15;
      var r2 = r1 - (isMajor ? 14 : isMid ? 9 : 5);
      var p1 = polar(cx, cy, r1, ang), p2 = polar(cx, cy, r2, ang);
      var inRed = (tf * MAX_SCALE >= REDLINE_SP);
      parts.push('<line x1="' + p1.x.toFixed(1) + '" y1="' + p1.y.toFixed(1) +
        '" x2="' + p2.x.toFixed(1) + '" y2="' + p2.y.toFixed(1) +
        '" stroke="' + (inRed ? '#FF5E42' : (isMajor ? '#FFFFFF' : '#7E93AD')) +
        '" stroke-width="' + (isMajor ? '2.6' : '1.2') + '"/>');
      if (isMajor){
        var lp = polar(cx, cy, r2 - 17, ang);
        var lbl = (i / 8) * 2;
        parts.push('<text x="' + lp.x.toFixed(1) + '" y="' + (lp.y + 4).toFixed(1) +
          '" text-anchor="middle" fill="' + (inRed ? '#FF907A' : '#DCE7F5') +
          '" font-size="13" font-weight="800" font-family="system-ui,sans-serif">' +
          (lbl === 0 ? '0' : lbl + 'k') + '</text>');
      }
    }

    if (st.mode === 'analog'){
      /* Tapered sports-car needle + concentric pivot hub */
      var nTip = polar(cx, cy, rOuter - 28, aVal);
      var nLeft = polar(cx, cy, 8, aVal - 90);
      var nRight = polar(cx, cy, 8, aVal + 90);
      var nTail = polar(cx, cy, 20, aVal + 180);
      parts.push('<polygon points="' +
        nTip.x.toFixed(1)+','+nTip.y.toFixed(1)+' '+
        nLeft.x.toFixed(1)+','+nLeft.y.toFixed(1)+' '+
        nTail.x.toFixed(1)+','+nTail.y.toFixed(1)+' '+
        nRight.x.toFixed(1)+','+nRight.y.toFixed(1) +
        '" fill="#FFFFFF" filter="url(#sgGlow)"/>');
      parts.push('<circle cx="'+cx+'" cy="'+cy+'" r="17" fill="#0B1018" stroke="#FFFFFF" stroke-width="3.5"/>');
      parts.push('<circle cx="'+cx+'" cy="'+cy+'" r="7" fill="#FFFFFF"/>');
      /* Bottom crisp 7-segment SP readout (centered clear of 0 / 16k labels) */
      parts.push(render7SegSvg(String(sp), cx, 248, 18, 32, 4.5, accent));
      parts.push('<text x="'+cx+'" y="282" text-anchor="middle" fill="#8FA5BF" font-size="12.5" font-weight="900" letter-spacing="2">SP / RPM</text>');
    } else {
      /* Digital HUD mode (image.png style: crisp 7-segment centered inside tick ring) */
      parts.push(render7SegSvg(String(sp), cx, 154, 24, 46, 5.5, sp > 0 && sp >= REDLINE_SP ? accent : '#FFFFFF'));
      parts.push('<text x="'+cx+'" y="208" text-anchor="middle" fill="#FFFFFF" font-size="22" font-style="italic" font-weight="900" letter-spacing="2">SP</text>');
      parts.push('<text x="'+cx+'" y="256" text-anchor="middle" fill="#7D93AE" font-size="11" font-weight="800" letter-spacing="1">BX-09 LAUNCH SPEED</text>');
    }

    layer.innerHTML = parts.join('');
  }

  function animateTo(targetSp){
    st.currentSp = Math.max(0, Math.round(targetSp));
    if (st.animRaf) cancelAnimationFrame(st.animRaf);
    var start = st.displaySp;
    var diff = st.currentSp - start;
    var t0 = performance.now();
    var dur = 480;
    function step(now){
      var k = Math.min(1, (now - t0) / dur);
      var eased = 1 - Math.pow(1 - k, 3);
      st.displaySp = start + diff * eased;
      drawGauge(st.displaySp);
      if (k < 1) st.animRaf = requestAnimationFrame(step);
      else st.animRaf = null;
    }
    st.animRaf = requestAnimationFrame(step);
  }

  function renderLogAndStats(){
    var s = stats();
    var mEl = document.getElementById('sgMaxSp');
    var aEl = document.getElementById('sgAvgSp');
    var cEl = document.getElementById('sgCount');
    if (mEl) mEl.textContent = s.max ? s.max.toLocaleString() : '0';
    if (aEl) aEl.textContent = s.avg ? s.avg.toLocaleString() : '0';
    if (cEl) cEl.textContent = String(s.count);

    var body = document.getElementById('sgLogBody');
    if (!body) return;
    if (!st.log.length){
      body.innerHTML = '<tr><td colspan="6" style="color:#7C90AA;text-align:center;padding:12px">未有紀錄。連接 BX-09、手動記一發或者撳「試錶 DEMO」。</td></tr>';
      return;
    }
    body.innerHTML = st.log.slice(0, 60).map(function(item, idx){
      var num = st.log.length - idx;
      var cls = spClass(item.sp, s.max);
      var tag = item.source === 'demo' ? '<span class="sg-tag demo">DEMO</span>'
        : item.source === 'ble' ? '<span class="sg-tag ble">BLE</span>'
        : '<span class="sg-tag">手動</span>';
      var tStr = item.at ? new Date(item.at).toLocaleTimeString('en-GB', { hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false }) : '—';
      return '<tr><td>#' + num + '</td>' +
        '<td><span class="sp-val ' + cls + '">' + Number(item.sp).toLocaleString() + '</span>' + tag + '</td>' +
        '<td>' + (item.zone || '—') + '</td>' +
        '<td>' + (typeof item.spinSec === 'number' && isFinite(item.spinSec) && item.spinSec > 0 ? item.spinSec.toFixed(1) + 's' : '—') + '</td>' +
        '<td>' + (typeof item.accel === 'number' && isFinite(item.accel) ? '×' + item.accel : '—') + '</td>' +
        '<td style="color:#8CA0B8">' + tStr + '</td></tr>';
    }).join('');
  }

  function addLaunchEntry(sp, source, skipSave){
    sp = Math.round(Number(sp));
    if (!isFinite(sp) || sp < 100 || sp > 35000) return;
    var rec = (typeof window.__beyLastReportRec === 'function' ? window.__beyLastReportRec() : null);
    var entry = {
      at: Date.now(),
      sp: sp,
      source: source || 'manual',
      zone: rec && rec.zone ? rec.zone.name : '',
      spinSec: rec && rec.spin && typeof rec.spin.spinSec === 'number' && isFinite(rec.spin.spinSec) ? rec.spin.spinSec : null,
      accel: rec && rec.telemetry && typeof rec.telemetry.outerAccelCount === 'number' && isFinite(rec.telemetry.outerAccelCount) ? rec.telemetry.outerAccelCount : null
    };
    st.log.unshift(entry);
    if (source !== 'demo' && !skipSave) saveLog();
    if (!skipSave){ renderLogAndStats(); animateTo(sp); }
  }

  /* ============================================================
     BX-09 BEY BATTLE PASS BLE DECODER (verified from reverse-eng)
     - a0 page (17 bytes): [3]=0x04 attached, [4]=battery byte,
       [7..8]=uint16LE highScore, [9..10]=uint16LE counter
     - b0..b6 pages (17 bytes each): 1 tag byte + 8 uint16LE SPs
     - b7 trailing checksum = sum(data bytes in b0..b7 except tags & last byte) % 256
     ============================================================ */
  function decodeBx09Payload(bytes){
    var arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    var out = { header:null, launches:[], checksumValid:null };
    var idx = 0;
    while (idx < arr.length){
      var tag = arr[idx];
      if (tag === 0xA0 && idx + 17 <= arr.length){
        var dv = new DataView(arr.buffer, arr.byteOffset + idx, 17);
        out.header = {
          attached: dv.getUint8(3) === 0x04,
          batteryRaw: dv.getUint8(4),
          batteryPct: Math.round(dv.getUint8(4) / 255 * 100),
          highScore: dv.getUint16(7, true),
          counter: dv.getUint16(9, true)
        };
        idx += 17;
      } else if (tag >= 0xB0 && tag <= 0xB7 && idx + 17 <= arr.length){
        var bStart = idx;
        var sum = 0, launches = [];
        for (var p = 0; p < 8 && (bStart + p * 17 + 17) <= arr.length; p++){
          var pTag = arr[bStart + p * 17];
          if (pTag !== (0xB0 + p)) break;
          for (var j = 1; j < 17; j++){
            if (p === 7 && j === 16) continue;
            sum = (sum + arr[bStart + p * 17 + j]) & 0xFF;
          }
          if (p < 7){
            for (var k = 1; k < 17; k += 2){
              var v = arr[bStart + p * 17 + k] | (arr[bStart + p * 17 + k + 1] << 8);
              /* Page b6 bytes 7..12 hold highScore/total/stored metadata */
              if (p === 6 && k >= 7) continue;
              if (v > 0 && v < 35000) launches.push(v);
            }
          }
          if (p === 7){
            out.checksumValid = (sum === arr[bStart + p * 17 + 16]);
          }
          idx += 17;
        }
        out.launches = launches;
      } else {
        break;
      }
    }
    return out;
  }

  function setBleStatus(text, dotCls, batPct){
    var el = document.getElementById('sgBleStatus');
    var dot = document.getElementById('sgBleDot');
    var bat = document.getElementById('sgBattery');
    if (el) el.textContent = text;
    if (dot) dot.className = 'sg-dot' + (dotCls ? ' ' + dotCls : '');
    if (bat){
      if (isFinite(batPct)){ bat.hidden = false; bat.textContent = '· 🔋 ' + batPct + '%'; }
      else bat.hidden = true;
    }
  }

  function ingestBleChunk(chunk){
    if (!chunk || !chunk.length) return { status:'empty' };
    var tag = chunk[0];
    if (tag === 0xA0 && chunk.length >= 17){
      var p0 = decodeBx09Payload(chunk);
      if (p0.header){
        var h = p0.header;
        setBleStatus(h.attached ? '已上膛・準備發射' : '已連接 BEYBLADE_TOOL01', h.attached ? 'ready' : 'ok', h.batteryPct);
        var shouldSync = (st.lastCounter !== null && h.counter > st.lastCounter);
        st.lastCounter = h.counter;
        if (shouldSync){
          if (p0.launches.length){
            addLaunchEntry(p0.launches[p0.launches.length - 1], 'ble');
          } else if (st.bleWrite){
            st.rxBuf = [];
            st.bleWrite.writeValueWithoutResponse(new Uint8Array([0x74])).catch(function(){});
          }
          return { status:'header-sync', counter:h.counter };
        }
        return { status:'header', counter:h.counter };
      }
    }
    /* Reassemble fragmented 17-byte BLE MTU pages b0..b7 (136 bytes total) */
    if (tag >= 0xB0 && tag <= 0xB7 && chunk.length < 136){
      if (tag === 0xB0) st.rxBuf = [];
      for (var bi = 0; bi < chunk.length; bi++) st.rxBuf.push(chunk[bi]);
      if (tag < 0xB7 && st.rxBuf.length < 136){
        return { status:'buffering', bytes:st.rxBuf.length };
      }
      var assembled = new Uint8Array(st.rxBuf);
      st.rxBuf = [];
      chunk = assembled;
    }
    var parsed = decodeBx09Payload(chunk);
    if (parsed.checksumValid === false){
      setBleStatus('BLE 校驗錯誤，已略過', 'warn');
      return { status:'bad-checksum' };
    }
    if (parsed.launches.length){
      var batch = parsed.launches.slice(-50);
      batch.forEach(function(sp){ addLaunchEntry(sp, 'ble', true); });
      saveLog();
      renderLogAndStats();
      animateTo(batch[batch.length - 1]);
      return { status:'synced', count:batch.length, checksumValid:parsed.checksumValid };
    }
    return { status:'noop' };
  }
  function handleBleNotify(ev){
    var dv = ev.target && ev.target.value;
    if (!dv) return;
    ingestBleChunk(new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength));
  }

  function connectBx09(){
    var note = document.getElementById('sgPlatformNote');
    if (!navigator.bluetooth){
      setBleStatus('此瀏覽器唔支援網頁藍牙', 'warn');
      if (note) note.innerHTML = '⚠ <b>iOS Safari 唔支援 Web Bluetooth</b>：請改用 <b>Android / 電腦 Chrome</b>、iOS <b>Bluefy</b> 瀏覽器試連；亦可以先用「手動記一發」或「試錶 DEMO」。Phase 3 原生 Swift 會用 CoreBluetooth 直連。';
      return;
    }
    setBleStatus('搜尋 BX-09 中…', 'warn');
    navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: 'BEYBLADE' }],
      optionalServices: [BX09_SERVICE]
    }).then(function(device){
      st.bleDevice = device;
      device.addEventListener('gattserverdisconnected', function(){
        setBleStatus('已斷線', 'warn');
        var sb = document.getElementById('sgSyncBtn');
        if (sb) sb.disabled = true;
      });
      return device.gatt.connect();
    }).then(function(server){
      return server.getPrimaryService(BX09_SERVICE);
    }).then(function(svc){
      return Promise.all([
        svc.getCharacteristic(BX09_WRITE_UUID).catch(function(){ return null; }),
        svc.getCharacteristic(BX09_NOTIFY_UUID)
      ]);
    }).then(function(chars){
      st.bleWrite = chars[0];
      st.bleNotify = chars[1];
      st.bleNotify.addEventListener('characteristicvaluechanged', handleBleNotify);
      return st.bleNotify.startNotifications();
    }).then(function(){
      setBleStatus('已連接 BX-09', 'ok');
      var sb = document.getElementById('sgSyncBtn');
      if (sb) sb.disabled = !st.bleWrite;
      if (st.bleWrite){
        /* Safe read-only status query (0x51). NEVER sends 0x75 wipe! */
        return st.bleWrite.writeValueWithoutResponse(new Uint8Array([0x51])).catch(function(){});
      }
    }).catch(function(err){
      if (err && err.name === 'NotFoundError') setBleStatus('未揀裝置', '');
      else setBleStatus('連線失敗：' + (err && err.message || '未知'), 'warn');
    });
  }

  function runDemo(){
    if (st.demoTimer){ clearInterval(st.demoTimer); st.demoTimer = null; }
    var seq = [8420, 11591, 10822, 14258];
    var i = 0;
    addLaunchEntry(seq[i++], 'demo');
    st.demoTimer = setInterval(function(){
      if (!st.open || i >= seq.length){ clearInterval(st.demoTimer); st.demoTimer = null; return; }
      addLaunchEntry(seq[i++], 'demo');
    }, 950);
  }

  function openGauge(){
    var modal = document.getElementById('spinGaugeModal');
    if (!modal) return;
    if (typeof stopDetection === 'function' && typeof state !== 'undefined' && state && state.detecting){
      try { stopDetection(false); } catch(e){}
    }
    st.open = true;
    modal.hidden = false;
    loadLog();
    renderLogAndStats();
    drawGauge(st.displaySp);
    var isIos = /iP(hone|ad|od)/i.test(navigator.userAgent || '') && !window.MSStream;
    if (isIos && !navigator.bluetooth){
      setBleStatus('iOS Safari 唔支援網頁藍牙', 'warn');
    }
  }
  function closeGauge(){
    var modal = document.getElementById('spinGaugeModal');
    st.open = false;
    if (st.demoTimer){ clearInterval(st.demoTimer); st.demoTimer = null; }
    if (modal) modal.hidden = true;
  }

  var openBtn = document.getElementById('gaugeOpenBtn');
  if (openBtn) openBtn.addEventListener('click', openGauge);
  var closeBtn = document.getElementById('sgCloseBtn');
  if (closeBtn) closeBtn.addEventListener('click', closeGauge);
  var bleBtn = document.getElementById('sgBleBtn');
  if (bleBtn) bleBtn.addEventListener('click', connectBx09);
  var syncBtn = document.getElementById('sgSyncBtn');
  if (syncBtn) syncBtn.addEventListener('click', function(){
    if (st.bleWrite) st.bleWrite.writeValueWithoutResponse(new Uint8Array([0x74])).catch(function(){});
  });
  var demoBtn = document.getElementById('sgDemoBtn');
  if (demoBtn) demoBtn.addEventListener('click', runDemo);
  var addBtn = document.getElementById('sgManualAddBtn');
  if (addBtn) addBtn.addEventListener('click', function(){
    var inp = document.getElementById('sgManualInput');
    var v = inp ? Number(inp.value) : 0;
    if (v > 0){ addLaunchEntry(v, 'manual'); inp.value = ''; }
  });
  var manualInp = document.getElementById('sgManualInput');
  if (manualInp) manualInp.addEventListener('keydown', function(ev){
    if (ev.key === 'Enter'){ var b = document.getElementById('sgManualAddBtn'); if (b) b.click(); }
  });
  var clearBtn = document.getElementById('sgClearBtn');
  if (clearBtn) clearBtn.addEventListener('click', function(){
    st.log = [];
    saveLog();
    renderLogAndStats();
    animateTo(0);
  });
  document.querySelectorAll('[data-sg-mode]').forEach(function(b){
    b.addEventListener('click', function(){
      st.mode = b.getAttribute('data-sg-mode') || 'analog';
      document.querySelectorAll('[data-sg-mode]').forEach(function(x){
        var on = x === b;
        x.classList.toggle('active', on);
        x.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      drawGauge(st.displaySp);
    });
  });
  document.addEventListener('keydown', function(ev){
    if (ev.key === 'Escape' && st.open) closeGauge();
  });

  window.__beyGauge = {
    open: openGauge,
    close: closeGauge,
    decodeBx09Payload: decodeBx09Payload,
    ingestBleChunk: ingestBleChunk,
    addLaunchEntry: addLaunchEntry,
    animateTo: animateTo,
    setMode: function(m){
      st.mode = m === 'digital' ? 'digital' : 'analog';
      document.querySelectorAll('[data-sg-mode]').forEach(function(x){
        var on = x.getAttribute('data-sg-mode') === st.mode;
        x.classList.toggle('active', on);
        x.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      drawGauge(st.displaySp);
    },
    getLog: function(){ return st.log; }
  };
  loadLog();
  renderLogAndStats();
  drawGauge(st.displaySp);
  window.__beyGauge.renderInline = function(){
    st.open = true;
    loadLog();
    renderLogAndStats();
    drawGauge(st.displaySp);
    var isIos = /iP(hone|ad|od)/i.test(navigator.userAgent || '') && !window.MSStream;
    if (isIos && !navigator.bluetooth) setBleStatus('iOS Safari 唔支援網頁藍牙', 'warn');
  };
  window.__beyGauge.stopDemo = function(){
    st.open = false;
    if (st.demoTimer){ clearInterval(st.demoTimer); st.demoTimer = null; }
  };
})();

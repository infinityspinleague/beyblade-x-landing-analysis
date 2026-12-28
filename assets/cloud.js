(function(){
  'use strict';
  var CFG_KEY = 'isCloudDriveCfgV1';
  var DEFAULT_FOLDER_ID = '1IbTCvNM3Iuk3Q5qmFG89y1gYoQ6oLSvz';
  var DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
  var CHUNK_SIZE = 5 * 1024 * 1024;

  var cfg = { clientId:'', folderId:DEFAULT_FOLDER_ID, autoUpload:false, wifiWarn:true };
  try {
    var saved = JSON.parse(localStorage.getItem(CFG_KEY) || 'null');
    if (saved){
      if (typeof saved.clientId === 'string') cfg.clientId = saved.clientId.trim();
      if (typeof saved.folderId === 'string' && saved.folderId.trim()) cfg.folderId = saved.folderId.trim();
      if (typeof saved.autoUpload === 'boolean') cfg.autoUpload = saved.autoUpload;
      if (typeof saved.wifiWarn === 'boolean') cfg.wifiWarn = saved.wifiWarn;
    }
  } catch(e){}

  var accessToken = '';
  var tokenExpiresAt = 0;
  var tokenClient = null;
  var gisLoading = null;
  var uploading = false;

  function saveCfg(){
    try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch(e){}
  }
  function isAuthorized(){
    return !!accessToken && Date.now() < tokenExpiresAt - 15000;
  }
  function el(id){ return document.getElementById(id); }
  function setStatus(msg, cls){
    var s = el('cloudStatus');
    if (!s) return;
    s.textContent = msg;
    s.className = 'cloud-status' + (cls ? ' ' + cls : '');
  }
  function setProgress(pct, label){
    var p = Math.max(0, Math.min(100, Math.round(pct)));
    var box = el('cloudProgressBox'), bar = el('cloudProgressBar'), lbl = el('cloudProgressLabel'), pv = el('cloudProgressPct');
    if (box) box.hidden = false;
    if (bar) bar.style.width = p + '%';
    if (lbl && label) lbl.textContent = label;
    if (pv) pv.textContent = p + '%';

    var toast = el('cloudToast'), tbar = el('cloudToastBar'), ttxt = el('cloudToastText'), tp = el('cloudToastPct');
    if (toast) toast.hidden = false;
    if (tbar) tbar.style.width = p + '%';
    if (ttxt && label) ttxt.textContent = label;
    if (tp) tp.textContent = p + '%';
  }
  function hideToastLater(ms){
    setTimeout(function(){
      var toast = el('cloudToast');
      if (toast && !uploading) toast.hidden = true;
    }, ms || 4500);
  }
  function syncModalUi(){
    var cid = el('cloudClientIdInput'), fid = el('cloudFolderIdInput');
    var au = el('cloudAutoUploadChk'), ww = el('cloudWifiWarnChk');
    if (cid && !cid.matches(':focus')) cid.value = cfg.clientId;
    if (fid && !fid.matches(':focus')) fid.value = cfg.folderId;
    if (au) au.checked = !!cfg.autoUpload;
    if (ww) ww.checked = !!cfg.wifiWarn;
    var ob = el('cloudOpenBtn');
    if (ob) ob.textContent = isAuthorized() ? '☁️ 已連線' : '☁️ 雲端';
    if (!cfg.clientId) setStatus('未設定 OAuth Client ID（打開下面教學 3 分鐘搞掂）。', '');
    else if (isAuthorized()) setStatus('已授權 Google Drive（有效至 ' + new Date(tokenExpiresAt).toTimeString().slice(0,5) + '）。', 'ok');
    else setStatus('已存 Client ID，撳「儲存並授權」連線。', '');
  }
  function openModal(){
    if (window.__v13Hooks && window.__v13Hooks.onOpenCloud){
      window.__v13Hooks.onOpenCloud();
      syncModalUi();
      return;
    }
    var m = el('cloudModal');
    if (!m) return;
    syncModalUi();
    m.hidden = false;
  }
  function closeModal(){
    var m = el('cloudModal');
    if (m) m.hidden = true;
  }
  function loadGis(){
    if (window.google && window.google.accounts && window.google.accounts.oauth2)
      return Promise.resolve();
    if (gisLoading) return gisLoading;
    gisLoading = new Promise(function(resolve, reject){
      var s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = function(){ resolve(); };
      s.onerror = function(){ gisLoading = null; reject(new Error('載入 Google 授權元件失敗，請檢查網絡。')); };
      document.head.appendChild(s);
    });
    return gisLoading;
  }
  function ensureAuth(interactive){
    if (isAuthorized()) return Promise.resolve(accessToken);
    if (!cfg.clientId){
      openModal();
      return Promise.reject(new Error('請先輸入 Google Cloud OAuth Web Client ID'));
    }
    return loadGis().then(function(){
      return new Promise(function(resolve, reject){
        tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: cfg.clientId,
          scope: DRIVE_SCOPE,
          callback: function(resp){
            if (resp && resp.access_token){
              accessToken = resp.access_token;
              tokenExpiresAt = Date.now() + (Number(resp.expires_in) || 3500) * 1000;
              syncModalUi();
              resolve(accessToken);
            } else {
              reject(new Error((resp && (resp.error_description || resp.error)) || 'Google 授權被取消'));
            }
          }
        });
        tokenClient.requestAccessToken({ prompt: interactive === false ? '' : 'consent' });
      });
    });
  }

  function formatStamp(){
    var d = new Date();
    function p(n){ return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' +
      p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }

  function initiateResumable(name, mimeType, totalSize, folderId){
    var meta = { name: name, mimeType: mimeType };
    if (folderId) meta.parents = [folderId];
    return fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,webViewLink', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + accessToken,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(totalSize)
      },
      body: JSON.stringify(meta)
    }).then(function(res){
      if (!res.ok) return res.text().then(function(t){ throw new Error('建立上載工作失敗 (' + res.status + '): ' + t.slice(0,120)); });
      var loc = res.headers.get('Location');
      if (!loc) throw new Error('Google Drive 未回傳 resumable URL');
      return loc;
    });
  }

  function uploadBlobResumable(blob, name, mimeType, folderId, labelPrefix, basePct, spanPct){
    var total = blob.size;
    return initiateResumable(name, mimeType, total, folderId).then(function(sessionUrl){
      var offset = 0;
      function sendChunk(attempt){
        var end = Math.min(total, offset + CHUNK_SIZE);
        var chunk = blob.slice(offset, end);
        var rangeHdr = 'bytes ' + offset + '-' + (end - 1) + '/' + total;
        var curMb = (end / 1048576).toFixed(1), totMb = (total / 1048576).toFixed(1);
        setProgress(basePct + (offset / Math.max(1, total)) * spanPct, labelPrefix + ' ' + curMb + '/' + totMb + ' MB');
        return fetch(sessionUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': mimeType,
            'Content-Range': rangeHdr
          },
          body: chunk
        }).then(function(res){
          if (res.status === 200 || res.status === 201){
            setProgress(basePct + spanPct, labelPrefix + ' 完成');
            return res.json();
          }
          if (res.status === 308){
            var rg = res.headers.get('Range');
            if (rg){
              var m = rg.match(/bytes=0-(\d+)/);
              offset = m ? (parseInt(m[1], 10) + 1) : end;
            } else {
              offset = end;
            }
            return sendChunk(0);
          }
          throw new Error('HTTP ' + res.status);
        }).catch(function(err){
          if (attempt < 3){
            var waitMs = 1000 * Math.pow(2, attempt);
            setProgress(basePct + (offset / Math.max(1, total)) * spanPct, '網絡中斷，' + (waitMs/1000) + 's 後自動重試…');
            return new Promise(function(r){ setTimeout(r, waitMs); }).then(function(){
              return sendChunk(attempt + 1);
            });
          }
          throw new Error('上載失敗（已重試 3 次）：' + (err && err.message ? err.message : err));
        });
      }
      return sendChunk(0);
    });
  }

  function buildCleanAuditPayload(opts){
    var recs = (opts && opts.recs) || [];
    return {
      app: 'InfinitySpin',
      uploadedAt: new Date().toISOString(),
      title: (opts && opts.title) || 'InfinitySpin 局數',
      userAgent: navigator.userAgent,
      videoFilename: (opts && opts.blobName) || '',
      hasVideo: !!(opts && opts.blob),
      recs: recs.map(function(r){
        return {
          label: r.label || 'A',
          score: r.score,
          zone: r.zone,
          nx: r.nx, ny: r.ny,
          landingT: r.landingT,
          contactT: r.contactT,
          userCorrected: !!r.userCorrected,
          estFrac: r.estFrac,
          spin: r.spin,
          telemetry: r.telemetry,
          samples: (r.samples || []).slice(0, 1200)
        };
      }),
      segmentGeom: opts && opts.segment && opts.segment.geom ? opts.segment.geom : null
    };
  }

  function uploadRound(opts){
    opts = opts || {};
    if (uploading){
      setStatus('有另一段片上載緊，請稍等。', '');
      return Promise.resolve(null);
    }
    var blob = opts.blob || null;
    if (!blob && opts.entry && opts.entry.blobUrl){
      return fetch(opts.entry.blobUrl).then(function(r){ return r.blob(); }).then(function(b){
        opts.blob = b;
        return uploadRound(opts);
      }).catch(function(err){
        setStatus('讀取本地影片失敗：' + err.message, 'err');
        return null;
      });
    }
    if (cfg.wifiWarn && navigator.connection && navigator.connection.type === 'cellular' && blob && blob.size > 15 * 1048576){
      if (!opts.silentIfUnauth && !confirm('你而家用緊流動數據，呢段片約 ' + (blob.size / 1048576).toFixed(1) + ' MB，確定繼續上載？')){
        return Promise.resolve(null);
      }
    }
    uploading = true;
    var stamp = 'bey_' + formatStamp();
    var jsonBlob = new Blob([JSON.stringify(buildCleanAuditPayload(opts), null, 2)], { type:'application/json' });

    return ensureAuth(!opts.silentIfUnauth).then(function(){
      var folderId = cfg.folderId || DEFAULT_FOLDER_ID;
      var tasks = [];
      setProgress(2, '☁️ 開始上載分析 JSON…');
      return uploadBlobResumable(jsonBlob, stamp + '_audit.json', 'application/json', folderId, 'JSON', 2, blob ? 10 : 96)
        .then(function(jsonMeta){
          tasks.push(jsonMeta);
          if (!blob) return tasks;
          var mime = (blob.type && blob.type.split(';')[0]) || 'video/mp4';
          var ext = mime.indexOf('mp4') >= 0 || /\.mp4$/i.test(opts.blobName || '') ? 'mp4' : 'webm';
          var vname = stamp + '.' + ext;
          return uploadBlobResumable(blob, vname, mime, folderId, '☁️ 上載原片', 12, 88).then(function(vMeta){
            tasks.push(vMeta);
            return tasks;
          });
        });
    }).then(function(uploaded){
      uploading = false;
      var msg = '✓ 已上載 ' + uploaded.length + ' 個檔到 Google Drive「落點專案」！';
      setStatus(msg, 'ok');
      setProgress(100, msg);
      var rsn = el('resultShareNote');
      if (rsn) rsn.textContent = msg + ' 返對話講聲「上載咗」我即刻幫你分析！';
      hideToastLater(5500);
      return uploaded;
    }).catch(function(err){
      uploading = false;
      var em = err && err.message ? err.message : String(err);
      setStatus('上載失敗：' + em, 'err');
      var ttxt = el('cloudToastText');
      if (ttxt) ttxt.textContent = '⚠ ' + em;
      hideToastLater(6500);
      return null;
    });
  }

  function wire(){
    var openBtn = el('cloudOpenBtn');
    var closeBtn = el('cloudCloseBtn');
    var saveBtn = el('cloudSaveAuthBtn');
    var discBtn = el('cloudDisconnectBtn');
    var copyBtn = el('cloudCopyOriginBtn');
    var auChk = el('cloudAutoUploadChk');
    var wwChk = el('cloudWifiWarnChk');
    if (openBtn) openBtn.addEventListener('click', openModal);
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (auChk) auChk.addEventListener('change', function(){ cfg.autoUpload = !!auChk.checked; saveCfg(); });
    if (wwChk) wwChk.addEventListener('change', function(){ cfg.wifiWarn = !!wwChk.checked; saveCfg(); });
    if (copyBtn) copyBtn.addEventListener('click', function(){
      var orig = 'https://infinityspinleague.github.io';
      if (navigator.clipboard) navigator.clipboard.writeText(orig).then(function(){ copyBtn.textContent = '已複製✓'; setTimeout(function(){ copyBtn.textContent = '複製'; }, 1800); }).catch(function(){});
    });
    if (saveBtn) saveBtn.addEventListener('click', function(){
      var cid = el('cloudClientIdInput'), fid = el('cloudFolderIdInput');
      cfg.clientId = cid ? cid.value.trim() : '';
      cfg.folderId = (fid && fid.value.trim()) ? fid.value.trim() : DEFAULT_FOLDER_ID;
      saveCfg();
      if (!cfg.clientId){ setStatus('請先貼上 Google OAuth Web Client ID。', 'err'); return; }
      setStatus('開啟 Google 授權視窗…', '');
      ensureAuth(true).then(function(){
        setStatus('✓ 授權成功！以後一撳「☁️ 上載雲端」直傳「落點專案」。', 'ok');
      }).catch(function(err){
        setStatus('授權失敗：' + err.message, 'err');
      });
    });
    if (discBtn) discBtn.addEventListener('click', function(){
      if (accessToken && window.google && window.google.accounts && window.google.accounts.oauth2){
        try { window.google.accounts.oauth2.revoke(accessToken, function(){}); } catch(e){}
      }
      accessToken = ''; tokenExpiresAt = 0;
      syncModalUi();
      setStatus('已登出 Google Drive 授權。', '');
    });
    var modal = el('cloudModal');
    if (modal) modal.addEventListener('click', function(ev){ if (ev.target === modal) closeModal(); });
    syncModalUi();
  }

  window.ISCloudDrive = {
    openModal: openModal,
    uploadRound: uploadRound,
    isAuthorized: isAuthorized,
    isAutoUploadEnabled: function(){ return !!cfg.autoUpload; }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
  else wire();
})();

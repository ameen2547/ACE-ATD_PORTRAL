/**
 * ============================================================================
 * ACE HR | Separate HR website (docs/HR_APP.md in ACE-ATD_PORTRAL)
 *
 * A second Apps Script project with its own link. It keeps no data: the page and every answer come from the main
 * system (ACE WORK ATTENDANCE), so an update of the main system updates this site too. Its only setting is the key made by a
 * Super Admin there, under "จัดการผู้ดูแลระบบ", pasted once on this site's first page.
 * ============================================================================
 */
var MAIN_URL_ = 'https:\/\/script.google.com/macros/s/AKfycbxZHguoGmCs0B1Ddxo1YZN_KIlRfSabaKkQ3CfrTwkjuh6Fmr-JHel9rQZlE9LxszpA7g/exec?hr=1';
var KEY_PROP_ = 'HR_SITE_KEY';

function doGet() {
  var key = savedKey_();
  var page = key ? page_(key) : { ok: false, code: 'BAD_KEY' };
  var out;
  if (page.ok) out = HtmlService.createHtmlOutput(page.value);
  else if (page.code === 'BAD_KEY') out = setupPage_(!!key);
  else out = HtmlService.createHtmlOutput('<p style="font:16px sans-serif;padding:24px">เปิดระบบ HR ไม่ได้ในตอนนี้ กรุณาโหลดหน้าใหม่อีกครั้ง<br><small>รหัสปัญหา ' + String(page.detail || page.code || '').replace(/[^A-Z0-9 _-]/gi, '').slice(0, 60) + '</small></p>');
  return out.setTitle('ACE HR | ระบบงานบุคคล')
    .setFaviconUrl('https:\/\/raw.githubusercontent.com/ameen2547/ACE-ATD_PORTRAL/main/assets/logo-192.png')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no');
}

// The page arrives packed, because it is over 1 MB as text.
function page_(key) {
  var res = post_(key, { action: 'page', gzip: true });
  if (!res.ok || !res.gzip) return res;
  try {
    return { ok: true, value: Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(res.gzip), 'application/x-gzip')).getDataAsString('UTF-8') };
  } catch (e) { console.error('Page could not be unpacked: ' + e); return { ok: false, code: 'UNREACHABLE', detail: 'UNPACK' }; }
}

// Every call of the page. The main system decides which functions this site may use and what the account may do.
function hrCall(fn, args) {
  var key = savedKey_();
  if (!key) return { ok: false, code: 'BAD_KEY', message: 'เว็บ HR ยังไม่ได้เชื่อมกับระบบหลัก' };
  return post_(key, { action: 'call', fn: String(fn || ''), args: Array.isArray(args) ? args : [] });
}

// First page: stores the key once the main system accepts it. A working key can't be replaced from here.
function saveHrSiteKey(value) {
  var key = String(value || '').trim();
  if (!/^[a-f0-9]{96}$/.test(key)) return { ok: false, message: 'รหัสไม่ครบ กรุณาคัดลอกใหม่ทั้งบรรทัด' };
  var old = savedKey_();
  if (old) {
    var now = post_(old, { action: 'ping' });
    if (now.ok) return { ok: false, message: 'เว็บนี้เชื่อมต่ออยู่แล้ว โหลดหน้าใหม่เพื่อเข้าใช้งาน' };
    if (now.code !== 'BAD_KEY') return now;
  }
  var check = post_(key, { action: 'ping' });
  if (!check.ok) return check;
  PropertiesService.getScriptProperties().setProperty(KEY_PROP_, key);
  return { ok: true };
}

function savedKey_() { return PropertiesService.getScriptProperties().getProperty(KEY_PROP_) || ''; }

function post_(key, command) {
  var detail = 'FETCH';
  try {
    // The key comes first: the main system reads a large message (an uploaded document) only when it starts with it.
    command = Object.assign({ key: key }, command);
    var res = UrlFetchApp.fetch(MAIN_URL_, { method: 'post', contentType: 'application/json', payload: JSON.stringify(command), muteHttpExceptions: true });
    var text = res.getContentText('UTF-8');
    // Shown on the error page and logged, so a failure can be told apart without the key or any data in it.
    detail = 'HTTP ' + res.getResponseCode() + ' SIZE ' + text.length;
    var out = res.getResponseCode() === 200 ? JSON.parse(text) : null;
    if (out && typeof out.ok === 'boolean') return out;
    console.error('Main system: ' + detail);
  } catch (e) { console.error('Main system: ' + detail + ' ' + e); }
  return { ok: false, code: 'UNREACHABLE', detail: detail, message: 'เชื่อมต่อระบบหลักไม่ได้ กรุณาลองใหม่' };
}

function setupPage_(replaced) {
  return HtmlService.createHtmlOutput('<!DOCTYPE html><html lang="th"><head><meta charset="UTF-8"><style>' +
    'body{margin:0;font-family:"Noto Sans Thai",system-ui,sans-serif;background:#eef4fb;color:#17263a}main{max-width:460px;margin:12vh auto;padding:28px;background:#fff;border-radius:14px}' +
    'h1{font-size:1.35rem;margin:0 0 8px}p{line-height:1.6;margin:0 0 16px}label{display:block;font-weight:600;margin-bottom:6px}' +
    'input,button{box-sizing:border-box;width:100%;font:inherit;padding:11px 12px;border-radius:9px;border:1px solid #9fb2c8}button{margin-top:12px;background:#1f5fbf;border-color:#1f5fbf;color:#fff;font-weight:600;cursor:pointer}' +
    'button:disabled{opacity:.6}#msg{margin:12px 0 0;color:#b3261e}</style></head><body><main><h1>เชื่อมเว็บ HR กับระบบหลัก</h1><p>' +
    (replaced ? 'รหัสเดิมถูกยกเลิกหรือเปลี่ยนแล้ว ' : '') + 'ให้ Super Admin เปิด ACE WORK ATTENDANCE เมนู "จัดการผู้ดูแลระบบ" กดสร้างรหัสเชื่อม แล้วนำมาใส่ที่นี่ ทำครั้งเดียว</p>' +
    '<form id="f"><label for="k">รหัสเชื่อม</label><input id="k" type="password" autocomplete="off" required><button id="b">เชื่อมต่อ</button><p id="msg" role="alert"></p></form></main><script>' +
    'var b=document.getElementById("b"),m=document.getElementById("msg");function done(r){b.disabled=false;m.textContent=r&&r.ok?"เชื่อมต่อแล้ว โหลดหน้านี้ใหม่เพื่อเข้าสู่ระบบ":(r&&r.message)||"เชื่อมต่อไม่ได้";if(r&&r.ok){m.style.color="#1b6e3c";b.style.display="none";}}' +
    'document.getElementById("f").addEventListener("submit",function(e){e.preventDefault();b.disabled=true;m.textContent="";google.script.run.withSuccessHandler(done).withFailureHandler(function(x){done({message:x&&x.message});}).saveHrSiteKey(document.getElementById("k").value);});' +
    '<\/script></body></html>');
}

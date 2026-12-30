/* BirZum Nasiya — server bilan aloqa (v45). index.html dagi <meta name="birzum-server"> manzilidan foydalanadi. */
try{ if(sessionStorage.getItem('birzum_tok')) document.documentElement.classList.add('booting'); }catch(e){}
window.BIRZUM_SERVER = {url: ((document.querySelector('meta[name="birzum-server"]') || {}).content || '').trim()};
/* ===== O'Z SERVERINGIZ (Firebase o'rniga) =====
   BIRZUM_SERVER.url bo'sh bo'lsa — sayt avvalgidek Firebase bilan ishlaydi.
   To'ldirilsa — barcha ma'lumotlar shu serverga (D:\server) yoziladi.
   Saytning qolgan kodi o'zgarmaydi: bu yerda Firebase bilan bir xil ko'rinishdagi
   kichik "o'rinbosar" yaratiladi va u so'rovlarni serverga yuboradi. */
(function(){
  var S = window.BIRZUM_SERVER || {};
  if(!S.url) return;
  var BASE = String(S.url).trim().replace(/\/+$/, '');
  window.__realFirebase = window.firebase;      // Firebase'dan ko'chirish uchun asl kutubxona
  window.__SERVER_MODE = true;
  window.__SERVER_BASE = BASE;

  // Server bilan aloqa uzilsa — ekranning yuqorisida ogohlantirish
  function banner(off, msg){
    var el = document.getElementById('srvOffBanner');
    if(!off){ if(el) el.remove(); return; }
    if(!document.body) return;
    if(!el){
      el = document.createElement('div'); el.id = 'srvOffBanner';
      el.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:#c62828;color:#fff;font:600 13px/1.4 sans-serif;padding:8px 14px;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.25)';
      document.body.appendChild(el);
    }
    el.textContent = msg;
  }
  async function call(op, body){
    var r;
    // v31: mobil internet bir lahzaga uzilsa — bir necha marta qayta urinamiz
    var payload = JSON.stringify(body || {});
    var safeOp = /^(get|list|set|del|stats|auth\/me|ping|tabel\/info|tabel\/list|staff|log\/query|sifat)$/.test(op);
    var tries = safeOp ? 4 : 1, lastErr = null;
    for(var t = 0; t < tries; t++){
      try{
        r = await fetch(BASE + '/api/' + op, {
          method: 'POST',
          headers: {'Content-Type': 'application/json', 'X-Token': (function(){ try{ return sessionStorage.getItem('birzum_tok') || ''; }catch(e){ return ''; } })()},
          body: payload
        });
        lastErr = null; break;
      }catch(e){ lastErr = e; r = null; if(t < tries - 1) await new Promise(function(ok){ setTimeout(ok, 1500 * (t + 1)); }); }
    }
    try{ if(lastErr) throw lastErr; }catch(e){
      banner(true, '⚠️ Server bilan aloqa yo‘q — Adminga murojaat qiling. Telegram: @birzumadmin');
      var er = new Error('Serverga ulanib bo‘lmadi. Adminga murojaat qiling (Telegram: @birzumadmin).');
      er.code = 'unavailable'; throw er;
    }
    if(r.status === 401) banner(false);
    else if(r.status >= 502 && r.status <= 504){
      banner(true, '⚠️ Server bilan aloqa yo‘q — Adminga murojaat qiling. Telegram: @birzumadmin');
      var er3 = new Error('Server javob bermayapti (' + r.status + ').'); er3.code = 'unavailable'; throw er3;
    }
    else banner(false);
    var j = null; try{ j = await r.json(); }catch(e){}
    if(!r.ok){
      var er2 = new Error((j && j.error) || ('Server xatosi: ' + r.status));
      er2.code = r.status === 401 ? 'permission-denied' : (r.status === 409 ? 'conflict' : 'server');
      er2.status = r.status; if(j && j.v !== undefined) er2.v = j.v; if(j && j.invalid) er2.invalid = j.invalid;
      if(r.status === 401 && j && j.auth && window.__authLost) window.__authLost();
      throw er2;
    }
    // v45: server format bo'yicha ogohlantirish qaytarsa — sahifaga xabar beramiz (saqlash baribir bajarilgan)
    if(j && Array.isArray(j.warn) && j.warn.length){ try{ window.dispatchEvent(new CustomEvent('birzum-warn', {detail: j.warn})); }catch(e){} }
    return j;
  }
  window.__serverCall = call;

  function snap(id, exists, data, v){
    return {id: id, exists: !!exists, data: function(){ return exists ? data : undefined; }, v: v,
            metadata: {hasPendingWrites: false, fromCache: false}};
  }
  function qsnap(list){
    var docs = list.map(function(d){ return snap(d.id, true, d.data); });
    return {docs: docs, size: docs.length, empty: !docs.length, forEach: function(f){ docs.forEach(f); }};
  }
  function autoId(){
    var c = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', s = '';
    var a = new Uint8Array(20); crypto.getRandomValues(a);
    for(var i = 0; i < 20; i++) s += c[a[i] % c.length];
    return s;
  }
  // Yozilayotgan (hali tugamagan) hujjatlar — onSnapshot eski nusxani qaytarib qo'ymasligi uchun
  var pend = {}, wseq = {};

  function DocRef(col, id){ this.col = col; this.id = String(id); }
  DocRef.prototype.get = async function(){
    var j = await call('get', {col: this.col, id: this.id});
    return snap(this.id, j.exists, j.data, j.v);
  };
  // v44: opts.ifv — brauzer oxirgi ko'rgan versiya; oraliqda boshqa oyna yozgan bo'lsa server 409 qaytaradi
  DocRef.prototype.set = async function(data, opts){
    var k = this.col + '/' + this.id;
    pend[k] = (pend[k] || 0) + 1; wseq[k] = (wseq[k] || 0) + 1;
    var body = {col: this.col, id: this.id, data: data};
    if(opts && opts.ifv !== undefined && opts.ifv !== null) body.ifv = opts.ifv;
    try{ return await call('set', body); }
    finally{ pend[k]--; }
  };
  DocRef.prototype.delete = async function(){
    await call('del', {col: this.col, id: this.id});
  };
  DocRef.prototype.onSnapshot = function(cb, errCb, opts){
    var self = this, k = this.col + '/' + this.id, lastV = (opts && opts.ifv) || null, stop = false, timer = null;
    async function tick(){
      if(stop) return;
      var startSeq = wseq[k] || 0;
      try{
        var j = await call('get', {col: self.col, id: self.id, ifv: lastV});
        if(!stop && !(pend[k] > 0) && (wseq[k] || 0) === startSeq && !j.same){
          lastV = j.v || null;
          cb(snap(self.id, j.exists, j.data, j.v));
        }
      }catch(e){ if(errCb) try{ errCb(e); }catch(_){} }
      if(!stop) timer = setTimeout(tick, document.hidden ? 30000 : 5000);
    }
    tick();
    return function(){ stop = true; clearTimeout(timer); };
  };

  function Query(col, field, value){ this.col = col; this.field = field; this.value = value; }
  Query.prototype.where = function(f, op, v){
    if(op !== '==') throw new Error('Serverda faqat "==" sharti qo‘llab-quvvatlanadi');
    return new Query(this.col, f, v);
  };
  Query.prototype.get = async function(){
    var body = {col: this.col};
    if(this.field !== undefined){ body.field = this.field; body.value = this.value; }
    var j = await call('list', body);
    return qsnap(j.docs || []);
  };
  function ColRef(col){ Query.call(this, col); }
  ColRef.prototype = Object.create(Query.prototype);
  ColRef.prototype.doc = function(id){ return new DocRef(this.col, id === undefined ? autoId() : id); };

  var DB = {
    collection: function(c){ return new ColRef(String(c)); },
    __ping: function(){ return call('ping', {}); }
  };
  var shim = {
    apps: [],
    initializeApp: function(cfg){
      var app = {name: '[DEFAULT]', options: cfg || {}, delete: async function(){
        var i = shim.apps.indexOf(app); if(i >= 0) shim.apps.splice(i, 1);
      }};
      shim.apps.push(app); return app;
    },
    firestore: Object.assign(function(){ return DB; }, {
      FieldValue: {serverTimestamp: function(){ return {__serverTimestamp: true}; }}
    })
  };
  window.firebase = shim;
})();

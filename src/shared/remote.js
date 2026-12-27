/* The locked line between the teacher's phone (remote/) and the player. Everything on it is encrypted with AES-GCM and a key
   that only these two have: first the one in the private QR code, then the one the player hands over after "Allow".
   So it also proves to each side who the other is. Both sides put a fresh random number (np, nl) into every message, and
   messages are counted: nothing can be changed, repeated or sent back.
   remoteLine(key, code, np, nl, me): me = 'p' (phone) or 'l' (laptop)
     .seal(object) → promise of the messages to send     .open(message) → promise of the object, or null while pieces are missing */
var REMOTE_PIECE = 12000;                          // PeerJS refuses messages over about 16,000 bytes
function rmB64(buf){ var b = new Uint8Array(buf), s = ''; for (var i=0;i<b.length;i++) s += String.fromCharCode(b[i]); return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); }
function rmBytes(s){ s = String(s).replace(/-/g,'+').replace(/_/g,'/'); while (s.length % 4) s += '='; var bin = atob(s), u = new Uint8Array(bin.length); for (var i=0;i<bin.length;i++) u[i] = bin.charCodeAt(i); return u; }
function rmRandom(n){ var b = new Uint8Array(n); crypto.getRandomValues(b); return rmB64(b); }
function remoteLine(key, code, np, nl, me){
  var k = crypto.subtle.importKey('raw', rmBytes(key), 'AES-GCM', false, ['encrypt', 'decrypt']), out = 0, last = 0, part = null;
  function how(iv, dir, i){ return { name: 'AES-GCM', iv: iv, additionalData: new TextEncoder().encode(['livequiz-remote', code, np, nl, dir, i].join('|')) }; }
  return {
    seal: function(o){
      var i = ++out, iv = crypto.getRandomValues(new Uint8Array(12));
      return k.then(function(k){ return crypto.subtle.encrypt(how(iv, me, i), k, new TextEncoder().encode(JSON.stringify(o))); }).then(function(c){
        var d = rmB64(iv) + '.' + rmB64(c), n = Math.ceil(d.length / REMOTE_PIECE), list = [];
        for (var j=0;j<n;j++) list.push({ t:'r', i: i, j: j, n: n, d: d.slice(j * REMOTE_PIECE, (j + 1) * REMOTE_PIECE) });
        return list;
      });
    },
    open: function(m){
      function int(x, lo, hi){ return typeof x === 'number' && Math.floor(x) === x && x >= lo && x <= hi; }
      if (!int(m.i, last + 1, 1e9) || !int(m.n, 1, 40) || !int(m.j, 0, m.n - 1) || typeof m.d !== 'string' || m.d.length > REMOTE_PIECE) return Promise.reject(new Error('not a message'));
      if (m.j === 0) part = { i: m.i, n: m.n, d: [] };
      if (!part || part.i !== m.i || part.n !== m.n || part.d.length !== m.j) return Promise.reject(new Error('pieces out of order'));
      part.d.push(m.d); if (part.d.length < m.n) return Promise.resolve(null);
      var i = m.i, d = part.d.join('').split('.'); part = null;
      return k.then(function(k){ return crypto.subtle.decrypt(how(rmBytes(d[0]), me === 'p' ? 'l' : 'p', i), k, rmBytes(d[1])); }).then(function(b){
        if (i <= last) throw new Error('repeated'); last = i; return JSON.parse(new TextDecoder().decode(b));
      });
    }
  };
}

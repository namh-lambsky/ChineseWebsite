const CACHE="hsk-neon-dialogues-v3";
const FILES=["./chinesseneon.html", "./learning-plus.js", "./learning-plus.css", "./hanzi-writer.min.js", "./hanzi-data.js", "./hsk-manifest.webmanifest", "./hsk-icon-192.png", "./hsk-icon-512.png", "./assets/img/historia5.jpg", "./assets/img/historia6.jpg", "./assets/img/historia7.jpg", "./assets/img/historia8.jpg", "./sentence-bank.js", "./assets/activities/gato-historias.svg", "./assets/activities/gato-dictados.svg", "./assets/activities/gato-voz.svg", "./assets/activities/gato-trazos.svg", "./assets/activities/gato-gramatica.svg", "./assets/activities/gato-tonos.svg", "./assets/activities/gato-completar.svg"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()));});
self.addEventListener("activate",e=>{e.waitUntil(self.clients.claim());});
self.addEventListener("fetch",e=>{
  if(e.request.method!=="GET" || new URL(e.request.url).origin!==self.location.origin) return;
  e.respondWith(fetch(e.request).then(r=>{
    if(r.ok) {const copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy));}
    return r;
  }).catch(()=>caches.match(e.request).then(r=>r || (e.request.mode==="navigate"?caches.match("./chinesseneon.html"):Response.error()))));
});

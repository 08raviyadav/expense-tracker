'use strict';
const CACHE = 'aaja-kati-v4.0.82';
const ASSETS = ['./','index.html','styles.css','app.js','manifest.webmanifest','icons/icon-192.png','icons/icon-512.png'];
self.addEventListener('install', e=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate', e=>{
  e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch', e=>{
  if(e.request.method!=='GET') return;
  if(new URL(e.request.url).pathname.endsWith('/update.json')) return;
  const networkFirst=/\.(html|js|css|json)$/.test(new URL(e.request.url).pathname) || e.request.mode==='navigate';
  if(networkFirst){ e.respondWith(fetch(e.request).then(res=>{ if(res.ok){const c2=res.clone(); caches.open(CACHE).then(c=>c.put(e.request,c2));} return res; }).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(hit=>hit||caches.match('index.html')))); return; }
  e.respondWith(
    caches.match(e.request, {ignoreSearch:true}).then(hit=>hit || fetch(e.request).then(res=>{
      if(res.ok){ const copy=res.clone(); caches.open(CACHE).then(c=>c.put(e.request,copy)); }
      return res;
    }).catch(()=>caches.match('index.html')))
  );
});

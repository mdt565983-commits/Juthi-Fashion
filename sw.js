self.addEventListener('fetch',e=>{
 const u=e.request.url;
 if(e.request.method!=='GET'||!(u.includes('/storage/v1/object/public/')||u.includes('cdn.jsdelivr.net')||u.includes('/icon-')))return;
 e.respondWith(caches.open('juthi-1').then(async c=>{
  const hit=await c.match(e.request);if(hit)return hit;
  const res=await fetch(e.request);if(res.ok||res.type==='opaque')c.put(e.request,res.clone());
  return res;
 }));
});

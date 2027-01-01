// Never persist authenticated pages, pairing codes, messages or API responses.
self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil(self.clients.matchAll({type:'window', includeUncontrolled:true}).then(tabs =>
    tabs.length ? tabs[0].focus() : self.clients.openWindow('/')))
})
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width"><h1>MyTwin</h1><p>Server tidak terjangkau. Status asisten belum diketahui.</p><a href="/">Coba lagi</a>',
    {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}}
  )))
})

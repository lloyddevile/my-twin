// A network-only service worker. Never persist chats, QR images or login responses.
self.addEventListener('push',event=>{
  let tag
  try {tag=event.data?.json().tag} catch {}
  event.waitUntil(self.registration.showNotification('MyTwin',{
    body:'Ada pembaruan. Buka MyTwin untuk melihatnya.',
    tag:'mytwin-'+(tag||'notice'),icon:'/icon-192.png',renotify:false
  }))
})
self.addEventListener('notificationclick',event=>{
  event.notification.close()
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(tabs=>{
    if(!tabs.length)return self.clients.openWindow('/#inbox')
    tabs[0].postMessage('inbox')
    return tabs[0].focus()
  }))
})
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width"><h1>MyTwin</h1><p>Server tidak terjangkau. Status asisten belum diketahui.</p><a href="/">Coba lagi</a>',
    {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}}
  )))
})

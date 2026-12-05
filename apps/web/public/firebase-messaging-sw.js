/* Draws the pushes that arrive while the app is closed or in the background, and opens their link on click. */
importScripts('https://www.gstatic.com/firebasejs/13.4.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'AIzaSyAToCdGEmSuTflZjTuQe5jxvyDtNrtcbM4',
  authDomain: 'cattuonggroup.firebaseapp.com',
  projectId: 'cattuonggroup',
  messagingSenderId: '293785841367',
  appId: '1:293785841367:web:ca16961bf5983e607a8a92',
});

firebase.messaging().onBackgroundMessage((payload) => {
  const d = payload.data || {};
  self.registration.showNotification(d.title || 'Thông báo', { body: d.body || '', icon: '/logo-cattuong.png', data: { link: d.link || '/' } });
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data && event.notification.data.link ? event.notification.data.link : '/', self.location.origin).href;
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list.find((c) => c.url.startsWith(self.location.origin));
    return open ? open.navigate(url).then((c) => c && c.focus()) : clients.openWindow(url);
  }));
});

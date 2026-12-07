/* Example Service Worker (place at site root as /firebase-messaging-sw.js) */
importScripts('https://www.gstatic.com/firebasejs/10.14.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.0/firebase-messaging-compat.js');
importScripts('https://cdn.ulaq.io/js/ulaq.js');

Ulaq.init({
  projectId: 'YOUR_PROJECT_ID',
  statsKey: 'YOUR_STATS_KEY',
});

firebase.initializeApp({
  apiKey: 'YOUR_FIREBASE_API_KEY',
  projectId: 'YOUR_FIREBASE_PROJECT_ID',
  messagingSenderId: 'YOUR_SENDER_ID',
  appId: 'YOUR_APP_ID',
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage(function (payload) {
  var nid = payload && payload.data && payload.data.nid;
  if (nid) {
    Ulaq.receipt({ nid: nid, status: 1 });
  }
});

self.addEventListener('notificationclick', function (event) {
  var nid =
    event.notification &&
    event.notification.data &&
    event.notification.data.nid;
  if (nid) {
    event.waitUntil(Ulaq.receipt({ nid: nid, status: 2 }));
  }
});

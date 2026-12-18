function createUlaq(root) {
  'use strict';

  var statsBaseUrl = 'https://stats.ulaq.io';
  var sendBaseUrl = 'https://send.ulaq.io';
  var projectId = '';
  var statsKey = '';
  var sdkVersion = '1.3.0';
  var fidPattern = /^(?:[A-Za-z0-9_-]{11}|[cdef][A-Za-z0-9_-]{21})$/;
  var nidPattern = /^[A-Za-z0-9._:-]{1,128}$/;
  var isTestDeviceKey = 'ulaq.is_test_device';
  var isTestDeviceFlag = false;
  var userIdKey = 'ulaq.user_id';
  var userIdClearedKey = 'ulaq.user_id_cleared';
  var registrationKey = 'ulaq.registration';
  var memoryUserId = '';
  var memoryUserIdCleared = false;
  var memoryRegistration = '';
  var onlineHookAttached = false;

  function trim(value) {
    return value == null ? '' : String(value).trim();
  }

  function isFid(value) {
    return fidPattern.test(trim(value));
  }

  function requireInit() {
    if (!projectId || !statsKey) {
      throw new Error('Call Ulaq.init first');
    }
  }

  function clientId() {
    var key = 'ulaq.clientId';
    var id = '';
    try {
      id = trim(localStorage.getItem(key)).toLowerCase();
    } catch (error) {
      id = '';
    }
    if (!id) {
      id = (
        root.crypto && crypto.randomUUID
          ? crypto.randomUUID()
          : String(Date.now()) + Math.random().toString(16).slice(2)
      ).toLowerCase();
      try {
        localStorage.setItem(key, id);
      } catch (error) {
        /* private mode */
      }
    }
    return id;
  }

  function bytesToBase64(bytes) {
    var text = '';
    for (var i = 0; i < bytes.length; i++) {
      text += String.fromCharCode(bytes[i]);
    }
    return btoa(text);
  }

  function sign(method, path, body) {
    var unix = Math.floor(Date.now() / 1000);
    var canonical = [method, path, String(unix), body].join('\n');
    var encoder = new TextEncoder();
    return crypto.subtle
      .importKey(
        'raw',
        encoder.encode(statsKey),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
      )
      .then(function (key) {
        return crypto.subtle.sign('HMAC', key, encoder.encode(canonical));
      })
      .then(function (mac) {
        return {
          timestamp: String(unix),
          signature: bytesToBase64(new Uint8Array(mac)),
        };
      });
  }

  var retryDelaysSeconds = [30, 120, 600, 1800, 3600];
  var maxPending = 200;
  var maxSentReceipts = 200;
  var pendingMaxAgeMs = 48 * 60 * 60 * 1000;
  var helloTtlMs = 24 * 60 * 60 * 1000;
  var pendingStorageKey = 'ulaq.pending_queue';
  var sentReceiptsKey = 'ulaq.sent_receipts';
  var helloHashKey = 'ulaq.hello_hash';
  var helloSentAtKey = 'ulaq.hello_sent_at';
  var memoryPending = [];
  var memorySentReceipts = Object.create(null);
  var memoryHelloHash = '';
  var memoryHelloSentAt = 0;
  var inFlightHelloHash = '';
  var inFlightHelloPromise = null;
  var scheduledKeys = Object.create(null);
  var retryAttempt = 0;
  var retryTimer = null;

  function bytesToHex(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) {
      var h = bytes[i].toString(16);
      out += h.length === 1 ? '0' + h : h;
    }
    return out;
  }

  function readTestDevice() {
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem(isTestDeviceKey);
        if (raw === '1' || raw === 'true') return true;
        if (raw === '0' || raw === 'false') return false;
      }
    } catch (error) {
      /* ServiceWorker or private mode */
    }
    return isTestDeviceFlag;
  }

  function writeTestDevice(enabled) {
    isTestDeviceFlag = Boolean(enabled);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(isTestDeviceKey, isTestDeviceFlag ? '1' : '0');
      }
    } catch (error) {
      /* ServiceWorker or private mode */
    }
  }

  function readUserId() {
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = trim(localStorage.getItem(userIdKey));
        if (raw) return raw;
      }
    } catch (error) {
      /* ServiceWorker or private mode */
    }
    return memoryUserId;
  }

  function readUserIdCleared() {
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem(userIdClearedKey);
        if (raw === '1') return true;
        if (raw === '0') return false;
      }
    } catch (error) {
      /* ServiceWorker or private mode */
    }
    return memoryUserIdCleared;
  }

  function writeUserId(value) {
    var clean = trim(value).slice(0, 128);
    if (!clean) {
      clearUserId();
      return;
    }
    memoryUserId = clean;
    memoryUserIdCleared = false;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(userIdKey, clean);
        localStorage.setItem(userIdClearedKey, '0');
      }
    } catch (error) {
      /* ServiceWorker or private mode */
    }
  }

  function clearUserId() {
    memoryUserId = '';
    memoryUserIdCleared = true;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(userIdKey);
        localStorage.setItem(userIdClearedKey, '1');
      }
    } catch (error) {
      /* ServiceWorker or private mode */
    }
  }

  function readRegistration() {
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = trim(localStorage.getItem(registrationKey));
        if (raw) return raw;
      }
    } catch (error) {
      /* ServiceWorker or private mode */
    }
    return memoryRegistration;
  }

  function writeRegistration(value) {
    var clean = trim(value);
    if (!clean) return;
    memoryRegistration = clean;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(registrationKey, clean);
      }
    } catch (error) {
      /* ServiceWorker or private mode */
    }
  }

  function helloFingerprint(payload) {
    var canonical = [
      projectId,
      payload.clientId || '',
      payload.fid || payload.token || '',
      payload.locale || '',
      payload.isEmulator ? '1' : '0',
      payload.debugMode ? '1' : '0',
      payload.isTestDevice ? '1' : '0',
      payload.userId !== undefined ? (payload.userId || '__cleared__') : '',
      payload.appVersionCode || '',
      payload.sdkVersion || '',
      payload.osVersion || '',
      payload.appVersion || '',
      payload.brand || '',
      payload.model || '',
    ].join('\x1f');
    var encoder = new TextEncoder();
    return crypto.subtle
      .digest('SHA-256', encoder.encode(canonical))
      .then(function (buf) {
        return bytesToHex(new Uint8Array(buf));
      });
  }

  function readHelloState() {
    var hash = memoryHelloHash;
    var sentAt = memoryHelloSentAt;
    try {
      if (typeof localStorage !== 'undefined') {
        var storedHash = trim(localStorage.getItem(helloHashKey));
        var storedAt = parseInt(localStorage.getItem(helloSentAtKey) || '0', 10);
        if (storedHash && isFinite(storedAt) && storedAt > 0) {
          hash = storedHash;
          sentAt = storedAt;
        }
      }
    } catch (error) {
      /* ServiceWorker or private mode */
    }
    return { hash: hash, sentAt: sentAt };
  }

  function recordHelloSent(hash) {
    var now = Date.now();
    memoryHelloHash = hash;
    memoryHelloSentAt = now;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(helloHashKey, hash);
        localStorage.setItem(helloSentAtKey, String(now));
      }
    } catch (error) {
      /* ServiceWorker or private mode */
    }
  }

  function isHelloFresh(hash) {
    if (!hash) return false;
    var state = readHelloState();
    if (!state.hash || state.hash !== hash || state.sentAt <= 0) return false;
    var elapsed = Date.now() - state.sentAt;
    return elapsed >= 0 && elapsed < helloTtlMs;
  }

  function itemKey(item) {
    return item.kind === 'hello' ? 'hello' : 'r:' + item.nid + ':' + item.status;
  }

  function readPending() {
    var now = Date.now();
    var list = memoryPending;
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem(pendingStorageKey);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            list = parsed;
          }
        }
      }
    } catch (error) {
      /* ServiceWorker or private mode */
    }
    return list.filter(function (item) {
      return item && typeof item.at === 'number' && now - item.at < pendingMaxAgeMs;
    });
  }

  function writePending(list) {
    memoryPending = list;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(pendingStorageKey, JSON.stringify(list));
      }
    } catch (error) {
      /* ServiceWorker or private mode */
    }
  }

  function samePending(a, b) {
    if (!a || !b || a.kind !== b.kind) return false;
    return a.kind === 'hello' || (a.nid === b.nid && a.status === b.status);
  }

  function readSentReceipts() {
    var now = Date.now();
    var map = memorySentReceipts;
    try {
      if (typeof localStorage !== 'undefined') {
        var raw = localStorage.getItem(sentReceiptsKey);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            map = parsed;
          }
        }
      }
    } catch (error) {
      /* ServiceWorker or private mode */
    }
    var out = Object.create(null);
    var keys = Object.keys(map);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
        continue;
      }
      var ts = map[k];
      if (typeof ts === 'number' && ts > 0 && now - ts < pendingMaxAgeMs) {
        out[k] = ts;
      }
    }
    return out;
  }

  function markReceiptSent(nid, status) {
    if (!nid) return;
    var map = readSentReceipts();
    map[nid + ':' + status] = Date.now();
    var entries = Object.keys(map).map(function (k) {
      return [k, map[k]];
    });
    if (entries.length > maxSentReceipts) {
      entries.sort(function (a, b) {
        return b[1] - a[1];
      });
      entries = entries.slice(0, maxSentReceipts);
    }
    var next = Object.create(null);
    for (var i = 0; i < entries.length; i++) {
      next[entries[i][0]] = entries[i][1];
    }
    memorySentReceipts = next;
    try {
      if (typeof localStorage !== 'undefined') {
        var plain = {};
        for (var j = 0; j < entries.length; j++) {
          plain[entries[j][0]] = entries[j][1];
        }
        localStorage.setItem(sentReceiptsKey, JSON.stringify(plain));
      }
    } catch (error) {
      /* ServiceWorker or private mode */
    }
  }

  function isReceiptRecorded(item) {
    if (!item || item.kind !== 'receipt' || !item.nid) return false;
    var sent = readSentReceipts();
    if (sent[item.nid + ':' + item.status]) return true;
    var existing = readPending();
    for (var i = 0; i < existing.length; i++) {
      if (samePending(existing[i], item)) return true;
    }
    return false;
  }

  function enqueuePending(item) {
    var existing = readPending();
    var match = null;
    for (var i = 0; i < existing.length; i++) {
      if (samePending(existing[i], item)) {
        match = existing[i];
        break;
      }
    }
    var merged = {
      kind: item.kind,
      nid: item.nid,
      status: item.status,
      token: item.token,
      at: match ? match.at : item.at || Date.now(),
    };
    var next = existing.filter(function (it) {
      return !samePending(it, item);
    });
    next.push(merged);
    if (next.length > maxPending) {
      next = next.slice(next.length - maxPending);
    }
    writePending(next);
  }

  function removePending(item) {
    var next = readPending().filter(function (it) {
      return !samePending(it, item);
    });
    writePending(next);
  }

  function scheduleRetry(retryAfterSeconds) {
    if (retryTimer !== null) return;
    var base;
    if (typeof retryAfterSeconds === 'number' && retryAfterSeconds > 0) {
      base = retryAfterSeconds;
    } else {
      var idx = Math.min(retryAttempt, retryDelaysSeconds.length - 1);
      base = retryDelaysSeconds[idx];
      retryAttempt += 1;
    }
    var jitter = Math.random() * Math.max(1, base * 0.25);
    var delayMs = Math.round((base + jitter) * 1000);
    retryTimer = setTimeout(function () {
      retryTimer = null;
      flushPending();
    }, delayMs);
  }

  function isValidNid(value) {
    var clean = trim(value);
    return Boolean(clean) && clean !== '.' && clean !== '..' && nidPattern.test(clean);
  }

  function sendPendingItem(item) {
    if (item.kind === 'receipt') {
      if (!isValidNid(item.nid)) {
        removePending(item);
        return Promise.resolve(null);
      }
      if (readSentReceipts()[item.nid + ':' + item.status]) {
        removePending(item);
        return Promise.resolve(null);
      }
    }
    var payload;
    var path;
    var keepalive = false;
    var pidEnc = encodeURIComponent(projectId);
    if (item.kind === 'hello') {
      payload = deviceFields({ token: item.token });
      path = '/' + pidEnc + '/hi';
    } else {
      payload = {
        clientId: clientId(),
        platform: 'web',
        status: item.status,
      };
      path = '/' + pidEnc + '/n/' + item.nid;
      keepalive = true;
    }
    return post(statsBaseUrl, path, payload, { keepalive: keepalive }).then(
      function (res) {
        removePending(item);
        retryAttempt = 0;
        if (item.kind === 'hello') {
          return helloFingerprint(payload)
            .then(function (hash) {
              recordHelloSent(hash);
              return res;
            })
            .catch(function () {
              return res;
            });
        }
        markReceiptSent(item.nid, item.status);
        return res;
      },
      function (err) {
        var code = err && err.status ? err.status : 0;
        var retryable = !code || code === 408 || code === 429 || code >= 500;
        if (!retryable) {
          removePending(item);
          if (item.kind === 'receipt') {
            markReceiptSent(item.nid, item.status);
          }
          throw err;
        }
        enqueuePending(item);
        scheduleRetry(err && err.retryAfter);
        throw err;
      }
    );
  }

  function flushPending() {
    if (!projectId || !statsKey) return Promise.resolve();
    var items = readPending();
    writePending(items);
    var chain = Promise.resolve();
    items.forEach(function (item) {
      var key = itemKey(item);
      if (scheduledKeys[key]) return;
      chain = chain.then(function () {
        if (scheduledKeys[key]) return;
        scheduledKeys[key] = true;
        return sendPendingItem(item).then(
          function (res) {
            delete scheduledKeys[key];
            return res;
          },
          function (err) {
            delete scheduledKeys[key];
            throw err;
          }
        );
      });
    });
    return chain.catch(function () {});
  }

  function parseRetryAfter(headerValue) {
    if (!headerValue) return null;
    var seconds = parseInt(trim(headerValue), 10);
    if (!isFinite(seconds) || seconds <= 0) return null;
    return Math.min(Math.max(seconds, 1), 300);
  }

  function post(baseUrl, path, payload, opts) {
    requireInit();
    var body = JSON.stringify(payload);
    return sign('POST', path, body).then(function (signed) {
      var init = {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-timestamp': signed.timestamp,
          'x-signature': signed.signature,
        },
        body: body,
      };
      if (opts && opts.keepalive) {
        init.keepalive = true;
      }
      return fetch(baseUrl + '/v1' + path, init);
    }).then(function (response) {
      if (response.status === 204) {
        return null;
      }
      var retryAfter = parseRetryAfter(
        response.headers && response.headers.get && response.headers.get('retry-after')
      );
      return response.text().then(function (text) {
        var trimmed = trim(text);
        var parsed = trimmed;
        if (trimmed && trimmed.charAt(0) === '{') {
          try {
            parsed = JSON.parse(trimmed);
          } catch (e) {
            parsed = trimmed;
          }
        }
        if (!response.ok) {
          var msg = (parsed && typeof parsed === 'object' && parsed.message) || ('HTTP ' + response.status);
          var err = new Error(msg);
          err.status = response.status;
          if (retryAfter !== null) err.retryAfter = retryAfter;
          throw err;
        }
        if (parsed && typeof parsed === 'object' && parsed.status === false) {
          var apiMsg = parsed.message || 'Server rejected request';
          var lower = String(apiMsg).toLowerCase();
          var apiErr = new Error(apiMsg);
          apiErr.status = lower.indexOf('too many') !== -1
            ? 429
            : lower.indexOf('something went wrong') !== -1
              ? 500
              : 400;
          throw apiErr;
        }
        return parsed;
      });
    });
  }

  function get(baseUrl, pathAndQuery) {
    requireInit();
    return sign('GET', pathAndQuery, '').then(function (signed) {
      return fetch(baseUrl + '/v1' + pathAndQuery, {
        method: 'GET',
        headers: {
          'x-timestamp': signed.timestamp,
          'x-signature': signed.signature,
        },
      });
    }).then(function (response) {
      return response.text().then(function (text) {
        var trimmed = trim(text);
        var parsed = null;
        if (trimmed) {
          try {
            parsed = JSON.parse(trimmed);
          } catch (e) {
            parsed = null;
          }
        }
        if (!response.ok) {
          var msg = (parsed && parsed.message) || ('HTTP ' + response.status);
          var err = new Error(msg);
          err.status = response.status;
          throw err;
        }
        return parsed;
      });
    });
  }

  function deviceFields(extra) {
    var nav = root.navigator || {};
    var currentUserId = readUserId();
    var reg = extra && (extra.fid || extra.token)
      ? trim(extra.fid || extra.token)
      : '';
    var out = {
      clientId: clientId(),
      platform: 'web',
      locale: nav.language || '',
      isEmulator: false,
      debugMode: false,
      isTestDevice: readTestDevice(),
      appVersionCode: '0',
      sdkVersion: sdkVersion,
      osVersion: nav.platform || '',
      appVersion: '0',
      brand: 'web',
      model: nav.userAgent ? String(nav.userAgent).slice(0, 120) : 'web',
    };
    if (reg) {
      if (isFid(reg)) {
        out.fid = reg;
      } else {
        out.token = reg;
      }
    }
    if (currentUserId) {
      out.userId = currentUserId;
    } else if (readUserIdCleared()) {
      out.userId = '';
    }
    return out;
  }

  function submitItem(item, delayMs) {
    var key = itemKey(item);
    enqueuePending(item);
    scheduledKeys[key] = true;
    var start = delayMs > 0
      ? new Promise(function (resolve) { setTimeout(resolve, delayMs); })
      : Promise.resolve();
    return start.then(function () {
      return sendPendingItem(item).then(
        function (res) {
          delete scheduledKeys[key];
          flushPending();
          return res;
        },
        function (err) {
          delete scheduledKeys[key];
          throw err;
        }
      );
    });
  }

  var Ulaq = {
    init: function (options) {
      options = options || {};
      projectId = trim(options.projectId);
      statsKey = trim(options.statsKey);
      if (options.baseUrl) {
        statsBaseUrl = trim(options.baseUrl).replace(/\/+$/, '');
      }
      if (options.sendBaseUrl) {
        sendBaseUrl = trim(options.sendBaseUrl).replace(/\/+$/, '');
      }
      if (!projectId || !statsKey) {
        throw new Error('projectId and statsKey required');
      }
      writeTestDevice(Boolean(options.isTestDevice));
      if (options.userId != null && trim(options.userId)) {
        writeUserId(options.userId);
      }
      if (!onlineHookAttached && typeof root.addEventListener === 'function') {
        onlineHookAttached = true;
        root.addEventListener('online', function () {
          flushPending();
        });
      }
      flushPending();
      return clientId();
    },

    clientId: clientId,

    userId: function () {
      return readUserId() || null;
    },

    identify: function (userId) {
      var clean = trim(userId);
      if (!clean || clean.length > 128) {
        return Promise.reject(new Error('userId must be 1..128 characters'));
      }
      writeUserId(clean);
      if (!projectId || !statsKey) {
        return Promise.resolve(null);
      }
      return Ulaq.hello();
    },

    logout: function () {
      clearUserId();
      if (!projectId || !statsKey) {
        return Promise.resolve(null);
      }
      return Ulaq.hello();
    },

    isTestDevice: function () {
      return readTestDevice();
    },

    setTestDevice: function (enabled) {
      writeTestDevice(Boolean(enabled));
      if (!projectId || !statsKey) {
        return Promise.resolve(null);
      }
      return Ulaq.hello();
    },

    hello: function (options) {
      requireInit();
      options = options || {};
      var explicit = trim(options.fid) || trim(options.token);
      if (explicit) {
        writeRegistration(explicit);
      }
      var registration = explicit || readRegistration() || undefined;
      var payload = deviceFields({ token: registration });
      var item = {
        kind: 'hello',
        token: registration,
        at: Date.now(),
      };
      return helloFingerprint(payload).then(function (hash) {
        if (isHelloFresh(hash)) {
          flushPending();
          return null;
        }
        if (inFlightHelloHash === hash && inFlightHelloPromise) {
          return inFlightHelloPromise;
        }
        inFlightHelloHash = hash;
        var promise = submitItem(item, 0).then(
          function (res) {
            if (inFlightHelloHash === hash) {
              inFlightHelloHash = '';
              inFlightHelloPromise = null;
            }
            return res;
          },
          function (err) {
            if (inFlightHelloHash === hash) {
              inFlightHelloHash = '';
              inFlightHelloPromise = null;
            }
            throw err;
          }
        );
        inFlightHelloPromise = promise;
        return promise;
      });
    },

    receipt: function (options) {
      options = options || {};
      var nid = trim(options.nid);
      var status = options.status;
      if (!isValidNid(nid)) {
        return Promise.reject(new Error('nid required'));
      }
      if (status !== 1 && status !== 2) {
        return Promise.reject(new Error('status must be 1 or 2'));
      }
      var item = {
        kind: 'receipt',
        nid: nid,
        status: status,
        at: Date.now(),
      };
      if (isReceiptRecorded(item)) {
        return Promise.resolve(null);
      }
      // Spread delivered receipts across 0-15s (within ServiceWorker 30s waitUntil window).
      var delayMs = status === 1 ? Math.floor(Math.random() * 15000) : 0;
      return submitItem(item, delayMs);
    },

    inbox: function () {
      requireInit();
      var id = clientId();
      var path =
        '/' +
        encodeURIComponent(projectId) +
        '/notifications/inbox/' +
        encodeURIComponent(id);
      return get(sendBaseUrl, path).then(function (body) {
        if (!body || body.status !== true) {
          throw new Error((body && body.message) || 'inbox failed');
        }
        if (Array.isArray(body.data)) {
          return body.data;
        }
        if (body.data && Array.isArray(body.data.items)) {
          return body.data.items;
        }
        return [];
      });
    },

    isFid: isFid,

    isRecallPayload: function (payload) {
      if (!payload || typeof payload !== 'object') {
        return false;
      }
      var direct = trim(payload.ulaq_action).toLowerCase();
      if (direct === 'cancel') {
        return true;
      }
      if (payload.data && typeof payload.data === 'object') {
        return trim(payload.data.ulaq_action).toLowerCase() === 'cancel';
      }
      return false;
    },

    syncFid: function (fid) {
      var clean = trim(fid);
      if (!clean) {
        return Promise.reject(new Error('fid required'));
      }
      return Ulaq.hello({ fid: clean });
    },

    syncRegistration: function (input) {
      if (typeof input === 'string') {
        var clean = trim(input);
        if (!clean) {
          return Promise.reject(new Error('fid or token required'));
        }
        return isFid(clean)
          ? Ulaq.hello({ fid: clean })
          : Ulaq.hello({ token: clean });
      }
      return Ulaq.hello(input || {});
    },

    subscribe: function (options) {
      return topic(options, 'sub');
    },

    unsubscribe: function (options) {
      return topic(options, 'unsub');
    },
  };

  function topic(options, op) {
    options = options || {};
    var reg = trim(options.fid) || trim(options.token);
    var name = trim(options.topic);
    if (!reg || !name) {
      return Promise.reject(new Error('fid or token and topic required'));
    }
    var body = {
      topic: name,
      op: op,
    };
    if (isFid(reg)) {
      body.fid = reg;
    } else {
      body.token = reg;
    }
    return post(statsBaseUrl, '/' + encodeURIComponent(projectId) + '/topic', body);
  }

  return Ulaq;
}

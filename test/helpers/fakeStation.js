// -----------------------------------------------------------------------------
// A faithful in-memory Vodafone Station, answering as aiovodafone (Apache-2.0)
// expects each web interface to answer. It checks the password proofs with
// its own implementation of the hashes (written from aiovodafone, not taken
// from src/), the CSRF token, the cookies and the session:
//
// Sercomm:
//   - GET /login.html: `var csrf_token = '…'` in a script; every data
//     request must carry `csrf_token=<it>` in its query string;
//   - GET /data/user_lang.json: encryption_key and salt (an empty key: the
//     older challenge login, GET /data/login.json gives `challenge`);
//   - POST /data/login.json (cookie login_uid=1, after /data/reset.json):
//     answers "1", "2" (someone else is logged in) or "5" (refused); sets
//     the session cookie. `plainUser` boxes want the user name in clear;
//   - data pages without a session: 302 to /login.html.
//
// Technicolor:
//   - GET /api/v1/login_conf: public, data.ModelName;
//   - POST /api/v1/session/login `seeksalthash`, then the PBKDF2 proof;
//     MSG_LOGIN_150 when someone else is logged in; the session cookie;
//   - GET /api/v1/session/menu is required before any data page;
//   - data pages without a session: 401;
//   - POST /api/v1/sta_restart wants the X-CSRF-Token of init_page.
//
// `expire()` ends the session, `down` stops the box answering
// (ECONNREFUSED), `scheme` is the only scheme served (the other: refused on
// HTTP, a TLS error on HTTPS), `busy` simulates another session.
//
// `createNetwork({ host: station })` gives the `request` seam of
// src/vodafone/http.js, with the socket errors a real network raises.
// -----------------------------------------------------------------------------

import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const fixture = (name) =>
  JSON.parse(readFileSync(new URL(`../fixtures/vodafone/${name}.json`, import.meta.url), 'utf8'));

const sha256hex = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const hmacHex = (key, text) =>
  createHmac('sha256', Buffer.from(key, 'latin1'))
    .update(Buffer.from(text, 'latin1'))
    .digest('hex');
const sercommProof = (value, key) => hmacHex(key, hmacHex('$1$SERCOMM$', value));
const pbkdf = (value, salt) =>
  pbkdf2Sync(value, salt, 1000, 32, 'sha256').toString('hex').slice(0, 32);

const socketError = (code, afterConnect = false) => {
  const error = new Error(`connect ${code}`);
  error.code = code;
  error.afterConnect = afterConnect;
  return error;
};

const reply = (status, body, headers = {}) => ({
  status,
  headers: { 'content-type': 'text/html', ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

const jsonReply = (status, doc, headers = {}) =>
  reply(status, doc, { 'content-type': 'application/json', ...headers });

function parseCookies(header) {
  const cookies = new Map();
  for (const part of String(header ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0) {
      cookies.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
    }
  }
  return cookies;
}

/** The device list of a Sercomm overview fixture, as the box would hold it. */
function sercommHosts(overview) {
  const hosts = [];
  const lines = (key, fn) =>
    String(overview[key] ?? '')
      .split(';')
      .filter((line) => line.trim())
      .forEach((line) => hosts.push(fn(line.split('|'))));
  lines('wifi_user', ([state, type, name, mac, ip, , band]) => ({
    list: 'wifi_user',
    connected: state === 'on',
    type,
    name,
    mac,
    ip,
    band,
  }));
  lines('wifi_guest', ([state, type, name, mac, ip, , band]) => ({
    list: 'wifi_guest',
    connected: state === 'on',
    type,
    name,
    mac,
    ip,
    band,
  }));
  lines('ethernet', ([type, name, mac, ip]) => ({
    list: 'ethernet',
    connected: true,
    type,
    name,
    mac,
    ip,
  }));
  return hosts;
}

function technicolorHosts(doc) {
  return doc.data.hostTbl.map((host) => ({
    list: /WiFi/.test(host.layer1interface) ? 'wifi_user' : 'ethernet',
    connected: host.active === 'true',
    type: host.type,
    name: host.hostname,
    mac: host.physaddress,
    ip: host.ipaddress,
    layer: host.layer1interface,
  }));
}

export class FakeStation {
  /**
   * @param {object} [options]
   * @param {'sercomm'|'technicolor'} [options.variant]
   * @param {string} [options.username]
   * @param {string} [options.password]
   * @param {string} [options.encryptionKey] Sercomm; '' for the challenge login
   * @param {boolean} [options.plainUser] Sercomm wants the user name in clear
   * @param {'https'|'http'} [options.scheme] the only scheme served
   * @param {boolean} [options.withSupportPage] Sercomm statussupportstatus.json exists
   * @param {boolean} [options.httpsTimeout] HTTPS filtered (times out) instead of refused
   * @param {boolean} [options.htmlWhenExpired] Sercomm: the login page (200) instead of a 302
   */
  constructor({
    variant = 'sercomm',
    username = 'admin',
    password = 'station-pw',
    encryptionKey = 'a1b2c3d4e5f60718',
    plainUser = false,
    scheme = 'https',
    withSupportPage = true,
    httpsTimeout = false,
    htmlWhenExpired = false,
  } = {}) {
    this.httpsTimeout = httpsTimeout;
    this.htmlWhenExpired = htmlWhenExpired;
    // The next requests that hang (time out after the socket connected).
    this.hang = 0;
    this.resetDone = false;
    this.variant = variant;
    this.username = username;
    this.password = password;
    this.encryptionKey = encryptionKey;
    this.plainUser = plainUser;
    this.scheme = scheme;
    this.withSupportPage = withSupportPage;
    this.down = false;
    this.busy = false;
    // A restart takes the box down; `restartUp()` brings it back.
    this.restartGoesDown = true;
    this.session = null;
    this.counter = 0;
    this.logins = 0;
    this.failures = 0;
    this.restarts = 0;
    this.calls = [];
    this.csrf = null;
    this.challenge = null;
    this.menu = false;
    this.restartToken = null;
    if (variant === 'sercomm') {
      this.userData = fixture('sercomm-user-data');
      this.support = fixture('sercomm-status');
      this.hosts = sercommHosts(fixture('sercomm-overview'));
    } else {
      this.conf = fixture('technicolor-login-conf');
      this.status = fixture('technicolor-sta-status');
      this.hosts = technicolorHosts(fixture('technicolor-hosttbl'));
    }
  }

  // --- Test controls -------------------------------------------------------

  expire() {
    this.session = null;
    this.menu = false;
  }

  setActive(mac, connected, extra = {}) {
    let host = this.hosts.find((item) => item.mac.toLowerCase() === mac.toLowerCase());
    if (!host) {
      host = {
        list: 'wifi_user',
        type: 'smartphone',
        name: '',
        mac,
        ip: '',
        band: '2.4G',
        layer: 'Device.WiFi.SSID.1',
      };
      this.hosts.push(host);
    }
    Object.assign(host, extra, { connected });
  }

  setInternet(up) {
    if (this.variant === 'sercomm') {
      this.support = this.support.map((entry) =>
        'inter_ip_address' in entry ? { inter_ip_address: up ? '198.51.100.7' : '' } : entry,
      );
    } else {
      this.status.data.WANStatus = up ? 'Up' : 'Down';
    }
  }

  setUptimeSeconds(seconds) {
    if (this.variant === 'sercomm') {
      const minutes = Math.floor(seconds / 60);
      const value = `${Math.floor(minutes / 1440)}:${Math.floor(minutes / 60) % 24}:${minutes % 60}`;
      this.userData = this.userData.map((entry) =>
        'sys_uptime' in entry ? { sys_uptime: value } : entry,
      );
    } else {
      this.status.data.uptime = String(seconds);
    }
  }

  restartUp() {
    this.down = false;
  }

  // --- Network ---------------------------------------------------------------

  async handle(url, { method = 'GET', body, headers = {} } = {}) {
    const target = new URL(url);
    const scheme = target.protocol.slice(0, -1);
    if (this.down) {
      throw socketError('ECONNREFUSED');
    }
    if (scheme !== this.scheme) {
      if (scheme === 'https' && this.httpsTimeout) {
        throw socketError('ETIMEDOUT');
      }
      throw socketError(scheme === 'https' ? 'EPROTO' : 'ECONNREFUSED');
    }
    if (this.hang > 0) {
      this.hang -= 1;
      throw socketError('ETIMEDOUT', true);
    }
    const path = target.pathname;
    const query = target.searchParams;
    const fields = Object.fromEntries(new URLSearchParams(body ?? ''));
    const cookies = parseCookies(headers.cookie);
    this.calls.push({ method, path, fields, headers, query: Object.fromEntries(query) });
    return this.variant === 'sercomm'
      ? this.sercomm(method, path, query, fields, cookies)
      : this.technicolor(method, path, fields, cookies, headers);
  }

  sercommSession(cookies) {
    return this.session !== null && cookies.get('session_id') === this.session;
  }

  sercomm(method, path, query, fields, cookies) {
    const csrfOk = query.get('csrf_token') === this.csrf && this.csrf !== null;
    const page = (doc) => reply(200, doc);
    if (method === 'GET' && path === '/login.html') {
      this.counter += 1;
      this.csrf = `csrf${this.counter}abc`;
      this.resetDone = false;
      return reply(
        200,
        `<html><head><script type="text/javascript">var csrf_token = '${this.csrf}';</script>` +
          `<script>var is_login_page = 1;</script></head><body></body></html>`,
      );
    }
    if (method === 'GET' && path === '/data/user_lang.json') {
      return page([
        { encryption_key: this.encryptionKey },
        { salt: '0011223344556677' },
        { user_lang: 'en' },
      ]);
    }
    if (method === 'POST' && path === '/data/reset.json') {
      this.resetDone = csrfOk;
      return page('1');
    }
    if (method === 'GET' && path === '/data/login.json') {
      this.counter += 1;
      this.challenge = `chal${this.counter}f00d`;
      return page([{ challenge: this.challenge }]);
    }
    if (method === 'POST' && path === '/data/login.json') {
      if (!csrfOk || cookies.get('login_uid') !== '1' || !this.resetDone) {
        return page('0');
      }
      if (this.busy) {
        return page('2');
      }
      if (!this.sercommCredentials(fields)) {
        this.failures += 1;
        return page('5');
      }
      this.logins += 1;
      this.counter += 1;
      this.session = `sess${this.counter}`;
      return reply(200, '1', { 'set-cookie': [`session_id=${this.session}; path=/; HttpOnly`] });
    }
    if (!path.startsWith('/data/')) {
      return reply(404, '<html>Not Found</html>');
    }
    if (!this.sercommSession(cookies) || !csrfOk) {
      return this.htmlWhenExpired
        ? reply(200, "<html><script>var csrf_token = 'x';</script>login</html>")
        : reply(302, '', { location: '/login.html' });
    }
    if (method === 'GET' && path === '/data/overview.json') {
      const line = (host) =>
        host.list === 'ethernet'
          ? `${host.type}|${host.name}|${host.mac}|${host.ip}`
          : `${host.connected ? 'on' : 'off'}|${host.type}|${host.name}|${host.mac}|${host.ip}||${host.band ?? ''}`;
      const list = (name) =>
        this.hosts
          .filter((host) => host.list === name && (name !== 'ethernet' || host.connected))
          .map((host) => `${line(host)};`)
          .join('');
      return page({
        wifi_user: list('wifi_user'),
        wifi_guest: list('wifi_guest'),
        ethernet: list('ethernet'),
        sys_date_time: '01.12.2026 | 10:00 am',
      });
    }
    if (method === 'GET' && path === '/data/user_data.json') {
      return page(this.userData);
    }
    if (method === 'GET' && path === '/data/statussupportstatus.json' && this.withSupportPage) {
      return page(this.support);
    }
    if (method === 'POST' && path === '/data/statussupportrestart.json') {
      if (fields.restart_device === '1') {
        this.restarts += 1;
        this.expire();
        if (this.restartGoesDown) {
          this.down = true;
          throw socketError('ECONNRESET', true);
        }
      }
      return page('1');
    }
    return reply(404, '<html>Not Found</html>');
  }

  sercommCredentials({ LoginName, LoginPWD, challenge }) {
    if (!this.encryptionKey) {
      return (
        challenge === this.challenge &&
        LoginName === this.username &&
        LoginPWD === sha256hex(`${this.password}${this.challenge}`)
      );
    }
    const name = this.plainUser ? this.username : sercommProof(this.username, this.encryptionKey);
    return LoginName === name && LoginPWD === sercommProof(this.password, this.encryptionKey);
  }

  technicolor(method, path, fields, cookies, headers) {
    const session = this.session !== null && cookies.get('PHPSESSID') === this.session;
    if (method === 'GET' && path === '/api/v1/login_conf') {
      return jsonReply(200, this.conf);
    }
    if (method === 'POST' && path === '/api/v1/session/login') {
      if (fields.password === 'seeksalthash') {
        // One session at a time: an open one, ours or not, makes the box busy.
        if (this.busy || this.session !== null) {
          return jsonReply(200, { error: 'error', message: 'MSG_LOGIN_150' });
        }
        if (fields.username !== this.username) {
          return jsonReply(200, { error: 'error', message: 'MSG_LOGIN_1' });
        }
        return jsonReply(200, {
          error: 'ok',
          salt: 'Hk3sP0aV9wXq',
          saltwebui: 'WbUi7rT2mN4z',
        });
      }
      const proof = pbkdf(pbkdf(this.password, 'Hk3sP0aV9wXq'), 'WbUi7rT2mN4z');
      if (fields.username !== this.username || fields.password !== proof) {
        this.failures += 1;
        return jsonReply(200, { error: 'error', message: 'MSG_LOGIN_1' });
      }
      this.logins += 1;
      this.counter += 1;
      this.session = `tcsess${this.counter}`;
      this.menu = false;
      return jsonReply(
        200,
        { error: 'ok', message: 'MSG_LOGIN_1', data: { interface: 'WEB' } },
        { 'set-cookie': [`PHPSESSID=${this.session}; path=/; HttpOnly`] },
      );
    }
    if (!path.startsWith('/api/v1/')) {
      return reply(404, '<html>Not Found</html>');
    }
    if (!session) {
      return jsonReply(401, { error: 'error', message: 'MSG_SESSION_1' });
    }
    if (method === 'GET' && path === '/api/v1/session/menu') {
      this.menu = true;
      return jsonReply(200, { error: 'ok', message: 'menu', data: {} });
    }
    if (!this.menu) {
      return jsonReply(200, { error: 'error', message: 'MSG_MENU_NOT_LOADED' });
    }
    if (method === 'GET' && path === '/api/v1/sta_status') {
      return jsonReply(200, this.status);
    }
    if (method === 'GET' && path === '/api/v1/host/hostTbl') {
      return jsonReply(200, {
        error: 'ok',
        message: 'all values retrieved',
        data: {
          hostTbl: this.hosts.map((host, index) => ({
            __id: String(index + 1),
            physaddress: host.mac,
            ipaddress: host.ip,
            hostname: host.name,
            active: host.connected ? 'true' : 'false',
            layer1interface: host.layer ?? 'Device.WiFi.SSID.1',
            type: host.type,
          })),
        },
      });
    }
    if (method === 'GET' && path === '/api/v1/session/init_page') {
      this.counter += 1;
      this.restartToken = `tok${this.counter}`;
      return jsonReply(200, { error: 'ok', message: 'init', token: this.restartToken });
    }
    if (method === 'POST' && path === '/api/v1/sta_restart') {
      if (!this.restartToken || headers['x-csrf-token'] !== this.restartToken) {
        return jsonReply(200, { error: 'error', message: 'MSG_CSRF' });
      }
      this.restarts += 1;
      this.expire();
      if (this.restartGoesDown) {
        this.down = true;
        throw socketError('ECONNRESET', true);
      }
      return jsonReply(200, { error: 'ok', message: 'restart' });
    }
    if (method === 'POST' && path === '/api/v1/session/logout') {
      this.expire();
      return jsonReply(200, { error: 'ok', message: 'logout' });
    }
    return jsonReply(404, { error: 'error', message: 'not found' });
  }
}

export function createNetwork(stations) {
  return {
    stations,
    async request(url, options) {
      const target = new URL(url);
      const station = stations[target.hostname];
      if (!station) {
        throw socketError('EHOSTUNREACH');
      }
      return station.handle(url, options);
    },
  };
}

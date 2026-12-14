// -----------------------------------------------------------------------------
// A client of the local web interface of a Vodafone Station, for its two
// families, as the aiovodafone library (Apache-2.0, Simone Chemelli and
// contributors) behind the Home Assistant `vodafone_station` integration
// speaks to them:
//
//   Detection ("auto"): HTTPS first, then HTTP. GET api/v1/login_conf
//   answering JSON with data.ModelName is a Technicolor; GET login.html with
//   `var csrf_token = '…'` in its scripts is a Sercomm.
//
//   Sercomm: every request carries `?_=<time>&csrf_token=<token>`, the token
//   read in login.html. Login: data/user_lang.json gives `encryption_key` and
//   `salt`; cookie login_uid=1; POST data/reset.json; then POST
//   data/login.json with LoginName/LoginPWD hashed (src/vodafone/crypto.js;
//   the user name hashed first, then plain), or, without an encryption key,
//   the password hashed with the `challenge` of GET data/login.json. The
//   answer is a digit: 1 logged, 2 someone else is logged in, 3/4/5/7 wrong
//   credentials. The session lives in the cookies the box sets; once it ends,
//   the box redirects to /login.html (or answers 401, or an HTML page).
//
//   Technicolor: POST api/v1/session/login `password=seeksalthash` gives
//   `salt` and `saltwebui`; the second POST sends the PBKDF2 proof; then GET
//   api/v1/session/menu (the box refuses the next call without it).
//   MSG_LOGIN_150: someone else is logged in. The session lives in the
//   cookies; POST api/v1/session/logout ends it.
//
// The only write is the restart of the box (scene action "Restart the
// Vodafone Station"): Sercomm POST data/statussupportrestart.json
// restart_device=1; Technicolor POST api/v1/sta_restart with the CSRF token
// of api/v1/session/init_page. No Wi-Fi switch, no setting.
//
// The box allows one web session at a time: the session is kept between
// readings, and the integration never logs anyone else out.
// The network goes through the `request` seam (src/vodafone/http.js in
// production, an in-memory station in the tests).
// -----------------------------------------------------------------------------

import { sercommChallengeHash, sercommHash, technicolorHash } from './crypto.js';
import { BoxError, ERROR_KINDS, networkError } from './errors.js';
import { httpRequest } from './http.js';
import {
  flattenPage,
  hasSercommDevices,
  parseSercommDevices,
  parseSercommStatus,
  parseTechnicolorDevices,
  parseTechnicolorStatus,
} from './model.js';

export const VARIANTS = Object.freeze({
  SERCOMM: 'sercomm',
  TECHNICOLOR: 'technicolor',
});

// Socket errors of a box that took the restart and went down at once.
const RESTART_DROPS = new Set(['ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED']);

const SERCOMM_AUTH_CODES = new Set(['3', '4', '5', '7']);
const TECHNICOLOR_BUSY = 'MSG_LOGIN_150';

/** A request refused for want of a (valid) session. */
class NeedsSession extends Error {}

export const parseJson = (body) => {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
};

/** The cookies a response sets, as name=value pairs (attributes dropped). */
export function cookiesOf(headers) {
  const raw = headers?.['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const cookies = new Map();
  for (const line of list) {
    const pair = String(line).split(';')[0];
    const at = pair.indexOf('=');
    if (at > 0) {
      cookies.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
    }
  }
  return cookies;
}

/** The CSRF token of the Sercomm login page, or null. */
export function csrfOf(html) {
  const match = /csrf_token\s*=\s*['"]([^'"]*)['"]/.exec(String(html ?? ''));
  return match ? match[1] : null;
}

const form = (fields) => new URLSearchParams(fields).toString();

const isRedirect = (status) => status >= 300 && status < 400;

export class StationClient {
  /**
   * @param {object} options
   * @param {string} options.host
   * @param {number|null} [options.port]
   * @param {'http'|'https'|null} [options.scheme] null: HTTPS, then HTTP
   * @param {string} options.username
   * @param {string} options.password
   * @param {'auto'|'sercomm'|'technicolor'} [options.model]
   * @param {Function} [options.request] network seam (src/vodafone/http.js)
   * @param {number} [options.timeoutMs]
   * @param {() => number} [options.now] clock, for the `_` cache-buster
   */
  constructor({
    host,
    port = null,
    scheme = null,
    username,
    password,
    model = 'auto',
    request,
    timeoutMs = 10_000,
    now = () => Date.now(),
  }) {
    this.hostPart = `${host.includes(':') ? `[${host}]` : host}${port ? `:${port}` : ''}`;
    this.fixedScheme = scheme;
    this.scheme = null;
    this.username = username;
    this.password = password;
    this.model = model === VARIANTS.SERCOMM || model === VARIANTS.TECHNICOLOR ? model : 'auto';
    this.variant = null;
    this.request = request ?? httpRequest;
    this.timeoutMs = timeoutMs;
    this.now = now;
    this.cookies = new Map();
    this.csrf = '';
    this.loggedIn = false;
    // Technicolor login_conf (public): the model name.
    this.conf = null;
  }

  url(path, scheme = this.scheme, query = true) {
    const base = `${scheme}://${this.hostPart}/${path}`;
    // Both interfaces send these with every request (aiovodafone does too,
    // the time in seconds).
    return query
      ? `${base}?_=${Math.floor(this.now() / 1000)}&csrf_token=${encodeURIComponent(this.csrf)}`
      : base;
  }

  /** One HTTP exchange; keeps the cookies the box sets. */
  async send(method, path, { fields, headers = {}, scheme = this.scheme, timeoutMs } = {}) {
    const where = `${method} ${path}`;
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    let response;
    try {
      response = await this.request(this.url(path, scheme), {
        method,
        ...(fields ? { body: form(fields) } : {}),
        headers: {
          'x-requested-with': 'XMLHttpRequest',
          ...(cookie ? { cookie } : {}),
          ...headers,
        },
        timeoutMs: timeoutMs ?? this.timeoutMs,
      });
    } catch (err) {
      throw networkError(err, where);
    }
    for (const [name, value] of cookiesOf(response.headers)) {
      this.cookies.set(name, value);
    }
    return { ...response, where };
  }

  // --- Detection -------------------------------------------------------------

  /** Which web interface answers, and on which scheme. */
  async detect() {
    if (this.variant && this.scheme) {
      return this.variant;
    }
    const schemes = this.fixedScheme ? [this.fixedScheme] : ['https', 'http'];
    const variants =
      this.model === 'auto' ? [VARIANTS.TECHNICOLOR, VARIANTS.SERCOMM] : [this.model];
    let lastError = null;
    let answered = false;
    for (const scheme of schemes) {
      for (const variant of variants) {
        try {
          if (await this.probe(variant, scheme)) {
            this.variant = variant;
            this.scheme = scheme;
            return variant;
          }
          answered = true;
        } catch (err) {
          if (!(err instanceof BoxError)) {
            throw err;
          }
          lastError = err;
          // Refused, dropped (a filtered port times out), or no TLS / no HTTP
          // on this scheme: try the other one, as aiovodafone does.
          break;
        }
      }
    }
    if (answered) {
      throw new BoxError(
        ERROR_KINDS.NOT_BOX,
        this.model === 'auto'
          ? 'no Sercomm or Technicolor web interface at this address'
          : `no ${this.model} web interface at this address`,
      );
    }
    throw lastError ?? new BoxError(ERROR_KINDS.UNREACHABLE, 'no answer');
  }

  async probe(variant, scheme) {
    if (variant === VARIANTS.TECHNICOLOR) {
      const response = await this.send('GET', 'api/v1/login_conf', { scheme });
      const doc = response.status === 200 ? parseJson(response.body) : undefined;
      if (doc?.data && typeof doc.data === 'object' && 'ModelName' in doc.data) {
        this.conf = doc;
        return true;
      }
      return false;
    }
    const response = await this.send('GET', 'login.html', { scheme });
    if (response.status === 200 && csrfOf(response.body) !== null) {
      this.csrf = csrfOf(response.body);
      return true;
    }
    return false;
  }

  // --- Session ---------------------------------------------------------------

  forget() {
    this.cookies.clear();
    this.csrf = '';
    this.loggedIn = false;
  }

  async login() {
    await this.detect();
    if (this.variant === VARIANTS.TECHNICOLOR && this.cookies.size > 0) {
      // Our own session may still live on the box (a reading timed out): it
      // allows one session, and would take ours for someone else's. Only
      // our cookies are sent: nobody else is logged out.
      await this.send('POST', 'api/v1/session/logout', { fields: {} }).catch(() => {});
    }
    this.forget();
    if (this.variant === VARIANTS.SERCOMM) {
      await this.sercommLogin();
    } else {
      await this.technicolorLogin();
    }
    this.loggedIn = true;
  }

  async sercommLogin() {
    const page = await this.send('GET', 'login.html');
    const csrf = page.status === 200 ? csrfOf(page.body) : null;
    if (csrf === null) {
      throw new BoxError(ERROR_KINDS.NOT_BOX, `${page.where}: no login page (HTTP ${page.status})`);
    }
    this.csrf = csrf;
    const lang = flattenPage(parseJson((await this.send('GET', 'data/user_lang.json')).body));
    if (!lang) {
      throw new BoxError(ERROR_KINDS.PROTOCOL, 'GET data/user_lang.json: not understood');
    }
    const key = typeof lang.encryption_key === 'string' ? lang.encryption_key : '';
    this.cookies.set('login_uid', '1');
    await this.send('POST', 'data/reset.json', { fields: { chk_sys_busy: '' } });

    if (!key) {
      const doc = flattenPage(parseJson((await this.send('GET', 'data/login.json')).body));
      const challenge = doc?.challenge;
      if (typeof challenge !== 'string' || !challenge) {
        throw new BoxError(ERROR_KINDS.PROTOCOL, 'GET data/login.json: no challenge');
      }
      await this.sercommLoginPost({
        LoginName: this.username,
        LoginPWD: sercommChallengeHash(this.password, challenge),
        challenge,
      });
      return;
    }
    try {
      await this.sercommLoginPost({
        LoginName: sercommHash(this.username, key),
        LoginPWD: sercommHash(this.password, key),
      });
    } catch (err) {
      if (!(err instanceof BoxError) || err.kind !== ERROR_KINDS.AUTH) {
        throw err;
      }
      // Some firmwares take the user name in clear (aiovodafone's second try).
      await this.sercommLoginPost({
        LoginName: this.username,
        LoginPWD: sercommHash(this.password, key),
      });
    }
  }

  async sercommLoginPost(fields) {
    const response = await this.send('POST', 'data/login.json', { fields });
    const doc = parseJson(response.body);
    const code = String(doc ?? response.body ?? '').trim();
    if (code === '1') {
      return;
    }
    if (code === '2') {
      throw new BoxError(ERROR_KINDS.BUSY, 'login: another session is open on the station', {
        afterPassword: true,
      });
    }
    if (SERCOMM_AUTH_CODES.has(code)) {
      throw new BoxError(ERROR_KINDS.AUTH, `login: credentials refused (code ${code})`, {
        afterPassword: true,
      });
    }
    throw new BoxError(
      ERROR_KINDS.PROTOCOL,
      `login: unexpected answer (${/^\d{1,3}$/.test(code) ? `code ${code}` : `HTTP ${response.status}`})`,
      { afterPassword: true },
    );
  }

  async technicolorLogin() {
    const path = 'api/v1/session/login';
    const first = parseJson(
      (
        await this.send('POST', path, {
          fields: { username: this.username, password: 'seeksalthash' },
        })
      ).body,
    );
    if (!first || typeof first !== 'object') {
      throw new BoxError(ERROR_KINDS.PROTOCOL, `POST ${path}: not understood`);
    }
    if (typeof first.salt !== 'string' || typeof first.saltwebui !== 'string') {
      throw this.technicolorRefusal(first, false);
    }
    const proof = technicolorHash(this.password, first.salt, first.saltwebui);
    const second = parseJson(
      (await this.send('POST', path, { fields: { username: this.username, password: proof } }))
        .body,
    );
    if (!second || typeof second !== 'object' || second.error === 'error') {
      throw this.technicolorRefusal(second ?? {}, true);
    }
    // The box refuses the next call until the menu was asked.
    await this.send('GET', 'api/v1/session/menu');
  }

  technicolorRefusal(doc, afterPassword) {
    const message = typeof doc.message === 'string' ? doc.message.slice(0, 40) : 'refused';
    if (doc.message === TECHNICOLOR_BUSY) {
      return new BoxError(ERROR_KINDS.BUSY, 'login: another session is open on the station', {
        afterPassword,
      });
    }
    return new BoxError(ERROR_KINDS.AUTH, `login: credentials refused (${message})`, {
      afterPassword,
    });
  }

  async logout() {
    if (this.loggedIn && this.variant === VARIANTS.TECHNICOLOR) {
      await this.send('POST', 'api/v1/session/logout', { fields: {} }).catch(() => {});
    }
    // Sercomm has no logout page: the box ends the session on its own.
    this.forget();
  }

  // --- Pages ----------------------------------------------------------------

  /** A JSON page of the session. Throws NeedsSession when the session ended. */
  async page(path, { optional = false } = {}) {
    const response = await this.send('GET', path);
    if (response.status === 401 || isRedirect(response.status)) {
      throw new NeedsSession(response.where);
    }
    if (response.status === 404 && optional) {
      return null;
    }
    if (response.status !== 200) {
      throw new BoxError(ERROR_KINDS.PROTOCOL, `${response.where}: HTTP ${response.status}`);
    }
    const doc = parseJson(response.body);
    if (doc === undefined || doc === null) {
      // An HTML page instead of the data: the session is stale.
      throw new NeedsSession(response.where);
    }
    if (this.variant === VARIANTS.TECHNICOLOR && doc.error === 'error') {
      throw new NeedsSession(response.where);
    }
    return doc;
  }

  /** Run `fn` in a session: log in if needed; a session that ended is renewed once. */
  async withSession(fn) {
    if (!this.loggedIn) {
      await this.login();
    }
    try {
      return await fn();
    } catch (err) {
      if (!(err instanceof NeedsSession)) {
        // The cookies are kept: after a timeout the session may still live
        // on the box (a restarted box answers NeedsSession, then a login).
        throw err;
      }
      await this.login();
      try {
        return await fn();
      } catch (again) {
        if (again instanceof NeedsSession) {
          this.forget();
          throw new BoxError(ERROR_KINDS.PROTOCOL, `${again.message}: refused even after login`, {
            afterPassword: true,
          });
        }
        throw again;
      }
    }
  }

  /**
   * One reading: the box (model, firmware, serial, uptime, Internet) and its
   * devices (null when the box does not list them).
   * @returns {Promise<{ status: object, devices: Array<object>|null }>}
   */
  read() {
    return this.withSession(async () => {
      if (this.variant === VARIANTS.SERCOMM) {
        const overview = flattenPage(await this.page('data/overview.json')) ?? {};
        const user = flattenPage(await this.page('data/user_data.json')) ?? {};
        const support =
          flattenPage(await this.page('data/statussupportstatus.json', { optional: true })) ?? {};
        const merged = { ...support, ...overview, ...user };
        return {
          status: parseSercommStatus(merged),
          devices: hasSercommDevices(overview) ? parseSercommDevices(overview) : null,
        };
      }
      const status = await this.page('api/v1/sta_status');
      const hosts = await this.page('api/v1/host/hostTbl');
      return {
        status: parseTechnicolorStatus(status, this.conf),
        devices: parseTechnicolorDevices(hosts),
      };
    });
  }

  /** Restart the box. A box that drops the connection while doing it has restarted. */
  restart() {
    return this.withSession(async () => {
      let response;
      // A page of the session first: the restart is never sent to a box that
      // does not answer, nor on a session that ended.
      let token = null;
      if (this.variant === VARIANTS.SERCOMM) {
        await this.page('data/user_data.json');
      } else {
        token = await this.technicolorToken();
      }
      try {
        if (this.variant === VARIANTS.SERCOMM) {
          response = await this.send('POST', 'data/statussupportrestart.json', {
            fields: { restart_device: '1' },
          });
        } else {
          response = await this.send('POST', 'api/v1/sta_restart', {
            fields: { restart: 'Router,Wifi,VoIP,Dect,MoCA', ui_access: 'reboot_device' },
            headers: token ? { 'x-csrf-token': token } : {},
          });
        }
      } catch (err) {
        // The restart request reached the box, which went down before
        // answering (reset or silence). A failure before the socket
        // connected never reached it.
        if (err instanceof BoxError && err.afterConnect && RESTART_DROPS.has(err.code)) {
          this.forget();
          return;
        }
        throw err;
      }
      if (response.status === 401 || isRedirect(response.status)) {
        throw new NeedsSession(response.where);
      }
      const doc = parseJson(response.body);
      if (response.status === 200 && doc === undefined && this.variant === VARIANTS.SERCOMM) {
        // An HTML page (the login page): the session had ended.
        throw new NeedsSession(response.where);
      }
      if (response.status !== 200 || doc?.error === 'error') {
        throw new BoxError(
          ERROR_KINDS.PROTOCOL,
          `${response.where}: restart refused (HTTP ${response.status})`,
        );
      }
      this.forget();
    });
  }

  /** The CSRF token of a Technicolor restart: init_page, else any page that gives one. */
  async technicolorToken() {
    for (const path of ['api/v1/session/init_page', 'api/v1/wifi/1/SSIDEnable']) {
      // A box that does not answer, or a session that ended (401, redirect),
      // stops the restart here; a page without a token (missing on this
      // firmware, or an error answer) is skipped.
      const response = await this.send('GET', path);
      if (response.status === 401 || isRedirect(response.status)) {
        throw new NeedsSession(response.where);
      }
      const doc = response.status === 200 ? parseJson(response.body) : undefined;
      if (typeof doc?.token === 'string' && doc.token) {
        return doc.token;
      }
    }
    return null;
  }
}

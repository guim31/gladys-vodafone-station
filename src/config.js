// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Reading intervals offered in the configuration, in seconds. A reading is two
// or three small pages of the web interface: not faster than 30 s.
export const POLL_INTERVALS = ['30', '60', '120', '300'];

export const MAX_AWAY_DELAY_MINUTES = 60;

export const MODELS = ['auto', 'sercomm', 'technicolor'];

export const DEFAULT_CONFIG = {
  host: '192.168.1.1',
  username: 'admin',
  password: '',
  model: 'auto',
  poll_interval: '60',
  away_delay: 5,
  language: 'fr',
};

/**
 * Parse the address typed by the user: a bare IP or host name
 * (`192.168.1.1`, `vodafone.station`), optionally with a port, or the URL
 * copied from the browser (`https://192.168.1.1/`). The path is dropped. A
 * typed scheme is kept; without one, the client tries HTTPS then HTTP.
 * @param {unknown} raw
 * @returns {{ host: string, port: number|null, scheme: 'http'|'https'|null }|null} null when unusable
 */
export function parseAddress(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const value = raw.trim();
  if (!value) {
    return null;
  }
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value);
  if (hasScheme && !/^https?:\/\//i.test(value)) {
    return null;
  }
  let url;
  try {
    url = new URL(hasScheme ? value : `http://${value}`);
  } catch {
    return null;
  }
  // Credentials in the address would end up in the logs and the device params.
  if (!url.hostname || url.username || url.password) {
    return null;
  }
  return {
    host: url.hostname.replace(/^\[(.*)\]$/, '$1'),
    port: url.port ? Number(url.port) : null,
    scheme: hasScheme ? url.protocol.slice(0, -1).toLowerCase() : null,
  };
}

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const pick = (key, list) => {
    const value = source[key] === undefined || source[key] === null ? '' : String(source[key]);
    return list.includes(value) ? value : DEFAULT_CONFIG[key];
  };

  // An empty address falls back to 192.168.1.1, the default address of most
  // Vodafone Stations (192.168.0.1 on the cable ones).
  const typed = typeof source.host === 'string' ? source.host.trim() : '';
  const address = parseAddress(typed || DEFAULT_CONFIG.host);

  // A number field may arrive as a string ("5", "2,5") or be left empty.
  const rawDelay =
    typeof source.away_delay === 'string'
      ? Number(source.away_delay.trim().replace(',', '.'))
      : source.away_delay;
  const awayDelay =
    typeof rawDelay === 'number' && Number.isFinite(rawDelay) && rawDelay >= 0
      ? Math.min(MAX_AWAY_DELAY_MINUTES, Math.round(rawDelay))
      : DEFAULT_CONFIG.away_delay;

  return {
    host: address?.host ?? null,
    port: address?.port ?? null,
    scheme: address?.scheme ?? null,
    invalidHost: address === null,
    username:
      typeof source.username === 'string' && source.username.trim()
        ? source.username.trim()
        : DEFAULT_CONFIG.username,
    // Passwords are kept as typed: spaces may be part of them.
    password: typeof source.password === 'string' ? source.password : '',
    model: pick('model', MODELS),
    pollIntervalMs: Number(pick('poll_interval', POLL_INTERVALS)) * 1000,
    awayDelayMs: awayDelay * 60_000,
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}

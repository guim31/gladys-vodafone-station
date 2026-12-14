// -----------------------------------------------------------------------------
// The errors of the Vodafone Station client, sorted into a few kinds the rest
// of the code (and the user) can act on. A message never carries the
// password, a password proof, a token nor a cookie: the client builds it from
// an HTTP status, a login code of the box or a socket code.
// -----------------------------------------------------------------------------

export const ERROR_KINDS = Object.freeze({
  // Nothing answers at this address (refused, timeout, no route).
  UNREACHABLE: 'unreachable',
  // Something answers, but not the web interface of a Vodafone Station
  // (Sercomm or Technicolor).
  NOT_BOX: 'not_box',
  // The box refused the user name or the password.
  AUTH: 'auth',
  // Someone else is logged in to the web interface: the box allows one
  // session at a time, and the integration never logs them out.
  BUSY: 'busy',
  // The box refused a request, or answered something unexpected.
  PROTOCOL: 'protocol',
});

export class BoxError extends Error {
  /**
   * @param {string} kind one of ERROR_KINDS
   * @param {string} message safe to log
   * @param {object} [extra] { code, afterPassword }
   */
  constructor(kind, message, { code = null, afterPassword = false, afterConnect = false } = {}) {
    super(message);
    this.name = 'BoxError';
    this.kind = kind;
    // The socket code (ECONNRESET…), when the network failed.
    this.code = code;
    // The password was sent before the failure: do not send it again at once.
    this.afterPassword = afterPassword;
    // The socket had reached the box when the network failed.
    this.afterConnect = afterConnect;
  }
}

// Node error codes of a peer that does not answer (or no longer does).
const UNREACHABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EHOSTDOWN',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ECONNABORTED',
]);

/**
 * Turn a socket error into a BoxError.
 * @param {Error & { code?: string }} err
 * @param {string} where e.g. "GET data/overview.json"
 */
export function networkError(err, where) {
  if (err instanceof BoxError) {
    return err;
  }
  const code = err?.code ?? '';
  const afterConnect = err?.afterConnect === true;
  if (UNREACHABLE_CODES.has(code)) {
    return new BoxError(ERROR_KINDS.UNREACHABLE, `${where}: no answer (${code})`, {
      code,
      afterConnect,
    });
  }
  if (/^HPE_/.test(code) || /^ERR_SSL|^EPROTO$/.test(code)) {
    return new BoxError(ERROR_KINDS.NOT_BOX, `${where}: not an HTTP answer (${code})`, {
      code,
    });
  }
  return new BoxError(
    ERROR_KINDS.UNREACHABLE,
    `${where}: ${code || err?.message || 'connection failed'}`,
    { code: code || null, afterConnect },
  );
}

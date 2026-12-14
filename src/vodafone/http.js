// -----------------------------------------------------------------------------
// The one function the Vodafone Station client uses to reach the network: a
// GET or POST on node:http or node:https, redirects not followed (a redirect
// to the login page means the session ended). The boxes serve their web
// interface over HTTPS with a self-signed certificate that cannot match a
// local address: it is not checked, as aiovodafone does (ssl=False) and as
// the browser of the user is told to accept it. Some serve plain HTTP.
//
// The client takes this function as a parameter: the tests replace it with an
// in-memory box (test/helpers/fakeStation.js).
// -----------------------------------------------------------------------------

import http from 'node:http';
import https from 'node:https';

// The pages read are a few KB (the device list, about 200 bytes per device);
// a login page with its scripts stays well below this.
const MAX_BODY_BYTES = 4 * 1024 * 1024;

/**
 * @param {string} url absolute http:// or https:// URL
 * @param {object} [options]
 * @param {'GET'|'POST'} [options.method]
 * @param {string} [options.body] request body (POST)
 * @param {Record<string, string>} [options.headers]
 * @param {number} [options.timeoutMs]
 * @returns {Promise<{ status: number, headers: Record<string, string|string[]>, body: string }>}
 */
export function httpRequest(url, { method = 'GET', body, headers = {}, timeoutMs = 15_000 } = {}) {
  const target = new URL(url);
  const payload = body === undefined ? null : Buffer.from(body);
  const secure = target.protocol === 'https:';
  const transport = secure ? https : http;

  return new Promise((resolve, reject) => {
    const request = transport.request(
      target,
      {
        method,
        headers: {
          accept: 'application/json, text/javascript, */*; q=0.01',
          ...(payload
            ? {
                'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
                'content-length': payload.length,
              }
            : {}),
          ...headers,
        },
        timeout: timeoutMs,
        // Never reuse a socket across boxes or sessions.
        agent: false,
        ...(secure ? { rejectUnauthorized: false } : {}),
      },
      (response) => {
        const chunks = [];
        let size = 0;
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_BODY_BYTES) {
            request.destroy(new Error('Response too large'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
        response.on('error', (error) => {
          // Cut in the middle of the answer: the request had reached the box.
          error.afterConnect = true;
          reject(error);
        });
      },
    );
    // Whether the socket reached the box: a failure after it means the request
    // may have been received (a restart), a failure before it means not.
    let connected = false;
    request.on('socket', (socket) => {
      socket.once(secure ? 'secureConnect' : 'connect', () => {
        connected = true;
      });
    });
    request.on('timeout', () => {
      const error = new Error(`Timed out after ${timeoutMs} ms`);
      error.code = 'ETIMEDOUT';
      request.destroy(error);
    });
    request.on('error', (error) => {
      error.afterConnect = connected;
      reject(error);
    });
    request.end(payload ?? undefined);
  });
}

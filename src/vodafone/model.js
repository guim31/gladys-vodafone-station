// -----------------------------------------------------------------------------
// What the integration keeps of the pages of a Vodafone Station, for both web
// interfaces, as aiovodafone reads them (Apache-2.0, Simone Chemelli and
// contributors):
//
//   Sercomm (Vodafone Station Revolution, Power Station, Wi-Fi 6 Station…):
//     data/overview.json   the devices, one string per list:
//                          wifi_user / wifi_guest "on|type|name|mac|ip|…|band;…"
//                          ethernet "type|name|mac|ip;…" (always connected)
//     data/user_data.json  sys_model_name, sys_firmware_version,
//                          sys_serial_number, sys_uptime "days:hours:minutes"
//     data/statussupportstatus.json  inter_ip_address (the Internet address)
//   The pages are a JSON object, or a list of one-key objects.
//
//   Technicolor (cable stations, CGA4233…):
//     api/v1/login_conf    data.ModelName, data.firmwareversion (public)
//     api/v1/sta_status    data.serialnumber, firmwareversion, hardwaretype,
//                          uptime (seconds), WANStatus / CMStatus / operational
//     api/v1/host/hostTbl  data.hostTbl[]: physaddress, ipaddress, hostname,
//                          active "true"/"false", layer1interface
//
// Each parser returns plain values or null when the box does not give them:
// a missing field never fails a reading.
// -----------------------------------------------------------------------------

/** "AA-BB-CC-DD-EE-FF", "aabb.ccdd.eeff"… → "aa:bb:cc:dd:ee:ff", else null. */
export function normalizeMac(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const hex = raw.toLowerCase().replace(/[^0-9a-f]/g, '');
  if (hex.length !== 12 || /^0+$/.test(hex) || /^f+$/.test(hex)) {
    return null;
  }
  return hex.match(/../g).join(':');
}

const text = (value, max = 80) => {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return null;
  }
  // Some fields come with tabs and new lines around them.
  const clean = String(value).replace(/\s+/g, ' ').trim();
  return clean && clean !== 'N/A' ? clean.slice(0, max) : null;
};

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** A usable IPv4 address (not 0.0.0.0), else null. */
export function ipv4(raw) {
  const value = text(raw, 40);
  const match = value ? IPV4.exec(value) : null;
  if (!match || match.slice(1).some((part) => Number(part) > 255) || value === '0.0.0.0') {
    return null;
  }
  return value;
}

/** A Sercomm page (object, or list of one-key objects) as one object. */
export function flattenPage(doc) {
  if (Array.isArray(doc)) {
    const result = {};
    for (const entry of doc) {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        Object.assign(result, entry);
      }
    }
    return result;
  }
  return doc && typeof doc === 'object' ? doc : null;
}

/** Sercomm sys_uptime "days:hours:minutes" (as aiovodafone reads it), in seconds. */
export function sercommUptime(raw) {
  const value = text(raw, 40);
  const match = value ? /^(\d+):(\d+):(\d+)$/.exec(value) : null;
  if (!match) {
    return null;
  }
  const [days, hours, minutes] = match.slice(1).map(Number);
  return ((days * 24 + hours) * 60 + minutes) * 60;
}

/** Technicolor uptime, in seconds. */
export function technicolorUptime(raw) {
  const value = text(raw, 40);
  return value && /^\d+$/.test(value) ? Number(value) : null;
}

/**
 * The Internet state of a Sercomm station: up while it has an Internet
 * address, on the line (inter_ip_address, wan_ip4_addr, a global
 * inter_ipv6_link_global_address) or on the Vodafone Internet Key backup
 * (vf_internet_key_ip_addr). Unknown when the page has
 * none of these fields.
 */
export function sercommInternet(page) {
  const keys = ['inter_ip_address', 'wan_ip4_addr', 'vf_internet_key_ip_addr'];
  const present = keys.filter((key) => key in page);
  if (present.length === 0) {
    return null;
  }
  // An IPv6-only line (DS-Lite) has a global IPv6 address and no IPv4 one.
  const ipv6 = text(page.inter_ipv6_link_global_address, 60);
  return present.some((key) => ipv4(page[key]) !== null) || Boolean(ipv6 && /^[23]/.test(ipv6));
}

const UP = /^(up|true|1|operational|online|connected|ok|enabled?)$/i;
const DOWN = /^(down|false|0|offline|disconnected|not ?operational|disabled?|none)$/i;

/** Technicolor WANStatus (or CMStatus, or operational), else null when not understood. */
export function technicolorInternet(data) {
  for (const key of ['WANStatus', 'CMStatus', 'operational']) {
    const value = text(data?.[key], 40);
    if (value === null) {
      continue;
    }
    if (UP.test(value)) {
      return true;
    }
    if (DOWN.test(value)) {
      return false;
    }
  }
  return null;
}

/** One device of a Sercomm list line, or null when the line is malformed. */
function sercommDevice(fields, link) {
  const [state, type, name, mac, ip] = fields;
  const normalized = normalizeMac(mac);
  if (!normalized) {
    return null;
  }
  return {
    mac: normalized,
    ip: ipv4(ip),
    name: text(name, 60),
    type: text(type, 40),
    link,
    connected: state === 'on',
  };
}

/** The devices of data/overview.json (Sercomm). */
export function parseSercommDevices(page) {
  const devices = new Map();
  const lines = (key) =>
    typeof page?.[key] === 'string'
      ? page[key]
          .split(';')
          .map((line) => line.trim())
          .filter(Boolean)
      : [];
  for (const line of lines('wifi_user')) {
    const device = sercommDevice(line.split('|'), 'wifi');
    if (device) devices.set(device.mac, device);
  }
  for (const line of lines('wifi_guest')) {
    const device = sercommDevice(line.split('|'), 'wifi_guest');
    if (device) devices.set(device.mac, device);
  }
  // Ethernet lines have no state: a device listed on a port is connected.
  for (const line of lines('ethernet')) {
    const device = sercommDevice(['on', ...line.split('|')], 'ethernet');
    if (device) devices.set(device.mac, device);
  }
  return [...devices.values()];
}

/** Whether data/overview.json carries device lists at all. */
export const hasSercommDevices = (page) =>
  Boolean(page) && ['wifi_user', 'wifi_guest', 'ethernet'].some((key) => key in page);

/** Box information and status of a Sercomm station, from its merged pages. */
export function parseSercommStatus(page) {
  return {
    model: text(page.sys_model_name, 40) ?? text(page.sys_hardware_version, 40),
    firmware: text(page.sys_firmware_version, 40),
    serial: text(page.sys_serial_number, 40),
    uptimeSeconds: sercommUptime(page.sys_uptime),
    internet: sercommInternet(page),
  };
}

/** Box information and status of a Technicolor station (sta_status + login_conf). */
export function parseTechnicolorStatus(status, conf = {}) {
  const data = status?.data ?? {};
  const confData = conf?.data ?? {};
  return {
    model: text(confData.ModelName, 40) ?? text(data.hardwaretype, 40),
    firmware: text(data.firmwareversion, 40) ?? text(confData.firmwareversion, 40),
    serial: text(data.serialnumber, 40),
    uptimeSeconds: technicolorUptime(data.uptime),
    internet: technicolorInternet(data),
  };
}

/** The devices of api/v1/host/hostTbl (Technicolor). */
export function parseTechnicolorDevices(doc) {
  const table = doc?.data?.hostTbl;
  if (!Array.isArray(table)) {
    return null;
  }
  const devices = new Map();
  for (const host of table) {
    const mac = normalizeMac(host?.physaddress);
    if (!mac) {
      continue;
    }
    const layer = String(host.layer1interface ?? '');
    devices.set(mac, {
      mac,
      ip: ipv4(host.ipaddress),
      name: text(host.hostname, 60),
      type: text(host.type, 40),
      link: /wi-?fi/i.test(layer) ? 'wifi' : 'ethernet',
      connected: String(host.active).toLowerCase() === 'true',
    });
  }
  return [...devices.values()];
}

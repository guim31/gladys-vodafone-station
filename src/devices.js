// -----------------------------------------------------------------------------
// The Gladys devices of the integration (category/type couples of the core
// table, see test/gladys-rules.test.js):
//
// The Vodafone Station (one device, constant id), each feature only when the
// box gives the field:
//   internet            input/binary, 1 = Internet is up
//   uptime              duration/integer in hours since the box started
//   connected_devices   counter-sensor/integer, devices connected
//   firmware_version    text/text
//
// A network device the user chose (one device per MAC address):
//   presence            presence-sensor/binary, 1 = connected to the box
//
// No feature is controllable: the only write to the box is its restart, a
// scene action.
// Every device is published with should_poll: false: the integration reads
// the box on its own timer (src/hub.js).
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';

export const DEVICE_TYPES = Object.freeze({
  BOX: 'box',
  CLIENT: 'client',
});

// Suffixes of the feature external ids: permanent once published.
export const FEATURE_KEYS = Object.freeze({
  INTERNET: 'internet',
  UPTIME: 'uptime',
  CONNECTED: 'connected_devices',
  FIRMWARE: 'firmware_version',
  PRESENCE: 'presence',
});

// Feature names, in the language chosen in the configuration (Gladys does not
// tell a device integration the user's language). Frozen at creation in Gladys.
export const NAMES = {
  en: {
    [FEATURE_KEYS.INTERNET]: 'Internet connected',
    [FEATURE_KEYS.UPTIME]: 'Box running for',
    [FEATURE_KEYS.CONNECTED]: 'Connected devices',
    [FEATURE_KEYS.FIRMWARE]: 'Firmware version',
    [FEATURE_KEYS.PRESENCE]: 'Presence',
    client: (mac) => `Device ${mac}`,
  },
  fr: {
    [FEATURE_KEYS.INTERNET]: 'Internet connecté',
    [FEATURE_KEYS.UPTIME]: 'Box allumée depuis',
    [FEATURE_KEYS.CONNECTED]: 'Appareils connectés',
    [FEATURE_KEYS.FIRMWARE]: 'Version du firmware',
    [FEATURE_KEYS.PRESENCE]: 'Présence',
    client: (mac) => `Appareil ${mac}`,
  },
  de: {
    [FEATURE_KEYS.INTERNET]: 'Internet verbunden',
    [FEATURE_KEYS.UPTIME]: 'Box läuft seit',
    [FEATURE_KEYS.CONNECTED]: 'Verbundene Geräte',
    [FEATURE_KEYS.FIRMWARE]: 'Firmware-Version',
    [FEATURE_KEYS.PRESENCE]: 'Anwesenheit',
    client: (mac) => `Gerät ${mac}`,
  },
  es: {
    [FEATURE_KEYS.INTERNET]: 'Internet conectado',
    [FEATURE_KEYS.UPTIME]: 'Router encendido desde hace',
    [FEATURE_KEYS.CONNECTED]: 'Dispositivos conectados',
    [FEATURE_KEYS.FIRMWARE]: 'Versión del firmware',
    [FEATURE_KEYS.PRESENCE]: 'Presencia',
    client: (mac) => `Dispositivo ${mac}`,
  },
};

export const names = (language) => NAMES[language] ?? NAMES.en;

// Display bounds (the core never applies them on write).
const MAX_HOURS = 100_000;
const MAX_CLIENTS = 1000;

const sensor = (definition) => ({
  read_only: true,
  has_feedback: false,
  keep_history: true,
  ...definition,
});

const binary = () =>
  sensor({
    category: DEVICE_FEATURE_CATEGORIES.INPUT,
    type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
    min: 0,
    max: 1,
  });

/** A text usable in an external id: lowercase letters, digits and dashes. */
export function slugify(value) {
  return String(value)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export const boxIds = (gladys, boxId) => gladys.externalIds(DEVICE_TYPES.BOX, boxId);
export const clientIds = (gladys, mac) => gladys.externalIds(DEVICE_TYPES.CLIENT, mac);

/**
 * What kind of device an external id is, and its platform id.
 * @returns {{ type: string, id: string }|null}
 */
export function parseDeviceId(gladys, externalId) {
  if (typeof externalId !== 'string') {
    return null;
  }
  for (const type of Object.values(DEVICE_TYPES)) {
    const prefix = gladys.externalIds(type, '').device;
    if (externalId.startsWith(prefix) && externalId.length > prefix.length) {
      return { type, id: externalId.slice(prefix.length) };
    }
  }
  return null;
}

/** "Vodafone Station (CGA4233VDF)", from the model the box gives. */
export const boxName = (box) => {
  const model = box?.model;
  return model ? `Vodafone Station (${model})`.slice(0, 60) : 'Vodafone Station';
};

/**
 * The features of the box device, from what it exposes.
 * @param {object} box { id, firmware, has: { internet, uptime, hosts } }
 */
export function boxFeatures(gladys, box, language) {
  const ids = boxIds(gladys, box.id);
  const n = names(language);
  const feature = (key, definition) => ({
    ...definition,
    name: n[key],
    external_id: ids.feature(key),
  });
  const { has } = box;
  const features = [];
  if (has.internet) {
    features.push(feature(FEATURE_KEYS.INTERNET, binary()));
  }
  if (has.uptime) {
    features.push(
      feature(
        FEATURE_KEYS.UPTIME,
        sensor({
          category: DEVICE_FEATURE_CATEGORIES.DURATION,
          type: DEVICE_FEATURE_TYPES.DURATION.INTEGER,
          unit: DEVICE_FEATURE_UNITS.HOURS,
          min: 0,
          max: MAX_HOURS,
          // A counter that only grows: its history says nothing a drop would not.
          keep_history: false,
        }),
      ),
    );
  }
  if (has.hosts) {
    features.push(
      feature(
        FEATURE_KEYS.CONNECTED,
        sensor({
          category: DEVICE_FEATURE_CATEGORIES.COUNTER_SENSOR,
          type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
          min: 0,
          max: MAX_CLIENTS,
        }),
      ),
    );
  }
  if (box.firmware) {
    features.push(
      feature(
        FEATURE_KEYS.FIRMWARE,
        sensor({
          category: DEVICE_FEATURE_CATEGORIES.TEXT,
          type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
          keep_history: false,
          min: 0,
          max: 0,
        }),
      ),
    );
  }
  return features;
}

/** The discovery payload of the box. */
export function buildBoxDevice(gladys, box, language) {
  return {
    name: boxName(box),
    external_id: boxIds(gladys, box.id).device,
    model: box.model ?? undefined,
    should_poll: false,
    params: [
      { name: 'BOX_ADDRESS', value: box.host },
      ...(box.variant ? [{ name: 'WEB_INTERFACE', value: box.variant }] : []),
      ...(box.model ? [{ name: 'MODEL', value: box.model }] : []),
    ],
    features: boxFeatures(gladys, box, language),
  };
}

/** The name proposed for a network device: its name in the box, else its MAC. */
export const clientName = (client, language) => client.name ?? names(language).client(client.mac);

/** The discovery payload of a network device. */
export function buildClientDevice(gladys, client, language) {
  const ids = clientIds(gladys, client.mac);
  return {
    name: clientName(client, language).slice(0, 60),
    external_id: ids.device,
    should_poll: false,
    params: [
      { name: 'MAC_ADDRESS', value: client.mac },
      ...(client.ip ? [{ name: 'IP_ADDRESS', value: client.ip }] : []),
    ],
    features: [
      {
        name: names(language)[FEATURE_KEYS.PRESENCE],
        external_id: ids.feature(FEATURE_KEYS.PRESENCE),
        ...sensor({
          category: DEVICE_FEATURE_CATEGORIES.PRESENCE_SENSOR,
          type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
          min: 0,
          max: 1,
        }),
      },
    ],
  };
}

/** The value of a param of a device received from Gladys. */
export const paramOf = (device, name) =>
  (device?.params ?? []).find((param) => param.name === name)?.value ?? null;

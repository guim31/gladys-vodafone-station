// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widgets (src/widgets.js):
// connection status, errors, the report of the configuration action. Four
// languages, the four of the Gladys interface; German says "du", Spanish
// "usted". test/i18n.test.js checks every table. Brand names (Vodafone
// Station, Sercomm, Technicolor) stay as is.
// -----------------------------------------------------------------------------

import { ERROR_KINDS } from './vodafone/errors.js';

/**
 * An action failure: Gladys shows the thrown message in red, the returned one
 * in green. The message is the multi-language object.
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

export const CONNECTION_TEXT = {
  invalidHost: {
    en: 'Address not understood (local address of the Vodafone Station), e.g. 192.168.1.1',
    fr: 'Adresse incomprise (adresse locale de la Vodafone Station), ex. 192.168.1.1',
    de: 'Adresse nicht verstanden (lokale Adresse der Vodafone Station), z. B. 192.168.1.1',
    es: 'Dirección no válida (dirección local de la Vodafone Station), p. ej. 192.168.1.1',
  },
  noPassword: {
    en: 'Enter the password of the web interface of the Vodafone Station.',
    fr: "Saisissez le mot de passe de l'interface web de la Vodafone Station.",
    de: 'Gib das Passwort der Weboberfläche der Vodafone Station ein.',
    es: 'Introduzca la contraseña de la interfaz web de la Vodafone Station.',
  },
  connecting: {
    en: 'Connecting to the Vodafone Station…',
    fr: 'Connexion à la Vodafone Station…',
    de: 'Verbindung zur Vodafone Station…',
    es: 'Conectando con la Vodafone Station…',
  },
};

// One short explanation per error kind (src/vodafone/errors.js).
export const ERROR_TEXT = {
  [ERROR_KINDS.UNREACHABLE]: {
    en: 'the Vodafone Station does not answer at this address',
    fr: 'la Vodafone Station ne répond pas à cette adresse',
    de: 'die Vodafone Station antwortet unter dieser Adresse nicht',
    es: 'la Vodafone Station no responde en esta dirección',
  },
  [ERROR_KINDS.NOT_BOX]: {
    en: 'no Vodafone Station web interface (Sercomm or Technicolor) at this address',
    fr: "pas d'interface web de Vodafone Station (Sercomm ou Technicolor) à cette adresse",
    de: 'keine Weboberfläche einer Vodafone Station (Sercomm oder Technicolor) unter dieser Adresse',
    es: 'no hay interfaz web de Vodafone Station (Sercomm o Technicolor) en esta dirección',
  },
  [ERROR_KINDS.AUTH]: {
    en: 'user name or password refused by the Vodafone Station',
    fr: "nom d'utilisateur ou mot de passe refusé par la Vodafone Station",
    de: 'Benutzername oder Passwort von der Vodafone Station abgelehnt',
    es: 'usuario o contraseña rechazados por la Vodafone Station',
  },
  [ERROR_KINDS.BUSY]: {
    en: 'someone is logged in to the web interface of the Vodafone Station: new try in a few minutes',
    fr: "quelqu'un est connecté à l'interface web de la Vodafone Station : nouvel essai dans quelques minutes",
    de: 'jemand ist in der Weboberfläche der Vodafone Station angemeldet: neuer Versuch in ein paar Minuten',
    es: 'alguien ha iniciado sesión en la interfaz web de la Vodafone Station: nuevo intento en unos minutos',
  },
  [ERROR_KINDS.PROTOCOL]: {
    en: 'unexpected answer from the Vodafone Station, see the logs',
    fr: 'réponse inattendue de la Vodafone Station, voir les logs',
    de: 'unerwartete Antwort der Vodafone Station, sieh in den Protokollen nach',
    es: 'respuesta inesperada de la Vodafone Station, consulte los registros',
  },
};

// The "Test the connection" report.
export const REPORT_TEXT = {
  en: {
    connected: (name, variant, firmware) =>
      `Connected to ${name} (${variant} interface, firmware ${firmware}).`,
    internetOn: 'Internet: connected.',
    internetOff: 'Internet: disconnected.',
    hosts: (online, total) => `Devices: ${online} connected, ${total} known by the box.`,
    noHosts: 'Devices: the box gave no device list.',
  },
  fr: {
    connected: (name, variant, firmware) =>
      `Connecté à ${name} (interface ${variant}, firmware ${firmware}).`,
    internetOn: 'Internet : connecté.',
    internetOff: 'Internet : déconnecté.',
    hosts: (online, total) => `Appareils : ${online} connectés, ${total} connus de la box.`,
    noHosts: "Appareils : la box n'a pas donné de liste d'appareils.",
  },
  de: {
    connected: (name, variant, firmware) =>
      `Verbunden mit ${name} (Oberfläche ${variant}, Firmware ${firmware}).`,
    internetOn: 'Internet: verbunden.',
    internetOff: 'Internet: getrennt.',
    hosts: (online, total) => `Geräte: ${online} verbunden, ${total} der Box bekannt.`,
    noHosts: 'Geräte: Die Box hat keine Geräteliste geliefert.',
  },
  es: {
    connected: (name, variant, firmware) =>
      `Conectado a ${name} (interfaz ${variant}, firmware ${firmware}).`,
    internetOn: 'Internet: conectado.',
    internetOff: 'Internet: desconectado.',
    hosts: (online, total) =>
      `Dispositivos: ${online} conectados, ${total} conocidos por el router.`,
    noHosts: 'Dispositivos: el router no ha dado ninguna lista de dispositivos.',
  },
};

export const LANGUAGE_FALLBACK = 'en';

/** The error text of a kind, as a sentence. */
export const errorMessage = (kind) => {
  const table = ERROR_TEXT[kind] ?? ERROR_TEXT[ERROR_KINDS.PROTOCOL];
  return Object.fromEntries(
    Object.entries(table).map(([language, text]) => [
      language,
      `${text.charAt(0).toUpperCase()}${text.slice(1)}.`,
    ]),
  );
};

export const pick = (table, language) => table?.[language] ?? table?.[LANGUAGE_FALLBACK] ?? '';

# Vodafone Station for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com)
that follows a **Vodafone Station** on the local network, through its web
interface (Sercomm or Technicolor): presence of the devices you choose, state
of Internet, connected devices, an alert when a new device joins the network,
the restart of the box from a scene, and two dashboard widgets.

**Developed without the hardware: feedback welcome**, on
[the issues](https://github.com/guim31/gladys-vodafone-station/issues).

> This project is not affiliated with, endorsed by or sponsored by Vodafone.
> "Vodafone", "Vodafone Station" and the Vodafone logo are trademarks of their
> owner, used here only to name the hardware the integration talks to.

## Features

- **Presence**: each device you add from the Discovery tab becomes a presence
  sensor, present while the Vodafone Station lists it as connected (Wi-Fi or
  cable), away after a departure delay.
- **The box**: Internet connected, time since the box started, connected
  devices, firmware.
- **Scene triggers**: a followed device arrived or left, a new device joined
  the network, Internet down and restored (with the outage length).
- **Scene actions**: read the Vodafone Station now (its figures as outputs),
  restart the Vodafone Station.
- **Widgets**: the Vodafone Station, and the devices at home.
- English, French, German and Spanish.

## Requirements

- A Vodafone Station with a **Sercomm** web interface (Vodafone Station
  Revolution, Power Station, Wi-Fi 6 Station) or a **Technicolor** one (the
  cable stations, CGA4233…). The UltraHub and the Homeware stations are not
  supported yet.
- The user name (`admin` by default) and the password of its web interface.
- Gladys Assistant 5.1 or later.

## Installation

In Gladys: **Integrations → Install from GitHub**, with the address
`https://github.com/guim31/gladys-vodafone-station`. Then fill in the address
of the box (`192.168.1.1` by default, `192.168.0.1` on the cable stations),
the user name and the password, and run **Test the connection**. The full
documentation is in [docs/en.md](docs/en.md) (also in [French](docs/fr.md),
[German](docs/de.md) and [Spanish](docs/es.md)).

## How it works

The integration speaks to the web interface of the box as aiovodafone, the
library of the Home Assistant `vodafone_station` integration, does:

- **Detection**: HTTPS, then HTTP. `api/v1/login_conf` answering
  `data.ModelName` is a Technicolor; `login.html` with a `csrf_token` in its
  scripts is a Sercomm.
- **Sercomm**: the CSRF token of `login.html` in the query of every request;
  `data/user_lang.json` gives an `encryption_key`; the user name and the
  password are sent as HMAC-SHA256 proofs (or, on older firmwares, the
  password hashed with a `challenge`). The devices come from
  `data/overview.json`, the box from `data/user_data.json` and
  `data/statussupportstatus.json`.
- **Technicolor**: `api/v1/session/login` gives two salts, the password is
  sent as a double PBKDF2-SHA256 proof, then `api/v1/session/menu`. The box
  comes from `api/v1/sta_status`, the devices from `api/v1/host/hostTbl`.

The session stays open between readings and is opened again when the box
ends it. The box allows one web session at a time: when someone else is
logged in, the integration waits a few minutes and never logs them out. After
a refused password it waits one hour. The devices are published with
`should_poll: false`: the container reads the box on its own timer and only
publishes the values that change (plus a heartbeat). The only write is the
restart of the box, a scene action (no widget button).

## Development

```bash
npm ci
npm run format:check
npm run lint
npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

The tests run against the fake Gladys of the SDK and a faithful in-memory
Vodafone Station (`test/helpers/fakeStation.js`, both web interfaces: the
password proofs checked with its own implementation, the CSRF token, the
cookies, the session expiry, the busy box, the wrong password, the restart,
HTTPS-only and HTTP-only boxes). The proofs are also checked against values
computed in Python with the functions aiovodafone uses. The fixtures
(`test/fixtures/vodafone/`, anonymized) come from the Home Assistant test
fixture of a Sercomm station and from the fields aiovodafone reads.

## Limits

- Developed and tested without the hardware: the Technicolor answers and the
  Sercomm device lists are built from the code of aiovodafone, not captured
  on a real box; to be confirmed on one.
- The Internet state of a Technicolor station follows its `WANStatus` (or
  `CMStatus`); a value not understood leaves the feature out.
- No Wi-Fi switch, no telephone, no DOCSIS figures; no UltraHub or Homeware.

## Credits

- [aiovodafone](https://github.com/chemelli74/aiovodafone) (Apache-2.0,
  Simone Chemelli and contributors), the library of the Home Assistant
  integration: the detection, the logins and their hashes, the pages read and
  their fields, the restart.
- [Home Assistant `vodafone_station` integration](https://github.com/home-assistant/core/tree/dev/homeassistant/components/vodafone_station)
  (Apache-2.0): the sensor data fixture of a Sercomm station, the session
  handling.
- [vodafone-station-cli](https://github.com/totev/vodafone-station-cli)
  (MIT, totev): the Technicolor login and the CSRF token of its restart.
- Cover: Vodafone logo from
  [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Vodafone_logo_2017.svg)
  (public domain), drawn in white on the Vodafone red.

## License

Apache-2.0, see [LICENSE](LICENSE).

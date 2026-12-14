// -----------------------------------------------------------------------------
// Presence of the network devices, from one reading of the box.
//
// A device is *seen* when the device list of the box says it is connected (on
// the Wi-Fi or on a port of the box). A seen device is present at once; a
// device no longer seen becomes away only once the departure delay has
// passed since it was last seen: a phone asleep drops off the Wi-Fi for a few
// minutes without leaving home.
//
// When the box cannot be read, nothing changes: an outage of the box never
// sends the whole household away. (Adapted from guim31/gladys-speedport.)
// -----------------------------------------------------------------------------

export class PresenceTracker {
  /**
   * @param {object} options
   * @param {number} options.awayDelayMs
   * @param {() => number} options.now
   */
  constructor({ awayDelayMs, now }) {
    this.awayDelayMs = awayDelayMs;
    this.now = now;
    this.startedAt = now();
    /** @type {Map<string, { present: 0|1|null, lastSeen: number|null, since: number|null }>} */
    this.records = new Map();
  }

  record(mac) {
    let record = this.records.get(mac);
    if (!record) {
      record = { present: null, lastSeen: null, since: null };
      this.records.set(mac, record);
    }
    return record;
  }

  /**
   * Apply one successful reading to the followed devices.
   * @param {string[]} followed MAC addresses of the devices added to Gladys
   * @param {Set<string>} seen MAC addresses active in this reading
   * @returns {Array<{ mac: string, before: 0|1|null, present: 0|1 }>} the changes
   */
  update(followed, seen) {
    const now = this.now();
    const changes = [];
    for (const mac of followed) {
      const record = this.record(mac);
      const before = record.present;
      if (seen.has(mac)) {
        record.lastSeen = now;
        record.present = 1;
      } else {
        // Never seen since the start: the delay counts from the start.
        const lastSeen = record.lastSeen ?? this.startedAt;
        if (record.present !== 0 && now - lastSeen >= this.awayDelayMs) {
          record.present = 0;
        }
      }
      if (record.present !== before) {
        record.since = now;
        changes.push({ mac, before, present: record.present });
      }
    }
    return changes;
  }

  /**
   * The box is back after an outage or a restart: its host table fills up
   * again over a few minutes, so the departure delay of a device not known
   * as away counts from now.
   */
  resume() {
    const now = this.now();
    for (const record of this.records.values()) {
      if (record.present !== 0) {
        record.lastSeen = Math.max(record.lastSeen ?? now, now);
      }
    }
    this.startedAt = Math.max(this.startedAt, now);
  }

  /** 1, 0, or null while unknown (not seen since the start, delay not over). */
  presence(mac) {
    return this.records.get(mac)?.present ?? null;
  }

  get(mac) {
    return this.records.get(mac) ?? null;
  }
}

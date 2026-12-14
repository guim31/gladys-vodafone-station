// -----------------------------------------------------------------------------
// Scene action handlers (manifest `scene_actions`, Gladys 5.1+):
//   - `read_box` reads the Vodafone Station at once and gives its figures to
//     the next steps of the scene (Internet up, devices connected, followed
//     devices present);
//   - `restart_box` restarts the station (Internet and Wi-Fi cut for a few
//     minutes), e.g. after "Internet down" for a while.
// A failure throws an ActionFailure (red in Gladys).
// -----------------------------------------------------------------------------

export const SCENE_ACTIONS = {
  async read_box(hub) {
    return hub.readNow();
  },
  async restart_box(hub) {
    return hub.restartBox();
  },
};

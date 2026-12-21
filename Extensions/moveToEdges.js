// NAME: Move to Top / Bottom
// DESCRIPTION: Right-click selected tracks in a playlist to move them to the top or bottom.

(function moveToEdges() {
  if (!Spicetify?.ContextMenuV2 || !Spicetify?.Platform?.PlaylistAPI || !Spicetify?.URI) {
    setTimeout(moveToEdges, 300);
    return;
  }

  const UP_ICON = '<path d="M1 1.5h14V3H1zM8 4.6l5.53 5.53-1.06 1.06L8.75 7.47V15h-1.5V7.47l-3.72 3.72-1.06-1.06z"/>';
  const DOWN_ICON = '<path d="M1 13h14v1.5H1zM8 11.4l5.53-5.53-1.06-1.06-3.72 3.72V1h-1.5v7.53L3.53 4.81 2.47 5.87z"/>';

  const { ContextMenuV2, Platform, URI, showNotification } = Spicetify;

  // Read [uris, uids, playlistUri] from the menu props. Spicetify's own
  // parseProps misses the single-track case, where Spotify puts the playlist
  // under context.metadata.uri rather than contextUri / context.uri.
  function parse(props) {
    if (!props) return null;
    const uri = props.uri ?? props.item?.uri;
    const uris = props.uris ?? (uri ? [uri] : undefined);
    const uid = props.uid ?? props.item?.uid;
    const uids = props.uids ?? (uid ? [uid] : undefined);
    const contextUri = props.contextUri ?? props.context?.uri ?? props.context?.metadata?.uri;
    const canEdit = props.context?.metadata?.canEditItems;
    if (
      !uris?.length ||
      !uids?.length ||
      uids.length !== uris.length ||
      !contextUri ||
      !URI.isPlaylistV1OrV2(contextUri) ||
      canEdit === false
    )
      return null;
    return [uris, uids, contextUri];
  }

  // Order the selection by its current position in the playlist so the
  // moved block keeps its relative order (selection order is click order).
  async function orderedItems(contextUri, uris, uids) {
    const items = uids.map((uid, i) => ({ uid, uri: uris[i] }));
    try {
      const contents = await Platform.PlaylistAPI.getContents(contextUri);
      const index = new Map(contents.items.map((it, i) => [it.uid, i]));
      items.sort((a, b) => (index.get(a.uid) ?? 0) - (index.get(b.uid) ?? 0));
    } catch (e) {
      console.warn("[moveToEdges] could not read playlist order", e);
    }
    return items;
  }

  async function move(uris, uids, contextUri, location, label) {
    try {
      const items = await orderedItems(contextUri, uris, uids);
      await Platform.PlaylistAPI.move(contextUri, items, location);
      const n = items.length;
      showNotification(`Moved ${n} track${n === 1 ? "" : "s"} to ${label}`);
    } catch (e) {
      console.error("[moveToEdges]", e);
      showNotification("Couldn't move tracks (is this your playlist?)", true);
    }
  }

  const addItem = (label, icon, location, where) =>
    new ContextMenuV2.Item({
      children: label,
      leadingIcon: icon,
      shouldAdd: (props) => !!parse(props),
      onClick: (ctx) => {
        const parsed = parse(ctx?.props);
        if (parsed) move(...parsed, location, where);
      },
    }).register();

  addItem("Move to playlist top", UP_ICON, { before: "start" }, "top");
  addItem("Move to playlist bottom", DOWN_ICON, { after: "end" }, "bottom");
})();

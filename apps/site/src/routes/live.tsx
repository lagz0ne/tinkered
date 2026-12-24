import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/mini";

import { roomName } from "@/sea/contract";

// The shared sea: two tabs on one room. The room is the link's `room`; the page takes the lobby when
// there is none. The search stays as the link has it: a default here would make the server send
// a bare `/live` to `/live?room=lobby` first, one more round trip.
export const Route = createFileRoute("/live")({
  validateSearch: (search: { room?: unknown }): { room?: string } =>
    search.room === undefined ? {} : { room: z.catch(roomName, "lobby").parse(search.room) },
});

import { appleTouchIcon } from "../lib/icons";

export const GET = () =>
  new Response(new Uint8Array(appleTouchIcon()), {
    headers: { "Content-Type": "image/png" },
  });

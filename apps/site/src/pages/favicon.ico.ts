import { faviconIco } from "../lib/icons";

export const GET = () =>
  new Response(new Uint8Array(faviconIco()), {
    headers: { "Content-Type": "image/x-icon" },
  });

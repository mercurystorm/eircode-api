import { z } from "zod";

const inputSchema = z.string().trim().min(2).max(200);

export type EircodeResult =
  | {
      ok: true;
      query: string;
      formattedAddress: string;
      eircode: string | null;
      businessName: string | null;
      location: { lat: number; lng: number };
      placeId: string;
      embedUrl: string;
      tookMs: number;
    }
  | { ok: false; error: string; tookMs: number };

const EIRCODE_RE =
  /\b(D6W|[ACDEFHKNPRTVWXY]\d{2})\s?([0-9ACDEFHKNPRTVWXY]{4})\b/i;

function extractEircode(components: any[], formatted: string): string | null {
  const postal = components?.find((c) => c.types?.includes("postal_code"))?.long_name;
  if (postal && EIRCODE_RE.test(postal)) {
    const m = postal.match(EIRCODE_RE)!;
    return `${m[1].toUpperCase()} ${m[2].toUpperCase()}`;
  }
  const m = formatted?.match(EIRCODE_RE);
  return m ? `${m[1].toUpperCase()} ${m[2].toUpperCase()}` : null;
}

export async function lookupEircode(
  rawQuery: string,
  apiKey: string,
): Promise<EircodeResult> {
  const start = Date.now();
  const took = () => Date.now() - start;

  const parsed = inputSchema.safeParse(rawQuery);
  if (!parsed.success) {
    return { ok: false, error: "Enter an Eircode or address (2-200 chars)", tookMs: took() };
  }
  if (!apiKey) {
    return { ok: false, error: "GOOGLE_MAPS_API_KEY not configured", tookMs: took() };
  }

  const query = parsed.data;
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.searchParams.set("address", query);
  url.searchParams.set("region", "ie");
  url.searchParams.set("components", "country:IE");
  url.searchParams.set("key", apiKey);

  try {
    const res = await fetch(url.toString());
    const data: any = await res.json();

    if (data.status === "ZERO_RESULTS") {
      return { ok: false, error: "No match found in Ireland", tookMs: took() };
    }
    if (data.status !== "OK") {
      return {
        ok: false,
        error: data.error_message || `Geocoding failed (${data.status})`,
        tookMs: took(),
      };
    }

    const top = data.results[0];
    const eircode = extractEircode(top.address_components, top.formatted_address);
    const { lat, lng } = top.geometry.location;
    const embedUrl = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}&query_place_id=${top.place_id}`;

    let businessName: string | null = null;
    const types: string[] = top.types ?? [];
    if (types.includes("establishment") || types.includes("point_of_interest")) {
      try {
        const dUrl = new URL("https://maps.googleapis.com/maps/api/place/details/json");
        dUrl.searchParams.set("place_id", top.place_id);
        dUrl.searchParams.set("fields", "name,types");
        dUrl.searchParams.set("key", apiKey);
        const dRes = await fetch(dUrl.toString());
        const dJson: any = await dRes.json();
        if (dJson.status === "OK" && dJson.result?.name) {
          const name = String(dJson.result.name).trim();
          if (name && !top.formatted_address.startsWith(name)) {
            businessName = name;
          }
        }
      } catch {
        // non-fatal
      }
    }

    return {
      ok: true,
      query,
      formattedAddress: top.formatted_address,
      eircode,
      businessName,
      location: { lat, lng },
      placeId: top.place_id,
      embedUrl,
      tookMs: took(),
    };
  } catch (err) {
    return { ok: false, error: "Network error contacting Google Maps", tookMs: took() };
  }
}

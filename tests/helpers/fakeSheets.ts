// A fake Google (token endpoint + Sheets API) behind globalThis.fetch. Other hosts go to the real fetch.
import { createVerify, generateKeyPairSync } from "node:crypto";

export const SA_EMAIL = "export@slotiva-test.iam.gserviceaccount.com";
const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
export const SA_PEM = pair.privateKey.export({ type: "pkcs8", format: "pem" }) as string;
/** What the author pastes: the JSON key file as it is. */
export const SA_JSON = JSON.stringify({ type: "service_account", client_email: SA_EMAIL, private_key: SA_PEM });

export interface FakeSheets {
  /** Spreadsheet id → tab → rows. A spreadsheet that is not here answers 403. */
  files: Map<string, Map<string, (string | number)[][]>>;
  /** "POST token", "GET values", … in order. */
  calls: string[];
  /** Formatting requests of the tab we made. */
  layout: Record<string, any>[];
  /** Every Sheets call answers with this status. */
  failWith: number | null;
  /** Runs while a write is in progress. */
  onWrite: (() => Promise<void>) | null;
  restore(): void;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function validJwt(jwt: string): boolean {
  const [head, claims, sig] = jwt.split(".") as [string, string, string];
  const c = JSON.parse(Buffer.from(claims, "base64url").toString()) as { iss: string; aud: string; exp: number; iat: number };
  const signed = createVerify("RSA-SHA256").update(`${head}.${claims}`).verify(pair.publicKey, Buffer.from(sig, "base64url"));
  return signed && c.iss === SA_EMAIL && c.aud === "https://oauth2.googleapis.com/token" && c.exp - c.iat === 3600;
}

export function installFakeSheets(): FakeSheets {
  const real = globalThis.fetch;
  const fake: FakeSheets = { files: new Map(), calls: [], layout: [], failWith: null, onWrite: null, restore: () => void (globalThis.fetch = real) };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = init?.method ?? "GET";
    if (url.host === "oauth2.googleapis.com") {
      fake.calls.push("POST token");
      const ok = validJwt(new URLSearchParams(String(init?.body)).get("assertion") ?? "");
      return ok ? json(200, { access_token: "fake-access-token", expires_in: 3599 }) : json(400, { error: "invalid_grant" });
    }
    if (url.host !== "sheets.googleapis.com") return real(input, init);

    const path = decodeURIComponent(url.pathname).replace("/v4/spreadsheets/", "");
    const id = path.split(/[/:]/)[0] as string;
    const rest = path.slice(id.length);
    const step = rest === "" ? "open" : rest === ":batchUpdate" ? (String(init?.body).includes("appendCells") ? "append" : "tab") : rest === "/values:batchUpdate" ? "update" : method === "PUT" ? "header" : "read";
    fake.calls.push(`${method} ${step}`);
    if (new Headers(init?.headers).get("Authorization") !== "Bearer fake-access-token") return json(401, { error: { status: "UNAUTHENTICATED" } });
    if (fake.failWith) return json(fake.failWith, { error: { status: "FAILED" } });
    const file = fake.files.get(id);
    if (!file) return json(403, { error: { status: "PERMISSION_DENIED" } });
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (step === "open") return json(200, { sheets: [...file.keys()].map((title) => ({ properties: { title, sheetId: title === "Slotiva" ? 77 : 1 } })) });
    if (step === "tab" && !body.requests[0].addSheet) {
      fake.layout = body.requests;
      return json(200, {});
    }
    if (step === "tab") {
      file.set(body.requests[0].addSheet.properties.title, []);
      return json(200, { replies: [{ addSheet: { properties: { sheetId: 77 } } }] });
    }
    const tab = file.get("Slotiva");
    if (!tab) return json(400, { error: { status: "INVALID_ARGUMENT" } });
    if (step === "read") return json(200, tab.length > 0 ? { values: tab.map((r) => [r[0]]) } : {});
    if (step === "append") {
      const { sheetId, rows } = body.requests[0].appendCells;
      if (sheetId !== 77) return json(400, { error: { status: "INVALID_ARGUMENT" } });
      if (fake.onWrite) await fake.onWrite();
      // A formulaValue would come out as undefined here.
      for (const r of rows) tab.push(r.values.map((c: any) => c.userEnteredValue.stringValue ?? c.userEnteredValue.numberValue));
      return json(200, {});
    }
    // RAW: otherwise a name like "=IMPORTXML(…)" would run as a formula.
    if ((body.valueInputOption ?? url.searchParams.get("valueInputOption")) !== "RAW") return json(400, { error: { status: "NOT_RAW" } });
    if (fake.onWrite) await fake.onWrite();
    if (step === "header") tab[0] = body.values[0];
    if (step === "update") {
      for (const d of body.data as { range: string; values: (string | number)[][] }[]) {
        const n = Number(/!A(\d+):/.exec(d.range)?.[1]);
        tab[n - 1] = d.values[0] as (string | number)[];
      }
    }
    return json(200, {});
  }) as typeof fetch;
  return fake;
}

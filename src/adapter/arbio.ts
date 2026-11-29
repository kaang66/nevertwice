// EINZIGE Stelle, die Arbios Datenform kennt. Standard ist Arbios Datenpaket vom Hackathon (daten/arbio,
// github.com/Namainchick/arbio-bbh-2026): Stadt -> Objekt -> Haus -> Wohnung, verknüpft über pmsId/parent.
// Der Rest der Demo arbeitet nur mit Wohnung und Buchung aus src/kern/typen.ts.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Buchung, Geraet, Schaltgeraet, Wohnung } from '../kern/typen.ts';

const ORDNER = process.env.ARBIO_DATEN ?? join(import.meta.dirname, '../../daten/arbio');

// Arbios Gerätenamen (equipmentAndAmenities[].name) -> unsere Schlüssel (siehe GERAETE in src/kern/erkennung.ts).
// Was hier fehlt (Föhn, Bügeleisen, Monitor ...), kennt die Erkennung nicht und bleibt weg.
const GERAET: Record<string, string> = {
  'washing machine': 'waschmaschine',
  dishwasher: 'spuelmaschine',
  dryer: 'trockner',
  router: 'router',
  'air conditioning': 'klimaanlage',
  'nespresso machine': 'kaffeemaschine',
  'coffee machine': 'kaffeemaschine',
  'smoke detector': 'rauchmelder',
  fridge: 'kuehlschrank',
  oven: 'backofen',
  microwave: 'mikrowelle',
  tv: 'fernseher',
};
const MARKEN = ['Vaillant', 'Junkers', 'Viessmann', 'Buderus', 'Daikin', 'Stiebel Eltron', 'AEG', 'Bosch', 'Siemens', 'Miele'];
const HAUSTEIL: Record<string, string> = { VH: 'Vorderhaus', HH: 'Hinterhaus' };
const STADT: Record<string, string> = { BER: 'Berlin', VIE: 'Wien' };

const slug = (s: string) =>
  s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Heizung und Warmwasser stehen bei Arbio als Freitext in profile.technical. Daraus wird: eigene Therme (mit Marke) oder Heizung des Hauses.
function technik(t: any): Geraet[] {
  const text = `${t?.heating ?? ''} ${t?.boiler ?? ''}`;
  const marke = MARKEN.find((m) => text.includes(m));
  const out: Geraet[] = [];
  const modell = /ecoTEC( plus)?/.exec(text)?.[0];
  if (/gastherme|gas boiler|electric boiler/i.test(text)) out.push({ art: 'therme', ...(marke && { marke }), ...(modell && { modell }) });
  if (t?.heating) out.push({ art: 'heizung', ...(marke && !/gastherme|gas boiler/i.test(text) && { marke }) });
  return out;
}

// "2026-11-28" + "15:00" in der Zeitzone der Stadt -> ISO. Arbio speichert Ankunft und Abreise als Ortszeit.
export function ortszeit(datum: string, uhrzeit: string, zone: string): string {
  // Versatz der Zone zum Zeitpunkt t, unabhängig von der Zeitzone des Rechners.
  const uhr = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const versatz = (t: Date) => {
    const p = Object.fromEntries(uhr.formatToParts(t).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - t.getTime();
  };
  const alsUtc = new Date(`${datum}T${uhrzeit}:00Z`);
  // Zweite Runde mit dem Versatz am schon verschobenen Zeitpunkt, sonst liegt 01:30 am Umstellungstag im Herbst eine Stunde daneben.
  return new Date(alsUtc.getTime() - versatz(new Date(alsUtc.getTime() - versatz(alsUtc)))).toISOString();
}

const DATEIEN = new Set(['properties.json', 'units.json', 'reservations.json']);

export function ladeStammdaten(ordner = ORDNER): { wohnungen: Wohnung[]; buchungen: Buchung[] } {
  const lies = (datei: string) => {
    if (!DATEIEN.has(datei)) throw new Error(`unbekannte Datei: ${datei}`); // nur Arbios drei feste Dateien, nie ein Pfad aus Daten
    return JSON.parse(readFileSync(join(ordner, datei), 'utf8'));
  };
  // shortcut: die alte, selbst ausgedachte Form lebt nur noch als Testwelt der Server-Tests (daten/arbio-mock); weg, wenn die Tests auf Arbios Daten laufen
  if (!existsSync(join(ordner, 'units.json'))) return alteForm(lies);

  const schichten: any[] = lies('properties.json');
  const nachPms = new Map(schichten.map((s) => [s.pmsId, s]));
  const zoneVon = new Map<string, string>();

  const wohnungen: (Wohnung & { arbioId: string })[] = (lies('units.json') as any[]).map((u) => {
    const haus = nachPms.get(u.parent);
    const objekt = nachPms.get(haus?.parent);
    const teile = String(u.sku ?? '').split('_'); // DE_BER_901_LINDENHOF_VH_01_011
    const objektName = objekt?.profile?.name ?? teile[3] ?? '';
    const teil = HAUSTEIL[teile[4]];
    zoneVon.set(u.resourceId, teile[1] === 'VIE' ? 'Europe/Vienna' : 'Europe/Berlin');
    const geraete: Geraet[] = [
      ...(u.equipmentAndAmenities ?? [])
        .filter((e: any) => e.type === 'equipment' && GERAET[String(e.name).toLowerCase()])
        .map((e: any) => ({ art: GERAET[String(e.name).toLowerCase()], ...(e.brand && { marke: e.brand }), ...(e.model && { modell: e.model }) })),
      ...technik(u.profile?.technical),
    ];
    // Steckdosen stehen nicht in Arbios Daten: jede Wohnung bekommt Licht, und den Router nur, wenn sie WLAN hat. Adressen kommen aus .env.
    const steckdosen: { geraet: Schaltgeraet }[] = [{ geraet: 'licht' }, ...(u.profile?.wifiDetails ? [{ geraet: 'router' as const }] : [])];
    return {
      id: slug(u.profile?.name ?? u.resourceId),
      name: u.profile?.name ?? u.resourceId,
      haus: teil ? `${objektName} ${teil}` : objektName,
      ort: objekt?.profile?.address?.city ?? STADT[teile[1]] ?? '',
      geraete,
      steckdosen,
      info: {
        ...(typeof u.profile?.floor === 'number' && { etage: u.profile.floor }),
        ...(typeof u.profile?.area === 'number' && { flaeche: u.profile.area }),
        ...(u.profile?.wifiDetails?.ssid && { wlan: { name: String(u.profile.wifiDetails.ssid), passwort: String(u.profile.wifiDetails.password ?? '') } }),
        ...(objekt?.profile?.description && { haus: String(objekt.profile.description) }),
        // Postleitzahl und Stadt, damit Karten-Apps den Ort in der richtigen Gegend suchen.
        ...(objekt?.profile?.address?.city && { gegend: [objekt.profile.address.zipCode, objekt.profile.address.city].filter(Boolean).join(' ') }),
        ...(objekt?.nearby?.length && { tipps: (objekt.nearby as any[]).filter((n) => n.title && n.description).map((n) => ({ name: String(n.title), text: String(n.description), ...(n.type && { art: String(n.type) }) })) }),
      },
      arbioId: u.resourceId,
    };
  });
  const idVon = new Map(wohnungen.map((w) => [w.arbioId, w.id]));

  const buchungen: Buchung[] = (lies('reservations.json') as any[])
    .filter((r) => r.lifecycleState !== 'cancelled' && idVon.has(r.unitResourceId))
    .map((r) => {
      const zone = zoneVon.get(r.unitResourceId) ?? 'Europe/Berlin';
      return {
        id: r.resourceId,
        wohnungId: idVon.get(r.unitResourceId)!,
        gast: r.guest?.fullName || [r.guest?.firstName, r.guest?.lastName].filter(Boolean).join(' ') || 'Gast',
        von: ortszeit(r.arrivalDate, r.checkInTime ?? '15:00', zone),
        bis: ortszeit(r.departureDate, r.checkOutTime ?? '11:00', zone),
        ausgecheckt: r.lifecycleState === 'post_checkout' || r.lifecycleState === 'completed',
      };
    });
  return { wohnungen: wohnungen.map(({ arbioId, ...w }) => w), buchungen };
}

function alteForm(lies: (datei: string) => any): { wohnungen: Wohnung[]; buchungen: Buchung[] } {
  const ALT: Record<string, string> = { dishwasher: 'spuelmaschine', washing_machine: 'waschmaschine', boiler: 'therme', tv: 'fernseher', router: 'router' };
  const DOSE: Record<string, Schaltgeraet> = { lamp: 'licht', router: 'router' };
  const wohnungen: Wohnung[] = lies('properties.json').map((p: any) => ({
    id: String(p.property_id).toLowerCase(),
    name: p.title,
    haus: p.building ?? p.title,
    ort: p.city ?? '',
    geraete: (p.appliances ?? []).map((a: any) => ({ art: ALT[a.type] ?? a.type, marke: a.brand, modell: a.model })),
    steckdosen: (p.smart_plugs ?? []).filter((s: any) => DOSE[s.controls]).map((s: any) => ({ geraet: DOSE[s.controls], adresse: s.host || undefined })),
  }));
  const buchungen: Buchung[] = lies('reservations.json')
    .filter((r: any) => r.status !== 'cancelled')
    .map((r: any) => ({
      id: String(r.reservation_id),
      wohnungId: String(r.property_id).toLowerCase(),
      gast: [r.guest?.first_name, r.guest?.last_name].filter(Boolean).join(' ') || 'Gast',
      von: new Date(r.check_in).toISOString(),
      bis: new Date(r.check_out).toISOString(),
      ausgecheckt: r.status === 'checked_out',
    }));
  return { wohnungen, buchungen };
}

import { ForbiddenError, db, isDeployMachine } from "@elements/app";
import { ClientLifecycle, ClientStatus } from "./models";
import { isId, setStatus, storeClient, storeContact } from "./services";

/*
 * Believable history for a new app: fictional companies and their people,
 * added over the months before today. Every name below is invented. The
 * same options write the same rows, because nothing here is random: each
 * value is picked by the company's or the person's place in the list.
 */

const COMPANY_NAMES = [
  "Alder & Finch Dental",
  "Bluewater Veterinary",
  "Cedar Hollow Builders",
  "Dunmore Freight",
  "Eastline Electric",
  "Fernbank Nursery",
  "Granite Peak Surveying",
  "Harborview Physical Therapy",
  "Ironwood Cabinetry",
  "Juniper Street Bakery",
  "Kestrel Aerial Mapping",
  "Lakeshore Plumbing",
  "Maplewood Pediatrics",
  "Northgate Roofing",
  "Oakfield Accounting",
  "Pinecrest Landscaping",
  "Quarry Road Auto Repair",
  "Redfern Architects",
  "Stonebridge Insurance",
  "Tidewater Marine Supply",
  "Upland Dairy Cooperative",
  "Valley Forge Welding",
  "Westbrook Law Office",
  "Yarrow Family Medicine",
  "Ashby Print Shop",
  "Birchline Flooring",
  "Copperleaf Catering",
  "Driftwood Kayak Rentals",
  "Elmhurst Optical",
  "Foxglove Florist",
  "Greystone Property Management",
  "Hawthorne Heating & Air",
  "Inlet Seafood Market",
  "Jasper Ridge Winery",
  "Kingsley Moving & Storage",
  "Larkspur Yoga Studio",
  "Millrace Brewing",
  "Newbury Tax Advisors",
  "Orchard Lane Preschool",
  "Pebble Creek Golf Club",
  "Quillfeather Books",
  "Riverbend Animal Hospital",
  "Saltmarsh Engineering",
  "Thistle & Thread Tailoring",
  "Umber Clay Pottery",
  "Vantage Point Photography",
  "Willowmere Assisted Living",
  "Yellow Door Realty",
  "Anchor Bay Boatworks",
  "Brightwater Pool Service",
  "Cobblestone Coffee Roasters",
  "Deerfield Tree Care",
  "Evergreen Pest Control",
  "Fairhaven Chiropractic",
  "Glasswing Window Cleaning",
  "Highmeadow Equestrian",
  "Islandview Dermatology",
  "Kettle Falls Hardware",
  "Lanternlight Events",
  "Mossy Rock Climbing Gym",
  "Northstar Courier",
  "Otter Point Marina",
  "Prairie Wind Solar",
  "Quiet Harbor Counseling",
  "Rosewood Furniture Restoration",
  "Silverthread Embroidery",
  "Three Pines Campground",
  "Underhill Concrete",
  "Violet Hour Salon",
  "Wheatfield Grain Supply",
  "Amberjack Fish Company",
  "Bellweather Staffing",
  "Clearspring Water Testing",
  "Dovetail Custom Homes",
  "Emberglow Fireplaces",
  "Fieldstone Masonry",
  "Goldfinch Music School",
  "Hollowell Machine Shop",
  "Indigo Lane Interiors",
  "Keystone Title Company",
  "Longacre Farm Equipment",
  "Marigold Home Care",
  "Nettlebrook Cheese",
  "Openfield Veterinary Supply",
  "Paperbark Packaging",
  "Ravenswood Security",
  "Sandpiper Travel",
  "Tanglewood Daycare",
  "Vinecroft Cellars",
  "Wrenfield Paving",
  "Applegate Orthodontics",
  "Bramblewood Fence",
  "Cloverdale Feed & Seed",
  "Daybreak Janitorial",
  "Foundry Street Fitness",
  "Gullwing Sign Company",
];

const FIRST_NAMES = [
  "Ana",
  "Marcus",
  "Priya",
  "Tomas",
  "Helen",
  "Kofi",
  "Ingrid",
  "Rafael",
  "Naomi",
  "Desmond",
  "Lucia",
  "Arjun",
  "Maeve",
  "Silas",
  "Yuki",
  "Bernard",
  "Camille",
  "Omar",
  "Greta",
  "Felix",
  "Rosalind",
  "Idris",
  "Tessa",
  "Viktor",
  "Amara",
  "Jonah",
  "Sunita",
  "Leander",
  "Odette",
  "Caleb",
  "Mirela",
  "Hugo",
  "Freya",
  "Anders",
  "Leilani",
  "Reuben",
  "Beatriz",
  "Emeka",
  "Paloma",
  "Winston",
  "Noor",
  "Gideon",
  "Marisol",
  "Tobias",
  "Annika",
  "Darius",
  "Celeste",
  "Mateo",
  "Fiona",
  "Ravi",
  "Elspeth",
  "Jorge",
  "Thea",
  "Malcolm",
  "Ximena",
  "Conrad",
  "Aiko",
  "Lionel",
  "Sabine",
  "Ezra",
];

const LAST_NAMES = [
  "Ruiz",
  "Okafor",
  "Lindqvist",
  "Marlowe",
  "Tanaka",
  "Abernathy",
  "Castellano",
  "Whitlock",
  "Nakamura",
  "Fairbanks",
  "Delacroix",
  "Osei",
  "Halvorsen",
  "Pemberton",
  "Iyer",
  "Brannigan",
  "Montoya",
  "Aldridge",
  "Petrova",
  "Thackeray",
  "Villanueva",
  "Kowalczyk",
  "Ashworth",
  "Mbeki",
  "Sandoval",
  "Greenleaf",
  "Yamamoto",
  "Holloway",
  "Fontaine",
  "Oyelaran",
  "Birkeland",
  "Carrington",
  "Dubois",
  "Eastman",
  "Farrow",
  "Gallardo",
  "Hargrove",
  "Ishikawa",
  "Jankowski",
  "Kilbride",
  "Lachance",
  "Merriweather",
  "Novak",
  "Ortega",
  "Prescott",
  "Quimby",
  "Rasmussen",
  "Sorensen",
  "Trevino",
  "Underwood",
  "Vasquez",
  "Wainwright",
  "Xiong",
  "Yarborough",
  "Zielinski",
  "Adebayo",
  "Blackwood",
  "Cordero",
  "Devereux",
  "Ellingham",
  "Fitzroy",
  "Guerrero",
  "Hawkins",
  "Ibarra",
  "Jorgensen",
  "Kensington",
  "Lombardi",
];

const TITLES = [
  "Owner",
  "Office manager",
  "Operations manager",
  "General manager",
  "Bookkeeper",
  "Practice manager",
  "Purchasing lead",
  "Controller",
  "Managing partner",
  "Director of operations",
  "Accounts payable",
  "Facilities manager",
  "Project manager",
  "Marketing manager",
  "Founder",
  "IT manager",
];

const STREETS = [
  "Alder St",
  "Mill Rd",
  "Harbor Ave",
  "Cedar Ln",
  "Foundry St",
  "Orchard Way",
  "Quarry Rd",
  "Market St",
  "Juniper Ct",
  "Depot St",
  "Ridge Rd",
  "Canal St",
];

/* A city with its state, a postal code and a telephone area code. */
const PLACES = [
  ["Portland", "OR", "97205", "503"],
  ["Salem", "OR", "97301", "503"],
  ["Eugene", "OR", "97401", "541"],
  ["Bend", "OR", "97701", "541"],
  ["Vancouver", "WA", "98660", "360"],
  ["Tacoma", "WA", "98402", "253"],
  ["Spokane", "WA", "99201", "509"],
  ["Boise", "ID", "83702", "208"],
  ["Missoula", "MT", "59801", "406"],
  ["Reno", "NV", "89501", "775"],
  ["Sacramento", "CA", "95814", "916"],
  ["Fresno", "CA", "93721", "559"],
  ["Flagstaff", "AZ", "86001", "928"],
  ["Santa Fe", "NM", "87501", "505"],
  ["Fort Collins", "CO", "80521", "970"],
  ["Lincoln", "NE", "68508", "402"],
  ["Madison", "WI", "53703", "608"],
  ["Duluth", "MN", "55802", "218"],
  ["Asheville", "NC", "28801", "828"],
  ["Burlington", "VT", "05401", "802"],
];

const NOTES = [
  "Asked for a quote after a referral from a neighbor business.",
  "Prefers a call before nine in the morning.",
  "Renews every January. Send the proposal in November.",
  "Two locations. The second one opens in the spring.",
  "Met at the regional trade show.",
  "Pays by check. Mail the invoice as well as emailing it.",
  "Wants a single point of contact.",
  "Came in through the website form.",
];

const RATES_CENTS = [12000, 13500, 15000, 16500, 18000, 20000];

const TERMS_DAYS = [30, 15, 30, 45, 30, 60];

const DAY_MS = 24 * 60 * 60 * 1000;

/** What sample() takes. Each value has a default. */
export interface SampleOptions {
  /** How many companies to add. 60 when left out. */
  companies?: number;

  /** Over how many months before today they were added. 12 when left out. */
  months?: number;

  /**
   * The ids of the app's users the companies are shared among. A few
   * companies stay with no owner. No company has an owner when left out.
   */
  owners?: string[];

  /** The day the history ends, as "2026-12-24". The server's local calendar day when left out. */
  today?: string;
}

/** What sample() wrote, counted. Both are 0 on a second call with the same options. */
export interface SampleCounts {
  companies: number;
  people: number;
}

/* Noon of a calendar day, in the server's time zone. Today for a text that is no day. */
function noonOf(day: string | undefined): Date {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day ?? ""));
  const now = new Date();

  if (!parts) {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  }

  return new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]), 12);
}

/* A whole number an option names, at least a minimum. */
function countOf(value: number | undefined, fallback: number, least: number): number {
  const given = Math.trunc(Number(value ?? fallback));

  return Number.isFinite(given) ? Math.max(given, least) : fallback;
}

/* A number from 0 that differs from company to company and from one use to
   the next, and is the same on every run. */
function mix(index: number, salt: number): number {
  return Math.abs((index + 1) * 2654435761 + salt * 40503) % 1000003;
}

/* The name of the company at a place in the list. Past the end of the list
   a name is used again as a branch in another city, "Ashby Print Shop of
   Salem", and past every city with a number as well. */
function companyName(index: number): string {
  const at = index % COMPANY_NAMES.length;
  const round = Math.floor(index / COMPANY_NAMES.length);

  if (round === 0) {
    return COMPANY_NAMES[at];
  }

  const again = Math.floor(round / PLACES.length);

  return `${COMPANY_NAMES[at]} of ${placeOf(index)[0]}${again === 0 ? "" : ` ${again + 1}`}`;
}

/* Where the company at a place in the list is. A name used again is in a
   different city each time. */
function placeOf(index: number): string[] {
  const round = Math.floor(index / COMPANY_NAMES.length);

  return PLACES[((index % COMPANY_NAMES.length) + round * 7) % PLACES.length];
}

/* The part of an email address after the @ for a company: its first word,
   and its second when the first is short. "Alder & Finch Dental" is
   alderfinch.example. */
function domainOf(name: string): string {
  const words = name.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const first = words[0] ?? "company";

  return `${first.length < 7 ? first + (words[1] ?? "") : first}.example`;
}

/* How many days before today the company at a place in the list was added.
   The first is the oldest, and later ones come faster, as a business that
   grows adds them. */
function ageDays(index: number, count: number, spanDays: number): number {
  const left = count <= 1 ? 0 : 1 - index / (count - 1);

  return Math.round(spanDays * Math.pow(left, 1.5));
}

/* The lifecycle of a company by how long ago it was added: the newest are
   leads, the ones before them prospects, and the rest customers with some
   that left. One older company in nine is a lead that never went further. */
function lifecycleOf(index: number, count: number): ClientLifecycle {
  const place = count <= 1 ? 0 : index / (count - 1);

  if (place > 0.82) {
    return ClientLifecycle.Lead;
  }

  if (place > 0.62) {
    return ClientLifecycle.Prospect;
  }

  if (mix(index, 1) % 9 === 0) {
    return ClientLifecycle.Lead;
  }

  if (mix(index, 2) % 7 === 0) {
    return ClientLifecycle.Former;
  }

  return ClientLifecycle.Customer;
}

/* The names in lower case, among the given ones, that a client has. */
function namesTaken(names: string[]): Set<string> {
  const rows = db.query<{ name: string }>`
    select lower(name) as name
    from workClients.clients
    where lower(name) = any(${names.map((name) => name.toLowerCase())}::text[])
  `.all();

  return new Set(rows.map((row) => row.name));
}

/* Adds the people of one company, the first as its primary contact, and
   returns how many. person counts every person of the sample so far, and
   picks the name. */
function addPeople(clientId: string, company: string, index: number, person: number, at: Date, today: Date): number {
  const count = 1 + (mix(index, 3) % 4);
  const place = placeOf(index);

  for (let each = 0; each < count; each++) {
    const k = person + each;
    const first = FIRST_NAMES[(k * 23) % FIRST_NAMES.length];
    const last = LAST_NAMES[(k * 29) % LAST_NAMES.length];
    const added = new Date(Math.min(at.getTime() + each * 9 * DAY_MS, today.getTime()));
    const line = String(100 + (mix(k, 4) % 100)).slice(1);

    storeContact(
      {
        clientId,
        name: `${first} ${last}`,
        title: each === 0 && mix(index, 5) % 3 === 0 ? "Owner" : TITLES[mix(k, 6) % TITLES.length],
        email: mix(k, 7) % 9 === 0 ? null : `${first}.${last}@${domainOf(company)}`.toLowerCase(),
        phone: mix(k, 8) % 4 === 0 ? null : `(${place[3]}) 555-01${line}`,
        isPrimary: each === 0,
      },
      added,
    );
  }

  return count;
}

/**
 * Fills the package with sample companies and their people, for a first
 * look at a new app: companies in every lifecycle, a few archived, added
 * over the months before today and faster toward the end, each with one to
 * four people. It writes each row as saveClient and saveContact do, oldest
 * first, so the app's onSaved hook is called for every company. A company
 * whose name is already a client's is left out with its people, so a second
 * call adds nothing. Everything is written in one database transaction.
 *
 * It throws a ForbiddenError on a deploy machine. Nothing calls it: an app
 * calls it once, from a program run with `elements run`.
 *
 * @server
 */
export function sample(options: SampleOptions = {}): SampleCounts {
  if (isDeployMachine()) {
    throw new ForbiddenError();
  }

  const count = countOf(options.companies, 60, 0);
  const months = countOf(options.months, 12, 1);
  const owners = (options.owners ?? []).filter(isId);
  const today = noonOf(options.today);
  const spanDays = Math.round(months * 30.4);
  const names = Array.from({ length: count }, (_, index) => companyName(index));
  const counts: SampleCounts = { companies: 0, people: 0 };

  return db.tx(() => {
    const taken = namesTaken(names);
    let person = 0;
    let formers = 0;

    for (let index = 0; index < count; index++) {
      const name = names[index];
      const people = 1 + (mix(index, 3) % 4);
      const lifecycle = lifecycleOf(index, count);

      // Every second customer that left is archived, the first of them
      // included, as a business does once its books for one are closed.
      const archived = lifecycle === ClientLifecycle.Former && formers++ % 2 === 0;

      if (taken.has(name.toLowerCase())) {
        person += people;

        continue;
      }

      const place = placeOf(index);
      const hours = 8 + (mix(index, 9) % 4);
      const at = new Date(today.getTime() - ageDays(index, count, spanDays) * DAY_MS);
      const buys = lifecycle === ClientLifecycle.Customer || lifecycle === ClientLifecycle.Former;

      at.setHours(hours, mix(index, 10) % 60);

      const client = storeClient(
        {
          name,
          billingEmail: buys ? `billing@${domainOf(name)}` : null,
          addressLine1: `${100 + (mix(index, 11) % 880)} ${STREETS[mix(index, 12) % STREETS.length]}`,
          addressLine2: mix(index, 13) % 5 === 0 ? `Suite ${100 + (mix(index, 14) % 300)}` : null,
          city: place[0],
          region: place[1],
          postalCode: place[2],
          country: "United States",
          defaultRateCents: RATES_CENTS[mix(index, 15) % RATES_CENTS.length],
          paymentTermsDays: TERMS_DAYS[mix(index, 16) % TERMS_DAYS.length],
          lifecycle,
          ownerUserId: owners.length > 0 && mix(index, 17) % 8 !== 0 ? owners[index % owners.length] : null,
          note: mix(index, 18) % 3 === 0 ? NOTES[mix(index, 19) % NOTES.length] : null,
        },
        at,
      );

      counts.companies++;
      counts.people += addPeople(client.id, name, index, person, at, today);
      person += people;

      if (archived) {
        setStatus(client.id, ClientStatus.Archived);
      }
    }

    return counts;
  });
}

/** What a person can do with clients. The app's authorize hook is given one. */
export enum WorkClientsAction {
  /** Open the clients page and the page of one client. */
  Read,

  /** Add, change, archive and restore a client, and add, change and delete its contacts. */
  Manage,

  /**
   * See hourly rates, what a client owes and the value of its unbilled work.
   * The pages leave them out of their data for a person who may not.
   */
  ReadAmounts,
}

/**
 * Whether the business works for a client now. The values are the labels of
 * the Postgres type workClients.clientStatus. An archived client keeps its
 * rows and is left out of clientOptions().
 */
export enum ClientStatus {
  Active = "active",
  Archived = "archived",
}

/** Which clients the clients page lists. The values are what the page's ?status= takes. */
export enum ClientFilter {
  Active = "active",
  Archived = "archived",
  All = "all",
}

/** Every status of a client. */
export const CLIENT_STATUSES: ClientStatus[] = [ClientStatus.Active, ClientStatus.Archived];

/** A company or a person the business works for. A part it does not have is null, never "". */
export interface Client {
  id: string;
  createdAt: Date;
  updatedAt: Date;
  name: string;

  /** Where invoices are sent. */
  billingEmail: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;

  /** The hourly rate in whole cents billed when a task and its project name none. */
  defaultRateCents: number;

  /** The days the client has to pay an invoice. */
  paymentTermsDays: number;
  status: ClientStatus;

  /** An identity.users.id of a client who can sign in, or null. */
  userId: string | null;
}

/**
 * A client to add, or with an id, the new values of the client that has it.
 * Text is trimmed, and text left out or empty is stored as null.
 * paymentTermsDays and userId left out keep what the client has, and a new
 * client gets 30 days and no user. A userId of null removes the user.
 */
export interface NewClient {
  id?: string;
  name: string;
  billingEmail?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  postalCode?: string | null;
  country?: string | null;
  defaultRateCents: number;
  paymentTermsDays?: number;
  userId?: string | null;
}

/** A person at a client. */
export interface Contact {
  id: string;
  createdAt: Date;
  updatedAt: Date;
  clientId: string;
  name: string;
  title: string | null;
  email: string | null;
  phone: string | null;

  /** The person the business writes to first. A client has one at most. */
  isPrimary: boolean;
}

/**
 * A contact to add to a client, or with an id, the new values of the contact
 * that has it. A contact stays with its client: clientId must name the
 * client the contact already belongs to.
 */
export interface NewContact {
  id?: string;
  clientId: string;
  name: string;
  title?: string | null;
  email?: string | null;
  phone?: string | null;
  isPrimary?: boolean;
}

/**
 * What one client owes on invoices and the value of its work not yet on an
 * invoice, both in whole cents. The app's amounts hook supplies them.
 */
export interface ClientAmounts {
  clientId: string;
  owedCents: number;
  unbilledCents: number;
}

/** One column of a section's table. end is for numbers. */
export interface ClientSectionColumn {
  label: string;
  align?: "start" | "end";
}

/** One row of a section's table. With an href, the first cell is a link to it. */
export interface ClientSectionRow {
  href?: string;
  cells: string[];
}

/**
 * A card the app adds to a client's page, such as the client's projects or
 * its invoices. The page draws the rows in a table, the empty text when
 * there are no rows, and a link to href in the card's header. The hrefs are
 * the app's own, and are used as given.
 */
export interface ClientSection {
  title: string;
  href?: string;
  hrefLabel?: string;
  columns: ClientSectionColumn[];
  rows: ClientSectionRow[];
  empty: string;
}

/** A client as another package's select offers it. */
export interface ClientOption {
  id: string;
  name: string;
  defaultRateCents: number;
}

/** The parts of an address a client can have. */
export interface Address {
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
}

/* The parts that have text. */
function present(parts: (string | null)[]): string[] {
  const kept: string[] = [];

  for (const part of parts) {
    if (part !== null && part !== "") {
      kept.push(part);
    }
  }

  return kept;
}

/**
 * The address of a client as a letter prints it, one string per line: the
 * two street lines, then "Portland, OR 97205", then the country. A line the
 * client has no text for is left out.
 */
export function addressLines(client: Address): string[] {
  const cityRegion = present([client.city, client.region]).join(", ");
  const place = present([cityRegion, client.postalCode]).join(" ");

  return present([client.addressLine1, client.addressLine2, place, client.country]);
}

/** Where a client is, for a list: "Portland, OR". Empty when the client has neither. */
export function cityAndRegion(client: Address): string {
  return present([client.city, client.region]).join(", ");
}

export function toDollars(cents: number): number {
  return cents / 100;
}

/** Whole cents from dollars. NaN when the dollars are not a number. */
export function toCents(dollars: number): number {
  return Math.round(dollars * 100);
}

/** An amount of whole cents in a currency such as "USD": "$1,250.00". */
export function formatMoney(cents: number, currency: string = "USD"): string {
  const format = new Intl.NumberFormat("en-US", { style: "currency", currency });

  return format.format(toDollars(cents));
}

/** An hourly rate: "$150.00/hr". */
export function formatRate(cents: number, currency: string = "USD"): string {
  return `${formatMoney(cents, currency)}/hr`;
}

/** Payment terms as an invoice prints them: "Net 30", or "Due on receipt" for 0 days. */
export function termsLabel(days: number): string {
  if (days === 0) {
    return "Due on receipt";
  }

  return `Net ${days}`;
}

/** The amounts of a client that has no invoice and no unbilled work. */
export function noAmounts(clientId: string): ClientAmounts {
  return { clientId, owedCents: 0, unbilledCents: 0 };
}

/**
 * The amounts of one client out of a list, or null when the list has no row
 * for it. The pages show a dash for null, because no row means the amounts
 * are not known, which is different from amounts of 0.
 */
export function findAmounts(amounts: ClientAmounts[], clientId: string): ClientAmounts | null {
  return amounts.find((each) => each.clientId === clientId) ?? null;
}

/** The amounts of one client out of a list, and zeros when the list has none for it. */
export function amountsOf(amounts: ClientAmounts[], clientId: string): ClientAmounts {
  return amounts.find((each) => each.clientId === clientId) ?? noAmounts(clientId);
}

/** The page of one client. path is where the app routes the clients page. */
export function clientUrl(id: string, path: string = "/clients"): string {
  return `${path}/${id}`;
}

/**
 * The clients page listing the clients of a filter. With a query, only the
 * clients whose name holds it. With a page after the first, that page.
 */
export function clientsUrl(
  filter: ClientFilter,
  path: string = "/clients",
  query: string = "",
  page: number = 1,
): string {
  const params = new URLSearchParams({ status: filter });

  if (query !== "") {
    params.set("q", query);
  }

  if (page > 1) {
    params.set("page", String(page));
  }

  return `${path}?${params.toString()}`;
}

/** The page a ?page= value names, counted from 1. Page 1 when it names none. */
export function pageNumber(value: unknown): number {
  const given = typeof value === "string" ? Math.trunc(Number(value)) : 1;

  return Number.isSafeInteger(given) && given >= 1 ? given : 1;
}

/** The number of the last page of a list of total rows, at least 1. */
export function lastPage(total: number, pageSize: number): number {
  return Math.max(Math.ceil(total / pageSize), 1);
}

/** What every client in a list owes and has unbilled, added up. */
export function totalAmounts(amounts: ClientAmounts[]): ClientAmounts {
  const total = noAmounts("");

  for (const each of amounts) {
    total.owedCents += each.owedCents;
    total.unbilledCents += each.unbilledCents;
  }

  return total;
}

/** The order contacts are listed in: the primary contact, then by name. */
export function sortContacts(contacts: Contact[]): Contact[] {
  return [...contacts].sort((first, second) => {
    if (first.isPrimary !== second.isPrimary) {
      return first.isPrimary ? -1 : 1;
    }

    return first.name.localeCompare(second.name);
  });
}

/**
 * A client's contacts after one was saved: the saved contact in place of
 * its old row or added, and when it is primary, no other contact primary.
 */
export function withContact(contacts: Contact[], saved: Contact): Contact[] {
  const others = contacts
    .filter((contact) => contact.id !== saved.id)
    .map((contact) => (saved.isPrimary ? { ...contact, isPrimary: false } : contact));

  return sortContacts([...others, saved]);
}

/** What a person can do with clients. The app's authorize hook is given one. */
export enum WorkClientsAction {
  /** Open the clients page, the contacts page and the page of one client or one contact. */
  Read,

  /**
   * Add, change, archive and restore a client, set its lifecycle and its
   * owner, and add, change and delete its contacts.
   */
  Manage,

  /**
   * See hourly rates, what a client owes and the value of its unbilled work.
   * The pages leave them out of their data for a person who may not.
   */
  ReadAmounts,

  /** Download the listed clients or contacts as a CSV file. */
  Export,

  /** Open the import page and add clients and contacts from a CSV file. */
  Import,

  /**
   * Add a lead with createLead(), as an app's public form does. An app can
   * allow it for a visitor who is not signed in and allow that visitor
   * nothing else.
   */
  CreateLead,
}

/**
 * Whether the business works for a client now. The values are the ones the
 * check constraint clientsStatusCheck allows in workClients.clients.status,
 * and a test compares the two lists. An archived client keeps its rows and
 * is left out of clientOptions().
 */
export enum ClientStatus {
  Active = "active",
  Archived = "archived",
}

/**
 * Where a client is in its life with the business. The values are the ones
 * the check constraint clientsLifecycleCheck allows in
 * workClients.clients.lifecycle, and a test compares the two lists. A lead
 * asked or was found, a prospect is being sold to, a customer buys, and a
 * former client stopped.
 */
export enum ClientLifecycle {
  Lead = "lead",
  Prospect = "prospect",
  Customer = "customer",
  Former = "former",
}

/**
 * Which clients the clients page lists. The values are what the page's
 * ?status= takes. active is every client that is not archived, and lead,
 * prospect, customer and former are the ones of them with that lifecycle.
 */
export enum ClientFilter {
  Active = "active",
  Lead = "lead",
  Prospect = "prospect",
  Customer = "customer",
  Former = "former",
  Archived = "archived",
  All = "all",
}

/** Every filter of the clients page, in the order its select offers them. */
export const CLIENT_FILTERS: ClientFilter[] = [
  ClientFilter.Active,
  ClientFilter.Lead,
  ClientFilter.Prospect,
  ClientFilter.Customer,
  ClientFilter.Former,
  ClientFilter.Archived,
  ClientFilter.All,
];

const FILTER_LABELS: Record<ClientFilter, string> = {
  [ClientFilter.Active]: "Active",
  [ClientFilter.Lead]: "Leads",
  [ClientFilter.Prospect]: "Prospects",
  [ClientFilter.Customer]: "Customers",
  [ClientFilter.Former]: "Former",
  [ClientFilter.Archived]: "Archived",
  [ClientFilter.All]: "All",
};

/** A filter as the clients page's select names it: "Leads". */
export function filterLabel(filter: ClientFilter): string {
  return FILTER_LABELS[filter];
}

/** Every status of a client. */
export const CLIENT_STATUSES: ClientStatus[] = [ClientStatus.Active, ClientStatus.Archived];

/** Every lifecycle of a client, in the order a client moves through them. */
export const CLIENT_LIFECYCLES: ClientLifecycle[] = [
  ClientLifecycle.Lead,
  ClientLifecycle.Prospect,
  ClientLifecycle.Customer,
  ClientLifecycle.Former,
];

const LIFECYCLE_LABELS: Record<ClientLifecycle, string> = {
  [ClientLifecycle.Lead]: "Lead",
  [ClientLifecycle.Prospect]: "Prospect",
  [ClientLifecycle.Customer]: "Customer",
  [ClientLifecycle.Former]: "Former",
};

/** A lifecycle as a page shows it: "Lead". */
export function lifecycleLabel(lifecycle: ClientLifecycle): string {
  return LIFECYCLE_LABELS[lifecycle];
}

/** The lifecycle a text names, or null when it names none. */
export function parseLifecycle(value: unknown): ClientLifecycle | null {
  return CLIENT_LIFECYCLES.find((each) => each === value) ?? null;
}

/**
 * The nouns the pages use, in lower case. An app's page passes them to a
 * page's load function, so one app says "Clients" and "Contacts" and
 * another says "Companies" and "People". area is the small label over a
 * page's title.
 */
export interface Words {
  area: string;
  client: string;
  clients: string;
  contact: string;
  contacts: string;
}

/** The words of a service business. Every page uses them when it is given none. */
export const CLIENT_WORDS: Words = {
  area: "Work",
  client: "client",
  clients: "clients",
  contact: "contact",
  contacts: "contacts",
};

/** The words of a business that sells to companies. */
export const COMPANY_WORDS: Words = {
  area: "Sales",
  client: "company",
  clients: "companies",
  contact: "person",
  contacts: "people",
};

/**
 * What a request is about, for the app's authorize hook. userId is the
 * current user's id from the currentUserId hook, or null. client is the
 * stored client, read by its id, for a request that reads or changes one
 * client or one of its contacts. For a client saveClient is about to add it
 * is that client as it would be stored, with a null id. It is null for a
 * request about no client: a list, an export, an import and createLead.
 */
export interface WorkClientsRequest {
  userId: string | null;
  client: Client | ProposedClient | null;
}

/**
 * A client a person is about to add, for the app's authorize hook: the
 * values the client would be stored with, in the shape of a stored client,
 * so a hook reads its ownerUserId and its lifecycle as it reads a stored
 * client's. Its id, createdAt and updatedAt are null, by which a hook tells
 * a new client from a stored one.
 */
export interface ProposedClient extends Omit<Client, "id" | "createdAt" | "updatedAt"> {
  id: null;
  createdAt: null;
  updatedAt: null;
}

/** What an app's page decides about a page of the package. */
export interface PageOptions {
  /** The nouns the page uses. CLIENT_WORDS when left out. */
  words?: Words;

  /**
   * The owner the filter of the clients page and of the contacts page
   * starts on when the address names no owner: a user's id, "me" for the
   * current user or "none". The person can still choose any owner. Every
   * owner when left out.
   */
  defaultOwner?: string;

  /**
   * False for a business that does not bill its clients by the hour: the
   * page then has no hourly rate, no payment terms and no amounts, and the
   * amounts hook is not asked. True when left out.
   */
  billing?: boolean;
}

/** A word with its first letter a capital: "Companies". */
export function capitalized(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** A person at the business who can own a client, from the app's users hook. */
export interface Owner {
  id: string;
  name: string;
}

/** The name of the owner with an id, or "" when the list has no such person. */
export function ownerName(owners: Owner[], id: string | null): string {
  if (id === null) {
    return "";
  }

  return owners.find((owner) => owner.id === id)?.name ?? "";
}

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
  lifecycle: ClientLifecycle;

  /** An identity.users.id of the person at the business who looks after the client, or null. */
  ownerUserId: string | null;

  /** What the business wrote down about the client, or null. */
  note: string | null;
}

/**
 * A client to add, or with an id, the new values of the client that has it.
 * Text is trimmed, and text left out or empty is stored as null.
 * defaultRateCents, paymentTermsDays, lifecycle, ownerUserId and note left
 * out keep what the client has, and a new client gets a rate of 0, 30 days,
 * no user, the customer lifecycle, no owner and no note. An ownerUserId of
 * null removes the owner. The user a client signs in as is not among the
 * values: the server function linkUser() sets it.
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
  defaultRateCents?: number;
  paymentTermsDays?: number;
  lifecycle?: ClientLifecycle;
  ownerUserId?: string | null;
  note?: string | null;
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

/** A contact with what a list of every contact shows of its client. */
export interface ContactRow extends Contact {
  clientName: string;
  clientStatus: ClientStatus;
  clientLifecycle: ClientLifecycle;

  /** The owner of the contact's client, or null. */
  ownerUserId: string | null;
}

/**
 * What another package's card or picker shows of a client. It has an id and
 * a name, so it is also an entry of a directory another package asks for.
 */
export interface ClientSummary {
  id: string;
  name: string;
  city: string | null;
  region: string | null;
  status: ClientStatus;
  lifecycle: ClientLifecycle;
  ownerUserId: string | null;
}

/** What another package's card or picker shows of a contact. */
export interface ContactSummary {
  id: string;
  name: string;
  title: string | null;
  email: string | null;
  phone: string | null;
  clientId: string;
  clientName: string;
}

/** What createLead() takes: who asked, and what they wrote. */
export interface NewLead {
  /** The company's name. A lead with none is named for the person. */
  company?: string | null;

  /** The person's name. */
  name: string;
  email: string;

  /** What the person wrote. It becomes the note of a client the lead adds. */
  note?: string | null;
}

/**
 * A stored client that may be the company of a lead, of any lifecycle and
 * status: the client with the lead's company name, or the client of a
 * contact with the lead's email, and then that contact too. A lead is
 * always a client of its own and nothing is written to the match.
 */
export interface LeadMatch {
  client: Client;
  contact: Contact | null;
}

/**
 * What the onLead hook is given: the client and the contact createLead()
 * added for the lead. created is true: every lead is a new client and a
 * new contact. match is a client of the business the lead may belong to,
 * or null: the lead is a client of its own, and nothing was written to the
 * match.
 */
export interface Lead {
  client: Client;
  contact: Contact;
  created: boolean;
  note: string | null;
  match: LeadMatch | null;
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
export function cityAndRegion(client: { city: string | null; region: string | null }): string {
  return present([client.city, client.region]).join(", ");
}

export function toDollars(cents: number): number {
  return cents / 100;
}

/**
 * The address of the link that writes to an email address: "mailto:" and
 * the address with every character but its "@" encoded. A "?", "&", "=" or
 * "%" in a stored address is then part of the address, and the link names
 * that one recipient and no subject, body or other recipient.
 */
export function mailtoHref(email: string): string {
  return `mailto:${encodeURIComponent(email).replace(/%40/g, "@")}`;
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

/** The payment terms a client is given when nobody names any. */
export const USUAL_TERMS_DAYS = 30;

/**
 * A client's hourly rate as the pages show it: "$150.00/hr", or "" for a
 * client with no rate, which is a rate of 0.
 */
export function shownRate(client: Client, currency: string = "USD"): string {
  if (client.defaultRateCents === 0) {
    return "";
  }

  return formatRate(client.defaultRateCents, currency);
}

/**
 * A client's payment terms as the pages show them: "Net 30", or "" for a
 * lead or a prospect that still has the usual terms. Such a company has
 * never been sent an invoice and nobody chose its terms. Terms a person
 * changed are shown for every client.
 */
export function shownTerms(client: Client): string {
  const neverCustomer = client.lifecycle === ClientLifecycle.Lead || client.lifecycle === ClientLifecycle.Prospect;

  if (neverCustomer && client.paymentTermsDays === USUAL_TERMS_DAYS) {
    return "";
  }

  return termsLabel(client.paymentTermsDays);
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

/** The value of ?owner= that lists the clients of the current user. */
export const OWNER_ME = "me";

/** The value of ?owner= that lists the clients nobody owns. */
export const OWNER_NONE = "none";

/* Adds a search, an owner and a page to the parameters of a query. With
   namesOwner, an owner of "" is written as "owner=", which a page with a
   default owner reads as every owner. */
function withNarrowing(
  params: URLSearchParams,
  query: string,
  page: number,
  owner: string,
  namesOwner: boolean,
): string {
  if (query !== "") {
    params.set("q", query);
  }

  if (owner !== "" || namesOwner) {
    params.set("owner", owner);
  }

  if (page > 1) {
    params.set("page", String(page));
  }

  const text = params.toString();

  return text === "" ? "?" : `?${text}`;
}

/**
 * The query string that makes the clients page list the clients of a
 * filter, such as "?status=all&q=north&page=3". With a query, only the
 * clients whose name holds it. With a page after the first, that page. With
 * an owner, a user's id, "me" or "none", only the clients of that owner. It
 * is a relative link, which the browser resolves against the address of
 * the clients page it is on. With namesOwner, an owner of "" is written as
 * "owner=", which a page with a default owner reads as every owner.
 */
export function clientsQuery(
  filter: ClientFilter,
  query: string = "",
  page: number = 1,
  owner: string = "",
  namesOwner: boolean = false,
): string {
  return withNarrowing(new URLSearchParams({ status: filter }), query, page, owner, namesOwner);
}

/** The query string of the contacts page, such as "?q=ruiz&owner=me&page=2". namesOwner is as in clientsQuery. */
export function contactsQuery(
  query: string = "",
  page: number = 1,
  owner: string = "",
  namesOwner: boolean = false,
): string {
  return withNarrowing(new URLSearchParams(), query, page, owner, namesOwner);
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

/**
 * What a column of an imported file holds. Each row of the file is one
 * client, and when it names a person, one contact of that client.
 */
export enum ImportField {
  ClientName = "clientName",
  BillingEmail = "billingEmail",
  AddressLine1 = "addressLine1",
  AddressLine2 = "addressLine2",
  City = "city",
  Region = "region",
  PostalCode = "postalCode",
  Country = "country",
  Lifecycle = "lifecycle",
  Note = "note",
  ContactName = "contactName",
  ContactFirstName = "contactFirstName",
  ContactLastName = "contactLastName",
  ContactTitle = "contactTitle",
  ContactEmail = "contactEmail",
  ContactPhone = "contactPhone",
}

/** Every field a column can hold, in the order the import page offers them. */
export const IMPORT_FIELDS: ImportField[] = [
  ImportField.ClientName,
  ImportField.BillingEmail,
  ImportField.AddressLine1,
  ImportField.AddressLine2,
  ImportField.City,
  ImportField.Region,
  ImportField.PostalCode,
  ImportField.Country,
  ImportField.Lifecycle,
  ImportField.Note,
  ImportField.ContactName,
  ImportField.ContactFirstName,
  ImportField.ContactLastName,
  ImportField.ContactTitle,
  ImportField.ContactEmail,
  ImportField.ContactPhone,
];

/** A field as the import page names it, in an app's words: "Company name", "Person's email". */
export function importFieldLabel(field: ImportField, words: Words): string {
  const client = capitalized(words.client);
  const contact = capitalized(words.contact);

  switch (field) {
    case ImportField.ClientName:
      return `${client} name`;

    case ImportField.BillingEmail:
      return "Billing email";

    case ImportField.AddressLine1:
      return "Address line 1";

    case ImportField.AddressLine2:
      return "Address line 2";

    case ImportField.City:
      return "City";

    case ImportField.Region:
      return "State or region";

    case ImportField.PostalCode:
      return "Postal code";

    case ImportField.Country:
      return "Country";

    case ImportField.Lifecycle:
      return "Status";

    case ImportField.Note:
      return "Note";

    case ImportField.ContactName:
      return `${contact}: full name`;

    case ImportField.ContactFirstName:
      return `${contact}: first name`;

    case ImportField.ContactLastName:
      return `${contact}: last name`;

    case ImportField.ContactTitle:
      return `${contact}: title`;

    case ImportField.ContactEmail:
      return `${contact}: email`;

    case ImportField.ContactPhone:
      return `${contact}: phone`;
  }
}

/** The largest file the import takes, in bytes. */
export const IMPORT_MAX_BYTES = 2_000_000;

/** One column of an imported file: its heading, and the field it is matched to or null. */
export interface ImportColumn {
  id: number;
  header: string;
  field: ImportField | null;
}

/** One row of the preview. cells are in the order of the file's columns. */
export interface ImportRow {
  id: number;
  cells: string[];
}

/** Why the import leaves a row of the file out. */
export enum ImportProblemReason {
  NoClientName = "noClientName",
  BadEmail = "badEmail",
  BadLifecycle = "badLifecycle",
  NoContactName = "noContactName",
}

/**
 * A row of the file that the import leaves out, and why. row counts from 1,
 * the heading row included, as a spreadsheet numbers it. value is the text
 * that is wrong, or "".
 */
export interface ImportProblem {
  row: number;
  reason: ImportProblemReason;
  value: string;
}

/** A problem as the import page words it, in an app's words. */
export function importProblemText(problem: ImportProblem, words: Words): string {
  switch (problem.reason) {
    case ImportProblemReason.NoClientName:
      return `Row ${problem.row} has no ${words.client} name.`;

    case ImportProblemReason.BadEmail:
      return `Row ${problem.row}: "${problem.value}" is not an email address.`;

    case ImportProblemReason.BadLifecycle:
      return `Row ${problem.row}: "${problem.value}" is not a status. Use Lead, Prospect, Customer or Former.`;

    case ImportProblemReason.NoContactName:
      return `Row ${problem.row} has an email, a title or a phone number and no name for the ${words.contact}.`;
  }
}

/** How a file is imported: what each of its columns holds, and the lifecycle of a client whose row names none. */
export interface ImportRequest {
  /**
   * The field of each column, in the order of the file's columns, with null
   * for a column that is not imported. Null matches the columns by their
   * headings.
   */
  fields: (ImportField | null)[] | null;
  lifecycle: ClientLifecycle;
}

/** What an import would do, or did, counted. */
export interface ImportCounts {
  /** The rows of the file under its heading line. */
  rows: number;

  /** Clients the import adds. */
  clientsAdded: number;

  /** Clients named in the file that the business already has, by name. Their contacts are added to them. */
  clientsFound: number;

  /** Contacts the import adds. */
  contactsAdded: number;

  /** People in the file the business already has, by email, or named twice in the file. They are left out. */
  contactsFound: number;

  /** Rows left out because they cannot be read. */
  problems: number;
}

/** What previewImport() returns: the file as it was read, how its columns are matched and what importing it does. */
export interface ImportPreview {
  columns: ImportColumn[];

  /** The first rows of the file. */
  rows: ImportRow[];
  counts: ImportCounts;

  /** The first rows that are left out. counts.problems counts every one. */
  problems: ImportProblem[];

  /** False while no column is matched to the client's name. Nothing can be imported then. */
  ready: boolean;
}

/** What importFile() returns: what it wrote, counted. */
export interface ImportResult {
  counts: ImportCounts;
  problems: ImportProblem[];
}

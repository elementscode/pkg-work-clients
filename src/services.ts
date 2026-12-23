import { NotFoundError, db, validate } from "@elements/app";
import { authorize, readAmounts, reportSaved, workClientsHooks } from "./configure";
import {
  Client,
  ClientAmounts,
  ClientOption,
  ClientStatus,
  Contact,
  NewClient,
  NewContact,
  WorkClientsAction,
  findAmounts,
  totalAmounts,
} from "./models";

/* The shape of a row id. Any other text names no row, and is refused here
   so it never reaches the database as a malformed id. */
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* Text before an @, text after it, and a dot in the text after it. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* Trimmed text, or null when it is left out or empty. */
function textOrNull(value: string | null | undefined): string | null {
  const text = String(value ?? "").trim();

  if (text === "") {
    return null;
  }

  return text;
}

/**
 * Every client, by name. With a status, only the clients that have it.
 *
 * @server
 */
export function listClients(filter?: { status?: ClientStatus }): Client[] {
  const status = filter?.status ?? null;

  return db.query<Client>`
    select
      id,
      createdAt,
      updatedAt,
      name,
      billingEmail,
      addressLine1,
      addressLine2,
      city,
      region,
      postalCode,
      country,
      defaultRateCents::float8 as defaultRateCents,
      paymentTermsDays,
      status,
      userId
    from workClients.clients
    where
      ${status}::text is null
      or status = ${status}::workClients.clientStatus
    order by
      lower(name),
      id
  `.all();
}

/** Which clients a page of the list holds. */
export interface ClientSearch {
  /** Only the clients with this status. Every status when left out. */
  status?: ClientStatus;

  /** Only the clients whose name holds this text, whatever its capitals. */
  query?: string;
}

/** One page of clients, and how many clients the status and the search match. */
export interface ClientPage {
  clients: Client[];
  total: number;
}

/* The text a search looks for in a name: trimmed, and empty when left out. */
function searchText(query: string | undefined): string {
  return String(query ?? "").trim();
}

/**
 * One page of the clients a status and a search match, by name, and the
 * count of every client they match. limit is the most clients on a page and
 * offset is how many clients come before the page.
 *
 * @server
 */
export function listClientsPage(filter: ClientSearch, limit: number, offset: number): ClientPage {
  const status = filter.status ?? null;
  const query = searchText(filter.query);

  const counted = db.query<{ count: number }>`
    select count(*)::int as count
    from workClients.clients
    where
      (
        ${status}::text is null
        or status = ${status}::workClients.clientStatus
      )
      and position(lower(${query}) in lower(name)) > 0
  `.firstOrThrow();

  const clients = db.query<Client>`
    select
      id,
      createdAt,
      updatedAt,
      name,
      billingEmail,
      addressLine1,
      addressLine2,
      city,
      region,
      postalCode,
      country,
      defaultRateCents::float8 as defaultRateCents,
      paymentTermsDays,
      status,
      userId
    from workClients.clients
    where
      (
        ${status}::text is null
        or status = ${status}::workClients.clientStatus
      )
      and position(lower(${query}) in lower(name)) > 0
    order by
      lower(name),
      id
    limit ${limit}
    offset ${offset}
  `.all();

  return { clients, total: counted.count };
}

/**
 * The client with an id. Throws a NotFoundError when no client has it.
 *
 * @server
 */
export function findClient(id: string): Client {
  if (!ID.test(String(id ?? ""))) {
    throw new NotFoundError("No client has that id.");
  }

  const client = db.query<Client>`
    select
      id,
      createdAt,
      updatedAt,
      name,
      billingEmail,
      addressLine1,
      addressLine2,
      city,
      region,
      postalCode,
      country,
      defaultRateCents::float8 as defaultRateCents,
      paymentTermsDays,
      status,
      userId
    from workClients.clients
    where id = ${id}
  `.first();

  if (!client) {
    throw new NotFoundError("No client has that id.");
  }

  return client;
}

/**
 * The client a user signs in as, or null when the user is no client's.
 * userId is an identity.users.id.
 *
 * @server
 */
export function findClientByUserId(userId: string): Client | null {
  if (!ID.test(String(userId ?? ""))) {
    return null;
  }

  const found = db.query<{ id: string }>`
    select id
    from workClients.clients
    where userId = ${userId}
  `.first();

  if (!found) {
    return null;
  }

  return findClient(found.id);
}

/* A client's values as they are stored: text trimmed, and empty text null. */
function cleanClient(input: NewClient): NewClient {
  return {
    id: input.id || undefined,
    name: String(input.name ?? "").trim(),
    billingEmail: textOrNull(input.billingEmail),
    addressLine1: textOrNull(input.addressLine1),
    addressLine2: textOrNull(input.addressLine2),
    city: textOrNull(input.city),
    region: textOrNull(input.region),
    postalCode: textOrNull(input.postalCode),
    country: textOrNull(input.country),
    defaultRateCents: input.defaultRateCents,
    paymentTermsDays: input.paymentTermsDays ?? undefined,
    userId: input.userId === undefined ? undefined : input.userId || null,
  };
}

/* The id of another client that has the name, whatever its capitals. */
function nameTaken(name: string, id: string | undefined): boolean {
  const taken = db.query<{ id: string }>`
    select id
    from workClients.clients
    where lower(name) = lower(${name})
  `.first();

  return taken !== undefined && taken.id !== id;
}

function userTaken(userId: string, id: string | undefined): boolean {
  const taken = db.query<{ id: string }>`
    select id
    from workClients.clients
    where userId = ${userId}
  `.first();

  return taken !== undefined && taken.id !== id;
}

/* Throws one ValidationError with a message for each value that is wrong. */
function checkClient(client: NewClient): void {
  validate(client, (client, errors) => {
    if (client.id !== undefined && !ID.test(client.id)) {
      errors.add("id", "No client has that id.");
    }

    if (client.name === "") {
      errors.add("name", "Enter the client's name.");
    }

    if (!errors.has("name") && nameTaken(client.name, client.id)) {
      errors.add("name", "Another client has this name.");
    }

    if (client.billingEmail && !EMAIL.test(client.billingEmail)) {
      errors.add("billingEmail", "Enter an email address, such as billing@example.com.");
    }

    if (!Number.isInteger(client.defaultRateCents) || client.defaultRateCents < 0) {
      errors.add("defaultRateCents", "Enter an hourly rate of 0 or more, such as 150.");
    }

    const days = client.paymentTermsDays;

    if (days !== undefined && (!Number.isInteger(days) || days < 0 || days > 365)) {
      errors.add("paymentTermsDays", "Enter the days a client has to pay, from 0 to 365.");
    }

    if (client.userId && !ID.test(client.userId)) {
      errors.add("userId", "userId must be the user's id, a UUID.");
    }

    if (client.userId && !errors.has("userId") && userTaken(client.userId, client.id)) {
      errors.add("userId", "Another client signs in as this user.");
    }
  });
}

/**
 * Adds a client, or with an id, changes the client that has it. Text is
 * trimmed and empty text is stored as null. paymentTermsDays and userId
 * left out keep what the client has. Throws a ValidationError that names
 * each field that is wrong: a missing name, a name another client has, an
 * email with no @, a rate that is not a whole number of cents from 0, terms
 * outside 0 to 365 days. Calls the app's onSaved hook in the same database
 * transaction and returns the client.
 *
 * @rpc
 */
export function saveClient(input: NewClient): Client {
  authorize(WorkClientsAction.Manage);

  const client = cleanClient(input);

  checkClient(client);

  const terms = client.paymentTermsDays ?? null;
  const keepsUser = client.userId === undefined;
  const userId = client.userId ?? null;

  return db.tx(() => {
    if (client.id) {
      const changed = db.query<{ id: string }>`
        update workClients.clients
        set
          name = ${client.name},
          billingEmail = ${client.billingEmail},
          addressLine1 = ${client.addressLine1},
          addressLine2 = ${client.addressLine2},
          city = ${client.city},
          region = ${client.region},
          postalCode = ${client.postalCode},
          country = ${client.country},
          defaultRateCents = ${client.defaultRateCents},
          paymentTermsDays = coalesce(${terms}::int, paymentTermsDays),
          userId = case when ${keepsUser}::boolean then userId else ${userId}::uuid end
        where id = ${client.id}
        returning id
      `.first();

      if (!changed) {
        throw new NotFoundError("No client has that id.");
      }

      return reportSaved(findClient(changed.id));
    }

    const added = db.query<{ id: string }>`
      insert into workClients.clients (
        name,
        billingEmail,
        addressLine1,
        addressLine2,
        city,
        region,
        postalCode,
        country,
        defaultRateCents,
        paymentTermsDays,
        userId
      ) values (
        ${client.name},
        ${client.billingEmail},
        ${client.addressLine1},
        ${client.addressLine2},
        ${client.city},
        ${client.region},
        ${client.postalCode},
        ${client.country},
        ${client.defaultRateCents},
        coalesce(${terms}::int, 30),
        ${userId}::uuid
      )
      returning id
    `.firstOrThrow();

    return reportSaved(findClient(added.id));
  });
}

/* Sets the status of a client and reports it to the onSaved hook. */
function setStatus(id: string, status: ClientStatus): Client {
  findClient(id);

  return db.tx(() => {
    db.query`
      update workClients.clients
      set status = ${status}::workClients.clientStatus
      where id = ${id}
    `;

    return reportSaved(findClient(id));
  });
}

/**
 * Archives a client: it keeps its rows and its page, and clientOptions()
 * leaves it out. Calls the app's onSaved hook and returns the client.
 *
 * @rpc
 */
export function archiveClient(id: string): Client {
  authorize(WorkClientsAction.Manage);

  return setStatus(id, ClientStatus.Archived);
}

/**
 * Makes an archived client active again. Calls the app's onSaved hook and
 * returns the client.
 *
 * @rpc
 */
export function restoreClient(id: string): Client {
  authorize(WorkClientsAction.Manage);

  return setStatus(id, ClientStatus.Active);
}

/**
 * The contacts of a client: the primary contact first, then by name.
 *
 * @server
 */
export function listContacts(clientId: string): Contact[] {
  if (!ID.test(String(clientId ?? ""))) {
    return [];
  }

  return db.query<Contact>`
    select
      id,
      createdAt,
      updatedAt,
      clientId,
      name,
      title,
      email,
      phone,
      isPrimary
    from workClients.contacts
    where clientId = ${clientId}
    order by
      isPrimary desc,
      lower(name),
      id
  `.all();
}

function findContact(id: string): Contact {
  const contact = db.query<Contact>`
    select
      id,
      createdAt,
      updatedAt,
      clientId,
      name,
      title,
      email,
      phone,
      isPrimary
    from workClients.contacts
    where id = ${id}
  `.first();

  if (!contact) {
    throw new NotFoundError("No contact has that id.");
  }

  return contact;
}

/* A contact's values as they are stored: text trimmed, and empty text null. */
function cleanContact(input: NewContact): NewContact {
  return {
    id: input.id || undefined,
    clientId: String(input.clientId ?? ""),
    name: String(input.name ?? "").trim(),
    title: textOrNull(input.title),
    email: textOrNull(input.email),
    phone: textOrNull(input.phone),
    isPrimary: input.isPrimary ?? undefined,
  };
}

function checkContact(contact: NewContact): void {
  validate(contact, (contact, errors) => {
    if (contact.id !== undefined && !ID.test(contact.id)) {
      errors.add("id", "No contact has that id.");
    }

    if (contact.name === "") {
      errors.add("name", "Enter the contact's name.");
    }

    if (contact.email && !EMAIL.test(contact.email)) {
      errors.add("email", "Enter an email address, such as ana@example.com.");
    }
  });
}

/**
 * Adds a contact to a client, or with an id, changes the contact that has
 * it. Text is trimmed and empty text is stored as null. Making a contact
 * primary makes the client's other primary contact not primary, in the
 * same database transaction. isPrimary left out keeps what the contact
 * has, and a new contact is not primary. Throws a ValidationError for a
 * missing name or an email with no @, and a NotFoundError when no client
 * has clientId or the contact belongs to another client.
 *
 * @rpc
 */
export function saveContact(input: NewContact): Contact {
  authorize(WorkClientsAction.Manage);

  const contact = cleanContact(input);

  checkContact(contact);
  findClient(contact.clientId);

  const primary = contact.isPrimary ?? null;

  return db.tx(() => {
    if (contact.isPrimary) {
      db.query`
        update workClients.contacts
        set isPrimary = false
        where
          clientId = ${contact.clientId}
          and isPrimary
          and id is distinct from ${contact.id ?? null}::uuid
      `;
    }

    if (contact.id) {
      const changed = db.query<{ id: string }>`
        update workClients.contacts
        set
          name = ${contact.name},
          title = ${contact.title},
          email = ${contact.email},
          phone = ${contact.phone},
          isPrimary = coalesce(${primary}::boolean, isPrimary)
        where
          id = ${contact.id}
          and clientId = ${contact.clientId}
        returning id
      `.first();

      if (!changed) {
        throw new NotFoundError("This client has no contact with that id.");
      }

      return findContact(changed.id);
    }

    const added = db.query<{ id: string }>`
      insert into workClients.contacts (
        clientId,
        name,
        title,
        email,
        phone,
        isPrimary
      ) values (
        ${contact.clientId},
        ${contact.name},
        ${contact.title},
        ${contact.email},
        ${contact.phone},
        coalesce(${primary}::boolean, false)
      )
      returning id
    `.firstOrThrow();

    return findContact(added.id);
  });
}

/**
 * Deletes a contact. Throws a NotFoundError when no contact has the id.
 *
 * @rpc
 */
export function deleteContact(id: string): void {
  authorize(WorkClientsAction.Manage);

  if (!ID.test(String(id ?? ""))) {
    throw new NotFoundError("No contact has that id.");
  }

  const deleted = db.query<{ id: string }>`
    delete from workClients.contacts
    where id = ${id}
    returning id
  `.first();

  if (!deleted) {
    throw new NotFoundError("No contact has that id.");
  }
}

/**
 * The hourly rate of a client in whole cents, billed when a task and its
 * project name none. Throws a NotFoundError when no client has the id.
 *
 * @server
 */
export function clientRateCents(clientId: string): number {
  return findClient(clientId).defaultRateCents;
}

/**
 * The active clients by name, each with its id, name and hourly rate, for
 * a select in another package's form.
 *
 * @server
 */
export function clientOptions(): ClientOption[] {
  return db.query<ClientOption>`
    select
      id,
      name,
      defaultRateCents::float8 as defaultRateCents
    from workClients.clients
    where status = ${ClientStatus.Active}::workClients.clientStatus
    order by
      lower(name),
      id
  `.all();
}

/**
 * A client as a person who may not see rates is given it: the default rate
 * is 0, and the pages do not draw it.
 */
export function clientWithoutRate(client: Client): Client {
  return { ...client, defaultRateCents: 0 };
}

/**
 * Whether the app passed an amounts hook. Without one no client has
 * amounts, and the pages show a dash in place of each.
 *
 * @server
 */
export function hasAmounts(): boolean {
  return workClientsHooks().amounts !== undefined;
}

/* The rows of the amounts hook that are for one of the clients, in the
   order of the clients. */
function amountsAmong(rows: ClientAmounts[], clients: Client[]): ClientAmounts[] {
  const found: ClientAmounts[] = [];

  for (const client of clients) {
    const row = findAmounts(rows, client.id);

    if (row) {
      found.push(row);
    }
  }

  return found;
}

/** What the clients page shows of the app's amounts hook. */
export interface ListedAmounts {
  /** The hook's row for each client on the page that has one. */
  amounts: ClientAmounts[];

  /**
   * The sum of the hook's rows for every client the status and the search
   * match, on every page. Null when the hook returned a row for none of them.
   */
  totals: ClientAmounts | null;
}

/**
 * The amounts of the clients on one page of the list, and the totals of
 * every client the status and the search match. The amounts hook is asked
 * once, for every client.
 *
 * @server
 */
export function listedAmounts(clients: Client[], filter: ClientSearch): ListedAmounts {
  const rows = readAmounts();
  const ids = rows.map((row) => row.clientId).filter((id) => ID.test(id));

  if (ids.length === 0) {
    return { amounts: [], totals: null };
  }

  const status = filter.status ?? null;
  const query = searchText(filter.query);

  const matched = db.query<{ id: string }>`
    select id
    from workClients.clients
    where
      id in (
        select value::uuid
        from json_array_elements_text(${JSON.stringify(ids)}::json)
      )
      and (
        ${status}::text is null
        or status = ${status}::workClients.clientStatus
      )
      and position(lower(${query}) in lower(name)) > 0
  `.all();

  const counted = rows.filter((row) => matched.some((client) => client.id === row.clientId));

  return {
    amounts: amountsAmong(rows, clients),
    totals: counted.length > 0 ? totalAmounts(counted) : null,
  };
}

/**
 * What one client owes and has unbilled, from the app's amounts hook called
 * with the client's id. Null when the hook returns no row for the client or
 * there is no hook.
 *
 * @server
 */
export function amountsForClient(clientId: string): ClientAmounts | null {
  return findAmounts(readAmounts(clientId), clientId);
}

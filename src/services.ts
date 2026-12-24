import { NotFoundError, Sql, db, sql, validate } from "@elements/app";
import { isEmailAddress } from "./address";
import {
  allowed,
  authorize,
  readAmounts,
  readCurrentUserId,
  reportSaved,
  workClientsHooks,
} from "./configure";
import {
  CLIENT_LIFECYCLES,
  Client,
  ClientAmounts,
  ClientFilter,
  ClientLifecycle,
  ClientOption,
  ClientStatus,
  Contact,
  ContactRow,
  NewClient,
  NewContact,
  OWNER_ME,
  OWNER_NONE,
  ProposedClient,
  WorkClientsAction,
  findAmounts,
  parseLifecycle,
  totalAmounts,
} from "./models";

/* The shape of a row id, as the database writes one: lower case, with
   nothing around it. Any other value names no row, and is refused here so
   it never reaches the database as a malformed id. */
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Whether a value is the text of a row id. */
export function isId(value: unknown): value is string {
  return typeof value === "string" && ID.test(value);
}

/*
 * The id a caller sent to a function a browser reaches. A value that is not
 * the text of a row id throws the NotFoundError with the sentence, before
 * the authorize hook is asked. The value is not converted: an array, a
 * number, an object and a text with spaces or capitals are refused, so the
 * id the hook is asked about and the id written are this one value.
 */
function sentId(value: unknown, sentence: string): string {
  if (!isId(value)) {
    throw new NotFoundError(sentence);
  }

  return value;
}

/* Whether a caller left an id out: nothing, null or empty text. */
function leftOut(value: unknown): value is undefined | null | "" {
  return value === undefined || value === null || value === "";
}

/** The ids of a list that have the shape of a row id, each once. */
export function idsAmong(ids: string[]): string[] {
  return [...new Set((ids ?? []).filter(isId))];
}

/* Trimmed text, or null when it is left out or empty. */
function textOrNull(value: string | null | undefined): string | null {
  const text = String(value ?? "").trim();

  if (text === "") {
    return null;
  }

  return text;
}

/* The columns of a client, read from workClients.clients as c. */
function clientColumns(): Sql {
  return sql`
    c.id,
    c.createdAt,
    c.updatedAt,
    c.name,
    c.billingEmail,
    c.addressLine1,
    c.addressLine2,
    c.city,
    c.region,
    c.postalCode,
    c.country,
    c.defaultRateCents::float8 as defaultRateCents,
    c.paymentTermsDays,
    c.status,
    c.userId,
    c.lifecycle,
    c.ownerUserId,
    c.note
  `;
}

/** Which clients a list holds. */
export interface ClientSearch {
  /** Only the clients with this status. Every status when left out. */
  status?: ClientStatus;

  /** Only the clients with this lifecycle. */
  lifecycle?: ClientLifecycle;

  /** Only the clients whose name holds this text, whatever its capitals. */
  query?: string;

  /** Only the clients this user owns. */
  ownerUserId?: string;

  /** Only the clients nobody owns. */
  unowned?: boolean;
}

/** One page of clients, and how many clients the search matches. */
export interface ClientPage {
  clients: Client[];
  total: number;
}

/* The text a search looks for: trimmed, and empty when left out. */
function searchText(query: string | undefined): string {
  return String(query ?? "").trim();
}

/**
 * The where clause of the clients a search matches, read as c. An owner
 * that is not an id matches no client.
 *
 * @server
 */
export function clientsMatching(filter: ClientSearch): Sql {
  const status = filter.status ?? null;
  const lifecycle = filter.lifecycle ?? null;
  const query = searchText(filter.query);
  const hasOwner = filter.ownerUserId !== undefined;
  const owner = isId(filter.ownerUserId) ? filter.ownerUserId : null;

  return sql`
    where
      (
        ${status}::text is null
        or c.status = ${status}
      )
      and (
        ${lifecycle}::text is null
        or c.lifecycle = ${lifecycle}
      )
      and position(lower(${query}) in lower(c.name)) > 0
      and (
        not ${hasOwner}::boolean
        or c.ownerUserId = ${owner}::uuid
      )
      and (
        not ${filter.unowned === true}::boolean
        or c.ownerUserId is null
      )
  `;
}

/**
 * Every client, by name. With a status, only the clients that have it.
 *
 * @server
 */
export function listClients(filter?: { status?: ClientStatus }): Client[] {
  return db.query<Client>`
    select ${clientColumns()}
    from workClients.clients c
    ${clientsMatching({ status: filter?.status })}
    order by
      lower(c.name),
      c.id
  `.all();
}

/**
 * One page of the clients a search matches, by name, and the count of every
 * client it matches. limit is the most clients on a page and offset is how
 * many clients come before the page.
 *
 * @server
 */
export function listClientsPage(filter: ClientSearch, limit: number, offset: number): ClientPage {
  const counted = db.query<{ count: number }>`
    select count(*)::int as count
    from workClients.clients c
    ${clientsMatching(filter)}
  `.firstOrThrow();

  const clients = db.query<Client>`
    select ${clientColumns()}
    from workClients.clients c
    ${clientsMatching(filter)}
    order by
      lower(c.name),
      c.id
    limit ${limit}
    offset ${offset}
  `.all();

  return { clients, total: counted.count };
}

/** What a page of the package asks a list for, as its address holds it. */
export interface ListRequest {
  /** The filter of the clients page. The contacts page has none. */
  filter?: ClientFilter;

  /** The text of the search. */
  query?: string;

  /** A user's id, "me" for the current user, "none" for no owner, or "" for every client. */
  owner?: string;
}

/* The part of a search an owner value names. "me" asks the currentUserId
   hook, and matches no client when it answers nobody. */
function ownerSearch(owner: string | undefined): ClientSearch {
  if (owner === OWNER_NONE) {
    return { unowned: true };
  }

  if (owner === OWNER_ME) {
    return { ownerUserId: readCurrentUserId() ?? "" };
  }

  if (owner) {
    return { ownerUserId: owner };
  }

  return {};
}

/* The status and the lifecycle a filter of the clients page names. */
function filterSearch(filter: ClientFilter | undefined): ClientSearch {
  if (filter === undefined || filter === ClientFilter.All) {
    return {};
  }

  if (filter === ClientFilter.Archived) {
    return { status: ClientStatus.Archived };
  }

  if (filter === ClientFilter.Active) {
    return { status: ClientStatus.Active };
  }

  return { status: ClientStatus.Active, lifecycle: parseLifecycle(filter) ?? undefined };
}

/**
 * The search a page's request names: its filter as a status and a
 * lifecycle, its text, and its owner with "me" as the current user.
 *
 * @server
 */
export function clientSearchOf(request: ListRequest): ClientSearch {
  return {
    ...filterSearch(request.filter),
    ...ownerSearch(request.owner),
    query: searchText(request.query),
  };
}

/**
 * The client with an id. Throws a NotFoundError when no client has it.
 *
 * @server
 */
export function findClient(id: string): Client {
  if (!isId(id)) {
    throw new NotFoundError("No client has that id.");
  }

  const client = db.query<Client>`
    select ${clientColumns()}
    from workClients.clients c
    where c.id = ${id}
  `.first();

  if (!client) {
    throw new NotFoundError("No client has that id.");
  }

  return client;
}

/**
 * The stored client with an id, for the authorize hook, or null when no
 * client has the id. A function asks the hook about this row, read from
 * the database, and never about the values the browser sent.
 *
 * @server
 */
export function storedClient(id: unknown): Client | null {
  if (!isId(id)) {
    return null;
  }

  const client = db.query<Client>`
    select ${clientColumns()}
    from workClients.clients c
    where c.id = ${id}
  `.first();

  return client ?? null;
}

/**
 * The stored client of the contact with an id, for the authorize hook, or
 * null when no contact has the id.
 *
 * @server
 */
export function storedClientOfContact(contactId: unknown): Client | null {
  if (!isId(contactId)) {
    return null;
  }

  const client = db.query<Client>`
    select ${clientColumns()}
    from workClients.contacts p
    join workClients.clients c on c.id = p.clientId
    where p.id = ${contactId}
  `.first();

  return client ?? null;
}

/* The clients with the ids, in no order. */
function clientsWithIds(ids: string[]): Client[] {
  if (ids.length === 0) {
    return [];
  }

  return db.query<Client>`
    select ${clientColumns()}
    from workClients.clients c
    where c.id = any(${ids}::uuid[])
  `.all();
}

/**
 * The client a user signs in as, or null when the user is no client's.
 * userId is an identity.users.id.
 *
 * @server
 */
export function findClientByUserId(userId: string): Client | null {
  if (!isId(userId)) {
    return null;
  }

  const client = db.query<Client>`
    select ${clientColumns()}
    from workClients.clients c
    where c.userId = ${userId}
  `.first();

  return client ?? null;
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
    defaultRateCents: input.defaultRateCents ?? undefined,
    paymentTermsDays: input.paymentTermsDays ?? undefined,
    lifecycle: input.lifecycle ?? undefined,
    ownerUserId: input.ownerUserId === undefined ? undefined : input.ownerUserId || null,
    note: input.note === undefined ? undefined : textOrNull(input.note),
  };
}

/* Whether another client has the name, whatever its capitals. */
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
    if (client.id !== undefined && !isId(client.id)) {
      errors.add("id", "No client has that id.");
    }

    if (client.name === "") {
      errors.add("name", "Enter a name.");
    }

    if (!errors.has("name") && nameTaken(client.name, client.id)) {
      errors.add("name", "This name is already in the list.");
    }

    if (client.billingEmail && !isEmailAddress(client.billingEmail)) {
      errors.add("billingEmail", "Enter an email address, such as billing@example.com.");
    }

    const rate = client.defaultRateCents;

    if (rate !== undefined && (!Number.isInteger(rate) || rate < 0)) {
      errors.add("defaultRateCents", "Enter an hourly rate of 0 or more, such as 150.");
    }

    const days = client.paymentTermsDays;

    if (days !== undefined && (!Number.isInteger(days) || days < 0 || days > 365)) {
      errors.add("paymentTermsDays", "Enter the days a client has to pay, from 0 to 365.");
    }

    if (client.lifecycle !== undefined && !CLIENT_LIFECYCLES.includes(client.lifecycle)) {
      errors.add("lifecycle", "lifecycle must be lead, prospect, customer or former.");
    }

    if (client.ownerUserId && !isId(client.ownerUserId)) {
      errors.add("ownerUserId", "ownerUserId must be the user's id, a UUID.");
    }
  });
}

/**
 * Writes a client as saveClient does, without asking the authorize hook:
 * the checks, the row and the onSaved hook in one database transaction.
 * With `at`, a client it adds has that moment as its createdAt. sample()
 * and createLead() call it, and no app does.
 *
 * @server
 */
export function storeClient(input: NewClient, at: Date | null = null): Client {
  const client = cleanClient(input);

  checkClient(client);

  const rate = client.defaultRateCents ?? null;
  const terms = client.paymentTermsDays ?? null;
  const lifecycle = client.lifecycle ?? null;
  const keepsOwner = client.ownerUserId === undefined;
  const ownerUserId = client.ownerUserId ?? null;
  const keepsNote = client.note === undefined;
  const note = client.note ?? null;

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
          defaultRateCents = coalesce(${rate}::bigint, defaultRateCents),
          paymentTermsDays = coalesce(${terms}::int, paymentTermsDays),
          lifecycle = coalesce(${lifecycle}::text, lifecycle),
          ownerUserId = case when ${keepsOwner}::boolean then ownerUserId else ${ownerUserId}::uuid end,
          note = case when ${keepsNote}::boolean then note else ${note}::text end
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
        createdAt,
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
        lifecycle,
        ownerUserId,
        note
      ) values (
        coalesce(${at}::timestamptz, now()),
        ${client.name},
        ${client.billingEmail},
        ${client.addressLine1},
        ${client.addressLine2},
        ${client.city},
        ${client.region},
        ${client.postalCode},
        ${client.country},
        coalesce(${rate}::bigint, 0),
        coalesce(${terms}::int, 30),
        coalesce(${lifecycle}::text, 'customer'),
        ${ownerUserId}::uuid,
        ${note}::text
      )
      returning id
    `.firstOrThrow();

    return reportSaved(findClient(added.id));
  });
}

/**
 * Adds a client, or with an id, changes the client that has it. Text is
 * trimmed and empty text is stored as null. defaultRateCents,
 * paymentTermsDays, userId, lifecycle, ownerUserId and note left out keep
 * what the client has. Throws a ValidationError that names each field that
 * is wrong: a missing name, a name another client has, an email with no @,
 * a rate that is not a whole number of cents from 0, terms outside 0 to 365
 * days. Calls the app's onSaved hook in the same database transaction and
 * returns the client.
 *
 * @rpc
 */
export function saveClient(input: NewClient): Client {
  // The id and the owner are read once, here, and a value that is not an
  // id is refused before the hook is asked. Every line below uses these
  // two values and never the ones the browser sent.
  const id = leftOut(input?.id) ? undefined : sentId(input?.id, "No client has that id.");
  const owner = sentOwner(input?.ownerUserId);
  const sent: NewClient = { ...input, id, ownerUserId: owner };
  const stored = id === undefined ? null : storedClient(id);

  // A change is asked about the stored client. A new client is asked about
  // as it would be stored, so the hook sees the owner the person gives it.
  // An id no client has is asked about with no client.
  const about = stored ?? (id === undefined ? proposedClient(sent) : null);

  authorize(WorkClientsAction.Manage, about);

  // A change that gives the client to another owner is asked about a
  // second time, as the client with the owner it would have.
  if (stored !== null && owner !== undefined && owner !== stored.ownerUserId) {
    authorize(WorkClientsAction.Manage, { ...stored, ownerUserId: owner });
  }

  // A person who may not see rates does not set the rate or the terms: the
  // client keeps what it has, and a new client gets a rate of 0 and 30 days.
  const billing = allowed(WorkClientsAction.ReadAmounts, about);

  // Only the fields named here are taken from the browser. The user a
  // client signs in as is not one of them: linkUser() sets it on the server.
  const saved = storeClient({
    id: sent.id,
    name: sent.name,
    billingEmail: sent.billingEmail,
    addressLine1: sent.addressLine1,
    addressLine2: sent.addressLine2,
    city: sent.city,
    region: sent.region,
    postalCode: sent.postalCode,
    country: sent.country,
    defaultRateCents: billing ? sent.defaultRateCents : undefined,
    paymentTermsDays: billing ? sent.paymentTermsDays : undefined,
    lifecycle: sent.lifecycle,
    ownerUserId: sent.ownerUserId,
    note: sent.note,
  });

  return billing ? saved : clientWithoutRate(saved);
}

/* The owner saveClient was sent: undefined when it is left out, so the
   client keeps its owner, null for nobody, or a user's id. Any other value
   throws the ValidationError of the field before the hook is asked. */
function sentOwner(value: unknown): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (leftOut(value)) {
    return null;
  }

  validate({ ownerUserId: value }, (sent, errors) => {
    if (!isId(sent.ownerUserId)) {
      errors.add("ownerUserId", "ownerUserId must be the user's id, a UUID.");
    }
  });

  return value as string;
}

/* The client an input with no id would add, for the authorize hook: the
   values storeClient() would write, with no id and no dates. An owner that
   is not an id is nobody and a lifecycle that is not one is the customer
   lifecycle of a new client: the checks of storeClient() refuse both after
   the hook has answered. */
function proposedClient(input: NewClient): ProposedClient {
  const client = cleanClient(input ?? ({} as NewClient));
  const rate = client.defaultRateCents;
  const days = client.paymentTermsDays;

  return {
    id: null,
    createdAt: null,
    updatedAt: null,
    name: client.name,
    billingEmail: client.billingEmail ?? null,
    addressLine1: client.addressLine1 ?? null,
    addressLine2: client.addressLine2 ?? null,
    city: client.city ?? null,
    region: client.region ?? null,
    postalCode: client.postalCode ?? null,
    country: client.country ?? null,
    defaultRateCents: typeof rate === "number" ? rate : 0,
    paymentTermsDays: typeof days === "number" ? days : 30,
    status: ClientStatus.Active,
    userId: null,
    lifecycle: parseLifecycle(client.lifecycle) ?? ClientLifecycle.Customer,
    ownerUserId: isId(client.ownerUserId) ? client.ownerUserId : null,
    note: client.note ?? null,
  };
}

/* A client as an @rpc function returns it to the browser: with its rate
   for a person the authorize hook allows ReadAmounts, and with a rate of 0
   for every other person, as the pages give it. */
function clientReply(client: Client): Client {
  return allowed(WorkClientsAction.ReadAmounts, client) ? client : clientWithoutRate(client);
}

/**
 * Sets the user a client signs in as, by the id of the app's user, or with
 * null removes it. Only server code calls it, such as the app's code that
 * invites a client's person: no function a browser calls takes a userId.
 * Throws a ValidationError for an id that is not a UUID and for a user
 * another client signs in as, and a NotFoundError for an unknown client.
 * Calls the app's onSaved hook in the same database transaction and returns
 * the client. It does not ask the authorize hook.
 *
 * @server
 */
export function linkUser(clientId: string, userId: string | null): Client {
  findClient(clientId);

  const linked = { userId: userId || null };

  validate(linked, (linked, errors) => {
    if (linked.userId !== null && !isId(linked.userId)) {
      errors.add("userId", "userId must be the user's id, a UUID.");
    } else if (linked.userId !== null && userTaken(linked.userId, clientId)) {
      errors.add("userId", "Another client signs in as this user.");
    }
  });

  return db.tx(() => {
    db.query`
      update workClients.clients
      set userId = ${linked.userId}::uuid
      where id = ${clientId}
    `;

    return reportSaved(findClient(clientId));
  });
}

/**
 * Sets the status of a client and reports it to the onSaved hook, without
 * asking the authorize hook. archiveClient, restoreClient and sample() call
 * it.
 *
 * @server
 */
export function setStatus(id: string, status: ClientStatus): Client {
  findClient(id);

  return db.tx(() => {
    db.query`
      update workClients.clients
      set status = ${status}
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
  const clientId = sentId(id, "No client has that id.");

  authorize(WorkClientsAction.Manage, storedClient(clientId));

  return clientReply(setStatus(clientId, ClientStatus.Archived));
}

/**
 * Makes an archived client active again. Calls the app's onSaved hook and
 * returns the client.
 *
 * @rpc
 */
export function restoreClient(id: string): Client {
  const clientId = sentId(id, "No client has that id.");

  authorize(WorkClientsAction.Manage, storedClient(clientId));

  return clientReply(setStatus(clientId, ClientStatus.Active));
}

/* Writes a lifecycle to a client that has another one. Returns the client,
   reported to the onSaved hook when the row changed. Two calls at once for
   one client change the row once, and the hook is called once. */
function writeLifecycle(id: string, lifecycle: ClientLifecycle): Client {
  findClient(id);

  return db.tx(() => {
    const changed = db.query<{ id: string }>`
      update workClients.clients
      set lifecycle = ${lifecycle}
      where
        id = ${id}
        and lifecycle <> ${lifecycle}
      returning id
    `.first();

    if (!changed) {
      return findClient(id);
    }

    return reportSaved(findClient(id));
  });
}

/**
 * Sets a client's lifecycle: lead, prospect, customer or former. Calls the
 * app's onSaved hook when the lifecycle changed and returns the client.
 *
 * @rpc
 */
export function setLifecycle(id: string, lifecycle: ClientLifecycle): Client {
  const clientId = sentId(id, "No client has that id.");

  authorize(WorkClientsAction.Manage, storedClient(clientId));

  if (parseLifecycle(lifecycle) === null) {
    throw new NotFoundError("No lifecycle has that name.");
  }

  return clientReply(writeLifecycle(clientId, lifecycle));
}

/**
 * Makes a client a customer, as an app does when a deal with it is won or
 * its first invoice is paid. A client that is a customer already is left
 * as it is and the onSaved hook is not called. It does not ask the
 * authorize hook, so an app's hook can call it for any person's action.
 *
 * @server
 */
export function markCustomer(id: string): Client {
  return writeLifecycle(id, ClientLifecycle.Customer);
}

/**
 * Sets the person at the business who looks after a client, by the id of
 * the app's user, or null for nobody. Calls the app's onSaved hook and
 * returns the client.
 *
 * @rpc
 */
export function setOwner(id: string, ownerUserId: string | null): Client {
  // Both ids are read once, here, and a value that is not an id is refused
  // before the hook is asked.
  const clientId = sentId(id, "No client has that id.");
  const owner = leftOut(ownerUserId) ? null : sentId(ownerUserId, "No user has that id.");
  const stored = storedClient(clientId);

  authorize(WorkClientsAction.Manage, stored);

  // The hook is asked a second time about the client with its new owner.
  if (stored !== null && owner !== stored.ownerUserId) {
    authorize(WorkClientsAction.Manage, { ...stored, ownerUserId: owner });
  }

  findClient(clientId);

  const saved = db.tx(() => {
    db.query`
      update workClients.clients
      set ownerUserId = ${owner}::uuid
      where id = ${clientId}
    `;

    return reportSaved(findClient(clientId));
  });

  return clientReply(saved);
}

/* The columns of a contact, read from workClients.contacts as p. */
function contactColumns(): Sql {
  return sql`
    p.id,
    p.createdAt,
    p.updatedAt,
    p.clientId,
    p.name,
    p.title,
    p.email,
    p.phone,
    p.isPrimary
  `;
}

/**
 * The contacts of a client: the primary contact first, then by name.
 *
 * @server
 */
export function listContacts(clientId: string): Contact[] {
  if (!isId(clientId)) {
    return [];
  }

  return db.query<Contact>`
    select ${contactColumns()}
    from workClients.contacts p
    where p.clientId = ${clientId}
    order by
      p.isPrimary desc,
      lower(p.name),
      p.id
  `.all();
}

/**
 * The contact with an id. Throws a NotFoundError when no contact has it.
 *
 * @server
 */
export function findContact(id: string): Contact {
  if (!isId(id)) {
    throw new NotFoundError("No contact has that id.");
  }

  const contact = db.query<Contact>`
    select ${contactColumns()}
    from workClients.contacts p
    where p.id = ${id}
  `.first();

  if (!contact) {
    throw new NotFoundError("No contact has that id.");
  }

  return contact;
}

/** Which contacts a list holds. */
export interface ContactSearch {
  /**
   * Only the contacts whose name, title, email or client's name holds this
   * text, whatever its capitals.
   */
  query?: string;

  /** Only the contacts of clients this user owns. */
  ownerUserId?: string;

  /** Only the contacts of clients nobody owns. */
  unowned?: boolean;
}

/** One page of contacts, and how many contacts the search matches. */
export interface ContactPage {
  contacts: ContactRow[];
  total: number;
}

/**
 * The where clause of the contacts a search matches, read as p with their
 * clients as c. Contacts of archived clients are left out.
 *
 * @server
 */
export function contactsMatching(filter: ContactSearch): Sql {
  const query = searchText(filter.query);
  const hasOwner = filter.ownerUserId !== undefined;
  const owner = isId(filter.ownerUserId) ? filter.ownerUserId : null;

  return sql`
    where
      c.status = ${ClientStatus.Active}
      and position(
        lower(${query})
        in lower(p.name || ' ' || coalesce(p.title, '') || ' ' || coalesce(p.email, '') || ' ' || c.name)
      ) > 0
      and (
        not ${hasOwner}::boolean
        or c.ownerUserId = ${owner}::uuid
      )
      and (
        not ${filter.unowned === true}::boolean
        or c.ownerUserId is null
      )
  `;
}

/**
 * One page of the contacts of every client that is not archived, by name,
 * each with its client's name, lifecycle and owner, and the count of every
 * contact the search matches.
 *
 * @server
 */
export function listContactsPage(filter: ContactSearch, limit: number, offset: number): ContactPage {
  const counted = db.query<{ count: number }>`
    select count(*)::int as count
    from workClients.contacts p
    join workClients.clients c on c.id = p.clientId
    ${contactsMatching(filter)}
  `.firstOrThrow();

  const contacts = db.query<ContactRow>`
    select
      ${contactColumns()},
      c.name as clientName,
      c.status as clientStatus,
      c.lifecycle as clientLifecycle,
      c.ownerUserId
    from workClients.contacts p
    join workClients.clients c on c.id = p.clientId
    ${contactsMatching(filter)}
    order by
      lower(p.name),
      p.id
    limit ${limit}
    offset ${offset}
  `.all();

  return { contacts, total: counted.count };
}

/**
 * The search of contacts a page's request names: its text, and its owner
 * with "me" as the current user.
 *
 * @server
 */
export function contactSearchOf(request: ListRequest): ContactSearch {
  const owner = ownerSearch(request.owner);

  return { query: searchText(request.query), ownerUserId: owner.ownerUserId, unowned: owner.unowned };
}

/* A contact's values as they are stored: text trimmed, and empty text null. */
function cleanContact(input: NewContact): NewContact {
  return {
    id: input.id || undefined,
    clientId: input.clientId,
    name: String(input.name ?? "").trim(),
    title: textOrNull(input.title),
    email: textOrNull(input.email),
    phone: textOrNull(input.phone),
    isPrimary: input.isPrimary ?? undefined,
  };
}

function checkContact(contact: NewContact): void {
  validate(contact, (contact, errors) => {
    if (contact.id !== undefined && !isId(contact.id)) {
      errors.add("id", "No contact has that id.");
    }

    if (contact.name === "") {
      errors.add("name", "Enter a name.");
    }

    if (contact.email && !isEmailAddress(contact.email)) {
      errors.add("email", "Enter an email address, such as ana@example.com.");
    }
  });
}

/**
 * Writes a contact as saveContact does, without asking the authorize hook.
 * With `at`, a contact it adds has that moment as its createdAt. sample()
 * and createLead() call it, and no app does.
 *
 * @server
 */
export function storeContact(input: NewContact, at: Date | null = null): Contact {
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
        createdAt,
        clientId,
        name,
        title,
        email,
        phone,
        isPrimary
      ) values (
        coalesce(${at}::timestamptz, now()),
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
  // The two ids are read once, here, and a value that is not an id is
  // refused before the hook is asked. The contact is stored with these two
  // values and never with the ones the browser sent.
  const id = leftOut(input?.id) ? undefined : sentId(input?.id, "No contact has that id.");
  const clientId = sentId(input?.clientId, "No client has that id.");

  // A change is about the client the stored contact belongs to, and a new
  // contact about the stored client it is added to.
  const stored = id === undefined ? storedClient(clientId) : storedClientOfContact(id);

  authorize(WorkClientsAction.Manage, stored);

  return storeContact({ ...input, id, clientId });
}

/**
 * Deletes a contact. Throws a NotFoundError when no contact has the id.
 *
 * @rpc
 */
export function deleteContact(id: string): void {
  const contactId = sentId(id, "No contact has that id.");

  authorize(WorkClientsAction.Manage, storedClientOfContact(contactId));

  const deleted = db.query<{ id: string }>`
    delete from workClients.contacts
    where id = ${contactId}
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
    where status = ${ClientStatus.Active}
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

/**
 * Whether the app passed a users hook. Without one no page shows an owner.
 *
 * @server
 */
export function hasOwners(): boolean {
  return workClientsHooks().users !== undefined;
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
   * The sum of the hook's rows for every client the search matches, on
   * every page. Null when the hook returned a row for none of them.
   */
  totals: ClientAmounts | null;
}

/**
 * The amounts of the clients on one page of the list, and the totals of
 * every client the search matches. The amounts hook is asked once, for
 * every client.
 *
 * @server
 */
export function listedAmounts(clients: Client[], filter: ClientSearch): ListedAmounts {
  const rows = readAmounts();
  const ids = idsAmong(rows.map((row) => row.clientId));

  if (ids.length === 0) {
    return { amounts: [], totals: null };
  }

  const matched = db.query<{ id: string }>`
    select c.id
    from workClients.clients c
    ${clientsMatching(filter)}
      and c.id = any(${ids}::uuid[])
  `.all();

  const among = new Set(matched.map((client) => client.id));
  const counted = rows.filter((row) => among.has(row.clientId));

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

/**
 * The name of the primary contact of each client that has one, by the
 * client's id.
 *
 * @server
 */
export function primaryContactNames(clientIds: string[]): Record<string, string> {
  const ids = idsAmong(clientIds);
  const names: Record<string, string> = {};

  if (ids.length === 0) {
    return names;
  }

  const rows = db.query<{ clientId: string; name: string }>`
    select
      clientId,
      name
    from workClients.contacts
    where
      clientId = any(${ids}::uuid[])
      and isPrimary
  `.all();

  for (const row of rows) {
    names[row.clientId] = row.name;
  }

  return names;
}

/**
 * Reports each client with an id to the onSaved hook, as an import does for
 * the clients it added. The caller is inside a db.tx().
 *
 * @server
 */
export function reportAdded(ids: string[]): void {
  if (workClientsHooks().onSaved === undefined) {
    return;
  }

  for (const client of clientsWithIds(ids)) {
    reportSaved(client);
  }
}

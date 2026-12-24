import { Sql, db, sql } from "@elements/app";
import { ClientStatus, ClientSummary, ContactSummary } from "./models";
import { idsAmong, isId } from "./services";

/*
 * What other packages read of clients and contacts: the names a card shows
 * for a set of ids, in one query whatever the count, and the matches of a
 * text a person typed in a picker. An app passes these to another package's
 * hooks. None asks the authorize hook: the package that calls the hook has
 * authorized its own page.
 */

/** The most matches a search returns when it is given no limit. */
export const SEARCH_LIMIT = 20;

function summaryColumns(): Sql {
  return sql`
    c.id,
    c.name,
    c.city,
    c.region,
    c.status,
    c.lifecycle,
    c.ownerUserId
  `;
}

function contactSummaryColumns(): Sql {
  return sql`
    p.id,
    p.name,
    p.title,
    p.email,
    p.phone,
    p.clientId,
    c.name as clientName
  `;
}

/* The most rows a search returns: the limit asked for, from 1 to 100. */
function limitOf(limit: number | undefined): number {
  const asked = Math.trunc(Number(limit ?? SEARCH_LIMIT));

  return Number.isFinite(asked) ? Math.min(Math.max(asked, 1), 100) : SEARCH_LIMIT;
}

/**
 * The clients with the given ids, archived ones included, in one query. An
 * id no client has, and a text that is not an id, has no row.
 *
 * @server
 */
export function clientsByIds(ids: string[]): ClientSummary[] {
  const wanted = idsAmong(ids);

  if (wanted.length === 0) {
    return [];
  }

  return db.query<ClientSummary>`
    select ${summaryColumns()}
    from workClients.clients c
    where c.id = any(${wanted}::uuid[])
    order by
      lower(c.name),
      c.id
  `.all();
}

/**
 * The contacts with the given ids, each with its client's id and name, in
 * one query.
 *
 * @server
 */
export function contactsByIds(ids: string[]): ContactSummary[] {
  const wanted = idsAmong(ids);

  if (wanted.length === 0) {
    return [];
  }

  return db.query<ContactSummary>`
    select ${contactSummaryColumns()}
    from workClients.contacts p
    join workClients.clients c on c.id = p.clientId
    where p.id = any(${wanted}::uuid[])
    order by
      lower(p.name),
      p.id
  `.all();
}

/**
 * The clients that are not archived whose name holds a text, whatever its
 * capitals: the names that start with it first, then by name. With an empty
 * text, the first clients by name. No more than `limit`, 20 when left out.
 *
 * @server
 */
export function searchClients(text: string, limit?: number): ClientSummary[] {
  const query = String(text ?? "").trim();

  return db.query<ClientSummary>`
    select ${summaryColumns()}
    from workClients.clients c
    where
      c.status = ${ClientStatus.Active}::workClients.clientStatus
      and position(lower(${query}) in lower(c.name)) > 0
    order by
      position(lower(${query}) in lower(c.name)) <> 1,
      lower(c.name),
      c.id
    limit ${limitOf(limit)}
  `.all();
}

/** What narrows a search of contacts. */
export interface ContactSearchOptions {
  /** Only the contacts of this client, as a form does once a client is chosen. */
  clientId?: string | null;

  /** The most contacts returned. 20 when left out. */
  limit?: number;
}

/**
 * The contacts of clients that are not archived whose name or email holds a
 * text, whatever its capitals: the names that start with it first, then by
 * name.
 *
 * @server
 */
export function searchContacts(text: string, options: ContactSearchOptions = {}): ContactSummary[] {
  const query = String(text ?? "").trim();
  const clientId = isId(options.clientId) ? options.clientId : null;

  return db.query<ContactSummary>`
    select ${contactSummaryColumns()}
    from workClients.contacts p
    join workClients.clients c on c.id = p.clientId
    where
      c.status = ${ClientStatus.Active}::workClients.clientStatus
      and position(lower(${query}) in lower(p.name || ' ' || coalesce(p.email, ''))) > 0
      and (
        ${clientId}::uuid is null
        or p.clientId = ${clientId}::uuid
      )
    order by
      position(lower(${query}) in lower(p.name)) <> 1,
      lower(p.name),
      p.id
    limit ${limitOf(options.limit)}
  `.all();
}

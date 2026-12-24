import { Sql, db, sql } from "@elements/app";
import { authorize, readOwners } from "./configure";
import { ClientStatus, Owner, WorkClientsAction } from "./models";
import {
  ListRequest,
  clientSearchOf,
  clientsMatching,
  contactSearchOf,
  contactsMatching,
} from "./services";

/* A text as one field of a CSV file: in quotes, a quote in it doubled, and
   empty for null. A text that, after its leading spaces, starts with =, +,
   -, @, a tab or a carriage return gets a ' in front, so a spreadsheet
   shows it and does not run it as a formula. */
function csvText(text: Sql): Sql {
  return sql`
    '"' || replace(
      case
        when left(ltrim(coalesce(${text}, ''), ' '), 1) = any(array['=', '+', '-', '@', chr(9), chr(13)])
          then '''' || ${text}
        else coalesce(${text}, '')
      end,
      '"',
      '""'
    ) || '"'
  `;
}

/* The owners as a JSON object of names by id, which a query joins to. */
function ownersJson(owners: Owner[]): string {
  const names: Record<string, string> = {};

  for (const owner of owners) {
    names[owner.id] = owner.name;
  }

  return JSON.stringify(names);
}

/* The end of a line of a CSV file. */
const LINE_END = sql`chr(13) || chr(10)`;

/** The heading line of the clients file. */
export const CLIENTS_CSV_HEADER =
  "Name,Status,Archived,Owner,Billing email,Address line 1,Address line 2,City,State or region," +
  "Postal code,Country,Primary contact,Primary contact email,Note,Added";

/** The heading line of the contacts file. */
export const CONTACTS_CSV_HEADER = "Name,Title,Email,Phone,Primary,Company,Status,Owner,Added";

/**
 * Every client a request of the clients page lists, over every page, as the
 * text of a CSV file by name: a heading line, then one line for each client
 * with its lifecycle, its owner's name, its billing email and address, its
 * primary contact, its note and the day it was added. The database writes
 * the lines, so no client is read into the app. importFile() reads the file
 * back.
 *
 * @rpc
 */
export function exportClients(request: ListRequest): string {
  authorize(WorkClientsAction.Export);

  const search = clientSearchOf(request);
  const owners = ownersJson(readOwners());

  const file = db.query<{ lines: string }>`
    select
      coalesce(string_agg(
        array_to_string(array[
          ${csvText(sql`c.name`)},
          ${csvText(sql`initcap(c.lifecycle)`)},
          ${csvText(sql`case when c.status = ${ClientStatus.Archived} then 'Yes' end`)},
          ${csvText(sql`o.value`)},
          ${csvText(sql`c.billingEmail`)},
          ${csvText(sql`c.addressLine1`)},
          ${csvText(sql`c.addressLine2`)},
          ${csvText(sql`c.city`)},
          ${csvText(sql`c.region`)},
          ${csvText(sql`c.postalCode`)},
          ${csvText(sql`c.country`)},
          ${csvText(sql`p.name`)},
          ${csvText(sql`p.email`)},
          ${csvText(sql`c.note`)},
          to_char(c.createdAt, 'YYYY-MM-DD')
        ], ','),
        ${LINE_END}
        order by
          lower(c.name),
          c.id
      ) || ${LINE_END}, '') as lines
    from workClients.clients c
    left join workClients.contacts p on
      p.clientId = c.id
      and p.isPrimary
    left join json_each_text(${owners}::json) o on o.key = c.ownerUserId::text
    ${clientsMatching(search)}
  `.firstOrThrow();

  return `${CLIENTS_CSV_HEADER}\r\n${file.lines}`;
}

/**
 * Every contact a request of the contacts page lists, over every page, as
 * the text of a CSV file by name, each with its client's name, lifecycle
 * and owner.
 *
 * @rpc
 */
export function exportContacts(request: ListRequest): string {
  authorize(WorkClientsAction.Export);

  const search = contactSearchOf(request);
  const owners = ownersJson(readOwners());

  const file = db.query<{ lines: string }>`
    select
      coalesce(string_agg(
        array_to_string(array[
          ${csvText(sql`p.name`)},
          ${csvText(sql`p.title`)},
          ${csvText(sql`p.email`)},
          ${csvText(sql`p.phone`)},
          ${csvText(sql`case when p.isPrimary then 'Yes' end`)},
          ${csvText(sql`c.name`)},
          ${csvText(sql`initcap(c.lifecycle)`)},
          ${csvText(sql`o.value`)},
          to_char(p.createdAt, 'YYYY-MM-DD')
        ], ','),
        ${LINE_END}
        order by
          lower(p.name),
          p.id
      ) || ${LINE_END}, '') as lines
    from workClients.contacts p
    join workClients.clients c on c.id = p.clientId
    left join json_each_text(${owners}::json) o on o.key = c.ownerUserId::text
    ${contactsMatching(search)}
  `.firstOrThrow();

  return `${CONTACTS_CSV_HEADER}\r\n${file.lines}`;
}

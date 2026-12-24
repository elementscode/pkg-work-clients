import { db, validate } from "@elements/app";
import { authorize, reportLead } from "./configure";
import { Client, ClientLifecycle, Contact, LeadMatch, NewLead, WorkClientsAction } from "./models";
import { isEmailAddress } from "./address";
import { findClient, findContact, storeClient, storeContact } from "./services";

/* The longest text createLead() takes for each field. A public form is
   open to anyone, so no field is stored without a limit. */
const NAME_LENGTH = 200;

const NOTE_LENGTH = 5000;

/* A lead's values as they are stored: text trimmed, and no company or note as null. */
function cleanLead(input: NewLead): Required<NewLead> {
  return {
    company: String(input?.company ?? "").trim() || null,
    name: String(input?.name ?? "").trim(),
    email: String(input?.email ?? "").trim(),
    note: String(input?.note ?? "").trim() || null,
  };
}

function checkLead(lead: Required<NewLead>): void {
  validate(lead, (lead, errors) => {
    if (lead.name === "") {
      errors.add("name", "Enter your name.");
    } else if (lead.name.length > NAME_LENGTH) {
      errors.add("name", `Enter a name of ${NAME_LENGTH} characters or fewer.`);
    }

    if (!isEmailAddress(lead.email)) {
      errors.add("email", "Enter an email address, such as ana@example.com.");
    }

    if (lead.company !== null && lead.company.length > NAME_LENGTH) {
      errors.add("company", `Enter a company name of ${NAME_LENGTH} characters or fewer.`);
    }

    if (lead.note !== null && lead.note.length > NOTE_LENGTH) {
      errors.add("note", `Enter a note of ${NOTE_LENGTH} characters or fewer.`);
    }
  });
}

/* Makes the transaction the only one that adds a lead with this key until
   it ends, so two forms sent at once with one email or one company name
   each find the other's client and take a name of their own. */
function lockLead(key: string): void {
  db.query`
    select pg_advisory_xact_lock(hashtext(${`workClients.lead ${key.toLowerCase()}`}))
  `;
}

/* The oldest contact with an email, whatever its capitals, with its client,
   or null when no contact has it. One contact is read however many have
   the email. */
function contactByEmail(email: string): { contact: Contact; client: Client } | null {
  const found = db.query<{ id: string }>`
    select id
    from workClients.contacts
    where lower(email) = lower(${email})
    order by
      createdAt,
      id
    limit 1
  `.first();

  if (!found) {
    return null;
  }

  const contact = findContact(found.id);

  return { contact, client: findClient(contact.clientId) };
}

/* The client with a name, whatever its capitals. */
function clientByName(name: string): Client | null {
  const found = db.query<{ id: string }>`
    select id
    from workClients.clients
    where lower(name) = lower(${name})
  `.first();

  return found ? findClient(found.id) : null;
}

/* A name no client has, for a lead that matches a stored client or
   contact: the name with the person's email after it, and then a number
   one above the highest number a client with that name has. No two clients
   have one name, and the lead is its own client. It runs one query however
   many clients have the name. */
function freeName(name: string, email: string): string {
  const named = `${name} (${email})`;

  const taken = db.query<{ plain: boolean; highest: number | null }>`
    select
      coalesce(bool_or(lower(name) = lower(${named})), false) as plain,
      max(
        case
          when lower(name) <> lower(${named}) then substr(lower(name), length(lower(${named})) + 2)::int
        end
      ) as highest
    from workClients.clients
    where
      lower(name) = lower(${named})
      or (
        left(lower(name), length(lower(${named})) + 1) = lower(${named}) || ' '
        and substr(lower(name), length(lower(${named})) + 2) ~ '^[0-9]{1,9}$'
      )
  `.firstOrThrow();

  if (!taken.plain && taken.highest === null) {
    return named;
  }

  return `${named} ${Math.max(taken.highest ?? 1, 1) + 1}`;
}

/**
 * Adds a lead, as an app's public form does: a client with the lead
 * lifecycle and the note, and the person as its contact. A lead with no
 * company is named for the person. It returns nothing, so the app that
 * calls it for a visitor has nothing to tell the visitor about a stored
 * client or contact, and the onLead hook is given what was done.
 *
 * Every lead is a new client with its own contact, so a visitor writes to
 * no client and no contact the business has, whatever its lifecycle. When
 * a stored client has the company's name, or a stored contact has the
 * email, the lead is named with the person's email after the company's
 * name, and the hook's `match` holds the stored client and contact, so the
 * business can see that the two may be one.
 *
 * It asks the authorize hook for CreateLead and for nothing else, so an
 * app can allow that one action for a visitor who is not signed in. It
 * throws a ValidationError that names each field that is wrong: a missing
 * name, text that is not one email address, and a name over 200 or a note
 * over 5,000 characters. The onSaved hook is called for a client it adds
 * and the onLead hook for every call, in the same database transaction. It
 * keeps no count of calls: an app that needs a limit on how often a visitor
 * sends the form sets it in the route that calls this.
 *
 * @server
 */
export function createLead(input: NewLead): void {
  authorize(WorkClientsAction.CreateLead);

  const lead = cleanLead(input);

  checkLead(lead);

  const company = lead.company ?? lead.name;

  db.tx(() => {
    lockLead(lead.email);

    const known = contactByEmail(lead.email);

    lockLead(company);

    const named = clientByName(company);

    const match: LeadMatch | null =
      known !== null ? { client: known.client, contact: known.contact } :
      named !== null ? { client: named, contact: null } :
      null;

    const client = storeClient({
      name: match === null ? company : freeName(company, lead.email),
      lifecycle: ClientLifecycle.Lead,
      note: lead.note,
    });

    const contact = storeContact({ clientId: client.id, name: lead.name, email: lead.email, isPrimary: true });

    return reportLead({ client, contact, created: true, note: lead.note, match });
  });
}

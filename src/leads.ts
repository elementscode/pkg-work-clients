import { db, validate } from "@elements/app";
import { authorize, reportLead } from "./configure";
import { ClientLifecycle, Contact, Lead, NewLead, WorkClientsAction } from "./models";
import { findClient, findContact, isEmail, storeClient, storeContact } from "./services";

/* The longest text createLead() takes for each field. A public form is
   open to anyone, so no field is stored without a limit. */
const NAME_LENGTH = 200;

const EMAIL_LENGTH = 320;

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

    if (!isEmail(lead.email) || lead.email.length > EMAIL_LENGTH) {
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
   it ends, so two forms sent at once with one email add one contact. */
function lockLead(key: string): void {
  db.query`
    select pg_advisory_xact_lock(hashtext(${`workClients.lead ${key.toLowerCase()}`}))
  `;
}

/* The oldest contact with an email, whatever its capitals. */
function contactByEmail(email: string): Contact | null {
  const found = db.query<{ id: string }>`
    select id
    from workClients.contacts
    where lower(email) = lower(${email})
    order by
      createdAt,
      id
    limit 1
  `.first();

  return found ? findContact(found.id) : null;
}

/* The id of the client with a name, whatever its capitals. */
function clientIdByName(name: string): string | null {
  const found = db.query<{ id: string }>`
    select id
    from workClients.clients
    where lower(name) = lower(${name})
  `.first();

  return found?.id ?? null;
}

function hasPrimary(clientId: string): boolean {
  const found = db.query<{ id: string }>`
    select id
    from workClients.contacts
    where
      clientId = ${clientId}
      and isPrimary
  `.first();

  return found !== undefined;
}

/**
 * Adds a lead, as an app's public form does: a client with the lead
 * lifecycle and the note, and the person as its contact. Leads are found by
 * email: when a contact already has the email, whatever its capitals,
 * nothing is added and that contact and its client are returned with
 * `created` false. When a client already has the company's name the person
 * is added to it, and that client keeps its lifecycle and its note. A lead
 * with no company is named for the person.
 *
 * It asks the authorize hook for CreateLead and for nothing else, so an
 * app can allow that one action for a visitor who is not signed in. It
 * throws a ValidationError that names each field that is wrong: a missing
 * name, an email with no @, and a name over 200, an email over 320 or a
 * note over 5,000 characters. The onSaved hook is called for a client it
 * adds and the onLead hook for every call, in the same database
 * transaction. It keeps no count of calls: an app that needs a limit on how
 * often a visitor sends the form sets it in the route that calls this.
 *
 * @server
 */
export function createLead(input: NewLead): Lead {
  authorize(WorkClientsAction.CreateLead);

  const lead = cleanLead(input);

  checkLead(lead);

  const company = lead.company ?? lead.name;

  return db.tx(() => {
    lockLead(lead.email);

    const known = contactByEmail(lead.email);

    if (known) {
      return reportLead({
        client: findClient(known.clientId),
        contact: known,
        created: false,
        note: lead.note,
      });
    }

    lockLead(company);

    const clientId =
      clientIdByName(company) ??
      storeClient({ name: company, lifecycle: ClientLifecycle.Lead, note: lead.note }).id;

    const contact = storeContact({
      clientId,
      name: lead.name,
      email: lead.email,
      isPrimary: !hasPrimary(clientId),
    });

    return reportLead({ client: findClient(clientId), contact, created: true, note: lead.note });
  });
}

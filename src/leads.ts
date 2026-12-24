import { db, validate } from "@elements/app";
import { authorize, reportLead } from "./configure";
import { Client, ClientLifecycle, ClientStatus, Contact, Lead, LeadMatch, NewLead, WorkClientsAction } from "./models";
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

    if (lead.email.length > EMAIL_LENGTH || !isEmail(lead.email)) {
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

/* Whether a public lead may join a stored client: only an active client
   whose lifecycle is lead. A prospect, a customer, a former client and an
   archived client are records of the business, and a visitor changes none. */
function isOpenLead(client: Client): boolean {
  return client.lifecycle === ClientLifecycle.Lead && client.status === ClientStatus.Active;
}

/* The contacts with an email, whatever its capitals, each with its client,
   the oldest first. */
function contactsByEmail(email: string): { contact: Contact; client: Client }[] {
  const found = db.query<{ id: string }>`
    select id
    from workClients.contacts
    where lower(email) = lower(${email})
    order by
      createdAt,
      id
  `.all();

  return found.map((row) => {
    const contact = findContact(row.id);

    return { contact, client: findClient(contact.clientId) };
  });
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

/* A name no client has, for a lead whose own name a stored client has: the
   name with the person's email after it, and then a number. No two clients
   have one name, and the lead is its own client. */
function freeName(name: string, email: string): string {
  const named = `${name} (${email})`;

  let free = named;

  for (let count = 2; clientByName(free) !== null; count++) {
    free = `${named} ${count}`;
  }

  return free;
}

/**
 * Adds a lead, as an app's public form does: a client with the lead
 * lifecycle and the note, and the person as its contact. A lead with no
 * company is named for the person. It returns nothing, so the app that
 * calls it for a visitor has nothing to tell the visitor about a stored
 * client or contact, and the onLead hook is given what was done.
 *
 * A visitor changes no client of the business. A lead joins a stored client
 * only when that client is active and its lifecycle is lead:
 *
 * - A contact of such a client has the email already: nothing is added, and
 *   the hook is given that contact and its client with `created` false.
 * - Such a client has the company's name: the person is added to it as a
 *   contact that is not the primary one.
 * - Any other stored client has the company's name, or a contact with the
 *   email: the lead is a new client of its own, named with the person's
 *   email after the company's name, and the hook's `match` holds the stored
 *   client and contact, so the business can see that the two may be one.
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

    const known = contactsByEmail(lead.email);
    const again = known.find((each) => isOpenLead(each.client));

    if (again) {
      return reportLead({ client: again.client, contact: again.contact, created: false, note: lead.note, match: null });
    }

    lockLead(company);

    const named = clientByName(company);

    if (named !== null && isOpenLead(named) && known.length === 0) {
      const contact = storeContact({ clientId: named.id, name: lead.name, email: lead.email, isPrimary: false });

      return reportLead({ client: named, contact, created: true, note: lead.note, match: null });
    }

    const match: LeadMatch | null =
      known.length > 0 ? { client: known[0].client, contact: known[0].contact } :
      named !== null ? { client: named, contact: null } :
      null;

    const client = storeClient({
      name: named === null ? company : freeName(company, lead.email),
      lifecycle: ClientLifecycle.Lead,
      note: lead.note,
    });

    const contact = storeContact({ clientId: client.id, name: lead.name, email: lead.email, isPrimary: true });

    return reportLead({ client, contact, created: true, note: lead.note, match });
  });
}

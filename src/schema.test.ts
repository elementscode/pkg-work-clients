import { test, assert, equal, throws, db } from "@elements/app";
import { configure } from "./configure";
import { CLIENT_STATUSES, ClientStatus } from "./models";
import { archiveClient, findClient, listClients, listContacts, restoreClient, saveClient } from "./services";

/*
 * Test files run at the same time, each in its own database transaction,
 * and a client's name and user are unique. Two files that add the same
 * names in different orders each wait for the other, and Postgres stops one
 * with "deadlock detected". So the names and the user id in this file are
 * in no other test file.
 */
const USER_ID = "33333333-3333-4333-8333-333333333333";

const NO_ID = "00000000-0000-4000-8000-000000000000";

/** The columns of workClients.clients a person fills in, as the database takes them. */
interface ClientColumns {
  name: string | null;
  billingEmail: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  defaultRateCents: number | null;
  userId: string | null;
}

const CLIENT: ClientColumns = {
  name: "Juniper Print",
  billingEmail: null,
  addressLine1: null,
  addressLine2: null,
  city: null,
  region: null,
  postalCode: null,
  country: null,
  defaultRateCents: 15000,
  userId: null,
};

/** The columns of workClients.contacts a person fills in. */
interface ContactColumns {
  clientId: string;
  name: string | null;
  title: string | null;
  email: string | null;
  phone: string | null;
  isPrimary: boolean;
}

/* Writes a client row with no check but the database's, and returns its id. */
function insertClient(columns: Partial<ClientColumns> = {}): string {
  const row = { ...CLIENT, ...columns };

  return db.query<{ id: string }>`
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
      userId
    ) values (
      ${row.name},
      ${row.billingEmail},
      ${row.addressLine1},
      ${row.addressLine2},
      ${row.city},
      ${row.region},
      ${row.postalCode},
      ${row.country},
      ${row.defaultRateCents},
      ${row.userId}::uuid
    )
    returning id
  `.firstOrThrow().id;
}

/* Writes a contact row with no check but the database's, and returns its id. */
function insertContact(clientId: string, columns: Partial<ContactColumns> = {}): string {
  const row: ContactColumns = {
    clientId,
    name: "Ana Ruiz",
    title: null,
    email: null,
    phone: null,
    isPrimary: false,
    ...columns,
  };

  return db.query<{ id: string }>`
    insert into workClients.contacts (
      clientId,
      name,
      title,
      email,
      phone,
      isPrimary
    ) values (
      ${row.clientId},
      ${row.name},
      ${row.title},
      ${row.email},
      ${row.phone},
      ${row.isPrimary}
    )
    returning id
  `.firstOrThrow().id;
}

function setTerms(id: string, days: number): void {
  db.query`
    update workClients.clients
    set paymentTermsDays = ${days}
    where id = ${id}
  `;
}

test("schema", () => {
  test("each status of a client is stored and read back as its enum member", () => {
    configure({}, { authorize: () => true });

    const client = saveClient({ name: "Juniper Print", defaultRateCents: 15000 });

    equal(client.status, ClientStatus.Active);
    equal(archiveClient(client.id).status, ClientStatus.Archived);
    equal(findClient(client.id).status, ClientStatus.Archived);
    equal(listClients({ status: ClientStatus.Archived }).map((each) => each.id), [client.id]);
    equal(restoreClient(client.id).status, ClientStatus.Active);
    equal(Object.values(ClientStatus), CLIENT_STATUSES);
  });

  test("a status outside the enum is refused by the database", () => {
    const id = insertClient();

    const err = throws(() => db.query`
      update workClients.clients
      set status = 'paused'
      where id = ${id}
    `);

    assert(err.message.includes("client_status"), `got ${err}`);
  });

  test("a new client row is active with 30 days to pay", () => {
    const client = findClient(insertClient());

    equal(client.status, ClientStatus.Active);
    equal(client.paymentTermsDays, 30);
    equal(client.userId, null);
  });

  test("a client needs a name, and a name is used once whatever its capitals", () => {
    throws(() => insertClient({ name: "" }));
    throws(() => insertClient({ name: null }));

    insertClient({ name: "Juniper Print" });

    throws(() => insertClient({ name: "JUNIPER print" }));
    insertClient({ name: "Juniper Prints" });
  });

  test("text a client does not have is null, and an empty string is refused in every column", () => {
    throws(() => insertClient({ billingEmail: "" }));
    throws(() => insertClient({ addressLine1: "" }));
    throws(() => insertClient({ addressLine2: "" }));
    throws(() => insertClient({ city: "" }));
    throws(() => insertClient({ region: "" }));
    throws(() => insertClient({ postalCode: "" }));
    throws(() => insertClient({ country: "" }));

    equal(listClients(), []);
  });

  test("a rate is required and is never negative", () => {
    throws(() => insertClient({ defaultRateCents: null }));
    throws(() => insertClient({ defaultRateCents: -1 }));

    equal(findClient(insertClient({ defaultRateCents: 0 })).defaultRateCents, 0);
  });

  test("a rate above what an integer holds is stored whole", () => {
    equal(findClient(insertClient({ defaultRateCents: 5000000000 })).defaultRateCents, 5000000000);
  });

  test("payment terms are from 0 to 365 days", () => {
    const id = insertClient();

    throws(() => setTerms(id, -1));
    throws(() => setTerms(id, 366));

    setTerms(id, 0);
    equal(findClient(id).paymentTermsDays, 0);

    setTerms(id, 365);
    equal(findClient(id).paymentTermsDays, 365);
  });

  test("a user signs in as one client at most, and any number of clients have no user", () => {
    insertClient({ name: "Juniper Print", userId: USER_ID });
    insertClient({ name: "Maple Dental" });
    insertClient({ name: "Oak Legal" });

    throws(() => insertClient({ name: "Pine Works", userId: USER_ID }));
  });

  test("a change to a client or a contact sets its updatedAt, whatever the statement says", () => {
    const clientId = insertClient();
    const contactId = insertContact(clientId);

    const client = db.query<{ touched: boolean }>`
      update workClients.clients
      set updatedAt = '2000-01-01'
      where id = ${clientId}
      returning updatedAt > '2026-01-01' as touched
    `.firstOrThrow();

    const contact = db.query<{ touched: boolean }>`
      update workClients.contacts
      set updatedAt = '2000-01-01'
      where id = ${contactId}
      returning updatedAt > '2026-01-01' as touched
    `.firstOrThrow();

    equal(client.touched, true);
    equal(contact.touched, true);
  });

  test("a contact belongs to a client that exists", () => {
    throws(() => insertContact(NO_ID));
  });

  test("deleting a client deletes its contacts", () => {
    const clientId = insertClient();

    insertContact(clientId);
    equal(listContacts(clientId).length, 1);

    db.query`
      delete from workClients.clients
      where id = ${clientId}
    `;

    equal(listContacts(clientId), []);
  });

  test("a contact needs a name, and an empty string is refused in every text column", () => {
    const clientId = insertClient();

    throws(() => insertContact(clientId, { name: "" }));
    throws(() => insertContact(clientId, { name: null }));
    throws(() => insertContact(clientId, { title: "" }));
    throws(() => insertContact(clientId, { email: "" }));
    throws(() => insertContact(clientId, { phone: "" }));

    equal(listContacts(clientId), []);
  });

  test("a client has one primary contact at most, and each client has its own", () => {
    const first = insertClient({ name: "Juniper Print" });
    const second = insertClient({ name: "Maple Dental" });

    insertContact(first, { name: "Ana Ruiz", isPrimary: true });
    insertContact(first, { name: "Ben Okafor" });
    insertContact(first, { name: "Cy Tran" });
    insertContact(second, { name: "Dee Park", isPrimary: true });

    throws(() => insertContact(first, { name: "Eli Stone", isPrimary: true }));

    equal(listContacts(first).map((contact) => contact.isPrimary), [true, false, false]);
  });
});

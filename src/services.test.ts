import { NotFoundError, ValidationError, test, assert, equal, throws, db } from "@elements/app";
import { configure } from "./test-user";
import { Client, ClientStatus, NewClient } from "./models";
import {
  archiveClient,
  clientOptions,
  clientRateCents,
  deleteContact,
  findClient,
  findClientByUserId,
  linkUser,
  listClients,
  listContacts,
  restoreClient,
  saveClient,
  saveContact,
} from "./services";

/* The client names and user ids in this file are in no other test file:
   see the note at the top of schema.test.ts. */
const USER_ID = "11111111-1111-4111-8111-111111111111";

const OTHER_USER_ID = "22222222-2222-4222-8222-222222222222";

const NO_ID = "00000000-0000-4000-8000-000000000000";

const NORTHWIND: NewClient = {
  name: "Northwind Studio",
  billingEmail: "billing@northwind.example",
  addressLine1: "410 Alder St",
  addressLine2: "Suite 2",
  city: "Portland",
  region: "OR",
  postalCode: "97205",
  country: "United States",
  defaultRateCents: 15000,
  paymentTermsDays: 15,
};

function allow(onSaved?: (client: Client) => unknown): void {
  configure({}, { authorize: () => true, onSaved });
}

/* The messages a refused save has for one field. */
function messagesFor(call: () => unknown, field: string): string[] {
  const err = throws(call);

  assert(err instanceof ValidationError, `threw ${err}`);

  return (err as ValidationError).errors?.[field] ?? [];
}

test("services", () => {
  test("saveClient adds a client with trimmed text and returns the row", () => {
    allow();

    const client = saveClient({ ...NORTHWIND, name: "  Northwind Studio ", city: " Portland " });

    equal(client.name, "Northwind Studio");
    equal(client.city, "Portland");
    equal(client.billingEmail, "billing@northwind.example");
    equal(client.defaultRateCents, 15000);
    equal(client.paymentTermsDays, 15);
    equal(client.status, ClientStatus.Active);
    equal(client.userId, null);
    equal(findClient(client.id), client);
  });

  test("saveClient stores text left out or empty as null, and gives a new client 30 days", () => {
    allow();

    const client = saveClient({
      name: "Alder Dental",
      billingEmail: "",
      addressLine1: "   ",
      city: null,
      defaultRateCents: 0,
    });

    equal(client.billingEmail, null);
    equal(client.addressLine1, null);
    equal(client.addressLine2, null);
    equal(client.city, null);
    equal(client.region, null);
    equal(client.postalCode, null);
    equal(client.country, null);
    equal(client.paymentTermsDays, 30);
  });

  test("saveClient with an id changes that client and keeps the terms and user left out", () => {
    allow();

    const added = saveClient(NORTHWIND);

    linkUser(added.id, USER_ID);

    const changed = saveClient({
      id: added.id,
      name: "Northwind Design",
      defaultRateCents: 17500,
    });

    equal(changed.id, added.id);
    equal(changed.name, "Northwind Design");
    equal(changed.defaultRateCents, 17500);
    equal(changed.city, null);
    equal(changed.paymentTermsDays, 15);
    equal(changed.userId, USER_ID);
    equal(listClients().length, 1);

  });

  test("saveClient takes no userId from the browser: the user a client signs in as stays as it is", () => {
    allow();

    const added = saveClient({ ...NORTHWIND, userId: USER_ID } as NewClient);

    equal(added.userId, null, "a new client is given no user");
    linkUser(added.id, USER_ID);

    const rebound = saveClient({ ...NORTHWIND, id: added.id, userId: OTHER_USER_ID } as NewClient);
    const unbound = saveClient({ ...NORTHWIND, id: added.id, userId: null } as NewClient);

    equal(rebound.userId, USER_ID);
    equal(unbound.userId, USER_ID);
    equal(findClientByUserId(USER_ID)?.id, added.id);
    equal(findClientByUserId(OTHER_USER_ID), null);
  });

  test("linkUser sets the user a client signs in as, removes it with null, and reports the client to onSaved", () => {
    const saved: (string | null)[] = [];

    allow((client) => {
      saved.push(client.userId);
    });

    const added = saveClient(NORTHWIND);

    equal(linkUser(added.id, USER_ID).userId, USER_ID);
    equal(linkUser(added.id, OTHER_USER_ID).userId, OTHER_USER_ID);
    equal(linkUser(added.id, null).userId, null);
    equal(saved, [null, USER_ID, OTHER_USER_ID, null]);
    assert(throws(() => linkUser(NO_ID, USER_ID)) instanceof NotFoundError);
  });

  test("saveClient refuses a missing name and a name another client has", () => {
    allow();

    equal(messagesFor(() => saveClient({ ...NORTHWIND, name: "  " }), "name"), ["Enter a name."]);

    const added = saveClient(NORTHWIND);

    equal(
      messagesFor(() => saveClient({ ...NORTHWIND, name: "northwind STUDIO" }), "name"),
      ["This name is already in the list."],
    );

    equal(saveClient({ ...NORTHWIND, id: added.id, name: "NORTHWIND STUDIO" }).name, "NORTHWIND STUDIO");
    equal(listClients().length, 1);
  });

  test("saveClient refuses a rate that is negative, a fraction of a cent or not a number", () => {
    allow();

    const message = ["Enter an hourly rate of 0 or more, such as 150."];

    equal(messagesFor(() => saveClient({ ...NORTHWIND, defaultRateCents: -1 }), "defaultRateCents"), message);
    equal(messagesFor(() => saveClient({ ...NORTHWIND, defaultRateCents: 0.5 }), "defaultRateCents"), message);
    equal(messagesFor(() => saveClient({ ...NORTHWIND, defaultRateCents: NaN }), "defaultRateCents"), message);
    equal(listClients(), []);
  });

  test("saveClient refuses terms outside 0 to 365 days", () => {
    allow();

    const message = ["Enter the days a client has to pay, from 0 to 365."];

    equal(messagesFor(() => saveClient({ ...NORTHWIND, paymentTermsDays: -1 }), "paymentTermsDays"), message);
    equal(messagesFor(() => saveClient({ ...NORTHWIND, paymentTermsDays: 366 }), "paymentTermsDays"), message);
    equal(messagesFor(() => saveClient({ ...NORTHWIND, paymentTermsDays: 1.5 }), "paymentTermsDays"), message);
    equal(saveClient({ ...NORTHWIND, paymentTermsDays: 0 }).paymentTermsDays, 0);
  });

  test("saveClient refuses a billing email with no @ or no dot after it", () => {
    allow();

    const message = ["Enter an email address, such as billing@example.com."];

    equal(messagesFor(() => saveClient({ ...NORTHWIND, billingEmail: "billing" }), "billingEmail"), message);
    equal(messagesFor(() => saveClient({ ...NORTHWIND, billingEmail: "a@b" }), "billingEmail"), message);
    equal(messagesFor(() => saveClient({ ...NORTHWIND, billingEmail: "a b@c.com" }), "billingEmail"), message);
  });

  test("saveClient reports every wrong field in one error", () => {
    allow();

    const err = throws(() => saveClient({ name: "", billingEmail: "x", defaultRateCents: -5 }));

    equal(Object.keys((err as ValidationError).errors ?? {}).sort(), ["billingEmail", "defaultRateCents", "name"]);
  });

  test("linkUser refuses a user another client signs in as", () => {
    allow();

    linkUser(saveClient(NORTHWIND).id, USER_ID);

    const other = saveClient({ name: "Alder Dental", defaultRateCents: 0 });

    equal(messagesFor(() => linkUser(other.id, USER_ID), "userId"), ["Another client signs in as this user."]);
    equal(messagesFor(() => linkUser(other.id, "ana"), "userId"), ["userId must be the user's id, a UUID."]);
    equal(findClient(other.id).userId, null);
  });

  test("saveClient with an id no client has throws a not-found error", () => {
    allow();

    assert(throws(() => saveClient({ ...NORTHWIND, id: NO_ID })) instanceof NotFoundError);
  });

  test("onSaved is given the written client after an add, a change, an archive and a restore", () => {
    const seen: string[] = [];

    allow((client) => {
      seen.push(`${client.name} ${client.status}`);
    });

    const added = saveClient(NORTHWIND);

    saveClient({ ...NORTHWIND, id: added.id, name: "Northwind Design" });
    archiveClient(added.id);
    restoreClient(added.id);

    equal(seen, [
      "Northwind Studio active",
      "Northwind Design active",
      "Northwind Design archived",
      "Northwind Design active",
    ]);
  });

  test("onSaved can read the client's row, because it runs in the same transaction", () => {
    let found = "";

    allow((client) => {
      found = findClient(client.id).name;
    });

    saveClient(NORTHWIND);

    equal(found, "Northwind Studio");
  });

  test("a throw in onSaved rolls back the add, the change and the archive", () => {
    allow();

    const added = saveClient(NORTHWIND);

    allow(() => {
      throw new Error("the app refused");
    });

    equal(throws(() => saveClient({ name: "Alder Dental", defaultRateCents: 0 })).message, "the app refused");
    throws(() => saveClient({ ...NORTHWIND, id: added.id, name: "Northwind Design" }));
    throws(() => archiveClient(added.id));

    equal(listClients().map((client) => `${client.name} ${client.status}`), ["Northwind Studio active"]);
  });

  test("an async onSaved that rejects rolls back the add, the change, the archive and the restore", () => {
    allow();

    const added = saveClient(NORTHWIND);
    const archived = archiveClient(saveClient({ name: "Birch Legal", defaultRateCents: 0 }).id);

    allow(async () => {
      throw new Error("the app refused later");
    });

    equal(throws(() => saveClient({ name: "Alder Dental", defaultRateCents: 0 })).message, "the app refused later");
    equal(throws(() => saveClient({ ...NORTHWIND, id: added.id, name: "Northwind Design" })).message, "the app refused later");
    equal(throws(() => archiveClient(added.id)).message, "the app refused later");
    equal(throws(() => restoreClient(archived.id)).message, "the app refused later");

    equal(listClients().map((client) => `${client.name} ${client.status}`), [
      "Birch Legal archived",
      "Northwind Studio active",
    ]);
  });

  test("an async onSaved that resolves is waited for before the save returns", () => {
    const seen: string[] = [];

    allow(async (client) => {
      await new Promise((done) => setTimeout(done, 20));
      seen.push(client.name);
    });

    saveClient(NORTHWIND);

    equal(seen, ["Northwind Studio"]);
  });

  test("listClients is by name whatever the capitals, and takes a status", () => {
    allow();

    saveClient({ name: "birch Legal", defaultRateCents: 0 });
    saveClient({ name: "Cedar Works", defaultRateCents: 0 });

    const alder = saveClient({ name: "Alder Dental", defaultRateCents: 0 });

    archiveClient(alder.id);

    equal(listClients().map((client) => client.name), ["Alder Dental", "birch Legal", "Cedar Works"]);
    equal(listClients({}).length, 3);
    equal(listClients({ status: ClientStatus.Active }).map((client) => client.name), ["birch Legal", "Cedar Works"]);
    equal(listClients({ status: ClientStatus.Archived }).map((client) => client.name), ["Alder Dental"]);
  });

  test("findClient throws a not-found error for an id no client has and for text that is no id", () => {
    assert(throws(() => findClient(NO_ID)) instanceof NotFoundError);
    assert(throws(() => findClient("northwind")) instanceof NotFoundError);
    assert(throws(() => findClient("")) instanceof NotFoundError);
  });

  test("findClientByUserId finds the client a user signs in as, or null", () => {
    allow();

    const client = linkUser(saveClient(NORTHWIND).id, USER_ID);

    equal(findClientByUserId(USER_ID)?.id, client.id);
    equal(findClientByUserId(OTHER_USER_ID), null);
    equal(findClientByUserId("ana"), null);
  });

  test("archiveClient and restoreClient set the status and refuse an id no client has", () => {
    allow();

    const client = saveClient(NORTHWIND);

    equal(archiveClient(client.id).status, ClientStatus.Archived);
    equal(archiveClient(client.id).status, ClientStatus.Archived);
    equal(restoreClient(client.id).status, ClientStatus.Active);

    assert(throws(() => archiveClient(NO_ID)) instanceof NotFoundError);
    assert(throws(() => restoreClient(NO_ID)) instanceof NotFoundError);
  });

  test("clientRateCents is the client's hourly rate", () => {
    allow();

    equal(clientRateCents(saveClient(NORTHWIND).id), 15000);
    assert(throws(() => clientRateCents(NO_ID)) instanceof NotFoundError);
  });

  test("clientOptions is the active clients by name with their rates", () => {
    allow();

    const northwind = saveClient(NORTHWIND);
    const alder = saveClient({ name: "Alder Dental", defaultRateCents: 12000 });
    const birch = saveClient({ name: "Birch Legal", defaultRateCents: 20000 });

    archiveClient(birch.id);

    equal(clientOptions(), [
      { id: alder.id, name: "Alder Dental", defaultRateCents: 12000 },
      { id: northwind.id, name: "Northwind Studio", defaultRateCents: 15000 },
    ]);
  });

  test("saveContact adds a contact with trimmed text, null for empty text, and not primary", () => {
    allow();

    const client = saveClient(NORTHWIND);

    const contact = saveContact({
      clientId: client.id,
      name: " Ana Ruiz ",
      title: "",
      email: "ana@northwind.example",
    });

    equal(contact.clientId, client.id);
    equal(contact.name, "Ana Ruiz");
    equal(contact.title, null);
    equal(contact.email, "ana@northwind.example");
    equal(contact.phone, null);
    equal(contact.isPrimary, false);
    equal(listContacts(client.id), [contact]);
  });

  test("saveContact with an id changes that contact and keeps isPrimary when it is left out", () => {
    allow();

    const client = saveClient(NORTHWIND);
    const added = saveContact({ clientId: client.id, name: "Ana Ruiz", isPrimary: true });

    const changed = saveContact({
      id: added.id,
      clientId: client.id,
      name: "Ana Ruiz-Lee",
      phone: "503 555 0142",
    });

    equal(changed.id, added.id);
    equal(changed.name, "Ana Ruiz-Lee");
    equal(changed.phone, "503 555 0142");
    equal(changed.isPrimary, true);
    equal(saveContact({ id: added.id, clientId: client.id, name: "Ana Ruiz", isPrimary: false }).isPrimary, false);
    equal(listContacts(client.id).length, 1);
  });

  test("making a contact primary makes the client's other primary contact not primary", () => {
    allow();

    const client = saveClient(NORTHWIND);
    const other = saveClient({ name: "Alder Dental", defaultRateCents: 0 });
    const ana = saveContact({ clientId: client.id, name: "Ana Ruiz", isPrimary: true });
    const ben = saveContact({ clientId: client.id, name: "Ben Okafor", isPrimary: true });
    const dee = saveContact({ clientId: other.id, name: "Dee Park", isPrimary: true });

    equal(listContacts(client.id).map((contact) => `${contact.name} ${contact.isPrimary}`), [
      "Ben Okafor true",
      "Ana Ruiz false",
    ]);

    saveContact({ id: ana.id, clientId: client.id, name: "Ana Ruiz", isPrimary: true });

    equal(listContacts(client.id).map((contact) => `${contact.name} ${contact.isPrimary}`), [
      "Ana Ruiz true",
      "Ben Okafor false",
    ]);

    equal(ben.isPrimary, true);
    equal(listContacts(other.id).map((contact) => contact.id), [dee.id]);
    equal(listContacts(other.id)[0].isPrimary, true);
  });

  test("saveContact refuses a missing name and an email with no @", () => {
    allow();

    const client = saveClient(NORTHWIND);

    equal(
      messagesFor(() => saveContact({ clientId: client.id, name: " " }), "name"),
      ["Enter a name."],
    );

    equal(
      messagesFor(() => saveContact({ clientId: client.id, name: "Ana Ruiz", email: "ana" }), "email"),
      ["Enter an email address, such as ana@example.com."],
    );

    equal(listContacts(client.id), []);
  });

  test("saveContact refuses a client that does not exist and a contact of another client", () => {
    allow();

    const client = saveClient(NORTHWIND);
    const other = saveClient({ name: "Alder Dental", defaultRateCents: 0 });
    const ana = saveContact({ clientId: client.id, name: "Ana Ruiz", isPrimary: true });
    const dee = saveContact({ clientId: other.id, name: "Dee Park", isPrimary: true });

    assert(throws(() => saveContact({ clientId: NO_ID, name: "Ana Ruiz" })) instanceof NotFoundError);

    const err = throws(() => saveContact({ id: ana.id, clientId: other.id, name: "Ana Ruiz", isPrimary: true }));

    assert(err instanceof NotFoundError, `threw ${err}`);
    equal(listContacts(other.id).map((contact) => `${contact.id} ${contact.isPrimary}`), [`${dee.id} true`]);
    equal(listContacts(client.id).map((contact) => contact.id), [ana.id]);
  });

  test("listContacts is the primary contact first, then by name", () => {
    allow();

    const client = saveClient(NORTHWIND);

    saveContact({ clientId: client.id, name: "Cy Tran" });
    saveContact({ clientId: client.id, name: "ben Okafor" });
    saveContact({ clientId: client.id, name: "Dee Park", isPrimary: true });
    saveContact({ clientId: client.id, name: "Ana Ruiz" });

    equal(listContacts(client.id).map((contact) => contact.name), ["Dee Park", "Ana Ruiz", "ben Okafor", "Cy Tran"]);
    equal(listContacts(NO_ID), []);
    equal(listContacts("northwind"), []);
  });

  test("deleteContact deletes one contact and refuses an id no contact has", () => {
    allow();

    const client = saveClient(NORTHWIND);
    const ana = saveContact({ clientId: client.id, name: "Ana Ruiz" });
    const ben = saveContact({ clientId: client.id, name: "Ben Okafor" });

    deleteContact(ana.id);

    equal(listContacts(client.id).map((contact) => contact.id), [ben.id]);
    assert(throws(() => deleteContact(ana.id)) instanceof NotFoundError);
    assert(throws(() => deleteContact("ana")) instanceof NotFoundError);

    equal(db.query<{ n: number }>`
      select count(*)::int as n
      from workClients.contacts
    `.firstOrThrow().n, 1);
  });
});

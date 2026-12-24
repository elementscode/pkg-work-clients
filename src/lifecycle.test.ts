import { NotFoundError, ValidationError, test, assert, equal, throws, db } from "@elements/app";
import { configure } from "./configure";
import { clientsByIds, contactsByIds, searchClients, searchContacts } from "./directory";
import { exportClients, exportContacts } from "./export";
import {
  CLIENT_LIFECYCLES,
  Client,
  ClientFilter,
  ClientLifecycle,
  ClientStatus,
  OWNER_ME,
  OWNER_NONE,
} from "./models";
import {
  archiveClient,
  clientSearchOf,
  contactSearchOf,
  findClient,
  listClientsPage,
  listContactsPage,
  markCustomer,
  saveClient,
  saveContact,
  setLifecycle,
  setOwner,
} from "./services";

/* The client names and user ids in this file are in no other test file:
   see the note at the top of schema.test.ts. */
const ADA = "44444444-4444-4444-8444-444444444444";

const BEN = "55555555-5555-4555-8555-555555555555";

const NO_ID = "00000000-0000-4000-8000-000000000000";

const USERS = [
  { id: ADA, name: "Ada Whitlock" },
  { id: BEN, name: "Ben Okafor" },
];

function allow(onSaved?: (client: Client) => unknown, currentUserId: string | null = ADA): void {
  configure({}, { authorize: () => true, onSaved, users: () => USERS, currentUserId: () => currentUserId });
}

function names(clients: { name: string }[]): string[] {
  return clients.map((client) => client.name);
}

/* Five clients: one in each lifecycle, and one archived customer. */
function ground(): Record<string, Client> {
  const lead = saveClient({ name: "Lifecycle Lead Co", lifecycle: ClientLifecycle.Lead, ownerUserId: ADA });
  const prospect = saveClient({ name: "Lifecycle Prospect Co", lifecycle: ClientLifecycle.Prospect, ownerUserId: BEN });
  const customer = saveClient({ name: "Lifecycle Customer Co", ownerUserId: ADA, city: "Salem", region: "OR" });
  const former = saveClient({ name: "Lifecycle Former Co", lifecycle: ClientLifecycle.Former });
  const archived = archiveClient(saveClient({ name: "Lifecycle Archived Co", ownerUserId: BEN }).id);

  return { lead, prospect, customer, former, archived };
}

test("lifecycle", () => {
  test("each lifecycle is stored and read back as its enum member, and a new client is a customer", () => {
    allow();

    const client = saveClient({ name: "Lifecycle Probe Co" });

    equal(client.lifecycle, ClientLifecycle.Customer);
    equal(client.defaultRateCents, 0, "a client added with no rate has a rate of 0");

    for (const lifecycle of CLIENT_LIFECYCLES) {
      equal(setLifecycle(client.id, lifecycle).lifecycle, lifecycle);
      equal(findClient(client.id).lifecycle, lifecycle);
    }
  });

  test("the database refuses a lifecycle outside the list and an empty note", () => {
    allow();

    const client = saveClient({ name: "Lifecycle Probe Co" });

    throws(() => db.query`update workClients.clients set lifecycle = 'partner' where id = ${client.id}`);
    throws(() => db.query`update workClients.clients set note = '' where id = ${client.id}`);
    assert(throws(() => setLifecycle(client.id, "partner" as ClientLifecycle)) instanceof NotFoundError);
  });

  test("saveClient keeps the rate, the lifecycle, the owner and the note it is not given", () => {
    allow();

    const added = saveClient({
      name: "Lifecycle Keep Co",
      defaultRateCents: 14000,
      lifecycle: ClientLifecycle.Prospect,
      ownerUserId: BEN,
      note: "  Met at the trade show.  ",
    });

    equal(added.note, "Met at the trade show.");

    const renamed = saveClient({ id: added.id, name: "Lifecycle Kept Co" });

    equal(renamed.defaultRateCents, 14000);
    equal(renamed.lifecycle, ClientLifecycle.Prospect);
    equal(renamed.ownerUserId, BEN);
    equal(renamed.note, "Met at the trade show.");

    const cleared = saveClient({ id: added.id, name: "Lifecycle Kept Co", ownerUserId: null, note: "" });

    equal(cleared.ownerUserId, null);
    equal(cleared.note, null);

    const err = throws(() => saveClient({ id: added.id, name: "Lifecycle Kept Co", ownerUserId: "ada" }));

    assert(err instanceof ValidationError, `threw ${err}`);
  });

  test("setLifecycle, setOwner and markCustomer report the client once, and not when nothing changed", () => {
    const saved: string[] = [];

    allow((client) => {
      saved.push(`${client.lifecycle} ${client.ownerUserId ?? "nobody"}`);
    });

    const client = saveClient({ name: "Lifecycle Report Co", lifecycle: ClientLifecycle.Lead });

    setLifecycle(client.id, ClientLifecycle.Lead);
    setLifecycle(client.id, ClientLifecycle.Prospect);
    setOwner(client.id, ADA);
    equal(markCustomer(client.id).lifecycle, ClientLifecycle.Customer);
    equal(markCustomer(client.id).lifecycle, ClientLifecycle.Customer);
    setOwner(client.id, null);

    equal(saved, ["lead nobody", "prospect nobody", `prospect ${ADA}`, `customer ${ADA}`, "customer nobody"]);

    assert(throws(() => markCustomer(NO_ID)) instanceof NotFoundError, "no client has the id");
    assert(throws(() => setOwner(client.id, "ada")) instanceof NotFoundError, "an owner is a user's id");
  });

  test("markCustomer asks no authorize hook, so an app's hook can call it for anyone", () => {
    allow();

    const client = saveClient({ name: "Lifecycle Won Co", lifecycle: ClientLifecycle.Prospect });

    configure({}, { authorize: () => false });

    equal(markCustomer(client.id).lifecycle, ClientLifecycle.Customer);
  });

  test("an onSaved hook that throws undoes a change of lifecycle and of owner", () => {
    allow();

    const client = saveClient({ name: "Lifecycle Undo Co", lifecycle: ClientLifecycle.Lead });

    allow(() => {
      throw new Error("the hook failed");
    });

    throws(() => setLifecycle(client.id, ClientLifecycle.Customer));
    throws(() => markCustomer(client.id));
    throws(() => setOwner(client.id, BEN));

    const kept = findClient(client.id);

    equal(kept.lifecycle, ClientLifecycle.Lead);
    equal(kept.ownerUserId, null);
  });

  test("a list is narrowed by a lifecycle filter and by an owner, and me is the current user", () => {
    allow();
    ground();

    const page = (filter: ClientFilter, owner: string = ""): string[] => {
      return names(listClientsPage(clientSearchOf({ filter, owner, query: "lifecycle" }), 50, 0).clients);
    };

    equal(page(ClientFilter.Lead), ["Lifecycle Lead Co"]);
    equal(page(ClientFilter.Prospect), ["Lifecycle Prospect Co"]);
    equal(page(ClientFilter.Customer), ["Lifecycle Customer Co"], "an archived customer is not listed as a customer");
    equal(page(ClientFilter.Former), ["Lifecycle Former Co"]);
    equal(page(ClientFilter.Archived), ["Lifecycle Archived Co"]);
    equal(page(ClientFilter.Active).length, 4);
    equal(page(ClientFilter.All).length, 5);
    equal(page(ClientFilter.All, BEN), ["Lifecycle Archived Co", "Lifecycle Prospect Co"]);
    equal(page(ClientFilter.Active, OWNER_ME), ["Lifecycle Customer Co", "Lifecycle Lead Co"]);
    equal(page(ClientFilter.Active, OWNER_NONE), ["Lifecycle Former Co"]);
    equal(page(ClientFilter.Active, "not-an-id"), [], "an owner that is no id matches nobody");

    allow(undefined, null);

    equal(page(ClientFilter.Active, OWNER_ME), [], "with no current user, me is nobody");
  });

  test("the list of every contact is by name, is searched in four columns and leaves out archived clients", () => {
    allow();

    const made = ground();

    saveContact({ clientId: made.lead.id, name: "Zadie Lifecycle", title: "Buyer", email: "zadie@lead.example" });
    saveContact({ clientId: made.customer.id, name: "Abel Lifecycle", phone: "555-0101", isPrimary: true });
    saveContact({ clientId: made.archived.id, name: "Hidden Lifecycle" });

    const page = (query: string, owner: string = ""): string[] => {
      return names(listContactsPage(contactSearchOf({ query, owner }), 50, 0).contacts);
    };

    equal(page("lifecycle"), ["Abel Lifecycle", "Zadie Lifecycle"]);
    equal(page("BUYER"), ["Zadie Lifecycle"], "the title is searched");
    equal(page("zadie@lead"), ["Zadie Lifecycle"], "the email is searched");
    equal(page("customer co"), ["Abel Lifecycle"], "the client's name is searched");
    equal(page("lifecycle", OWNER_ME), ["Abel Lifecycle", "Zadie Lifecycle"]);
    equal(page("lifecycle", BEN), []);

    const row = listContactsPage({ query: "abel lifecycle" }, 50, 0);

    equal(row.total, 1);
    equal(row.contacts[0].clientName, "Lifecycle Customer Co");
    equal(row.contacts[0].clientLifecycle, ClientLifecycle.Customer);
    equal(row.contacts[0].ownerUserId, ADA);
    equal(listContactsPage({ query: "lifecycle" }, 1, 1).contacts.map((each) => each.name), ["Zadie Lifecycle"]);
  });

  test("names for a set of ids are read in one call, and an id that is none has no row", () => {
    allow();

    const made = ground();
    const zadie = saveContact({ clientId: made.lead.id, name: "Zadie Lifecycle", title: "Buyer" });
    const abel = saveContact({ clientId: made.customer.id, name: "Abel Lifecycle", email: "abel@customer.example" });

    const clients = clientsByIds([made.customer.id, made.archived.id, NO_ID, "nonsense", made.customer.id]);

    equal(names(clients), ["Lifecycle Archived Co", "Lifecycle Customer Co"]);
    equal(clients[0].status, ClientStatus.Archived);

    equal(clients[1], {
      id: made.customer.id,
      name: "Lifecycle Customer Co",
      city: "Salem",
      region: "OR",
      status: ClientStatus.Active,
      lifecycle: ClientLifecycle.Customer,
      ownerUserId: ADA,
    });

    equal(clientsByIds([]), []);

    equal(contactsByIds([zadie.id, abel.id, NO_ID]), [
      {
        id: abel.id,
        name: "Abel Lifecycle",
        title: null,
        email: "abel@customer.example",
        phone: null,
        clientId: made.customer.id,
        clientName: "Lifecycle Customer Co",
      },
      {
        id: zadie.id,
        name: "Zadie Lifecycle",
        title: "Buyer",
        email: null,
        phone: null,
        clientId: made.lead.id,
        clientName: "Lifecycle Lead Co",
      },
    ]);
  });

  test("a search for a picker puts names that start with the text first and leaves out archived clients", () => {
    allow();

    const made = ground();

    saveClient({ name: "Customer Lifecycle Annex" });
    saveContact({ clientId: made.lead.id, name: "Zadie Lifecycle", email: "zadie@lead.example" });
    saveContact({ clientId: made.customer.id, name: "Abel Lifecycle" });
    saveContact({ clientId: made.archived.id, name: "Hidden Lifecycle" });

    equal(names(searchClients("lifecycle c")), ["Lifecycle Customer Co"]);
    equal(names(searchClients("customer")), ["Customer Lifecycle Annex", "Lifecycle Customer Co"]);
    equal(names(searchClients("lifecycle", 2)).length, 2);
    equal(names(searchClients("lifecycle archived")), []);
    equal(names(searchContacts("lifecycle")), ["Abel Lifecycle", "Zadie Lifecycle"]);
    equal(names(searchContacts("zadie@lead")), ["Zadie Lifecycle"]);
    equal(names(searchContacts("lifecycle", { clientId: made.lead.id })), ["Zadie Lifecycle"]);
    equal(names(searchContacts("lifecycle", { limit: 1 })), ["Abel Lifecycle"]);
  });

  test("the clients export is the filtered list as CSV, with owners by name and text a spreadsheet cannot run", () => {
    allow();

    const made = ground();

    saveClient({
      id: made.customer.id,
      name: "Lifecycle Customer Co",
      billingEmail: "billing@customer.example",
      city: "Salem",
      region: "OR",
      note: '=SUM(A1) said "hello"',
    });

    saveContact({ clientId: made.customer.id, name: "Abel Lifecycle", email: "abel@customer.example", isPrimary: true });

    const lines = exportClients({ filter: ClientFilter.Customer, query: "lifecycle" }).split("\r\n");

    equal(lines.length, 3, "a heading line, one client and the end of the last line");
    assert(lines[0].startsWith("Name,Status,Archived,Owner,Billing email,"), "the heading line names each column");

    const day = lines[1].slice(lines[1].lastIndexOf(",") + 1);

    equal(
      lines[1],
      '"Lifecycle Customer Co","Customer","","Ada Whitlock","billing@customer.example","","","Salem","OR","","",' +
        `"Abel Lifecycle","abel@customer.example","'=SUM(A1) said ""hello""",${day}`,
    );

    assert(/^\d{4}-\d{2}-\d{2}$/.test(day), "the last column is the day the client was added");
    equal(exportClients({ filter: ClientFilter.All, query: "lifecycle" }).split("\r\n").length, 7);
    equal(exportClients({ filter: ClientFilter.Archived, query: "lifecycle" }).split("\r\n")[1].split(",")[2], '"Yes"');
    equal(exportClients({ query: "no such client" }), `${lines[0]}\r\n`);
  });

  test("the contacts export is the searched list as CSV, each with its client", () => {
    allow();

    const made = ground();

    saveContact({ clientId: made.lead.id, name: "Zadie Lifecycle", title: "Buyer", email: "zadie@lead.example" });
    saveContact({ clientId: made.customer.id, name: "Abel Lifecycle", phone: "555-0101", isPrimary: true });

    const lines = exportContacts({ query: "lifecycle" }).split("\r\n");

    equal(lines[0], "Name,Title,Email,Phone,Primary,Company,Status,Owner,Added");
    assert(lines[1].startsWith('"Abel Lifecycle","","","555-0101","Yes","Lifecycle Customer Co","Customer","Ada Whitlock",'));
    assert(lines[2].startsWith('"Zadie Lifecycle","Buyer","zadie@lead.example","","","Lifecycle Lead Co","Lead","Ada Whitlock",'));
    equal(exportContacts({ query: "lifecycle", owner: BEN }).split("\r\n").length, 2);
  });
});

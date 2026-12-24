import { File, ForbiddenError, Request, Response, assert, db, equal, test, throws } from "@elements/app";
import { configure } from "./configure";
import * as workClients from "./index";
import * as models from "./models";
import { ClientLifecycle } from "./models";
import clientLoad from "./pages/client";
import clientsLoad from "./pages/clients";
import contactLoad from "./pages/contact";
import contactsLoad from "./pages/contacts";
import importLoad from "./pages/import";
import { storeClient, storeContact } from "./services";

/* The client names in this file are in no other test file: see the note
   at the top of schema.test.ts. */
const REQUEST = { params: {}, query: {} } as unknown as Request;

const RESPONSE = {} as unknown as Response;

function about(id: string): Request {
  return { params: { id }, query: {} } as unknown as Request;
}

function oneRowFile(): File {
  const data = new TextEncoder().encode("Company\nSigned Out Import Co\n");

  return new File({ name: "one.csv", size: data.length, contentType: "text/csv", data, lastModified: new Date(0) });
}

const BY_HEADINGS = { fields: null, lifecycle: ClientLifecycle.Customer };

/* A hook that allows every action, which an app must never pass, and a
   `currentUserId` hook that answers nobody, as for a visitor. */
function allowEverythingSignedOut(): void {
  configure({}, { authorize: () => true, currentUserId: () => null });
}

function stored(): string {
  const row = db.query<{ clients: string; contacts: string }>`
    select
      (select coalesce(string_agg(name || ' ' || status || ' ' || lifecycle, ', ' order by name), '')
       from workClients.clients) as clients,
      (select coalesce(string_agg(name || ' ' || isPrimary::text, ', ' order by name), '')
       from workClients.contacts) as contacts
  `.first()!;

  return `${row.clients} / ${row.contacts}`;
}

type Kind = "rpc" | "public" | "server";

/*
 * Every function the package exports from its index, with its kind. An
 * "rpc" function is one a browser calls: it refuses a person who is not
 * signed in. "public" is createLead, which an app's public form calls for a
 * visitor. A "server" function has no @rpc build tag, so no browser reaches
 * it, and the app's code that calls it authorizes first. A new export fails
 * the first test until it has a row here.
 */
function exportsOf(clientId: string, contactId: string): Record<string, { kind: Kind; call?: () => unknown }> {
  return {
    saveClient: { kind: "rpc", call: () => workClients.saveClient({ name: "Signed Out New Co" }) },
    archiveClient: { kind: "rpc", call: () => workClients.archiveClient(clientId) },
    restoreClient: { kind: "rpc", call: () => workClients.restoreClient(clientId) },
    setLifecycle: { kind: "rpc", call: () => workClients.setLifecycle(clientId, ClientLifecycle.Lead) },
    setOwner: { kind: "rpc", call: () => workClients.setOwner(clientId, null) },
    saveContact: { kind: "rpc", call: () => workClients.saveContact({ clientId, name: "Signed Out Person" }) },
    deleteContact: { kind: "rpc", call: () => workClients.deleteContact(contactId) },
    exportClients: { kind: "rpc", call: () => workClients.exportClients({}) },
    exportContacts: { kind: "rpc", call: () => workClients.exportContacts({}) },
    previewImport: { kind: "rpc", call: () => workClients.previewImport(oneRowFile(), BY_HEADINGS) },
    importFile: { kind: "rpc", call: () => workClients.importFile(oneRowFile(), BY_HEADINGS) },
    createLead: { kind: "public" },
    configure: { kind: "server" },
    sample: { kind: "server" },
    clientsByIds: { kind: "server" },
    contactsByIds: { kind: "server" },
    searchClients: { kind: "server" },
    searchContacts: { kind: "server" },
    clientOptions: { kind: "server" },
    clientRateCents: { kind: "server" },
    findClient: { kind: "server" },
    findClientByUserId: { kind: "server" },
    findContact: { kind: "server" },
    listClients: { kind: "server" },
    listClientsPage: { kind: "server" },
    listContacts: { kind: "server" },
    listContactsPage: { kind: "server" },
    markCustomer: { kind: "server" },
    linkUser: { kind: "server" },
  };
}

/* The exports of ./models are functions that only compute from their
   arguments, and enums: they read and write no data. */
function modelNames(): string[] {
  return Object.keys(models);
}

test("a person who is not signed in", () => {
  test("the table names every function the package exports", () => {
    const functions = Object.keys(workClients)
      .filter((name) => typeof (workClients as Record<string, unknown>)[name] === "function")
      .filter((name) => !modelNames().includes(name));

    equal(functions.sort(), Object.keys(exportsOf("", "")).sort());
  });

  test("is refused by every page and every @rpc function, with a hook that allows everything, and nothing is written", () => {
    const client = storeClient({ name: "Signed Out Held Co", defaultRateCents: 12300 });
    const contact = storeContact({ clientId: client.id, name: "Signed Out Ana", isPrimary: true });
    const before = stored();

    allowEverythingSignedOut();

    const calls: Record<string, () => unknown> = {
      "clients load": () => clientsLoad(REQUEST, RESPONSE),
      "client load": () => clientLoad(about(client.id), RESPONSE),
      "contacts load": () => contactsLoad(REQUEST, RESPONSE),
      "contact load": () => contactLoad(about(contact.id), RESPONSE),
      "import load": () => importLoad(REQUEST, RESPONSE),
    };

    for (const [name, each] of Object.entries(exportsOf(client.id, contact.id))) {
      if (each.kind === "rpc") {
        calls[name] = each.call!;
      }
    }

    equal(Object.keys(calls).length, 16);

    for (const [name, call] of Object.entries(calls)) {
      const err = throws(call);

      assert(err instanceof ForbiddenError, `${name} threw ${err}`);
      equal([name, err.message], [name, ""]);
    }

    equal(stored(), before);
  });

  test("is refused the same way when the app passes no currentUserId hook", () => {
    configure({}, { authorize: () => true });

    assert(throws(() => clientsLoad(REQUEST, RESPONSE)) instanceof ForbiddenError, "the clients page");
    assert(throws(() => workClients.saveClient({ name: "Signed Out No Hook Co" })) instanceof ForbiddenError, "saveClient");
  });

  test("adds a lead with createLead when the hook allows CreateLead, and the hook is asked with no user", () => {
    const asked: (string | null)[] = [];

    configure({}, {
      authorize: (action, request) => {
        asked.push(request.userId);

        return true;
      },
      currentUserId: () => null,
    });

    workClients.createLead({ name: "Signed Out Lead", email: "lead@signed-out.example" });

    equal(asked, [null]);
  });
});

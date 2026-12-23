import { ForbiddenError, Request, Response, test, assert, equal, throws, db } from "@elements/app";
import { configure, settle } from "./configure";
import { ClientStatus, WorkClientsAction } from "./models";
import clientLoad from "./pages/client";
import { Client } from "./pages/client/template";
import clientsLoad from "./pages/clients";
import { Clients } from "./pages/clients/template";
import {
  archiveClient,
  clientOptions,
  clientRateCents,
  deleteContact,
  findClient,
  findClientByUserId,
  listClients,
  listContacts,
  restoreClient,
  saveClient,
  saveContact,
} from "./services";

const NO_ID = "00000000-0000-4000-8000-000000000000";

/* A request with no params and no query, and a response nothing reads. A
   refused load function throws before it reads either. */
const REQUEST = { params: {}, query: {} } as unknown as Request;

const RESPONSE = {} as unknown as Response;

/* The actions that guard a function. ReadAmounts guards none: a load asks
   for it to decide what its data holds. */
type GuardAction = WorkClientsAction.Read | WorkClientsAction.Manage;

const ACTIONS: GuardAction[] = [WorkClientsAction.Read, WorkClientsAction.Manage];

/* Every function a browser can reach, under the action it passes to the
   authorize hook. */
const GUARDED: Record<GuardAction, Record<string, () => unknown>> = {
  [WorkClientsAction.Read]: {
    "clients load": () => clientsLoad(REQUEST, RESPONSE),
    "client load": () => clientLoad(REQUEST, RESPONSE),
  },

  [WorkClientsAction.Manage]: {
    saveClient: () => saveClient({ name: "Northwind Studio", defaultRateCents: 15000 }),
    archiveClient: () => archiveClient(NO_ID),
    restoreClient: () => restoreClient(NO_ID),
    saveContact: () => saveContact({ clientId: NO_ID, name: "Ana Ruiz" }),
    deleteContact: () => deleteContact(NO_ID),
  },
};

/* One call of each action that returns when the hook allows it. A call
   through this table is not awaited by the build, so each caller passes it
   to settle(), which is. */
const ALLOWED: Record<GuardAction, () => unknown> = {
  [WorkClientsAction.Read]: () => clientsLoad(REQUEST, RESPONSE),
  [WorkClientsAction.Manage]: () => saveClient({ name: "Northwind Studio", defaultRateCents: 15000 }),
};

/* Configures the package with a hook that refuses one action and allows
   the other. */
function refuse(refused: WorkClientsAction): void {
  configure({}, {
    authorize: (action) => {
      if (action === refused) {
        throw new ForbiddenError(`refused ${WorkClientsAction[action]}`);
      }

      return true;
    },
  });
}

/* Checks that a hook which refuses one action refuses every function of
   that action, and no function of the other action. */
function refusesOnly(refused: GuardAction): void {
  refuse(refused);

  for (const [name, call] of Object.entries(GUARDED[refused])) {
    const err = throws(call);

    assert(err instanceof ForbiddenError, `${name} threw ${err}`);
    equal(err.message, `refused ${WorkClientsAction[refused]}`);
  }

  for (const action of ACTIONS) {
    if (action !== refused) {
      settle(ALLOWED[action]());
    }
  }
}

/* What the two tables hold, as one line: each client with its status, then
   each contact. A refused call leaves it as it was. */
function stored(): string {
  const clients = db.query<{ line: string }>`
    select name || ' ' || status::text as line
    from workClients.clients
    order by name
  `.all();

  const contacts = db.query<{ line: string }>`
    select name || ' ' || isPrimary::text as line
    from workClients.contacts
    order by name
  `.all();

  return [...clients, ...contacts].map((row) => row.line).join(", ");
}

/* Configures the package with a hook that answers later: its promise
   rejects for one action and resolves for the other. */
function refuseLater(refused: WorkClientsAction): void {
  configure({}, {
    authorize: async (action) => {
      if (action === refused) {
        throw new ForbiddenError(`refused ${WorkClientsAction[action]} later`);
      }

      return true;
    },
  });
}

test("authorize", () => {
  test("an async hook that rejects Manage refuses the five rpc functions and nothing is written", () => {
    configure({}, { authorize: () => true });

    const client = saveClient({ name: "Alder Dental", defaultRateCents: 12000 });
    const archived = archiveClient(saveClient({ name: "Birch Legal", defaultRateCents: 0 }).id);
    const contact = saveContact({ clientId: client.id, name: "Ana Ruiz" });
    const before = stored();

    const calls: Record<string, () => unknown> = {
      "saveClient add": () => saveClient({ name: "Northwind Studio", defaultRateCents: 15000 }),
      "saveClient change": () => saveClient({ id: client.id, name: "Alder Dentistry", defaultRateCents: 1 }),
      archiveClient: () => archiveClient(client.id),
      restoreClient: () => restoreClient(archived.id),
      "saveContact add": () => saveContact({ clientId: client.id, name: "Ben Okafor", isPrimary: true }),
      "saveContact change": () => saveContact({ id: contact.id, clientId: client.id, name: "Ana R", isPrimary: true }),
      deleteContact: () => deleteContact(contact.id),
    };

    refuseLater(WorkClientsAction.Manage);

    for (const [name, call] of Object.entries(calls)) {
      const err = throws(call);

      assert(err instanceof ForbiddenError, `${name} threw ${err}`);
      equal(err.message, "refused Manage later");
    }

    equal(before, "Alder Dental active, Birch Legal archived, Ana Ruiz false");
    equal(stored(), before);
    equal(findClient(archived.id).status, ClientStatus.Archived);

    const data = settle(clientsLoad(REQUEST, RESPONSE)) as { clients: unknown[] };

    equal(data.clients.length, 1, "the other action is still allowed");
  });

  test("an async hook that rejects Read refuses both loads, and the other action still writes", () => {
    configure({}, { authorize: () => true });

    const client = saveClient({ name: "Alder Dental", defaultRateCents: 12000 });
    const before = stored();

    refuseLater(WorkClientsAction.Read);

    const loads: Record<string, () => unknown> = {
      "clients load": () => clientsLoad(REQUEST, RESPONSE),
      "client load": () => clientLoad({ params: { id: client.id }, query: {} } as unknown as Request, RESPONSE),
    };

    for (const [name, call] of Object.entries(loads)) {
      const err = throws(call);

      assert(err instanceof ForbiddenError, `${name} threw ${err}`);
      equal(err.message, "refused Read later");
    }

    equal(stored(), before);

    saveContact({ clientId: client.id, name: "Ana Ruiz" });

    equal(stored(), "Alder Dental active, Ana Ruiz false");
  });

  test("a hook that refuses Read refuses both pages' load functions and nothing else", () => {
    refusesOnly(WorkClientsAction.Read);
  });

  test("a hook that refuses Manage refuses the five rpc functions and nothing else", () => {
    refusesOnly(WorkClientsAction.Manage);
  });

  test("with no hook, every function of every action refuses", () => {
    configure();

    for (const action of ACTIONS) {
      for (const [name, call] of Object.entries(GUARDED[action])) {
        const err = throws(call);

        assert(err instanceof ForbiddenError, `${name} threw ${err}`);
      }
    }
  });

  test("a hook that returns a promise is waited for, so a rejection refuses", () => {
    configure({}, {
      authorize: async () => {
        throw new ForbiddenError("refused later");
      },
    });

    const err = throws(() => saveClient({ name: "Northwind Studio", defaultRateCents: 15000 }));

    assert(err instanceof ForbiddenError, `saveClient threw ${err}`);
    equal(listClients().length, 0);
  });

  test("a hook that returns nothing is refused, by every function and for what a page shows", () => {
    configure({}, { authorize: () => true });

    const client = saveClient({ name: "Alder Dental", defaultRateCents: 12300 });
    const before = stored();

    // An app written for the old rule: its hook checks and returns nothing.
    configure({}, { authorize: (() => {}) as unknown as () => boolean });

    for (const action of ACTIONS) {
      for (const [name, call] of Object.entries(GUARDED[action])) {
        const err = throws(call);

        assert(err instanceof ForbiddenError, `${name} threw ${err}`);
        assert(err.message.includes("returns true"), `${name} says what the hook must return`);
      }
    }

    equal(stored(), before);

    // Read is allowed and the two other answers are nothing: the page loads
    // with no rate, no amount and no button.
    configure({}, {
      authorize: ((action: WorkClientsAction) => {
        if (action === WorkClientsAction.Read) {
          return true;
        }
      }) as unknown as () => boolean,
    });

    const one = settle(clientLoad({ params: { id: client.id }, query: {} } as unknown as Request, RESPONSE));

    equal(one.canReadAmounts, false);
    equal(one.canManage, false);
    equal(one.client.defaultRateCents, 0);
  });

  test("an async hook that returns true is allowed", () => {
    configure({}, { authorize: async () => true });

    const client = saveClient({ name: "Alder Dental", defaultRateCents: 12300 });
    const one = settle(clientLoad({ params: { id: client.id }, query: {} } as unknown as Request, RESPONSE));

    equal(stored(), "Alder Dental active");
    equal(one.canReadAmounts, true);
    equal(one.canManage, true);
    equal(one.client.defaultRateCents, 12300);
  });

  test("an async hook that returns false is refused, and false for ReadAmounts alone hides the rate", () => {
    configure({}, { authorize: () => true });

    const client = saveClient({ name: "Alder Dental", defaultRateCents: 12300 });
    const before = stored();

    configure({}, { authorize: async () => false });

    for (const action of ACTIONS) {
      for (const [name, call] of Object.entries(GUARDED[action])) {
        const err = throws(call);

        assert(err instanceof ForbiddenError, `${name} threw ${err}`);
      }
    }

    equal(stored(), before);

    configure({}, { authorize: async (action) => action !== WorkClientsAction.ReadAmounts });

    const one = settle(clientLoad({ params: { id: client.id }, query: {} } as unknown as Request, RESPONSE));

    equal(one.canReadAmounts, false);
    equal(one.canManage, true);
    equal(one.client.defaultRateCents, 0);
    equal(one.amounts, null);
  });

  test("a hook that takes no argument allows every action", () => {
    let asked = 0;

    configure({}, {
      authorize: () => {
        asked++;

        return true;
      },
    });

    for (const action of ACTIONS) {
      settle(ALLOWED[action]());
    }

    // The load asks for Read, ReadAmounts and Manage, and saveClient for Manage.
    equal(asked, 4);
  });

  test("a hook that refuses ReadAmounts leaves rates and amounts out of both loads and both pages", () => {
    let amountsAsked = 0;

    configure({}, {
      authorize: () => true,
      amounts: (clientId) => {
        amountsAsked++;

        return clientId ? [{ clientId, owedCents: 98765, unbilledCents: 43210 }] : [];
      },
    });

    const client = saveClient({ name: "Alder Dental", defaultRateCents: 12300 });
    const request = { params: { id: client.id }, query: {} } as unknown as Request;
    const open = settle(clientLoad(request, RESPONSE));

    equal(open.canReadAmounts, true);
    equal(open.client.defaultRateCents, 12300);
    equal(open.amounts?.owedCents, 98765);
    assert(new Client({ data: open }).toHtml().includes("$123.00/hr"), "a person with ReadAmounts sees the rate");
    equal(amountsAsked, 1);

    configure({}, {
      authorize: (action) => {
        if (action === WorkClientsAction.ReadAmounts) {
          throw new ForbiddenError("refused ReadAmounts");
        }

        return true;
      },
      amounts: (clientId) => {
        amountsAsked++;

        return clientId ? [{ clientId, owedCents: 98765, unbilledCents: 43210 }] : [];
      },
    });

    const list = settle(clientsLoad(REQUEST, RESPONSE));
    const one = settle(clientLoad(request, RESPONSE));

    equal(list.canReadAmounts, false);
    equal(list.canManage, true);
    equal(list.clients.map((each) => each.defaultRateCents), [0]);
    equal(list.amounts, []);
    equal(one.canReadAmounts, false);
    equal(one.client.defaultRateCents, 0);
    equal(one.amounts, null);
    equal(amountsAsked, 1, "the amounts hook is not asked for a person who may not see amounts");

    for (const page of [new Clients({ data: list }).toHtml(), new Client({ data: one }).toHtml()]) {
      assert(page.includes("Alder Dental"), "the client is still shown");
      assert(!page.includes("$"), "no dollar amount is drawn");
      assert(!page.includes("Hourly rate"), "no rate is drawn");
      assert(!page.includes("Owes"), "no amount owed is drawn");
      assert(!page.includes("Unbilled"), "no unbilled amount is drawn");
    }
  });

  test("an async hook that rejects ReadAmounts is waited for, so the loads hold no rate and no amount", () => {
    configure({}, { authorize: () => true });

    const client = saveClient({ name: "Alder Dental", defaultRateCents: 12300 });

    configure({}, {
      authorize: async (action) => {
        if (action === WorkClientsAction.ReadAmounts) {
          throw new ForbiddenError("refused ReadAmounts later");
        }

        return true;
      },
      amounts: async (clientId) => [{ clientId: clientId ?? client.id, owedCents: 98765, unbilledCents: 43210 }],
    });

    const list = settle(clientsLoad(REQUEST, RESPONSE));
    const one = settle(clientLoad({ params: { id: client.id }, query: {} } as unknown as Request, RESPONSE));

    equal(list.canReadAmounts, false);
    equal(list.clients.map((each) => each.defaultRateCents), [0]);
    equal(list.amounts, []);
    equal(one.canReadAmounts, false);
    equal(one.client.defaultRateCents, 0);
    equal(one.amounts, null);
  });

  test("an async hook that rejects Manage is waited for, so the pages have no button that changes a client", () => {
    configure({}, { authorize: () => true });

    const client = saveClient({ name: "Alder Dental", defaultRateCents: 12300 });

    saveContact({ clientId: client.id, name: "Ana Ruiz" });
    refuseLater(WorkClientsAction.Manage);

    const list = settle(clientsLoad(REQUEST, RESPONSE));
    const one = settle(clientLoad({ params: { id: client.id }, query: {} } as unknown as Request, RESPONSE));

    equal(list.canManage, false);
    equal(one.canManage, false);
    equal(one.canReadAmounts, true);
    assert(!new Clients({ data: list }).toHtml().includes("Add client"), "no Add client button");

    const page = new Client({ data: one }).toHtml();

    assert(!page.includes("Archive"), "no Archive button");
    assert(!page.includes("Add contact</button>") && !page.includes("Remove"), "no contact buttons");
  });

  test("an error from the hook that is not a refusal is thrown by the load", () => {
    configure({}, {
      authorize: async (action) => {
        if (action === WorkClientsAction.ReadAmounts) {
          throw new Error("the roles could not be read");
        }

        return true;
      },
    });

    equal(throws(() => clientsLoad(REQUEST, RESPONSE)).message, "the roles could not be read");
  });

  test("the reads an app calls from its hooks and jobs ask no hook", () => {
    configure();

    equal(listClients(), []);
    equal(listContacts(NO_ID), []);
    equal(clientOptions(), []);
    equal(findClientByUserId(NO_ID), null);
    equal(throws(() => findClient(NO_ID)).message, "No client has that id.");
    equal(throws(() => clientRateCents(NO_ID)).message, "No client has that id.");
  });
});

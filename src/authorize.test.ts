import { ForbiddenError, Request, Response, test, assert, equal, throws } from "@elements/app";
import { configure, settle } from "./configure";
import { WorkClientsAction } from "./models";
import clientLoad from "./pages/client";
import clientsLoad from "./pages/clients";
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

const ACTIONS = [WorkClientsAction.Read, WorkClientsAction.Manage];

/* Every function a browser can reach, under the action it passes to the
   authorize hook. */
const GUARDED: Record<WorkClientsAction, Record<string, () => unknown>> = {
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
const ALLOWED: Record<WorkClientsAction, () => unknown> = {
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
    },
  });
}

/* Checks that a hook which refuses one action refuses every function of
   that action, and no function of the other action. */
function refusesOnly(refused: WorkClientsAction): void {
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

test("authorize", () => {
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

  test("a hook that takes no argument allows every action", () => {
    let asked = 0;

    configure({}, {
      authorize: () => {
        asked++;
      },
    });

    for (const action of ACTIONS) {
      settle(ALLOWED[action]());
    }

    equal(asked, ACTIONS.length);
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

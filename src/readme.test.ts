import { AuthError, ForbiddenError, Request, Response, assert, equal, test } from "@elements/app";
import * as workClients from "./index";
import { WorkClientsAction } from "./models";
import clientsLoad from "./pages/clients";
import { storeClient } from "./services";

/*
 * The README's examples of the configure call, the authorize hook and the
 * onSaved hook, so the build type checks them and the tests run them.
 * `auth` stands for @elements/auth: `users` holds each user's roles in
 * place of the app's users table, and `signedIn` is the id of the session's
 * user.
 */

const config = {
  workClients: {
    currency: "USD",
  },
};

const users = new Map<string, string[]>();

let signedIn: string | null = null;

const auth = {
  currentUser(): { id: string } | undefined {
    return signedIn !== null && users.has(signedIn) ? { id: signedIn } : undefined;
  },

  requireRoles(roles: string[]): void {
    const held = signedIn === null ? undefined : users.get(signedIn);

    if (!held || !roles.every((role) => held.includes(role))) {
      throw new ForbiddenError();
    }
  },
};

const saved: string[] = [];

/* The call under Setup, with the onSaved hook of the Hooks section. */
function configureAsTheReadmeDoes(): void {
  workClients.configure(config.workClients, {
    currentUserId: () => auth.currentUser()?.id ?? null,

    authorize: (action) => {
      switch (action) {
        case WorkClientsAction.CreateLead:
          return true;

        case WorkClientsAction.Read:
        case WorkClientsAction.Manage:
        case WorkClientsAction.ReadAmounts:
        case WorkClientsAction.Export:
        case WorkClientsAction.Import:
          auth.requireRoles(["staff"]);

          return true;

        default:
          return false;
      }
    },

    onSaved: (client) => {
      saved.push(`${client.name} is ${client.status}`);
    },
  });
}

/* The authorize hook under Hooks: a person changes only the clients they own. */
function configureOwnClientsOnly(): void {
  workClients.configure(config.workClients, {
    currentUserId: () => auth.currentUser()?.id ?? null,

    authorize: (action, about) => {
      switch (action) {
        case WorkClientsAction.CreateLead:
          return true;

        case WorkClientsAction.Manage:
          auth.requireRoles(["staff"]);

          return about.userId !== null && about.client?.ownerUserId === about.userId;

        case WorkClientsAction.Read:
        case WorkClientsAction.ReadAmounts:
        case WorkClientsAction.Export:
        case WorkClientsAction.Import:
          auth.requireRoles(["staff"]);

          return true;

        default:
          return false;
      }
    },
  });
}

const REQUEST = { params: {}, query: {} } as unknown as Request;

const RESPONSE = {} as unknown as Response;

async function refused(call: () => unknown): Promise<boolean> {
  try {
    await call();
  } catch (err) {
    return err instanceof ForbiddenError || err instanceof AuthError;
  }

  return false;
}

test("the readme's examples", () => {
  test("the onSaved hook is given each client that is written", () => {
    const name = `Readme ${crypto.randomUUID().slice(0, 8)}`;

    signedIn = crypto.randomUUID();
    users.set(signedIn, ["staff"]);
    configureAsTheReadmeDoes();

    const client = workClients.saveClient({ name, defaultRateCents: 15000 });

    workClients.archiveClient(client.id);
    workClients.configure();

    equal(saved, [`${name} is active`, `${name} is archived`]);
  });

  test("the setup example allows staff, and refuses a user with another role, a user with none and nobody", async () => {
    const staff = crypto.randomUUID();
    const customer = crypto.randomUUID();

    users.set(staff, ["staff"]);
    users.set(customer, ["customer"]);
    configureAsTheReadmeDoes();

    for (const [userId, want] of [[staff, false], [customer, true], [crypto.randomUUID(), true], [null, true]] as const) {
      signedIn = userId;

      equal([userId, await refused(() => clientsLoad(REQUEST, RESPONSE))], [userId, want]);
      equal([userId, await refused(() => workClients.saveClient({ name: `Readme Setup ${userId}` }))], [userId, want]);
      equal([userId, await refused(() => workClients.exportClients({}))], [userId, want]);
    }

    signedIn = null;

    assert(!(await refused(() => workClients.createLead({ name: "Readme Lead", email: "lead@readme.example" }))), "a visitor adds a lead");
  });

  test("the own clients example lets staff change only a client they own, and refuses nobody for a client with no owner", async () => {
    const ada = crypto.randomUUID();
    const ben = crypto.randomUUID();

    users.set(ada, ["staff"]);
    users.set(ben, ["staff"]);

    const owned = storeClient({ name: "Readme Owned Co", ownerUserId: ada });
    const unowned = storeClient({ name: "Readme Unowned Co" });

    configureOwnClientsOnly();

    signedIn = ada;
    equal(await refused(() => workClients.archiveClient(owned.id)), false);
    equal(await refused(() => workClients.archiveClient(unowned.id)), true);

    signedIn = ben;
    equal(await refused(() => workClients.restoreClient(owned.id)), true);
    equal(await refused(() => clientsLoad(REQUEST, RESPONSE)), false);

    signedIn = null;
    equal(await refused(() => workClients.restoreClient(owned.id)), true);
    equal(await refused(() => workClients.archiveClient(unowned.id)), true);
    equal(await refused(() => clientsLoad(REQUEST, RESPONSE)), true);
  });
});

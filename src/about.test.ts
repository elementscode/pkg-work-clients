import {
  ForbiddenError,
  NotFoundError,
  Request,
  Response,
  ValidationError,
  test,
  assert,
  equal,
  throws,
  db,
} from "@elements/app";
import { configure } from "./configure";
import { exportClients } from "./export";
import { ClientFormState, blankClientForm, toNewClient } from "./forms";
import { createLead } from "./leads";
import {
  Client,
  ClientFilter,
  ClientLifecycle,
  OWNER_ME,
  WorkClientsAction,
  WorkClientsRequest,
  clientsQuery,
  contactsQuery,
} from "./models";
import clientLoad from "./pages/client";
import clientsLoad from "./pages/clients";
import contactLoad from "./pages/contact";
import contactsLoad from "./pages/contacts";
import importLoad from "./pages/import";
import {
  archiveClient,
  deleteContact,
  restoreClient,
  saveClient,
  saveContact,
  setLifecycle,
  setOwner,
} from "./services";

/* The client names, emails and user ids in this file are in no other test
   file: see the note at the top of schema.test.ts. */
const ADA = "88888888-8888-4888-8888-888888888888";

const BEN = "99999999-9999-4999-8999-999999999999";

const NO_ID = "00000000-0000-4000-8000-000000000000";

const USERS = [
  { id: ADA, name: "Ada Whitlock" },
  { id: BEN, name: "Ben Okafor" },
];

const RESPONSE = {} as unknown as Response;

function request(id: string = "", query: Record<string, string> = {}): Request {
  return { params: { id }, query } as unknown as Request;
}

/* An app whose hook allows everything. */
function allowAll(): void {
  configure({}, { authorize: () => true, users: () => USERS, currentUserId: () => ADA });
}

/* An app that lets a person change only the clients they own, as a sales
   team does for its reps: Manage is allowed when the stored client's owner
   is the current user, and every other action is allowed. */
function ownClientsOnly(userId: string): void {
  configure({}, {
    authorize: (action, about) => {
      if (action !== WorkClientsAction.Manage) {
        return true;
      }

      return about.client !== null && about.client.ownerUserId === about.userId;
    },
    users: () => USERS,
    currentUserId: () => userId,
  });
}

/* An app whose hook allows everything and keeps what it was asked. */
function recording(asked: [WorkClientsAction, WorkClientsRequest][]): void {
  configure({}, {
    authorize: (action, about) => {
      asked.push([action, about]);

      return true;
    },
    users: () => USERS,
    currentUserId: () => ADA,
  });
}

/* Every row of the two tables whose name starts with "About", as lines in
   a fixed order. A refused call leaves them as they were. */
function stored(): string[] {
  const clients = db.query<{ line: string }>`
    select name || ' | ' || status || ' | ' || lifecycle || ' | ' || coalesce(ownerUserId::text, 'nobody') as line
    from workClients.clients
    where name like 'About %'
    order by name
  `.all();

  const contacts = db.query<{ line: string }>`
    select p.name || ' | ' || c.name || ' | ' || p.isPrimary::text as line
    from workClients.contacts p
    join workClients.clients c on c.id = p.clientId
    where p.name like 'About %'
    order by p.name
  `.all();

  return [...clients, ...contacts].map((row) => row.line);
}

/* Ada's client, Ben's client and an archived client of Ben's, each with a contact. */
function ground(): { mine: Client; theirs: Client; archived: Client; myContact: string; theirContact: string } {
  allowAll();

  const mine = saveClient({ name: "About Ada Co", lifecycle: ClientLifecycle.Prospect, ownerUserId: ADA });
  const theirs = saveClient({ name: "About Ben Co", lifecycle: ClientLifecycle.Lead, ownerUserId: BEN });
  const archived = archiveClient(saveClient({ name: "About Ben Archived Co", ownerUserId: BEN }).id);
  const myContact = saveContact({ clientId: mine.id, name: "About Mia" }).id;
  const theirContact = saveContact({ clientId: theirs.id, name: "About Theo", isPrimary: true }).id;

  return { mine, theirs, archived, myContact, theirContact };
}

/* What the clients page's form sends in an app with a users hook. */
const FORM_PARTS = { billing: true, owner: true };

/* The form that adds a client as the clients page opens it for the person
   signed in, with the name and the rate a person has to type and the owner
   select as it opened. */
function openedForm(name: string): ClientFormState {
  const opened = blankClientForm(ClientLifecycle.Customer, clientsLoad(request(), RESPONSE).newClientOwner);

  return { ...opened, name, rate: "150" };
}

test("about", () => {
  test("a person allowed only their own clients is refused another person's client by every rpc function", () => {
    const made = ground();
    const before = stored();

    ownClientsOnly(ADA);

    const calls: Record<string, () => unknown> = {
      "saveClient change": () => saveClient({ id: made.theirs.id, name: "About Taken Co" }),
      "saveClient change that names the caller as owner": () => {
        return saveClient({ id: made.theirs.id, name: "About Ben Co", ownerUserId: ADA });
      },
      archiveClient: () => archiveClient(made.theirs.id),
      restoreClient: () => restoreClient(made.archived.id),
      setLifecycle: () => setLifecycle(made.theirs.id, ClientLifecycle.Customer),
      "setOwner to the caller": () => setOwner(made.theirs.id, ADA),
      "setOwner to nobody": () => setOwner(made.theirs.id, null),
      "saveContact add": () => saveContact({ clientId: made.theirs.id, name: "About Added" }),
      "saveContact change": () => saveContact({ id: made.theirContact, clientId: made.theirs.id, name: "About Renamed" }),
      "saveContact change that names the caller's client": () => {
        return saveContact({ id: made.theirContact, clientId: made.mine.id, name: "About Renamed" });
      },
      deleteContact: () => deleteContact(made.theirContact),
    };

    for (const [name, call] of Object.entries(calls)) {
      assert(throws(call) instanceof ForbiddenError, `${name} was not refused`);
    }

    equal(stored(), before, "no row changed");

    equal(before, [
      `About Ada Co | active | prospect | ${ADA}`,
      `About Ben Archived Co | archived | customer | ${BEN}`,
      `About Ben Co | active | lead | ${BEN}`,
      "About Mia | About Ada Co | false",
      "About Theo | About Ben Co | true",
    ]);
  });

  test("the same person changes their own client and its contacts", () => {
    const made = ground();

    ownClientsOnly(ADA);

    equal(saveClient({ id: made.mine.id, name: "About Ada Company" }).name, "About Ada Company");
    equal(setLifecycle(made.mine.id, ClientLifecycle.Customer).lifecycle, ClientLifecycle.Customer);
    equal(saveContact({ id: made.myContact, clientId: made.mine.id, name: "About Mia R" }).name, "About Mia R");
    equal(saveContact({ clientId: made.mine.id, name: "About Second" }).clientId, made.mine.id);

    deleteContact(made.myContact);

    equal(restoreClient(archiveClient(made.mine.id).id).id, made.mine.id);

    equal(stored(), [
      `About Ada Company | active | customer | ${ADA}`,
      `About Ben Archived Co | archived | customer | ${BEN}`,
      `About Ben Co | active | lead | ${BEN}`,
      "About Second | About Ada Company | false",
      "About Theo | About Ben Co | true",
    ]);
  });

  test("the page of another person's client and of its contact loads with no control that changes it", () => {
    const made = ground();

    ownClientsOnly(ADA);

    equal(clientLoad(request(made.theirs.id), RESPONSE).canManage, false);
    equal(contactLoad(request(made.theirContact), RESPONSE).canManage, false);
    equal(clientLoad(request(made.mine.id), RESPONSE).canManage, true);
    equal(contactLoad(request(made.myContact), RESPONSE).canManage, true);

    ownClientsOnly(BEN);

    equal(clientLoad(request(made.theirs.id), RESPONSE).canManage, true);
    equal(clientLoad(request(made.mine.id), RESPONSE).canManage, false);
  });

  test("setOwner asks about the stored owner and again about the new one, and so does a saveClient that changes the owner", () => {
    const made = ground();
    const asked: [WorkClientsAction, WorkClientsRequest][] = [];
    // The owners Manage was asked about. Each function also asks for
    // ReadAmounts, to decide whether its reply holds the rate.
    const owners = (): (string | null)[] => {
      return asked
        .filter(([action]) => action === WorkClientsAction.Manage)
        .map(([, about]) => about.client?.ownerUserId ?? null);
    };

    recording(asked);

    setOwner(made.mine.id, BEN);
    equal(owners(), [ADA, BEN]);

    asked.length = 0;
    setOwner(made.mine.id, BEN);
    equal(owners(), [BEN], "the same owner is asked about once");

    asked.length = 0;
    saveClient({ id: made.mine.id, name: "About Ada Co", ownerUserId: ADA });
    equal(owners(), [BEN, ADA]);

    asked.length = 0;
    saveClient({ id: made.mine.id, name: "About Ada Co" });
    equal(owners(), [ADA], "a change that names no owner is asked about once");

    const before = stored();

    ownClientsOnly(ADA);

    assert(throws(() => setOwner(made.mine.id, BEN)) instanceof ForbiddenError, "giving a client away is refused");

    const err = throws(() => saveClient({ id: made.mine.id, name: "About Ada Co", ownerUserId: BEN }));

    assert(err instanceof ForbiddenError, "saveClient with another owner is refused");
    equal(stored(), before);
  });

  test("the hook is given the current user and the stored client, read by its id", () => {
    const made = ground();
    const asked: [WorkClientsAction, WorkClientsRequest][] = [];

    recording(asked);

    // The contact is Ben's client's and the clientId sent is Ada's client.
    // The hook is asked about Ben's client, and the change is then refused
    // because the contact is not Ada's client's.
    const err = throws(() => saveContact({ id: made.theirContact, clientId: made.mine.id, name: "About Theo" }));

    assert(err instanceof NotFoundError, `threw ${err}`);
    equal(asked.length, 1);
    equal(asked[0][0], WorkClientsAction.Manage);
    equal(asked[0][1].userId, ADA);
    equal(asked[0][1].client?.id, made.theirs.id);
    equal(asked[0][1].client?.ownerUserId, BEN);
    equal(asked[0][1].client?.lifecycle, ClientLifecycle.Lead);

    asked.length = 0;
    clientLoad(request(made.theirs.id), RESPONSE);
    contactLoad(request(made.myContact), RESPONSE);

    equal(asked.map(([action, about]) => `${WorkClientsAction[action]} ${about.client?.name}`), [
      "Read About Ben Co",
      "ReadAmounts About Ben Co",
      "Manage About Ben Co",
      "Read About Ada Co",
      "Manage About Ada Co",
    ]);
  });

  test("a person allowed only their own clients adds a client they own, and none for another owner or for nobody", () => {
    ground();

    const before = stored();

    ownClientsOnly(ADA);

    const refused: Record<string, () => unknown> = {
      "owned by another person": () => saveClient({ name: "About Given Co", ownerUserId: BEN }),
      "owned by nobody": () => saveClient({ name: "About Nobody Co" }),
      "with a null owner": () => saveClient({ name: "About Null Co", ownerUserId: null }),
    };

    for (const [name, call] of Object.entries(refused)) {
      assert(throws(call) instanceof ForbiddenError, `a new client ${name} was not refused`);
    }

    // An owner that is no id is refused as the field's own error.
    assert(throws(() => saveClient({ name: "About Odd Co", ownerUserId: "ada" })) instanceof ValidationError);

    equal(stored(), before, "no row was written");

    const added = saveClient({ name: "About Own Co", lifecycle: ClientLifecycle.Lead, ownerUserId: ADA });

    equal([added.ownerUserId, added.lifecycle], [ADA, ClientLifecycle.Lead]);
    equal(stored().length, before.length + 1);

    // What the hook is given for a new client is the client as it would be
    // stored, with no id.
    const asked: [WorkClientsAction, WorkClientsRequest][] = [];

    recording(asked);
    saveClient({ name: "  About Asked Co ", lifecycle: ClientLifecycle.Prospect, ownerUserId: BEN });
    saveClient({ name: "About Plain Co" });

    const given = asked.filter(([action]) => action === WorkClientsAction.Manage).map(([, about]) => about.client);

    equal(given.map((client) => [client?.id, client?.name, client?.lifecycle, client?.ownerUserId, client?.status]), [
      [null, "About Asked Co", ClientLifecycle.Prospect, BEN, "active"],
      [null, "About Plain Co", ClientLifecycle.Customer, null, "active"],
    ]);
  });

  test("the form that adds a client opens with the signed-in person as owner when they are one of the owners", () => {
    allowAll();

    const data = clientsLoad(request(), RESPONSE);

    equal(data.newClientOwner, ADA);
    equal(blankClientForm(ClientLifecycle.Customer, data.newClientOwner).ownerUserId, ADA);
  });

  test("the form that adds a client opens with no owner for a person who is not one of the owners", () => {
    configure({}, { authorize: () => true, users: () => USERS, currentUserId: () => NO_ID });

    equal(clientsLoad(request(), RESPONSE).newClientOwner, "");

    configure({}, { authorize: () => true, currentUserId: () => ADA });

    equal(clientsLoad(request(), RESPONSE).newClientOwner, "", "an app with no users hook has no owner");
    equal(blankClientForm().ownerUserId, "");
  });

  test("a client added from the form as it opens is stored with the signed-in person as owner", () => {
    allowAll();

    const added = saveClient(toNewClient(openedForm("About Opened Co"), FORM_PARTS));

    equal(added.ownerUserId, ADA);
    equal(stored(), [`About Opened Co | active | customer | ${ADA}`]);
  });

  test("a person allowed to add only clients they own adds one from the form as it opens", () => {
    configure({}, {
      authorize: (action, about) => {
        return action !== WorkClientsAction.Manage || about.client?.ownerUserId === about.userId;
      },
      users: () => USERS,
      currentUserId: () => BEN,
    });

    const added = saveClient(toNewClient(openedForm("About Rep Co"), FORM_PARTS));

    equal(added.ownerUserId, BEN);
    equal(stored(), [`About Rep Co | active | customer | ${BEN}`]);
  });

  test("a request about no client is given null: a list, an export, an import and a lead", () => {
    const asked: [WorkClientsAction, WorkClientsRequest][] = [];

    recording(asked);

    clientsLoad(request(), RESPONSE);
    contactsLoad(request(), RESPONSE);
    exportClients({});
    importLoad(request(), RESPONSE);
    createLead({ name: "About Lead", email: "about.lead@about.example" });

    assert(asked.length > 4, "each function asked the hook");

    for (const [action, about] of asked) {
      equal(about.client, null, `${WorkClientsAction[action]} was given a client`);
      equal(about.userId, ADA);
    }

    equal(asked[asked.length - 1][0], WorkClientsAction.CreateLead);
  });

  test("an id no client has is asked about with no client, then is a NotFoundError", () => {
    const asked: [WorkClientsAction, WorkClientsRequest][] = [];

    recording(asked);

    assert(throws(() => archiveClient(NO_ID)) instanceof NotFoundError);
    assert(throws(() => clientLoad(request(NO_ID), RESPONSE)) instanceof NotFoundError);
    assert(throws(() => deleteContact(NO_ID)) instanceof NotFoundError);

    equal(asked.map(([, about]) => about.client), [null, null, null]);

    ownClientsOnly(ADA);

    assert(throws(() => archiveClient(NO_ID)) instanceof ForbiddenError, "a refused person is not told the id is unknown");
  });

  test("a default owner starts a list on that owner, and an owner the address names is used", () => {
    const made = ground();
    const options = { defaultOwner: OWNER_ME };
    const names = (data: { clients: Client[] }): string[] => data.clients.map((client) => client.name);

    saveContact({ clientId: made.theirs.id, name: "About Tess" });

    const mine = clientsLoad(request("", { q: "about" }), RESPONSE, options);

    equal(mine.owner, OWNER_ME);
    equal(mine.namesOwner, true);
    equal(names(mine), ["About Ada Co"]);

    const everyones = clientsLoad(request("", { q: "about", owner: "" }), RESPONSE, options);

    equal(everyones.owner, "");
    equal(names(everyones), ["About Ada Co", "About Ben Co"]);

    equal(names(clientsLoad(request("", { q: "about", owner: BEN }), RESPONSE, options)), ["About Ben Co"]);

    const plain = clientsLoad(request("", { q: "about" }), RESPONSE);

    equal(plain.owner, "");
    equal(plain.namesOwner, false);
    equal(names(plain), ["About Ada Co", "About Ben Co"]);

    const people = contactsLoad(request("", { q: "about" }), RESPONSE, options);

    equal(people.owner, OWNER_ME);
    equal(people.contacts.map((contact) => contact.name), ["About Mia"]);
    equal(contactsLoad(request("", { q: "about", owner: "" }), RESPONSE, options).contacts.length, 3);

    equal(clientsQuery(ClientFilter.Active, "", 2, "", true), "?status=active&owner=&page=2");
    equal(clientsQuery(ClientFilter.Active, "", 2, ""), "?status=active&page=2");
    equal(contactsQuery("", 1, "", true), "?owner=");
  });
});

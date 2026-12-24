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
import { ClientLifecycle } from "./models";
import clientLoad from "./pages/client";
import contactLoad from "./pages/contact";
import {
  archiveClient,
  deleteContact,
  restoreClient,
  saveClient,
  saveContact,
  setLifecycle,
  setOwner,
  storeClient,
  storeContact,
} from "./services";
import { configure } from "./test-user";

/* The client names and the ids in this file are in no other test file: see
   the note at the top of schema.test.ts. Each id has letters, so the id in
   capitals is another text. */
const CLIENT_ID = "abcdef01-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const OTHER_CLIENT_ID = "abcdef02-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const CONTACT_ID = "abcdef03-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const OWNER_ID = "abcdef04-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const RESPONSE = {} as unknown as Response;

/* A value that is not the text of an id and that code which converts it to
   text reads as the id: each with its name. */
function shapesOf(id: string): Record<string, unknown> {
  return {
    "an array that holds the id": [id],
    "an object whose toString returns the id": { toString: () => id },
    "a number": 12345,
    "the id with spaces around it": ` ${id} `,
    "the id in capitals": id.toUpperCase(),
  };
}

/* Another owner's client with a primary contact, and a second client. */
function ground(): void {
  const client = storeClient({ name: "Ids Held Co", lifecycle: ClientLifecycle.Prospect, ownerUserId: OWNER_ID });
  const other = storeClient({ name: "Ids Other Co" });

  db.query`
    update workClients.clients
    set id = ${CLIENT_ID}
    where id = ${client.id}
  `;

  db.query`
    update workClients.clients
    set id = ${OTHER_CLIENT_ID}
    where id = ${other.id}
  `;

  const contact = storeContact({ clientId: CLIENT_ID, name: "Ids Ana", isPrimary: true });

  db.query`
    update workClients.contacts
    set id = ${CONTACT_ID}
    where id = ${contact.id}
  `;
}

/* Every row of the two tables whose name starts with "Ids", as lines. */
function stored(): string[] {
  const clients = db.query<{ line: string }>`
    select
      id::text || ' | ' || name || ' | ' || status || ' | ' || lifecycle || ' | ' || coalesce(ownerUserId::text, 'nobody')
        as line
    from workClients.clients
    where name like 'Ids %'
    order by name
  `.all();

  const contacts = db.query<{ line: string }>`
    select id::text || ' | ' || clientId::text || ' | ' || name || ' | ' || isPrimary::text as line
    from workClients.contacts
    where name like 'Ids %'
    order by name
  `.all();

  return [...clients, ...contacts].map((row) => row.line);
}

function about(id: unknown): Request {
  return { params: { id }, query: {} } as unknown as Request;
}

/*
 * Every argument of a page and an @rpc function that names a row, with the
 * real id it is tested with and a call that sends a value in its place.
 * The ids of the other arguments are real, so only the one value is wrong.
 */
function entryPoints(): Record<string, { id: string; call: (sent: any) => unknown }> {
  return {
    "saveClient id": { id: CLIENT_ID, call: (sent) => saveClient({ id: sent, name: "Ids Taken Co" }) },
    "saveClient ownerUserId of a new client": {
      id: OWNER_ID,
      call: (sent) => saveClient({ name: "Ids New Co", ownerUserId: sent }),
    },
    "saveClient ownerUserId of a stored client": {
      id: OWNER_ID,
      call: (sent) => saveClient({ id: OTHER_CLIENT_ID, name: "Ids Other Co", ownerUserId: sent }),
    },
    "archiveClient id": { id: CLIENT_ID, call: (sent) => archiveClient(sent) },
    "restoreClient id": { id: CLIENT_ID, call: (sent) => restoreClient(sent) },
    "setLifecycle id": { id: CLIENT_ID, call: (sent) => setLifecycle(sent, ClientLifecycle.Former) },
    "setOwner id": { id: CLIENT_ID, call: (sent) => setOwner(sent, null) },
    "setOwner ownerUserId": { id: OWNER_ID, call: (sent) => setOwner(OTHER_CLIENT_ID, sent) },
    "saveContact clientId of a new contact": {
      id: CLIENT_ID,
      call: (sent) => saveContact({ clientId: sent, name: "Ids Stranger", isPrimary: true }),
    },
    "saveContact clientId of a stored contact": {
      id: CLIENT_ID,
      call: (sent) => saveContact({ id: CONTACT_ID, clientId: sent, name: "Ids Renamed", isPrimary: false }),
    },
    "saveContact id": {
      id: CONTACT_ID,
      call: (sent) => saveContact({ id: sent, clientId: CLIENT_ID, name: "Ids Renamed", isPrimary: false }),
    },
    "deleteContact id": { id: CONTACT_ID, call: (sent) => deleteContact(sent) },
    "client load params.id": { id: CLIENT_ID, call: (sent) => clientLoad(about(sent), RESPONSE) },
    "contact load params.id": { id: CONTACT_ID, call: (sent) => contactLoad(about(sent), RESPONSE) },
  };
}

test("ids", () => {
  test("a value that is not the text of an id is refused by every page and @rpc function before the hook is asked, and nothing is written", () => {
    let asked = 0;

    ground();

    configure({}, {
      authorize: () => {
        asked++;

        return true;
      },
    });

    const before = stored();

    equal(before, [
      `${CLIENT_ID} | Ids Held Co | active | prospect | ${OWNER_ID}`,
      `${OTHER_CLIENT_ID} | Ids Other Co | active | customer | nobody`,
      `${CONTACT_ID} | ${CLIENT_ID} | Ids Ana | true`,
    ]);

    for (const [name, entry] of Object.entries(entryPoints())) {
      for (const [shape, sent] of Object.entries(shapesOf(entry.id))) {
        const err = throws(() => entry.call(sent));

        assert(
          err instanceof NotFoundError || err instanceof ValidationError,
          `${name} sent ${shape} threw ${err}`,
        );

        equal([name, shape, asked], [name, shape, 0]);
        equal([name, shape, stored()], [name, shape, before]);
      }
    }
  });

  test("the real id is taken by every one of them: the hook is asked, and refuses", () => {
    let asked = 0;

    ground();

    configure({}, {
      authorize: () => {
        asked++;

        return false;
      },
    });

    const before = stored();

    for (const [name, entry] of Object.entries(entryPoints())) {
      const was = asked;
      const err = throws(() => entry.call(entry.id));

      assert(err instanceof ForbiddenError, `${name} threw ${err}`);
      equal([name, asked], [name, was + 1]);
    }

    equal(stored(), before);
  });

  test("a contact sent with an array that holds another owner's client id is not added to that client", () => {
    ground();

    // A person who may change no stored client: the hook allows Manage only
    // for a request about no client.
    configure({}, { authorize: (action, about) => about.client === null });

    const before = stored();
    const err = throws(() => saveContact({ clientId: [CLIENT_ID] as unknown as string, name: "Ids Stranger", isPrimary: true }));

    assert(err instanceof NotFoundError, `saveContact threw ${err}`);

    equal(stored(), before);
    equal(before[2], `${CONTACT_ID} | ${CLIENT_ID} | Ids Ana | true`);
  });
});

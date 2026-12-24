/**
 * These tests commit for real, because they run two transactions at once
 * on two connections: inside a test's own transaction there is one
 * connection, and the two calls would run one after the other. Each test
 * uses names of its own and removes what it wrote.
 *
 * @test tx=false
 */
import { File, test, assert, equal, db } from "@elements/app";
import { configure } from "./test-user";
import { importFile } from "./import";
import { createLead } from "./leads";
import { ClientLifecycle, ImportResult, Lead } from "./models";
import { findClient, listContacts, markCustomer, saveClient, setLifecycle, setOwner } from "./services";

const ADA = "abababab-abab-4bab-8bab-abababababab";

/* What one call came to: what it returned, or the error it threw. */
interface Outcome<T> {
  value: T | null;
  error: unknown;
}

/* One call as a promise that keeps its error. It is marked async, so the
   build does not wait for it at the call and two of them run at once. */
async function attempt<T>(run: () => T | Promise<T>): Promise<Outcome<T>> {
  try {
    return { value: await run(), error: null };
  } catch (error) {
    return { value: null, error };
  }
}

/* A name no other run of these tests has used. */
function unique(name: string): string {
  return `${name} ${crypto.randomUUID().slice(0, 8)}`;
}

/* Removes the clients whose names start with a text, and their contacts. */
function cleanUp(prefix: string): void {
  db.query`
    delete from workClients.clients
    where name like ${`${prefix}%`}
  `;
}

function csv(text: string): File {
  const data = new TextEncoder().encode(text);

  return new File({ name: "race.csv", size: data.length, contentType: "text/csv", data, lastModified: new Date(0) });
}

test("two people on one client", () => {
  test("a client marked a customer twice at once is written once and reported once", async () => {
    const saved: string[] = [];

    configure({}, {
      authorize: () => true,
      onSaved: (client) => {
        saved.push(client.lifecycle);
      },
    });

    try {
      for (let round = 0; round < 5; round++) {
        const client = saveClient({ name: unique("Race Won Co"), lifecycle: ClientLifecycle.Prospect });

        saved.length = 0;

        const outcomes = await Promise.all([
          attempt(() => markCustomer(client.id)),
          attempt(() => markCustomer(client.id)),
          attempt(() => markCustomer(client.id)),
        ]);

        equal(outcomes.filter((outcome) => outcome.error !== null).length, 0, "no call fails");
        equal(outcomes.filter((outcome) => outcome.value?.lifecycle === ClientLifecycle.Customer).length, 3);
        equal(saved, [ClientLifecycle.Customer], "the hook is called for the one write");
      }
    } finally {
      cleanUp("Race Won Co");
    }
  });

  test("a lifecycle and an owner set at once both land", async () => {
    configure({}, { authorize: () => true });

    try {
      for (let round = 0; round < 5; round++) {
        const client = saveClient({ name: unique("Race Both Co"), lifecycle: ClientLifecycle.Lead });

        const [stage, owner] = await Promise.all([
          attempt(() => setLifecycle(client.id, ClientLifecycle.Former)),
          attempt(() => setOwner(client.id, ADA)),
        ]);

        equal(stage.error, null);
        equal(owner.error, null);

        const stored = findClient(client.id);

        equal(stored.lifecycle, ClientLifecycle.Former);
        equal(stored.ownerUserId, ADA);
      }
    } finally {
      cleanUp("Race Both Co");
    }
  });

  test("a public form sent several times at once with one email adds a client and a contact for each, each with a name of its own", async () => {
    const told: Lead[] = [];

    configure({}, {
      authorize: () => true,
      onLead: (lead) => {
        told.push(lead);
      },
    });

    try {
      const company = unique("Race Lead Co");
      const email = `${crypto.randomUUID().slice(0, 8)}@race-lead.example`;

      const outcomes = await Promise.all(
        [0, 1, 2, 3].map((at) => {
          return attempt<void>(() => createLead({ company, name: "Ana Ruiz", email: at % 2 === 0 ? email : email.toUpperCase() }));
        }),
      );

      equal(outcomes.filter((outcome) => outcome.error !== null).length, 0, "no call fails");
      equal(told.length, 4);
      equal(told.filter((lead) => lead.created).length, 4, "every call adds a lead");
      equal(new Set(told.map((lead) => lead.client.id)).size, 4, "each lead is a client of its own");
      equal(new Set(told.map((lead) => lead.client.name.toLowerCase())).size, 4, "no two have one name");
      equal(told.filter((lead) => lead.match === null).length, 1, "every lead but the first names a match");

      for (const lead of told) {
        equal(listContacts(lead.client.id).map((contact) => contact.id), [lead.contact.id]);
      }
    } finally {
      cleanUp("Race Lead Co");
    }
  });

  test("two leads at once from one new company, with two emails, are two clients, and the second names the first as its match", async () => {
    const told: Lead[] = [];

    configure({}, {
      authorize: () => true,
      onLead: (lead) => {
        told.push(lead);
      },
    });

    try {
      const company = unique("Race Lead Co");
      const tag = crypto.randomUUID().slice(0, 8);

      const outcomes = await Promise.all([
        attempt<void>(() => createLead({ company, name: "Ana Ruiz", email: `ana.${tag}@race-lead.example` })),
        attempt<void>(() => createLead({ company, name: "Ben Okafor", email: `ben.${tag}@race-lead.example` })),
      ]);

      equal(outcomes.filter((outcome) => outcome.error !== null).length, 0, "no call fails");
      equal(told.length, 2);
      assert(told[0].client.id !== told[1].client.id, "each person is at a client of their own");
      equal(told.map((lead) => lead.match?.client.id ?? null), [null, told[0].client.id]);
      equal(told[0].client.name, company);

      for (const lead of told) {
        const contacts = listContacts(lead.client.id);

        equal(contacts.map((contact) => [contact.id, contact.isPrimary]), [[lead.contact.id, true]]);
      }
    } finally {
      cleanUp("Race Lead Co");
    }
  });

  test("one file imported twice at once is written once", async () => {
    configure({}, { authorize: () => true });

    try {
      const tag = crypto.randomUUID().slice(0, 8);

      const file = (): File => {
        return csv(
          `Company,Name,Email\nRace Import Co ${tag} A,Ana Ruiz,ana.${tag}@race-import.example\n` +
            `Race Import Co ${tag} B,Ben Okafor,ben.${tag}@race-import.example\n`,
        );
      };

      const request = { fields: null, lifecycle: ClientLifecycle.Lead };

      const outcomes = await Promise.all([
        attempt<ImportResult>(() => importFile(file(), request)),
        attempt<ImportResult>(() => importFile(file(), request)),
      ]);

      equal(outcomes.filter((outcome) => outcome.error !== null).length, 0, "no import fails");

      const added = outcomes.map((outcome) => outcome.value?.counts.clientsAdded ?? -1).sort();
      const people = outcomes.map((outcome) => outcome.value?.counts.contactsAdded ?? -1).sort();

      equal(added, [0, 2], "one import adds both clients and the other finds them");
      equal(people, [0, 2], "and the same for the people");

      const stored = db.query<{ count: number }>`
        select count(*)::int as count
        from workClients.clients
        where name like ${`Race Import Co ${tag}%`}
      `.firstOrThrow();

      assert(stored.count === 2, `${stored.count} clients are stored`);
    } finally {
      cleanUp("Race Import Co");
    }
  });
});

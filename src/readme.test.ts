import { equal, test } from "@elements/app";
import * as workClients from "./index";

/*
 * The README's example of the onSaved hook, which no reference app passes
 * yet. The configure call below is the call the README prints, with an
 * authorize hook that allows everything in place of the app's own, so the
 * build type checks it, and the test runs it.
 */

const config = {
  workClients: {
    path: "/b/clients",
    currency: "USD",
  },
};

const saved: string[] = [];

function configureAsTheReadmeDoes(): void {
  workClients.configure(config.workClients, {
    authorize: () => true,

    onSaved: (client) => {
      saved.push(`${client.name} is ${client.status}`);
    },
  });
}

test("the readme's onSaved hook is given each client that is written", () => {
  const name = `Readme ${crypto.randomUUID().slice(0, 8)}`;

  configureAsTheReadmeDoes();

  const client = workClients.saveClient({ name, defaultRateCents: 15000 });

  workClients.archiveClient(client.id);
  workClients.configure();

  equal(saved, [`${name} is active`, `${name} is archived`]);
});

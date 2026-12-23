import { Request, Response } from "@elements/app";
import { authorize, workClientsOptions } from "../../configure";
import { Client, ClientAmounts, ClientSection, Contact, WorkClientsAction } from "../../models";
import {
  amountsForClient,
  findClient,
  hasAmounts,
  listContacts,
  sectionsFor,
} from "../../services";

/** What the page of one client shows. */
export interface ClientData {
  /** The page's title, for the app's <title>: the client's name. */
  title: string;

  /** Where the app routes the clients page. Links in the page start with it. */
  path: string;

  /** The currency of every rate and amount, such as "USD". */
  currency: string;
  client: Client;

  /** The client's contacts: the primary contact first, then by name. */
  contacts: Contact[];

  /**
   * What the client owes and has unbilled, or null when the app's amounts
   * hook returned no row for the client. The page shows a dash for null.
   */
  amounts: ClientAmounts | null;

  /** False when the app passed no amounts hook. amounts is then null. */
  hasAmounts: boolean;

  /** The sections the app's sections hook adds, in the order the page shows them. */
  sections: ClientSection[];
}

/**
 * Loads the page of the client whose id is `req.params.id`. An app routes
 * it at `<path>/:id`. It throws a NotFoundError when no client has the id.
 * It has a route's signature, so an app's route passes its own req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): ClientData {
  authorize(WorkClientsAction.Read);

  const client = findClient(String(req.params?.id ?? ""));

  return {
    title: client.name,
    path: workClientsOptions().path,
    currency: workClientsOptions().currency,
    client,
    contacts: listContacts(client.id),
    amounts: amountsForClient(client.id),
    hasAmounts: hasAmounts(),
    sections: sectionsFor(client),
  };
}

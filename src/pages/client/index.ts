import { Request, Response } from "@elements/app";
import { allowed, authorize, workClientsOptions } from "../../configure";
import { Client, ClientAmounts, ClientSection, Contact, WorkClientsAction } from "../../models";
import {
  amountsForClient,
  clientWithoutRate,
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

  /** The client. For a person without the ReadAmounts action its default rate is 0, and the page shows no rate. */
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

  /**
   * Whether the app's authorize hook allows ReadAmounts. When false the
   * amounts hook is not asked, amounts is null, and the page shows no rate,
   * unbilled work or amount owed.
   */
  canReadAmounts: boolean;

  /** Whether the app's authorize hook allows Manage. When false the page has no button that changes the client or a contact. */
  canManage: boolean;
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

  const canReadAmounts = allowed(WorkClientsAction.ReadAmounts);
  const client = findClient(String(req.params?.id ?? ""));

  return {
    title: client.name,
    path: workClientsOptions().path,
    currency: workClientsOptions().currency,
    client: canReadAmounts ? client : clientWithoutRate(client),
    contacts: listContacts(client.id),
    amounts: canReadAmounts ? amountsForClient(client.id) : null,
    hasAmounts: hasAmounts(),
    sections: sectionsFor(client),
    canReadAmounts,
    canManage: allowed(WorkClientsAction.Manage),
  };
}

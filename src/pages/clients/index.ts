import { Request, Response } from "@elements/app";
import { allowed, authorize, workClientsOptions } from "../../configure";
import { Client, ClientAmounts, ClientFilter, ClientStatus, WorkClientsAction } from "../../models";
import { amountsFor, clientWithoutRate, hasAmounts, listClients } from "../../services";

/** What the clients page shows. */
export interface ClientsData {
  /** The page's title, for the app's <title>. */
  title: string;

  /** Where the app routes the clients page. Links in the page start with it. */
  path: string;

  /** The currency of every rate and amount, such as "USD". */
  currency: string;

  /** Which clients are listed, from the query's status. */
  filter: ClientFilter;

  /**
   * The listed clients, by name. For a person without the ReadAmounts
   * action each has a default rate of 0, and the page shows no rate.
   */
  clients: Client[];

  /**
   * What the listed clients owe and have unbilled: the row the app's amounts
   * hook returned for each client that has one. The page shows a dash for a
   * client with no row and leaves it out of the totals.
   */
  amounts: ClientAmounts[];

  /** False when the app passed no amounts hook. No client then has a row in amounts. */
  hasAmounts: boolean;

  /**
   * Whether the app's authorize hook allows ReadAmounts. When false the
   * amounts hook is not asked, amounts is empty, and the page has no rate,
   * unbilled or owes column.
   */
  canReadAmounts: boolean;

  /** Whether the app's authorize hook allows Manage. When false the page has no Add client button. */
  canManage: boolean;
}

/** The filter a ?status= value names. Active when it names none. */
export function parseFilter(value: unknown): ClientFilter {
  if (value === ClientFilter.Archived || value === ClientFilter.All) {
    return value;
  }

  return ClientFilter.Active;
}

function statusOf(filter: ClientFilter): ClientStatus | undefined {
  if (filter === ClientFilter.Active) {
    return ClientStatus.Active;
  }

  if (filter === ClientFilter.Archived) {
    return ClientStatus.Archived;
  }

  return undefined;
}

/**
 * Loads the clients page. It reads which clients to list from the query's
 * status: active, archived or all, and active when there is none. It has a
 * route's signature, so an app's route passes its own req and res.
 *
 * @server
 */
export default function load(req: Request, res: Response): ClientsData {
  authorize(WorkClientsAction.Read);

  const canReadAmounts = allowed(WorkClientsAction.ReadAmounts);
  const filter = parseFilter(req.query?.status);
  const clients = listClients({ status: statusOf(filter) });

  return {
    title: "Clients",
    path: workClientsOptions().path,
    currency: workClientsOptions().currency,
    filter,
    clients: canReadAmounts ? clients : clients.map(clientWithoutRate),
    amounts: canReadAmounts ? amountsFor(clients) : [],
    hasAmounts: hasAmounts(),
    canReadAmounts,
    canManage: allowed(WorkClientsAction.Manage),
  };
}

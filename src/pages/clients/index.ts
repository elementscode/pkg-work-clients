import { Request, Response } from "@elements/app";
import { authorize, workClientsOptions } from "../../configure";
import { Client, ClientAmounts, ClientFilter, ClientStatus, WorkClientsAction } from "../../models";
import { amountsFor, hasAmounts, listClients } from "../../services";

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

  /** The listed clients, by name. */
  clients: Client[];

  /** What each listed client owes and has unbilled, one row per client in the same order. */
  amounts: ClientAmounts[];

  /** False when the app passed no amounts hook. The page then shows a dash for each amount. */
  hasAmounts: boolean;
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

  const filter = parseFilter(req.query?.status);
  const clients = listClients({ status: statusOf(filter) });

  return {
    title: "Clients",
    path: workClientsOptions().path,
    currency: workClientsOptions().currency,
    filter,
    clients,
    amounts: amountsFor(clients),
    hasAmounts: hasAmounts(),
  };
}

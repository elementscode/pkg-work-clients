import { readCurrentUserId, readOwners } from "./configure";
import { CLIENT_WORDS, OWNER_ME, OWNER_NONE, Owner, PageOptions, Words } from "./models";
import { hasOwners } from "./services";

/** What a page's options come to once each has its default. */
export interface Shown {
  words: Words;
  billing: boolean;
}

/** The options an app's page gave, each with its default when left out. */
export function shownOf(options: PageOptions | undefined): Shown {
  return {
    words: { ...CLIENT_WORDS, ...options?.words },
    billing: options?.billing !== false,
  };
}

/** What a page knows of owners, from the app's users and currentUserId hooks. */
export interface OwnerView {
  /** The people who can own a client. Empty with no users hook. */
  owners: Owner[];

  /** False when the app passed no users hook. The page then shows no owner. */
  hasOwners: boolean;

  /** Whether the app's currentUserId hook names a user, so the owner filter has "Mine". */
  hasMine: boolean;
}

/**
 * The owners and whether there is a current user, read from the app's
 * hooks. Neither hook is asked when the app passed no users hook.
 *
 * @server
 */
export function ownerView(): OwnerView {
  if (!hasOwners()) {
    return { owners: [], hasOwners: false, hasMine: false };
  }

  return { owners: readOwners(), hasOwners: true, hasMine: readCurrentUserId() !== null };
}

/**
 * The owner a ?owner= value names: "me", "none" or the id of one of the
 * owners. "" for any other value, and for every value when the app has no
 * users hook.
 */
export function parseOwner(value: unknown, view: OwnerView): string {
  if (!view.hasOwners || typeof value !== "string") {
    return "";
  }

  if (value === OWNER_NONE || (value === OWNER_ME && view.hasMine)) {
    return value;
  }

  return view.owners.some((owner) => owner.id === value) ? value : "";
}

/** The choices of a page's owner select, as NativeSelect takes them. */
export function ownerFilterChoices(view: OwnerView): { value: string; label: string }[] {
  const choices = [{ value: "", label: "Any owner" }];

  if (view.hasMine) {
    choices.push({ value: OWNER_ME, label: "Mine" });
  }

  choices.push({ value: OWNER_NONE, label: "No owner" });

  return [...choices, ...view.owners.map((owner) => ({ value: owner.id, label: owner.name }))];
}

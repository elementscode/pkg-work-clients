import { WorkClientsHooks, WorkClientsOptions, configure as configurePackage } from "./configure";

/*
 * For the package's tests. The package refuses every action but CreateLead
 * when the app's `currentUserId` hook answers nobody, so a test that calls a
 * page or an @rpc function is signed in. This configure() is the package's
 * own with one addition: when the test passes hooks and no `currentUserId`,
 * the current user is TEST_USER_ID. A test of a person who is not signed in
 * imports configure from ./configure, or passes `currentUserId: () => null`.
 */
export const TEST_USER_ID = "77777777-7777-4777-8777-777777777777";

export function configure(opts?: WorkClientsOptions, fns?: WorkClientsHooks): void {
  configurePackage(opts, fns ? { currentUserId: () => TEST_USER_ID, ...fns } : fns);
}

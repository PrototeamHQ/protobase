---
title: Navigation
description: The sidebar, the user menu, the bottom bar on phones and the global search.
---

- [Sidebar](/reference/sidebar/): Resources and pages in groups, in the order you set, and a drawer on phones.
- [Sidebar icons](/reference/sidebar/#sidebar-icons): Each resource shows the icon its view names in the sidebar, bottom bar and profile menu.
- [Recent records](/reference/sidebar/#recent-records): A sidebar entry lists a few records under it, with status dots or as titles alone, and marked per reader, such as unread ones in bold with a count.
- [Row content](/reference/sidebar/#row-content): A sidebar entry's records show a small layout after their titles, drawn with each record, such as the other people's presence and status in a direct message.
- [Create link](/reference/sidebar/#create-link): A sidebar entry links to its create form, such as "New message" under Direct messages, for whoever may create.
- [Entries for creators](/reference/sidebar/#entries-for-creators): A sidebar entry shows only to those who may create its records, such as the tables list to those who may add tables.
- [The current organization](/reference/sidebar/#the-current-organization): A sidebar entry opens its list on the organization you work in, which you can clear to see every organization you are a member of.
- [User menu](/reference/user-menu/): Account pages, help links, security settings, setting a status, the theme switch and Sign out, which asks first and tells a host app around the page.
- [Bottom bar](/reference/bottom-bar/): On phones, tabs along the bottom for each role's main screens.
- [App shell](/reference/shell/): The app and its server plugins add trees to the top bar and a banner below it, shown or left out per reader on the server, such as a note only guests see.
- [Shell actions](/reference/shell/#actions): The top bar holds the app's own links and flows, such as "Sign in to keep this app" for a guest, which calls the server and goes where it answers.
- [Shell dialogs and function reads](/reference/shell/#function-reads): The top bar's flows open dialogs, such as a plan to choose before a checkout or steps to copy, and show only for the readers a function's answer picks, such as Upgrade for whoever pays for the workspace.
- [Shell menus](/reference/shell/#a-menu-of-the-shells-actions): A top-bar menu holds the shell's own links and flows, each with its app's logo, and links built from what the shell reads, such as a Connect AI menu.
- [Shell reads that wait](/reference/shell/#reading-again-until-it-holds): A shell read takes the page address's parameters, and back from a payment reads again every few seconds until it is confirmed, so Upgrade stays hidden until then.
- [Session facts](/reference/shell/#session-facts): Conditions read facts the app works out from each reader's session, such as `@session.guest`, decided on the server.
- [Phone app layout](/reference/bottom-bar/#search-and-more): With a bottom bar, More opens the sidebar as a page of its own with search at its top, the top bar takes the app's brand color, and pages that are no tab lead back to More; search can join the bar with `m.search()`.
- [System tab bar](/reference/bottom-bar/#in-the-phone-apps): In the iOS and Android apps the bottom bar is the system's own tab bar.
- [Phone top bar](/reference/sidebar/#the-top-bar-on-phones): Every phone page has a phone app's top bar, with or without a bottom bar: the brand color, the way back beside the title and the account at the right.
- [Swipe from the edge](/reference/sidebar/#swipe-from-the-edge): On phones a swipe from the left edge goes back a step, or opens the sidebar drawer under the finger where there is no step back and no bottom bar.
- [Menus as sheets](/reference/sidebar/#menus-and-drawers-on-phones): On phones, menus, select lists and the account menu open as a sheet from the bottom, and the sidebar drawer and sheets move under the finger as a native drawer does.
- [Global search](/reference/client/#global-search): A search box, also on Cmd+K or Ctrl+K, finds records in every resource and jumps to pages and New forms.
- [Breadcrumbs](/reference/ui-config/#breadcrumbs): The top bar shows the group and list you are on, each a link back, and on a phone a back button to the one before; a record page's heading names the record.
- [Tab titles](/reference/ui-config/#names-and-columns): Browser tabs name the record, list or page they show, then the app.
- [Update notice](/reference/versioning/#a-new-version-under-an-open-page): When the server runs a newer Protobase version, open pages offer a reload so the user can save their work first.
- Config refresh: When the config or the user's roles change, open pages load the new menus, columns and permissions without a reload.

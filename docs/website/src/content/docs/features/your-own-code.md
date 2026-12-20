---
title: Your own code
description: "Pieces of your own with no code in the browser: named trees, page and card trees, reader fields, frame elements, API functions and server plugins."
---

- [App pieces](/reference/custom-components/): An app ships no code to the browser; the shell draws every app from its checked, per-caller config, and this page says which piece to write for each need.
- [The shell's classes](/reference/custom-components/#the-look): A tree's classes are those of the shell's own stylesheet, and the server stops at startup on any other, naming the class, the tree and the element.
- [Named trees](/reference/layouts/#named-trees): A piece of blocks of your own, such as a due badge, declared once with what it reads and placed by name in any tree.
- [Card trees](/reference/ui-config/#card-trees): Draw each card of a cards display from the card blocks, with the list's one read.
- [List page trees](/reference/ui-config/#arranging-the-list-page): Arrange a resource's list page your own way from the list page blocks.
- [Record page trees](/reference/ui-config/#arranging-the-record-page): Arrange a record page your own way from the record page blocks.
- [Create pages](/reference/blocks/#createpage): A create page of its own, such as a booking flow in steps, built from the form blocks.
- [Focus pages](/reference/blocks/#focus-pages): A record page that is one surface, with a bar, a notice and side panels, the record's draft and Save from the framework.
- [Reader fields](/reference/data-config/#reader-fields): A value the server works out for each reader, such as a title named for them or whether a record is their favourite.
- [Actions with a built-in run](/reference/layouts/#named-actions): Every action updates, creates, removes, links, opens a document, asks the AI or runs a flow of dialogs, calls and a last address, so no action needs code in the browser.
- [Frame elements](/reference/frames/#declaring-one): A heavy visual of your own, such as a canvas or a remote console, built into a sandboxed page that gets its records, props and theme only from the app and asks it to run actions and follow links.
- [Frame list displays and editors](/reference/frames/#a-list-display): Draw a list, edit a field or open a file with a frame element, the list page and the form keeping the data.
- [Frame record pages](/reference/frames/#a-record-page): A record's page can be a frame of its own that fills the area beside the sidebar, such as a remote console, which may go full screen when it declares so.
- [Frame socket tickets](/reference/frames/#socket-tickets): A frame opens its function's socket with a ticket the app makes, bound to the person's session, so signing out, a ban or a changed role closes it within a minute.
- [Frame socket params](/reference/frames/#socket-tickets): A frame's socket takes parameters, such as the record it is about, which its ticket seals and the function's query schema checks, so the frame cannot change them after.
- [Frame links and activity](/reference/frames/#links-and-activity): A frame's links are real links to the app's addresses, which the browser previews, copies and opens in a new tab, and it hears which records of live resources change, through the app.
- [Frame reads through related records](/reference/frames/#declaring-one): A frame's read may filter through related records with `related()`, as a list's filter does, and a read the API would refuse stops the server at startup, naming the frame and the read.
- [Frame reads of every page](/reference/frames/#every-page-of-a-read): A frame's read may hold every record it finds, which the app reads page after page, such as for a map of all open work.
- [The app's components in frames](/reference/frames/#the-apps-components): A frame draws the app's own buttons, dialogs, spinners and fields, styled and themed as the app's, light or dark, from a small import that leaves the rest of the app out.
- [Frames in doctor](/reference/frames/#declaring-one): `protobase doctor` lists every frame element and what it may ask the app for.
- [Showing a field your own way](/guides/field-type/): A format, choices narrowed by the form or a frame element as the editor, in place of a field type of the app's own.
- [Plugins](/reference/plugins/): A plugin is a server plugin, which adds config and server code to any app that runs it, and nothing of it runs in the browser.
- [Server plugins](/reference/server-plugins/#writing-one): A plugin that runs on the server adds pages, actions, flows, reader fields, field hints, API functions and frame pages to any app it runs in, checked at startup and pruned for each caller as the app's own config.
- [Platform server plugins](/reference/server-plugins/#loading): A hosting platform runs its server plugins in every app it hosts by listing them in `PROTOBASE_SERVER_PLUGINS`.
- [Moving off client code](/guides/plugin-build/): Take an app that had a `protobase.ui.tsx`, or loaded client plugins, to config and server code piece by piece.

---
title: List displays
description: Show a list as cards, a map, a board, a calendar or a timeline, and reorder records by hand.
---

- [List displays](/reference/ui-config/#list-displays): Besides a table, a list shows as cards, a map, a board, a calendar, a timeline or a frame element of the app's own, picked with a switch.
- [Cards](/reference/ui-config/#list-displays): Records as cards with an image, title, subtitle, amount, badge, a code block shown in full, meta icons, a footer line and flags, or drawn from a tree of blocks of the app's own.
- [Card sizes](/reference/ui-config/#card-sizes): Set how narrow cards get and how far apart they sit, in a list's grid and in rows of cards on a page.
- [Card trees](/reference/ui-config/#card-trees): Cards and board cards drawn from layout blocks, such as a title, a status chip and a button, with each record's values read with the list.
- [Card lists and counts](/reference/ui-config/#card-trees): A card shows its record's related records and counts, such as its latest claims and how many are open, read once per page of cards.
- [Card blocks](/reference/blocks/#card-blocks): The built-in card's title line, picture, heart, dots and fields as blocks, so your own card tree keeps the photos, favourite and dots.
- [Card photos](/reference/ui-config/#card-photos): Cards step through a record's photos by swiping or with arrows.
- [Boards](/reference/ui-config/#boards): Records in columns by status, with counts. Where the list allows it, cards are dragged between columns by mouse, touch or keyboard.
- [Calendars](/reference/ui-config/#calendars): Records by date in a month or week grid. Dragging an event to another day reschedules it.
- [Timelines](/reference/ui-config/#timelines): Each record is a bar from start to end over a week, month or quarter, optionally in lanes. Dragging a bar moves its dates.
- [Maps](/reference/ui-config/#maps): Records on a map with clustered counts, and a pin on the record page. Rough locations show as an area, and extra layers such as aerial photos can be switched on.
- [Phone layout](/reference/ui-config/#list-displays): On phones a list opens as cards or as one row per record, with filters and sort in a sheet.
- [Reordering by hand](/reference/ui-config/#reordering-by-hand): Records with their own order are reordered by dragging, by touch or by keyboard. Each drop saves at once, even when someone else changed the list elsewhere, and Undo puts it back; when the list changed where it was dropped, it reloads by itself.
- [Drop rules](/reference/ui-config/#drop-rules): An API function says where a dragged record may land, such as never above a task it waits for.
- [Ranked after dependencies](/reference/ui-config/#ranked-after-what-they-depend-on): Ranked records stay below the records they depend on while those are pending.
- [Board drops](/reference/ui-config/#board-drops): Dropping a card on a board column can call an API function, such as one that creates an approval.
- [Moving cards by another field](/reference/ui-config/#moving-cards-by-another-field): A board by a status the database computes can still take cards in the columns you name, saving another field the status follows, with a declared check's label when the database refuses.

---
title: Actions
description: Buttons that change records, ask for input or run your own code, per role.
---

- [Record actions](/reference/ui-config/#actions-and-views-per-role): Buttons that update fields, delete, open a link, run an AI action or call your own code.
- [Actions that create a record](/reference/ui-config/#actions-that-create-a-record): A button makes a record of another resource from the one it is on, such as an operation that starts a VM, with values from the record and its inputs, written by the server as the person through that resource's access rules.
- [Actions that open what they create](/reference/ui-config/#actions-that-create-a-record): A create action can go to the record it made once made, such as the operation it started, to follow its progress.
- [Actions that ask for input](/reference/ui-config/#actions-that-ask-for-input): An action opens a dialog for text, numbers, dates, choices or records before it runs.
- [Secret inputs](/reference/ui-config/#secret-inputs): An action can take a secret value, such as an API key, in a masked input that browsers and password managers do not offer to save, and the value is never sent back.
- [Actions that send from someone's mailbox](/reference/ui-config/#actions-that-send-from-someones-mailbox): An action that sends from the person's own mailbox offers to connect it right in its dialog while none is linked or its link expired.
- [Dialogs](/reference/dialogs/#dialogs): A dialog is a JSX layout the server serves, with inputs checked in the browser, a live preview from an API function and errors in the app's own words, so an action asks and shows without UI code.
- [Flows](/reference/dialogs/#flows): A button opens dialogs and calls API functions in turn, with what the dialogs showed and what was chosen in them.
- [Going where a call says](/reference/dialogs/#going-where-a-call-says): A flow ends by sending the person where an API function's answer says, such as a sign-in link in a new tab or the record it made, only ever to an https: or mailto: address or a page of the app.
- [Input errors from a function](/reference/dialogs/#errors): A function a flow calls refuses an input by answering 422 with a message per input, which shows under that input while the dialog stays open.
- [Typed confirmations and checklists](/reference/dialogs/#inputs): A flow's dialog asks for the name of what it deletes, typed, or for a box ticked per detail, and goes on only once they are right.
- [Actions in a list, as a step](/reference/layouts/#actions-in-a-list): A list's action can read as its label alone, title its dialog from the record the list sits on, and stay disabled with its reason when no record of the list can take it.
- [Secrets in dialogs](/reference/dialogs/#secrets): A flow's dialog asks for a secret, such as an API key, masked and never saved, which only the function its button calls gets.
- [Several lines in dialogs](/reference/dialogs/#inputs): A flow's dialog asks for a note of several lines, which the function it calls gets with its line breaks.
- [Asking only when it decides](/reference/layouts/#named-actions): An action asks its question only on a record where a condition holds, such as the approval that starts what it approves.
- [Notes that keep their draft](/reference/ui-config/#actions-that-ask-for-input): An action's text starts from a field of its record, such as the note saved last time, and keeps what is typed while its dialog is closed and opened again.
- [Dates in dialogs](/reference/dialogs/#inputs): A flow's dialog asks for a date, typed as a date field takes it, starting from a date of the record or one a function answers.
- [Choices from a function](/reference/dialogs/#choices-from-a-function): A dialog's choice lists what an API function answers, searched on the server as the person types.
- [Step-up in flows](/reference/dialogs/#step-up): A flow whose function needs a recent strong sign-in asks the person to confirm it's them in its dialog, then calls it again.
- [Conditional and bulk actions](/reference/ui-config/#where-an-action-applies): Actions show, or show disabled with a reason, only where a condition holds, and run on several selected rows at once.
- [Signing several records off](/reference/blocks/#signing-several-records-off): An action can sign several records off at once, after a checklist.
- [Views per role](/reference/ui-config/#actions-and-views-per-role): Each role can get its own view of a resource, with other columns, filters, layout and actions.
- [Named actions](/reference/layouts/#named-actions): An action is declared once in a view and used as a button on lists, record pages and composed pages.
- [Link actions as links](/reference/layouts/#named-actions): A link action is a real link wherever it shows, on the record page, in a row menu and as an `<Action>` block, so the browser can preview it, copy it or open it in a new tab.
- [Links to a resource the record names](/reference/layouts/#links-to-a-resource-the-record-names): A link action goes to the list or a record of the resource a field of the record names, and shows once the app serves it.
